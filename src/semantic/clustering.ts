import type { Cluster, ClusterNode, RepoDocument } from "./types.js";

export interface BlendWeights {
  embedding: number;
  tfidf: number;
  dependency: number;
}

export const DEFAULT_BLEND_WEIGHTS: BlendWeights = {
  embedding: 0.62,
  tfidf: 0.28,
  dependency: 0.1
};

export function blendSimilarityMatrices(
  n: number,
  tfidfSim: number[][],
  embSim: number[][] | null,
  depSim: number[][],
  weights: BlendWeights = DEFAULT_BLEND_WEIGHTS
): number[][] {
  const sim = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const wEmb = embSim ? weights.embedding : 0;
  const wTfidf = embSim ? weights.tfidf : 0.85;
  const wDep = embSim ? weights.dependency : 0.15;
  const wSum = wEmb + wTfidf + wDep;

  for (let i = 0; i < n; i += 1) {
    sim[i][i] = 1;
    for (let j = i + 1; j < n; j += 1) {
      const val =
        ((embSim ? wEmb * embSim[i][j] : 0) +
          wTfidf * tfidfSim[i][j] +
          wDep * depSim[i][j]) /
        wSum;
      sim[i][j] = val;
      sim[j][i] = val;
    }
  }
  return sim;
}

function louvainKnnAssignments(
  sim: number[][],
  knn: number,
  resolution = 0.85
): number[] {
  const n = sim.length;
  if (n === 0) return [];
  if (n <= 2) return new Array<number>(n).fill(0);

  const adj = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i += 1) {
    const nbrs = Array.from({ length: n }, (_, j) => ({
      j,
      w: i === j ? -1 : sim[i][j]
    }))
      .sort((a, b) => b.w - a.w)
      .slice(0, knn);

    for (const { j, w } of nbrs) {
      if (w > 0) {
        adj[i][j] = Math.max(adj[i][j], w);
        adj[j][i] = Math.max(adj[j][i], w);
      }
    }
  }

  const deg = new Float64Array(n);
  let m2 = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      deg[i] += adj[i][j];
    }
    m2 += deg[i];
  }
  if (m2 <= 0) return new Array<number>(n).fill(0);

  const comm = Array.from({ length: n }, (_, i) => i);
  for (let pass = 0; pass < 30; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      const curC = comm[i];
      const cWeights = new Map<number, number>();
      for (let j = 0; j < n; j += 1) {
        if (i !== j && adj[i][j] > 0) {
          cWeights.set(comm[j], (cWeights.get(comm[j]) ?? 0) + adj[i][j]);
        }
      }
      const totDeg = new Map<number, number>();
      for (let j = 0; j < n; j += 1) {
        totDeg.set(comm[j], (totDeg.get(comm[j]) ?? 0) + deg[j]);
      }

      const ki = deg[i];
      const curIn = cWeights.get(curC) ?? 0;
      const curTot = (totDeg.get(curC) ?? 0) - ki;
      const removeLoss = curIn - (resolution * (curTot * ki)) / m2;

      let bestC = curC;
      let bestGain = 1e-9;
      for (const [c, wIn] of cWeights) {
        if (c === curC) continue;
        const gain = wIn - (resolution * ((totDeg.get(c) ?? 0) * ki)) / m2 - removeLoss;
        if (gain > bestGain) {
          bestGain = gain;
          bestC = c;
        }
      }
      if (bestC !== curC) {
        comm[i] = bestC;
        moved = true;
      }
    }
    if (!moved) break;
  }

  return comm;
}

export function computeSilhouette(sim: number[][], labels: number[]): number {
  const n = sim.length;
  if (n < 3) return 0;

  const byCluster = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const arr = byCluster.get(labels[i]) ?? [];
    arr.push(i);
    byCluster.set(labels[i], arr);
  }
  if (byCluster.size < 2) return 0;

  let total = 0;
  for (let i = 0; i < n; i += 1) {
    const ownGroup = byCluster.get(labels[i]) ?? [i];
    if (ownGroup.length <= 1) continue;

    let aSum = 0;
    for (const j of ownGroup) {
      if (i !== j) aSum += 1 - sim[i][j];
    }
    const a = aSum / (ownGroup.length - 1);

    let b = Infinity;
    for (const [cid, group] of byCluster) {
      if (cid === labels[i] || group.length === 0) continue;
      let bSum = 0;
      for (const j of group) bSum += 1 - sim[i][j];
      const avgDist = bSum / group.length;
      if (avgDist < b) b = avgDist;
    }

    const denom = Math.max(a, b);
    total += denom > 0 ? (b - a) / denom : 0;
  }

  return total / n;
}

export function clusterDocuments(
  docs: RepoDocument[],
  sim: number[][],
  tfidfVectors: Array<Map<string, number>>,
  globalMeanTfidf: Map<string, number>
): {
  assignments: number[];
  isUncertainFlags: boolean[];
  clusters: Cluster[];
  positions: Array<{ x: number; y: number }>;
  silhouette: number;
} {
  const n = docs.length;
  if (n === 0) {
    return {
      assignments: [],
      isUncertainFlags: [],
      clusters: [],
      positions: [],
      silhouette: 0
    };
  }

  const knn = Math.max(3, Math.min(8, Math.floor(n / 3)));
  const bestLabels = louvainKnnAssignments(sim, knn, 0.85);
  const bestSil = computeSilhouette(sim, bestLabels);

  // Merge singleton clusters (< 2 repos) into nearest cluster if similar, else mark uncertain
  const counts = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const arr = counts.get(bestLabels[i]) ?? [];
    arr.push(i);
    counts.set(bestLabels[i], arr);
  }

  const isUncertainFlags = new Array<boolean>(n).fill(false);
  const largeClusters = Array.from(counts.entries()).filter(([, members]) => members.length >= 2);

  if (largeClusters.length > 0) {
    for (const [cid, members] of counts) {
      if (members.length >= 2) continue;
      for (const idx of members) {
        let nearestCid = largeClusters[0][0];
        let nearestSim = -1;
        for (const [targetCid, targetMembers] of largeClusters) {
          let sum = 0;
          for (const m of targetMembers) sum += sim[idx][m];
          const avg = sum / targetMembers.length;
          if (avg > nearestSim) {
            nearestSim = avg;
            nearestCid = targetCid;
          }
        }
        if (nearestSim >= 0.14) {
          bestLabels[idx] = nearestCid;
        } else {
          bestLabels[idx] = -1;
          isUncertainFlags[idx] = true;
        }
      }
      if (cid === -1) break;
    }
  }

  // Re-index non-uncertain clusters sequentially from 0
  const uniqueIds = Array.from(new Set(bestLabels.filter((l) => l >= 0))).sort((a, b) => a - b);
  const remap = new Map<number, number>();
  uniqueIds.forEach((oldId, newId) => remap.set(oldId, newId));
  const assignments = bestLabels.map((l) => (l >= 0 ? remap.get(l)! : -1));

  // Deterministic seeded 2D force-directed layout
  const positions = computeSeededLayout(sim);

  // Build Cluster objects with >= 60% keyword coverage enforcement
  const clusterGroups = new Map<number, number[]>();
  for (let i = 0; i < n; i += 1) {
    const cid = assignments[i];
    const arr = clusterGroups.get(cid) ?? [];
    arr.push(i);
    clusterGroups.set(cid, arr);
  }

  const newestPushMs = Math.max(
    ...docs.map((d) => new Date(d.pushedAt || 0).getTime()),
    0
  );

  const clusters: Cluster[] = [];
  for (const [cid, memberIndices] of Array.from(clusterGroups.entries()).sort((a, b) => a[0] - b[0])) {
    const isUncertain = cid === -1;
    const { keywords, keywordCoverage, keywordDocCounts } = isUncertain
      ? { keywords: [], keywordCoverage: 0, keywordDocCounts: {} }
      : selectClusterKeywords(memberIndices, docs, tfidfVectors, globalMeanTfidf);

    let intraSum = 0;
    let intraPairs = 0;
    for (let a = 0; a < memberIndices.length; a += 1) {
      for (let b = a + 1; b < memberIndices.length; b += 1) {
        intraSum += sim[memberIndices[a]][memberIndices[b]];
        intraPairs += 1;
      }
    }
    const avgIntra = intraPairs > 0 ? intraSum / intraPairs : 0.2;
    const readmeRatio =
      memberIndices.filter((idx) => docs[idx].hasReadme).length / Math.max(1, memberIndices.length);
    const confidence = isUncertain
      ? 0.2
      : +Math.max(0.25, Math.min(0.96, avgIntra * 1.35 * (0.65 + 0.35 * readmeRatio))).toFixed(2);

    const cx =
      memberIndices.reduce((acc, idx) => acc + positions[idx].x, 0) / Math.max(1, memberIndices.length);
    const cy =
      memberIndices.reduce((acc, idx) => acc + positions[idx].y, 0) / Math.max(1, memberIndices.length);

    const lastPushMs = Math.max(
      ...memberIndices.map((idx) => new Date(docs[idx].pushedAt || 0).getTime()),
      0
    );
    const daysSinceLatest = (newestPushMs - lastPushMs) / (1000 * 60 * 60 * 24);
    const isDormant = !isUncertain && daysSinceLatest > 365;

    const labelVi = isUncertain
      ? "Chưa rõ"
      : keywords.length > 0
      ? keywords.slice(0, 3).join(", ")
      : "Nhóm chưa đặt tên";

    clusters.push({
      id: cid,
      isUncertain,
      keywords,
      labelVi,
      confidence,
      keywordCoverage: +keywordCoverage.toFixed(2),
      keywordDocCounts,
      repoNames: memberIndices.map((idx) => docs[idx].name),
      centroid: { x: +cx.toFixed(4), y: +cy.toFixed(4) },
      lastPushedAt: lastPushMs > 0 ? new Date(lastPushMs).toISOString() : "",
      isDormant
    });
  }

  return {
    assignments,
    isUncertainFlags,
    clusters,
    positions,
    silhouette: +bestSil.toFixed(4)
  };
}

function selectClusterKeywords(
  memberIndices: number[],
  docs: RepoDocument[],
  tfidfVectors: Array<Map<string, number>>,
  globalMeanTfidf: Map<string, number>
): {
  keywords: string[];
  keywordCoverage: number;
  keywordDocCounts: Record<string, number>;
} {
  const m = memberIndices.length;
  const clusterSum = new Map<string, number>();
  const docFreq = new Map<string, number>();

  for (const idx of memberIndices) {
    const vec = tfidfVectors[idx];
    for (const [term, weight] of vec) {
      clusterSum.set(term, (clusterSum.get(term) ?? 0) + weight);
    }
    for (const term of docs[idx].tokenSet) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const scored: Array<{ term: string; score: number; freqRatio: number; docCount: number }> = [];
  for (const [term, sum] of clusterSum) {
    const meanInCluster = sum / Math.max(1, m);
    const globalMean = globalMeanTfidf.get(term) ?? 0;
    const lift = meanInCluster - globalMean;
    const count = docFreq.get(term) ?? 0;
    const freqRatio = count / Math.max(1, m);
    // Boost terms shared by multiple repos in the cluster so labels represent the group
    const score = lift * (0.4 + 0.6 * freqRatio);
    scored.push({ term, score, freqRatio, docCount: count });
  }

  scored.sort((a, b) => b.score - a.score);

  // Pick up to 6 keywords, prioritizing broad-coverage terms first so >= 60% of repos match
  const broad = scored.filter((s) => s.freqRatio >= 0.4);
  const narrow = scored.filter((s) => s.freqRatio < 0.4);
  const selected = [...broad, ...narrow].slice(0, 6);

  const keywords = selected.map((s) => s.term);
  const keywordSet = new Set(keywords);
  const keywordDocCounts: Record<string, number> = {};
  for (const item of selected) {
    keywordDocCounts[item.term] = item.docCount;
  }

  let coveredCount = 0;
  for (const idx of memberIndices) {
    const tokens = docs[idx].tokenSet;
    if (keywords.some((kw) => tokens.has(kw))) {
      coveredCount += 1;
    }
  }

  // If coverage is below 60%, swap the last keyword for the highest-frequency uncovered term
  if (m > 0 && coveredCount / m < 0.6 && scored.length > 0) {
    const uncoveredIndices = memberIndices.filter(
      (idx) => !keywords.some((kw) => docs[idx].tokenSet.has(kw))
    );
    const rescueFreq = new Map<string, number>();
    for (const idx of uncoveredIndices) {
      for (const term of docs[idx].tokenSet) {
        if (!keywordSet.has(term)) {
          rescueFreq.set(term, (rescueFreq.get(term) ?? 0) + 1);
        }
      }
    }
    const bestRescue = Array.from(rescueFreq.entries()).sort((a, b) => b[1] - a[1])[0];
    if (bestRescue) {
      if (keywords.length >= 6) keywords.pop();
      keywords.push(bestRescue[0]);
      keywordDocCounts[bestRescue[0]] = docFreq.get(bestRescue[0]) ?? bestRescue[1];
      coveredCount = memberIndices.filter((idx) =>
        keywords.some((kw) => docs[idx].tokenSet.has(kw))
      ).length;
    }
  }

  return {
    keywords,
    keywordCoverage: m > 0 ? coveredCount / m : 0,
    keywordDocCounts
  };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function computeSeededLayout(sim: number[][], seed = 42): Array<{ x: number; y: number }> {
  const n = sim.length;
  if (n === 0) return [];
  if (n === 1) return [{ x: 0, y: 0 }];

  const rng = mulberry32(seed);
  const pos = Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n + (rng() - 0.5) * 0.2;
    const radius = 0.6 + rng() * 0.4;
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  });

  const iterations = 140;
  for (let iter = 0; iter < iterations; iter += 1) {
    const step = 0.08 * (1 - iter / iterations);
    const fx = new Array<number>(n).fill(0);
    const fy = new Array<number>(n).fill(0);

    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = pos[j].x - pos[i].x;
        const dy = pos[j].y - pos[i].y;
        const distSq = dx * dx + dy * dy + 0.001;
        const dist = Math.sqrt(distSq);

        // Repulsion keeps stars from overlapping
        const repulse = 0.035 / distSq;
        // Attraction pulls semantically similar stars together
        const attract = sim[i][j] * dist * 0.55;
        const force = attract - repulse;
        const ux = dx / dist;
        const uy = dy / dist;

        fx[i] += ux * force;
        fy[i] += uy * force;
        fx[j] -= ux * force;
        fy[j] -= uy * force;
      }
    }

    for (let i = 0; i < n; i += 1) {
      // Gentle centering pull
      fx[i] -= pos[i].x * 0.05;
      fy[i] -= pos[i].y * 0.05;
      pos[i].x += Math.max(-0.2, Math.min(0.2, fx[i] * step));
      pos[i].y += Math.max(-0.2, Math.min(0.2, fy[i] * step));
    }
  }

  // Normalize to [-1, 1]
  const maxAbs = Math.max(
    1e-6,
    ...pos.flatMap((p) => [Math.abs(p.x), Math.abs(p.y)])
  );
  return pos.map((p) => ({
    x: +(p.x / maxAbs).toFixed(4),
    y: +(p.y / maxAbs).toFixed(4)
  }));
}

export function buildClusterNodes(
  docs: RepoDocument[],
  assignments: number[],
  isUncertainFlags: boolean[],
  positions: Array<{ x: number; y: number }>,
  tfidfVectors: Array<Map<string, number>>
): ClusterNode[] {
  return docs.map((doc, i) => {
    const topTerms = Array.from(tfidfVectors[i].entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([term]) => term);

    return {
      repoName: doc.name,
      clusterId: assignments[i],
      isUncertain: isUncertainFlags[i],
      x: positions[i].x,
      y: positions[i].y,
      size: doc.sizeMetric,
      brightness: doc.recencyScore,
      shape: doc.repoType.shape,
      language: doc.language,
      typeId: doc.repoType.typeId,
      typeLabelVi: doc.repoType.labelVi,
      typeConfidence: doc.repoType.confidence,
      typeEvidence: doc.repoType.evidence,
      hasReadme: doc.hasReadme,
      topTerms,
      dependencies: doc.dependencies,
      agentContributors: doc.agentContributors,
      htmlUrl: doc.htmlUrl,
      pushedAt: doc.pushedAt
    };
  });
}

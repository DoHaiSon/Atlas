export const DEFAULT_BLEND_WEIGHTS = {
  embedding: 0.62,
  tfidf: 0.28,
  dependency: 0.1,
};

/**
 * Blend TF-IDF, optional embedding, and dependency similarity matrices.
 *
 * Falls back to 0.85 TF-IDF and 0.15 dependency weights when embeddings are null.
 *
 * Parameters
 * ----------
 * n
 *     Number of repository documents.
 * tfidfSim
 *     Pairwise TF-IDF cosine similarity matrix.
 * embSim
 *     Optional pairwise embedding cosine similarity matrix, or null.
 * depSim
 *     Pairwise dependency Jaccard similarity matrix.
 * weights
 *     Optional custom weight object with embedding, tfidf, and dependency fields.
 *
 * Returns
 * -------
 * sim
 *     Symmetric blended similarity matrix of size n by n.
 */
export function blendSimilarityMatrices(
  n,
  tfidfSim,
  embSim,
  depSim,
  weights = DEFAULT_BLEND_WEIGHTS,
) {
  const sim = Array.from({ length: n }, () => new Array(n).fill(0));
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

/**
 * Assign communities using greedy modularity optimization on a symmetric k-NN graph.
 *
 * Parameters
 * ----------
 * sim
 *     Symmetric pairwise similarity matrix.
 * knn
 *     Number of nearest neighbors retained per node.
 * resolution
 *     Modularity resolution parameter controlling cluster granularity.
 * minEdgeSim
 *     Minimum similarity required to retain an edge in the k-NN graph.
 *
 * Returns
 * -------
 * communities
 *     Array of raw integer community labels aligned with matrix indices.
 */
function louvainKnnAssignments(sim, knn, resolution = 0.85, minEdgeSim = 0.07) {
  const n = sim.length;
  if (n === 0) return [];
  if (n <= 2) return new Array(n).fill(0);

  const adj = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i += 1) {
    const nbrs = Array.from({ length: n }, (_, j) => ({
      j,
      w: i === j ? -1 : sim[i][j],
    }))
      .sort((a, b) => b.w - a.w)
      .slice(0, knn);

    for (const { j, w } of nbrs) {
      if (w > 0 && w >= minEdgeSim) {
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
  if (m2 <= 0) return new Array(n).fill(0);

  const comm = Array.from({ length: n }, (_, i) => i);
  for (let pass = 0; pass < 30; pass += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      const curC = comm[i];
      const cWeights = new Map();
      for (let j = 0; j < n; j += 1) {
        if (i !== j && adj[i][j] > 0) {
          cWeights.set(comm[j], (cWeights.get(comm[j]) ?? 0) + adj[i][j]);
        }
      }

      const totDeg = new Map();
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
        const gain =
          wIn - (resolution * ((totDeg.get(c) ?? 0) * ki)) / m2 - removeLoss;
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

/**
 * Compute the mean silhouette score for a clustering over a similarity matrix.
 *
 * Parameters
 * ----------
 * sim
 *     Symmetric pairwise similarity matrix with values in [0, 1].
 * labels
 *     Cluster label assigned to each document index.
 *
 * Returns
 * -------
 * silhouette
 *     Mean silhouette coefficient across all documents.
 */
export function computeSilhouette(sim, labels) {
  const n = sim.length;
  if (n < 3) return 0;

  const byCluster = new Map();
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

/**
 * Select up to six lifted keywords for a cluster while targeting 60% coverage.
 *
 * Parameters
 * ----------
 * memberIndices
 *     Document indices belonging to the cluster.
 * docs
 *     Prepared repository documents containing tokenSet fields.
 * tfidfVectors
 *     Per-document normalized TF-IDF weight maps.
 * globalMeanTfidf
 *     Mean TF-IDF weight per term across the entire profile.
 *
 * Returns
 * -------
 * summary
 *     Object with keywords array, keywordCoverage ratio, and keywordDocCounts map.
 */
function selectClusterKeywords(
  memberIndices,
  docs,
  tfidfVectors,
  globalMeanTfidf,
) {
  const m = memberIndices.length;
  const clusterSum = new Map();
  const docFreq = new Map();

  for (const idx of memberIndices) {
    const vec = tfidfVectors[idx];
    for (const [term, weight] of vec) {
      clusterSum.set(term, (clusterSum.get(term) ?? 0) + weight);
    }
    for (const term of docs[idx].tokenSet) {
      docFreq.set(term, (docFreq.get(term) ?? 0) + 1);
    }
  }

  const scored = [];
  for (const [term, sum] of clusterSum) {
    const meanInCluster = sum / Math.max(1, m);
    const globalMean = globalMeanTfidf.get(term) ?? 0;
    const lift = meanInCluster - globalMean;
    const count = docFreq.get(term) ?? 0;
    const freqRatio = count / Math.max(1, m);
    const score = lift * (0.4 + 0.6 * freqRatio);
    scored.push({ term, score, freqRatio, docCount: count });
  }

  scored.sort((a, b) => b.score - a.score);
  const broad = scored.filter((item) => item.freqRatio >= 0.4);
  const narrow = scored.filter((item) => item.freqRatio < 0.4);
  const selected = [...broad, ...narrow].slice(0, 6);
  const keywords = selected.map((item) => item.term);
  const keywordSet = new Set(keywords);
  const keywordDocCounts = {};
  for (const item of selected) {
    keywordDocCounts[item.term] = item.docCount;
  }

  const countCovered = (terms) =>
    memberIndices.filter((idx) =>
      terms.some((kw) => docs[idx].tokenSet.has(kw)),
    ).length;

  let coveredCount = countCovered(keywords);

  // Rescue uncovered documents until at least 60% of cluster members match a keyword
  for (let attempt = 0; attempt < 6 && m > 0 && coveredCount / m < 0.6; attempt += 1) {
    const uncoveredIndices = memberIndices.filter(
      (idx) => !keywords.some((kw) => docs[idx].tokenSet.has(kw)),
    );
    const rescueFreq = new Map();
    for (const idx of uncoveredIndices) {
      for (const term of docs[idx].tokenSet) {
        if (!keywordSet.has(term)) {
          rescueFreq.set(term, (rescueFreq.get(term) ?? 0) + 1);
        }
      }
    }
    const bestRescue = Array.from(rescueFreq.entries()).sort(
      (a, b) => b[1] - a[1],
    )[0];
    if (!bestRescue) break;

    const rescueTerm = bestRescue[0];
    if (keywords.length < 6) {
      keywords.push(rescueTerm);
      keywordSet.add(rescueTerm);
      keywordDocCounts[rescueTerm] = docFreq.get(rescueTerm) ?? bestRescue[1];
      coveredCount = countCovered(keywords);
      continue;
    }

    let bestReplaceIdx = -1;
    let bestNewCovered = coveredCount;
    for (let pos = keywords.length - 1; pos >= 0; pos -= 1) {
      const trial = [...keywords];
      trial[pos] = rescueTerm;
      const trialCovered = countCovered(trial);
      if (trialCovered > bestNewCovered) {
        bestNewCovered = trialCovered;
        bestReplaceIdx = pos;
      }
    }
    if (bestReplaceIdx === -1) break;

    const removed = keywords[bestReplaceIdx];
    keywordSet.delete(removed);
    delete keywordDocCounts[removed];
    keywords[bestReplaceIdx] = rescueTerm;
    keywordSet.add(rescueTerm);
    keywordDocCounts[rescueTerm] = docFreq.get(rescueTerm) ?? bestRescue[1];
    coveredCount = bestNewCovered;
  }

  return {
    keywords,
    keywordCoverage: m > 0 ? coveredCount / m : 0,
    keywordDocCounts,
  };
}

/**
 * Create a deterministic mulberry32 pseudo-random number generator.
 *
 * Parameters
 * ----------
 * seed
 *     Integer seed value controlling the generated sequence.
 *
 * Returns
 * -------
 * next
 *     Function returning uniform floats in the interval [0, 1).
 */
function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 1831565813) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stable 32-bit FNV-1a hash of a list of strings, order independent.
 *
 * Parameters
 * ----------
 * parts
 *     Strings to hash (for example a login and repo names).
 *
 * Returns
 * -------
 * seed
 *     Unsigned 32-bit integer, the same for the same set of strings.
 */
export function stableSeed(parts) {
  const text = [...(parts ?? [])].map((p) => String(p ?? "").toLowerCase()).sort().join("\n");
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Layout seed derived from a profile: same login and repos, same map.
 *
 * Parameters
 * ----------
 * atlasOrLogin
 *     An AtlasData object, or a login string.
 * repoNames
 *     Repo names, used when a login string is given.
 *
 * Returns
 * -------
 * seed
 *     Unsigned 32-bit integer.
 */
export function profileSeed(atlasOrLogin, repoNames = []) {
  if (atlasOrLogin && typeof atlasOrLogin === "object") {
    // A shared snapshot carries the owner's seed, so hidden names keep the same world.
    const kept = atlasOrLogin.profileSeed;
    if (Number.isInteger(kept) && kept >= 0 && kept <= 0xffffffff) return kept;
    const login = atlasOrLogin.username ?? "";
    const names = (atlasOrLogin.nodes ?? []).map((n) => n.repoName);
    return stableSeed(names.map((name) => `${login}/${name}`));
  }
  return stableSeed(repoNames.map((name) => `${atlasOrLogin ?? ""}/${name}`));
}

/**
 * Compute deterministic 2D node coordinates using a seeded force layout.
 *
 * Different seeds alter only the returned coordinates while leaving cluster
 * assignments and similarity relationships unchanged.
 *
 * Parameters
 * ----------
 * sim
 *     Symmetric pairwise similarity matrix.
 * seed
 *     Optional integer seed for reproducible initialization.
 *
 * Returns
 * -------
 * positions
 *     Array of normalized { x, y } coordinates in the range [-1, 1].
 */
export function computeSeededLayout(sim, seed = 42) {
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
    const fx = new Array(n).fill(0);
    const fy = new Array(n).fill(0);

    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const dx = pos[j].x - pos[i].x;
        const dy = pos[j].y - pos[i].y;
        const distSq = dx * dx + dy * dy + 1e-3;
        const dist = Math.sqrt(distSq);
        const repulse = 0.035 / distSq;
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
      fx[i] -= pos[i].x * 0.05;
      fy[i] -= pos[i].y * 0.05;
      pos[i].x += Math.max(-0.2, Math.min(0.2, fx[i] * step));
      pos[i].y += Math.max(-0.2, Math.min(0.2, fy[i] * step));
    }
  }

  const maxAbs = Math.max(
    1e-6,
    ...pos.flatMap((point) => [Math.abs(point.x), Math.abs(point.y)]),
  );

  return pos.map((point) => ({
    x: +(point.x / maxAbs).toFixed(4),
    y: +(point.y / maxAbs).toFixed(4),
  }));
}

/**
 * Cluster repository documents with k-NN Louvain modularity and seeded layout.
 *
 * Singleton communities are reassigned to their nearest cluster when average
 * similarity reaches 0.14, otherwise they are marked uncertain.
 *
 * Parameters
 * ----------
 * docs
 *     Prepared repository documents with metadata and token sets.
 * sim
 *     Symmetric blended similarity matrix.
 * tfidfVectors
 *     Per-document normalized TF-IDF weight maps.
 * globalMeanTfidf
 *     Mean TF-IDF weight per term across the entire profile.
 * seed
 *     Accepted for old callers and ignored: the layout seed comes from the
 *     repo names, so the same profile always gets the same layout.
 * options
 *     Optional object accepting ``minEdgeSim`` and ``usedEmbeddings``.
 *
 * Returns
 * -------
 * result
 *     Object with assignments, isUncertainFlags, clusters, positions, and silhouette.
 */
export function clusterDocuments(
  docs,
  sim,
  tfidfVectors,
  globalMeanTfidf,
  _seed = 42,
  options = {},
) {
  const n = docs.length;
  if (n === 0) {
    return {
      assignments: [],
      isUncertainFlags: [],
      clusters: [],
      positions: [],
      silhouette: 0,
    };
  }

  const effectiveMinEdgeSim = Number.isFinite(options?.minEdgeSim)
    ? options.minEdgeSim
    : (options?.usedEmbeddings ? 0.22 : 0.07);
  const knn = Math.max(3, Math.min(8, Math.floor(n / 3)));
  const resolutions = [0.9, 1.05, 1.2];
  let bestLabels = null;
  let bestSil = -Infinity;
  let bestBalance = -Infinity;

  for (const resolution of resolutions) {
    const candidate = louvainKnnAssignments(sim, knn, resolution, effectiveMinEdgeSim);
    const sil = computeSilhouette(sim, candidate);
    const groupSizes = new Map();
    for (const cid of candidate) {
      groupSizes.set(cid, (groupSizes.get(cid) ?? 0) + 1);
    }
    const nonSingletonSizes = Array.from(groupSizes.values()).filter((s) => s >= 2);
    const balance = nonSingletonSizes.length > 0
      ? nonSingletonSizes.reduce((acc, s) => acc + Math.log(s), 0)
      : 0;
    const silDiff = sil - bestSil;
    if (
      bestLabels === null
      || silDiff > 1e-4
      || (Math.abs(silDiff) <= 1e-4 && balance > bestBalance)
    ) {
      bestLabels = candidate;
      bestSil = sil;
      bestBalance = balance;
    }
  }

  const counts = new Map();
  for (let i = 0; i < n; i += 1) {
    const arr = counts.get(bestLabels[i]) ?? [];
    arr.push(i);
    counts.set(bestLabels[i], arr);
  }

  const isUncertainFlags = new Array(n).fill(false);
  const largeClusters = Array.from(counts.entries()).filter(
    ([, members]) => members.length >= 2,
  );

  if (largeClusters.length > 0) {
    for (const [, members] of counts) {
      if (members.length >= 2) continue;
      for (const idx of members) {
        let nearestCid = largeClusters[0][0];
        let nearestSim = -1;
        for (const [targetCid, targetMembers] of largeClusters) {
          let sum = 0;
          for (const member of targetMembers) sum += sim[idx][member];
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
    }
  }

  // Reassign or mark uncertain any node in a cluster of size >= 3 with no real peer
  const activeCounts = new Map();
  for (let i = 0; i < n; i += 1) {
    const cid = bestLabels[i];
    if (cid < 0) continue;
    const arr = activeCounts.get(cid) ?? [];
    arr.push(i);
    activeCounts.set(cid, arr);
  }

  const outlierMoves = [];
  for (const [cid, members] of activeCounts) {
    if (members.length < 3) continue;
    for (const idx of members) {
      let maxPeerSim = -1;
      for (const other of members) {
        if (other === idx) continue;
        if (sim[idx][other] > maxPeerSim) maxPeerSim = sim[idx][other];
      }
      if (maxPeerSim >= 0.08) continue;

      let bestTargetCid = -1;
      let bestTargetSim = -1;
      for (const [targetCid, targetMembers] of activeCounts) {
        if (targetCid === cid || targetMembers.length < 2) continue;
        let sum = 0;
        let count = 0;
        for (const member of targetMembers) {
          if (member === idx) continue;
          sum += sim[idx][member];
          count += 1;
        }
        const avg = count > 0 ? sum / count : 0;
        if (avg > bestTargetSim) {
          bestTargetSim = avg;
          bestTargetCid = targetCid;
        }
      }

      if (bestTargetCid >= 0 && bestTargetSim >= 0.14) {
        outlierMoves.push({ idx, targetCid: bestTargetCid, uncertain: false });
      } else {
        outlierMoves.push({ idx, targetCid: -1, uncertain: true });
      }
    }
  }
  for (const move of outlierMoves) {
    bestLabels[move.idx] = move.targetCid;
    isUncertainFlags[move.idx] = move.uncertain;
  }

  const uniqueIds = Array.from(
    new Set(bestLabels.filter((label) => label >= 0)),
  ).sort((a, b) => a - b);
  const remap = new Map();
  uniqueIds.forEach((oldId, newId) => remap.set(oldId, newId));
  const assignments = bestLabels.map((label) =>
    label >= 0 ? remap.get(label) : -1,
  );

  const positions = computeSeededLayout(
    sim,
    stableSeed(docs.map((doc) => doc.fullName || doc.name)),
  );
  const clusterGroups = new Map();
  for (let i = 0; i < n; i += 1) {
    const cid = assignments[i];
    const arr = clusterGroups.get(cid) ?? [];
    arr.push(i);
    clusterGroups.set(cid, arr);
  }

  const newestPushMs = Math.max(
    ...docs.map((doc) => new Date(doc.pushedAt || 0).getTime()),
    0,
  );

  const clusters = [];
  for (const [cid, memberIndices] of Array.from(clusterGroups.entries()).sort(
    (a, b) => a[0] - b[0],
  )) {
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
      memberIndices.filter((idx) => docs[idx].hasReadme).length /
      Math.max(1, memberIndices.length);
    const confidence = isUncertain
      ? 0.2
      : +Math.max(
          0.25,
          Math.min(0.96, avgIntra * 1.35 * (0.65 + 0.35 * readmeRatio)),
        ).toFixed(2);

    const cx =
      memberIndices.reduce((acc, idx) => acc + positions[idx].x, 0) /
      Math.max(1, memberIndices.length);
    const cy =
      memberIndices.reduce((acc, idx) => acc + positions[idx].y, 0) /
      Math.max(1, memberIndices.length);

    const lastPushMs = Math.max(
      ...memberIndices.map((idx) => new Date(docs[idx].pushedAt || 0).getTime()),
      0,
    );
    const daysSinceLatest = (newestPushMs - lastPushMs) / (1000 * 60 * 60 * 24);
    const isDormant = !isUncertain && daysSinceLatest > 365;
    const label = isUncertain
      ? "Uncertain"
      : keywords.length > 0
        ? keywords.slice(0, 3).join(", ")
        : "Unnamed cluster";

    clusters.push({
      id: cid,
      isUncertain,
      keywords,
      label,
      confidence,
      keywordCoverage: +keywordCoverage.toFixed(2),
      keywordDocCounts,
      repoNames: memberIndices.map((idx) => docs[idx].name),
      centroid: { x: +cx.toFixed(4), y: +cy.toFixed(4) },
      lastPushedAt: lastPushMs > 0 ? new Date(lastPushMs).toISOString() : "",
      isDormant,
    });
  }

  return {
    assignments,
    isUncertainFlags,
    clusters,
    positions,
    silhouette: +bestSil.toFixed(4),
  };
}

/**
 * Assemble serialized constellation nodes from clustered documents and layout coordinates.
 *
 * Parameters
 * ----------
 * docs
 *     Prepared repository documents.
 * assignments
 *     Cluster id assigned to each document.
 * isUncertainFlags
 *     Boolean flags identifying uncertain singleton documents.
 * positions
 *     Normalized 2D coordinates aligned with docs.
 * tfidfVectors
 *     Per-document normalized TF-IDF weight maps.
 *
 * Returns
 * -------
 * nodes
 *     Array of ClusterNode objects with English typeLabel values.
 */
export function buildClusterNodes(
  docs,
  assignments,
  isUncertainFlags,
  positions,
  tfidfVectors,
) {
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
      typeLabel: doc.repoType.label,
      typeConfidence: doc.repoType.confidence,
      typeEvidence: doc.repoType.evidence,
      hasReadme: doc.hasReadme,
      topTerms,
      dependencies: doc.dependencies,
      agentContributors: doc.agentContributors,
      htmlUrl: doc.htmlUrl,
      homepage: doc.homepage ?? null,
      topics: Array.isArray(doc.topics) ? doc.topics.slice(0, 3) : [],
      fork: Boolean(doc.fork),
      pushedAt: doc.pushedAt,
      createdAt: doc.createdAt || "",
    };
  });
}

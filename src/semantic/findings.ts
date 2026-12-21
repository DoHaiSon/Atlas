import type {
  BridgeRepo,
  Cluster,
  DuplicatePair,
  Finding,
  RepoDocument,
  TopicFlowYear
} from "./types.js";

export function detectBridgeRepos(
  docs: RepoDocument[],
  assignments: number[],
  clusters: Cluster[],
  sim: number[][]
): BridgeRepo[] {
  const validClusters = clusters.filter((c) => !c.isUncertain && c.repoNames.length >= 2);
  if (validClusters.length < 2) return [];

  const membersByCluster = new Map<number, number[]>();
  docs.forEach((_, idx) => {
    const cid = assignments[idx];
    if (cid < 0) return;
    const arr = membersByCluster.get(cid) ?? [];
    arr.push(idx);
    membersByCluster.set(cid, arr);
  });

  const bridges: BridgeRepo[] = [];

  for (let i = 0; i < docs.length; i += 1) {
    const primaryCid = assignments[i];
    if (primaryCid < 0) continue;

    const primaryMembers = (membersByCluster.get(primaryCid) ?? []).filter((m) => m !== i);
    if (primaryMembers.length === 0) continue;
    const primarySim =
      primaryMembers.reduce((acc, m) => acc + sim[i][m], 0) / primaryMembers.length;

    let bestOtherCid = -1;
    let bestOtherSim = 0;
    for (const [cid, members] of membersByCluster) {
      if (cid === primaryCid || members.length < 2) continue;
      const avg = members.reduce((acc, m) => acc + sim[i][m], 0) / members.length;
      if (avg > bestOtherSim) {
        bestOtherSim = avg;
        bestOtherCid = cid;
      }
    }

    if (
      bestOtherCid >= 0 &&
      bestOtherSim >= 0.2 &&
      primarySim > 0 &&
      bestOtherSim / primarySim >= 0.7
    ) {
      bridges.push({
        repoName: docs[i].name,
        primaryClusterId: primaryCid,
        secondaryClusterId: bestOtherCid,
        primarySimilarity: +primarySim.toFixed(3),
        secondarySimilarity: +bestOtherSim.toFixed(3)
      });
    }
  }

  return bridges.sort((a, b) => b.secondarySimilarity - a.secondarySimilarity).slice(0, 5);
}

export function detectDuplicates(
  docs: RepoDocument[],
  sim: number[][],
  threshold = 0.75
): DuplicatePair[] {
  const pairs: DuplicatePair[] = [];
  for (let i = 0; i < docs.length; i += 1) {
    for (let j = i + 1; j < docs.length; j += 1) {
      if (sim[i][j] >= threshold) {
        pairs.push({
          repoA: docs[i].name,
          repoB: docs[j].name,
          similarity: +sim[i][j].toFixed(3)
        });
      }
    }
  }
  return pairs.sort((a, b) => b.similarity - a.similarity);
}

export function computeTopicFlow(docs: RepoDocument[], assignments: number[]): TopicFlowYear[] {
  const byYear = new Map<number, Map<number, number>>();

  for (let i = 0; i < docs.length; i += 1) {
    const cid = assignments[i];
    if (cid < 0) continue;
    const pushedYear = new Date(docs[i].pushedAt || docs[i].createdAt).getUTCFullYear();
    if (!Number.isFinite(pushedYear) || pushedYear < 2008) continue;

    const yearMap = byYear.get(pushedYear) ?? new Map<number, number>();
    yearMap.set(cid, (yearMap.get(cid) ?? 0) + 1);
    byYear.set(pushedYear, yearMap);
  }

  return Array.from(byYear.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([year, counts]) => {
      let totalRepos = 0;
      for (const c of counts.values()) totalRepos += c;
      const clusterShares: Record<number, number> = {};
      for (const [cid, c] of counts) {
        clusterShares[cid] = +(c / Math.max(1, totalRepos)).toFixed(3);
      }
      return { year, totalRepos, clusterShares };
    });
}

export function buildTemplateSummary(username: string, clusters: Cluster[]): string {
  const ranked = clusters
    .filter((c) => !c.isUncertain && c.repoNames.length > 0)
    .sort((a, b) => b.repoNames.length - a.repoNames.length);

  if (ranked.length === 0) {
    return `Hồ sơ ${username} chưa có đủ bằng chứng văn bản để tóm tắt chòm sao.`
  }

  const topParts = ranked.slice(0, 3).map((c) => {
    const kw = c.keywords.slice(0, 3).join(", ");
    return `${c.repoNames.length} repo về ${kw}`;
  });

  return `Suy từ văn bản cho ${username}: ${topParts.join(", ")}.`;
}

export function generateFindings(
  username: string,
  clusters: Cluster[],
  bridges: BridgeRepo[],
  duplicates: DuplicatePair[],
  topicFlow: TopicFlowYear[]
): Finding[] {
  const findings: Finding[] = [];
  const clusterById = new Map(clusters.map((c) => [c.id, c]));

  findings.push({
    id: "summary",
    kind: "summary",
    titleVi: "Tóm tắt cấu trúc hồ sơ",
    descriptionVi: buildTemplateSummary(username, clusters),
    relatedRepos: [],
    relatedClusterIds: clusters.filter((c) => !c.isUncertain).map((c) => c.id)
  });

  for (const bridge of bridges.slice(0, 3)) {
    const c1 = clusterById.get(bridge.primaryClusterId);
    const c2 = clusterById.get(bridge.secondaryClusterId);
    if (!c1 || !c2) continue;
    findings.push({
      id: `bridge-${bridge.repoName}`,
      kind: "bridge",
      titleVi: `Repo cầu nối: ${bridge.repoName}`,
      descriptionVi: `Nằm giữa chòm "${c1.labelVi}" (${bridge.primarySimilarity}) và chòm "${c2.labelVi}" (${bridge.secondarySimilarity}).`,
      relatedRepos: [bridge.repoName],
      relatedClusterIds: [c1.id, c2.id]
    });
  }

  for (const c of clusters) {
    if (!c.isDormant) continue;
    const monthStr = c.lastPushedAt ? c.lastPushedAt.slice(0, 7) : "trước đây";
    findings.push({
      id: `dormant-${c.id}`,
      kind: "dormant",
      titleVi: `Chòm sao đã tạm lắng: ${c.labelVi}`,
      descriptionVi: `Cụm gồm ${c.repoNames.length} repo, lần cập nhật gần nhất vào ${monthStr}.`,
      relatedRepos: c.repoNames,
      relatedClusterIds: [c.id]
    });
  }

  for (const dup of duplicates.slice(0, 3)) {
    findings.push({
      id: `dup-${dup.repoA}-${dup.repoB}`,
      kind: "duplicate",
      titleVi: `Cặp repo rất gần nhau`,
      descriptionVi: `${dup.repoA} và ${dup.repoB} có độ giống ${dup.similarity}.`,
      relatedRepos: [dup.repoA, dup.repoB],
      relatedClusterIds: []
    });
  }

  if (topicFlow.length >= 2) {
    const first = topicFlow[0];
    const latest = topicFlow[topicFlow.length - 1];
    const topLatestCid = Object.entries(latest.clusterShares).sort((a, b) => b[1] - a[1])[0]?.[0];
    const topCluster = topLatestCid !== undefined ? clusterById.get(Number(topLatestCid)) : undefined;
    if (topCluster) {
      findings.push({
        id: "topic-shift",
        kind: "shift",
        titleVi: `Dòng chảy chủ đề ${first.year}–${latest.year}`,
        descriptionVi: `Năm ${latest.year}, nhóm nổi bật nhất là "${topCluster.labelVi}" chiếm ${Math.round(
          (latest.clusterShares[topCluster.id] ?? 0) * 100
        )}% repo hoạt động.`,
        relatedRepos: topCluster.repoNames,
        relatedClusterIds: [topCluster.id]
      });
    }
  }

  return findings;
}

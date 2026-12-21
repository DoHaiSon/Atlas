import type { Cluster, ClusterComparisonMatch, ProfileComparison, AtlasData } from "./types.js";

function jaccardSets(a: string[], b: string[]): { score: number; shared: string[] } {
  const setA = new Set(a);
  const setB = new Set(b);
  const shared: string[] = [];
  for (const item of setA) {
    if (setB.has(item)) shared.push(item);
  }
  const union = setA.size + setB.size - shared.length;
  return {
    score: union > 0 ? shared.length / union : 0,
    shared
  };
}

export function compareProfiles(atlasA: AtlasData, atlasB: AtlasData): ProfileComparison {
  const validA = atlasA.clusters.filter((c) => !c.isUncertain);
  const validB = atlasB.clusters.filter((c) => !c.isUncertain);

  const sharedMatches: ClusterComparisonMatch[] = [];
  const matchedA = new Set<number>();
  const matchedB = new Set<number>();

  for (const cA of validA) {
    let bestB: Cluster | null = null;
    let bestScore = 0;
    let bestShared: string[] = [];

    for (const cB of validB) {
      const { score, shared } = jaccardSets(cA.keywords, cB.keywords);
      if (score > bestScore) {
        bestScore = score;
        bestB = cB;
        bestShared = shared;
      }
    }

    if (bestB && bestShared.length > 0 && bestScore >= 0.15) {
      matchedA.add(cA.id);
      matchedB.add(bestB.id);
      sharedMatches.push({
        clusterAId: cA.id,
        clusterALabel: cA.labelVi,
        clusterBId: bestB.id,
        clusterBLabel: bestB.labelVi,
        similarity: +bestScore.toFixed(3),
        sharedKeywords: bestShared
      });
    }
  }

  const uniqueToA = validA.filter((c) => !matchedA.has(c.id));
  const uniqueToB = validB.filter((c) => !matchedB.has(c.id));

  const summaryVi =
    sharedMatches.length > 0
      ? `${atlasA.username} và ${atlasB.username} có ${sharedMatches.length} cặp chòm sao giao nhau (${sharedMatches
          .slice(0, 2)
          .map((m) => m.sharedKeywords.join(", "))
          .join(" / ")}).`
      : `${atlasA.username} và ${atlasB.username} có ít chủ đề trùng nhau theo từ khóa chòm sao.`;

  return {
    userA: atlasA.username,
    userB: atlasB.username,
    sharedMatches,
    uniqueToA,
    uniqueToB,
    summaryVi
  };
}

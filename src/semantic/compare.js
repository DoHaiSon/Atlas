/**
 * Compute Jaccard similarity and shared entries between two collections.
 *
 * Parameters
 * ----------
 * a
 *     First array of string tokens.
 * b
 *     Second array of string tokens.
 *
 * Returns
 * -------
 * result
 *     Object containing Jaccard score and array of shared items.
 */
function jaccardSets(a, b) {
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = [];
  for (const item of setA) {
    if (setB.has(item)) shared.push(item);
  }
  const union = setA.size + setB.size - shared.length;
  return {
    score: union > 0 ? shared.length / union : 0,
    shared,
  };
}

/**
 * Compare two analyzed GitHub profile atlases by overlapping cluster keywords.
 *
 * Parameters
 * ----------
 * atlasA
 *     First AtlasData object to compare.
 * atlasB
 *     Second AtlasData object to compare.
 *
 * Returns
 * -------
 * comparison
 *     Object with userA, userB, sharedMatches, uniqueToA, uniqueToB, and English summary.
 */
export function compareProfiles(atlasA, atlasB) {
  const validA = atlasA.clusters.filter((cluster) => !cluster.isUncertain);
  const validB = atlasB.clusters.filter((cluster) => !cluster.isUncertain);
  const sharedMatches = [];
  const matchedA = new Set();
  const matchedB = new Set();

  for (const cA of validA) {
    let bestB = null;
    let bestScore = 0;
    let bestShared = [];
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
        clusterALabel: cA.label,
        clusterBId: bestB.id,
        clusterBLabel: bestB.label,
        similarity: +bestScore.toFixed(3),
        sharedKeywords: bestShared,
      });
    }
  }

  const uniqueToA = validA.filter((cluster) => !matchedA.has(cluster.id));
  const uniqueToB = validB.filter((cluster) => !matchedB.has(cluster.id));
  const pairUnit = sharedMatches.length === 1 ? "pair" : "pairs";
  const summary =
    sharedMatches.length > 0
      ? `${atlasA.username} and ${atlasB.username} share ${sharedMatches.length} overlapping cluster ${pairUnit} (${sharedMatches
          .slice(0, 2)
          .map((match) => match.sharedKeywords.join(", "))
          .join(" / ")}).`
      : `${atlasA.username} and ${atlasB.username} have little topic overlap based on cluster keywords.`;

  return {
    userA: atlasA.username,
    userB: atlasB.username,
    sharedMatches,
    uniqueToA,
    uniqueToB,
    summary,
  };
}

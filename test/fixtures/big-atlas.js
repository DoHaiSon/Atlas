/**
 * A large test profile made from the bundled samples, for metropolis checks.
 * Repo names get the sample's user as prefix; clusters keep their own ids
 * shifted per copy. No network.
 */
import fs from "node:fs";
import path from "node:path";

const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../public/data");
const SAMPLES = ["simonw", "BurntSushi", "karpathy", "DoHaiSon"];

/**
 * Build an atlas with `count` repos.
 *
 * Parameters
 * ----------
 * count
 *     Number of repos (default 300).
 *
 * Returns
 * -------
 * atlas
 *     AtlasData object (no similarity matrix).
 */
export function makeBigAtlas(count = 300) {
  const sources = SAMPLES.map((u) => JSON.parse(fs.readFileSync(path.join(DATA, `${u}.atlas.json`), "utf8")));
  const nodes = [];
  const clusters = [];
  let clusterOffset = 0;
  for (let round = 0; nodes.length < count; round += 1) {
    for (const src of sources) {
      if (nodes.length >= count) break;
      const tag = round ? `${src.username}${round + 1}` : src.username;
      const ids = new Map();
      for (const c of src.clusters) ids.set(c.id, clusterOffset + c.id);
      const taken = [];
      for (const n of src.nodes) {
        if (nodes.length >= count) break;
        const repoName = `${tag}-${n.repoName}`;
        taken.push(repoName);
        nodes.push({ ...n, repoName, clusterId: ids.has(n.clusterId) ? ids.get(n.clusterId) : -1 });
      }
      const nameOf = (r) => `${tag}-${r}`;
      for (const c of src.clusters) {
        const repoNames = c.repoNames.map(nameOf).filter((r) => taken.includes(r));
        if (repoNames.length) clusters.push({ ...c, id: ids.get(c.id), repoNames });
      }
      clusterOffset += Math.max(0, ...src.clusters.map((c) => c.id)) + 1;
    }
  }
  const base = sources[sources.length - 1];
  return {
    ...base,
    username: "DoHaiSon",
    repoCount: nodes.length,
    summary: `Test profile with ${nodes.length} repos.`,
    nodes,
    clusters,
    dependencyEdges: [],
    bridgeRepos: [],
    duplicatePairs: [],
    topicFlow: [],
    findings: [],
    similarityMatrix: null,
    stats: { ...base.stats, repoCount: nodes.length, publicRepos: nodes.length },
  };
}

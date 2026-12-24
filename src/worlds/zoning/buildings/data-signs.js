/**
 * Plain rules for the small signs a building carries about its repo:
 * boarded windows when archived, a suburb for forks, road cones for open
 * issues, a shop sign with the first topic, a roof flag for a licence, a lit
 * billboard for a website and a beacon on the three most starred repos.
 */

export const MAX_CONES = 6;
export const BEACON_COUNT = 3;

/**
 * True when the repo is a fork of someone else's repo.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node.
 *
 * Returns
 * -------
 * fork
 *     Boolean.
 */
export function isForkNode(node) {
  if (typeof node?.fork === "boolean") return node.fork;
  return node?.typeId === "fork-or-mirror";
}

/**
 * Number of road cones for a count of open issues: none for zero, then one
 * more for each doubling, capped at MAX_CONES.
 *
 * Parameters
 * ----------
 * openIssues
 *     Open issue count.
 *
 * Returns
 * -------
 * cones
 *     Integer in [0, MAX_CONES].
 */
export function coneCount(openIssues) {
  const n = Math.max(0, Math.floor(Number(openIssues) || 0));
  if (n === 0) return 0;
  return Math.min(MAX_CONES, 1 + Math.floor(Math.log2(n)));
}

/**
 * Short text for a shop sign: the first topic, with hyphens as spaces.
 *
 * Parameters
 * ----------
 * topics
 *     Topic list, or undefined.
 *
 * Returns
 * -------
 * text
 *     Up to 18 characters, or null without topics.
 */
export function shopSignText(topics) {
  const first = Array.isArray(topics) ? topics.find((t) => typeof t === "string" && t.trim()) : null;
  if (!first) return null;
  const text = first.trim().replace(/[-_]+/g, " ");
  return text.length > 18 ? `${text.slice(0, 17)}…` : text;
}

/**
 * Host name of a homepage URL for the billboard.
 *
 * Parameters
 * ----------
 * homepage
 *     Homepage URL, or null.
 *
 * Returns
 * -------
 * host
 *     Host without "www.", or null when there is no valid http(s) URL.
 */
export function billboardText(homepage) {
  if (typeof homepage !== "string" || !homepage.trim()) return null;
  const raw = homepage.trim();
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    const host = url.hostname.replace(/^www\./, "");
    if (!host.includes(".")) return null;
    return host.length > 22 ? `${host.slice(0, 21)}…` : host;
  } catch {
    return null;
  }
}

/**
 * Names of the most starred repos that get a beacon.
 *
 * Parameters
 * ----------
 * nodes
 *     Atlas nodes.
 * count
 *     How many beacons.
 *
 * Returns
 * -------
 * names
 *     Set of repo names, most stars first; repos with no stars never get one.
 */
export function beaconRepos(nodes, count = BEACON_COUNT) {
  const ranked = (nodes ?? [])
    .filter((n) => (Number(n?.stars) || 0) > 0)
    .sort((a, b) => (Number(b.stars) || 0) - (Number(a.stars) || 0) || String(a.repoName).localeCompare(String(b.repoName)));
  return new Set(ranked.slice(0, count).map((n) => n.repoName));
}

/**
 * All the data signs one building shows.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node.
 * beacons
 *     Set from beaconRepos().
 *
 * Returns
 * -------
 * signs
 *     { archived, fork, cones, shop, flag, billboard, beacon }; shop and
 *     billboard are text or null.
 */
export function buildingSigns(node, beacons = new Set()) {
  return {
    archived: Boolean(node?.archived),
    fork: isForkNode(node),
    cones: coneCount(node?.openIssues),
    shop: shopSignText(node?.topics),
    flag: Boolean(node?.license),
    billboard: billboardText(node?.homepage),
    beacon: beacons.has(node?.repoName),
  };
}

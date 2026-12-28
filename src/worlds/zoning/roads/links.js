/**
 * Which districts get a road between them, and why.
 *
 * A road joins two districts only when the analysis links them: related repos
 * on both sides (one uses or documents the other, rare shared dependencies,
 * topics or words, a fork) or a bridge repo that belongs to both. Nothing else (distance, language alone)
 * makes a road. Traffic reads the same relation edges.
 */

import { reasonLine } from "../../../semantic/relations.js";

const LIST_MAX = 3;
// Strongest kinds of reason first.
const ORDER = ["fork", "uses", "docs", "demo", "template", "tests", "copy", "plugin", "version", "builds", "mentions", "dependency", "topics", "family", "about", "readme"];

const STRUCTURAL_KINDS = new Set([
  "fork",
  "uses",
  "docs",
  "demo",
  "template",
  "tests",
  "copy",
  "plugin",
  "version",
  "builds",
  "mentions",
]);
const RARE_KINDS = new Set(["dependency", "topics", "family"]);

const TIER_WEIGHT = {
  structural: 1.35,
  rare: 1.15,
  text: 0.75,
};

const DIMINISHING_FACTOR = 0.35;

/**
 * Determine the evidence weight multiplier for a relation edge.
 *
 * Parameters
 * ----------
 * why
 *     Filtered reason entries for an edge (excluding language-only entries).
 *
 * Returns
 * -------
 * multiplier
 *     Tier multiplier for structural (1.35), rare (1.15), or text-only (0.75) links.
 */
function evidenceMultiplier(why) {
  if (why.some((w) => STRUCTURAL_KINDS.has(w.kind))) return TIER_WEIGHT.structural;
  if (why.some((w) => RARE_KINDS.has(w.kind))) return TIER_WEIGHT.rare;
  return TIER_WEIGHT.text;
}

function rank(kind) {
  const i = ORDER.indexOf(kind);
  return i < 0 ? ORDER.length : i;
}

/** Pair key, smaller id first. */
export function linkKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * District pairs linked by the analysis.
 *
 * Parameters
 * ----------
 * edges
 *     Relation edges [{ source, target, score, why: [{ kind, items }] }] from
 *     buildRelations().edges(). Edges with only "language" in why are ignored.
 * districtOf
 *     Map repo name -> district id.
 * bridgeRepos
 *     [{ repoName, primaryClusterId, secondaryClusterId }] in district ids.
 *
 * Returns
 * -------
 * links
 *     [{ key, a, b, weight, strength, pairs, why: [{ kind, items }], bridges: [name] }],
 *     strongest first. strength is weight over the strongest link, in (0, 1].
 *     why merges the reasons of every related pair, ranked by cumulative weight
 *     per kind with ORDER as tie-breaker.
 */
export function districtLinks(edges, districtOf, bridgeRepos = []) {
  const byKey = new Map();
  const get = (da, db) => {
    const key = linkKey(da, db);
    let link = byKey.get(key);
    if (!link) {
      link = { key, a: da < db ? da : db, b: da < db ? db : da, weight: 0, pairs: 0, kinds: new Map(), bridges: [] };
      byKey.set(key, link);
    }
    return link;
  };

  const crossEdges = [];
  for (const e of edges ?? []) {
    const why = (e?.why ?? []).filter((w) => w && w.kind !== "language");
    if (why.length === 0) continue;
    const da = districtOf.get(e.source);
    const db = districtOf.get(e.target);
    if (da === undefined || db === undefined || da === db) continue;
    const baseWeight = Math.max(0.05, Number(e.score) || 0) * evidenceMultiplier(why);
    crossEdges.push({ da, db, why, baseWeight });
  }
  crossEdges.sort((x, y) => y.baseWeight - x.baseWeight);

  for (const { da, db, why, baseWeight } of crossEdges) {
    const link = get(da, db);
    const pairWeight = baseWeight / (1 + DIMINISHING_FACTOR * link.pairs);
    link.weight += pairWeight;
    link.pairs += 1;
    for (const w of why) {
      const entry = link.kinds.get(w.kind) ?? { items: new Set(), weight: 0 };
      entry.weight += pairWeight;
      for (const item of w.items ?? []) entry.items.add(item);
      link.kinds.set(w.kind, entry);
    }
  }

  for (const br of bridgeRepos ?? []) {
    const da = br?.primaryClusterId;
    const db = br?.secondaryClusterId;
    if (da === undefined || db === undefined || da === null || db === null || da === db) continue;
    const link = get(da, db);
    if (!link.bridges.includes(br.repoName)) {
      link.bridges.push(br.repoName);
      link.weight += 0.5;
    }
  }

  const links = [...byKey.values()].map((l) => ({
    key: l.key,
    a: l.a,
    b: l.b,
    weight: l.weight,
    pairs: l.pairs,
    bridges: l.bridges.sort(),
    why: [...l.kinds.entries()]
      .sort((x, y) => y[1].weight - x[1].weight || rank(x[0]) - rank(y[0]))
      .map(([kind, entry]) => ({ kind, items: [...entry.items].sort() })),
  }));
  links.sort((x, y) => y.weight - x.weight || x.key.localeCompare(y.key));
  const top = links[0]?.weight || 1;
  for (const l of links) l.strength = Math.max(0.15, Math.min(1, l.weight / top));
  return links;
}

/**
 * Road width from link strength: stronger links get wider roads.
 *
 * Parameters
 * ----------
 * strength
 *     Link strength in (0, 1].
 *
 * Returns
 * -------
 * width
 *     Width of the paved road in world units (1.7 to 2.7).
 */
export function roadWidth(strength) {
  const s = Math.max(0, Math.min(1, Number(strength) || 0));
  return +(1.7 + s * 1.0).toFixed(3);
}

function list(items) {
  const head = items.slice(0, LIST_MAX).join(", ");
  const rest = items.length - LIST_MAX;
  return rest > 0 ? `${head} +${rest}` : head;
}

/**
 * Short lines saying why a road is there, for the hover tooltip.
 *
 * Parameters
 * ----------
 * link
 *     districtLinks() entry, or null for a road out to the ring road.
 * t
 *     Translate function (key, params) -> text.
 *
 * Returns
 * -------
 * lines
 *     Up to three lines such as "Uses memchr" or "Shared rare deps: filterpy".
 */
export function linkReasonLines(link, t) {
  if (!link) return [t("road.alone")];
  const out = [];
  if (link.bridges.length) out.push(t("road.bridge", { list: list(link.bridges) }));
  for (const w of link.why) {
    const line = reasonLine(w, t);
    if (line) out.push(line);
  }
  return out.slice(0, 3);
}

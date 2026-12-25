/**
 * Which districts get a road between them, and why.
 *
 * A road joins two districts only when the analysis links them: related repos
 * on both sides (one uses or documents the other, rare shared dependencies,
 * topics or words, a fork) or a bridge repo that belongs to both. Nothing else (distance, language alone)
 * makes a road. Trains and traffic read the same relation edges.
 */

import { reasonLine } from "../../../semantic/relations.js";

const LIST_MAX = 3;
// Strongest kinds of reason first.
const ORDER = ["fork", "uses", "docs", "demo", "template", "tests", "copy", "plugin", "version", "builds", "mentions", "dependency", "topics", "family", "about", "readme"];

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
 *     why merges the reasons of every related pair, strongest kind first.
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

  for (const e of edges ?? []) {
    const why = (e?.why ?? []).filter((w) => w && w.kind !== "language");
    if (why.length === 0) continue;
    const da = districtOf.get(e.source);
    const db = districtOf.get(e.target);
    if (da === undefined || db === undefined || da === db) continue;
    const link = get(da, db);
    link.weight += Math.max(0.05, Number(e.score) || 0);
    link.pairs += 1;
    for (const w of why) {
      const items = link.kinds.get(w.kind) ?? new Set();
      for (const item of w.items ?? []) items.add(item);
      link.kinds.set(w.kind, items);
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
      .sort((x, y) => rank(x[0]) - rank(y[0]))
      .map(([kind, items]) => ({ kind, items: [...items].sort() })),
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

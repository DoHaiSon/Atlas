/**
 * Plain rules for the city-builder layer: which zone a repo belongs to, how
 * the info views colour a building, what services a district earns, how
 * traffic swells at rush hour and what a district's panel says. No three.js,
 * so every rule is unit-tested.
 */

/** Zone of each repo kind: docs and papers live, libraries trade, apps and tools make, configs serve. */
const ZONE_OF_TYPE = Object.freeze({
  "paper-code": "residential",
  "official-impl": "residential",
  "learning-impl": "residential",
  "notebook-experiments": "residential",
  "course-materials": "residential",
  "book-or-notes": "residential",
  "awesome-list": "residential",
  "profile-readme": "residential",
  library: "commercial",
  "sdk-wrapper": "commercial",
  plugin: "commercial",
  "browser-extension": "commercial",
  "editor-extension": "commercial",
  monorepo: "commercial",
  "web-app": "industrial",
  "api-backend": "industrial",
  "desktop-app": "industrial",
  "mobile-app": "industrial",
  "game-or-demo": "industrial",
  "cli-tool": "industrial",
  "bot-automation": "industrial",
  "scheduled-scraper": "industrial",
  "benchmark-eval": "industrial",
  "hardware-firmware": "industrial",
  "dotfiles-config": "utilities",
  "iac-devops": "utilities",
  "ci-action": "utilities",
  template: "utilities",
  dataset: "utilities",
});

/** Zone colours for the ground under each building (soft, so facades stay the focus). */
export const ZONE_COLORS = Object.freeze({
  residential: "#a7d7a0",
  commercial: "#9cc6ee",
  industrial: "#ecc97e",
  utilities: "#c6b0e6",
});

export const ZONE_IDS = Object.freeze(Object.keys(ZONE_COLORS));

/**
 * Zone of one repo from its kind.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node (reads typeId).
 *
 * Returns
 * -------
 * zone
 *     "residential", "commercial", "industrial", "utilities", or null for forks and unknown kinds.
 */
export function zoneOf(node) {
  return ZONE_OF_TYPE[node?.typeId] ?? null;
}

/**
 * Zone that holds at least 40% of a district's repos, if any.
 *
 * Parameters
 * ----------
 * nodes
 *     Atlas nodes of one district.
 *
 * Returns
 * -------
 * zone
 *     Zone id or null.
 */
export function mainZone(nodes = []) {
  const counts = new Map();
  for (const n of nodes) {
    const z = zoneOf(n);
    if (z) counts.set(z, (counts.get(z) ?? 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const z of ZONE_IDS) {
    const c = counts.get(z) ?? 0;
    if (c > bestCount) {
      best = z;
      bestCount = c;
    }
  }
  return nodes.length > 0 && bestCount / nodes.length >= 0.4 ? best : null;
}

// ---------- Info views ----------

/** Info views in menu order; "none" shows the city's own colours. */
export const VIEW_IDS = Object.freeze(["none", "zones", "activity", "stars", "issues", "age", "language"]);

/** Grey for buildings a view has nothing to say about. */
export const VIEW_NEUTRAL = "#b9bec6";

const DAY_MS = 86_400_000;

/** Discrete scales: upper bound of each step and its colour (last step is open). */
const SCALES = Object.freeze({
  activity: { unit: "days", steps: [30, 182, 365, 1095, Infinity], colors: ["#2b9348", "#80b918", "#f2c94c", "#f08a3c", "#9aa1ab"] },
  stars: { unit: "stars", steps: [0, 9, 99, 999, Infinity], colors: [VIEW_NEUTRAL, "#8fc1e8", "#3d8fd1", "#1f5fae", "#0d2f6e"] },
  issues: { unit: "issues", steps: [0, 2, 9, Infinity], colors: ["#43a047", "#f2c94c", "#f08a3c", "#d64545"] },
  age: { unit: "years", steps: [1, 3, 6, Infinity], colors: ["#fde68a", "#f5b041", "#c26a1b", "#6e3b14"] },
});

const time = (iso) => {
  const t = Date.parse(iso ?? "");
  return Number.isFinite(t) ? t : null;
};

/**
 * Shared numbers a view needs: the profile's latest push is "now", so the
 * same profile always gives the same colours.
 *
 * Parameters
 * ----------
 * nodes
 *     Atlas nodes.
 *
 * Returns
 * -------
 * ctx
 *     { now } in milliseconds, or { now: null } without dates.
 */
export function viewContext(nodes = []) {
  let now = null;
  for (const n of nodes) {
    const t = time(n?.pushedAt);
    if (t !== null && (now === null || t > now)) now = t;
  }
  return { now };
}

/**
 * Value a view reads from a repo, in the unit of its scale.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node.
 * view
 *     View id.
 * ctx
 *     viewContext() result.
 *
 * Returns
 * -------
 * value
 *     Number, or null when the repo has no such data.
 */
export function viewValue(node, view, ctx = {}) {
  if (view === "stars") return Number.isFinite(Number(node?.stars)) ? Math.max(0, Number(node.stars)) : null;
  if (view === "issues") return Number.isFinite(Number(node?.openIssues)) ? Math.max(0, Number(node.openIssues)) : null;
  if (view === "activity" || view === "age") {
    const t = time(view === "activity" ? node?.pushedAt : node?.createdAt);
    if (t === null || !Number.isFinite(ctx.now)) return null;
    const days = Math.max(0, (ctx.now - t) / DAY_MS);
    return view === "activity" ? days : days / 365.25;
  }
  return null;
}

/**
 * Step of a value on a view's scale.
 *
 * Parameters
 * ----------
 * view
 *     "activity", "stars", "issues" or "age".
 * value
 *     viewValue() result.
 *
 * Returns
 * -------
 * step
 *     Index into the scale, or -1 for no value.
 */
export function scaleStep(view, value) {
  const scale = SCALES[view];
  if (!scale || value === null || !Number.isFinite(value)) return -1;
  const i = scale.steps.findIndex((bound) => value <= bound);
  return i < 0 ? scale.steps.length - 1 : i;
}

/**
 * Colour of a building in an info view.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node.
 * view
 *     View id.
 * ctx
 *     viewContext() result.
 * languageColor
 *     ``(language) => hex`` for the language view.
 *
 * Returns
 * -------
 * color
 *     Hex string; null in the "none" view (keep the building's own colours).
 */
export function viewColor(node, view, ctx = {}, languageColor = () => VIEW_NEUTRAL) {
  if (!view || view === "none") return null;
  if (view === "zones") return ZONE_COLORS[zoneOf(node)] ?? VIEW_NEUTRAL;
  if (view === "language") return node?.language ? languageColor(node.language) : VIEW_NEUTRAL;
  const step = scaleStep(view, viewValue(node, view, ctx));
  return step < 0 ? VIEW_NEUTRAL : SCALES[view].colors[step];
}

/**
 * Legend rows for a view: a colour and a short label key with its numbers.
 *
 * Parameters
 * ----------
 * view
 *     View id.
 * nodes
 *     Atlas nodes (the language view lists the most used languages).
 * languageColor
 *     ``(language) => hex``.
 *
 * Returns
 * -------
 * rows
 *     Array of { color, key } (translation key) or { color, text }.
 */
export function viewLegend(view, nodes = [], languageColor = () => VIEW_NEUTRAL) {
  if (view === "zones") return ZONE_IDS.map((z) => ({ color: ZONE_COLORS[z], key: `view.zone.${z}` }));
  if (view === "language") {
    const counts = new Map();
    for (const n of nodes) if (n?.language) counts.set(n.language, (counts.get(n.language) ?? 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6);
    return top.map(([lang]) => ({ color: languageColor(lang), text: lang }));
  }
  const scale = SCALES[view];
  if (!scale) return [];
  return scale.colors.map((color, i) => ({ color, key: `view.${view}.${i}` }));
}

// ---------- Services ----------

/** Stars a district needs, in total, for a park. */
export const PARK_STARS = 20;

/**
 * Services a district earns from its repos, each only when the data says so:
 * a park for many stars, a school for a district of docs and papers, a water
 * tower where config repos serve the rest, a depot for a busy industrial area.
 *
 * Parameters
 * ----------
 * nodes
 *     Atlas nodes of one district.
 *
 * Returns
 * -------
 * services
 *     Array of ids from "park", "school", "tower", "depot", at most three.
 */
export function districtServices(nodes = []) {
  const zones = { residential: 0, commercial: 0, industrial: 0, utilities: 0 };
  let stars = 0;
  for (const n of nodes) {
    const z = zoneOf(n);
    if (z) zones[z] += 1;
    stars += Math.max(0, Number(n?.stars) || 0);
  }
  const total = nodes.length;
  const out = [];
  if (stars >= PARK_STARS) out.push("park");
  if (total > 0 && zones.residential >= 2 && zones.residential / total >= 0.4) out.push("school");
  if (zones.utilities >= 1) out.push("tower");
  if (zones.industrial >= 3) out.push("depot");
  return out.slice(0, 3);
}

// ---------- Rush hours ----------

/**
 * How busy the roads are at a time of day: rush hours at dawn and dusk,
 * quiet in the middle of the night.
 *
 * Parameters
 * ----------
 * phase
 *     Day phase from life/: 0 noon, 0.25 dusk, 0.5 midnight, 0.75 dawn (wraps).
 *
 * Returns
 * -------
 * factor
 *     About 0.45 at midnight, 1 at noon, up to 1.6 at rush hour.
 */
export function rushAt(phase) {
  const p = ((Number(phase) % 1) + 1) % 1;
  const bump = (c) => {
    const d = Math.min(Math.abs(p - c), 1 - Math.abs(p - c));
    return Math.exp(-((d / 0.05) ** 2));
  };
  const quiet = Math.exp(-(((Math.min(Math.abs(p - 0.5), 1 - Math.abs(p - 0.5))) / 0.12) ** 2));
  return 1 + 0.6 * Math.max(bump(0.23), bump(0.77)) - 0.55 * quiet;
}

/**
 * Cars shown on a road at rush factor ``k``: never more than its lane holds.
 *
 * Parameters
 * ----------
 * base
 *     Cars the timeline gives the road.
 * k
 *     rushAt() result.
 * cap
 *     Cars the road has room for.
 *
 * Returns
 * -------
 * count
 *     Integer.
 */
export function rushCount(base, k, cap) {
  const b = Math.max(0, Math.floor(Number(base) || 0));
  if (b === 0) return 0;
  return Math.max(1, Math.min(cap, Math.round(b * k)));
}

// ---------- District panel ----------

/**
 * Numbers for a district's panel.
 *
 * Parameters
 * ----------
 * nodes
 *     Atlas nodes of the district.
 * ctx
 *     viewContext() result (for "active this year").
 *
 * Returns
 * -------
 * stats
 *     { repos, stars, issues, active, languages: top three names, zones: { zone: count } }.
 */
export function districtStats(nodes = [], ctx = {}) {
  const langs = new Map();
  const zones = {};
  let stars = 0;
  let issues = 0;
  let active = 0;
  for (const n of nodes) {
    stars += Math.max(0, Number(n?.stars) || 0);
    issues += Math.max(0, Number(n?.openIssues) || 0);
    const days = viewValue(n, "activity", ctx);
    if (days !== null && days <= 365) active += 1;
    if (n?.language) langs.set(n.language, (langs.get(n.language) ?? 0) + 1);
    const z = zoneOf(n);
    if (z) zones[z] = (zones[z] ?? 0) + 1;
  }
  const languages = [...langs.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([l]) => l);
  return { repos: nodes.length, stars, issues, active, languages, zones };
}

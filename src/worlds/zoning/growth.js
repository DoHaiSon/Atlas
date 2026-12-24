/**
 * How the city looks in a given year: which buildings stand, how tall they
 * are, whether their lights are on, where cranes work, which districts and
 * roads exist and how much traffic each road carries.
 *
 * Plain functions over buildTimeline() and buildRelations() results, no three.js.
 */

/** Share of full height a building has in the year its repo starts. */
export const MIN_SCALE = 0.22;

/** Cars a single road or bridge can carry at most. */
export const MAX_CARS = 3;

const STATE_WEIGHT = Object.freeze({ active: 1, slowing: 0.5, dormant: 0.12, none: 0 });

/**
 * Look of one repo's building in one year.
 *
 * Parameters
 * ----------
 * repo
 *     One entry of timeline.repos, or null when the repo has no timeline.
 * year
 *     Year shown.
 *
 * Returns
 * -------
 * look
 *     { exists, scale, lit, crane, dormant, state }. scale is the share of the
 *     final height, lit 1 (on) to 0 (off).
 */
export function repoLookAt(repo, year) {
  // No dates at all: the repo has always been there, as it is today.
  if (!repo || repo.activeFrom === null || repo.activeFrom === undefined) {
    return { exists: true, scale: 1, lit: 1, crane: false, dormant: false, state: "unknown" };
  }
  const state = repo.state(year);
  if (state === "none") {
    return { exists: false, scale: 0, lit: 0, crane: false, dormant: false, state };
  }
  const size = Math.max(0, Math.min(1, repo.sizeAt(year)));
  const scale = +(MIN_SCALE + (1 - MIN_SCALE) * size).toFixed(4);
  const lit = state === "active" ? 1 : state === "slowing" ? 0.75 : 0;
  return { exists: true, scale, lit, crane: state === "active", dormant: state === "dormant", state };
}

/**
 * Whole-city state for one year.
 *
 * Parameters
 * ----------
 * city
 *     { repos: [name], districts: [{ id, repos: [name] }], routes: [{ fromId, toId }] }.
 * timeline
 *     buildTimeline() result, or null (everything shows as today).
 * year
 *     Year shown.
 *
 * Returns
 * -------
 * frame
 *     { repos: Map name -> look, districts: Map id -> { exists, active, activeRepos, standing },
 *     routes: [{ exists }] } in the order given.
 */
export function cityAt(city, timeline, year) {
  const repos = new Map();
  for (const name of city.repos ?? []) {
    repos.set(name, repoLookAt(timeline?.repos?.get(name) ?? null, year));
  }
  const districts = new Map();
  for (const d of city.districts ?? []) {
    let standing = 0;
    let activeRepos = 0;
    for (const name of d.repos ?? []) {
      const look = repos.get(name) ?? repoLookAt(null, year);
      if (look.exists) standing += 1;
      if (look.state === "active") activeRepos += 1;
    }
    districts.set(d.id, { exists: standing > 0, active: activeRepos > 0, activeRepos, standing });
  }
  const routes = (city.routes ?? []).map((r) => ({
    exists: Boolean(districts.get(r.fromId)?.exists && districts.get(r.toId)?.exists),
  }));
  return { repos, districts, routes };
}

/**
 * Cars per route: relations between repos at the two ends bring traffic, more
 * when both ends are active; a road between two active districts always gets one.
 *
 * Parameters
 * ----------
 * routes
 *     [{ fromId, toId }] roads and bridges between districts.
 * edges
 *     Relation edges [{ source, target, score }] from buildRelations().edges().
 * districtOf
 *     Map repo name -> district id.
 * frame
 *     cityAt() result for the year shown.
 *
 * Returns
 * -------
 * cars
 *     Array of car counts (0..MAX_CARS), one per route.
 */
export function trafficAt(routes, edges, districtOf, frame) {
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const weight = new Map();
  for (const e of edges ?? []) {
    const da = districtOf.get(e.source);
    const db = districtOf.get(e.target);
    if (da === undefined || db === undefined || da === db) continue;
    const la = frame.repos.get(e.source);
    const lb = frame.repos.get(e.target);
    if (!la?.exists || !lb?.exists) continue;
    const w = Math.min(STATE_WEIGHT[la.state] ?? 1, STATE_WEIGHT[lb.state] ?? 1);
    const key = pairKey(da, db);
    weight.set(key, (weight.get(key) ?? 0) + w);
  }
  return routes.map((r, i) => {
    if (!frame.routes[i]?.exists) return 0;
    const a = frame.districts.get(r.fromId);
    const b = frame.districts.get(r.toId);
    const both = Boolean(a?.active && b?.active);
    const rel = weight.get(pairKey(r.fromId, r.toId)) ?? 0;
    const cars = Math.round(rel * 1.5) + (both ? 1 : 0);
    return Math.max(0, Math.min(MAX_CARS, cars));
  });
}

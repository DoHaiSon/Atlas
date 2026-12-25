/**
 * What the city has built in a given year, beyond its buildings: open roads,
 * the railway and its stations, train lines, how many buses, boats, flocks and
 * chimneys show, which lamps are lit, and how far the farms and villages
 * around the city have spread.
 *
 * Plain functions over buildTimeline() and buildRelations() results, no three.js.
 */
import { cityAt } from "../growth.js";
import { lifeBudget } from "../life/plan.js";

/** Chimneys that smoke at most (life/ draws this many). */
export const MAX_SMOKE = 14;
/** Train cars at most per line. */
export const MAX_CARS_PER_TRAIN = 3;

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Relation weight between district pairs, counting only repos standing in a year.
 *
 * Parameters
 * ----------
 * edges
 *     [{ source, target, score }].
 * districtOf
 *     Map repo name -> district id.
 * standing
 *     (name) -> boolean, or null to count every edge.
 *
 * Returns
 * -------
 * weights
 *     Map pair key -> summed score.
 */
export function pairWeights(edges, districtOf, standing = null) {
  const out = new Map();
  for (const e of edges ?? []) {
    const da = districtOf.get(e.source);
    const db = districtOf.get(e.target);
    if (da === undefined || db === undefined || da === db) continue;
    if (standing && (!standing(e.source) || !standing(e.target))) continue;
    const key = pairKey(da, db);
    out.set(key, (out.get(key) ?? 0) + (Number(e.score) || 0));
  }
  return out;
}

/**
 * Everything as it is today: used when there is no timeline.
 */
function fullInfra(layout, budget) {
  const districts = new Map((layout.districts ?? []).map((d) => [d.id, { exists: true, active: true, standing: (d.repos ?? []).length, share: 1 }]));
  const lines = (layout.lines ?? []).map(() => ({ open: true, cars: MAX_CARS_PER_TRAIN }));
  const stations = new Set();
  for (const l of layout.lines ?? []) {
    stations.add(l.fromId);
    stations.add(l.toId);
  }
  return {
    year: null,
    growth: 1,
    districts,
    routes: (layout.routes ?? []).map(() => true),
    lines,
    rail: lines.length > 0,
    railFull: true,
    stations,
    buses: budget.buses,
    boats: budget.boats,
    flocks: budget.flocks,
    smoke: MAX_SMOKE,
  };
}

/**
 * What exists in one year.
 *
 * Parameters
 * ----------
 * timeline
 *     buildTimeline() result, or null (everything shows as today).
 * relations
 *     buildRelations() result ({ edges(k) }) or a plain array of edges, or null.
 * layout
 *     { districts: [{ id, repos: [name] }], routes: [{ fromId, toId }],
 *       lines: [{ fromId, toId }] (candidate train lines, strongest first), repoCount }.
 * year
 *     Year or month (months.js time value) shown; null or out of range shows the latest.
 *
 * Returns
 * -------
 * infra
 *     { year, growth, districts: Map id -> { exists, active, standing, share },
 *       routes: [open], lines: [{ open, cars }], rail, railFull, stations: Set of district ids,
 *       buses, boats, flocks, smoke }.
 *     growth is the share of today's repos standing (0..1); share per district likewise.
 *     A train line opens once both its districts stand and a related pair of repos
 *     links them; the rail and stations exist only along open lines.
 */
export function infraForYear(timeline, relations, layout, year) {
  const repoNames = [];
  const districtOf = new Map();
  for (const d of layout.districts ?? []) {
    for (const name of d.repos ?? []) {
      repoNames.push(name);
      districtOf.set(name, d.id);
    }
  }
  const budget = lifeBudget(layout.repoCount ?? repoNames.length);
  // Months when the timeline has them (a fraction of a year each), else whole years.
  const years = timeline?.months?.length ? timeline.months : timeline?.years ?? [];
  if (!years.length) return fullInfra(layout, budget);
  const last = years[years.length - 1];
  const y = Number.isFinite(Number(year)) && year !== null ? Math.max(years[0], Math.min(last, Number(year))) : last;

  const city = { repos: repoNames, districts: layout.districts ?? [], routes: layout.routes ?? [] };
  const frame = cityAt(city, timeline, y);
  const today = y === last ? frame : cityAt(city, timeline, last);

  let edges = [];
  try {
    edges = Array.isArray(relations) ? relations : relations ? relations.edges(3) : [];
  } catch {
    edges = [];
  }

  // Districts: share of the repos that stand today.
  const districts = new Map();
  let standing = 0;
  let standingToday = 0;
  let active = 0;
  let activeToday = 0;
  for (const d of layout.districts ?? []) {
    const now = frame.districts.get(d.id);
    const end = today.districts.get(d.id);
    standing += now.standing;
    standingToday += end.standing;
    active += now.activeRepos;
    activeToday += end.activeRepos;
    districts.set(d.id, {
      exists: now.exists,
      active: now.active,
      standing: now.standing,
      share: end.standing ? Math.min(1, now.standing / end.standing) : 1,
    });
  }
  const growth = standingToday ? Math.min(1, standing / standingToday) : 1;

  // Train lines: both ends stand and related repos at both ends stand. Cars grow with the link.
  const exists = (name) => frame.repos.get(name)?.exists ?? false;
  const weightNow = pairWeights(edges, districtOf, exists);
  const weightToday = pairWeights(edges, districtOf, null);
  const lines = (layout.lines ?? []).map((l) => {
    const both = Boolean(districts.get(l.fromId)?.exists && districts.get(l.toId)?.exists);
    const key = pairKey(l.fromId, l.toId);
    const w = weightNow.get(key) ?? 0;
    const open = both && (w > 0 || y === last);
    const full = weightToday.get(key) || w || 1;
    const cars = open ? Math.max(1, Math.min(MAX_CARS_PER_TRAIN, Math.round((MAX_CARS_PER_TRAIN * w) / full) || 1)) : 0;
    return { open, cars: y === last && open ? MAX_CARS_PER_TRAIN : cars };
  });
  const stations = new Set();
  (layout.lines ?? []).forEach((l, i) => {
    if (!lines[i].open) return;
    stations.add(l.fromId);
    stations.add(l.toId);
  });
  const openLines = lines.filter((l) => l.open).length;
  const routes = frame.routes.map((r) => r.exists);

  // Movers follow the city: buses follow repos active that year, the rest the repos standing.
  const scaled = (max, share, floor = 0) => Math.max(floor, Math.min(max, Math.round(max * share)));
  const activeShare = activeToday ? active / activeToday : active > 0 ? 1 : 0;
  const anyRoad = routes.some(Boolean);
  return {
    year: y,
    growth,
    districts,
    routes,
    lines,
    rail: openLines > 0,
    railFull: openLines > 0 && openLines === lines.length,
    stations,
    buses: anyRoad && active > 0 ? scaled(budget.buses, activeShare, budget.buses ? 1 : 0) : 0,
    boats: scaled(budget.boats, growth, 1),
    flocks: scaled(budget.flocks, growth, 1),
    smoke: scaled(MAX_SMOKE, growth),
  };
}

/**
 * Which pieces of the oval railway stand: the arcs that open lines run along,
 * or the whole oval once every line is open.
 *
 * Parameters
 * ----------
 * ring
 *     ringRail() result ({ cum, length }), or null.
 * lines
 *     railLines() result ([{ start, dir, length }]).
 * open
 *     [boolean] per line, or the infra lines ([{ open }]).
 *
 * Returns
 * -------
 * segments
 *     [boolean] per ring segment (ring.cum.length - 1 entries).
 */
export function railSegmentsOpen(ring, lines, open) {
  if (!ring) return [];
  const n = ring.cum.length - 1;
  const isOpen = (i) => Boolean(typeof open?.[i] === "object" ? open[i]?.open : open?.[i]);
  const all = lines.length > 0 && lines.every((_, i) => isOpen(i));
  const out = new Array(n).fill(all);
  if (all) return out;
  const L = ring.length;
  for (let k = 0; k < lines.length; k += 1) {
    if (!isOpen(k)) continue;
    const { start, dir, length } = lines[k];
    for (let i = 0; i < n; i += 1) {
      const mid = (ring.cum[i] + ring.cum[i + 1]) / 2;
      // Arc length from the line's first station to this segment, in the line's direction.
      let d = dir > 0 ? mid - start : start - mid;
      d = ((d % L) + L) % L;
      if (d <= length + 1.5 || d >= L - 1.5) out[i] = true;
    }
  }
  return out;
}

/**
 * Order in which new pieces of a ring are laid: each run of new pieces from
 * its first piece on, so track grows from one end instead of all at once.
 *
 * Parameters
 * ----------
 * fresh
 *     Indices of pieces that just opened.
 * count
 *     Pieces in the ring.
 *
 * Returns
 * -------
 * order
 *     The same indices, in laying order.
 */
export function layOrder(fresh, count) {
  const set = new Set(fresh);
  if (set.size === 0) return [];
  const starts = [...set].filter((i) => !set.has((i - 1 + count) % count)).sort((a, b) => a - b);
  if (starts.length === 0) starts.push(Math.min(...set));
  const out = [];
  for (const s of starts) {
    let i = s;
    while (set.has(i)) {
      out.push(i);
      set.delete(i);
      i = (i + 1) % count;
    }
  }
  return out;
}

/**
 * Ease a number toward a target, so land and lights grow smoothly when the year moves.
 *
 * Parameters
 * ----------
 * current, target
 *     Values.
 * dt
 *     Seconds since the last frame; 0 or less snaps.
 * rate
 *     Speed, higher is faster.
 *
 * Returns
 * -------
 * value
 *     New value.
 */
export function easeToward(current, target, dt, rate = 3.2) {
  if (!(dt > 0)) return target;
  const next = current + (target - current) * (1 - Math.exp(-dt * rate));
  return Math.abs(target - next) < 0.002 ? target : next;
}

/**
 * Tie the year to life/ and land/: one call per year change.
 *
 * Parameters
 * ----------
 * options
 *     { timeline, relations, layout ({ districts, nodePlacements }), routes, life, land, parts }.
 *     life, land and each of parts take applyInfra(infra, { snap, settle }); parts may
 *     also have update(dt) and dispose(). settle: a jump, move fast.
 *
 * Returns
 * -------
 * hook
 *     { apply(time, { snap, settle }), current(), update(dt), dispose() }.
 */
export function createInfraHook({ timeline, relations, layout, routes, life, land, parts = [] }) {
  const districts = (layout.districts ?? []).map((d) => ({ id: d.id, repos: (d.buildings ?? []).map((b) => b.node.repoName) }));
  const shape = {
    districts,
    routes: routes ?? [],
    lines: life?.railLines?.() ?? [],
    repoCount: (layout.nodePlacements ?? []).length,
  };
  let last = null;
  return {
    apply(year, { snap = false, settle = false } = {}) {
      last = infraForYear(timeline, relations, shape, year);
      life?.applyInfra?.(last, { snap, settle });
      land?.applyInfra?.(last, { snap, settle });
      for (const p of parts) p?.applyInfra?.(last, { snap, settle });
      return last;
    },
    current: () => last,
    update(dt) {
      for (const p of parts) p?.update?.(dt);
    },
    dispose() {
      for (const p of parts) p?.dispose?.();
    },
  };
}

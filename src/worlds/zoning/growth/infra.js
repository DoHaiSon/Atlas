/**
 * What the city has built in a given year, beyond its buildings: open roads,
 * how many buses, boats, flocks and chimneys show, which lamps are lit, and
 * how far the farms and villages around the city have spread.
 *
 * Plain functions over buildTimeline() results, no three.js.
 */
import { cityAt } from "../growth.js";
import { lifeBudget } from "../life/plan.js";

/** Chimneys that smoke at most (life/ draws this many). */
export const MAX_SMOKE = 14;

/**
 * Everything as it is today: used when there is no timeline.
 */
function fullInfra(layout, budget) {
  const districts = new Map((layout.districts ?? []).map((d) => [d.id, { exists: true, active: true, standing: (d.repos ?? []).length, share: 1 }]));
  return {
    year: null,
    growth: 1,
    districts,
    routes: (layout.routes ?? []).map(() => true),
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
 * layout
 *     { districts: [{ id, repos: [name] }], routes: [{ fromId, toId }], repoCount }.
 * year
 *     Year or month (months.js time value) shown; null or out of range shows the latest.
 *
 * Returns
 * -------
 * infra
 *     { year, growth, districts: Map id -> { exists, active, standing, share },
 *       routes: [open], buses, boats, flocks, smoke }.
 *     growth is the share of today's repos standing (0..1); share per district likewise.
 */
export function infraForYear(timeline, layout, year) {
  const repoNames = (layout.districts ?? []).flatMap((d) => d.repos ?? []);
  const budget = lifeBudget(layout.repoCount ?? repoNames.length);
  // Months when the timeline has them (a fraction of a year each), else whole years.
  const years = timeline?.months?.length ? timeline.months : timeline?.years ?? [];
  if (!years.length) return fullInfra(layout, budget);
  const last = years[years.length - 1];
  const y = Number.isFinite(Number(year)) && year !== null ? Math.max(years[0], Math.min(last, Number(year))) : last;

  const city = { repos: repoNames, districts: layout.districts ?? [], routes: layout.routes ?? [] };
  const frame = cityAt(city, timeline, y);
  const today = y === last ? frame : cityAt(city, timeline, last);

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
    buses: anyRoad && active > 0 ? scaled(budget.buses, activeShare, budget.buses ? 1 : 0) : 0,
    boats: scaled(budget.boats, growth, 1),
    flocks: scaled(budget.flocks, growth, 1),
    smoke: scaled(MAX_SMOKE, growth),
  };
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
 *     { timeline, layout ({ districts, nodePlacements }), routes, life, land, parts }.
 *     life, land and each of parts take applyInfra(infra, { snap, settle }); parts may
 *     also have update(dt) and dispose(). settle: a jump, move fast.
 *
 * Returns
 * -------
 * hook
 *     { apply(time, { snap, settle }), current(), update(dt), dispose() }.
 */
export function createInfraHook({ timeline, layout, routes, life, land, parts = [] }) {
  const districts = (layout.districts ?? []).map((d) => ({ id: d.id, repos: (d.buildings ?? []).map((b) => b.node.repoName) }));
  const shape = {
    districts,
    routes: routes ?? [],
    repoCount: (layout.nodePlacements ?? []).length,
  };
  let last = null;
  return {
    apply(year, { snap = false, settle = false } = {}) {
      last = infraForYear(timeline, shape, year);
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

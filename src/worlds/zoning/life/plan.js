/**
 * Plain rules for the living city, no three.js: the day and night cycle,
 * buses, and which repos get fireworks in a year.
 */
/** Seconds for one full day and night. */
export const DAY_SECONDS = 240;

/** Night depth range per page theme: light pages never go fully dark, dark pages never fully bright. */
const NIGHT_RANGE = Object.freeze({ light: [0, 0.78], dark: [0.38, 1] });

const smooth = (t) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/**
 * Phase of the day to start at: noon on light pages, midnight on dark ones.
 *
 * Parameters
 * ----------
 * dark
 *     Whether the page shows dark colours.
 *
 * Returns
 * -------
 * phase
 *     0 is noon, 0.5 is midnight.
 */
export function startPhase(dark) {
  return dark ? 0.5 : 0;
}

/**
 * How dark the scene is at a phase of the day.
 *
 * Parameters
 * ----------
 * phase
 *     Day phase, 0 noon, 0.5 midnight (any real number, wraps).
 * dark
 *     Page theme; sets the range so text on the page stays readable.
 *
 * Returns
 * -------
 * night
 *     0 full day to 1 full night. Day and night each hold for a while, dusk and dawn pass gently.
 */
export function nightAt(phase, dark) {
  const p = ((phase % 1) + 1) % 1;
  const raw = 0.5 - 0.5 * Math.cos(p * Math.PI * 2);
  const shaped = smooth((raw - 0.18) / 0.64);
  const [lo, hi] = dark ? NIGHT_RANGE.dark : NIGHT_RANGE.light;
  return lo + (hi - lo) * shaped;
}

/**
 * Warm dusk tint strength: strongest halfway between day and night.
 *
 * Parameters
 * ----------
 * phase
 *     Day phase.
 *
 * Returns
 * -------
 * dusk
 *     0 to 1.
 */
export function duskAt(phase) {
  const p = ((phase % 1) + 1) % 1;
  return Math.max(0, Math.sin(p * Math.PI * 4)) ** 2 * (p < 0.5 ? 1 : 0.55);
}

/**
 * Direction of the sun (or moon at night) over the city.
 *
 * Parameters
 * ----------
 * phase
 *     Day phase.
 *
 * Returns
 * -------
 * dir
 *     { x, y, z } unit vector; it swings gently so shadows move but never lie flat.
 */
export function sunDirection(phase) {
  const a = phase * Math.PI * 2;
  const azimuth = Math.PI * 0.25 + Math.sin(a) * 0.65;
  const elevation = 0.78 + Math.cos(a * 2) * 0.16;
  const c = Math.cos(elevation);
  return { x: Math.cos(azimuth) * c, y: Math.sin(elevation), z: Math.sin(azimuth) * c };
}

/**
 * Window glow strength for a night amount.
 *
 * Parameters
 * ----------
 * night
 *     0 day to 1 night.
 *
 * Returns
 * -------
 * intensity
 *     Emissive intensity for lit windows.
 */
export function windowGlow(night) {
  return 0.22 + 1.05 * smooth((night - 0.2) / 0.6);
}

/**
 * Roads that get a bus: busy roads between active districts, at most a few.
 *
 * Parameters
 * ----------
 * roads
 *     Road segments [{ activity, isDormantRoute, length }].
 * max
 *     Buses at most.
 *
 * Returns
 * -------
 * indices
 *     Road indices, busiest first.
 */
export function busRoutes(roads, max = 4) {
  return roads
    .map((r, i) => ({ i, a: r.isDormantRoute ? -1 : Number(r.activity) || 0, len: r.length }))
    .filter((r) => r.a >= 0.35 && r.len > 4)
    .sort((p, q) => q.a - p.a || p.i - q.i)
    .slice(0, max)
    .map((r) => r.i);
}

/**
 * How much life a city of a given size gets, so a hamlet stays quiet and a
 * big city is busy.
 *
 * Parameters
 * ----------
 * repoCount
 *     Repos in the city.
 *
 * Returns
 * -------
 * budget
 *     { buses, boats, flocks }: most of each kind of mover.
 */
export function lifeBudget(repoCount) {
  const n = Math.max(0, Number(repoCount) || 0);
  const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  return {
    buses: n < 4 ? 0 : clampInt(n / 10, 1, 4),
    boats: clampInt(n / 3, 2, 10),
    flocks: clampInt(n / 8, 1, 4),
  };
}

/**
 * Repos that start in the step the timeline just made.
 *
 * Parameters
 * ----------
 * timeline
 *     buildTimeline() result with repos: Map name -> { activeFrom, startMonth }.
 * year
 *     Year or month reached (months.js time value).
 * max
 *     Bursts at most.
 * prev
 *     Time shown before; when given, repos starting after it and up to year count.
 *     Without it, repos whose first year is year.
 *
 * Returns
 * -------
 * names
 *     Repo names, in timeline order.
 */
export function newReposIn(timeline, year, max = 8, prev = null) {
  const out = [];
  const eps = 1e-6;
  for (const [name, repo] of timeline?.repos ?? []) {
    const start = repo?.startMonth;
    const hit =
      Number.isFinite(prev) && Number.isFinite(start)
        ? start > prev + eps && start <= year + eps
        : repo?.activeFrom === year;
    if (hit) out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Fireworks show only when the timeline moves forward by a month or a year,
 * as Play does.
 *
 * Parameters
 * ----------
 * prev
 *     Time shown before, or null.
 * next
 *     Time shown now.
 * reducedMotion
 *     True when the system asks for less motion.
 *
 * Returns
 * -------
 * show
 *     Whether to fire.
 */
export function shouldCelebrate(prev, next, reducedMotion) {
  if (reducedMotion) return false;
  if (!Number.isFinite(prev) || !Number.isFinite(next)) return false;
  const step = next - prev;
  return Math.abs(step - 1) < 1e-6 || Math.abs(step - 1 / 12) < 1e-4;
}

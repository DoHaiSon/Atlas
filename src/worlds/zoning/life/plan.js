/**
 * Plain rules for the living city, no three.js: the day and night cycle,
 * rail lines between related districts and their train timetable, buses,
 * and which repos get fireworks in a year.
 */
import { tierForCount } from "../scale/tier.js";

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

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * An oval railway around the whole city, just outside the district pads.
 *
 * Parameters
 * ----------
 * districts
 *     [{ id, x, z, padWidth, padDepth }].
 * margin
 *     Gap between the pads and the rails.
 * segments
 *     Points around the oval.
 *
 * Returns
 * -------
 * ring
 *     { cx, cz, rx, rz, points: [{ x, z }], cum: [arc length at each point], length } or null.
 */
export function ringRail(districts, margin = 4, segments = 72) {
  if (!districts?.length) return null;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (const d of districts) {
    x0 = Math.min(x0, d.x - d.padWidth / 2);
    x1 = Math.max(x1, d.x + d.padWidth / 2);
    z0 = Math.min(z0, d.z - d.padDepth / 2);
    z1 = Math.max(z1, d.z + d.padDepth / 2);
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  // An oval through the corners of the box around the pads, pushed out by the margin.
  const rx = ((x1 - x0) / 2) * Math.SQRT2 + margin;
  const rz = ((z1 - z0) / 2) * Math.SQRT2 + margin;
  const points = [];
  const cum = [0];
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    points.push({ x: cx + Math.cos(a) * rx, z: cz + Math.sin(a) * rz });
    if (i > 0) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
  }
  return { cx, cz, rx, rz, points, cum, length: cum[cum.length - 1] };
}

/**
 * Point and heading at an arc length along the ring (wraps).
 *
 * Returns
 * -------
 * at
 *     { x, z, yaw } with yaw facing the direction of growing arc length.
 */
export function ringAt(ring, s) {
  const L = ring.length;
  const t = ((s % L) + L) % L;
  let lo = 0;
  let hi = ring.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (ring.cum[mid] <= t) lo = mid;
    else hi = mid;
  }
  const a = ring.points[lo];
  const b = ring.points[hi];
  const seg = ring.cum[hi] - ring.cum[lo] || 1;
  const k = (t - ring.cum[lo]) / seg;
  return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
}

/**
 * Arc length of the ring point nearest a position.
 */
export function ringNearest(ring, x, z) {
  let best = 0;
  let bestD = Infinity;
  ring.points.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < bestD) {
      bestD = d;
      best = ring.cum[i];
    }
  });
  return best % ring.length;
}

/**
 * Train lines on the ring between districts whose repos are related, strongest first.
 *
 * Parameters
 * ----------
 * ring
 *     ringRail() result.
 * districts
 *     [{ id, x, z }].
 * edges
 *     Relation edges [{ source, target, score }].
 * districtOf
 *     Map repo name -> district id.
 * max
 *     Lines at most.
 *
 * Returns
 * -------
 * lines
 *     [{ fromId, toId, start, dir, length, strength }]: the train leaves the
 *     station at arc length start and runs length metres in direction dir (+1 or -1),
 *     the shorter way round. strength in (0, 1].
 */
export function railLines(ring, districts, edges, districtOf, max = 3) {
  if (!ring) return [];
  const byId = new Map(districts.map((d) => [d.id, d]));
  const weight = new Map();
  for (const e of edges ?? []) {
    const da = districtOf.get(e.source);
    const db = districtOf.get(e.target);
    if (da === undefined || db === undefined || da === db) continue;
    const key = pairKey(da, db);
    const w = weight.get(key) ?? { a: da < db ? da : db, b: da < db ? db : da, w: 0 };
    w.w += Number(e.score) || 0;
    weight.set(key, w);
  }
  const pairs = [...weight.values()].sort((p, q) => q.w - p.w || String(p.a).localeCompare(String(q.a)));
  const top = pairs[0]?.w || 1;
  const lines = [];
  for (const pair of pairs.slice(0, max)) {
    const a = byId.get(pair.a);
    const b = byId.get(pair.b);
    if (!a || !b) continue;
    const sa = ringNearest(ring, ring.cx + (a.x - ring.cx) * 3, ring.cz + (a.z - ring.cz) * 3);
    const sb = ringNearest(ring, ring.cx + (b.x - ring.cx) * 3, ring.cz + (b.z - ring.cz) * 3);
    let fwd = sb - sa;
    if (fwd < 0) fwd += ring.length;
    const back = ring.length - fwd;
    const dir = fwd <= back ? 1 : -1;
    const length = Math.min(fwd, back);
    if (length < 4) continue;
    lines.push({ fromId: a.id, toId: b.id, start: sa, end: sb, dir, length, strength: Math.max(0.15, pair.w / top) });
  }
  return lines;
}

/**
 * Where the train of a line is at a moment: it runs one way, waits at the
 * station, runs back. Stronger links wait less, so their train passes more often.
 *
 * Parameters
 * ----------
 * line
 *     { length, strength }.
 * clock
 *     Seconds since the city was built (plus a per-line offset).
 *
 * Returns
 * -------
 * place
 *     { u, dir, moving }: u in [0, 1] along the line from a to b, dir +1 or -1.
 */
export function trainAt(line, clock) {
  const travel = Math.max(4, line.length / 4.2);
  const wait = 3 + 26 * (1 - Math.min(1, Math.max(0, line.strength)));
  const period = 2 * (travel + wait);
  const t = ((clock % period) + period) % period;
  const ease = (k) => k * k * (3 - 2 * k);
  if (t < travel) return { u: ease(t / travel), dir: 1, moving: true };
  if (t < travel + wait) return { u: 1, dir: 1, moving: false };
  if (t < 2 * travel + wait) return { u: 1 - ease((t - travel - wait) / travel), dir: -1, moving: true };
  return { u: 0, dir: -1, moving: false };
}

/**
 * Seconds between two passes of a line's train at one station.
 */
export function trainPeriod(line) {
  return 2 * (Math.max(4, line.length / 4.2) + 3 + 26 * (1 - Math.min(1, Math.max(0, line.strength))));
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
 *     { trains, buses, boats, flocks }: most of each kind of mover.
 */
export function lifeBudget(repoCount) {
  const n = Math.max(0, Number(repoCount) || 0);
  const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
  return {
    // No railway for a hamlet or village (scale/tier.js); their roads and buses do.
    trains: ["hamlet", "village"].includes(tierForCount(n).id) ? 0 : clampInt(n / 12, 1, 3),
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

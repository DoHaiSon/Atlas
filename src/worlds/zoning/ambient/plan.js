/**
 * Plain rules for ambient life around the Zoning city, no three.js: how much
 * of each kind a profile gets, when flocks and planes pass, how fireflies
 * blink, how fish jump, and which kinds are out by day or night.
 */
import { tierForCount } from "../scale/tier.js";
import { hash2 } from "../land/field.js";

/** Most of each kind ever placed; the mesh is sized from these. */
export const AMBIENT_CAPS = Object.freeze({
  birds: 30,
  gulls: 8,
  ducks: 10,
  herons: 2,
  balloons: 2,
  planes: 1,
  kites: 4,
  butterflies: 18,
  fireflies: 30,
  sheep: 14,
  deer: 6,
  fish: 4,
});

/** Birds in one flock at most. */
export const BIRDS_PER_FLOCK = 10;

const TIER_STEP = Object.freeze({ hamlet: 0, village: 1, town: 2, city: 3, metropolis: 4 });
const YEAR_MS = 365 * 24 * 3600 * 1000;
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

/**
 * Share of repos pushed within a year of the newest push.
 *
 * Parameters
 * ----------
 * nodes
 *     Repo nodes with pushedAt (ISO date or missing).
 *
 * Returns
 * -------
 * share
 *     0 to 1; 0.5 when no dates are known. Uses no clock, so the same profile gives the same answer.
 */
export function activityShare(nodes) {
  const times = (nodes ?? []).map((n) => Date.parse(n?.pushedAt ?? "")).filter(Number.isFinite);
  if (!times.length) return 0.5;
  const newest = Math.max(...times);
  return times.filter((t) => newest - t <= YEAR_MS).length / times.length;
}

/**
 * How many of each kind a city gets: a little more for bigger and busier profiles.
 *
 * Parameters
 * ----------
 * repoCount
 *     Repos in the city.
 * activity
 *     activityShare() result.
 *
 * Returns
 * -------
 * budget
 *     { flocks, birdsPerFlock, gulls, ducks, herons, balloons, planes, kites, butterflies, fireflies, sheep, deer, fish },
 *     never above AMBIENT_CAPS.
 */
export function ambientBudget(repoCount, activity = 0.5) {
  const t = TIER_STEP[tierForCount(repoCount).id] ?? 0;
  const busy = 0.75 + 0.5 * Math.min(1, Math.max(0, Number(activity) || 0));
  const c = AMBIENT_CAPS;
  const flocks = clampInt(1 + t * 0.5 * busy, 1, 3);
  const birdsPerFlock = clampInt(6 + t, 6, BIRDS_PER_FLOCK);
  return {
    flocks,
    birdsPerFlock: Math.min(birdsPerFlock, Math.floor(c.birds / flocks)),
    gulls: clampInt(3 + t * 1.2, 3, c.gulls),
    ducks: clampInt(4 + t * 1.5, 4, c.ducks),
    herons: t >= 3 ? 2 : 1,
    balloons: t >= 2 ? 2 : 1,
    planes: 1,
    kites: clampInt(2 + t * 0.5, 2, c.kites),
    butterflies: clampInt((8 + t * 2.5) * busy, 6, c.butterflies),
    fireflies: clampInt((14 + t * 4) * busy, 10, c.fireflies),
    sheep: clampInt(6 + t * 2, 6, c.sheep),
    deer: clampInt(3 + t * 0.75, 3, c.deer),
    fish: clampInt(2 + t * 0.5, 2, c.fish),
  };
}

/**
 * Which kinds are out at a night amount.
 *
 * Parameters
 * ----------
 * night
 *     0 full day to 1 full night.
 *
 * Returns
 * -------
 * awake
 *     { day: birds, gulls, balloons, planes, kites; butterflies; fireflies; always: ducks, herons, grazers, fish }
 *     as booleans: day kinds roost after dusk, fireflies come out after it.
 */
export function awakeAt(night) {
  const n = Number(night) || 0;
  return { day: n < 0.55, butterflies: n < 0.35, fireflies: n > 0.5, always: true };
}

/**
 * A flock sweeping across the view now and then.
 *
 * Parameters
 * ----------
 * t
 *     Seconds on the ambient clock.
 * index
 *     Flock number.
 * seed
 *     Profile seed.
 * reach
 *     Distance from the view centre where a pass starts and ends.
 *
 * Returns
 * -------
 * pass
 *     { active, x, z, y, heading, pass } relative to the view centre; active is false between passes.
 *     Each pass takes a new direction and line, curved a little, and passes near the centre.
 */
export function flockPass(t, index, seed, reach) {
  const period = 34 + hash2(index, 7, seed) * 22;
  const shifted = t + hash2(index, 3, seed) * period;
  const pass = Math.floor(shifted / period);
  const u = (shifted - pass * period) / period;
  const flight = 0.62;
  if (u >= flight) return { active: false, x: 0, z: 0, y: 0, heading: 0, pass };
  const k = u / flight;
  const angle = hash2(pass, index, seed ^ 0x51ab) * Math.PI * 2;
  const side = (hash2(index, pass, seed ^ 0x7c1) - 0.5) * reach * 0.7;
  const bend = (hash2(pass, index * 3 + 1, seed) - 0.5) * reach * 0.6;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  // Along the line from -reach to +reach, sideways by a fixed offset plus a bow.
  const along = (k * 2 - 1) * reach;
  const off = side + bend * (1 - (k * 2 - 1) ** 2);
  const x = dx * along - dz * off;
  const z = dz * along + dx * off;
  // Heading follows the derivative of the bow.
  const dOff = bend * -2 * (k * 2 - 1) * 2;
  const vx = dx * 2 * reach - dz * dOff;
  const vz = dz * 2 * reach + dx * dOff;
  const y = 8 + hash2(index, pass, seed ^ 0x99) * 5 + Math.sin(k * Math.PI * 3) * 0.8;
  return { active: true, x, z, y, heading: Math.atan2(vx, vz), pass };
}

/**
 * Where one bird sits in its flock: a loose V that breathes and jostles.
 *
 * Parameters
 * ----------
 * k
 *     Bird number in the flock (0 leads).
 * t
 *     Seconds.
 * seed
 *     Profile seed.
 *
 * Returns
 * -------
 * offset
 *     { right, up, back } in the flock's own frame, in world units.
 */
export function flockMember(k, t, seed) {
  if (k === 0) return { right: 0, up: 0, back: 0 };
  const row = Math.ceil(k / 2);
  const side = k % 2 ? -1 : 1;
  const spread = 0.8 + 0.25 * Math.sin(t * 0.31 + hash2(k, 1, seed) * 6);
  const j = hash2(k, 2, seed) * 6.28;
  return {
    right: side * row * 0.95 * spread + 0.3 * Math.sin(t * 0.9 + j),
    up: 0.25 * Math.sin(t * 0.7 + j * 1.3) - row * 0.08,
    back: row * 1.05 + 0.3 * Math.sin(t * 0.55 + j * 0.7),
  };
}

/**
 * A plane (or glider over small places) crossing the sky now and then.
 *
 * Parameters
 * ----------
 * t
 *     Seconds.
 * seed
 *     Profile seed.
 * reach
 *     Half length of the crossing.
 * speed
 *     World units a second.
 *
 * Returns
 * -------
 * pass
 *     { active, x, z, heading, k } relative to the view centre; k is 0 to 1 along the crossing.
 */
export function planePass(t, seed, reach, speed) {
  const cross = (reach * 2) / speed;
  const period = cross + 40 + hash2(5, 9, seed) * 30;
  const shifted = t + period * 0.55;
  const pass = Math.floor(shifted / period);
  const u = shifted - pass * period;
  if (u > cross) return { active: false, x: 0, z: 0, heading: 0, k: 0 };
  const k = u / cross;
  const angle = hash2(pass, 11, seed ^ 0xa1) * Math.PI * 2;
  const off = (hash2(pass, 13, seed) - 0.5) * reach * 0.5;
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  const along = (k * 2 - 1) * reach;
  return { active: true, x: dx * along - dz * off, z: dz * along + dx * off, heading: Math.atan2(dx, dz), k };
}

/**
 * Brightness of a firefly: soft blinks with dark gaps between them.
 *
 * Parameters
 * ----------
 * t
 *     Seconds.
 * phase
 *     The firefly's own offset, 0 to 1.
 *
 * Returns
 * -------
 * glow
 *     0 (dark) to 1.
 */
export function fireflyGlow(t, phase) {
  const period = 2.2 + phase * 1.6;
  const u = (((t / period + phase) % 1) + 1) % 1;
  if (u > 0.45) return 0;
  return Math.sin((u / 0.45) * Math.PI) ** 2;
}

/**
 * A fish leaping now and then.
 *
 * Parameters
 * ----------
 * t
 *     Seconds.
 * phase
 *     The fish's own offset, 0 to 1.
 *
 * Returns
 * -------
 * jump
 *     { active, along, up, pitch }: distance travelled along its heading, height above the water,
 *     and nose pitch (up on the way out, down on the way in).
 */
export function fishJump(t, phase) {
  const period = 6 + phase * 7;
  const u = (((t / period + phase) % 1) + 1) % 1;
  const dur = 1.1 / period;
  if (u > dur) return { active: false, along: 0, up: 0, pitch: 0 };
  const k = u / dur;
  return { active: true, along: k * 1.4, up: 4 * k * (1 - k) * 0.9, pitch: (0.5 - k) * 2.2 };
}

/**
 * Spread a count over places by weight (largest remainder), at least one each while the count lasts.
 *
 * Parameters
 * ----------
 * weights
 *     Non-negative numbers.
 * count
 *     Total to share out.
 *
 * Returns
 * -------
 * shares
 *     Whole numbers summing to count (or 0 for no weights).
 */
export function shareByWeight(weights, count) {
  const n = weights.length;
  if (!n || count <= 0) return new Array(n).fill(0);
  const total = weights.reduce((a, w) => a + Math.max(0, w), 0) || n;
  const raw = weights.map((w) => ((Math.max(0, w) || (total === n ? 1 : 0)) / total) * count);
  const out = raw.map(Math.floor);
  let left = count - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Pick spread-out spots from candidates in a fixed, seeded order.
 *
 * Parameters
 * ----------
 * list
 *     [{ x, z, ... }].
 * count
 *     Spots wanted.
 * minGap
 *     Least distance between picked spots.
 * seed
 *     Profile seed (mixed with a key per kind by the caller).
 *
 * Returns
 * -------
 * picked
 *     Up to count spots.
 */
export function pickSpots(list, count, minGap, seed) {
  const ranked = (list ?? [])
    .map((p) => ({ p, h: hash2(Math.round(p.x * 3), Math.round(p.z * 3), seed) }))
    .sort((a, b) => a.h - b.h);
  const out = [];
  for (const { p } of ranked) {
    if (out.length >= count) break;
    if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < minGap)) continue;
    out.push(p);
  }
  return out;
}

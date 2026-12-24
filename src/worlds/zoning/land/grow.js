/**
 * How the land around the city changes as the city grows: farms and nearby
 * villages appear, the wild wood at the city's edge is cleared.
 *
 * Every land vertex carries three bytes (mode, district, threshold). The shader
 * compares the threshold with the growth of the city (or of one district) and
 * shows or hides the vertex, so moving the year never rebuilds a chunk.
 * At full growth everything looks as it does today.
 *
 * Plain functions, no three.js.
 */
import { hash2, smoothstep } from "./field.js";

/** Vertex modes, stored as bytes. */
export const GROW_MODE = Object.freeze({ always: 0, appear: 85, clear: 170, farm: 255 });
/** Districts the shader can follow one by one; more share the city's growth. */
export const MAX_GROW_DISTRICTS = 32;
/** Wild wood on the city slab and this far past its edge. */
export const WILD_BAND = 24;
/** Farms within this distance of the slab edge wait for the city. */
export const FARM_REACH = 170;
/** Villages whose centre is within this distance of the slab edge wait for the city. */
export const VILLAGE_REACH = 290;

const clampT = (t) => Math.max(0.04, Math.min(0.97, t));
const edgeDist = (x, z) => Math.max(Math.abs(x), Math.abs(z));

/**
 * City growth at which farmland at a point is ploughed, or null when it is far
 * enough out to stay as it is.
 *
 * Parameters
 * ----------
 * x, z
 *     World position.
 * cityHalf
 *     Half side of the city slab.
 * patch
 *     { pu, pv } field patch at the point (fieldPatch()).
 * seed
 *     Land seed.
 *
 * Returns
 * -------
 * t
 *     Threshold in (0, 1) or null. Nearer the city is earlier; one patch shares its jitter.
 */
export function farmThreshold(x, z, cityHalf, patch, seed) {
  const d = edgeDist(x, z);
  if (d > cityHalf + FARM_REACH) return null;
  const jitter = (hash2(patch?.pu ?? 0, patch?.pv ?? 0, seed ^ 0x6a7) - 0.5) * 0.18;
  return clampT(0.08 + 0.8 * smoothstep(cityHalf + 12, cityHalf + FARM_REACH, d) + jitter);
}

/**
 * City growth at which a village starts (its first house), or null when it is
 * far enough out to stand from the start.
 *
 * Parameters
 * ----------
 * village
 *     { x, z }.
 * cityHalf
 *     Half side of the city slab.
 *
 * Returns
 * -------
 * t
 *     Threshold or null.
 */
export function villageStart(village, cityHalf) {
  const d = edgeDist(village.x, village.z);
  if (d > cityHalf + VILLAGE_REACH) return null;
  return clampT(0.28 + 0.4 * smoothstep(cityHalf + 95, cityHalf + VILLAGE_REACH, d));
}

/**
 * City growth at which one village house is built: the centre first, then outward.
 *
 * Parameters
 * ----------
 * village
 *     { x, z, radius }.
 * house
 *     { x, z, church }.
 * cityHalf
 *     Half side of the city slab.
 *
 * Returns
 * -------
 * t
 *     Threshold or null (no waiting).
 */
export function houseThreshold(village, house, cityHalf) {
  const base = villageStart(village, cityHalf);
  if (base === null) return null;
  if (house.church) return base;
  const r = Math.min(1, Math.hypot(house.x - village.x, house.z - village.z) / Math.max(1, village.radius));
  return clampT(base + (0.97 - base) * (0.15 + 0.75 * r));
}

/**
 * The city's footprint as the wild wood sees it: district pads and the roads between them.
 *
 * Parameters
 * ----------
 * districts
 *     [{ id, x, z, padWidth, padDepth }] in the order the shader gets their growth.
 * routes
 *     [{ fromId, toId, startX, startZ, endX, endZ, width | deckWidth }] roads and bridges.
 *
 * Returns
 * -------
 * clearings
 *     { pads: [{ x, z, hw, hd }], roads: [{ sx, sz, ex, ez, half, ref }], extra: null }; ref is
 *     the index of the road's first district, so a tree on the road is gone before the road
 *     opens. extra may be set later to (x, z) => growth or null, for the outskirts.
 */
export function cityClearings(districts = [], routes = []) {
  const index = new Map(districts.map((d, i) => [d.id, i]));
  return {
    pads: districts.map((d) => ({ x: d.x, z: d.z, hw: (d.padWidth ?? 8) / 2, hd: (d.padDepth ?? 8) / 2 })),
    roads: (routes ?? [])
      .filter((r) => index.has(r.fromId) && Number.isFinite(r.startX))
      .map((r) => ({
        sx: r.startX,
        sz: r.startZ,
        ex: r.endX,
        ez: r.endZ,
        half: (r.width ?? r.deckWidth ?? 2.3) / 2 + 0.9,
        ref: index.get(r.fromId),
      })),
    extra: null,
  };
}

const padGap = (p, x, z) => Math.hypot(Math.max(0, Math.abs(x - p.x) - p.hw), Math.max(0, Math.abs(z - p.z) - p.hd));

function onRoad(r, x, z) {
  const dx = r.ex - r.sx;
  const dz = r.ez - r.sz;
  const len2 = dx * dx + dz * dz || 1;
  const k = Math.max(0, Math.min(1, ((x - r.sx) * dx + (z - r.sz) * dz) / len2));
  return Math.hypot(x - (r.sx + dx * k), z - (r.sz + dz * k)) < r.half;
}

/**
 * Wild tree on and around the city: which district clears it and when.
 *
 * Parameters
 * ----------
 * x, z
 *     World position.
 * cityHalf
 *     Half side of the city slab.
 * clearings
 *     cityClearings() result.
 * seed
 *     Land seed.
 *
 * Returns
 * -------
 * spot
 *     { ref, t } with ref the district index + 1 (0: the whole city), or null
 *     outside the wood. The tree stands until that district's growth reaches t.
 *     Trees on a pad or road go as soon as their district starts; the rest
 *     thin out from the pads, nearest first, and every one is gone today.
 */
export function wildTreeAt(x, z, cityHalf, clearings, seed) {
  const pads = clearings?.pads ?? [];
  if (!pads.length || edgeDist(x, z) > cityHalf + WILD_BAND) return null;
  const refOf = (i) => (i < MAX_GROW_DISTRICTS ? i + 1 : 0);
  let best = 0;
  let bestGap = Infinity;
  pads.forEach((p, i) => {
    const g = padGap(p, x, z);
    if (g < bestGap) {
      bestGap = g;
      best = i;
    }
  });
  if (bestGap < 0.8) return { ref: refOf(best), t: 0.01 };
  // Outskirts (fields, ring road, houses) clear their own ground when they are built.
  const out = clearings.extra?.(x, z);
  if (out !== null && out !== undefined) return { ref: 0, t: Math.max(0, Math.min(0.95, out)) };
  for (const r of clearings.roads ?? []) {
    if (onRoad(r, x, z)) return { ref: refOf(r.ref), t: 0.01 };
  }
  const jitter = (hash2(Math.round(x * 3), Math.round(z * 3), seed ^ 0x5a1) - 0.5) * 0.16;
  const t = Math.max(0.05, Math.min(0.95, 0.12 + 0.8 * smoothstep(1, 22, bestGap) + jitter));
  return { ref: refOf(best), t };
}

/**
 * Whether a thing with a threshold shows at a growth.
 *
 * Parameters
 * ----------
 * t
 *     Threshold, or null (always shows).
 * growth
 *     0..1.
 *
 * Returns
 * -------
 * shows
 *     Boolean, the same test the shader makes for houses and farms.
 */
export function builtBy(t, growth) {
  return t === null || t === undefined || growth >= t;
}

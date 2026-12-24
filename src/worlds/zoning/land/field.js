import { SimplexNoise } from "three/addons/math/SimplexNoise.js";

/** Side of one square land chunk, in metres. */
export const CHUNK_SIZE = 48;
/** Height of rivers, lakes and the sea. */
export const WATER_LEVEL = -0.7;
/** Village cells: at most one village per cell. */
export const VILLAGE_CELL = 230;

/**
 * Seeded 32-bit random generator (mulberry32).
 *
 * Parameters
 * ----------
 * seed
 *     Unsigned 32-bit integer.
 *
 * Returns
 * -------
 * random
 *     Function returning numbers in [0, 1).
 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Hash two integers and a seed into [0, 1).
 *
 * Parameters
 * ----------
 * x, z
 *     Integer cell coordinates.
 * seed
 *     Unsigned 32-bit integer.
 *
 * Returns
 * -------
 * value
 *     Stable number in [0, 1).
 */
export function hash2(x, z, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(z | 0, 0x165667b1) ^ (seed >>> 0);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Hermite smoothstep between two edges.
 */
export function smoothstep(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * How much natural land shows at a point: 0 on the city slab, 1 out in the country.
 *
 * Parameters
 * ----------
 * x, z
 *     World position.
 * cityHalf
 *     Half side of the square city slab.
 *
 * Returns
 * -------
 * blend
 *     Number in [0, 1].
 */
export function cityBlend(x, z, cityHalf) {
  const d = Math.max(Math.abs(x), Math.abs(z));
  return smoothstep(cityHalf + 3, cityHalf + 58, d);
}

/**
 * Name the biome of a land sample.
 *
 * Parameters
 * ----------
 * s
 *     { height, coast, river, city, hills, farm, forest } from a land field.
 *
 * Returns
 * -------
 * biome
 *     "water", "beach", "meadow", "farm", "forest", "hills" or "peak".
 */
export function pickBiome(s) {
  if (s.height < WATER_LEVEL + 0.02) return "water";
  if ((s.coast > -16 || s.river > 0.02) && s.height < WATER_LEVEL + 0.9) return "beach";
  if (s.city < 0.3) return "meadow";
  if (s.height > 30) return "peak";
  if (s.hills > 0.45 && s.height > 5) return "hills";
  if (s.farm > 0.42) return "farm";
  if (s.forest > 0.12) return "forest";
  return "meadow";
}

/**
 * Seeded land around the city: heights, river, coast and biomes.
 *
 * Parameters
 * ----------
 * options
 *     { seed, cityHalf }: profile seed and half side of the city slab.
 *
 * Returns
 * -------
 * field
 *     { seed, cityHalf, sample(x, z), heightAt(x, z), villagesInCell(vx, vz) }.
 */
export function createLandField({ seed = 1, cityHalf = 30 } = {}) {
  const rnd = seededRandom((seed ^ 0x9e3779b9) >>> 0);
  const simplex = new SimplexNoise({ random: rnd });
  const off = Array.from({ length: 12 }, () => rnd() * 2000 - 1000);
  const n2 = (x, z) => simplex.noise(x, z);
  const fbm = (x, z, octaves) => {
    let amp = 1;
    let freq = 1;
    let sum = 0;
    let norm = 0;
    for (let i = 0; i < octaves; i += 1) {
      sum += amp * n2(x * freq, z * freq);
      norm += amp;
      amp *= 0.5;
      freq *= 2.03;
    }
    return sum / norm;
  };

  // The sea lies off one side of the city, roughly along a compass direction.
  const seaAngle = Math.floor(rnd() * 4) * (Math.PI / 2) + (rnd() - 0.5) * 0.7;
  const seaX = Math.cos(seaAngle);
  const seaZ = Math.sin(seaAngle);
  const coastAt = cityHalf + 150 + rnd() * 90;
  // The river runs from far inland, past the city, out to the sea.
  const riverSide = rnd() < 0.5 ? -1 : 1;
  const riverOffset = riverSide * (cityHalf * 1.42 + 20 + rnd() * 8);
  const fieldAngle = rnd() * Math.PI;
  const fieldCos = Math.cos(fieldAngle);
  const fieldSin = Math.sin(fieldAngle);

  const riverCenter = (s) => {
    const amp = 6 + Math.min(Math.abs(s) * 0.13, 55);
    return riverOffset + amp * fbm(s / 95 + off[0], off[1], 2);
  };

  const sample = (x, z) => {
    const city = cityBlend(x, z, cityHalf);
    const along = x * seaX + z * seaZ;
    const across = -x * seaZ + z * seaX;
    const r = Math.hypot(x, z);

    const rolling = fbm(x / 115 + off[2], z / 115 + off[3], 3);
    const hillsRaw = 0.5 + 0.5 * n2(x / 520 + off[4], z / 520 + off[5]);
    const hills = smoothstep(0.38, 0.85, hillsRaw);
    const bumps = 0.5 + 0.5 * fbm(x / 64 + off[6], z / 64 + off[7], 3);
    const ridge = 1 - Math.abs(n2(x / 300 + off[8], z / 300 + off[9]));
    const farmRaw = n2(x / 270 + off[10], z / 270 + off[11]);
    const farm = smoothstep(-0.05, 0.3, farmRaw) * (1 - hills);
    const forest = fbm(x / 140 + off[11], z / 140 + off[2], 2) - farm * 0.6;

    // Hills keep their distance so they never hide the city from the camera.
    const open = smoothstep(cityHalf + 45, cityHalf + 170, Math.max(Math.abs(x), Math.abs(z)));
    let h = 1.1 + 1.5 * rolling;
    h += hills * open * 17 * bumps ** 1.5;
    h += smoothstep(280, 560, r) * smoothstep(0.55, 1, ridge) * 46 * (0.6 + 0.4 * bumps);
    h += (h - 1.1) * -0.7 * farm;
    h *= city;

    // Sea: the land falls away past a wavy coastline.
    const coast = along - coastAt - 34 * n2(across / 170 + off[3], off[6]);
    h = h + (WATER_LEVEL - 3.5 - h) * smoothstep(-22, 26, coast);
    // Lakes in low ground away from the city.
    const lake = smoothstep(0.5, 0.62, fbm(x / 210 + off[5], z / 210 + off[8], 2)) * smoothstep(0.85, 1, city);
    h = h + (WATER_LEVEL - 1.4 - h) * lake;
    // River with soft banks, wider toward the sea.
    const width = Math.min(9, Math.max(2.6, 2.6 + (along + 260) * 0.012));
    const dr = Math.abs(across - riverCenter(along));
    const river = coast < 10 ? 1 - smoothstep(width, width + 6, dr) : 0;
    h = h + (WATER_LEVEL - 1.2 - h) * river;
    // The city slab sits a little above the land so their faces never meet.
    h -= 0.05 * (1 - city);
    if (Math.abs(h - WATER_LEVEL) < 0.01) h = WATER_LEVEL - 0.01;

    return { height: h, city, coast, river, lake, hills, farm, forest };
  };

  const heightAt = (x, z) => sample(x, z).height;

  /**
   * Field patch at a point: a stable id for colour picks.
   */
  const fieldPatch = (x, z) => {
    const u = x * fieldCos - z * fieldSin;
    const v = x * fieldSin + z * fieldCos;
    return { pu: Math.floor(u / 15), pv: Math.floor(v / 11) };
  };

  /**
   * The village in one village cell, or null.
   */
  const villagesInCell = (vx, vz) => {
    if (hash2(vx, vz, seed ^ 0x51ed) > 0.5) return null;
    const cx = (vx + 0.2 + 0.6 * hash2(vx, vz, seed ^ 0x1a2b)) * VILLAGE_CELL;
    const cz = (vz + 0.2 + 0.6 * hash2(vx, vz, seed ^ 0x3c4d)) * VILLAGE_CELL;
    if (Math.max(Math.abs(cx), Math.abs(cz)) < cityHalf + 95) return null;
    const s = sample(cx, cz);
    if (s.height < WATER_LEVEL + 0.8 || s.river > 0 || s.lake > 0.05 || s.coast > -30) return null;
    if (s.height > 12) return null;
    const vseed = Math.floor(hash2(vx, vz, seed ^ 0x77aa) * 4294967296) >>> 0;
    return { x: cx, z: cz, seed: vseed, radius: 30 };
  };

  return { seed, cityHalf, sample, heightAt, fieldPatch, villagesInCell };
}

/**
 * Key of a chunk.
 */
export function chunkKey(cx, cz) {
  return `${cx},${cz}`;
}

/**
 * Chunk coordinates holding a world position.
 */
export function chunkOf(x, z, size = CHUNK_SIZE) {
  return { cx: Math.floor(x / size), cz: Math.floor(z / size) };
}

/**
 * Chunks whose nearest point lies within a radius, nearest first.
 *
 * Parameters
 * ----------
 * x, z
 *     Centre in world units.
 * radius
 *     Load radius in world units.
 * nearRadius
 *     Chunks closer than this get full detail.
 * size
 *     Chunk side.
 *
 * Returns
 * -------
 * chunks
 *     [{ key, cx, cz, dist, lod }], lod 0 near and 1 far, sorted by distance.
 */
export function chunksAround(x, z, radius, nearRadius = 0, size = CHUNK_SIZE) {
  const out = [];
  const minX = Math.floor((x - radius) / size);
  const maxX = Math.floor((x + radius) / size);
  const minZ = Math.floor((z - radius) / size);
  const maxZ = Math.floor((z + radius) / size);
  for (let cx = minX; cx <= maxX; cx += 1) {
    for (let cz = minZ; cz <= maxZ; cz += 1) {
      const nx = Math.min(Math.max(x, cx * size), (cx + 1) * size);
      const nz = Math.min(Math.max(z, cz * size), (cz + 1) * size);
      const dist = Math.hypot(nx - x, nz - z);
      if (dist > radius) continue;
      const lod = dist <= nearRadius ? 0 : 1;
      out.push({ key: `${chunkKey(cx, cz)}:${lod}`, cx, cz, dist, lod });
    }
  }
  out.sort((a, b) => a.dist - b.dist);
  return out;
}

/**
 * Which chunks to build and which to drop.
 *
 * Parameters
 * ----------
 * loaded
 *     Iterable of keys already built.
 * wanted
 *     Chunks from chunksAround.
 *
 * Returns
 * -------
 * diff
 *     { load: wanted chunks not yet built (nearest first), unload: keys no longer wanted }.
 */
export function diffChunks(loaded, wanted) {
  const have = new Set(loaded);
  const want = new Set(wanted.map((c) => c.key));
  return {
    load: wanted.filter((c) => !have.has(c.key)),
    unload: [...have].filter((k) => !want.has(k)),
  };
}

import * as THREE from "three";
import { CHUNK_SIZE, VILLAGE_CELL, WATER_LEVEL, hash2, pickBiome, seededRandom, smoothstep } from "./field.js";
import { LAND_STYLE } from "./palette.js";
import { GROW_MODE, farmThreshold, houseThreshold, wildTreeAt } from "./grow.js";

/**
 * Vertex room for one chunk: near (full detail) and far. The biggest chunks seen
 * use about 9,900 and 2,500; the batch holds room for every slot, and all of it
 * goes to the GPU when a city is built, so the room stays close to that.
 */
export const CHUNK_VERTEX_BUDGET = Object.freeze([12000, 3000]);
const GRID = [16, 8];
const TREE_STEP = [3.1, 6.4];

const rgb = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};
const COLORS = {};
for (const [k, v] of Object.entries(LAND_STYLE)) {
  COLORS[k] = Array.isArray(v) ? v.map(rgb) : rgb(v);
}

/**
 * Unit shape as flat triangle positions, base on y = 0.
 */
function template(geometry, lift = 0.5) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.translate(0, lift, 0);
  const arr = Float32Array.from(g.getAttribute("position").array);
  geometry.dispose();
  if (g !== geometry) g.dispose();
  return arr;
}

function gableRoof() {
  // Ridge along x; slopes face +z and -z.
  const p = [
    [-0.5, 0, -0.5], [0.5, 0, -0.5], [0.5, 1, 0], [-0.5, 0, -0.5], [0.5, 1, 0], [-0.5, 1, 0],
    [0.5, 0, 0.5], [-0.5, 0, 0.5], [-0.5, 1, 0], [0.5, 0, 0.5], [-0.5, 1, 0], [0.5, 1, 0],
    [-0.5, 0, 0.5], [-0.5, 0, -0.5], [-0.5, 1, 0],
    [0.5, 0, -0.5], [0.5, 0, 0.5], [0.5, 1, 0],
  ];
  return Float32Array.from(p.flat());
}

const SHAPES = {
  cone: template(new THREE.ConeGeometry(1, 1, 5, 1, true)),
  spire: template(new THREE.ConeGeometry(1, 1, 4, 1, true)),
  blob: template(new THREE.OctahedronGeometry(0.5, 0)),
  trunk: template(new THREE.CylinderGeometry(0.11, 0.15, 1, 3, 1, true)),
  box: template(new THREE.BoxGeometry(1, 1, 1)),
  bale: template(new THREE.CylinderGeometry(0.5, 0.5, 1, 6).rotateZ(Math.PI / 2), 0.5),
  roof: gableRoof(),
};

/**
 * Growing triangle writer with a fixed vertex cap.
 */
class Writer {
  constructor(cap) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.col = new Uint8Array(cap * 3);
    // Growth tag per vertex (mode, district, threshold), see grow.js.
    this.grow = new Uint8Array(cap * 3);
    this.tag = [0, 0, 0];
    this.n = 0;
  }

  /** Tag the next vertices: mode from GROW_MODE, district index + 1, threshold 0..1 (null: always). */
  setTag(mode = GROW_MODE.always, ref = 0, t = null) {
    this.tag = t === null || t === undefined ? [0, 0, 0] : [mode, ref, Math.round(t * 255)];
  }

  room(verts) {
    return this.n + verts <= this.cap;
  }

  vert(x, y, z, c) {
    const i = this.n * 3;
    this.pos[i] = x;
    this.pos[i + 1] = y;
    this.pos[i + 2] = z;
    this.col[i] = c[0];
    this.col[i + 1] = c[1];
    this.col[i + 2] = c[2];
    this.grow[i] = this.tag[0];
    this.grow[i + 1] = this.tag[1];
    this.grow[i + 2] = this.tag[2];
    this.n += 1;
  }

  tri(ax, ay, az, bx, by, bz, cx, cy, cz, c) {
    if (!this.room(3)) return;
    this.vert(ax, ay, az, c);
    this.vert(bx, by, bz, c);
    this.vert(cx, cy, cz, c);
  }

  /** Place a unit shape: scale, turn about y, then move. */
  shape(name, x, y, z, sx, sy, sz, yaw, c) {
    const t = SHAPES[name];
    const verts = t.length / 3;
    if (!this.room(verts)) return false;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    for (let i = 0; i < t.length; i += 3) {
      const lx = t[i] * sx;
      const ly = t[i + 1] * sy;
      const lz = t[i + 2] * sz;
      this.vert(x + lx * cs + lz * sn, y + ly, z - lx * sn + lz * cs, c);
    }
    return true;
  }
}

const toByte = (c, k = 1) => [
  Math.min(255, Math.round(c[0] * k * 255)),
  Math.min(255, Math.round(c[1] * k * 255)),
  Math.min(255, Math.round(c[2] * k * 255)),
];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * Ground colour of one cell from its land sample.
 *
 * Parameters
 * ----------
 * field
 *     Land field generator providing patch and seed data.
 * s
 *     Sample object with height and biome values.
 * x, z
 *     World horizontal coordinates of the cell centre.
 * slope
 *     Local terrain slope ratio.
 *
 * Returns
 * -------
 * color
 *     Normalized RGB triplet in [0, 1].
 */
function groundColor(field, s, x, z, slope) {
  const biome = pickBiome(s);
  let c;
  if (biome === "water") {
    const depth = smoothstep(WATER_LEVEL - 2.4, WATER_LEVEL - 0.15, s.height);
    c = mix(COLORS.seabed, COLORS.beach, depth);
  } else if (biome === "beach") {
    const inland = smoothstep(WATER_LEVEL + 0.35, WATER_LEVEL + 1.35, s.height);
    c = mix(COLORS.beach, COLORS.meadow, inland * 0.55);
  } else if (biome === "peak") {
    c = mix(COLORS.snow, COLORS.rock, smoothstep(0.65, 1.0, slope));
  } else if (biome === "hills") {
    const ridge = mix(COLORS.hills, COLORS.hillsHigh, smoothstep(6, 24, s.height));
    c = mix(ridge, COLORS.rock, smoothstep(0.55, 0.92, slope));
  } else if (biome === "forest") {
    c = COLORS.forestFloor;
  } else if (biome === "farm") {
    const { pu, pv } = field.fieldPatch(x, z);
    const pick = Math.floor(hash2(pu, pv, field.seed) * COLORS.fields.length);
    c = COLORS.fields[pick];
  } else {
    const patch = hash2(Math.floor(x / 9), Math.floor(z / 9), field.seed ^ 0x2f);
    c = mix(COLORS.meadow, COLORS.meadowAlt, smoothstep(0.25, 0.75, patch));
  }
  return c;
}

/**
 * Houses of one village, the same every time.
 */
export function villageHouses(field, village) {
  const rnd = seededRandom(village.seed);
  const houses = [];
  const count = 6 + Math.floor(rnd() * 8);
  const street = rnd() * Math.PI;
  for (let i = 0; i < count; i += 1) {
    const a = rnd() * Math.PI * 2;
    const r = 5 + rnd() * (village.radius - 9);
    const x = village.x + Math.cos(a) * r;
    const z = village.z + Math.sin(a) * r;
    if (houses.some((h) => Math.hypot(h.x - x, h.z - z) < 4.2)) continue;
    houses.push({
      x,
      z,
      w: 2.3 + rnd() * 1.1,
      d: 1.7 + rnd() * 0.7,
      h: 1.3 + rnd() * 0.6,
      roofH: 0.8 + rnd() * 0.5,
      yaw: street + (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.3,
      wall: Math.floor(rnd() * COLORS.wall.length),
      roof: Math.floor(rnd() * COLORS.roof.length),
      church: false,
    });
  }
  if (rnd() < 0.55) {
    houses.push({ x: village.x, z: village.z, w: 3, d: 5, h: 2.2, roofH: 1.4, yaw: street, wall: 0, roof: 2, church: true });
  }
  return houses;
}

/**
 * Villages whose houses may reach into an area.
 */
function villagesNear(field, x0, z0, x1, z1) {
  const out = [];
  const pad = 40;
  for (let vx = Math.floor((x0 - pad) / VILLAGE_CELL); vx <= Math.floor((x1 + pad) / VILLAGE_CELL); vx += 1) {
    for (let vz = Math.floor((z0 - pad) / VILLAGE_CELL); vz <= Math.floor((z1 + pad) / VILLAGE_CELL); vz += 1) {
      const v = field.villagesInCell(vx, vz);
      if (v) out.push(v);
    }
  }
  return out;
}

/**
 * Triangles of one land chunk: ground, water, trees, fields and villages.
 *
 * Parameters
 * ----------
 * field
 *     createLandField() result.
 * cx, cz
 *     Chunk coordinates.
 * lod
 *     0 full detail, 1 far.
 * clearings
 *     cityClearings() result: the wild wood on and around the city waits on its districts.
 *
 * Returns
 * -------
 * chunk
 *     { position: Float32Array, color: Uint8Array, grow: Uint8Array, count, trees, houses, water }.
 */
export function buildChunk(field, cx, cz, lod = 0, clearings = null) {
  const size = CHUNK_SIZE;
  const n = GRID[lod];
  const cell = size / n;
  const x0 = cx * size;
  const z0 = cz * size;
  const w = new Writer(CHUNK_VERTEX_BUDGET[lod]);
  const seed = field.seed;
  const cityHalf = field.cityHalf ?? 30;

  // Ground: heights at the grid corners.
  const hs = new Float32Array((n + 1) * (n + 1));
  for (let i = 0; i <= n; i += 1) {
    for (let j = 0; j <= n; j += 1) {
      hs[i * (n + 1) + j] = field.heightAt(x0 + i * cell, z0 + j * cell);
    }
  }
  // Edge points between every other grid point follow the straight line a far
  // chunk draws there, so near and far chunks meet without cracks.
  if (n > GRID[1]) {
    for (let k = 1; k < n; k += 2) {
      for (const [i, j, di, dj] of [[k, 0, 1, 0], [k, n, 1, 0], [0, k, 0, 1], [n, k, 0, 1]]) {
        const a = hs[(i - di) * (n + 1) + (j - dj)];
        const b = hs[(i + di) * (n + 1) + (j + dj)];
        hs[i * (n + 1) + j] = (a + b) * 0.5;
      }
    }
  }
  const H = (i, j) => hs[i * (n + 1) + j];
  let waterCells = 0;
  for (let i = 0; i < n; i += 1) {
    for (let j = 0; j < n; j += 1) {
      const ax = x0 + i * cell;
      const az = z0 + j * cell;
      const bx = ax + cell;
      const bz = az + cell;
      const h00 = H(i, j);
      const h10 = H(i + 1, j);
      const h01 = H(i, j + 1);
      const h11 = H(i + 1, j + 1);
      const mx = ax + cell * 0.5;
      const mz = az + cell * 0.5;
      const s = field.sample(mx, mz);
      const slope = (Math.max(h00, h10, h01, h11) - Math.min(h00, h10, h01, h11)) / cell;
      const base = groundColor(field, s, mx, mz, slope);
      // Farmland near the city stays wild until the city has grown enough.
      if (pickBiome(s) === "farm") w.setTag(GROW_MODE.farm, 0, farmThreshold(mx, mz, cityHalf, field.fieldPatch(mx, mz), seed));
      else w.setTag();
      const flip = (i + j) % 2 === 0;
      const tris = flip
        ? [[ax, h00, az, ax, h01, bz, bx, h11, bz], [ax, h00, az, bx, h11, bz, bx, h10, az]]
        : [[ax, h00, az, ax, h01, bz, bx, h10, az], [bx, h10, az, ax, h01, bz, bx, h11, bz]];
      tris.forEach((t, k) => {
        if (t[1] < WATER_LEVEL - 0.3 && t[4] < WATER_LEVEL - 0.3 && t[7] < WATER_LEVEL - 0.3) return;
        const shade = 0.95 + 0.08 * hash2(i * 2 + k, j, seed ^ (cx * 31 + cz));
        w.tri(...t, toByte(base, shade));
      });
      w.setTag();
      if (Math.min(h00, h10, h01, h11) < WATER_LEVEL) {
        waterCells += 1;
        const deep = s.height < WATER_LEVEL - 2.2;
        const wc = toByte(deep ? COLORS.waterDeep : COLORS.water);
        const y = WATER_LEVEL;
        w.tri(ax, y, az, ax, y, bz, bx, y, bz, wc);
        w.tri(ax, y, az, bx, y, bz, bx, y, az, wc);
      }
    }
  }
  // Villages.
  const villages = villagesNear(field, x0, z0, x0 + size, z0 + size);
  let houseCount = 0;
  for (const v of villages) {
    for (const h of villageHouses(field, v)) {
      if (h.x < x0 || h.x >= x0 + size || h.z < z0 || h.z >= z0 + size) continue;
      const y = field.heightAt(h.x, h.z) - 0.25;
      const wall = toByte(h.church ? COLORS.steeple : COLORS.wall[h.wall]);
      const roof = toByte(COLORS.roof[h.roof]);
      w.setTag(GROW_MODE.appear, 0, houseThreshold(v, h, cityHalf));
      w.shape("box", h.x, y, h.z, h.w, h.h + 0.25, h.d, h.yaw, wall);
      w.shape("roof", h.x, y + h.h + 0.25, h.z, h.w * 1.08, h.roofH, h.d * 1.15, h.yaw, roof);
      if (h.church) {
        const tx = h.x + Math.cos(h.yaw) * (h.w * 0.5 + 0.7);
        const tz = h.z - Math.sin(h.yaw) * (h.w * 0.5 + 0.7);
        w.shape("box", tx, y, tz, 1.4, 4.6, 1.4, h.yaw, wall);
        w.shape("spire", tx, y + 4.6, tz, 1.05, 2.4, 1.05, h.yaw + Math.PI / 4, roof);
      }
      houseCount += 1;
    }
  }
  w.setTag();

  // Trees, hedgerows and hay bales.
  const step = TREE_STEP[lod];
  const grow = lod === 0 ? 1 : 1.3;
  let trees = 0;
  for (let gx = 0; gx * step < size; gx += 1) {
    for (let gz = 0; gz * step < size; gz += 1) {
      const r1 = hash2(cx * 97 + gx, cz * 89 + gz, seed ^ (0x7e1 + lod));
      const r2 = hash2(cx * 61 + gx, cz * 53 + gz, seed ^ 0x3b9);
      const r3 = hash2(cx * 37 + gx, cz * 41 + gz, seed ^ 0x9d2);
      const x = x0 + (gx + 0.15 + 0.7 * r2) * step;
      const z = z0 + (gz + 0.15 + 0.7 * r3) * step;
      const s = field.sample(x, z);
      if (s.river > 0 || s.lake > 0.02) continue;
      if (s.city < 0.35) {
        // Wild wood on and around the city, cleared as the nearest district grows; gone today.
        const wild = s.height > WATER_LEVEL + 0.3 ? wildTreeAt(x, z, cityHalf, clearings, seed) : null;
        if (!wild || r1 >= 0.62) continue;
        w.setTag(GROW_MODE.clear, wild.ref, wild.t);
        const y = s.height - 0.05;
        const trunkH = (0.6 + 0.3 * r2) * grow;
        const leaf = toByte(COLORS.broadleaf[Math.floor(r1 * 97) % COLORS.broadleaf.length], 0.9 + 0.12 * r2);
        if (!w.shape("trunk", x, y, z, 1, trunkH + 0.3, 1, r3 * 6.28, toByte(COLORS.trunk))) break;
        const sc = (1.1 + 0.5 * r3) * grow;
        w.shape("blob", x, y + trunkH - 0.2 * grow, z, sc, sc * (1.05 + 0.3 * r1), sc, r3 * 6.28, leaf);
        w.setTag();
        continue;
      }
      const biome = pickBiome(s);
      let p = 0;
      if (biome === "forest") p = 0.55 + 0.4 * smoothstep(0.12, 0.45, s.forest);
      else if (biome === "hills") p = 0.2;
      else if (biome === "meadow") p = 0.045;
      else if (biome === "farm") {
        const { pu } = field.fieldPatch(x, z);
        const { pu: pu2 } = field.fieldPatch(x + 1.4, z + 1.4);
        p = pu !== pu2 ? 0.45 : 0;
        // Hedgerows and bales come with the farm.
        w.setTag(GROW_MODE.appear, 0, farmThreshold(x, z, cityHalf, field.fieldPatch(x, z), seed));
        if (p === 0 && r1 < 0.018) {
          w.shape("bale", x, s.height - 0.05, z, 0.7, 0.6, 0.6, r2 * Math.PI, toByte(COLORS.hay, 0.95 + 0.1 * r3));
          w.setTag();
          continue;
        }
      }
      if (villages.some((v) => Math.hypot(v.x - x, v.z - z) < v.radius * 0.95)) p *= 0.12;
      if (r1 >= p) {
        w.setTag();
        continue;
      }
      const y = s.height - 0.05;
      const pine = biome === "hills" || s.height > 7 || (biome === "forest" && s.forest + (r2 - 0.5) * 0.4 > 0.34);
      const yaw = r3 * Math.PI * 2;
      if (pine) {
        const tall = (2.3 + 1.6 * r2) * grow;
        const leaf = toByte(COLORS.pine[Math.floor(r3 * COLORS.pine.length)], 0.94 + 0.12 * r1);
        if (!w.shape("trunk", x, y, z, 1, 0.55 * grow, 1, yaw, toByte(COLORS.trunk))) break;
        w.shape("cone", x, y + 0.4 * grow, z, 0.85 * grow, tall, 0.85 * grow, yaw, leaf);
      } else {
        const trunkH = (0.75 + 0.35 * r2) * grow;
        const autumn = r3 < 0.06;
        const palette = autumn ? COLORS.autumn : COLORS.broadleaf;
        const leaf = toByte(palette[Math.floor(r1 * 97) % palette.length], 0.94 + 0.12 * r2);
        if (!w.shape("trunk", x, y, z, 1, trunkH + 0.3, 1, yaw, toByte(COLORS.trunk))) break;
        const sc = (1.4 + 0.7 * r3) * grow;
        w.shape("blob", x, y + trunkH - 0.2 * grow, z, sc, sc * (1.05 + 0.3 * r1), sc, yaw, leaf);
      }
      w.setTag();
      trees += 1;
    }
  }

  return {
    position: w.pos.slice(0, w.n * 3),
    color: w.col.slice(0, w.n * 3),
    grow: w.grow.slice(0, w.n * 3),
    count: w.n,
    trees,
    houses: houseCount,
    water: waterCells,
  };
}

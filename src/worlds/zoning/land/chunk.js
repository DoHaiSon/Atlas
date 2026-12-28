import * as THREE from "three";
import { CHUNK_SIZE, VILLAGE_CELL, WATER_LEVEL, hash2, pickBiome, seededRandom, smoothstep } from "./field.js";
import { LAND_STYLE } from "./palette.js";
import { GROW_MODE, farmThreshold, houseThreshold, wildTreeAt } from "./grow.js";

/**
 * Vertex room for one chunk: near (full detail) and far. Higher grid density
 * keeps terrain contours smooth while staying under the batch vertex caps.
 */
export const CHUNK_VERTEX_BUDGET = Object.freeze([14500, 3600]);
const GRID = [24, 12];
const TREE_STEP = [3.1, 6.4];
const EZ_TREE_RADIUS = 145;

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
  cone: template(new THREE.ConeGeometry(1, 1, 4, 1, true)),
  cone5: template(new THREE.ConeGeometry(1, 1, 5, 1, true)),
  spire: template(new THREE.ConeGeometry(1, 1, 4, 1, true)),
  blob: template(new THREE.OctahedronGeometry(0.5, 0)),
  lobe: template(new THREE.TetrahedronGeometry(0.42, 0)),
  rock: template(new THREE.OctahedronGeometry(0.5, 0).scale(1.18, 0.58, 0.96), 0.22),
  trunk: template(new THREE.ConeGeometry(0.16, 1, 3, 1, true)),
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

  /**
   * Append a single triangle with per-vertex colors for smooth shading.
   *
   * Parameters
   * ----------
   * ax, ay, az, ca
   *     First vertex position and RGB byte triplet.
   * bx, by, bz, cb
   *     Second vertex position and RGB byte triplet.
   * cx, cy, cz, cc
   *     Third vertex position and RGB byte triplet.
   */
  triColors(ax, ay, az, ca, bx, by, bz, cb, cx, cy, cz, cc) {
    if (!this.room(3)) return;
    this.vert(ax, ay, az, ca);
    this.vert(bx, by, bz, cb);
    this.vert(cx, cy, cz, cc);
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

  /**
   * Place a unit shape with vertical crown gradient and directional sun bias.
   *
   * Parameters
   * ----------
   * name
   *     Shape key from SHAPES.
   * x, y, z
   *     World position of the shape base.
   * sx, sy, sz
   *     Scale along local axes.
   * yaw
   *     Rotation angle around the y axis in radians.
   * baseColor
   *     Normalized RGB triplet in [0, 1].
   * botMul, topMul
   *     Brightness multipliers at bottom and top of the unit shape.
   *
   * Returns
   * -------
   * placed
   *     True if the vertex buffer had room for the shape.
   */
  shapeGrad(name, x, y, z, sx, sy, sz, yaw, baseColor, botMul = 0.72, topMul = 1.12) {
    const t = SHAPES[name];
    const verts = t.length / 3;
    if (!this.room(verts)) return false;
    const cs = Math.cos(yaw);
    const sn = Math.sin(yaw);
    const br = baseColor[0] * 255;
    const bg = baseColor[1] * 255;
    const bb = baseColor[2] * 255;
    for (let i = 0; i < t.length; i += 3) {
      const lx = t[i] * sx;
      const ly = t[i + 1] * sy;
      const lz = t[i + 2] * sz;
      const wx = lx * cs + lz * sn;
      const wz = -lx * sn + lz * cs;
      const h = Math.min(1, Math.max(0, t[i + 1]));
      const sunBias = (t[i] * cs + t[i + 2] * sn) * 0.08 + (-t[i] * sn + t[i + 2] * cs) * 0.1;
      const k = Math.min(1.25, Math.max(0.45, botMul + (topMul - botMul) * h + sunBias));
      const c = [
        Math.min(255, Math.round(br * k)),
        Math.min(255, Math.round(bg * k)),
        Math.min(255, Math.round(bb * k)),
      ];
      this.vert(x + wx, y + ly, z + wz, c);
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
 * Smooth 2D value noise in [0, 1] using Hermite interpolation.
 *
 * Parameters
 * ----------
 * x, z
 *     Continuous world coordinates.
 * seed
 *     Integer noise seed.
 *
 * Returns
 * -------
 * value
 *     Smoothly interpolated noise sample in [0, 1].
 */
function valueNoise2(x, z, seed) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi, seed);
  const b = hash2(xi + 1, zi, seed);
  const c = hash2(xi, zi + 1, seed);
  const d = hash2(xi + 1, zi + 1, seed);
  const ab = a + (b - a) * u;
  const cd = c + (d - c) * u;
  return ab + (cd - ab) * v;
}

/**
 * Multi-octave fractal Brownian motion noise in [0, 1].
 *
 * Parameters
 * ----------
 * x, z
 *     Continuous world coordinates.
 * seed
 *     Integer noise seed.
 * octaves
 *     Number of noise layers to accumulate.
 *
 * Returns
 * -------
 * value
 *     Weighted average noise sample in [0, 1].
 */
function fbm2(x, z, seed, octaves = 3) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise2(px, pz, seed ^ (i * 0x45d9f3b));
    norm += amp;
    const rx = px * 1.62 - pz * 1.24;
    const rz = px * 1.24 + pz * 1.62;
    px = rx + 7.3;
    pz = rz - 4.1;
    amp *= 0.5;
  }
  return sum / norm;
}

/**
 * Smooth coastal and river water color interpolated by water depth.
 *
 * Parameters
 * ----------
 * groundHeight
 *     Underlying terrain height below the water plane.
 *
 * Returns
 * -------
 * color
 *     Normalized RGB triplet in [0, 1].
 */
function waterColorAt(groundHeight) {
  const depth = Math.max(0, WATER_LEVEL - groundHeight);
  const toMid = smoothstep(0.05, 1.15, depth);
  const toDeep = smoothstep(0.95, 3.8, depth);
  return mix(mix(COLORS.waterShallow, COLORS.water, toMid), COLORS.waterDeep, toDeep);
}

/**
 * Smooth ground color at a world coordinate from land sample, elevation, and slope.
 *
 * Parameters
 * ----------
 * field
 *     Land field generator providing patch and seed data.
 * s
 *     Sample object with height, coast, river, hills, forest, and city values.
 * x, z
 *     World horizontal coordinates.
 * slope
 *     Local terrain slope ratio.
 *
 * Returns
 * -------
 * color
 *     Normalized RGB triplet in [0, 1].
 */
function groundColor(field, s, x, z, slope) {
  const seed = field.seed;
  const warpX = valueNoise2(x * 0.014 + 11.3, z * 0.014 - 7.1, seed ^ 0x31) - 0.5;
  const warpZ = valueNoise2(x * 0.014 - 5.9, z * 0.014 + 13.7, seed ^ 0x47) - 0.5;
  const wx = x + warpX * 18.0;
  const wz = z + warpZ * 18.0;
  const macro = fbm2(wx * 0.018, wz * 0.018, seed ^ 0x2f, 2);
  const detail = valueNoise2(wx * 0.085, wz * 0.085, seed ^ 0x5b);

  // Base sunlit meadow blended smoothly across organic warped contours
  let c = mix(COLORS.meadowAlt, COLORS.meadow, smoothstep(0.22, 0.78, macro));
  c = mix(c, COLORS.meadowDry, smoothstep(0.54, 0.92, detail) * 0.34);

  // Smooth forest floor transition with curved edge breakup
  const forestT = smoothstep(0.04, 0.36, s.forest + (macro - 0.5) * 0.14) * smoothstep(0.22, 0.65, s.city);
  c = mix(c, COLORS.forestFloor, forestT * (0.72 + 0.22 * detail));

  // Elevation hills and alpine olive-slate transition
  const hillT = smoothstep(4.5, 16, s.height + (macro - 0.5) * 1.8) * smoothstep(0.26, 0.64, s.hills + 0.12 + (detail - 0.5) * 0.1);
  const ridge = mix(COLORS.hills, COLORS.hillsHigh, smoothstep(8, 25, s.height + (macro - 0.5) * 2.2));
  c = mix(c, ridge, hillT);

  // Exposed weathered limestone rock on steeper slopes with darker shadows
  const rockT = smoothstep(0.28, 0.74, slope + (detail - 0.5) * 0.1) * smoothstep(2.2, 9.5, s.height + (macro - 0.5) * 1.2);
  const rockCol = mix(COLORS.rockDark, COLORS.rock, smoothstep(0.28, 0.74, detail));
  c = mix(c, rockCol, rockT);

  // High mountain snow caps with rock cliff breakup
  const snowT = smoothstep(26, 34, s.height + (macro - 0.5) * 1.5) * (1 - smoothstep(0.55, 0.95, slope));
  c = mix(c, COLORS.snow, snowT);

  // Gravel riverbank and sandy coastline transition into meadow
  const nearRiver = smoothstep(0.0, 0.16, s.river);
  const nearCoast = smoothstep(-20, -2, s.coast);
  const nearWater = Math.max(nearCoast, nearRiver);
  const shoreBase = mix(COLORS.beach, COLORS.gravel, nearRiver * (0.45 + 0.35 * detail));
  const beachT = nearWater * (1 - smoothstep(WATER_LEVEL + 0.18, WATER_LEVEL + 1.55, s.height + (detail - 0.5) * 0.35));
  c = mix(c, shoreBase, beachT * (0.85 + 0.15 * detail));

  // Damp darkened edge right along the waterline
  const dampT = nearWater * (1 - smoothstep(WATER_LEVEL + 0.02, WATER_LEVEL + 0.42, s.height));
  c = mix(c, COLORS.rockDark, dampT * 0.26);

  // Submerged seabed blend beneath the water surface
  if (s.height < WATER_LEVEL + 0.08) {
    const bedDepth = smoothstep(WATER_LEVEL - 2.6, WATER_LEVEL - 0.1, s.height);
    const bedCol = mix(COLORS.seabed, shoreBase, bedDepth);
    c = mix(bedCol, c, smoothstep(WATER_LEVEL - 0.22, WATER_LEVEL + 0.08, s.height));
  }

  // Subtle continuous tonal modulation without per-cell stepping
  const tone = 0.93 + 0.09 * macro + 0.04 * detail;
  return [
    Math.min(1, c[0] * tone),
    Math.min(1, c[1] * tone),
    Math.min(1, c[2] * tone),
  ];
}

/**
 * Smoothly blended farmland color using domain-warped multi-tap patch sampling.
 *
 * Parameters
 * ----------
 * field
 *     Land field generator providing patch and seed data.
 * x, z
 *     World horizontal coordinates.
 *
 * Returns
 * -------
 * color
 *     Normalized RGB triplet in [0, 1].
 */
function farmPatchColor(field, x, z) {
  const seed = field.seed;
  const wx = x + (valueNoise2(x * 0.016 + 5.2, z * 0.016 - 3.8, seed ^ 0x63) - 0.5) * 14.0;
  const wz = z + (valueNoise2(x * 0.016 - 4.1, z * 0.016 + 7.4, seed ^ 0x79) - 0.5) * 14.0;
  const r = 4.5;
  const taps = [
    [0, 0, 0.4],
    [r, 0, 0.15],
    [-r, 0, 0.15],
    [0, r, 0.15],
    [0, -r, 0.15],
  ];
  let cr = 0;
  let cg = 0;
  let cb = 0;
  for (const [ox, oz, weight] of taps) {
    const patch = field.fieldPatch(wx + ox, wz + oz);
    const pick = Math.floor(hash2(patch.pu, patch.pv, seed) * COLORS.fields.length);
    const col = COLORS.fields[pick];
    cr += col[0] * weight;
    cg += col[1] * weight;
    cb += col[2] * weight;
  }
  const shade = 0.91 + 0.14 * valueNoise2(wx * 0.045, wz * 0.045, seed ^ 0x19);
  return [
    Math.min(1, cr * shade),
    Math.min(1, cg * shade),
    Math.min(1, cb * shade),
  ];
}

/**
 * Emit a layered conifer tree with crown-top sunlight and shadowed base shading.
 *
 * Parameters
 * ----------
 * w
 *     Active chunk Writer instance.
 * x, y, z
 *     World base coordinates of the trunk.
 * lod
 *     Detail level (0 near full detail, 1 far simplified).
 * grow
 *     Scale multiplier for near versus far chunks.
 * r1, r2, r3
 *     Deterministic random values in [0, 1].
 *
 * Returns
 * -------
 * ok
 *     True if the trunk had room in the vertex buffer.
 */
function emitPine(w, x, y, z, lod, grow, r1, r2, r3) {
  const yaw = r3 * Math.PI * 2;
  const tall = (2.35 + 1.65 * r2) * grow;
  const basePine = COLORS.pine[Math.floor(r3 * COLORS.pine.length)];
  const shade = 0.92 + 0.14 * r1;
  if (!w.shape("trunk", x, y, z, 1, 0.68 * grow, 1, yaw, toByte(COLORS.trunk))) return false;
  if (lod === 0) {
    const rBase = (0.98 + 0.18 * r3) * grow;
    if (r2 > 0.4 && w.n < w.cap - 600) {
      w.shapeGrad("cone", x, y + 0.34 * grow, z, rBase, tall * 0.48, rBase, yaw, basePine, shade * 0.68, shade * 0.92);
      w.shapeGrad("cone", x, y + 0.34 * grow + tall * 0.28, z, rBase * 0.76, tall * 0.46, rBase * 0.76, yaw + 0.785, basePine, shade * 0.78, shade * 1.04);
      w.shapeGrad("cone", x, y + 0.34 * grow + tall * 0.56, z, rBase * 0.5, tall * 0.45, rBase * 0.5, yaw + 1.57, basePine, shade * 0.88, shade * 1.16);
    } else {
      w.shapeGrad("cone", x, y + 0.34 * grow, z, rBase, tall * 0.62, rBase, yaw, basePine, shade * 0.70, shade * 0.96);
      w.shapeGrad("cone", x, y + 0.34 * grow + tall * 0.38, z, rBase * 0.68, tall * 0.62, rBase * 0.68, yaw + 0.785, basePine, shade * 0.82, shade * 1.12);
    }
  } else {
    w.shapeGrad("cone5", x, y + 0.4 * grow, z, 0.9 * grow, tall, 0.9 * grow, yaw, basePine, shade * 0.72, shade * 1.12);
  }
  return true;
}

/**
 * Emit a broadleaf tree with sunlit crown top and optional secondary canopy lobe.
 *
 * Parameters
 * ----------
 * w
 *     Active chunk Writer instance.
 * x, y, z
 *     World base coordinates of the trunk.
 * lod
 *     Detail level (0 near full detail, 1 far simplified).
 * grow
 *     Scale multiplier for near versus far chunks.
 * r1, r2, r3
 *     Deterministic random values in [0, 1].
 * scaleMul
 *     Additional crown size factor.
 * allowAutumn
 *     Whether occasional autumn ochre foliage is allowed.
 *
 * Returns
 * -------
 * ok
 *     True if the trunk had room in the vertex buffer.
 */
function emitBroadleaf(w, x, y, z, lod, grow, r1, r2, r3, scaleMul = 1, allowAutumn = true) {
  const yaw = r3 * Math.PI * 2;
  const trunkH = (0.7 + 0.34 * r2) * grow * (0.85 + 0.15 * scaleMul);
  const autumn = allowAutumn && r3 < 0.065;
  const palette = autumn ? COLORS.autumn : COLORS.broadleaf;
  const baseLeaf = palette[Math.floor(r1 * 97) % palette.length];
  const shade = 0.92 + 0.14 * r2;
  if (!w.shape("trunk", x, y, z, 1, trunkH + 0.32, 1, yaw, toByte(COLORS.trunk))) return false;
  const sc = (1.28 + 0.62 * r3) * grow * scaleMul;
  w.shapeGrad("blob", x, y + trunkH - 0.18 * grow, z, sc, sc * (0.98 + 0.28 * r1), sc, yaw, baseLeaf, shade * 0.68, shade * 1.1);
  if (lod === 0 && r3 > 0.34 && w.n < w.cap - 700) {
    const ox = Math.cos(yaw) * sc * 0.28;
    const oz = Math.sin(yaw) * sc * 0.28;
    w.shapeGrad("lobe", x + ox, y + trunkH + sc * 0.14, z + oz, sc * 0.9, sc * 0.84, sc * 0.9, yaw + 1.05, baseLeaf, shade * 0.82, shade * 1.18);
  }
  return true;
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

  // Ground: sample terrain field once at the grid corners and reuse for colors and farm checks.
  const cornerSamples = new Array((n + 1) * (n + 1));
  const hs = new Float32Array((n + 1) * (n + 1));
  for (let i = 0; i <= n; i += 1) {
    const px = x0 + i * cell;
    for (let j = 0; j <= n; j += 1) {
      const idx = i * (n + 1) + j;
      const sc = field.sample(px, z0 + j * cell);
      cornerSamples[idx] = sc;
      hs[idx] = sc.height;
    }
  }
  // Edge points between every other grid point follow the straight line a far
  // chunk draws there, so near and far chunks meet without cracks.
  if (n > GRID[1]) {
    for (let k = 1; k < n; k += 2) {
      for (const [i, j, di, dj] of [[k, 0, 1, 0], [k, n, 1, 0], [0, k, 0, 1], [n, k, 0, 1]]) {
        const px = x0 + i * cell;
        const pz = z0 + j * cell;
        if (Math.max(Math.abs(px), Math.abs(pz)) <= cityHalf + 2) continue;
        const a = hs[(i - di) * (n + 1) + (j - dj)];
        const b = hs[(i + di) * (n + 1) + (j + dj)];
        hs[i * (n + 1) + j] = (a + b) * 0.5;
      }
    }
  }
  const H = (i, j) => hs[i * (n + 1) + j];
  // Precompute smooth per-vertex ground and farmland colors at grid corners to eliminate square patches
  const cornerCols = new Array((n + 1) * (n + 1));
  const cornerWater = new Array((n + 1) * (n + 1));
  const cornerFarm = new Uint8Array((n + 1) * (n + 1));
  for (let i = 0; i <= n; i += 1) {
    const px = x0 + i * cell;
    for (let j = 0; j <= n; j += 1) {
      const pz = z0 + j * cell;
      const idx = i * (n + 1) + j;
      const h = hs[idx];
      const hL = i > 0 ? hs[(i - 1) * (n + 1) + j] : field.heightAt(px - cell, pz);
      const hR = i < n ? hs[(i + 1) * (n + 1) + j] : field.heightAt(px + cell, pz);
      const hD = j > 0 ? hs[i * (n + 1) + (j - 1)] : field.heightAt(px, pz - cell);
      const hU = j < n ? hs[i * (n + 1) + (j + 1)] : field.heightAt(px, pz + cell);
      const slope = Math.hypot(hR - hL, hU - hD) / (cell * 2);
      const sCorner = cornerSamples[idx];
      const baseCol = groundColor(field, sCorner, px, pz, slope);
      const nearWater = Math.max(smoothstep(-18, -2, sCorner.coast), smoothstep(0.0, 0.14, sCorner.river));
      const dryLand = smoothstep(WATER_LEVEL + 0.08, WATER_LEVEL + 0.85, sCorner.height) * (1 - nearWater * 0.85);
      const cityClear = smoothstep(0.28, 0.56, sCorner.city);
      const lowGround = 1 - smoothstep(4.5, 11.5, sCorner.height) * smoothstep(0.32, 0.62, sCorner.hills);
      const farmWarp = valueNoise2(px * 0.018, pz * 0.018, seed ^ 0x19);
      const farmMask = smoothstep(0.34, 0.58, sCorner.farm + (farmWarp - 0.5) * 0.16) * dryLand * cityClear * lowGround;
      const finalCol = farmMask > 0.001 ? mix(baseCol, farmPatchColor(field, px, pz), farmMask * 0.9) : baseCol;
      cornerCols[idx] = toByte(finalCol);
      cornerWater[idx] = toByte(waterColorAt(h));
      cornerFarm[idx] = sCorner.farm > 0.25 ? 1 : 0;
    }
  }
  const C = (i, j) => cornerCols[i * (n + 1) + j];
  const WC = (i, j) => cornerWater[i * (n + 1) + j];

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
      const c00 = C(i, j);
      const c10 = C(i + 1, j);
      const c01 = C(i, j + 1);
      const c11 = C(i + 1, j + 1);
      const mx = ax + cell * 0.5;
      const mz = az + cell * 0.5;
      const maybeFarm = cornerFarm[i * (n + 1) + j]
        | cornerFarm[(i + 1) * (n + 1) + j]
        | cornerFarm[i * (n + 1) + (j + 1)]
        | cornerFarm[(i + 1) * (n + 1) + (j + 1)];
      const isFarm = maybeFarm ? pickBiome(field.sample(mx, mz)) === "farm" : false;
      const flip = (i + j) % 2 === 0;
      const tris = flip
        ? [
          [ax, h00, az, c00, ax, h01, bz, c01, bx, h11, bz, c11],
          [ax, h00, az, c00, bx, h11, bz, c11, bx, h10, az, c10],
        ]
        : [
          [ax, h00, az, c00, ax, h01, bz, c01, bx, h10, az, c10],
          [bx, h10, az, c10, ax, h01, bz, c01, bx, h11, bz, c11],
        ];
      if (isFarm) {
        // Farmland near the city stays wild until the city has grown enough
        const patch = field.fieldPatch(mx, mz);
        w.setTag(GROW_MODE.farm, 0, farmThreshold(mx, mz, cityHalf, patch, seed));
      } else {
        w.setTag();
      }
      for (const t of tris) {
        if (t[1] < WATER_LEVEL - 0.3 && t[5] < WATER_LEVEL - 0.3 && t[9] < WATER_LEVEL - 0.3) continue;
        w.triColors(...t);
      }
      w.setTag();
      if (Math.min(h00, h10, h01, h11) < WATER_LEVEL) {
        waterCells += 1;
        const wc00 = WC(i, j);
        const wc10 = WC(i + 1, j);
        const wc01 = WC(i, j + 1);
        const wc11 = WC(i + 1, j + 1);
        const y = WATER_LEVEL;
        w.triColors(ax, y, az, wc00, ax, y, bz, wc01, bx, y, bz, wc11);
        w.triColors(ax, y, az, wc00, bx, y, bz, wc11, bx, y, az, wc10);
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
      const inEzTreeZone = Math.hypot(x, z) <= EZ_TREE_RADIUS;
      const s = field.sample(x, z);
      if (s.river > 0 || s.lake > 0.02) continue;
      if (s.city < 0.35) {
        if (inEzTreeZone) continue;
        // Wild wood on and around the city, cleared as the nearest district grows
        const wild = s.height > WATER_LEVEL + 0.3 ? wildTreeAt(x, z, cityHalf, clearings, seed) : null;
        if (!wild || r1 >= 0.68) continue;
        w.setTag(GROW_MODE.clear, wild.ref, wild.t);
        const y = s.height - 0.05;
        const grove = fbm2(x * 0.032, z * 0.032, seed ^ 0x6a, 2);
        const wildPine = grove + (r2 - 0.5) * 0.38 > 0.54;
        if (wildPine) {
          if (!emitPine(w, x, y, z, lod, grow * 0.94, r1, r2, r3)) break;
        } else {
          if (!emitBroadleaf(w, x, y, z, lod, grow, r1, r2, r3, 0.92, true)) break;
        }
        // Subtle mossy undergrowth shrub beside mature wild trees when vertex room allows
        if (lod === 0 && r2 > 0.62 && w.n < w.cap - 1500) {
          const shrubCol = COLORS.underbrush[Math.floor(r3 * 53) % COLORS.underbrush.length];
          const sx = x + Math.cos(r1 * 6.28) * 1.05;
          const sz = z + Math.sin(r1 * 6.28) * 1.05;
          const sy = field.heightAt(sx, sz) - 0.06;
          if (sy > WATER_LEVEL + 0.25) {
            const sr = 0.72 + 0.42 * r3;
            w.shapeGrad("lobe", sx, sy, sz, sr, sr * 0.68, sr, r1 * 6.28, shrubCol, 0.68, 1.06);
          }
        }
        w.setTag();
        continue;
      }
      const biome = pickBiome(s);
      // Natural boulders along riverbanks and rocky highland ridges
      if (lod === 0 && w.n < w.cap - 1400) {
        const bankRock = s.river > 0.005 && s.river < 0.26 && s.height > WATER_LEVEL - 0.1 && s.height < WATER_LEVEL + 1.5 && r1 > 0.88;
        const ridgeRock = s.hills > 0.4 && s.height > 7.2 && r1 > 0.92;
        if (bankRock || ridgeRock) {
          const rCol = r2 > 0.45 ? COLORS.rock : COLORS.rockDark;
          const rs = (bankRock ? 0.68 + 0.62 * r3 : 0.9 + 0.95 * r3);
          w.shapeGrad("rock", x, s.height - 0.12, z, rs * (0.85 + 0.3 * r2), rs * (0.72 + 0.35 * r1), rs, r3 * 6.28, rCol, 0.64, 1.1);
          continue;
        }
      }
      let p = 0;
      if (biome === "forest") p = 0.56 + 0.4 * smoothstep(0.12, 0.45, s.forest);
      else if (biome === "hills") p = 0.22;
      else if (biome === "meadow") p = 0.048;
      else if (biome === "farm") {
        const { pu } = field.fieldPatch(x, z);
        const { pu: pu2 } = field.fieldPatch(x + 1.4, z + 1.4);
        p = pu !== pu2 ? 0.45 : 0;
        // Hedgerows and bales come with the farm
        w.setTag(GROW_MODE.appear, 0, farmThreshold(x, z, cityHalf, field.fieldPatch(x, z), seed));
        if (p === 0 && r1 < 0.018) {
          w.shape("bale", x, s.height - 0.05, z, 0.7, 0.6, 0.6, r2 * Math.PI, toByte(COLORS.hay, 0.95 + 0.1 * r3));
          w.setTag();
          continue;
        }
      }
      if (villages.some((v) => Math.hypot(v.x - x, v.z - z) < v.radius * 0.95)) p *= 0.12;
      if (inEzTreeZone || r1 >= p) {
        w.setTag();
        continue;
      }
      const y = s.height - 0.05;
      const pine = biome === "hills" || s.height > 7 || (biome === "forest" && s.forest + (r2 - 0.5) * 0.4 > 0.34);
      if (pine) {
        if (!emitPine(w, x, y, z, lod, grow, r1, r2, r3)) break;
      } else {
        if (!emitBroadleaf(w, x, y, z, lod, grow, r1, r2, r3, 1.0, true)) break;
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

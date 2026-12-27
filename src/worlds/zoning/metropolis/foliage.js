import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const PALM_FROND_COUNT = 6;
const BUILDING_MARGIN = 0.8;

const OAK_GREENS = [
  new THREE.Color("#2f6b3a"),
  new THREE.Color("#3f7d42"),
  new THREE.Color("#529448"),
];
const SAKURA_PINKS = [
  new THREE.Color("#d07498"),
  new THREE.Color("#e892b2"),
  new THREE.Color("#f2a8c2"),
];
const PALM_GREENS = [
  new THREE.Color("#377c3e"),
  new THREE.Color("#4f9e46"),
  new THREE.Color("#73b94e"),
];

/**
 * Create a deterministic mulberry32 pseudo-random generator.
 *
 * Parameters
 * ----------
 * seedInt
 *     Unsigned integer seed value.
 *
 * Returns
 * -------
 * random
 *     Callable returning floats uniformly distributed in [0, 1).
 */
function createRng(seedInt) {
  let a = (Number(seedInt) >>> 0) || 4219;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * Convert a geometry to non-indexed form carrying position, normal, and color.
 *
 * Parameters
 * ----------
 * sourceGeo
 *     Input BufferGeometry.
 * colorFn
 *     Callback receiving (x, y, z, ny) and returning a THREE.Color.
 * matrix
 *     Optional matrix baked into vertex positions and normals.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed BufferGeometry ready for merging.
 */
function normalizeColoredGeo(sourceGeo, colorFn, matrix = null) {
  const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  geo.deleteAttribute("uv");
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("tangent");
  geo.computeVertexNormals();

  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const col = colorFn(pos.getX(i), pos.getY(i), pos.getZ(i), norm.getY(i));
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Merge normalized BufferGeometries and dispose intermediate inputs.
 *
 * Parameters
 * ----------
 * parts
 *     Array of non-indexed colored BufferGeometries.
 *
 * Returns
 * -------
 * merged
 *     Combined BufferGeometry.
 */
function mergeAndDispose(parts) {
  const merged = mergeGeometries(parts, false);
  for (const part of parts) {
    part.dispose();
  }
  merged.computeBoundingSphere();
  return merged;
}

/**
 * Interpolate linearly across a three-stop color palette.
 *
 * Parameters
 * ----------
 * palette
 *     Array of three THREE.Color values ordered from shade to highlight.
 * t
 *     Normalized blend factor clamped to [0, 1].
 * target
 *     Output THREE.Color instance mutated in place.
 *
 * Returns
 * -------
 * target
 *     The mutated THREE.Color.
 */
function samplePalette(palette, t, target) {
  const u = Math.max(0, Math.min(1, t));
  if (u < 0.5) {
    return target.copy(palette[0]).lerp(palette[1], u * 2);
  }
  return target.copy(palette[1]).lerp(palette[2], (u - 0.5) * 2);
}

/**
 * Build a curved tapered waterfront palm trunk geometry with bark ring shading.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry rooted at y = 0 and rising to y = 2.65.
 */
function buildPalmTrunkGeo() {
  const parts = [];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.08, 0.85, 0.02),
    new THREE.Vector3(0.24, 1.78, 0.04),
    new THREE.Vector3(0.32, 2.65, 0.05),
  ]);
  const segments = 9;
  const darkBark = new THREE.Color("#6e533c");
  const lightBark = new THREE.Color("#9e7f5c");
  const tmpColor = new THREE.Color();
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const scale = new THREE.Vector3(1, 1, 1);

  for (let i = 0; i < segments; i += 1) {
    const t0 = i / segments;
    const t1 = (i + 1) / segments;
    const p0 = curve.getPoint(t0);
    const p1 = curve.getPoint(t1);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const dir = p1.clone().sub(p0);
    const len = dir.length() * 1.16;
    const rBot = 0.21 * (1 - t0 * 0.48) * (i === 0 ? 1.25 : 1);
    const rTop = 0.19 * (1 - t1 * 0.48);
    const segGeo = new THREE.CylinderGeometry(rTop, rBot, len, 7, 1);
    quat.setFromUnitVectors(up, dir.normalize());
    mat.compose(mid, quat, scale);
    const ringBoost = i % 2 === 0 ? 0.08 : -0.05;
    parts.push(
      normalizeColoredGeo(
        segGeo,
        (_x, y) => {
          const h = Math.max(0, Math.min(1, y / 2.65 + ringBoost));
          return tmpColor.copy(darkBark).lerp(lightBark, 0.25 + h * 0.72);
        },
        mat,
      ),
    );
    segGeo.dispose();
  }
  return mergeAndDispose(parts);
}

/**
 * Build a fanning crown of six arched coastal palm fronds at the trunk apex.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry centered at the palm apex (0.32, 2.62, 0.05).
 */
function buildPalmCrownGeo() {
  const parts = [];
  const tmpColor = new THREE.Color();
  const apexX = 0.32;
  const apexY = 2.62;
  const apexZ = 0.05;

  for (let f = 0; f < PALM_FROND_COUNT; f += 1) {
    const yaw = (f / PALM_FROND_COUNT) * Math.PI * 2 + (f % 2) * 0.14;
    const droop = f % 2 === 0 ? 0.22 : -0.04;
    const bladeLen = 1.68 + (f % 3) * 0.1;
    const bladeSegs = 6;
    const positions = [];
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);

    const pushPoint = (lx, ly, lz) => {
      positions.push(
        apexX + lx * cosY - lz * sinY,
        apexY + ly,
        apexZ + lx * sinY + lz * cosY,
      );
    };

    for (let s = 0; s < bladeSegs; s += 1) {
      const t0 = s / bladeSegs;
      const t1 = (s + 1) / bladeSegs;
      const x0 = t0 * bladeLen;
      const x1 = t1 * bladeLen;
      const y0 = Math.sin(t0 * Math.PI * 0.85) * 0.44 - t0 * t0 * (0.78 + droop);
      const y1 = Math.sin(t1 * Math.PI * 0.85) * 0.44 - t1 * t1 * (0.78 + droop);
      const w0 = Math.sin(Math.min(1, t0 * 1.05) * Math.PI) * 0.34 + 0.03;
      const w1 = Math.sin(Math.min(1, t1 * 1.05) * Math.PI) * 0.34 + 0.015;
      const drop0 = w0 * 0.32;
      const drop1 = w1 * 0.32;

      // Left leaflet half
      pushPoint(x0, y0, 0);
      pushPoint(x1, y1, 0);
      pushPoint(x1, y1 - drop1, w1);

      pushPoint(x0, y0, 0);
      pushPoint(x1, y1 - drop1, w1);
      pushPoint(x0, y0 - drop0, w0);

      // Right leaflet half
      pushPoint(x0, y0, 0);
      pushPoint(x1, y1 - drop1, -w1);
      pushPoint(x1, y1, 0);

      pushPoint(x0, y0, 0);
      pushPoint(x0, y0 - drop0, -w0);
      pushPoint(x1, y1 - drop1, -w1);
    }

    const frondGeo = new THREE.BufferGeometry();
    frondGeo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    parts.push(
      normalizeColoredGeo(frondGeo, (x, y, z, ny) => {
        const dist = Math.hypot(x - apexX, z - apexZ) / bladeLen;
        const sun = Math.max(0, Math.min(1, 0.35 + ny * 0.45 + (y - apexY) * 0.35 + dist * 0.18));
        return samplePalette(PALM_GREENS, sun, tmpColor);
      }),
    );
    frondGeo.dispose();
  }

  return mergeAndDispose(parts);
}

/**
 * Build a sturdy tapered Mediterranean oak or umbrella pine trunk with root flare.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry rooted at y = 0.
 */
function buildOakTrunkGeo() {
  const parts = [];
  const barkDark = new THREE.Color("#4f3827");
  const barkWarm = new THREE.Color("#73533a");
  const tmpColor = new THREE.Color();
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  const mainTrunk = new THREE.CylinderGeometry(0.18, 0.32, 1.48, 8, 1);
  pos.set(0, 0.72, 0);
  quat.identity();
  mat.compose(pos, quat, scale);
  parts.push(
    normalizeColoredGeo(
      mainTrunk,
      (_x, y) => tmpColor.copy(barkDark).lerp(barkWarm, Math.max(0, Math.min(1, y / 1.5))),
      mat,
    ),
  );
  mainTrunk.dispose();

  const branches = [
    { rx: 0.48, rz: -0.35, x: 0.2, y: 1.38, z: 0.16, len: 0.76 },
    { rx: -0.42, rz: 0.44, x: -0.22, y: 1.42, z: -0.14, len: 0.72 },
    { rx: 0.12, rz: 0.52, x: -0.24, y: 1.34, z: 0.08, len: 0.65 },
  ];
  for (const br of branches) {
    const raw = new THREE.CylinderGeometry(0.08, 0.14, br.len, 6, 1);
    euler.set(br.rx, 0, br.rz);
    quat.setFromEuler(euler);
    pos.set(br.x, br.y, br.z);
    mat.compose(pos, quat, scale);
    parts.push(
      normalizeColoredGeo(
        raw,
        (_x, y) => tmpColor.copy(barkDark).lerp(barkWarm, Math.max(0, Math.min(1, (y - 0.6) / 1.2))),
        mat,
      ),
    );
    raw.dispose();
  }

  return mergeAndDispose(parts);
}

/**
 * Build a voluminous layered canopy from overlapping smooth foliage clusters.
 *
 * Parameters
 * ----------
 * palette
 *     Three-color shading ramp from shaded underside to sunlit top.
 * puffs
 *     Array of cluster descriptors carrying position and axis scales.
 * baseY
 *     Minimum Y coordinate used for vertical sunlight gradient.
 * topY
 *     Maximum Y coordinate used for vertical sunlight gradient.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry with sunlit top and shaded bottom vertex colors.
 */
function buildLayeredCrownGeo(palette, puffs, baseY, topY) {
  const parts = [];
  const tmpColor = new THREE.Color();
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const span = Math.max(0.1, topY - baseY);

  for (const puff of puffs) {
    const raw = new THREE.IcosahedronGeometry(1, 2);
    pos.set(puff.x, puff.y, puff.z);
    scale.set(puff.sx, puff.sy, puff.sz);
    quat.identity();
    mat.compose(pos, quat, scale);
    parts.push(
      normalizeColoredGeo(
        raw,
        (x, y, z, ny) => {
          const h = (y - baseY) / span;
          const radial = Math.hypot(x, z) * 0.08;
          const sun = Math.max(0, Math.min(1, h * 0.62 + ny * 0.34 + 0.14 - radial * 0.25));
          return samplePalette(palette, sun, tmpColor);
        },
        mat,
      ),
    );
    raw.dispose();
  }
  return mergeAndDispose(parts);
}

/**
 * Build the Mediterranean oak and umbrella pine canopy geometry.
 *
 * Returns
 * -------
 * geometry
 *     Merged voluminous foliage BufferGeometry.
 */
function buildOakCrownGeo() {
  return buildLayeredCrownGeo(
    OAK_GREENS,
    [
      { x: 0.0, y: 1.98, z: 0.0, sx: 1.08, sy: 0.62, sz: 1.02 },
      { x: 0.66, y: 1.72, z: 0.26, sx: 0.72, sy: 0.52, sz: 0.7 },
      { x: -0.62, y: 1.76, z: -0.22, sx: 0.76, sy: 0.54, sz: 0.68 },
      { x: 0.12, y: 1.68, z: -0.64, sx: 0.7, sy: 0.48, sz: 0.66 },
      { x: -0.22, y: 1.7, z: 0.62, sx: 0.68, sy: 0.48, sz: 0.66 },
      { x: 0.24, y: 2.34, z: -0.1, sx: 0.78, sy: 0.44, sz: 0.72 },
      { x: -0.28, y: 2.26, z: 0.2, sx: 0.68, sy: 0.4, sz: 0.64 },
    ],
    1.22,
    2.78,
  );
}

/**
 * Build a graceful ornamental trunk geometry for sakura and bougainvillea trees.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry rooted at y = 0.
 */
function buildSakuraTrunkGeo() {
  const parts = [];
  const barkDark = new THREE.Color("#493832");
  const barkLight = new THREE.Color("#6d554b");
  const tmpColor = new THREE.Color();
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  const lower = new THREE.CylinderGeometry(0.14, 0.24, 1.05, 7, 1);
  pos.set(0, 0.52, 0);
  euler.set(0.06, 0, -0.08);
  quat.setFromEuler(euler);
  mat.compose(pos, quat, scale);
  parts.push(
    normalizeColoredGeo(
      lower,
      (_x, y) => tmpColor.copy(barkDark).lerp(barkLight, Math.max(0, Math.min(1, y / 1.4))),
      mat,
    ),
  );
  lower.dispose();

  const forks = [
    { rx: 0.34, rz: -0.42, x: 0.22, y: 1.18, z: 0.12, len: 0.68 },
    { rx: -0.28, rz: 0.38, x: -0.16, y: 1.22, z: -0.1, len: 0.64 },
  ];
  for (const fk of forks) {
    const raw = new THREE.CylinderGeometry(0.06, 0.11, fk.len, 6, 1);
    euler.set(fk.rx, 0, fk.rz);
    quat.setFromEuler(euler);
    pos.set(fk.x, fk.y, fk.z);
    mat.compose(pos, quat, scale);
    parts.push(
      normalizeColoredGeo(
        raw,
        (_x, y) => tmpColor.copy(barkDark).lerp(barkLight, Math.max(0, Math.min(1, y / 1.6))),
        mat,
      ),
    );
    raw.dispose();
  }

  return mergeAndDispose(parts);
}

/**
 * Build a billowing sakura and bougainvillea blossom crown geometry.
 *
 * Returns
 * -------
 * geometry
 *     Merged blossom foliage BufferGeometry.
 */
function buildSakuraCrownGeo() {
  return buildLayeredCrownGeo(
    SAKURA_PINKS,
    [
      { x: 0.06, y: 1.78, z: 0.0, sx: 0.96, sy: 0.56, sz: 0.88 },
      { x: 0.58, y: 1.56, z: 0.24, sx: 0.64, sy: 0.44, sz: 0.62 },
      { x: -0.54, y: 1.62, z: -0.18, sx: 0.68, sy: 0.46, sz: 0.62 },
      { x: 0.02, y: 2.08, z: -0.06, sx: 0.68, sy: 0.38, sz: 0.62 },
      { x: -0.16, y: 1.54, z: 0.52, sx: 0.58, sy: 0.4, sz: 0.56 },
    ],
    1.16,
    2.48,
  );
}

/**
 * Patch a foliage material so instanced crowns sway gently in a coastal breeze.
 *
 * Parameters
 * ----------
 * material
 *     THREE.MeshStandardMaterial to patch.
 * swayUniform
 *     Shared uniform object holding the current elapsed breeze time in seconds.
 * strength
 *     Horizontal sway amplitude in world units.
 *
 * Returns
 * -------
 * material
 *     The patched material instance.
 */
function applyBreezeSway(material, swayUniform, strength) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = swayUniform;
    shader.uniforms.uSwayStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uSwayTime;
uniform float uSwayStrength;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
float swayH = smoothstep(0.9, 2.7, transformed.y);
#ifdef USE_INSTANCING
float swayPhase = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.27;
#else
float swayPhase = 0.0;
#endif
transformed.x += sin(uSwayTime * 1.45 + swayPhase) * swayH * uSwayStrength;
transformed.z += cos(uSwayTime * 1.15 + swayPhase * 1.3) * swayH * uSwayStrength * 0.65;`,
      );
  };
  material.customProgramCacheKey = () => `metropolis-foliage-sway-${strength.toFixed(3)}`;
  return material;
}

/**
 * Collect building footprints from an island record or global layout list.
 *
 * Parameters
 * ----------
 * layout
 *     Archipelago layout object.
 *
 * Returns
 * -------
 * footprints
 *     Array of axis-aligned footprint rectangles with half-extents.
 */
function collectFootprints(layout) {
  const footprints = [];
  const pushFootprint = (item) => {
    if (!item || !Number.isFinite(item.x) || !Number.isFinite(item.z)) return;
    const width = Number(item.width ?? item.w ?? 1.8);
    const depth = Number(item.depth ?? item.d ?? 1.8);
    footprints.push({
      x: item.x,
      z: item.z,
      hw: Math.max(0.5, width * 0.5) + BUILDING_MARGIN,
      hd: Math.max(0.5, depth * 0.5) + BUILDING_MARGIN,
    });
  };

  for (const island of layout?.islands ?? []) {
    for (const lot of island?.buildings ?? island?.lots ?? island?.placements ?? []) {
      pushFootprint(lot);
    }
  }
  for (const lot of layout?.nodePlacements ?? layout?.buildings ?? []) {
    pushFootprint(lot);
  }
  return footprints;
}

/**
 * Check whether a candidate tree point overlaps any building footprint or prior tree.
 *
 * Parameters
 * ----------
 * x
 *     World X coordinate.
 * z
 *     World Z coordinate.
 * footprints
 *     Building footprint list with margin already applied.
 * placed
 *     Existing tree placements for minimum spacing checks.
 * minSpacing
 *     Minimum center-to-center spacing against prior trees.
 *
 * Returns
 * -------
 * blocked
 *     True when the spot cannot hold a tree safely.
 */
function isSpotBlocked(x, z, footprints, placed, minSpacing) {
  for (const fp of footprints) {
    if (Math.abs(x - fp.x) < fp.hw && Math.abs(z - fp.z) < fp.hd) {
      return true;
    }
  }
  const minSq = minSpacing * minSpacing;
  for (const tree of placed) {
    const dx = x - tree.x;
    const dz = z - tree.z;
    if (dx * dx + dz * dz < minSq) {
      return true;
    }
  }
  return false;
}

/**
 * Populate an InstancedMesh pair (trunk and crown) from placement transforms.
 *
 * Parameters
 * ----------
 * name
 *     Base mesh name used for scene inspection.
 * trunkGeo
 *     Shared trunk BufferGeometry.
 * crownGeo
 *     Shared crown BufferGeometry.
 * trunkMat
 *     Shared trunk Material.
 * crownMat
 *     Shared crown Material.
 * placements
 *     Array of { x, y, z, scale, yaw }.
 *
 * Returns
 * -------
 * meshes
 *     Pair object containing { trunkMesh, crownMesh }.
 */
function buildTreePair(name, trunkGeo, crownGeo, trunkMat, crownMat, placements) {
  const count = Math.max(0, placements.length);
  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const crownMesh = new THREE.InstancedMesh(crownGeo, crownMat, count);
  trunkMesh.name = `${name}-trunks`;
  crownMesh.name = `${name}-crowns`;
  trunkMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  crownMesh.castShadow = true;
  crownMesh.receiveShadow = true;

  const mat = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    pos.set(p.x, p.y, p.z);
    euler.set(0, p.yaw, 0);
    quat.setFromEuler(euler);
    scale.setScalar(p.scale);
    mat.compose(pos, quat, scale);
    trunkMesh.setMatrixAt(i, mat);
    crownMesh.setMatrixAt(i, mat);
  }
  trunkMesh.instanceMatrix.needsUpdate = true;
  crownMesh.instanceMatrix.needsUpdate = true;
  trunkMesh.frustumCulled = false;
  crownMesh.frustumCulled = false;
  return { trunkMesh, crownMesh };
}

/**
 * Build lush sunlit coastal foliage across the archipelago using at most six draw calls.
 *
 * Parameters
 * ----------
 * layout
 *     Archipelago layout containing islands, elevations, and building lots.
 *
 * Returns
 * -------
 * foliage
 *     Object with { group, update(dt, reducedMotion), dispose() }.
 */
export function createCoastalFoliage(layout) {
  const group = new THREE.Group();
  group.name = "metropolis-foliage";

  const islands = Array.isArray(layout?.islands) ? layout.islands : [];
  const footprints = collectFootprints(layout);
  const rng = createRng(layout?.seed ?? 7331);
  const placed = [];

  const palmPlacements = [];
  const oakPlacements = [];
  const sakuraPlacements = [];

  for (const island of islands) {
    const cx = Number(island.x ?? 0);
    const cz = Number(island.z ?? 0);
    const hw = Math.max(4, Number(island.width ?? island.padWidth ?? (island.radius ? island.radius * 2 : 12)) * 0.5);
    const hd = Math.max(4, Number(island.depth ?? island.padDepth ?? (island.radius ? island.radius * 2 : 12)) * 0.5);
    const elevation = Number(island.terraceY ?? island.lawnY ?? island.elevation ?? island.topY ?? 1.2);

    // 1. Waterfront palm trees lining boardwalk edges and near marina piers
    const perimeter = 2 * (hw + hd) * 2;
    const palmCount = Math.max(4, Math.min(18, Math.round(perimeter / 9.5)));
    for (let i = 0; i < palmCount; i += 1) {
      const angle = (i / palmCount) * Math.PI * 2 + (rng() - 0.5) * 0.16;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const edgeScale = 0.78 + rng() * 0.11;
      const px = cx + cosA * hw * edgeScale;
      const pz = cz + sinA * hd * edgeScale;
      if (isSpotBlocked(px, pz, footprints, placed, 2.0)) continue;
      const p = { x: px, y: elevation, z: pz, scale: 0.85 + rng() * 0.36, yaw: rng() * Math.PI * 2 };
      palmPlacements.push(p);
      placed.push(p);
    }

    // Extra palms flanking marina piers when marina angles or coordinates are supplied
    for (const angle of island.marinaAngles ?? []) {
      const rEdge = Math.max(hw, hd) * 0.86;
      for (const side of [-0.22, 0.22]) {
        const a = angle + side;
        const px = cx + Math.cos(a) * rEdge;
        const pz = cz + Math.sin(a) * rEdge;
        if (isSpotBlocked(px, pz, footprints, placed, 1.8)) continue;
        const p = { x: px, y: elevation, z: pz, scale: 0.92 + rng() * 0.28, yaw: rng() * Math.PI * 2 };
        palmPlacements.push(p);
        placed.push(p);
      }
    }
    for (const pier of island.piers ?? []) {
      const ox = Number(pier.x ?? cx);
      const oz = Number(pier.z ?? cz);
      for (const side of [-1, 1]) {
        const px = cx + Math.max(-hw * 0.88, Math.min(hw * 0.88, ox - cx + side * 1.4));
        const pz = cz + Math.max(-hd * 0.88, Math.min(hd * 0.88, oz - cz));
        if (isSpotBlocked(px, pz, footprints, placed, 1.8)) continue;
        const p = { x: px, y: elevation, z: pz, scale: 0.92 + rng() * 0.28, yaw: rng() * Math.PI * 2 };
        palmPlacements.push(p);
        placed.push(p);
      }
    }

    // 2. Blooming sakura and bougainvillea trees flanking fountains and overlooks
    const anchors = Array.isArray(island.fountains) && island.fountains.length > 0
      ? island.fountains
      : [{ x: cx, z: cz }, { x: cx + hw * 0.52, z: cz + hd * 0.48 }, { x: cx - hw * 0.52, z: cz - hd * 0.48 }];
    let sakuraAdded = 0;
    for (const anchor of anchors) {
      if (sakuraAdded >= 4) break;
      for (let k = 0; k < 3; k += 1) {
        const a = rng() * Math.PI * 2;
        const r = 1.6 + rng() * 2.2;
        const sx = Math.max(cx - hw * 0.82, Math.min(cx + hw * 0.82, Number(anchor.x ?? cx) + Math.cos(a) * r));
        const sz = Math.max(cz - hd * 0.82, Math.min(cz + hd * 0.82, Number(anchor.z ?? cz) + Math.sin(a) * r));
        if (isSpotBlocked(sx, sz, footprints, placed, 2.2)) continue;
        const p = { x: sx, y: elevation, z: sz, scale: 0.78 + rng() * 0.34, yaw: rng() * Math.PI * 2 };
        sakuraPlacements.push(p);
        placed.push(p);
        sakuraAdded += 1;
        break;
      }
    }

    // 3. Lush Mediterranean oaks and umbrella pines filling terrace and plaza pockets
    const oakAttempts = Math.max(12, Math.min(48, Math.round((hw * hd) / 4.2)));
    for (let i = 0; i < oakAttempts; i += 1) {
      const rx = (rng() * 2 - 1) * hw * 0.74;
      const rz = (rng() * 2 - 1) * hd * 0.74;
      const ox = cx + rx;
      const oz = cz + rz;
      if (isSpotBlocked(ox, oz, footprints, placed, 2.35)) continue;
      const p = { x: ox, y: elevation, z: oz, scale: 0.76 + rng() * 0.48, yaw: rng() * Math.PI * 2 };
      oakPlacements.push(p);
      placed.push(p);
    }
  }

  const swayUniform = { value: 0 };

  const barkMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  });
  const palmCrownMat = applyBreezeSway(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    }),
    swayUniform,
    0.16,
  );
  const oakCrownMat = applyBreezeSway(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.7,
      metalness: 0.02,
    }),
    swayUniform,
    0.09,
  );
  const sakuraCrownMat = applyBreezeSway(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.64,
      metalness: 0.02,
    }),
    swayUniform,
    0.11,
  );

  const palmTrunkGeo = buildPalmTrunkGeo();
  const palmCrownGeo = buildPalmCrownGeo();
  const oakTrunkGeo = buildOakTrunkGeo();
  const oakCrownGeo = buildOakCrownGeo();
  const sakuraTrunkGeo = buildSakuraTrunkGeo();
  const sakuraCrownGeo = buildSakuraCrownGeo();

  const meshes = [];
  if (palmPlacements.length > 0) {
    const pair = buildTreePair("metropolis-palms", palmTrunkGeo, palmCrownGeo, barkMat, palmCrownMat, palmPlacements);
    group.add(pair.trunkMesh, pair.crownMesh);
    meshes.push(pair.trunkMesh, pair.crownMesh);
  }
  if (oakPlacements.length > 0) {
    const pair = buildTreePair("metropolis-oaks", oakTrunkGeo, oakCrownGeo, barkMat, oakCrownMat, oakPlacements);
    group.add(pair.trunkMesh, pair.crownMesh);
    meshes.push(pair.trunkMesh, pair.crownMesh);
  }
  if (sakuraPlacements.length > 0) {
    const pair = buildTreePair("metropolis-sakura", sakuraTrunkGeo, sakuraCrownGeo, barkMat, sakuraCrownMat, sakuraPlacements);
    group.add(pair.trunkMesh, pair.crownMesh);
    meshes.push(pair.trunkMesh, pair.crownMesh);
  }

  group.userData.treeCounts = {
    palms: palmPlacements.length,
    oaks: oakPlacements.length,
    sakura: sakuraPlacements.length,
  };

  /**
   * Advance the coastal breeze sway animation when motion is enabled.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * reducedMotion
   *     When true, freezes the sway time to avoid unnecessary movement.
   */
  const update = (dt = 0, reducedMotion = false) => {
    if (reducedMotion || !Number.isFinite(dt) || dt <= 0) return;
    swayUniform.value += Math.min(dt, 0.1);
  };

  /**
   * Dispose all geometries, materials, and instanced buffers owned by this layer.
   */
  const dispose = () => {
    for (const mesh of meshes) {
      mesh.dispose?.();
    }
    palmTrunkGeo.dispose();
    palmCrownGeo.dispose();
    oakTrunkGeo.dispose();
    oakCrownGeo.dispose();
    sakuraTrunkGeo.dispose();
    sakuraCrownGeo.dispose();
    barkMat.dispose();
    palmCrownMat.dispose();
    oakCrownMat.dispose();
    sakuraCrownMat.dispose();
    group.clear();
  };

  return { group, update, dispose };
}

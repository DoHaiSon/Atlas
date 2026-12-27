import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { getArchvizTextures } from "./assets.js";

const QUAY_TOP_Y = 0.52;
const LAWN_Y = 0.76;
const TERRACE_Y = 0.96;
const PIER_DECK_Y = 0.44;
const TERRACE_SCALE = 0.52;
const LAWN_SCALE = 0.92;
const BUILDING_MARGIN = 0.95;

const BOTANICAL_TINTS = [
  new THREE.Color("#5a6e4a"),
  new THREE.Color("#4c613e"),
  new THREE.Color("#687854"),
  new THREE.Color("#3f5437"),
];

const CYPRESS_TINTS = [
  new THREE.Color("#3f5437"),
  new THREE.Color("#4c613e"),
  new THREE.Color("#5a6e4a"),
];

const BOULDER_TINTS = [
  new THREE.Color("#565856"),
  new THREE.Color("#686a65"),
  new THREE.Color("#75736c"),
  new THREE.Color("#4b4e4c"),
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
 * Convert a geometry to non-indexed form carrying position, normal, and uv.
 *
 * Parameters
 * ----------
 * sourceGeo
 *     Input BufferGeometry.
 * matrix
 *     Optional matrix baked into vertex positions and normals.
 * uvScaleU
 *     Horizontal UV repeat multiplier.
 * uvScaleV
 *     Vertical UV repeat multiplier.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed BufferGeometry ready for merging.
 */
function normalizeTexturedGeo(sourceGeo, matrix = null, uvScaleU = 1, uvScaleV = 1) {
  const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("tangent");
  geo.deleteAttribute("color");
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const uv = geo.getAttribute("uv");
  if (uv && (uvScaleU !== 1 || uvScaleV !== 1)) {
    for (let i = 0; i < uv.count; i += 1) {
      uv.setXY(i, uv.getX(i) * uvScaleU, uv.getY(i) * uvScaleV);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Merge normalized BufferGeometries and dispose intermediate inputs.
 *
 * Parameters
 * ----------
 * parts
 *     Array of non-indexed BufferGeometries with matching attributes.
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
 * Build a curved tapered cylinder segment aligned between two points.
 *
 * Parameters
 * ----------
 * p0
 *     Start point in local tree space.
 * p1
 *     End point in local tree space.
 * rBot
 *     Radius at p0.
 * rTop
 *     Radius at p1.
 * radialSegments
 *     Number of cylindrical faces around the circumference.
 * uvScaleV
 *     Vertical texture repeat scale.
 *
 * Returns
 * -------
 * segment
 *     Normalized non-indexed cylinder BufferGeometry.
 */
function buildLimbSegment(p0, p1, rBot, rTop, radialSegments, uvScaleV = 1) {
  const dir = p1.clone().sub(p0);
  const len = Math.max(0.05, dir.length());
  const mid = p0.clone().add(p1).multiplyScalar(0.5);
  const raw = new THREE.CylinderGeometry(rTop, rBot, len, radialSegments, 1);
  const quat = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    dir.normalize(),
  );
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  const normalized = normalizeTexturedGeo(raw, mat, 1, uvScaleV);
  raw.dispose();
  return normalized;
}

/**
 * Build a multi-branching waterfront plane / oak trunk with root flare and limbs.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry with UVs rooted slightly below y = 0.
 */
function buildOakTrunkGeo() {
  const parts = [];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.14, 0),
    new THREE.Vector3(0.04, 0.52, 0.02),
    new THREE.Vector3(-0.03, 1.08, 0.04),
    new THREE.Vector3(0.02, 1.56, -0.02),
  ]);

  const segCount = 5;
  for (let i = 0; i < segCount; i += 1) {
    const t0 = i / segCount;
    const t1 = (i + 1) / segCount;
    const p0 = curve.getPoint(t0);
    const p1 = curve.getPoint(t1);
    const flare = i === 0 ? 1.28 : 1.0;
    const rBot = (0.21 - t0 * 0.085) * flare;
    const rTop = 0.21 - t1 * 0.085;
    parts.push(buildLimbSegment(p0, p1, rBot, rTop, 8, 0.7));
  }

  // Four angled primary limbs radiating upward and outward
  const limbs = [
    { start: new THREE.Vector3(0.0, 1.24, 0.02), end: new THREE.Vector3(0.68, 2.02, 0.34), r0: 0.11, r1: 0.048 },
    { start: new THREE.Vector3(-0.02, 1.32, 0.01), end: new THREE.Vector3(-0.72, 2.08, -0.28), r0: 0.105, r1: 0.045 },
    { start: new THREE.Vector3(0.01, 1.38, -0.02), end: new THREE.Vector3(0.24, 2.18, -0.68), r0: 0.1, r1: 0.042 },
    { start: new THREE.Vector3(0.0, 1.28, 0.03), end: new THREE.Vector3(-0.28, 2.02, 0.64), r0: 0.095, r1: 0.042 },
  ];

  // Secondary forks for believable silhouette inside the crown
  const twigs = [
    { start: new THREE.Vector3(0.42, 1.72, 0.22), end: new THREE.Vector3(0.92, 2.28, -0.08), r0: 0.052, r1: 0.022 },
    { start: new THREE.Vector3(-0.44, 1.76, -0.16), end: new THREE.Vector3(-0.88, 2.38, 0.22), r0: 0.05, r1: 0.022 },
    { start: new THREE.Vector3(0.14, 1.84, -0.4), end: new THREE.Vector3(-0.22, 2.48, -0.78), r0: 0.048, r1: 0.02 },
    { start: new THREE.Vector3(-0.16, 1.74, 0.38), end: new THREE.Vector3(0.26, 2.36, 0.78), r0: 0.048, r1: 0.02 },
  ];

  for (const limb of limbs) {
    parts.push(buildLimbSegment(limb.start, limb.end, limb.r0, limb.r1, 6, 1.1));
  }
  for (const twig of twigs) {
    parts.push(buildLimbSegment(twig.start, twig.end, twig.r0, twig.r1, 5, 1.0));
  }

  return mergeAndDispose(parts);
}

/**
 * Create a gently arched subdivided botanical sprig card with full UVs.
 *
 * Parameters
 * ----------
 * width
 *     Card width in world units.
 * height
 *     Card height in world units.
 * bend
 *     Outward curvature amplitude along local Z.
 * twist
 *     Subtle longitudinal twist angle in radians.
 *
 * Returns
 * -------
 * card
 *     Non-indexed curved quad BufferGeometry centered at origin.
 */
function createSprigCard(width, height, bend = 0.22, twist = 0.14) {
  const geo = new THREE.PlaneGeometry(width, height, 3, 3);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const nx = x / (width * 0.5);
    const ny = y / (height * 0.5);
    const archZ = (1 - nx * nx * 0.65 - ny * ny * 0.55) * bend;
    const angle = ny * twist;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    pos.setXYZ(i, x * cosA - archZ * sinA, y, x * sinA + archZ * cosA);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return normalizeTexturedGeo(geo);
}

/**
 * Apply outward-bent spherical vertex normals and subtle crown AO colors.
 *
 * Parameters
 * ----------
 * geo
 *     Merged crown BufferGeometry.
 * centerY
 *     Vertical center of the foliage crown.
 * upBias
 *     Fraction of upward hemisphere bias blended into each normal.
 * minY
 *     Bottom Y coordinate of the crown for AO gradient.
 * maxY
 *     Top Y coordinate of the crown for AO gradient.
 *
 * Returns
 * -------
 * geo
 *     The mutated BufferGeometry with smooth normals and AO vertex colors.
 */
function bendCrownNormalsAndAO(geo, centerY, upBias, minY, maxY) {
  const pos = geo.getAttribute("position");
  const norm = geo.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const span = Math.max(0.2, maxY - minY);

  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    v.set(px, py - centerY, pz);
    if (v.lengthSq() < 1e-6) {
      v.set(0, 1, 0);
    } else {
      v.normalize();
    }
    v.lerp(up, upBias).normalize();
    norm.setXYZ(i, v.x, v.y, v.z);

    const h = Math.max(0, Math.min(1, (py - minY) / span));
    const radial = Math.min(1, Math.hypot(px, pz) / 1.35);
    const ao = 0.78 + h * 0.14 + radial * 0.08;
    colors[i * 3] = Math.min(1, ao);
    colors[i * 3 + 1] = Math.min(1, ao);
    colors[i * 3 + 2] = Math.min(1, ao);
  }
  norm.needsUpdate = true;
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Build a waterfront plane / oak canopy from 13 crossed curved botanical sprig cards.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry with outward-bent spherical vertex normals.
 */
function buildOakCrownGeo() {
  const rng = createRng(9013);
  const cards = [
    // Lower spreading skirt framing the four primary limbs
    { x: 0.72, y: 2.04, z: 0.32, w: 1.38, h: 1.18, rx: -0.32, ry: 0.48, rz: 0.18 },
    { x: -0.74, y: 2.08, z: -0.26, w: 1.42, h: 1.2, rx: 0.28, ry: 2.65, rz: -0.22 },
    { x: 0.24, y: 2.18, z: -0.72, w: 1.34, h: 1.14, rx: 0.34, ry: -1.18, rz: 0.15 },
    { x: -0.28, y: 2.06, z: 0.68, w: 1.32, h: 1.14, rx: -0.36, ry: 1.92, rz: -0.14 },
    // Mid-crown crossed diagonal cards filling silhouette from all angles
    { x: 0.38, y: 2.42, z: -0.12, w: 1.56, h: 1.28, rx: -0.18, ry: 0.12, rz: 0.24 },
    { x: -0.36, y: 2.46, z: 0.14, w: 1.52, h: 1.26, rx: 0.16, ry: 1.68, rz: -0.2 },
    { x: 0.08, y: 2.4, z: 0.28, w: 1.48, h: 1.24, rx: -0.24, ry: 2.38, rz: 0.12 },
    { x: -0.14, y: 2.44, z: -0.32, w: 1.46, h: 1.22, rx: 0.22, ry: -0.64, rz: -0.16 },
    // Horizontal-tilted upper umbrella cards catching zenith sunlight
    { x: 0.0, y: 2.78, z: 0.0, w: 1.72, h: 1.56, rx: -1.18, ry: 0.3, rz: 0.08 },
    { x: 0.44, y: 2.68, z: 0.22, w: 1.36, h: 1.24, rx: -1.02, ry: 1.42, rz: -0.12 },
    { x: -0.46, y: 2.72, z: -0.18, w: 1.38, h: 1.26, rx: -1.06, ry: -1.55, rz: 0.14 },
    // Interior core crossed pair to block bare sky holes through the center
    { x: 0.02, y: 2.36, z: 0.0, w: 1.58, h: 1.28, rx: 0.08, ry: 0.85, rz: 0.06 },
    { x: -0.02, y: 2.38, z: 0.0, w: 1.58, h: 1.28, rx: -0.08, ry: -0.72, rz: -0.06 },
  ];

  const parts = [];
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (const c of cards) {
    const raw = createSprigCard(c.w, c.h, 0.2 + rng() * 0.1, (rng() - 0.5) * 0.28);
    pos.set(c.x, c.y, c.z);
    euler.set(c.rx, c.ry, c.rz);
    quat.setFromEuler(euler);
    mat.compose(pos, quat, scale);
    raw.applyMatrix4(mat);
    parts.push(raw);
  }

  const merged = mergeAndDispose(parts);
  return bendCrownNormalsAndAO(merged, 2.28, 0.34, 1.45, 3.18);
}

/**
 * Build a slender vertical trunk for architectural cypress / poplar trees.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry rooted slightly below y = 0.
 */
function buildCypressTrunkGeo() {
  const parts = [];
  parts.push(
    buildLimbSegment(
      new THREE.Vector3(0, -0.14, 0),
      new THREE.Vector3(0.01, 1.85, 0),
      0.13,
      0.08,
      7,
      0.9,
    ),
  );
  parts.push(
    buildLimbSegment(
      new THREE.Vector3(0.01, 1.82, 0),
      new THREE.Vector3(0, 3.35, 0),
      0.08,
      0.025,
      6,
      0.9,
    ),
  );
  return mergeAndDispose(parts);
}

/**
 * Build a tiered upright architectural cypress / poplar canopy from sprig cards.
 *
 * Returns
 * -------
 * geometry
 *     Merged BufferGeometry with outward-bent smooth vertex normals.
 */
function buildCypressCrownGeo() {
  const tiers = [
    { y: 1.25, w: 1.12, h: 1.22, tilt: 0.18 },
    { y: 2.02, w: 1.02, h: 1.26, tilt: 0.14 },
    { y: 2.82, w: 0.84, h: 1.22, tilt: 0.11 },
    { y: 3.55, w: 0.56, h: 1.04, tilt: 0.08 },
  ];

  const parts = [];
  const mat = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);

  for (let tIdx = 0; tIdx < tiers.length; tIdx += 1) {
    const tier = tiers[tIdx];
    const baseYaw = tIdx * 0.52;
    for (let k = 0; k < 3; k += 1) {
      const yaw = baseYaw + (k / 3) * Math.PI * 2;
      const raw = createSprigCard(tier.w, tier.h, 0.14, 0.12);
      pos.set(Math.cos(yaw) * 0.08, tier.y, Math.sin(yaw) * 0.08);
      euler.set(tier.tilt * (k % 2 === 0 ? 1 : -1), yaw, 0);
      quat.setFromEuler(euler);
      mat.compose(pos, quat, scale);
      raw.applyMatrix4(mat);
      parts.push(raw);
    }
  }

  const merged = mergeAndDispose(parts);
  return bendCrownNormalsAndAO(merged, 2.35, 0.28, 0.72, 4.12);
}

/**
 * Build a weathered angular coastal basalt / granite boulder geometry.
 *
 * Returns
 * -------
 * geometry
 *     Faceted rock BufferGeometry with a flattened seated base.
 */
function buildBoulderGeo() {
  const raw = new THREE.DodecahedronGeometry(0.68, 1);
  const pos = raw.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + z * 2.7) * 0.14;
    const n2 = Math.cos(y * 4.2 - x * 2.1) * 0.09;
    const factor = 1 + n1 + n2;
    x *= factor * 1.18;
    z *= factor * 0.96;
    y *= factor * 0.58;
    if (y < -0.14) y = -0.14;
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
  raw.computeVertexNormals();
  return normalizeTexturedGeo(raw);
}

/**
 * Patch a foliage material so instanced crowns sway softly in the harbor breeze.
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
float swayH = smoothstep(0.9, 3.2, transformed.y);
#ifdef USE_INSTANCING
float swayPhase = instanceMatrix[3][0] * 0.29 + instanceMatrix[3][2] * 0.23;
#else
float swayPhase = 0.0;
#endif
transformed.x += sin(uSwayTime * 1.15 + swayPhase) * swayH * uSwayStrength;
transformed.z += cos(uSwayTime * 0.92 + swayPhase * 1.25) * swayH * uSwayStrength * 0.65;`,
      );
  };
  material.customProgramCacheKey = () => `metropolis-botanical-sway-${strength.toFixed(3)}`;
  return material;
}

/**
 * Interpolate an island contour radius at an arbitrary polar angle.
 *
 * Parameters
 * ----------
 * island
 *     Island descriptor carrying optional contour points and fallback extents.
 * angle
 *     Polar angle in radians.
 *
 * Returns
 * -------
 * radius
 *     Shoreline distance from island center at the requested angle.
 */
function islandRadiusAt(island, angle) {
  const contour = island?.contour;
  if (Array.isArray(contour) && contour.length >= 4) {
    const normA = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const f = (normA / (Math.PI * 2)) * contour.length;
    const i0 = Math.floor(f) % contour.length;
    const i1 = (i0 + 1) % contour.length;
    const frac = f - Math.floor(f);
    const r0 = Math.hypot(contour[i0][0], contour[i0][1]);
    const r1 = Math.hypot(contour[i1][0], contour[i1][1]);
    return r0 + (r1 - r0) * frac;
  }
  const hw = Number(island?.width ?? island?.padWidth ?? 0) * 0.5;
  const hd = Number(island?.depth ?? island?.padDepth ?? 0) * 0.5;
  if (hw > 0 && hd > 0) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return (hw * hd) / Math.max(1e-3, Math.hypot(hd * c, hw * s));
  }
  return Math.max(4, Number(island?.radius ?? 8));
}

/**
 * Collect building footprints from repoPlacements, lots, and island records.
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
    const width = Number(item.width ?? item.baseWidth ?? item.w ?? 2.0);
    const depth = Number(item.depth ?? item.baseDepth ?? item.d ?? 2.0);
    footprints.push({
      x: item.x,
      z: item.z,
      hw: Math.max(0.55, width * 0.5) + BUILDING_MARGIN,
      hd: Math.max(0.55, depth * 0.5) + BUILDING_MARGIN,
    });
  };

  for (const island of layout?.islands ?? []) {
    for (const lot of island?.buildings ?? island?.lots ?? island?.placements ?? []) {
      pushFootprint(lot);
    }
  }
  for (const list of [layout?.repoPlacements, layout?.nodePlacements, layout?.lots, layout?.buildings]) {
    if (!Array.isArray(list)) continue;
    for (const lot of list) {
      pushFootprint(lot);
    }
  }
  return footprints;
}

/**
 * Collect bridge endpoint clearance zones so trees never block bridge decks.
 *
 * Parameters
 * ----------
 * layout
 *     Archipelago layout object.
 *
 * Returns
 * -------
 * zones
 *     Array of circular clearance records { x, z, r }.
 */
function collectBridgeZones(layout) {
  const zones = [];
  for (const br of layout?.bridges ?? layout?.connections ?? []) {
    if (!br) continue;
    for (const pt of [br.start, br.end, br.fromPt, br.toPt]) {
      if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.z)) {
        zones.push({ x: pt.x, z: pt.z, r: 2.3 });
      }
    }
    if (Number.isFinite(br.x0) && Number.isFinite(br.z0)) zones.push({ x: br.x0, z: br.z0, r: 2.3 });
    if (Number.isFinite(br.x1) && Number.isFinite(br.z1)) zones.push({ x: br.x1, z: br.z1, r: 2.3 });
  }
  return zones;
}

/**
 * Check whether a candidate point overlaps buildings, bridges, or prior trees.
 *
 * Parameters
 * ----------
 * x
 *     World X coordinate.
 * z
 *     World Z coordinate.
 * footprints
 *     Building footprint list with margin applied.
 * bridgeZones
 *     Circular bridge clearance zones.
 * placed
 *     Existing placements for minimum spacing checks.
 * minSpacing
 *     Minimum center-to-center spacing against prior placements.
 *
 * Returns
 * -------
 * blocked
 *     True when the spot cannot hold a tree safely.
 */
function isSpotBlocked(x, z, footprints, bridgeZones, placed, minSpacing) {
  for (const fp of footprints) {
    if (Math.abs(x - fp.x) < fp.hw && Math.abs(z - fp.z) < fp.hd) {
      return true;
    }
  }
  for (const bz of bridgeZones) {
    const dx = x - bz.x;
    const dz = z - bz.z;
    if (dx * dx + dz * dz < bz.r * bz.r) {
      return true;
    }
  }
  const minSq = minSpacing * minSpacing;
  for (const item of placed) {
    const dx = x - item.x;
    const dz = z - item.z;
    if (dx * dx + dz * dz < minSq) {
      return true;
    }
  }
  return false;
}

/**
 * Estimate the resting ground elevation at a point inside an island.
 *
 * Parameters
 * ----------
 * island
 *     Island descriptor.
 * distRatio
 *     Normalized distance from island center relative to shoreline radius.
 *
 * Returns
 * -------
 * elevation
 *     World Y coordinate where a trunk base should rest.
 */
function groundElevationFor(island, distRatio) {
  if (Number.isFinite(island?.terraceY) && distRatio < TERRACE_SCALE) {
    return island.terraceY;
  }
  if (Number.isFinite(island?.lawnY) && distRatio < LAWN_SCALE) {
    return island.lawnY;
  }
  if (Number.isFinite(island?.elevation)) return island.elevation;
  if (Number.isFinite(island?.topY)) return island.topY;
  if (distRatio < TERRACE_SCALE) return TERRACE_Y;
  if (distRatio < LAWN_SCALE) return LAWN_Y;
  return QUAY_TOP_Y;
}

/**
 * Populate an InstancedMesh pair (trunk and crown) with per-instance botanical tints.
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
 *     Shared bark Material.
 * crownMat
 *     Shared foliage Material.
 * placements
 *     Array of { x, y, z, scale, yaw }.
 * tintPalette
 *     Array of THREE.Color values sampled deterministically per instance.
 * rng
 *     Seeded pseudo-random generator.
 *
 * Returns
 * -------
 * meshes
 *     Pair object containing { trunkMesh, crownMesh }.
 */
function buildTreePair(name, trunkGeo, crownGeo, trunkMat, crownMat, placements, tintPalette, rng) {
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
  const tint = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    pos.set(p.x, p.y, p.z);
    euler.set(p.leanX ?? 0, p.yaw, p.leanZ ?? 0);
    quat.setFromEuler(euler);
    scale.set(p.scale * (0.94 + rng() * 0.12), p.scale * (0.92 + rng() * 0.18), p.scale * (0.94 + rng() * 0.12));
    mat.compose(pos, quat, scale);
    trunkMesh.setMatrixAt(i, mat);
    crownMesh.setMatrixAt(i, mat);

    const baseTint = tintPalette[Math.floor(rng() * tintPalette.length)];
    tint.copy(baseTint).offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.045);
    crownMesh.setColorAt(i, tint);
  }
  trunkMesh.instanceMatrix.needsUpdate = true;
  crownMesh.instanceMatrix.needsUpdate = true;
  if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;
  trunkMesh.frustumCulled = false;
  crownMesh.frustumCulled = false;
  return { trunkMesh, crownMesh };
}

/**
 * Populate an InstancedMesh of weathered coastal basalt and granite boulders.
 *
 * Parameters
 * ----------
 * geo
 *     Shared boulder BufferGeometry.
 * mat
 *     Shared mineral rock Material.
 * placements
 *     Array of { x, y, z, sx, sy, sz, yaw }.
 * rng
 *     Seeded pseudo-random generator.
 *
 * Returns
 * -------
 * mesh
 *     Configured THREE.InstancedMesh.
 */
function buildBoulderMesh(geo, mat, placements, rng) {
  const count = Math.max(0, placements.length);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = "metropolis-boulders";
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const matrix = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const scale = new THREE.Vector3();
  const tint = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const p = placements[i];
    pos.set(p.x, p.y, p.z);
    euler.set((rng() - 0.5) * 0.14, p.yaw, (rng() - 0.5) * 0.14);
    quat.setFromEuler(euler);
    scale.set(p.sx, p.sy, p.sz);
    matrix.compose(pos, quat, scale);
    mesh.setMatrixAt(i, matrix);

    const baseTint = BOULDER_TINTS[Math.floor(rng() * BOULDER_TINTS.length)];
    tint.copy(baseTint).offsetHSL(0, 0, (rng() - 0.5) * 0.04);
    mesh.setColorAt(i, tint);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.frustumCulled = false;
  return mesh;
}

/**
 * Build realistic botanical urban trees and coastal boulders in up to 5 draw calls.
 *
 * Parameters
 * ----------
 * layout
 *     Archipelago layout containing islands, contours, elevations, and building lots.
 *
 * Returns
 * -------
 * foliage
 *     Object with { group, update(dt, reducedMotion), dispose() }.
 */
export function createCoastalFoliage(layout) {
  const group = new THREE.Group();
  group.name = "metropolis-foliage";

  const tex = getArchvizTextures?.() ?? {};
  const islands = Array.isArray(layout?.islands) ? layout.islands : [];
  const footprints = collectFootprints(layout);
  const bridgeZones = collectBridgeZones(layout);
  const rng = createRng(layout?.seed ?? 7331);
  const placed = [];

  const oakPlacements = [];
  const cypressPlacements = [];
  const boulderPlacements = [];

  for (const island of islands) {
    const cx = Number(island.x ?? 0);
    const cz = Number(island.z ?? 0);
    const nomR = Math.max(4, Number(island.radius ?? (island.width ? island.width * 0.5 : 10)));

    // 1. Waterfront plane / oak trees framing lawns and plaza edges
    const oakAttempts = Math.max(14, Math.min(44, Math.round((nomR * nomR) / 2.9)));
    for (let i = 0; i < oakAttempts; i += 1) {
      const angle = rng() * Math.PI * 2;
      const shoreR = islandRadiusAt(island, angle);
      const distRatio = 0.24 + rng() * 0.58;
      const ox = cx + Math.cos(angle) * shoreR * distRatio;
      const oz = cz + Math.sin(angle) * shoreR * distRatio;
      if (isSpotBlocked(ox, oz, footprints, bridgeZones, placed, 2.75)) continue;
      const elev = groundElevationFor(island, distRatio);
      const p = {
        x: ox,
        y: elev,
        z: oz,
        scale: 0.72 + rng() * 0.42,
        yaw: rng() * Math.PI * 2,
        leanX: (rng() - 0.5) * 0.05,
        leanZ: (rng() - 0.5) * 0.05,
      };
      oakPlacements.push(p);
      placed.push(p);
    }

    // 2. Slender architectural cypress / poplar rhythm along promenade rim
    const rimCount = Math.max(4, Math.min(12, Math.round(nomR * 0.85)));
    for (let i = 0; i < rimCount; i += 1) {
      const angle = (i / rimCount) * Math.PI * 2 + (rng() - 0.5) * 0.2;
      const shoreR = islandRadiusAt(island, angle);
      const distRatio = 0.74 + rng() * 0.1;
      const sx = cx + Math.cos(angle) * shoreR * distRatio;
      const sz = cz + Math.sin(angle) * shoreR * distRatio;
      if (isSpotBlocked(sx, sz, footprints, bridgeZones, placed, 2.15)) continue;
      const elev = groundElevationFor(island, distRatio);
      const p = {
        x: sx,
        y: elev,
        z: sz,
        scale: 0.76 + rng() * 0.36,
        yaw: rng() * Math.PI * 2,
        leanX: (rng() - 0.5) * 0.03,
        leanZ: (rng() - 0.5) * 0.03,
      };
      cypressPlacements.push(p);
      placed.push(p);
    }

    // 3. Weathered coastal boulders tucked along seawall corners and pier edges
    const boulderCount = Math.max(5, Math.min(14, Math.round(nomR * 0.9)));
    for (let i = 0; i < boulderCount; i += 1) {
      const angle = rng() * Math.PI * 2;
      const shoreR = islandRadiusAt(island, angle);
      const rEdge = shoreR * (0.98 + rng() * 0.08);
      const bx = cx + Math.cos(angle) * rEdge;
      const bz = cz + Math.sin(angle) * rEdge;
      if (isSpotBlocked(bx, bz, [], bridgeZones, boulderPlacements, 1.4)) continue;
      boulderPlacements.push({
        x: bx,
        y: QUAY_TOP_Y - 0.36 + rng() * 0.08,
        z: bz,
        sx: 0.58 + rng() * 0.82,
        sy: 0.48 + rng() * 0.56,
        sz: 0.54 + rng() * 0.78,
        yaw: rng() * Math.PI * 2,
      });
    }
    for (const pier of island.piers ?? []) {
      const ox = Number(pier.x ?? cx);
      const oz = Number(pier.z ?? cz);
      for (const side of [-1, 1]) {
        const px = ox + side * 0.72;
        const pz = oz + (rng() - 0.5) * 0.4;
        boulderPlacements.push({
          x: px,
          y: PIER_DECK_Y - 0.34,
          z: pz,
          sx: 0.48 + rng() * 0.45,
          sy: 0.38 + rng() * 0.34,
          sz: 0.48 + rng() * 0.42,
          yaw: rng() * Math.PI * 2,
        });
      }
    }
  }

  const swayUniform = { value: 0 };

  const barkMat = new THREE.MeshStandardMaterial({
    color: 0x6b5d4f,
    map: tex?.bark?.map ?? null,
    normalMap: tex?.bark?.normalMap ?? null,
    roughness: 0.94,
    metalness: 0.0,
  });

  const oakCrownMat = applyBreezeSway(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex?.leaves?.map ?? null,
      normalMap: tex?.leaves?.normalMap ?? null,
      alphaTest: tex?.leaves?.map ? 0.38 : 0.0,
      side: THREE.DoubleSide,
      roughness: 0.82,
      metalness: 0.0,
      vertexColors: true,
    }),
    swayUniform,
    0.055,
  );

  const cypressCrownMat = applyBreezeSway(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex?.leaves?.map ?? null,
      normalMap: tex?.leaves?.normalMap ?? null,
      alphaTest: tex?.leaves?.map ? 0.38 : 0.0,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.0,
      vertexColors: true,
    }),
    swayUniform,
    0.042,
  );

  const boulderMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: tex?.concrete?.normalMap ?? null,
    roughness: 0.92,
    metalness: 0.02,
  });

  const oakTrunkGeo = buildOakTrunkGeo();
  const oakCrownGeo = buildOakCrownGeo();
  const cypressTrunkGeo = buildCypressTrunkGeo();
  const cypressCrownGeo = buildCypressCrownGeo();
  const boulderGeo = buildBoulderGeo();

  const meshes = [];
  if (oakPlacements.length > 0) {
    const pair = buildTreePair(
      "metropolis-oaks",
      oakTrunkGeo,
      oakCrownGeo,
      barkMat,
      oakCrownMat,
      oakPlacements,
      BOTANICAL_TINTS,
      rng,
    );
    group.add(pair.trunkMesh, pair.crownMesh);
    meshes.push(pair.trunkMesh, pair.crownMesh);
  }
  if (cypressPlacements.length > 0) {
    const pair = buildTreePair(
      "metropolis-cypresses",
      cypressTrunkGeo,
      cypressCrownGeo,
      barkMat,
      cypressCrownMat,
      cypressPlacements,
      CYPRESS_TINTS,
      rng,
    );
    group.add(pair.trunkMesh, pair.crownMesh);
    meshes.push(pair.trunkMesh, pair.crownMesh);
  }
  if (boulderPlacements.length > 0) {
    const boulderMesh = buildBoulderMesh(boulderGeo, boulderMat, boulderPlacements, rng);
    group.add(boulderMesh);
    meshes.push(boulderMesh);
  }

  group.userData.treeCounts = {
    oaks: oakPlacements.length,
    cypresses: cypressPlacements.length,
    boulders: boulderPlacements.length,
    palms: 0,
    sakura: 0,
  };

  /**
   * Advance the gentle coastal breeze sway animation when motion is enabled.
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
   * Shared archviz textures are intentionally preserved.
   */
  const dispose = () => {
    for (const mesh of meshes) {
      mesh.dispose?.();
    }
    oakTrunkGeo.dispose();
    oakCrownGeo.dispose();
    cypressTrunkGeo.dispose();
    cypressCrownGeo.dispose();
    boulderGeo.dispose();
    barkMat.dispose();
    oakCrownMat.dispose();
    cypressCrownMat.dispose();
    boulderMat.dispose();
    group.clear();
  };

  return { group, update, dispose };
}

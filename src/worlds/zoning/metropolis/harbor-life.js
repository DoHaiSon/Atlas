/**
 * Ambient waterfront life for the zoning metropolis: sleek modern harbor
 * ferries and cabin cruisers, contemporary urban shuttles and cars on sea
 * bridges, architectural waterfront streetlamps, and small distant gulls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { getArchvizTextures } from "./assets.js";

const ISLAND_CLEARANCE = 3.2;
const WATER_Y = 0.0;
const ROAD_LANE_OFFSET = 0.36;
const DECK_BASE_Y = 0.56;
const QUAY_TOP_Y = 0.52;

const HULL_PALETTE = [
  0x1e293b,
  0x243447,
  0x334155,
  0x273644,
  0x1b2634,
  0x2c3a4a,
];

const CAR_PALETTE = [
  0x1f2937,
  0x334155,
  0x475569,
  0x64748b,
  0xcbd5e1,
  0xe2e8f0,
  0x2c4257,
  0x4a3b32,
];

/**
 * Clamp a number into an inclusive range.
 *
 * Parameters
 * ----------
 * value
 *     Input value.
 * min
 *     Lower bound.
 * max
 *     Upper bound.
 *
 * Returns
 * -------
 * clamped
 *     Value constrained to [min, max].
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Create a deterministic pseudo-random generator seeded by an integer.
 *
 * Parameters
 * ----------
 * seed
 *     Initial integer seed.
 *
 * Returns
 * -------
 * next
 *     Function returning pseudo-random floats in [0, 1).
 */
function seededRandom(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Read normalized island descriptors from a metropolis layout.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout containing an islands array.
 *
 * Returns
 * -------
 * islands
 *     Array of objects with x, z, radius, and optional contour properties.
 */
function readIslands(layout) {
  const raw = Array.isArray(layout?.islands) ? layout.islands : [];
  const out = [];
  for (const isl of raw) {
    if (!isl) continue;
    const x = Number.isFinite(isl.cx) ? isl.cx : Number.isFinite(isl.x) ? isl.x : 0;
    const z = Number.isFinite(isl.cz) ? isl.cz : Number.isFinite(isl.z) ? isl.z : 0;
    const radius = Number.isFinite(isl.radius)
      ? isl.radius
      : Number.isFinite(isl.r)
        ? isl.r
        : 6;
    out.push({
      x,
      z,
      radius: Math.max(1.5, radius),
      contour: Array.isArray(isl.contour) ? isl.contour : null,
      quayY: Number.isFinite(isl.quayY) ? isl.quayY : QUAY_TOP_Y,
    });
  }
  return out;
}

/**
 * Interpolate an island contour radius at a polar angle.
 *
 * Parameters
 * ----------
 * island
 *     Normalized island descriptor.
 * angle
 *     Polar angle in radians.
 *
 * Returns
 * -------
 * radius
 *     Shoreline distance from the island center.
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
  return island.radius;
}

/**
 * Normalize a geometry to non-indexed form with optional vertex color.
 *
 * Parameters
 * ----------
 * source
 *     Input BufferGeometry.
 * hexColor
 *     Optional hex color integer. When omitted, vertex color attribute is omitted.
 *
 * Returns
 * -------
 * geometry
 *     Normalized non-indexed BufferGeometry.
 */
function normalizeGeo(source, hexColor) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  for (const key of Object.keys(geo.attributes)) {
    if (key !== "position" && key !== "normal") geo.deleteAttribute(key);
  }
  if (hexColor !== undefined) {
    const count = geo.getAttribute("position").count;
    const color = new THREE.Color(hexColor);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = color.r;
      colors[i * 3 + 1] = color.g;
      colors[i * 3 + 2] = color.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }
  return geo;
}

/**
 * Build a sleek modern harbor ferry / cabin cruiser hull pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for ferry hulls.
 */
function createFerryHullGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.48);
  shape.quadraticCurveTo(0.38, 0.92, 0.44, 0.16);
  shape.lineTo(0.42, -1.16);
  shape.quadraticCurveTo(0.36, -1.32, 0.24, -1.34);
  shape.lineTo(-0.24, -1.34);
  shape.quadraticCurveTo(-0.36, -1.32, -0.42, -1.16);
  shape.lineTo(-0.44, 0.16);
  shape.quadraticCurveTo(-0.38, 0.92, 0, 1.48);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.035,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, 0.16, 0);

  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    const z = pos.getZ(i);
    if (z > 0.3) {
      pos.setY(i, pos.getY(i) + (z - 0.3) * 0.085);
    }
    if (pos.getY(i) < 0.02) {
      pos.setX(i, pos.getX(i) * 0.78);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return normalizeGeo(geo);
}

/**
 * Build a crisp low-profile white architectural cabin superstructure for ferries.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for cabin decks and pilothouse.
 */
function createFerryCabinGeometry() {
  const parts = [];

  // Main passenger salon deckhouse
  const lower = new THREE.BoxGeometry(0.68, 0.26, 1.62);
  lower.translate(0, 0.32, -0.14);
  parts.push(normalizeGeo(lower));

  // Upper cantilevered architectural roof overhang
  const overhang = new THREE.BoxGeometry(0.72, 0.055, 1.78);
  overhang.translate(0, 0.46, -0.18);
  parts.push(normalizeGeo(overhang));

  // Stepped forward pilothouse
  const bridge = new THREE.BoxGeometry(0.52, 0.17, 0.62);
  bridge.translate(0, 0.56, 0.18);
  parts.push(normalizeGeo(bridge));

  // Slim modern radar mast
  const mast = new THREE.BoxGeometry(0.04, 0.28, 0.06);
  mast.translate(0, 0.75, 0.16);
  parts.push(normalizeGeo(mast));

  const radar = new THREE.BoxGeometry(0.24, 0.03, 0.04);
  radar.translate(0, 0.87, 0.16);
  parts.push(normalizeGeo(radar));

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build dark tinted wraparound windows and warm teak aft deck accent strips.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed vertex-colored BufferGeometry for ferry glazing and deck accent.
 */
function createFerryGlazingGeometry() {
  const parts = [];

  // Dark tinted passenger cabin window band
  const lowerGlass = new THREE.BoxGeometry(0.7, 0.12, 1.44);
  lowerGlass.translate(0, 0.34, -0.12);
  parts.push(normalizeGeo(lowerGlass, 0x1b2b3a));

  // Pilothouse wraparound glazing
  const bridgeGlass = new THREE.BoxGeometry(0.54, 0.09, 0.52);
  bridgeGlass.translate(0, 0.56, 0.22);
  parts.push(normalizeGeo(bridgeGlass, 0x152230));

  // Warm teak-amber aft deck strip
  const deck = new THREE.BoxGeometry(0.62, 0.03, 0.36);
  deck.translate(0, 0.21, -1.12);
  parts.push(normalizeGeo(deck, 0x8f6b47));

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build a sleek contemporary urban car / EV shuttle body pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for vehicle bodies.
 */
function createCarBodyGeometry() {
  const profile = new THREE.Shape();
  profile.moveTo(-0.46, 0.08);
  profile.lineTo(-0.46, 0.2);
  profile.quadraticCurveTo(-0.42, 0.25, -0.32, 0.26);
  profile.lineTo(0.28, 0.26);
  profile.quadraticCurveTo(0.42, 0.24, 0.46, 0.17);
  profile.lineTo(0.46, 0.08);
  profile.closePath();

  const geo = new THREE.ExtrudeGeometry(profile, {
    depth: 0.36,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.02,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.18);
  geo.rotateY(Math.PI * 0.5);
  return normalizeGeo(geo);
}

/**
 * Build sleek low dark-tinted greenhouse cabin and wheels for vehicles.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for car cabins and wheel cylinders.
 */
function createCarCabinGeometry() {
  const parts = [];
  const profile = new THREE.Shape();
  profile.moveTo(-0.24, 0.24);
  profile.lineTo(-0.14, 0.39);
  profile.lineTo(0.14, 0.39);
  profile.lineTo(0.27, 0.24);
  profile.closePath();

  const cabin = new THREE.ExtrudeGeometry(profile, {
    depth: 0.3,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.015,
    bevelSegments: 1,
  });
  cabin.translate(0, 0, -0.15);
  cabin.rotateY(Math.PI * 0.5);
  parts.push(normalizeGeo(cabin));

  for (const sx of [-0.18, 0.18]) {
    for (const sz of [-0.27, 0.27]) {
      const wheel = new THREE.CylinderGeometry(0.085, 0.085, 0.06, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(sx, 0.085, sz);
      parts.push(normalizeGeo(wheel));
    }
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build crisp LED headlights and red taillight bars with vertex colors.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed vertex-colored BufferGeometry for vehicle lights.
 */
function createCarLightsGeometry() {
  const parts = [];
  for (const sign of [-1, 1]) {
    const head = new THREE.BoxGeometry(0.09, 0.035, 0.035);
    head.translate(sign * 0.125, 0.18, 0.475);
    parts.push(normalizeGeo(head, 0xfff2cc));

    const tail = new THREE.BoxGeometry(0.11, 0.03, 0.035);
    tail.translate(sign * 0.125, 0.19, -0.475);
    parts.push(normalizeGeo(tail, 0xff3b30));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build a sleek matte-dark charcoal architectural waterfront streetlamp pole.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry rooted at y = 0.
 */
function createLampPoleGeometry() {
  const parts = [];

  const base = new THREE.CylinderGeometry(0.07, 0.1, 0.18, 8);
  base.translate(0, 0.09, 0);
  parts.push(normalizeGeo(base));

  const post = new THREE.CylinderGeometry(0.032, 0.052, 2.05, 7);
  post.translate(0, 1.12, 0);
  parts.push(normalizeGeo(post));

  const arm = new THREE.BoxGeometry(0.045, 0.042, 0.44);
  arm.translate(0, 2.12, 0.19);
  parts.push(normalizeGeo(arm));

  const hood = new THREE.BoxGeometry(0.14, 0.045, 0.24);
  hood.translate(0, 2.11, 0.36);
  parts.push(normalizeGeo(hood));

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build the recessed warm tungsten luminaire lens mounted beneath a lamp hood.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for lamp lenses.
 */
function createLampLensGeometry() {
  const lens = new THREE.BoxGeometry(0.11, 0.025, 0.18);
  lens.translate(0, 2.08, 0.36);
  return normalizeGeo(lens);
}

/**
 * Build a subtle, small distant gull silhouette pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed vertex-colored BufferGeometry for distant gulls.
 */
function createSeabirdGeometry() {
  const parts = [];

  const body = new THREE.ConeGeometry(0.055, 0.38, 5);
  body.rotateX(Math.PI * 0.5);
  parts.push(normalizeGeo(body, 0xe8edf2));

  const makeWing = (sideSign) => {
    const pos = [
      sideSign * 0.025, 0.01, 0.08,
      sideSign * 0.32, 0.08, 0.0,
      sideSign * 0.025, 0.0, -0.07,

      sideSign * 0.32, 0.08, 0.0,
      sideSign * 0.62, 0.03, -0.14,
      sideSign * 0.025, 0.0, -0.07,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return normalizeGeo(geo, 0xdce3eb);
  };

  parts.push(makeWing(1));
  parts.push(makeWing(-1));

  for (const sideSign of [-1, 1]) {
    const tipPos = [
      sideSign * 0.48, 0.055, -0.06,
      sideSign * 0.72, 0.01, -0.2,
      sideSign * 0.44, 0.04, -0.12,
    ];
    const tip = new THREE.BufferGeometry();
    tip.setAttribute("position", new THREE.Float32BufferAttribute(tipPos, 3));
    tip.computeVertexNormals();
    parts.push(normalizeGeo(tip, 0x64748b));
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Compute harbor bounding center and safe orbital radius clearing every island.
 *
 * Parameters
 * ----------
 * islands
 *     Normalized island descriptors.
 *
 * Returns
 * -------
 * bounds
 *     Object containing centerX, centerZ and safeRadius.
 */
function computeHarborBounds(islands) {
  if (islands.length === 0) {
    return { centerX: 0, centerZ: 0, safeRadius: 16 };
  }
  let sumX = 0;
  let sumZ = 0;
  for (const isl of islands) {
    sumX += isl.x;
    sumZ += isl.z;
  }
  const centerX = sumX / islands.length;
  const centerZ = sumZ / islands.length;
  let maxExtent = 6;
  for (const isl of islands) {
    const d = Math.hypot(isl.x - centerX, isl.z - centerZ) + isl.radius;
    if (d > maxExtent) maxExtent = d;
  }
  return { centerX, centerZ, safeRadius: maxExtent + ISLAND_CLEARANCE + 1.2 };
}

/**
 * Build circular ring road fallback curves inside islands when no bridges exist.
 *
 * Parameters
 * ----------
 * islands
 *     Normalized island descriptors.
 *
 * Returns
 * -------
 * paths
 *     Array of curve records with curve, length and closed flag.
 */
function buildRingRoadFallback(islands) {
  const paths = [];
  for (const isl of islands) {
    const r = Math.max(2.6, isl.radius * 0.68);
    const pts = [];
    const steps = 20;
    for (let i = 0; i < steps; i += 1) {
      const a = (i / steps) * Math.PI * 2;
      pts.push(new THREE.Vector3(isl.x + Math.cos(a) * r, DECK_BASE_Y, isl.z + Math.sin(a) * r));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true);
    paths.push({ curve, length: curve.getLength(), closed: true });
  }
  return paths;
}

/**
 * Collect architectural streetlamp placements along quay promenades and bridges.
 *
 * Parameters
 * ----------
 * islands
 *     Normalized island descriptors.
 * bridgePaths
 *     Array of bridge path objects carrying curve and length.
 *
 * Returns
 * -------
 * lamps
 *     Array of { x, y, z, yaw }.
 */
function collectLampPlacements(islands, bridgePaths) {
  const lamps = [];
  const tempPos = new THREE.Vector3();
  const tempTan = new THREE.Vector3();
  const tempSide = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  for (const isl of islands) {
    const count = clamp(Math.round(isl.radius * 0.72), 4, 10);
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + 0.15;
      const r = islandRadiusAt(isl, angle) * 0.91;
      lamps.push({
        x: isl.x + Math.cos(angle) * r,
        y: isl.quayY,
        z: isl.z + Math.sin(angle) * r,
        yaw: -angle + Math.PI * 0.5,
      });
    }
  }

  for (const path of bridgePaths) {
    if (!path?.curve || !(path.length > 2.5)) continue;
    const steps = clamp(Math.floor(path.length / 7.5), 1, 3);
    for (let s = 1; s <= steps; s += 1) {
      const t = s / (steps + 1);
      path.curve.getPointAt(t, tempPos);
      path.curve.getTangentAt(t, tempTan);
      tempSide.crossVectors(up, tempTan);
      if (tempSide.lengthSq() > 1e-6) tempSide.normalize();
      const side = s % 2 === 0 ? 1 : -1;
      lamps.push({
        x: tempPos.x + tempSide.x * 0.92 * side,
        y: tempPos.y,
        z: tempPos.z + tempSide.z * 0.92 * side,
        yaw: Math.atan2(-tempSide.x * side, -tempSide.z * side),
      });
    }
  }

  return lamps;
}

/**
 * Create animated waterfront life including modern harbor ferries, contemporary
 * urban vehicles, architectural streetlamps, and small distant gulls.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout object with an islands array.
 * bridgePaths
 *     Array of { curve, length } bridge paths from createSeaBridges().
 * reducedMotion
 *     When true, scales simulation motion smoothly down.
 *
 * Returns
 * -------
 * api
 *     Object with group, update(dt, elapsed), setNight(isNight), stats(), getStats() and dispose().
 */
export function createHarborLife(layout, bridgePaths = [], reducedMotion = false) {
  const group = new THREE.Group();
  group.name = "zoning-harbor-life";

  // Read shared textures safely so materials remain jsdom-safe
  const tex = getArchvizTextures?.() ?? {};
  const islands = readIslands(layout);
  const bounds = computeHarborBounds(islands);
  const rng = seededRandom(4217 + islands.length * 131);

  const dummy = new THREE.Object3D();
  const tempPos = new THREE.Vector3();
  const tempTan = new THREE.Vector3();
  const tempSide = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const colorTmp = new THREE.Color();

  // 1. Modern harbor ferries / cabin cruisers (3 InstancedMeshes)
  const boatCount = clamp(islands.length * 2 + 2, 5, 10);
  const boatHullGeo = createFerryHullGeometry();
  const boatCabinGeo = createFerryCabinGeometry();
  const boatGlazingGeo = createFerryGlazingGeometry();

  const boatHullMat = new THREE.MeshStandardMaterial({
    roughness: 0.36,
    metalness: 0.22,
    normalMap: tex?.concrete?.normalMap ? null : null,
  });
  const boatCabinMat = new THREE.MeshStandardMaterial({
    color: 0xeef2f6,
    roughness: 0.42,
    metalness: 0.08,
  });
  const boatGlazingMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.18,
    metalness: 0.55,
    emissive: 0xffd79a,
    emissiveIntensity: 0.0,
  });

  const boatHulls = new THREE.InstancedMesh(boatHullGeo, boatHullMat, boatCount);
  const boatCabins = new THREE.InstancedMesh(boatCabinGeo, boatCabinMat, boatCount);
  const boatGlazing = new THREE.InstancedMesh(boatGlazingGeo, boatGlazingMat, boatCount);
  boatHulls.name = "harbor-ferries-hulls";
  boatCabins.name = "harbor-ferries-cabins";
  boatGlazing.name = "harbor-ferries-glazing";
  boatHulls.castShadow = true;
  boatCabins.castShadow = true;

  const boats = [];
  for (let i = 0; i < boatCount; i += 1) {
    const lane = i % 3;
    const rx = bounds.safeRadius + 2.0 + lane * 4.2 + rng() * 2.4;
    const rz = bounds.safeRadius * 0.92 + 2.0 + lane * 3.8 + rng() * 2.4;
    const dir = i % 2 === 0 ? 1 : -1;
    boats.push({
      rx,
      rz,
      angle: (i / boatCount) * Math.PI * 2 + rng() * 0.35,
      speed: (0.036 + rng() * 0.024) * dir,
      phase: rng() * Math.PI * 2,
      bobAmp: 0.038 + rng() * 0.022,
      scale: 0.62 + rng() * 0.24,
    });
    colorTmp.setHex(HULL_PALETTE[i % HULL_PALETTE.length]);
    boatHulls.setColorAt(i, colorTmp);
  }
  if (boatHulls.instanceColor) boatHulls.instanceColor.needsUpdate = true;
  group.add(boatHulls, boatCabins, boatGlazing);

  // 2. Contemporary urban cars / shuttles along bridges (or island ring roads)
  const validBridges = Array.isArray(bridgePaths)
    ? bridgePaths.filter((b) => b?.curve && b.length > 1)
    : [];
  const activeRoadPaths = validBridges.length > 0 ? validBridges : buildRingRoadFallback(islands);

  const carBodyGeo = createCarBodyGeometry();
  const carCabinGeo = createCarCabinGeometry();
  const carLightsGeo = createCarLightsGeometry();

  const carBodyMat = new THREE.MeshStandardMaterial({
    roughness: 0.34,
    metalness: 0.42,
  });
  const carCabinMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.2,
    metalness: 0.62,
  });
  const carLightsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0xffffff,
    emissiveIntensity: 0.28,
    roughness: 0.25,
  });

  const cars = [];
  for (let pIdx = 0; pIdx < activeRoadPaths.length; pIdx += 1) {
    const path = activeRoadPaths[pIdx];
    const perPath = path.closed ? 4 : clamp(Math.floor(path.length / 5.5), 2, 4);
    for (let c = 0; c < perPath; c += 1) {
      const dir = c % 2 === 0 ? 1 : -1;
      cars.push({
        path,
        t: (c + rng() * 0.45) / perPath,
        dir,
        speed: (2.6 + rng() * 1.2) / Math.max(4, path.length),
        scale: 0.78 + rng() * 0.14,
      });
    }
  }

  const carCount = Math.max(0, cars.length);
  let carBodies = null;
  let carCabins = null;
  let carLights = null;
  if (carCount > 0) {
    carBodies = new THREE.InstancedMesh(carBodyGeo, carBodyMat, carCount);
    carCabins = new THREE.InstancedMesh(carCabinGeo, carCabinMat, carCount);
    carLights = new THREE.InstancedMesh(carLightsGeo, carLightsMat, carCount);
    carBodies.name = "harbor-cars-bodies";
    carCabins.name = "harbor-cars-cabins";
    carLights.name = "harbor-cars-lights";
    carBodies.castShadow = true;

    for (let i = 0; i < carCount; i += 1) {
      colorTmp.setHex(CAR_PALETTE[i % CAR_PALETTE.length]);
      carBodies.setColorAt(i, colorTmp);
    }
    if (carBodies.instanceColor) carBodies.instanceColor.needsUpdate = true;
    group.add(carBodies, carCabins, carLights);
  }

  // 3. Architectural waterfront streetlamps along quays and bridge decks
  const lampList = collectLampPlacements(islands, validBridges);
  const lampCount = lampList.length;
  const lampPoleGeo = createLampPoleGeometry();
  const lampLensGeo = createLampLensGeometry();
  const lampPoleMat = new THREE.MeshStandardMaterial({
    color: 0x26292e,
    roughness: 0.62,
    metalness: 0.58,
  });
  const lampLensMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d6,
    emissive: 0xffcf88,
    emissiveIntensity: 0.12,
    roughness: 0.25,
    metalness: 0.0,
  });

  let lampPoles = null;
  let lampLenses = null;
  if (lampCount > 0) {
    lampPoles = new THREE.InstancedMesh(lampPoleGeo, lampPoleMat, lampCount);
    lampLenses = new THREE.InstancedMesh(lampLensGeo, lampLensMat, lampCount);
    lampPoles.name = "harbor-lamps-poles";
    lampLenses.name = "harbor-lamps-lenses";
    lampPoles.castShadow = true;

    for (let i = 0; i < lampCount; i += 1) {
      const l = lampList[i];
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, l.yaw, 0, "YXZ");
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lampPoles.setMatrixAt(i, dummy.matrix);
      lampLenses.setMatrixAt(i, dummy.matrix);
    }
    lampPoles.instanceMatrix.needsUpdate = true;
    lampLenses.instanceMatrix.needsUpdate = true;
    group.add(lampPoles, lampLenses);
  }

  // 4. Small distant gulls gliding softly high above the harbor
  const birdCount = clamp(islands.length + 5, 6, 12);
  const birdGeo = createSeabirdGeometry();
  const birdMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdMesh.name = "harbor-seabirds";

  const birds = [];
  for (let i = 0; i < birdCount; i += 1) {
    const dir = i % 2 === 0 ? 1 : -1;
    birds.push({
      radiusX: 11 + rng() * Math.max(14, bounds.safeRadius * 0.92),
      radiusZ: 9 + rng() * Math.max(12, bounds.safeRadius * 0.85),
      centerX: bounds.centerX + (rng() - 0.5) * 10,
      centerZ: bounds.centerZ + (rng() - 0.5) * 10,
      baseY: 14 + rng() * 8,
      angle: rng() * Math.PI * 2,
      speed: (0.12 + rng() * 0.09) * dir,
      flapPhase: rng() * Math.PI * 2,
      flapSpeed: 2.2 + rng() * 1.4,
      scale: 0.38 + rng() * 0.18,
      dir,
    });
  }
  group.add(birdMesh);

  let elapsed = 0;
  let currentNight = false;

  /**
   * Toggle dusk and night lighting across streetlamps, vehicles, and ferry cabins.
   *
   * Parameters
   * ----------
   * isNight
   *     True when dusk or night lighting is active.
   *
   * Returns
   * -------
   * void
   */
  function setNight(isNight) {
    currentNight = Boolean(isNight);
    lampLensMat.emissiveIntensity = currentNight ? 2.6 : 0.12;
    carLightsMat.emissiveIntensity = currentNight ? 2.4 : 0.28;
    boatGlazingMat.emissiveIntensity = currentNight ? 0.95 : 0.0;
  }

  /**
   * Update all ferry, vehicle, and distant gull instance transforms for one frame.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * elapsedOverride
   *     Optional elapsed time or legacy boolean flag.
   *
   * Returns
   * -------
   * void
   */
  function update(dt, elapsedOverride = null) {
    const clampedDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const step = clampedDt * (reducedMotion ? 0.18 : 1.0);
    if (typeof elapsedOverride === "number" && Number.isFinite(elapsedOverride) && !reducedMotion) {
      elapsed = elapsedOverride;
    } else {
      elapsed += step;
    }

    // Update modern ferries cruising smoothly around harbor perimeter orbits
    for (let i = 0; i < boatCount; i += 1) {
      const b = boats[i];
      b.angle += b.speed * step;
      const sway = Math.sin(elapsed * 0.36 + b.phase) * 0.48;
      const x = bounds.centerX + Math.cos(b.angle) * (b.rx + sway);
      const z = bounds.centerZ + Math.sin(b.angle) * (b.rz + sway * 0.78);
      const vx = -Math.sin(b.angle) * b.rx * Math.sign(b.speed);
      const vz = Math.cos(b.angle) * b.rz * Math.sign(b.speed);
      const heading = Math.atan2(vx, vz);

      const bob = Math.sin(elapsed * 1.25 + b.phase) * b.bobAmp;
      const pitch = Math.cos(elapsed * 1.02 + b.phase) * 0.015;
      const roll = Math.sin(elapsed * 0.8 + b.phase) * 0.022;

      dummy.position.set(x, WATER_Y + bob, z);
      dummy.rotation.set(pitch, heading, roll, "YXZ");
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();

      boatHulls.setMatrixAt(i, dummy.matrix);
      boatCabins.setMatrixAt(i, dummy.matrix);
      boatGlazing.setMatrixAt(i, dummy.matrix);
    }
    boatHulls.instanceMatrix.needsUpdate = true;
    boatCabins.instanceMatrix.needsUpdate = true;
    boatGlazing.instanceMatrix.needsUpdate = true;

    // Update contemporary urban vehicles traveling cleanly along bridges
    if (carCount > 0 && carBodies && carCabins && carLights) {
      for (let i = 0; i < carCount; i += 1) {
        const c = cars[i];
        c.t += c.dir * c.speed * step;
        if (c.path.closed) {
          c.t = ((c.t % 1) + 1) % 1;
        } else if (c.t > 1) {
          c.t = 1;
          c.dir = -1;
        } else if (c.t < 0) {
          c.t = 0;
          c.dir = 1;
        }

        c.path.curve.getPointAt(c.t, tempPos);
        c.path.curve.getTangentAt(c.t, tempTan);
        tempTan.multiplyScalar(c.dir);

        tempSide.crossVectors(upVec, tempTan);
        if (tempSide.lengthSq() > 1e-6) tempSide.normalize();

        const laneX = tempPos.x + tempSide.x * ROAD_LANE_OFFSET;
        const laneZ = tempPos.z + tempSide.z * ROAD_LANE_OFFSET;
        const heading = Math.atan2(tempTan.x, tempTan.z);
        const horizLen = Math.max(1e-4, Math.hypot(tempTan.x, tempTan.z));
        const pitch = -Math.atan2(tempTan.y, horizLen);

        dummy.position.set(laneX, tempPos.y + 0.03, laneZ);
        dummy.rotation.set(pitch, heading, 0, "YXZ");
        dummy.scale.setScalar(c.scale);
        dummy.updateMatrix();

        carBodies.setMatrixAt(i, dummy.matrix);
        carCabins.setMatrixAt(i, dummy.matrix);
        carLights.setMatrixAt(i, dummy.matrix);
      }
      carBodies.instanceMatrix.needsUpdate = true;
      carCabins.instanceMatrix.needsUpdate = true;
      carLights.instanceMatrix.needsUpdate = true;
    }

    // Update small distant gulls soaring high over the harbor
    for (let i = 0; i < birdCount; i += 1) {
      const bird = birds[i];
      bird.angle += bird.speed * step;
      const x = bird.centerX + Math.cos(bird.angle) * bird.radiusX;
      const z = bird.centerZ + Math.sin(bird.angle) * bird.radiusZ;
      const y = bird.baseY + Math.sin(elapsed * 0.65 + bird.flapPhase) * 0.52;

      const vx = -Math.sin(bird.angle) * bird.radiusX * Math.sign(bird.speed);
      const vz = Math.cos(bird.angle) * bird.radiusZ * Math.sign(bird.speed);
      const heading = Math.atan2(vx, vz);
      const bank = bird.dir * 0.2 + Math.sin(elapsed * 0.9 + bird.flapPhase) * 0.05;
      const wingBeat = 0.78 + Math.abs(Math.sin(elapsed * bird.flapSpeed + bird.flapPhase)) * 0.42;

      dummy.position.set(x, y, z);
      dummy.rotation.set(0.02, heading, bank, "YXZ");
      dummy.scale.set(bird.scale, bird.scale * wingBeat, bird.scale);
      dummy.updateMatrix();
      birdMesh.setMatrixAt(i, dummy.matrix);
    }
    birdMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Return normalized waterfront life statistics matching world telemetry shape.
   *
   * Returns
   * -------
   * info
   *     Object with buses, busesRunning, boats, lamps, litLamps, night, landGrowth.
   */
  function getStats() {
    return {
      buses: carCount,
      busesRunning: carCount,
      boats: boatCount,
      lamps: lampCount,
      litLamps: currentNight ? lampCount : 0,
      night: currentNight,
      landGrowth: 1,
    };
  }

  /**
   * Return instance counts and draw call count for harbor life diagnostics.
   *
   * Returns
   * -------
   * info
   *     Object merging getStats() fields with legacy diagnostic counts.
   */
  function stats() {
    const drawCalls = 3 + (carCount > 0 ? 3 : 0) + (lampCount > 0 ? 2 : 0) + 1;
    return {
      ...getStats(),
      sailboats: boatCount,
      cars: carCount,
      seabirds: birdCount,
      drawCalls,
    };
  }

  /**
   * Dispose all geometries and materials owned by harbor life.
   * Shared archviz textures are intentionally preserved.
   *
   * Returns
   * -------
   * void
   */
  function dispose() {
    boatHullGeo.dispose();
    boatCabinGeo.dispose();
    boatGlazingGeo.dispose();
    boatHullMat.dispose();
    boatCabinMat.dispose();
    boatGlazingMat.dispose();

    carBodyGeo.dispose();
    carCabinGeo.dispose();
    carLightsGeo.dispose();
    carBodyMat.dispose();
    carCabinMat.dispose();
    carLightsMat.dispose();

    lampPoleGeo.dispose();
    lampLensGeo.dispose();
    lampPoleMat.dispose();
    lampLensMat.dispose();

    birdGeo.dispose();
    birdMat.dispose();

    group.clear();
  }

  // Run one initial update so matrices are valid on frame 0
  update(0);

  return {
    group,
    update,
    setNight,
    stats,
    getStats,
    dispose,
  };
}

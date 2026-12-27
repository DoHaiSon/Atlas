/**
 * Ambient harbor life for the zoning metropolis: instanced sailboats cruising
 * safely outside island shorelines, sculpted cars crossing sea bridges (or
 * island ring roads), and soaring seabirds banking overhead.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const ISLAND_CLEARANCE = 3.0;
const WATER_Y = 0.0;
const ROAD_LANE_OFFSET = 0.38;
const DECK_BASE_Y = 0.56;

const HULL_PALETTE = [
  0x1e3a5f,
  0xf8fafc,
  0x9b2c2c,
  0x1f5c4b,
  0x334155,
  0x2b6cb0,
  0x7c2d12,
  0xe2e8f0,
];

const CAR_PALETTE = [
  0xc93a3a,
  0x2f63a8,
  0xd48f22,
  0x2d7a5e,
  0xb84b7a,
  0xe6ebf0,
  0x2b8098,
  0x6b4fa1,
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
 *     Array of objects with x, z and radius properties.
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
    out.push({ x, z, radius: Math.max(1.5, radius) });
  }
  return out;
}

/**
 * Normalize a geometry to non-indexed form with optional vertex color.
 *
 * Parameters
 * ----------
 * source
 *     Input BufferGeometry.
 * hexColor
 *     Optional hex color integer. When omitted, vertex color attribute is removed.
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
 * Build a sleek curved sailboat hull geometry pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for sailboat hulls.
 */
function createBoatHullGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.38);
  shape.quadraticCurveTo(0.42, 0.72, 0.44, -0.18);
  shape.quadraticCurveTo(0.42, -0.85, 0.28, -1.16);
  shape.lineTo(-0.28, -1.16);
  shape.quadraticCurveTo(-0.42, -0.85, -0.44, -0.18);
  shape.quadraticCurveTo(-0.42, 0.72, 0, 1.38);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.05,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.rotateX(Math.PI * 0.5);
  geo.translate(0, 0.24, 0);

  // Subtle upward sheer toward the bow
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i += 1) {
    const z = pos.getZ(i);
    if (z > 0.2) {
      pos.setY(i, pos.getY(i) + (z - 0.2) * 0.14);
    }
    if (pos.getY(i) < 0.04) {
      pos.setX(i, pos.getX(i) * 0.76);
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return normalizeGeo(geo);
}

/**
 * Build merged mast, boom and cabin geometry for sailboats.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for sailboat masts and rigging spars.
 */
function createBoatRigGeometry() {
  const mast = new THREE.CylinderGeometry(0.032, 0.044, 2.85, 6);
  mast.translate(0, 1.65, 0.14);

  const boom = new THREE.CylinderGeometry(0.025, 0.028, 1.48, 5);
  boom.rotateX(Math.PI * 0.5);
  boom.translate(0, 0.68, -0.58);

  const cabin = new THREE.BoxGeometry(0.48, 0.2, 0.66);
  cabin.translate(0, 0.32, 0.04);

  const parts = [normalizeGeo(mast), normalizeGeo(boom), normalizeGeo(cabin)];
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build billowing curved triangular mainsail and jib geometry.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for sailboat sails.
 */
function createBoatSailsGeometry() {
  const pos = [];

  const pushTri = (a, b, c) => {
    pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  };

  // Billowing mainsail subdivided in a small grid for wind camber
  const rows = 4;
  for (let r = 0; r < rows; r += 1) {
    const v0 = r / rows;
    const v1 = (r + 1) / rows;
    const y0 = 0.72 + v0 * 2.26;
    const y1 = 0.72 + v1 * 2.26;
    const aft0 = -1.26 * (1 - v0) + 0.1 * v0;
    const aft1 = -1.26 * (1 - v1) + 0.1 * v1;
    const mid0 = (0.1 + aft0) * 0.5;
    const mid1 = (0.1 + aft1) * 0.5;
    const bulge0 = Math.sin(v0 * Math.PI) * 0.22 + 0.04;
    const bulge1 = Math.sin(v1 * Math.PI) * 0.22 + 0.04;

    pushTri([0, y0, 0.12], [bulge0, y0, mid0], [0, y1, 0.12]);
    pushTri([bulge0, y0, mid0], [bulge1, y1, mid1], [0, y1, 0.12]);
    pushTri([bulge0, y0, mid0], [0.04, y0, aft0], [bulge1, y1, mid1]);
    pushTri([0.04, y0, aft0], [0.04, y1, aft1], [bulge1, y1, mid1]);
  }

  // Forward jib sail catching the breeze
  pushTri([0, 0.54, 1.24], [0.16, 0.92, 0.62], [0, 2.66, 0.2]);
  pushTri([0.16, 0.92, 0.62], [0.04, 0.62, 0.22], [0, 2.66, 0.2]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Build sculpted low-profile car body geometry pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for vehicle bodies.
 */
function createCarBodyGeometry() {
  const profile = new THREE.Shape();
  profile.moveTo(-0.42, 0.08);
  profile.lineTo(-0.42, 0.24);
  profile.quadraticCurveTo(-0.38, 0.3, -0.26, 0.31);
  profile.lineTo(0.24, 0.31);
  profile.quadraticCurveTo(0.38, 0.29, 0.42, 0.21);
  profile.lineTo(0.42, 0.08);
  profile.closePath();

  const geo = new THREE.ExtrudeGeometry(profile, {
    depth: 0.42,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.21);
  geo.rotateY(Math.PI * 0.5);
  return normalizeGeo(geo);
}

/**
 * Build dark greenhouse cabin geometry sitting atop a car body.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry for car cabins.
 */
function createCarCabinGeometry() {
  const profile = new THREE.Shape();
  profile.moveTo(-0.24, 0.29);
  profile.lineTo(-0.14, 0.46);
  profile.lineTo(0.11, 0.46);
  profile.lineTo(0.24, 0.29);
  profile.closePath();

  const geo = new THREE.ExtrudeGeometry(profile, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.02,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -0.17);
  geo.rotateY(Math.PI * 0.5);
  return normalizeGeo(geo);
}

/**
 * Build merged front headlight and rear taillight lens bars with vertex colors.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed vertex-colored BufferGeometry for vehicle lights.
 */
function createCarLightsGeometry() {
  const parts = [];
  for (const sign of [-1, 1]) {
    const head = new THREE.BoxGeometry(0.1, 0.06, 0.05);
    head.translate(sign * 0.14, 0.2, 0.45);
    parts.push(normalizeGeo(head, 0xfff3c4));

    const tail = new THREE.BoxGeometry(0.11, 0.055, 0.05);
    tail.translate(sign * 0.14, 0.21, -0.45);
    parts.push(normalizeGeo(tail, 0xff3b30));
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build a sleek V-winged soaring gull geometry pointing along +Z.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed vertex-colored BufferGeometry for seabirds.
 */
function createSeabirdGeometry() {
  const parts = [];

  // Slender fuselage
  const body = new THREE.ConeGeometry(0.08, 0.56, 5);
  body.rotateX(Math.PI * 0.5);
  parts.push(normalizeGeo(body, 0xf8fafc));

  // Swept V-wings
  const makeWing = (sideSign) => {
    const pos = [
      // Inner wing
      sideSign * 0.04, 0.02, 0.12,
      sideSign * 0.42, 0.15, 0.02,
      sideSign * 0.04, 0.0, -0.1,
      // Outer swept tip
      sideSign * 0.42, 0.15, 0.02,
      sideSign * 0.78, 0.09, -0.16,
      sideSign * 0.04, 0.0, -0.1,
    ];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.computeVertexNormals();
    return normalizeGeo(geo, 0xf1f5f9);
  };

  parts.push(makeWing(1));
  parts.push(makeWing(-1));

  // Subtle gray wingtip accents
  for (const sideSign of [-1, 1]) {
    const tipPos = [
      sideSign * 0.62, 0.12, -0.06,
      sideSign * 0.94, 0.05, -0.24,
      sideSign * 0.54, 0.09, -0.14,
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
 * Compute harbor bounding center and safe minimum orbital radius that clears
 * every island by at least ISLAND_CLEARANCE units.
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
 * Create animated harbor life including instanced sailboats, bridge/boulevard
 * cars, and soaring seabirds.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout object with an islands array.
 * bridgePaths
 *     Array of { curve, length } bridge paths from createSeaBridges().
 * reducedMotion
 *     When true, scales simulation time step to 0.2x.
 *
 * Returns
 * -------
 * api
 *     Object with group, update(dt, night), stats() and dispose().
 */
export function createHarborLife(layout, bridgePaths = [], reducedMotion = false) {
  const group = new THREE.Group();
  group.name = "zoning-harbor-life";

  const islands = readIslands(layout);
  const bounds = computeHarborBounds(islands);
  const rng = seededRandom(4217 + islands.length * 131);

  const dummy = new THREE.Object3D();
  const tempPos = new THREE.Vector3();
  const tempTan = new THREE.Vector3();
  const tempSide = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  // Sailboats (3 InstancedMeshes: hulls, masts+booms, sails)
  const boatCount = clamp(islands.length * 2 + 4, 6, 12);
  const boatHullGeo = createBoatHullGeometry();
  const boatRigGeo = createBoatRigGeometry();
  const boatSailGeo = createBoatSailsGeometry();

  const boatHullMat = new THREE.MeshStandardMaterial({
    roughness: 0.42,
    metalness: 0.14,
  });
  const boatRigMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.55,
    metalness: 0.35,
  });
  const boatSailMat = new THREE.MeshStandardMaterial({
    color: 0xfafcff,
    roughness: 0.72,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const boatHulls = new THREE.InstancedMesh(boatHullGeo, boatHullMat, boatCount);
  const boatRigs = new THREE.InstancedMesh(boatRigGeo, boatRigMat, boatCount);
  const boatSails = new THREE.InstancedMesh(boatSailGeo, boatSailMat, boatCount);
  boatHulls.name = "harbor-sailboats-hulls";
  boatRigs.name = "harbor-sailboats-rigs";
  boatSails.name = "harbor-sailboats-sails";
  boatHulls.castShadow = true;
  boatSails.castShadow = true;

  const boats = [];
  const colorTmp = new THREE.Color();
  for (let i = 0; i < boatCount; i += 1) {
    const lane = i % 3;
    const rx = bounds.safeRadius + 1.8 + lane * 3.8 + rng() * 2.2;
    const rz = bounds.safeRadius * 0.92 + 1.8 + lane * 3.4 + rng() * 2.2;
    const dir = i % 2 === 0 ? 1 : -1;
    boats.push({
      rx,
      rz,
      angle: (i / boatCount) * Math.PI * 2 + rng() * 0.4,
      speed: (0.045 + rng() * 0.032) * dir,
      phase: rng() * Math.PI * 2,
      bobAmp: 0.055 + rng() * 0.035,
      heelBase: (0.06 + rng() * 0.07) * dir,
      scale: 0.85 + rng() * 0.4,
    });
    colorTmp.setHex(HULL_PALETTE[i % HULL_PALETTE.length]);
    boatHulls.setColorAt(i, colorTmp);
  }
  if (boatHulls.instanceColor) boatHulls.instanceColor.needsUpdate = true;

  group.add(boatHulls, boatRigs, boatSails);

  // Cars on bridge paths (or island ring roads fallback)
  const activeRoadPaths =
    Array.isArray(bridgePaths) && bridgePaths.length > 0
      ? bridgePaths.filter((b) => b?.curve && b.length > 1)
      : buildRingRoadFallback(islands);

  const carBodyGeo = createCarBodyGeometry();
  const carCabinGeo = createCarCabinGeometry();
  const carLightsGeo = createCarLightsGeometry();

  const carBodyMat = new THREE.MeshStandardMaterial({
    roughness: 0.38,
    metalness: 0.32,
  });
  const carCabinMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.18,
    metalness: 0.65,
  });
  const carLightsMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: 0xffffff,
    emissiveIntensity: 0.6,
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
        speed: (2.8 + rng() * 1.4) / Math.max(4, path.length),
        scale: 0.92 + rng() * 0.16,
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

  // Soaring seabirds (1 InstancedMesh)
  const birdCount = clamp(islands.length * 2 + 8, 10, 16);
  const birdGeo = createSeabirdGeometry();
  const birdMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, birdCount);
  birdMesh.name = "harbor-seabirds";

  const birds = [];
  for (let i = 0; i < birdCount; i += 1) {
    const dir = i % 2 === 0 ? 1 : -1;
    birds.push({
      radiusX: 7 + rng() * Math.max(12, bounds.safeRadius * 0.85),
      radiusZ: 6 + rng() * Math.max(11, bounds.safeRadius * 0.78),
      centerX: bounds.centerX + (rng() - 0.5) * 8,
      centerZ: bounds.centerZ + (rng() - 0.5) * 8,
      baseY: 11 + rng() * 7,
      angle: rng() * Math.PI * 2,
      speed: (0.18 + rng() * 0.14) * dir,
      flapPhase: rng() * Math.PI * 2,
      flapSpeed: 3.4 + rng() * 2.2,
      scale: 0.85 + rng() * 0.45,
      dir,
    });
  }
  group.add(birdMesh);

  let elapsed = 0;

  /**
   * Update all sailboat, vehicle and seabird instance transforms for one frame.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * night
   *     True when night lighting is active.
   *
   * Returns
   * -------
   * void
   */
  function update(dt, night = false) {
    const clampedDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.05);
    const step = clampedDt * (reducedMotion ? 0.2 : 1.0);
    elapsed += step;

    // Update sailboats cruising safely around harbor perimeter orbits
    for (let i = 0; i < boatCount; i += 1) {
      const b = boats[i];
      b.angle += b.speed * step;
      const sway = Math.sin(elapsed * 0.42 + b.phase) * 0.6;
      const x = bounds.centerX + Math.cos(b.angle) * (b.rx + sway);
      const z = bounds.centerZ + Math.sin(b.angle) * (b.rz + sway * 0.8);
      const vx = -Math.sin(b.angle) * b.rx * Math.sign(b.speed);
      const vz = Math.cos(b.angle) * b.rz * Math.sign(b.speed);
      const heading = Math.atan2(vx, vz);

      const bob = Math.sin(elapsed * 1.45 + b.phase) * b.bobAmp;
      const pitch = Math.cos(elapsed * 1.15 + b.phase) * 0.025;
      const heel = b.heelBase + Math.sin(elapsed * 0.9 + b.phase) * 0.035;

      dummy.position.set(x, WATER_Y + bob, z);
      dummy.rotation.set(pitch, heading, heel, "YXZ");
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();

      boatHulls.setMatrixAt(i, dummy.matrix);
      boatRigs.setMatrixAt(i, dummy.matrix);
      boatSails.setMatrixAt(i, dummy.matrix);
    }
    boatHulls.instanceMatrix.needsUpdate = true;
    boatRigs.instanceMatrix.needsUpdate = true;
    boatSails.instanceMatrix.needsUpdate = true;

    // Update cars moving smoothly across bridges or island ring roads
    if (carCount > 0 && carBodies && carCabins && carLights) {
      carLightsMat.emissiveIntensity = night ? 2.8 : 0.45;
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

        dummy.position.set(laneX, tempPos.y + 0.04, laneZ);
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

    // Update soaring seabirds circling high above the harbor
    for (let i = 0; i < birdCount; i += 1) {
      const bird = birds[i];
      bird.angle += bird.speed * step;
      const x = bird.centerX + Math.cos(bird.angle) * bird.radiusX;
      const z = bird.centerZ + Math.sin(bird.angle) * bird.radiusZ;
      const y = bird.baseY + Math.sin(elapsed * 0.8 + bird.flapPhase) * 0.65;

      const vx = -Math.sin(bird.angle) * bird.radiusX * Math.sign(bird.speed);
      const vz = Math.cos(bird.angle) * bird.radiusZ * Math.sign(bird.speed);
      const heading = Math.atan2(vx, vz);
      const bank = bird.dir * 0.28 + Math.sin(elapsed * 1.1 + bird.flapPhase) * 0.08;
      const wingBeat = 0.65 + Math.abs(Math.sin(elapsed * bird.flapSpeed + bird.flapPhase)) * 0.85;

      dummy.position.set(x, y, z);
      dummy.rotation.set(0.03, heading, bank, "YXZ");
      dummy.scale.set(bird.scale, bird.scale * wingBeat, bird.scale);
      dummy.updateMatrix();
      birdMesh.setMatrixAt(i, dummy.matrix);
    }
    birdMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Return instance counts and draw call count for harbor life diagnostics.
   *
   * Returns
   * -------
   * info
   *     Object with sailboats, cars, seabirds and drawCalls counts.
   */
  function stats() {
    const drawCalls = 3 + (carCount > 0 ? 3 : 0) + 1;
    return {
      sailboats: boatCount,
      cars: carCount,
      seabirds: birdCount,
      drawCalls,
    };
  }

  /**
   * Dispose all geometries and materials owned by harbor life.
   *
   * Returns
   * -------
   * void
   */
  function dispose() {
    boatHullGeo.dispose();
    boatRigGeo.dispose();
    boatSailGeo.dispose();
    boatHullMat.dispose();
    boatRigMat.dispose();
    boatSailMat.dispose();

    carBodyGeo.dispose();
    carCabinGeo.dispose();
    carLightsGeo.dispose();
    carBodyMat.dispose();
    carCabinMat.dispose();
    carLightsMat.dispose();

    birdGeo.dispose();
    birdMat.dispose();

    group.clear();
  }

  // Run one initial update so matrices are valid on frame 0
  update(0, false);

  return {
    group,
    update,
    stats,
    dispose,
  };
}

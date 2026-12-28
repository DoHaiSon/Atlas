/**
 * Continuous living city motion layer for Atlas Zoning.
 *
 * Drives urban traffic (cars, taxis, transit buses, headlights, taillights),
 * walking pedestrians, plaza fountain water spray, streetlamp glow globes,
 * and high-altitude circling bird flocks using ten or fewer InstancedMesh
 * draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const CAR_COUNT = 40;
const BUS_COUNT = 8;
const PED_COUNT = 128;
const FOUNTAIN_DROP_COUNT = 36;
const BIRD_COUNT = 24;
const GROWTH_START = 0.08;

const CAR_PALETTE = [
  "#e6e4de",
  "#bfc5cc",
  "#4c637a",
  "#3e444c",
  "#44594d",
  "#6e3a3e",
  "#8e969e",
  "#5a6570",
];
const TAXI_COLOR = "#c9962c";

const BUS_PALETTE = [
  "#3b5949",
  "#415b75",
  "#dfd8c8",
  "#6f3a3f",
];

const PED_UPPER_PALETTE = [
  "#3f5870",
  "#40454d",
  "#6e3b3f",
  "#d9d2c5",
  "#586149",
  "#2f3d52",
  "#9a5b46",
  "#7b7d75",
];

const PED_LOWER_PALETTE = [
  "#2c3138",
  "#364454",
  "#4a4742",
  "#262b30",
];

/**
 * Clamp a numeric value into the inclusive unit interval.
 *
 * Parameters
 * ----------
 * value
 *     Input number to clamp.
 *
 * Returns
 * -------
 * clamped
 *     Value constrained between 0 and 1.
 */
function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, n));
}

/**
 * Create a deterministic seeded pseudo-random generator.
 *
 * Parameters
 * ----------
 * seed
 *     Integer seed value.
 *
 * Returns
 * -------
 * next
 *     Function returning pseudo-random floats in [0, 1).
 */
function mulberry32(seed) {
  let state = (Number(seed) || 42) >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Convert an array, Vector3, or plain object into a 3D point.
 *
 * Parameters
 * ----------
 * raw
 *     Candidate point in array or object form.
 * defaultY
 *     Fallback vertical coordinate when omitted.
 *
 * Returns
 * -------
 * point
 *     Normalized point object or null when invalid.
 */
function toPoint3(raw, defaultY = 0) {
  if (!raw) return null;
  if (Array.isArray(raw)) {
    if (raw.length >= 3) {
      return {
        x: Number(raw[0]) || 0,
        y: Number(raw[1]) || 0,
        z: Number(raw[2]) || 0,
      };
    }
    if (raw.length === 2) {
      return {
        x: Number(raw[0]) || 0,
        y: defaultY,
        z: Number(raw[1]) || 0,
      };
    }
    return null;
  }
  if (typeof raw === "object" && ("x" in raw) && ("z" in raw)) {
    return {
      x: Number(raw.x) || 0,
      y: raw.y === undefined ? defaultY : (Number(raw.y) || 0),
      z: Number(raw.z) || 0,
    };
  }
  return null;
}

/**
 * Build a closed polyline with cumulative arc lengths for smooth sampling.
 *
 * Parameters
 * ----------
 * rawPoints
 *     Sequence of loop waypoints.
 * defaultY
 *     Default height for 2D waypoints.
 *
 * Returns
 * -------
 * loop
 *     Polyline descriptor or null if degenerate.
 */
function buildClosedLoop(rawPoints, defaultY = 0.04) {
  if (!Array.isArray(rawPoints) || rawPoints.length < 2) return null;
  const points = [];
  for (let i = 0; i < rawPoints.length; i += 1) {
    const pt = toPoint3(rawPoints[i], defaultY);
    if (!pt) continue;
    const prev = points[points.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.z - prev.z) < 0.05) continue;
    points.push(pt);
  }
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  if (points.length > 2 && Math.hypot(first.x - last.x, first.z - last.z) < 0.05) {
    points.pop();
  }
  const cumLen = [0];
  let totalLen = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    totalLen += Math.hypot(b.x - a.x, b.z - a.z);
    cumLen.push(totalLen);
  }
  if (totalLen < 0.5) return null;
  return { points, cumLen, totalLen };
}

/**
 * Sample a position, forward tangent, and right-hand normal on a closed loop.
 *
 * Parameters
 * ----------
 * loop
 *     Closed polyline descriptor from buildClosedLoop.
 * distance
 *     Arc length along the loop, wrapped smoothly.
 * direction
 *     Travel direction multiplier, 1 for forward and -1 for reverse.
 * out
 *     Reusable output object to avoid per-frame allocations.
 */
function sampleLoop(loop, distance, direction, out) {
  const len = loop.totalLen;
  let d = distance % len;
  if (d < 0) d += len;

  const { points, cumLen } = loop;
  let seg = 0;
  for (let i = 0; i < points.length; i += 1) {
    if (d <= cumLen[i + 1]) {
      seg = i;
      break;
    }
  }
  const a = points[seg];
  const b = points[(seg + 1) % points.length];
  const segLen = Math.max(0.0001, cumLen[seg + 1] - cumLen[seg]);
  const t = clamp01((d - cumLen[seg]) / segLen);

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const inv = 1 / Math.max(0.0001, Math.hypot(dx, dz));
  const tx = dx * inv * direction;
  const tz = dz * inv * direction;

  out.x = a.x + dx * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + dz * t;
  out.tx = tx;
  out.tz = tz;
  out.rx = -tz;
  out.rz = tx;
}

/**
 * Generate a circular closed loop around a center point.
 *
 * Parameters
 * ----------
 * cx
 *     Center X coordinate.
 * cy
 *     Center Y coordinate.
 * cz
 *     Center Z coordinate.
 * radius
 *     Circle radius in world units.
 * segments
 *     Number of perimeter waypoints.
 *
 * Returns
 * -------
 * loop
 *     Closed polyline descriptor.
 */
function createCircleLoop(cx, cy, cz, radius, segments = 24) {
  const pts = [];
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(angle) * radius,
      y: cy,
      z: cz + Math.sin(angle) * radius,
    });
  }
  return buildClosedLoop(pts, cy);
}

/**
 * Normalize a primitive geometry so multiple parts merge cleanly.
 *
 * Parameters
 * ----------
 * geometry
 *     Source BufferGeometry instance.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed geometry with position and normal attributes only.
 */
function normalizePart(geometry) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal") {
      g.deleteAttribute(name);
    }
  }
  geometry.dispose();
  return g;
}

/**
 * Merge normalized BufferGeometry parts and dispose intermediates.
 *
 * Parameters
 * ----------
 * parts
 *     Array of normalized geometries.
 *
 * Returns
 * -------
 * merged
 *     Single merged BufferGeometry.
 */
function mergeParts(parts) {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i += 1) {
    parts[i].dispose();
  }
  return merged;
}

/**
 * Build a sculpted multi-part car body geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged car chassis, fenders, hood, trunk, and wheels geometry.
 */
function createCarBodyGeometry() {
  const parts = [];

  const main = new THREE.BoxGeometry(0.56, 0.2, 1.24);
  main.translate(0, 0.21, 0);
  parts.push(normalizePart(main));

  const hood = new THREE.BoxGeometry(0.5, 0.06, 0.34);
  hood.translate(0, 0.31, 0.38);
  parts.push(normalizePart(hood));

  const trunk = new THREE.BoxGeometry(0.5, 0.055, 0.24);
  trunk.translate(0, 0.305, -0.44);
  parts.push(normalizePart(trunk));

  const frontBumper = new THREE.BoxGeometry(0.58, 0.08, 0.08);
  frontBumper.translate(0, 0.14, 0.62);
  parts.push(normalizePart(frontBumper));

  const rearBumper = new THREE.BoxGeometry(0.58, 0.08, 0.08);
  rearBumper.translate(0, 0.14, -0.62);
  parts.push(normalizePart(rearBumper));

  const wheelOffsets = [
    [-0.27, 0.11, 0.38],
    [0.27, 0.11, 0.38],
    [-0.27, 0.11, -0.38],
    [0.27, 0.11, -0.38],
  ];
  for (let i = 0; i < wheelOffsets.length; i += 1) {
    const [wx, wy, wz] = wheelOffsets[i];
    const wheel = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8);
    wheel.rotateZ(Math.PI * 0.5);
    wheel.translate(wx, wy, wz);
    parts.push(normalizePart(wheel));
  }

  return mergeParts(parts);
}

/**
 * Build a car greenhouse cabin geometry matching the car body.
 *
 * Returns
 * -------
 * geometry
 *     Tapered cabin glass and roof geometry.
 */
function createCarCabinGeometry() {
  const parts = [];

  const lower = new THREE.BoxGeometry(0.49, 0.17, 0.66);
  lower.translate(0, 0.39, -0.05);
  parts.push(normalizePart(lower));

  const roof = new THREE.BoxGeometry(0.44, 0.05, 0.48);
  roof.translate(0, 0.49, -0.07);
  parts.push(normalizePart(roof));

  return mergeParts(parts);
}

/**
 * Build an elongated city transit bus geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Sculpted bus body, roof HVAC pod, bumpers, and wheels geometry.
 */
function createBusBodyGeometry() {
  const parts = [];

  const hull = new THREE.BoxGeometry(0.74, 0.64, 2.58);
  hull.translate(0, 0.46, 0);
  parts.push(normalizePart(hull));

  const roof = new THREE.BoxGeometry(0.68, 0.08, 2.46);
  roof.translate(0, 0.81, 0);
  parts.push(normalizePart(roof));

  const hvac = new THREE.BoxGeometry(0.46, 0.08, 0.72);
  hvac.translate(0, 0.87, -0.15);
  parts.push(normalizePart(hvac));

  const bumperF = new THREE.BoxGeometry(0.76, 0.12, 0.09);
  bumperF.translate(0, 0.19, 1.3);
  parts.push(normalizePart(bumperF));

  const bumperR = new THREE.BoxGeometry(0.76, 0.12, 0.09);
  bumperR.translate(0, 0.19, -1.3);
  parts.push(normalizePart(bumperR));

  const wheelOffsets = [
    [-0.36, 0.14, 0.82],
    [0.36, 0.14, 0.82],
    [-0.36, 0.14, -0.82],
    [0.36, 0.14, -0.82],
  ];
  for (let i = 0; i < wheelOffsets.length; i += 1) {
    const [wx, wy, wz] = wheelOffsets[i];
    const wheel = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 8);
    wheel.rotateZ(Math.PI * 0.5);
    wheel.translate(wx, wy, wz);
    parts.push(normalizePart(wheel));
  }

  return mergeParts(parts);
}

/**
 * Build a stylized pedestrian upper body geometry (torso and head).
 *
 * Returns
 * -------
 * geometry
 *     Merged torso and head silhouette.
 */
function createPedUpperGeometry() {
  const parts = [];

  const torso = new THREE.BoxGeometry(0.16, 0.24, 0.09);
  torso.translate(0, 0.34, 0);
  parts.push(normalizePart(torso));

  const head = new THREE.SphereGeometry(0.068, 7, 6);
  head.translate(0, 0.53, 0);
  parts.push(normalizePart(head));

  return mergeParts(parts);
}

/**
 * Build a stylized pedestrian lower body geometry (legs).
 *
 * Returns
 * -------
 * geometry
 *     Merged pair of trouser legs.
 */
function createPedLowerGeometry() {
  const parts = [];

  const leftLeg = new THREE.BoxGeometry(0.06, 0.22, 0.07);
  leftLeg.translate(-0.04, 0.11, 0);
  parts.push(normalizePart(leftLeg));

  const rightLeg = new THREE.BoxGeometry(0.06, 0.22, 0.07);
  rightLeg.translate(0.04, 0.11, 0);
  parts.push(normalizePart(rightLeg));

  return mergeParts(parts);
}

/**
 * Build a graceful V-wing gliding bird silhouette facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged body and swept wings geometry.
 */
function createBirdGeometry() {
  const parts = [];

  const body = new THREE.ConeGeometry(0.055, 0.34, 4);
  body.rotateX(Math.PI * 0.5);
  parts.push(normalizePart(body));

  const leftWing = new THREE.BoxGeometry(0.42, 0.018, 0.11);
  leftWing.rotateY(-0.28);
  leftWing.rotateZ(0.22);
  leftWing.translate(-0.2, 0.04, -0.02);
  parts.push(normalizePart(leftWing));

  const rightWing = new THREE.BoxGeometry(0.42, 0.018, 0.11);
  rightWing.rotateY(0.28);
  rightWing.rotateZ(-0.22);
  rightWing.translate(0.2, 0.04, -0.02);
  parts.push(normalizePart(rightWing));

  return mergeParts(parts);
}

/**
 * Create the continuous living city motion layer.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object with optional trafficLoops, sidewalkPaths,
 *     fountainPos, lampPositions, cityRadius, seed, and reducedMotion.
 *
 * Returns
 * -------
 * controller
 *     Object exposing group, setGrowth, setNight, update, stats, and dispose.
 */
export function createLivingCityMotion(options = {}) {
  const {
    trafficLoops = [],
    sidewalkPaths = [],
    fountainPos = null,
    lampPositions = [],
    cityRadius = 42,
    seed = 42,
    reducedMotion: initialReduced = false,
  } = options;

  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = "living-city-motion";

  const radius = Math.max(8, Number(cityRadius) || 42);
  const fountain = toPoint3(fountainPos, 0.05);

  const loops = [];
  for (let i = 0; i < trafficLoops.length; i += 1) {
    const built = buildClosedLoop(trafficLoops[i], 0.05);
    if (built) loops.push(built);
  }
  if (loops.length === 0) {
    loops.push(createCircleLoop(0, 0.05, 0, radius * 0.42, 28));
    loops.push(createCircleLoop(0, 0.05, 0, radius * 0.72, 36));
  }

  const walkPaths = [];
  for (let i = 0; i < sidewalkPaths.length; i += 1) {
    const built = buildClosedLoop(sidewalkPaths[i], 0.08);
    if (built) walkPaths.push(built);
  }
  if (walkPaths.length === 0) {
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.36, 24));
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.56, 30));
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.78, 36));
  }
  if (fountain) {
    walkPaths.push(createCircleLoop(fountain.x, fountain.y, fountain.z, 3.2, 20));
    walkPaths.push(createCircleLoop(fountain.x, fountain.y, fountain.z, 4.8, 24));
  }

  const lamps = [];
  for (let i = 0; i < lampPositions.length; i += 1) {
    const p = toPoint3(lampPositions[i], 2.2);
    if (p) lamps.push(p);
  }

  const geometries = [];
  const materials = [];

  const trackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };

  // Vehicle geometries and materials (draw calls 1 to 5)
  const carBodyGeo = trackGeo(createCarBodyGeometry());
  const carCabinGeo = trackGeo(createCarCabinGeometry());
  const busBodyGeo = trackGeo(createBusBodyGeometry());
  const lensGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.05));

  const carBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.38,
    metalness: 0.28,
  }));
  const carCabinMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#222c36",
    roughness: 0.18,
    metalness: 0.65,
  }));
  const busBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.45,
    metalness: 0.18,
  }));
  const headlightMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#fff5da",
    emissive: new THREE.Color("#ffe9b8"),
    emissiveIntensity: 0.45,
    roughness: 0.2,
    metalness: 0,
  }));
  const taillightMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#d9433b",
    emissive: new THREE.Color("#d92b24"),
    emissiveIntensity: 0.4,
    roughness: 0.25,
    metalness: 0,
  }));

  const carBodies = new THREE.InstancedMesh(carBodyGeo, carBodyMat, CAR_COUNT);
  const carCabins = new THREE.InstancedMesh(carCabinGeo, carCabinMat, CAR_COUNT);
  const busBodies = new THREE.InstancedMesh(busBodyGeo, busBodyMat, BUS_COUNT);
  const totalVehicles = CAR_COUNT + BUS_COUNT;
  const headlights = new THREE.InstancedMesh(lensGeo, headlightMat, totalVehicles * 2);
  const taillights = new THREE.InstancedMesh(lensGeo, taillightMat, totalVehicles * 2);

  carBodies.name = "living-cars-body";
  carCabins.name = "living-cars-cabin";
  busBodies.name = "living-buses";
  headlights.name = "living-headlights";
  taillights.name = "living-taillights";

  carBodies.frustumCulled = false;
  carCabins.frustumCulled = false;
  busBodies.frustumCulled = false;
  headlights.frustumCulled = false;
  taillights.frustumCulled = false;

  group.add(carBodies, carCabins, busBodies, headlights, taillights);

  // Pedestrian geometries and materials (draw calls 6 and 7)
  const pedUpperGeo = trackGeo(createPedUpperGeometry());
  const pedLowerGeo = trackGeo(createPedLowerGeometry());
  const pedUpperMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.85,
    metalness: 0.02,
  }));
  const pedLowerMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.9,
    metalness: 0.02,
  }));

  const pedUpper = new THREE.InstancedMesh(pedUpperGeo, pedUpperMat, PED_COUNT);
  const pedLower = new THREE.InstancedMesh(pedLowerGeo, pedLowerMat, PED_COUNT);
  pedUpper.name = "living-pedestrians-upper";
  pedLower.name = "living-pedestrians-lower";
  pedUpper.frustumCulled = false;
  pedLower.frustumCulled = false;
  group.add(pedUpper, pedLower);

  // Fountain water spray (draw call 8)
  let fountainMesh = null;
  if (fountain) {
    const dropGeo = trackGeo(new THREE.OctahedronGeometry(0.068, 0));
    const dropMat = trackMat(new THREE.MeshStandardMaterial({
      color: "#d4eef8",
      emissive: new THREE.Color("#9ad4ee"),
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.78,
      roughness: 0.12,
      metalness: 0.1,
    }));
    fountainMesh = new THREE.InstancedMesh(dropGeo, dropMat, FOUNTAIN_DROP_COUNT);
    fountainMesh.name = "living-fountain-spray";
    fountainMesh.frustumCulled = false;
    group.add(fountainMesh);
  }

  // Streetlamp glow globes (draw call 9)
  let lampMesh = null;
  let lampMat = null;
  if (lamps.length > 0) {
    const lampGeo = trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    lampMat = trackMat(new THREE.MeshStandardMaterial({
      color: "#f2e5c4",
      emissive: new THREE.Color("#ffd387"),
      emissiveIntensity: 0.2,
      roughness: 0.22,
      metalness: 0,
    }));
    lampMesh = new THREE.InstancedMesh(lampGeo, lampMat, lamps.length);
    lampMesh.name = "living-lamp-globes";
    lampMesh.frustumCulled = false;
    group.add(lampMesh);
  }

  // High-altitude bird flock (draw call 10)
  const birdGeo = trackGeo(createBirdGeometry());
  const birdMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#3f464e",
    roughness: 0.75,
    metalness: 0.05,
    side: THREE.DoubleSide,
  }));
  const birdMesh = new THREE.InstancedMesh(birdGeo, birdMat, BIRD_COUNT);
  birdMesh.name = "living-birds";
  birdMesh.frustumCulled = false;
  group.add(birdMesh);

  // Build deterministic agent states
  const tmpColor = new THREE.Color();

  const cars = [];
  for (let i = 0; i < CAR_COUNT; i += 1) {
    const loop = loops[i % loops.length];
    const direction = i % 2 === 0 ? 1 : -1;
    const isTaxi = i % 6 === 0;
    const colorHex = isTaxi
      ? TAXI_COLOR
      : CAR_PALETTE[Math.floor(rng() * CAR_PALETTE.length)];
    tmpColor.set(colorHex);
    carBodies.setColorAt(i, tmpColor);

    cars.push({
      loop,
      direction,
      offset: 0.56 + (rng() * 0.14),
      dist: rng() * loop.totalLen,
      speed: 2.2 + rng() * 2.4,
      scale: 0.94 + rng() * 0.14,
    });
  }
  if (carBodies.instanceColor) carBodies.instanceColor.needsUpdate = true;

  const buses = [];
  for (let i = 0; i < BUS_COUNT; i += 1) {
    const loop = loops[i % loops.length];
    const direction = i % 2 === 0 ? 1 : -1;
    const colorHex = BUS_PALETTE[i % BUS_PALETTE.length];
    tmpColor.set(colorHex);
    busBodies.setColorAt(i, tmpColor);

    buses.push({
      loop,
      direction,
      offset: 0.62,
      dist: (i / BUS_COUNT) * loop.totalLen + rng() * 2.5,
      speed: 1.45 + rng() * 0.85,
      scale: 0.98 + rng() * 0.06,
    });
  }
  if (busBodies.instanceColor) busBodies.instanceColor.needsUpdate = true;

  const peds = [];
  for (let i = 0; i < PED_COUNT; i += 1) {
    const path = walkPaths[i % walkPaths.length];
    const direction = rng() > 0.5 ? 1 : -1;
    tmpColor.set(PED_UPPER_PALETTE[Math.floor(rng() * PED_UPPER_PALETTE.length)]);
    pedUpper.setColorAt(i, tmpColor);
    tmpColor.set(PED_LOWER_PALETTE[Math.floor(rng() * PED_LOWER_PALETTE.length)]);
    pedLower.setColorAt(i, tmpColor);

    peds.push({
      path,
      direction,
      laneOffset: (rng() - 0.5) * 0.72,
      dist: rng() * path.totalLen,
      speed: 0.48 + rng() * 0.44,
      strideFreq: 4.5 + rng() * 2.0,
      phase: rng() * Math.PI * 2,
      scale: 0.88 + rng() * 0.24,
    });
  }
  if (pedUpper.instanceColor) pedUpper.instanceColor.needsUpdate = true;
  if (pedLower.instanceColor) pedLower.instanceColor.needsUpdate = true;

  const droplets = [];
  for (let i = 0; i < FOUNTAIN_DROP_COUNT; i += 1) {
    droplets.push({
      angle: (i / FOUNTAIN_DROP_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.2,
      phase: rng(),
      speed: 0.58 + rng() * 0.22,
      reach: 0.85 + rng() * 0.95,
      height: 1.3 + rng() * 1.15,
    });
  }

  const birds = [];
  for (let i = 0; i < BIRD_COUNT; i += 1) {
    const flock = i % 3;
    birds.push({
      cx: (flock - 1) * radius * 0.28 + (rng() - 0.5) * 6,
      cz: ((flock === 1 ? -1 : 1) * radius * 0.16) + (rng() - 0.5) * 6,
      orbitRadius: 9 + rng() * (radius * 0.42),
      altitude: 16 + rng() * 13,
      angle: rng() * Math.PI * 2,
      angularSpeed: (0.1 + rng() * 0.14) * (flock % 2 === 0 ? 1 : -1),
      bobPhase: rng() * Math.PI * 2,
      scale: 0.9 + rng() * 0.55,
    });
  }

  // Reusable math temporaries
  const dummy = new THREE.Object3D();
  const sample = { x: 0, y: 0, z: 0, tx: 0, tz: 1, rx: 1, rz: 0 };

  let growth = 1;
  let nightTarget = 0;
  let nightLevel = 0;
  let simTime = 0;
  let activeCars = CAR_COUNT;
  let activeBuses = BUS_COUNT;
  let activePeds = PED_COUNT;
  let activeDrops = fountain ? FOUNTAIN_DROP_COUNT : 0;
  let activeLamps = lamps.length;

  /**
   * Place static streetlamp glow globes for the currently active lamp count.
   */
  function syncLampMatrices() {
    if (!lampMesh) return;
    for (let i = 0; i < activeLamps; i += 1) {
      const lp = lamps[i];
      dummy.position.set(lp.x, lp.y, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      lampMesh.setMatrixAt(i, dummy.matrix);
    }
    lampMesh.count = activeLamps;
    lampMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Update emissive intensities for headlights, taillights, and lamps.
   */
  function syncEmissives() {
    const n = nightLevel;
    headlightMat.emissiveIntensity = 0.45 + n * 1.75;
    taillightMat.emissiveIntensity = 0.4 + n * 1.6;
    if (lampMat) {
      lampMat.emissiveIntensity = 0.2 + n * 1.9;
    }
  }

  /**
   * Set the city growth progress controlling entity population.
   *
   * Parameters
   * ----------
   * t
   *     Normalized growth value from 0 (forest) to 1 (full city).
   */
  function setGrowth(t) {
    growth = clamp01(t);
    if (growth <= GROWTH_START) {
      activeCars = 0;
      activeBuses = 0;
      activePeds = 0;
      activeDrops = 0;
      activeLamps = 0;
    } else {
      const u = (growth - GROWTH_START) / (1 - GROWTH_START);
      activeCars = Math.round(CAR_COUNT * Math.min(1, u * 1.15));
      activeBuses = Math.round(BUS_COUNT * Math.min(1, Math.max(0, (u - 0.08) / 0.92)));
      activePeds = Math.round(PED_COUNT * Math.min(1, u * 1.05));
      activeDrops = fountain
        ? Math.round(FOUNTAIN_DROP_COUNT * Math.min(1, Math.max(0, (u - 0.08) / 0.45)))
        : 0;
      activeLamps = Math.round(lamps.length * Math.min(1, Math.max(0, (u - 0.04) / 0.5)));
    }

    carBodies.count = activeCars;
    carCabins.count = activeCars;
    busBodies.count = activeBuses;
    headlights.count = (activeCars + activeBuses) * 2;
    taillights.count = (activeCars + activeBuses) * 2;
    pedUpper.count = activePeds;
    pedLower.count = activePeds;
    if (fountainMesh) fountainMesh.count = activeDrops;
    syncLampMatrices();
  }

  /**
   * Toggle or blend dusk and night illumination for vehicle and street lamps.
   *
   * Parameters
   * ----------
   * isNight
   *     Boolean night flag or numeric dusk blend factor in [0, 1].
   */
  function setNight(isNight) {
    nightTarget = typeof isNight === "number" ? clamp01(isNight) : (isNight ? 1 : 0);
    nightLevel = nightTarget;
    syncEmissives();
  }

  /**
   * Advance all animated city systems by one simulation step.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * elapsed
   *     Optional total elapsed time in seconds.
   * reducedMotion
   *     When true, scales motion gracefully to 0.25x instead of stopping.
   */
  function update(dt = 0.016, elapsed = 0, reducedMotion = initialReduced) {
    const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0));
    const speedScale = reducedMotion ? 0.25 : 1.0;
    const step = safeDt * speedScale;
    simTime += step;
    const timeRef = Number.isFinite(Number(elapsed)) && Number(elapsed) > 0 ? Number(elapsed) : simTime;

    // Smooth dusk/night interpolation if drifting
    if (Math.abs(nightLevel - nightTarget) > 0.001) {
      nightLevel += (nightTarget - nightLevel) * Math.min(1, safeDt * 4.5);
      syncEmissives();
    }

    // Cars and taxis plus paired headlights and taillights
    let lightIdx = 0;
    for (let i = 0; i < activeCars; i += 1) {
      const car = cars[i];
      car.dist = (car.dist + car.speed * step * car.direction) % car.loop.totalLen;
      if (car.dist < 0) car.dist += car.loop.totalLen;
      sampleLoop(car.loop, car.dist, car.direction, sample);

      const px = sample.x + sample.rx * car.offset;
      const pz = sample.z + sample.rz * car.offset;
      const py = sample.y;
      const yaw = Math.atan2(sample.tx, sample.tz);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(car.scale);
      dummy.updateMatrix();
      carBodies.setMatrixAt(i, dummy.matrix);
      carCabins.setMatrixAt(i, dummy.matrix);

      const front = 0.65 * car.scale;
      const rear = -0.65 * car.scale;
      const spread = 0.18 * car.scale;
      const lampY = py + 0.21 * car.scale;

      for (const side of [-1, 1]) {
        dummy.position.set(
          px + sample.tx * front + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * front + sample.rz * (spread * side),
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(car.scale);
        dummy.updateMatrix();
        headlights.setMatrixAt(lightIdx, dummy.matrix);

        dummy.position.set(
          px + sample.tx * rear + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * rear + sample.rz * (spread * side),
        );
        dummy.updateMatrix();
        taillights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }
    }

    // Transit buses plus paired headlights and taillights
    for (let i = 0; i < activeBuses; i += 1) {
      const bus = buses[i];
      bus.dist = (bus.dist + bus.speed * step * bus.direction) % bus.loop.totalLen;
      if (bus.dist < 0) bus.dist += bus.loop.totalLen;
      sampleLoop(bus.loop, bus.dist, bus.direction, sample);

      const px = sample.x + sample.rx * bus.offset;
      const pz = sample.z + sample.rz * bus.offset;
      const py = sample.y;
      const yaw = Math.atan2(sample.tx, sample.tz);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(bus.scale);
      dummy.updateMatrix();
      busBodies.setMatrixAt(i, dummy.matrix);

      const front = 1.32 * bus.scale;
      const rear = -1.32 * bus.scale;
      const spread = 0.25 * bus.scale;
      const lampY = py + 0.27 * bus.scale;

      for (const side of [-1, 1]) {
        dummy.position.set(
          px + sample.tx * front + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * front + sample.rz * (spread * side),
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(bus.scale * 1.25);
        dummy.updateMatrix();
        headlights.setMatrixAt(lightIdx, dummy.matrix);

        dummy.position.set(
          px + sample.tx * rear + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * rear + sample.rz * (spread * side),
        );
        dummy.updateMatrix();
        taillights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }
    }

    if (activeCars > 0) {
      carBodies.instanceMatrix.needsUpdate = true;
      carCabins.instanceMatrix.needsUpdate = true;
    }
    if (activeBuses > 0) {
      busBodies.instanceMatrix.needsUpdate = true;
    }
    if (activeCars + activeBuses > 0) {
      headlights.instanceMatrix.needsUpdate = true;
      taillights.instanceMatrix.needsUpdate = true;
    }

    // Walking pedestrians with subtle stride bob and sway
    for (let i = 0; i < activePeds; i += 1) {
      const ped = peds[i];
      ped.dist = (ped.dist + ped.speed * step * ped.direction) % ped.path.totalLen;
      if (ped.dist < 0) ped.dist += ped.path.totalLen;
      sampleLoop(ped.path, ped.dist, ped.direction, sample);

      const stride = simTime * ped.strideFreq + ped.phase;
      const bob = Math.abs(Math.sin(stride)) * 0.045;
      const sway = Math.sin(stride) * 0.025;
      const px = sample.x + sample.rx * (ped.laneOffset + sway);
      const pz = sample.z + sample.rz * (ped.laneOffset + sway);
      const py = sample.y + bob;
      const yaw = Math.atan2(sample.tx, sample.tz);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, Math.sin(stride) * 0.05);
      dummy.scale.setScalar(ped.scale);
      dummy.updateMatrix();
      pedUpper.setMatrixAt(i, dummy.matrix);

      dummy.position.set(px, sample.y, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.setScalar(ped.scale);
      dummy.updateMatrix();
      pedLower.setMatrixAt(i, dummy.matrix);
    }
    if (activePeds > 0) {
      pedUpper.instanceMatrix.needsUpdate = true;
      pedLower.instanceMatrix.needsUpdate = true;
    }

    // Plaza fountain arcing droplets
    if (fountainMesh && fountain && activeDrops > 0) {
      for (let i = 0; i < activeDrops; i += 1) {
        const drop = droplets[i];
        drop.phase = (drop.phase + drop.speed * step) % 1;
        const p = drop.phase;
        const rad = p * drop.reach;
        const arcY = 4 * drop.height * p * (1 - p);
        const wobble = Math.sin(timeRef * 1.4 + i) * 0.04 * p;
        const angle = drop.angle + wobble;

        dummy.position.set(
          fountain.x + Math.cos(angle) * rad,
          fountain.y + 0.45 + arcY,
          fountain.z + Math.sin(angle) * rad,
        );
        dummy.rotation.set(0, angle, 0);
        const s = 0.75 + Math.sin(p * Math.PI) * 0.55;
        dummy.scale.set(s * 0.85, s * 1.25, s * 0.85);
        dummy.updateMatrix();
        fountainMesh.setMatrixAt(i, dummy.matrix);
      }
      fountainMesh.instanceMatrix.needsUpdate = true;
    }

    // High-altitude circling birds (always active, even at growth = 0)
    for (let i = 0; i < BIRD_COUNT; i += 1) {
      const bird = birds[i];
      bird.angle += bird.angularSpeed * step;
      const bx = bird.cx + Math.cos(bird.angle) * bird.orbitRadius;
      const bz = bird.cz + Math.sin(bird.angle) * bird.orbitRadius;
      const by = bird.altitude + Math.sin(simTime * 1.1 + bird.bobPhase) * 0.9;
      const dirSign = bird.angularSpeed >= 0 ? 1 : -1;
      const tx = -Math.sin(bird.angle) * dirSign;
      const tz = Math.cos(bird.angle) * dirSign;
      const yaw = Math.atan2(tx, tz);
      const bank = -0.18 * dirSign + Math.sin(simTime * 3.8 + bird.bobPhase) * 0.14;

      dummy.position.set(bx, by, bz);
      dummy.rotation.set(0, yaw, bank);
      dummy.scale.setScalar(bird.scale);
      dummy.updateMatrix();
      birdMesh.setMatrixAt(i, dummy.matrix);
    }
    birdMesh.instanceMatrix.needsUpdate = true;
  }

  /**
   * Return live counts of animated city entities and current growth value.
   *
   * Returns
   * -------
   * info
   *     Snapshot containing movingCars, movingBuses, walkingPeople,
   *     lamps, litLamps, birds, and growth.
   */
  function stats() {
    return {
      movingCars: activeCars,
      movingBuses: activeBuses,
      walkingPeople: activePeds,
      lamps: activeLamps,
      litLamps: (nightLevel > 0.15 || nightTarget > 0.15) ? activeLamps : 0,
      birds: BIRD_COUNT,
      growth,
    };
  }

  /**
   * Dispose all owned Three.js geometries and materials.
   */
  function dispose() {
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i].dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i].dispose();
    }
    geometries.length = 0;
    materials.length = 0;
  }

  // Initialize starting matrices so the very first rendered frame is populated
  setGrowth(1);
  syncEmissives();
  update(0, 0, initialReduced);

  return {
    group,
    setGrowth,
    setNight,
    update,
    stats,
    dispose,
  };
}

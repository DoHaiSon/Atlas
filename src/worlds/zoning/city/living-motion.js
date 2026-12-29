/**
 * Continuous living city motion layer for Atlas Zoning.
 *
 * Drives urban traffic across 8 distinct multi-part InstancedMesh archetypes
 * (motorcycles/scooters, 4-seat sedans/coupes, 5-seat hatchbacks/crossovers,
 * 7-seat large SUVs/MPVs, police cruisers with flashing red/blue lightbars,
 * fire trucks with roof ladders and red/amber beacons, coach/city buses, and
 * cab-over delivery vans), paired HDR headlights and taillights, walking
 * pedestrians, Central Park fountain spray, streetlamp glow globes and
 * additive asphalt light-pools, cycling intersection traffic lights, pulsing
 * rooftop aviation beacons, spinning HVAC cooling fans, high-altitude circling
 * bird flocks, a skyline patrol helicopter, an optional 4-car illuminated
 * elevated metro train, and an optional rotating Ferris wheel.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const MOTO_COUNT = 126;
const SEDAN_COUNT = 84;
const HATCH_COUNT = 70;
const SUV7_COUNT = 56;
const POLICE_COUNT = 20;
const FIRE_COUNT = 10;
const VAN_COUNT = 24;
const BUS_COUNT = 38;
const PED_COUNT = 1120;
const PED_ARCHETYPE_COUNT = 8;
const FOUNTAIN_DROP_COUNT = 36;
const BIRD_COUNT = 24;
const METRO_CAR_COUNT = 4;
const METRO_CAR_SPACING = 3.55;
const FERRIS_GONDOLA_COUNT = 16;
const FERRIS_RIM_LIGHT_COUNT = 32;
const DEFAULT_UNLOCK_GROWTH = 0.22;
const UNLOCK_RAMP_SPAN = 0.05;
const HELI_GROWTH_START = 0.35;
const METRO_GROWTH_START = 0.62;
const FERRIS_GROWTH_START = 0.5;
const VEHICLE_HEADWAY_GAP = 1.25;
const VEHICLE_BRAKE_ZONE = 3.6;
const VEHICLE_CROSS_CLEARANCE = 1.6;
const SPATIAL_CELL_SIZE = 4.0;
const PED_VEHICLE_YIELD_DIST = 0.95;
const PED_BUILDING_MARGIN = 0.15;
const PED_LEG_SWING_RAD = 0.62;
const PED_TORSO_TWIST_RAD = 0.14;
const PED_SHOULDER_SWAY_RAD = 0.085;
const PED_STRIDE_BOB_M = 0.048;
const MAX_FRAME_DT = 0.12;
const MAX_SUBSTEP_DT = 0.04;
const PED_PORTAL_DURATION = 0.85;
const PED_INSIDE_MIN = 1.5;
const PED_INSIDE_SPAN = 4.0;
const PED_TRIP_MIN = 12.0;
const PED_TRIP_SPAN = 23.0;
const VEHICLE_EDGE_FADE_DIST = 6.0;
const DOORWAY_SEARCH_RADIUS = 3.5;
const FALLBACK_DOORWAY_MAX_DIST = 6.0;

const MOTO_PALETTE = [
  "#d9463e",
  "#2f6fa3",
  "#e6b635",
  "#48525c",
  "#e8ecee",
  "#3d8068",
  "#cf7638",
  "#5a4c78",
];
const SEDAN_PALETTE = [
  "#e6e4de",
  "#bfc5cc",
  "#4c637a",
  "#3e444c",
  "#44594d",
  "#6e3a3e",
  "#b82e2e",
  "#1e4d7b",
  "#d4a026",
  "#5a6570",
];
const HATCH_PALETTE = [
  "#c85a4b",
  "#4c7a96",
  "#7a9668",
  "#d9c36a",
  "#cfd5db",
  "#525962",
  "#8b6b8e",
  "#e4e1d9",
];
const SUV7_PALETTE = [
  "#2d3238",
  "#48534a",
  "#dad6cc",
  "#3e4d5c",
  "#665b4f",
  "#543a3a",
  "#6c747c",
];
const VAN_PALETTE = [
  "#eaebe8",
  "#d8dde2",
  "#7e8892",
  "#59636e",
  "#cfd6dc",
  "#e0d8c8",
];
const BUS_PALETTE = [
  "#3b5949",
  "#415b75",
  "#dfd8c8",
  "#6f3a3f",
  "#2f5b7a",
  "#b87632",
  "#4d6352",
];

const PED_UPPER_PALETTE = [
  "#243b5a", // navy
  "#2f63b8", // royal blue
  "#68a4d4", // sky blue
  "#267a7e", // teal
  "#2a8f63", // emerald
  "#2f5c3e", // forest green
  "#7b9a7d", // sage
  "#636f41", // olive
  "#b82e36", // crimson
  "#6e2636", // burgundy
  "#df6d59", // coral
  "#d98395", // rose
  "#d9a734", // mustard
  "#c68b2c", // ochre
  "#cc6028", // burnt orange
  "#b85f45", // terracotta
  "#b88d62", // camel
  "#d8c7a6", // sand
  "#9c8bc4", // lavender
  "#693c5e", // plum
  "#383c42", // charcoal
  "#5a6672", // slate
  "#6b4f3e", // mocha
  "#ede6d6", // cream
  "#f4f5f6", // crisp white
  "#4c6f94", // denim blue
  "#6fc2ab", // mint
  "#9a958e", // warm grey
];

const PED_LOWER_PALETTE = [
  "#2b4363", // indigo jeans
  "#6888ab", // light denim
  "#34383e", // charcoal
  "#1e2126", // black
  "#b5a37e", // khaki
  "#d4c5a5", // beige
  "#4e573a", // olive
  "#223048", // navy
  "#5c4230", // brown
  "#7c8288", // grey
  "#e6dfd0", // cream
  "#5c2832", // burgundy
  "#38434d", // dark slate
  "#9e7c58", // tan
  "#2c3035", // washed black
  "#a9a49b", // stone
  "#2e4736", // forest
  "#8c4732", // rust
];

const PED_HIP_Y = 0.245;

const HEADLIGHT_COLOR = "#fff6dc";
const TAILLIGHT_COLOR = "#ff2a38";
const FERRIS_LIGHT_WARM = "#ffe3a3";
const FERRIS_LIGHT_CYAN = "#6ee7ff";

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
 * Compute a smooth scale gate in [0, 1] from current growth and unlock threshold.
 *
 * Parameters
 * ----------
 * currentGrowth
 *     Normalized city growth value from 0 (forest) to 1 (full city).
 * unlockGrowth
 *     Growth threshold at which the road or sidewalk becomes active.
 *
 * Returns
 * -------
 * scale
 *     Zero when growth is zero or below unlockGrowth, otherwise ramps 0 to 1.
 */
function computeUnlockScale(currentGrowth, unlockGrowth) {
  if (currentGrowth <= 0 || currentGrowth < unlockGrowth) return 0;
  return clamp01((currentGrowth - unlockGrowth) / UNLOCK_RAMP_SPAN);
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
 * Smooth sharp corners of a closed polyline with quadratic Bezier fillets.
 *
 * Parameters
 * ----------
 * points
 *     Ordered corner waypoints of the closed loop.
 * cornerRadius
 *     Desired fillet trim distance along each corner edge.
 * arcSegments
 *     Number of subdivisions along each curved corner.
 *
 * Returns
 * -------
 * smoothed
 *     New waypoint array with rounded corners.
 */
function filletClosedPoints(points, cornerRadius = 1.6, arcSegments = 4) {
  const n = points.length;
  if (n < 3 || cornerRadius <= 0.05) return points;

  const out = [];
  for (let i = 0; i < n; i += 1) {
    const a = points[(i - 1 + n) % n];
    const b = points[i];
    const c = points[(i + 1) % n];

    const v1x = a.x - b.x;
    const v1z = a.z - b.z;
    const v2x = c.x - b.x;
    const v2z = c.z - b.z;
    const l1 = Math.hypot(v1x, v1z);
    const l2 = Math.hypot(v2x, v2z);

    if (l1 < 0.25 || l2 < 0.25) {
      out.push(b);
      continue;
    }

    const u1x = v1x / l1;
    const u1z = v1z / l1;
    const u2x = v2x / l2;
    const u2z = v2z / l2;
    const dot = u1x * u2x + u1z * u2z;

    if (dot > 0.92 || dot < -0.92) {
      out.push(b);
      continue;
    }

    const trim = Math.min(cornerRadius, l1 * 0.32, l2 * 0.32);
    if (trim < 0.15) {
      out.push(b);
      continue;
    }

    const p0x = b.x + u1x * trim;
    const p0z = b.z + u1z * trim;
    const p2x = b.x + u2x * trim;
    const p2z = b.z + u2z * trim;

    for (let s = 0; s <= arcSegments; s += 1) {
      const t = s / arcSegments;
      const omt = 1 - t;
      const px = omt * omt * p0x + 2 * omt * t * b.x + t * t * p2x;
      const pz = omt * omt * p0z + 2 * omt * t * b.z + t * t * p2z;
      out.push({ x: px, y: b.y, z: pz });
    }
  }

  return out;
}

/**
 * Extract a waypoint array from either a raw array or a descriptor object.
 *
 * Parameters
 * ----------
 * entry
 *     Candidate path entry as an array or object containing a points field.
 *
 * Returns
 * -------
 * points
 *     Array of waypoints or null when unavailable.
 */
function extractPoints(entry) {
  return Array.isArray(entry) ? entry : (Array.isArray(entry?.points) ? entry.points : null);
}

/**
 * Build a closed or open polyline with cumulative arc lengths for sampling.
 *
 * Parameters
 * ----------
 * rawEntry
 *     Sequence of loop waypoints or descriptor object with points, isClosed,
 *     closed, width, and optional unlockGrowth.
 * defaultY
 *     Default height for 2D waypoints.
 * cornerRadius
 *     Optional fillet radius for smoothing orthogonal closed corners.
 *
 * Returns
 * -------
 * loop
 *     Polyline descriptor or null if degenerate.
 */
function buildClosedLoop(rawEntry, defaultY = 0.04, cornerRadius = 0) {
  const rawPoints = extractPoints(rawEntry);
  if (!Array.isArray(rawPoints) || rawPoints.length < 2) return null;

  const isObj = rawEntry && typeof rawEntry === "object" && !Array.isArray(rawEntry);
  const width = isObj && Number.isFinite(Number(rawEntry.width)) ? Number(rawEntry.width) : null;
  const unlockGrowth = isObj && Number.isFinite(Number(rawEntry.unlockGrowth))
    ? clamp01(rawEntry.unlockGrowth)
    : DEFAULT_UNLOCK_GROWTH;
  const explicitClosed = isObj
    ? (rawEntry.isClosed === false || rawEntry.closed === false
      ? false
      : (rawEntry.isClosed === true || rawEntry.closed === true ? true : null))
    : null;
  const entryExit = Boolean(isObj && rawEntry.entryExit === true);

  let points = [];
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
  const endDist = Math.hypot(first.x - last.x, first.z - last.z);
  const open = points.length === 2
    ? true
    : (explicitClosed === false ? true : (explicitClosed === true ? false : endDist > 2.0));

  if (!open) {
    if (points.length > 2 && endDist < 0.05) {
      points.pop();
    }
    if (cornerRadius > 0 && points.length >= 3) {
      points = filletClosedPoints(points, cornerRadius, 4);
    }
  }

  const cumLen = [0];
  let totalLen = 0;
  const segCount = open ? points.length - 1 : points.length;
  for (let i = 0; i < segCount; i += 1) {
    const a = points[i];
    const b = open ? points[i + 1] : points[(i + 1) % points.length];
    totalLen += Math.hypot(b.x - a.x, b.z - a.z);
    cumLen.push(totalLen);
  }
  if (totalLen < 0.5) return null;
  return { points, cumLen, totalLen, open, width, unlockGrowth, entryExit };
}

/**
 * Sample a position, forward tangent, and right-hand normal on a path.
 *
 * For open two-way avenues, distance ping-pongs cleanly along [0, totalLen]
 * and reverses the tangent so opposite travel stays in opposing right-hand
 * lanes strictly on the paved segment.
 *
 * Parameters
 * ----------
 * loop
 *     Polyline descriptor from buildClosedLoop.
 * distance
 *     Arc length along the path, wrapped or ping-ponged smoothly.
 * direction
 *     Travel direction multiplier, 1 for forward and -1 for reverse.
 * out
 *     Reusable output object to avoid per-frame allocations.
 */
function sampleLoop(loop, distance, direction, out) {
  const len = loop.totalLen;
  const { points, cumLen, open } = loop;
  let d;
  let travelDir = direction >= 0 ? 1 : -1;

  if (open) {
    if (loop.entryExit) {
      d = Math.max(0, Math.min(len, distance));
    } else {
      const cycle = len * 2;
      let pingPong = distance % cycle;
      if (pingPong < 0) pingPong += cycle;
      if (pingPong <= len) {
        d = pingPong;
      } else {
        d = cycle - pingPong;
        travelDir *= -1;
      }
    }
  } else {
    d = distance % len;
    if (d < 0) d += len;
  }

  const segCount = open ? points.length - 1 : points.length;
  let seg = 0;
  for (let i = 0; i < segCount; i += 1) {
    if (d <= cumLen[i + 1]) {
      seg = i;
      break;
    }
  }
  const a = points[seg];
  const b = open ? points[seg + 1] : points[(seg + 1) % points.length];
  const segLen = Math.max(0.0001, cumLen[seg + 1] - cumLen[seg]);
  const t = clamp01((d - cumLen[seg]) / segLen);

  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const inv = 1 / Math.max(0.0001, Math.hypot(dx, dz));
  const tx = dx * inv * travelDir;
  const tz = dz * inv * travelDir;

  out.x = a.x + dx * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + dz * t;
  out.tx = tx;
  out.tz = tz;
  out.rx = -tz;
  out.rz = tx;
}

/**
 * Generate a rectangular closed promenade loop around a center point.
 *
 * Parameters
 * ----------
 * cx
 *     Center X coordinate.
 * cy
 *     Center Y coordinate.
 * cz
 *     Center Z coordinate.
 * width
 *     Rectangle span along X in world units.
 * depth
 *     Rectangle span along Z in world units.
 * cornerRadius
 *     Optional fillet radius for smoothing corners.
 *
 * Returns
 * -------
 * loop
 *     Closed rectangular polyline descriptor.
 */
function createRectLoop(cx, cy, cz, width, depth, cornerRadius = 0.6) {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  return buildClosedLoop(
    [
      { x: cx - hw, y: cy, z: cz - hd },
      { x: cx + hw, y: cy, z: cz - hd },
      { x: cx + hw, y: cy, z: cz + hd },
      { x: cx - hw, y: cy, z: cz + hd },
    ],
    cy,
    cornerRadius,
  );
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
  return buildClosedLoop(pts, cy, 0);
}

/**
 * Normalize a primitive geometry so multiple parts merge cleanly.
 *
 * Parameters
 * ----------
 * geometry
 *     Source BufferGeometry instance.
 * colorHex
 *     Optional hex color to bake into a vertex color attribute.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed geometry with position, normal, and optional color attributes.
 */
function normalizePart(geometry, colorHex = null) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (!g.getAttribute("normal")) g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) {
    if (name !== "position" && name !== "normal") {
      g.deleteAttribute(name);
    }
  }
  if (colorHex !== null) {
    const col = new THREE.Color(colorHex);
    const count = g.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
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
 * Build a motorcycle or scooter chassis and rider torso geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged slim chassis fairing, rear seat cowl, rider torso, and arms.
 */
function createMotoBodyGeometry() {
  const parts = [];

  const fairing = new THREE.BoxGeometry(0.14, 0.14, 0.44);
  fairing.translate(0, 0.21, 0.02);
  parts.push(normalizePart(fairing));

  const tail = new THREE.BoxGeometry(0.13, 0.1, 0.22);
  tail.translate(0, 0.28, -0.14);
  parts.push(normalizePart(tail));

  const torso = new THREE.BoxGeometry(0.18, 0.22, 0.11);
  torso.rotateX(0.18);
  torso.translate(0, 0.42, -0.05);
  parts.push(normalizePart(torso));

  for (const side of [-1, 1]) {
    const arm = new THREE.BoxGeometry(0.055, 0.055, 0.22);
    arm.rotateX(-0.22);
    arm.translate(side * 0.1, 0.43, 0.05);
    parts.push(normalizePart(arm));
  }

  return mergeParts(parts);
}

/**
 * Build vertex-colored motorcycle wheels, fork, handlebars, exhaust, and rider helmet.
 *
 * Returns
 * -------
 * geometry
 *     Merged dark tires, silver handlebars, exhaust pipe, rider legs, and helmet.
 */
function createMotoTrimGeometry() {
  const parts = [];
  const tireColor = "#1b1f24";
  const metalColor = "#aab4c0";
  const seatColor = "#242930";
  const helmetColor = "#eaedf2";
  const visorColor = "#182430";
  const legColor = "#2d3540";

  const frontWheel = new THREE.CylinderGeometry(0.1, 0.1, 0.055, 8);
  frontWheel.rotateZ(Math.PI * 0.5);
  frontWheel.translate(0, 0.1, 0.24);
  parts.push(normalizePart(frontWheel, tireColor));

  const rearWheel = new THREE.CylinderGeometry(0.1, 0.1, 0.068, 8);
  rearWheel.rotateZ(Math.PI * 0.5);
  rearWheel.translate(0, 0.1, -0.22);
  parts.push(normalizePart(rearWheel, tireColor));

  const fork = new THREE.BoxGeometry(0.08, 0.24, 0.05);
  fork.rotateX(-0.24);
  fork.translate(0, 0.22, 0.19);
  parts.push(normalizePart(fork, metalColor));

  const bar = new THREE.BoxGeometry(0.28, 0.032, 0.035);
  bar.translate(0, 0.37, 0.15);
  parts.push(normalizePart(bar, metalColor));

  const exhaust = new THREE.CylinderGeometry(0.022, 0.028, 0.26, 6);
  exhaust.rotateX(Math.PI * 0.5);
  exhaust.translate(0.09, 0.15, -0.17);
  parts.push(normalizePart(exhaust, metalColor));

  const seat = new THREE.BoxGeometry(0.13, 0.04, 0.22);
  seat.translate(0, 0.3, -0.09);
  parts.push(normalizePart(seat, seatColor));

  for (const side of [-1, 1]) {
    const leg = new THREE.BoxGeometry(0.06, 0.2, 0.075);
    leg.rotateX(0.16);
    leg.translate(side * 0.085, 0.22, -0.02);
    parts.push(normalizePart(leg, legColor));
  }

  const helmet = new THREE.SphereGeometry(0.08, 8, 7);
  helmet.translate(0, 0.57, -0.03);
  parts.push(normalizePart(helmet, helmetColor));

  const visor = new THREE.BoxGeometry(0.11, 0.042, 0.04);
  visor.translate(0, 0.57, 0.035);
  parts.push(normalizePart(visor, visorColor));

  return mergeParts(parts);
}

/**
 * Build a sculpted 4-seat sedan and coupe body geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged lower hull, low hood, notched trunk, bumpers, wheel wells, mirrors, and wheels.
 */
function createSedanBodyGeometry() {
  const parts = [];

  const main = new THREE.BoxGeometry(0.56, 0.18, 1.24);
  main.translate(0, 0.2, 0);
  parts.push(normalizePart(main));

  const hood = new THREE.BoxGeometry(0.51, 0.06, 0.38);
  hood.rotateX(0.08);
  hood.translate(0, 0.3, 0.38);
  parts.push(normalizePart(hood));

  const trunk = new THREE.BoxGeometry(0.51, 0.065, 0.26);
  trunk.translate(0, 0.305, -0.44);
  parts.push(normalizePart(trunk));

  const frontBumper = new THREE.BoxGeometry(0.58, 0.075, 0.08);
  frontBumper.translate(0, 0.13, 0.63);
  parts.push(normalizePart(frontBumper));

  const rearBumper = new THREE.BoxGeometry(0.58, 0.075, 0.08);
  rearBumper.translate(0, 0.13, -0.63);
  parts.push(normalizePart(rearBumper));

  for (const side of [-1, 1]) {
    const mirror = new THREE.BoxGeometry(0.06, 0.035, 0.05);
    mirror.translate(side * 0.3, 0.33, 0.15);
    parts.push(normalizePart(mirror));

    for (const wz of [0.38, -0.38]) {
      const well = new THREE.BoxGeometry(0.04, 0.1, 0.28);
      well.translate(side * 0.28, 0.19, wz);
      parts.push(normalizePart(well));

      const wheel = new THREE.CylinderGeometry(0.105, 0.105, 0.08, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.27, 0.105, wz);
      parts.push(normalizePart(wheel));
    }
  }

  return mergeParts(parts);
}

/**
 * Build a sleek sedan greenhouse cabin geometry matching the sedan body.
 *
 * Returns
 * -------
 * geometry
 *     Merged tapered glass greenhouse, sloped windshields, and roof panel.
 */
function createSedanCabinGeometry() {
  const parts = [];

  const lower = new THREE.BoxGeometry(0.49, 0.16, 0.6);
  lower.translate(0, 0.37, -0.05);
  parts.push(normalizePart(lower));

  const frontGlass = new THREE.BoxGeometry(0.47, 0.15, 0.12);
  frontGlass.rotateX(-0.42);
  frontGlass.translate(0, 0.38, 0.25);
  parts.push(normalizePart(frontGlass));

  const rearGlass = new THREE.BoxGeometry(0.46, 0.15, 0.12);
  rearGlass.rotateX(0.42);
  rearGlass.translate(0, 0.38, -0.34);
  parts.push(normalizePart(rearGlass));

  const roof = new THREE.BoxGeometry(0.45, 0.045, 0.44);
  roof.translate(0, 0.46, -0.05);
  parts.push(normalizePart(roof));

  return mergeParts(parts);
}

/**
 * Build a compact 5-seat hatchback or crossover body geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged compact lower body, hood, bumpers, roof rails, and wheels.
 */
function createHatchBodyGeometry() {
  const parts = [];

  const main = new THREE.BoxGeometry(0.56, 0.21, 1.04);
  main.translate(0, 0.215, 0);
  parts.push(normalizePart(main));

  const hood = new THREE.BoxGeometry(0.51, 0.06, 0.28);
  hood.rotateX(0.1);
  hood.translate(0, 0.32, 0.33);
  parts.push(normalizePart(hood));

  const frontBumper = new THREE.BoxGeometry(0.58, 0.08, 0.075);
  frontBumper.translate(0, 0.14, 0.53);
  parts.push(normalizePart(frontBumper));

  const rearBumper = new THREE.BoxGeometry(0.58, 0.08, 0.075);
  rearBumper.translate(0, 0.14, -0.53);
  parts.push(normalizePart(rearBumper));

  for (const side of [-1, 1]) {
    const rail = new THREE.BoxGeometry(0.032, 0.035, 0.56);
    rail.translate(side * 0.2, 0.535, -0.14);
    parts.push(normalizePart(rail));

    for (const wz of [0.32, -0.32]) {
      const wheel = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.27, 0.11, wz);
      parts.push(normalizePart(wheel));
    }
  }

  return mergeParts(parts);
}

/**
 * Build a compact hatchback greenhouse cabin geometry with sloped rear hatch.
 *
 * Returns
 * -------
 * geometry
 *     Merged tall cabin glass, sloped rear hatch window, and roof cap.
 */
function createHatchCabinGeometry() {
  const parts = [];

  const lower = new THREE.BoxGeometry(0.5, 0.2, 0.66);
  lower.translate(0, 0.41, -0.14);
  parts.push(normalizePart(lower));

  const rearHatch = new THREE.BoxGeometry(0.47, 0.2, 0.12);
  rearHatch.rotateX(0.26);
  rearHatch.translate(0, 0.4, -0.45);
  parts.push(normalizePart(rearHatch));

  const roof = new THREE.BoxGeometry(0.47, 0.04, 0.58);
  roof.translate(0, 0.515, -0.14);
  parts.push(normalizePart(roof));

  return mergeParts(parts);
}

/**
 * Build a long tall 7-seat SUV or MPV body geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged squared hull, tall hood, bumpers, roof rack, wheel arches, and large wheels.
 */
function createSuv7BodyGeometry() {
  const parts = [];

  const main = new THREE.BoxGeometry(0.66, 0.26, 1.46);
  main.translate(0, 0.26, 0);
  parts.push(normalizePart(main));

  const hood = new THREE.BoxGeometry(0.62, 0.08, 0.38);
  hood.translate(0, 0.4, 0.5);
  parts.push(normalizePart(hood));

  const frontBumper = new THREE.BoxGeometry(0.68, 0.1, 0.09);
  frontBumper.translate(0, 0.17, 0.74);
  parts.push(normalizePart(frontBumper));

  const rearBumper = new THREE.BoxGeometry(0.68, 0.1, 0.09);
  rearBumper.translate(0, 0.17, -0.74);
  parts.push(normalizePart(rearBumper));

  for (const side of [-1, 1]) {
    const rackBar = new THREE.BoxGeometry(0.036, 0.04, 0.92);
    rackBar.translate(side * 0.24, 0.68, -0.16);
    parts.push(normalizePart(rackBar));

    for (const wz of [0.46, -0.46]) {
      const flare = new THREE.BoxGeometry(0.045, 0.13, 0.34);
      flare.translate(side * 0.33, 0.23, wz);
      parts.push(normalizePart(flare));

      const wheel = new THREE.CylinderGeometry(0.14, 0.14, 0.1, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.32, 0.14, wz);
      parts.push(normalizePart(wheel));
    }
  }

  for (const rz of [-0.52, -0.16, 0.2]) {
    const cross = new THREE.BoxGeometry(0.48, 0.025, 0.04);
    cross.translate(0, 0.695, rz);
    parts.push(normalizePart(cross));
  }

  return mergeParts(parts);
}

/**
 * Build a tall squared 7-seat SUV panoramic cabin glass geometry.
 *
 * Returns
 * -------
 * geometry
 *     Merged tinted panoramic side glass greenhouse and flat roof slab.
 */
function createSuv7CabinGeometry() {
  const parts = [];

  const glass = new THREE.BoxGeometry(0.6, 0.24, 0.98);
  glass.translate(0, 0.51, -0.16);
  parts.push(normalizePart(glass));

  const roof = new THREE.BoxGeometry(0.56, 0.045, 0.94);
  roof.translate(0, 0.645, -0.16);
  parts.push(normalizePart(roof));

  return mergeParts(parts);
}

/**
 * Build a vertex-colored black-and-white police cruiser geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged black-and-white cruiser body, push bar, tinted cabin, wheels, and lightbar base.
 */
function createPoliceBodyGeometry() {
  const parts = [];
  const black = "#171c22";
  const white = "#f2f5f8";
  const glass = "#1d2a38";
  const barBase = "#252c34";

  const midBody = new THREE.BoxGeometry(0.58, 0.2, 0.62);
  midBody.translate(0, 0.22, -0.02);
  parts.push(normalizePart(midBody, white));

  const frontClip = new THREE.BoxGeometry(0.58, 0.2, 0.42);
  frontClip.translate(0, 0.22, 0.46);
  parts.push(normalizePart(frontClip, black));

  const rearClip = new THREE.BoxGeometry(0.58, 0.2, 0.34);
  rearClip.translate(0, 0.22, -0.49);
  parts.push(normalizePart(rearClip, black));

  const pushBar = new THREE.BoxGeometry(0.42, 0.14, 0.05);
  pushBar.translate(0, 0.2, 0.71);
  parts.push(normalizePart(pushBar, black));

  const cabin = new THREE.BoxGeometry(0.51, 0.17, 0.64);
  cabin.translate(0, 0.4, -0.05);
  parts.push(normalizePart(cabin, glass));

  const roof = new THREE.BoxGeometry(0.48, 0.05, 0.52);
  roof.translate(0, 0.5, -0.05);
  parts.push(normalizePart(roof, white));

  const lightbarBase = new THREE.BoxGeometry(0.36, 0.04, 0.12);
  lightbarBase.translate(0, 0.54, 0.02);
  parts.push(normalizePart(lightbarBase, barBase));

  const bumperF = new THREE.BoxGeometry(0.6, 0.075, 0.08);
  bumperF.translate(0, 0.14, 0.67);
  parts.push(normalizePart(bumperF, black));

  const bumperR = new THREE.BoxGeometry(0.6, 0.075, 0.08);
  bumperR.translate(0, 0.14, -0.67);
  parts.push(normalizePart(bumperR, black));

  for (const side of [-1, 1]) {
    for (const wz of [0.42, -0.42]) {
      const wheel = new THREE.CylinderGeometry(0.115, 0.115, 0.085, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.28, 0.115, wz);
      parts.push(normalizePart(wheel, black));
    }
  }

  return mergeParts(parts);
}

/**
 * Build a vertex-colored bright-red fire truck with roof ladder facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged forward cab, equipment body, chrome roll-ups, ladder rails, rungs, and 6 wheels.
 */
function createFireTruckBodyGeometry() {
  const parts = [];
  const red = "#c82323";
  const white = "#f2f5f8";
  const silver = "#bcc5cf";
  const glass = "#1d2d3b";
  const tire = "#1b1f24";

  const cab = new THREE.BoxGeometry(0.76, 0.64, 0.72);
  cab.translate(0, 0.48, 0.88);
  parts.push(normalizePart(cab, red));

  const windshield = new THREE.BoxGeometry(0.7, 0.24, 0.04);
  windshield.translate(0, 0.61, 1.24);
  parts.push(normalizePart(windshield, glass));

  const cabSideGlass = new THREE.BoxGeometry(0.78, 0.22, 0.44);
  cabSideGlass.translate(0, 0.6, 0.88);
  parts.push(normalizePart(cabSideGlass, glass));

  const rearBody = new THREE.BoxGeometry(0.76, 0.66, 1.66);
  rearBody.translate(0, 0.49, -0.34);
  parts.push(normalizePart(rearBody, red));

  const stripe = new THREE.BoxGeometry(0.785, 0.09, 2.36);
  stripe.translate(0, 0.36, 0.05);
  parts.push(normalizePart(stripe, white));

  for (const side of [-1, 1]) {
    for (const cz of [-0.88, -0.32, 0.22]) {
      const locker = new THREE.BoxGeometry(0.03, 0.36, 0.42);
      locker.translate(side * 0.382, 0.56, cz);
      parts.push(normalizePart(locker, silver));
    }
  }

  const grille = new THREE.BoxGeometry(0.54, 0.2, 0.04);
  grille.translate(0, 0.33, 1.25);
  parts.push(normalizePart(grille, silver));

  const bumperF = new THREE.BoxGeometry(0.8, 0.13, 0.12);
  bumperF.translate(0, 0.19, 1.28);
  parts.push(normalizePart(bumperF, silver));

  const bumperR = new THREE.BoxGeometry(0.8, 0.13, 0.1);
  bumperR.translate(0, 0.19, -1.2);
  parts.push(normalizePart(bumperR, silver));

  // Elevated silver metallic roof extension ladder
  for (const side of [-1, 1]) {
    const rail = new THREE.BoxGeometry(0.045, 0.06, 2.02);
    rail.translate(side * 0.16, 0.94, -0.18);
    parts.push(normalizePart(rail, silver));

    for (const sz of [-0.85, 0.38]) {
      const mount = new THREE.BoxGeometry(0.05, 0.12, 0.06);
      mount.translate(side * 0.16, 0.87, sz);
      parts.push(normalizePart(mount, silver));
    }
  }
  for (let i = 0; i < 8; i += 1) {
    const rung = new THREE.BoxGeometry(0.3, 0.03, 0.035);
    rung.translate(0, 0.94, -1.04 + i * 0.25);
    parts.push(normalizePart(rung, silver));
  }

  for (const side of [-1, 1]) {
    for (const wz of [0.84, -0.34, -0.82]) {
      const wheel = new THREE.CylinderGeometry(0.15, 0.15, 0.11, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.37, 0.15, wz);
      parts.push(normalizePart(wheel, tire));
    }
  }

  return mergeParts(parts);
}

/**
 * Build an elongated coach or city transit bus body facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged tall bus hull, roof cap, twin roof AC units, bumpers, and wheels.
 */
function createBusBodyGeometry() {
  const parts = [];

  const hull = new THREE.BoxGeometry(0.76, 0.68, 2.66);
  hull.translate(0, 0.49, 0);
  parts.push(normalizePart(hull));

  const roof = new THREE.BoxGeometry(0.7, 0.08, 2.54);
  roof.translate(0, 0.86, 0);
  parts.push(normalizePart(roof));

  for (const hz of [-0.58, 0.48]) {
    const hvac = new THREE.BoxGeometry(0.46, 0.08, 0.56);
    hvac.translate(0, 0.92, hz);
    parts.push(normalizePart(hvac));
  }

  const bumperF = new THREE.BoxGeometry(0.78, 0.12, 0.09);
  bumperF.translate(0, 0.19, 1.35);
  parts.push(normalizePart(bumperF));

  const bumperR = new THREE.BoxGeometry(0.78, 0.12, 0.09);
  bumperR.translate(0, 0.19, -1.35);
  parts.push(normalizePart(bumperR));

  for (const side of [-1, 1]) {
    for (const wz of [0.86, -0.86]) {
      const wheel = new THREE.CylinderGeometry(0.145, 0.145, 0.11, 8);
      wheel.rotateZ(Math.PI * 0.5);
      wheel.translate(side * 0.37, 0.145, wz);
      parts.push(normalizePart(wheel));
    }
  }

  return mergeParts(parts);
}

/**
 * Build vertex-colored bus panoramic upper windows and lower luggage bay panels.
 *
 * Returns
 * -------
 * geometry
 *     Merged side window strips, windshields, and recessed luggage bay doors.
 */
function createBusGlassGeometry() {
  const parts = [];
  const glass = "#1b2836";
  const bay = "#2c343d";

  const sideWin = new THREE.BoxGeometry(0.78, 0.28, 2.38);
  sideWin.translate(0, 0.63, 0);
  parts.push(normalizePart(sideWin, glass));

  const frontWin = new THREE.BoxGeometry(0.68, 0.3, 0.04);
  frontWin.translate(0, 0.62, 1.335);
  parts.push(normalizePart(frontWin, glass));

  const rearWin = new THREE.BoxGeometry(0.64, 0.24, 0.04);
  rearWin.translate(0, 0.65, -1.335);
  parts.push(normalizePart(rearWin, glass));

  for (const side of [-1, 1]) {
    for (const bz of [-0.34, 0.34]) {
      const luggage = new THREE.BoxGeometry(0.03, 0.2, 0.62);
      luggage.translate(side * 0.382, 0.29, bz);
      parts.push(normalizePart(luggage, bay));
    }
  }

  return mergeParts(parts);
}

/**
 * Build a cab-over-engine tall delivery van or box truck body facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged cargo box, forward cab, frame rail, bumpers, and wheels.
 */
function createVanBodyGeometry() {
  const parts = [];

  const cargo = new THREE.BoxGeometry(0.68, 0.64, 1.24);
  cargo.translate(0, 0.52, -0.28);
  parts.push(normalizePart(cargo));

  const cab = new THREE.BoxGeometry(0.6, 0.46, 0.5);
  cab.translate(0, 0.39, 0.62);
  parts.push(normalizePart(cab));

  const frame = new THREE.BoxGeometry(0.56, 0.1, 1.56);
  frame.translate(0, 0.18, 0);
  parts.push(normalizePart(frame));

  const bumperF = new THREE.BoxGeometry(0.64, 0.09, 0.08);
  bumperF.translate(0, 0.17, 0.89);
  parts.push(normalizePart(bumperF));

  const bumperR = new THREE.BoxGeometry(0.7, 0.09, 0.08);
  bumperR.translate(0, 0.17, -0.92);
  parts.push(normalizePart(bumperR));

  for (const side of [-1, 1]) {
    const frontWheel = new THREE.CylinderGeometry(0.125, 0.125, 0.095, 8);
    frontWheel.rotateZ(Math.PI * 0.5);
    frontWheel.translate(side * 0.3, 0.125, 0.56);
    parts.push(normalizePart(frontWheel));

    const rearWheel = new THREE.CylinderGeometry(0.125, 0.125, 0.095, 8);
    rearWheel.rotateZ(Math.PI * 0.5);
    rearWheel.translate(side * 0.32, 0.125, -0.52);
    parts.push(normalizePart(rearWheel));
  }

  return mergeParts(parts);
}

/**
 * Build cab-over delivery van glass and front grille geometry.
 *
 * Returns
 * -------
 * geometry
 *     Merged cab windshield, side glass, and front grille strip.
 */
function createVanCabinGeometry() {
  const parts = [];

  const windshield = new THREE.BoxGeometry(0.54, 0.22, 0.04);
  windshield.translate(0, 0.47, 0.86);
  parts.push(normalizePart(windshield));

  const sideGlass = new THREE.BoxGeometry(0.62, 0.2, 0.3);
  sideGlass.translate(0, 0.47, 0.64);
  parts.push(normalizePart(sideGlass));

  const grille = new THREE.BoxGeometry(0.46, 0.1, 0.03);
  grille.translate(0, 0.28, 0.875);
  parts.push(normalizePart(grille));

  return mergeParts(parts);
}

/**
 * Transform, vertex-color, normalize, and append a primitive geometry part.
 *
 * Parameters
 * ----------
 * parts
 *     Target array of normalized BufferGeometry parts.
 * geometry
 *     Raw Three.js primitive geometry to consume.
 * colorHex
 *     Hex color string baked into vertex colors.
 * tx
 *     Translation along X.
 * ty
 *     Translation along Y.
 * tz
 *     Translation along Z.
 * rx
 *     Optional rotation around X in radians.
 * ry
 *     Optional rotation around Y in radians.
 * rz
 *     Optional rotation around Z in radians.
 * sx
 *     Optional scale along X.
 * sy
 *     Optional scale along Y.
 * sz
 *     Optional scale along Z.
 */
function pushColoredPart(
  parts,
  geometry,
  colorHex,
  tx,
  ty,
  tz,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
) {
  if (sx !== 1 || sy !== 1 || sz !== 1) geometry.scale(sx, sy, sz);
  if (rx !== 0) geometry.rotateX(rx);
  if (ry !== 0) geometry.rotateY(ry);
  if (rz !== 0) geometry.rotateZ(rz);
  geometry.translate(tx, ty, tz);
  parts.push(normalizePart(geometry, colorHex));
}

/**
 * Append a sculpted neck, rounded head, facial features, and hairstyle or headwear.
 *
 * Parameters
 * ----------
 * parts
 *     Target array of normalized BufferGeometry parts.
 * archetype
 *     Archetype index 0 through 7.
 * skinColor
 *     Hex color for face, neck, and ears.
 * hairColor
 *     Hex color for sculpted hair volume.
 * headwearColor
 *     Optional hex color for cap or knit beanie.
 */
function appendPedHeadAndHair(parts, archetype, skinColor, hairColor, headwearColor) {
  const eyeColor = "#241d1a";
  const browColor = "#332620";
  const mouthColor = "#ad7464";

  // Neck
  pushColoredPart(parts, new THREE.CylinderGeometry(0.025, 0.03, 0.055, 7), skinColor, 0, 0.48, 0.002);

  // Sculpted rounded head slightly elongated vertically
  pushColoredPart(
    parts,
    new THREE.SphereGeometry(0.062, 10, 8),
    skinColor,
    0,
    0.548,
    0.004,
    0,
    0,
    0,
    0.92,
    1.07,
    0.96,
  );

  // Ears
  for (const side of [-1, 1]) {
    pushColoredPart(parts, new THREE.SphereGeometry(0.015, 5, 5), skinColor, side * 0.056, 0.544, -0.002, 0, 0, 0, 0.55, 1.0, 0.85);
  }

  // Subtle nose bridge and facial detail via vertex colors facing +Z
  pushColoredPart(parts, new THREE.BoxGeometry(0.014, 0.024, 0.018), skinColor, 0, 0.542, 0.06);
  pushColoredPart(parts, new THREE.BoxGeometry(0.026, 0.007, 0.008), mouthColor, 0, 0.52, 0.056);

  for (const side of [-1, 1]) {
    pushColoredPart(parts, new THREE.BoxGeometry(0.013, 0.011, 0.008), eyeColor, side * 0.02, 0.555, 0.057);
    pushColoredPart(parts, new THREE.BoxGeometry(0.02, 0.006, 0.008), browColor, side * 0.02, 0.568, 0.056, 0, 0, -side * 0.08);
  }

  if (archetype === 0) {
    // Cropped side-part hair cap, sideburns, and parted front tuft
    pushColoredPart(parts, new THREE.SphereGeometry(0.064, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.56), hairColor, 0, 0.556, -0.004, -0.18, 0, 0, 0.96, 1.04, 1.0);
    pushColoredPart(parts, new THREE.BoxGeometry(0.098, 0.058, 0.055), hairColor, 0, 0.538, -0.036);
    pushColoredPart(parts, new THREE.BoxGeometry(0.066, 0.018, 0.034), hairColor, 0.018, 0.606, 0.022, 0.14, 0, -0.14);
    for (const side of [-1, 1]) {
      pushColoredPart(parts, new THREE.BoxGeometry(0.014, 0.044, 0.038), hairColor, side * 0.052, 0.548, -0.006);
    }
  } else if (archetype === 1) {
    // Long wavy hair draping past shoulders with soft side waves
    pushColoredPart(parts, new THREE.SphereGeometry(0.066, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.6), hairColor, 0, 0.558, -0.006, -0.12, 0, 0, 0.98, 1.05, 1.02);
    pushColoredPart(parts, new THREE.BoxGeometry(0.122, 0.185, 0.068), hairColor, 0, 0.472, -0.042, 0.08, 0, 0);
    for (const side of [-1, 1]) {
      pushColoredPart(parts, new THREE.BoxGeometry(0.028, 0.162, 0.056), hairColor, side * 0.054, 0.486, -0.006, 0.05, 0, side * 0.1);
      pushColoredPart(parts, new THREE.SphereGeometry(0.024, 6, 5), hairColor, side * 0.058, 0.425, -0.012, 0, 0, 0, 0.85, 1.25, 0.95);
    }
  } else if (archetype === 2) {
    // Baseball cap with curved front brim and rear ponytail
    const cap = headwearColor || "#2f3d38";
    pushColoredPart(parts, new THREE.SphereGeometry(0.065, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), hairColor, 0, 0.552, -0.006, 0.2, 0, 0, 0.96, 1.0, 0.98);
    pushColoredPart(parts, new THREE.SphereGeometry(0.066, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.48), cap, 0, 0.562, 0, -0.14, 0, 0, 0.98, 0.92, 1.02);
    pushColoredPart(parts, new THREE.BoxGeometry(0.098, 0.012, 0.062), cap, 0, 0.576, 0.062, 0.12, 0, 0);
    pushColoredPart(parts, new THREE.CylinderGeometry(0.022, 0.013, 0.105, 6), hairColor, 0, 0.515, -0.072, 0.52, 0, 0);
    pushColoredPart(parts, new THREE.SphereGeometry(0.019, 6, 5), hairColor, 0, 0.55, -0.058);
  } else if (archetype === 3) {
    // Full sculpted curly afro silhouette
    pushColoredPart(parts, new THREE.SphereGeometry(0.088, 10, 8), hairColor, 0, 0.582, -0.012, 0, 0, 0, 1.06, 0.96, 1.02);
    for (const [ox, oy, oz, r] of [
      [-0.052, 0.59, 0.02, 0.036],
      [0.052, 0.59, 0.02, 0.036],
      [0, 0.635, -0.018, 0.038],
      [-0.044, 0.548, -0.046, 0.038],
      [0.044, 0.548, -0.046, 0.038],
    ]) {
      pushColoredPart(parts, new THREE.SphereGeometry(r, 7, 6), hairColor, ox, oy, oz);
    }
  } else if (archetype === 4) {
    // Cozy knit beanie with folded cuff and side hair wisps
    const beanie = headwearColor || "#465868";
    pushColoredPart(parts, new THREE.SphereGeometry(0.064, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.54), hairColor, 0, 0.552, -0.008, 0.25, 0, 0, 0.95, 1.0, 0.98);
    pushColoredPart(parts, new THREE.SphereGeometry(0.069, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.56), beanie, 0, 0.57, -0.006, -0.1, 0, 0, 0.98, 1.08, 1.0);
    pushColoredPart(parts, new THREE.CylinderGeometry(0.066, 0.065, 0.032, 10), beanie, 0, 0.575, 0, -0.1, 0, 0, 0.99, 1.0, 1.01);
    pushColoredPart(parts, new THREE.SphereGeometry(0.022, 6, 5), beanie, 0, 0.642, -0.02);
  } else if (archetype === 5) {
    // Swept-back hair with high top bun and hair tie
    pushColoredPart(parts, new THREE.SphereGeometry(0.064, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58), hairColor, 0, 0.558, -0.006, -0.18, 0, 0, 0.96, 1.04, 1.0);
    pushColoredPart(parts, new THREE.BoxGeometry(0.094, 0.056, 0.048), hairColor, 0, 0.542, -0.034);
    pushColoredPart(parts, new THREE.SphereGeometry(0.034, 7, 6), hairColor, 0, 0.638, -0.038);
    pushColoredPart(parts, new THREE.CylinderGeometry(0.022, 0.024, 0.012, 7), "#b85c6a", 0, 0.614, -0.028, -0.45, 0, 0);
  } else if (archetype === 6) {
    // Sporty short spiky hair swept slightly forward
    pushColoredPart(parts, new THREE.SphereGeometry(0.063, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.52), hairColor, 0, 0.556, -0.004, -0.16, 0, 0, 0.95, 1.02, 0.98);
    for (const [ox, oy, oz, rx, rz] of [
      [0, 0.618, 0.012, 0.45, 0],
      [-0.026, 0.61, 0.004, 0.35, 0.3],
      [0.026, 0.61, 0.004, 0.35, -0.3],
      [0, 0.616, -0.022, 0.15, 0],
    ]) {
      pushColoredPart(parts, new THREE.ConeGeometry(0.022, 0.046, 5), hairColor, ox, oy, oz, rx, 0, rz);
    }
  } else {
    // Medium bob framing the face with subtle rectangular eyeglasses
    pushColoredPart(parts, new THREE.SphereGeometry(0.066, 9, 6, 0, Math.PI * 2, 0, Math.PI * 0.58), hairColor, 0, 0.558, -0.006, -0.14, 0, 0, 0.98, 1.05, 1.02);
    pushColoredPart(parts, new THREE.BoxGeometry(0.118, 0.118, 0.064), hairColor, 0, 0.506, -0.036, 0.08, 0, 0);
    for (const side of [-1, 1]) {
      pushColoredPart(parts, new THREE.BoxGeometry(0.022, 0.104, 0.054), hairColor, side * 0.052, 0.514, -0.004, 0.04, 0, side * 0.07);
    }
    const frameColor = "#2c2826";
    for (const side of [-1, 1]) {
      pushColoredPart(parts, new THREE.BoxGeometry(0.028, 0.018, 0.006), frameColor, side * 0.022, 0.555, 0.064);
      pushColoredPart(parts, new THREE.BoxGeometry(0.005, 0.005, 0.058), frameColor, side * 0.048, 0.555, 0.032, 0, -side * 0.24, 0);
    }
    pushColoredPart(parts, new THREE.BoxGeometry(0.016, 0.005, 0.006), frameColor, 0, 0.556, 0.065);
  }
}

/**
 * Append anatomical shoulders, upper arms, forearms, and hands split across layers.
 *
 * Garment sleeves go into garmentParts so instanceColor tints them with the
 * outfit color, while exposed skin forearms and hands go into detailParts.
 *
 * Parameters
 * ----------
 * garmentParts
 *     Target array for tintable garment sleeve geometries.
 * detailParts
 *     Target array for untinted skin forearm and hand geometries.
 * garmentColor
 *     Neutral light vertex color for tintable sleeves.
 * seamColor
 *     Slightly darker neutral vertex color for cuffs or sleeve hems.
 * skinColor
 *     Hex color for exposed forearms and hands.
 * shoulderHalfWidth
 *     Lateral offset from center to shoulder joint.
 * armSwingOffset
 *     Subtle asymmetric angle offset for natural walking pose.
 * sleeveMode
 *     One of "long", "threeQuarter", or "short".
 */
function appendPedArms(
  garmentParts,
  detailParts,
  garmentColor,
  seamColor,
  skinColor,
  shoulderHalfWidth,
  armSwingOffset,
  sleeveMode = "long",
) {
  for (const side of [-1, 1]) {
    const pitch = side * armSwingOffset;
    // Rounded shoulder cap
    pushColoredPart(garmentParts, new THREE.SphereGeometry(0.031, 6, 5), garmentColor, side * shoulderHalfWidth, 0.432, 0);
    // Upper arm sleeve
    const upperTarget = sleeveMode === "short" ? detailParts : garmentParts;
    if (sleeveMode === "short") {
      pushColoredPart(
        garmentParts,
        new THREE.CylinderGeometry(0.025, 0.023, 0.062, 6),
        garmentColor,
        side * (shoulderHalfWidth + 0.009),
        0.402,
        0.002 - pitch * 0.02,
        pitch * 0.8,
        0,
        side * 0.12,
      );
      pushColoredPart(
        upperTarget,
        new THREE.CylinderGeometry(0.022, 0.019, 0.064, 6),
        skinColor,
        side * (shoulderHalfWidth + 0.015),
        0.348,
        0.006 - pitch * 0.04,
        pitch * 0.85,
        0,
        side * 0.12,
      );
    } else {
      pushColoredPart(
        garmentParts,
        new THREE.CylinderGeometry(0.024, 0.021, 0.115, 6),
        garmentColor,
        side * (shoulderHalfWidth + 0.012),
        0.376,
        0.004 - pitch * 0.04,
        pitch * 0.85,
        0,
        side * 0.12,
      );
    }

    // Forearm segment
    if (sleeveMode === "long") {
      pushColoredPart(
        garmentParts,
        new THREE.CylinderGeometry(0.02, 0.017, 0.105, 6),
        seamColor,
        side * (shoulderHalfWidth + 0.019),
        0.285,
        0.022 - pitch * 0.06,
        -0.28 + pitch * 1.1,
        0,
        side * 0.06,
      );
    } else if (sleeveMode === "threeQuarter") {
      pushColoredPart(
        garmentParts,
        new THREE.CylinderGeometry(0.021, 0.019, 0.05, 6),
        seamColor,
        side * (shoulderHalfWidth + 0.017),
        0.312,
        0.015 - pitch * 0.05,
        -0.24 + pitch * 0.95,
        0,
        side * 0.07,
      );
      pushColoredPart(
        detailParts,
        new THREE.CylinderGeometry(0.018, 0.016, 0.062, 6),
        skinColor,
        side * (shoulderHalfWidth + 0.02),
        0.264,
        0.028 - pitch * 0.065,
        -0.3 + pitch * 1.1,
        0,
        side * 0.05,
      );
    } else {
      pushColoredPart(
        detailParts,
        new THREE.CylinderGeometry(0.019, 0.016, 0.102, 6),
        skinColor,
        side * (shoulderHalfWidth + 0.019),
        0.285,
        0.022 - pitch * 0.06,
        -0.28 + pitch * 1.1,
        0,
        side * 0.06,
      );
    }

    // Hand
    pushColoredPart(
      detailParts,
      new THREE.SphereGeometry(0.018, 6, 5),
      skinColor,
      side * (shoulderHalfWidth + 0.021),
      0.232,
      0.038 - pitch * 0.075,
      0,
      0,
      0,
      0.85,
      1.1,
      0.75,
    );
  }
}

/**
 * Build decoupled garment and detail geometries for one of 8 pedestrian archetypes.
 *
 * The garment mesh uses neutral light vertex colors so InstancedMesh.setColorAt
 * tints every pedestrian's jacket, shirt, coat, or hoodie independently. The
 * detail mesh stays untinted to preserve natural skin tones, hair, facial
 * features, collars, scarves, ties, belts, and bags.
 *
 * Parameters
 * ----------
 * archetype
 *     Archetype index 0 through 7.
 *
 * Returns
 * -------
 * layers
 *     Object with merged BufferGeometry instances for garment and detail.
 */
function createPedUpperArchetypeGeometries(archetype) {
  const garmentParts = [];
  const detailParts = [];
  const baseCloth = "#f2f2f2";
  const seamCloth = "#d8d8d8";

  if (archetype === 0) {
    // 0: Tailored business blazer + shirt and tie + side-part hair + briefcase
    const skin = "#ecc4a4";
    const hair = "#2d211a";
    const shirt = "#f4f2ee";
    const tie = "#8c2d34";
    const belt = "#241e1b";
    const buckle = "#c6cbd1";
    const briefcase = "#4a3324";

    appendPedHeadAndHair(detailParts, 0, skin, hair, null);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.16, 0.132, 0.092), baseCloth, 0, 0.39, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.136, 0.102, 0.084), baseCloth, 0, 0.295, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.13, 0.048, 0.08), seamCloth, 0, 0.242, 0);
    for (const side of [-1, 1]) {
      pushColoredPart(garmentParts, new THREE.BoxGeometry(0.026, 0.068, 0.018), seamCloth, side * 0.032, 0.415, 0.044, 0, 0, side * 0.28);
    }
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.046, 0.115, 0.016), shirt, 0, 0.395, 0.045);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.016, 0.096, 0.018), tie, 0, 0.382, 0.052);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.142, 0.022, 0.09), belt, 0, 0.264, 0);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.028, 0.02, 0.014), buckle, 0, 0.264, 0.047);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.088, 0.08, "long");

    // Handheld briefcase on right side
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.032, 0.098, 0.132), briefcase, 0.112, 0.195, 0.026);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.012, 0.026, 0.044), "#2c1e14", 0.112, 0.252, 0.026);
  } else if (archetype === 1) {
    // 1: Cinched long trench coat/flared hem + scarf + long wavy hair + shoulder tote
    const skin = "#d8a682";
    const hair = "#4a2c20";
    const scarf = "#f0e6d6";
    const belt = "#382422";
    const tote = "#5c3b2c";

    appendPedHeadAndHair(detailParts, 1, skin, hair, null);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.144, 0.118, 0.086), baseCloth, 0, 0.398, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.122, 0.072, 0.078), baseCloth, 0, 0.312, 0);
    pushColoredPart(garmentParts, new THREE.CylinderGeometry(0.062, 0.098, 0.14, 8), seamCloth, 0, 0.222, 0, 0, 0, 0, 1.16, 1.0, 0.86);
    pushColoredPart(detailParts, new THREE.CylinderGeometry(0.048, 0.056, 0.038, 8), scarf, 0, 0.456, 0.006, 0.08, 0, 0, 1.1, 1.0, 0.95);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.026, 0.092, 0.018), scarf, 0.024, 0.4, 0.046, 0, 0, 0.12);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.132, 0.02, 0.086), belt, 0, 0.29, 0);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.08, -0.06, "long");

    pushColoredPart(detailParts, new THREE.BoxGeometry(0.036, 0.096, 0.088), tote, 0.098, 0.242, 0.01, -0.04, 0, -0.08);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.012, 0.16, 0.014), tote, 0.088, 0.345, 0.012);
  } else if (archetype === 2) {
    // 2: Streetwear hoodie + front cap + ponytail + backpack
    const skin = "#c48d63";
    const hair = "#1e1815";
    const cap = "#2f3d38";
    const backpack = "#394452";
    const packTrim = "#66768a";

    appendPedHeadAndHair(detailParts, 2, skin, hair, cap);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.158, 0.132, 0.094), baseCloth, 0, 0.388, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.144, 0.104, 0.088), baseCloth, 0, 0.288, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.146, 0.026, 0.09), seamCloth, 0, 0.242, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.12, 0.038, 0.052), seamCloth, 0, 0.456, -0.032, 0.25, 0, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.096, 0.054, 0.016), seamCloth, 0, 0.292, 0.046);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.088, 0.09, "long");

    pushColoredPart(detailParts, new THREE.BoxGeometry(0.128, 0.165, 0.068), backpack, 0, 0.365, -0.072);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.124, 0.038, 0.072), packTrim, 0, 0.442, -0.074);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.084, 0.056, 0.018), packTrim, 0, 0.322, -0.108);
    for (const side of [-1, 1]) {
      pushColoredPart(detailParts, new THREE.BoxGeometry(0.02, 0.135, 0.016), backpack, side * 0.048, 0.382, 0.048);
    }
  } else if (archetype === 3) {
    // 3: Short-sleeve T-shirt/polo (exposed forearms) + curly afro + crossbody sling
    const skin = "#8f5b3c";
    const hair = "#1a1412";
    const collar = "#e6e2dc";
    const belt = "#2b2623";
    const sling = "#423a35";

    appendPedHeadAndHair(detailParts, 3, skin, hair, null);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.15, 0.128, 0.088), baseCloth, 0, 0.39, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.134, 0.1, 0.082), baseCloth, 0, 0.294, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.136, 0.022, 0.084), seamCloth, 0, 0.244, 0);
    pushColoredPart(detailParts, new THREE.CylinderGeometry(0.042, 0.05, 0.022, 8), collar, 0, 0.452, 0.004, 0.06, 0, 0, 1.1, 1.0, 0.92);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.138, 0.018, 0.086), belt, 0, 0.244, 0);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.084, 0.07, "short");

    // Crossbody sling bag across chest
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.032, 0.084, 0.092), sling, -0.094, 0.242, -0.006, 0.08, 0, 0.1);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.018, 0.23, 0.094), "#2c2420", -0.02, 0.356, 0.002, 0, 0, -0.58);
  } else if (archetype === 4) {
    // 4: Quilted puffer vest over shirt + knit beanie + messenger bag
    const skin = "#f0cfb2";
    const hair = "#6e4b30";
    const beanie = "#3c4b59";
    const shirt = "#eae6de";
    const messenger = "#5a4332";

    appendPedHeadAndHair(detailParts, 4, skin, hair, beanie);
    // Quilted puffer vest body with horizontal baffle ridges
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.166, 0.062, 0.106), baseCloth, 0, 0.415, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.162, 0.058, 0.104), seamCloth, 0, 0.352, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.154, 0.056, 0.098), baseCloth, 0, 0.292, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.146, 0.036, 0.09), seamCloth, 0, 0.248, 0);
    pushColoredPart(detailParts, new THREE.CylinderGeometry(0.044, 0.052, 0.026, 8), shirt, 0, 0.456, 0.004, 0.06, 0, 0, 1.08, 1.0, 0.92);

    // Contrasting long shirt sleeves under vest
    appendPedArms(detailParts, detailParts, shirt, "#d6d2ca", skin, 0.092, -0.05, "long");

    pushColoredPart(detailParts, new THREE.BoxGeometry(0.036, 0.094, 0.112), messenger, -0.104, 0.248, -0.004, 0.04, 0, 0.08);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.02, 0.24, 0.102), "#3a2b20", -0.018, 0.358, 0.004, 0, 0, -0.56);
  } else if (archetype === 5) {
    // 5: 3/4 sleeve blouse and flared A-line midi skirt + top bun + shopping bag
    const skin = "#dfae8b";
    const hair = "#241b17";
    const skirtTrim = "#2f2c33";
    const bag = "#d9c2a3";
    const handle = "#8c694a";

    appendPedHeadAndHair(detailParts, 5, skin, hair, null);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.14, 0.116, 0.084), baseCloth, 0, 0.398, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.122, 0.068, 0.076), baseCloth, 0, 0.312, 0);
    // Flared A-line midi skirt overlapping hips smoothly
    pushColoredPart(garmentParts, new THREE.CylinderGeometry(0.064, 0.112, 0.165, 9), seamCloth, 0, 0.205, 0, 0, 0, 0, 1.14, 1.0, 0.9);
    pushColoredPart(detailParts, new THREE.CylinderGeometry(0.062, 0.064, 0.022, 8), skirtTrim, 0, 0.285, 0, 0, 0, 0, 1.14, 1.0, 0.9);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.078, 0.06, "threeQuarter");

    // Handheld shopping bag
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.036, 0.102, 0.094), bag, 0.108, 0.205, 0.028, 0, 0, -0.05);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.014, 0.042, 0.052), handle, 0.108, 0.268, 0.028);
  } else if (archetype === 6) {
    // 6: Sleek athletic runner zip top + sporty spiky hair + trim silhouette
    const skin = "#6f442a";
    const hair = "#171412";
    const zip = "#eef0f4";
    const armband = "#2f353d";

    appendPedHeadAndHair(detailParts, 6, skin, hair, null);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.146, 0.132, 0.086), baseCloth, 0, 0.39, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.122, 0.1, 0.078), baseCloth, 0, 0.294, 0);
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.126, 0.024, 0.08), seamCloth, 0, 0.242, 0);
    pushColoredPart(garmentParts, new THREE.CylinderGeometry(0.036, 0.042, 0.026, 7), seamCloth, 0, 0.456, 0.002);
    // Bright front zipper stripe
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.012, 0.185, 0.01), zip, 0, 0.356, 0.044);
    pushColoredPart(detailParts, new THREE.CylinderGeometry(0.026, 0.026, 0.022, 7), armband, 0.095, 0.378, 0.002, 0, 0, 0.12);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.082, 0.14, "short");
  } else {
    // 7: Open cardigan over bright inner tee + eyeglasses + medium bob + daypack
    const skin = "#e4bb96";
    const hair = "#3b2820";
    const innerTee = "#f4f1ea";
    const daypack = "#465249";
    const packAccent = "#827868";

    appendPedHeadAndHair(detailParts, 7, skin, hair, null);
    // Left and right open cardigan front panels
    for (const side of [-1, 1]) {
      pushColoredPart(garmentParts, new THREE.BoxGeometry(0.056, 0.228, 0.09), baseCloth, side * 0.048, 0.342, 0);
    }
    pushColoredPart(garmentParts, new THREE.BoxGeometry(0.146, 0.222, 0.054), seamCloth, 0, 0.342, -0.02);
    // Inner tee showing down the center
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.068, 0.21, 0.018), innerTee, 0, 0.345, 0.036);

    appendPedArms(garmentParts, detailParts, baseCloth, seamCloth, skin, 0.084, -0.07, "threeQuarter");

    // Compact daypack
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.106, 0.132, 0.056), daypack, 0, 0.356, -0.066);
    pushColoredPart(detailParts, new THREE.BoxGeometry(0.074, 0.044, 0.016), packAccent, 0, 0.322, -0.096);
    for (const side of [-1, 1]) {
      pushColoredPart(detailParts, new THREE.BoxGeometry(0.016, 0.118, 0.014), daypack, side * 0.044, 0.382, 0.046);
    }
  }

  return {
    garment: mergeParts(garmentParts),
    detail: mergeParts(detailParts),
  };
}

/**
 * Build an articulated single pedestrian leg pivoted at hip height (y = 0).
 *
 * Trouser geometry uses light neutral vertex colors so instanceColor tints
 * the garment cleanly while shoes retain fixed dark and sole tones.
 *
 * Parameters
 * ----------
 * archetype
 *     Archetype index 0 through 7.
 * side
 *     Lateral side multiplier (-1 for left leg, +1 for right leg).
 *
 * Returns
 * -------
 * geometry
 *     Merged trouser leg and distinct shoe anchored at hip pivot y = 0.
 */
function createPedLegGeometry(archetype, side) {
  const parts = [];
  const legColor = "#f0f0f0";
  const isSlim = archetype === 1 || archetype === 5 || archetype === 6;
  const isSport = archetype === 2 || archetype === 3 || archetype === 6;
  const shoeColor = isSport ? "#4c535c" : (archetype === 4 ? "#4a382b" : "#221e1b");
  const soleColor = isSport ? "#dfe3e8" : "#181513";
  const hipX = side * 0.04;

  // Thigh slightly wider at hip tapering to knee
  pushColoredPart(
    parts,
    new THREE.CylinderGeometry(isSlim ? 0.029 : 0.035, isSlim ? 0.024 : 0.03, 0.125, 7),
    legColor,
    hipX,
    -0.062,
    0,
  );
  // Lower leg/calf from knee to ankle
  pushColoredPart(
    parts,
    new THREE.CylinderGeometry(isSlim ? 0.023 : 0.029, isSlim ? 0.018 : 0.024, 0.105, 7),
    legColor,
    hipX,
    -0.165,
    0,
  );
  // Shoe upper and rounded toe facing +Z
  pushColoredPart(parts, new THREE.BoxGeometry(0.048, 0.034, 0.088), shoeColor, hipX, -0.222, 0.018);
  pushColoredPart(parts, new THREE.BoxGeometry(0.05, 0.012, 0.094), soleColor, hipX, -0.24, 0.019);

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
 * Build a sleek vertex-colored skyline helicopter fuselage facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged fuselage, canopy, tail boom, stabilizers, ducted tail, and skids.
 */
function createHeliBodyGeometry() {
  const parts = [];
  const hullColor = "#2f3842";
  const accentColor = "#c8cdd4";
  const glassColor = "#1a2836";
  const skidColor = "#22272c";

  const cabin = new THREE.BoxGeometry(0.95, 0.72, 1.95);
  cabin.translate(0, 0.1, 0.1);
  parts.push(normalizePart(cabin, hullColor));

  const stripe = new THREE.BoxGeometry(0.99, 0.12, 1.75);
  stripe.translate(0, -0.04, 0.02);
  parts.push(normalizePart(stripe, accentColor));

  const nose = new THREE.ConeGeometry(0.56, 0.95, 6);
  nose.rotateX(Math.PI * 0.5);
  nose.scale(1.0, 0.74, 1.0);
  nose.translate(0, -0.02, 1.48);
  parts.push(normalizePart(nose, glassColor));

  const windshield = new THREE.BoxGeometry(0.84, 0.38, 0.65);
  windshield.rotateX(0.32);
  windshield.translate(0, 0.28, 0.92);
  parts.push(normalizePart(windshield, glassColor));

  const engineCowling = new THREE.BoxGeometry(0.58, 0.28, 1.12);
  engineCowling.translate(0, 0.55, -0.15);
  parts.push(normalizePart(engineCowling, hullColor));

  const tailBoom = new THREE.CylinderGeometry(0.11, 0.24, 2.55, 6);
  tailBoom.rotateX(Math.PI * 0.5);
  tailBoom.translate(0, 0.26, -2.05);
  parts.push(normalizePart(tailBoom, hullColor));

  const hStab = new THREE.BoxGeometry(1.15, 0.05, 0.28);
  hStab.translate(0, 0.27, -2.95);
  parts.push(normalizePart(hStab, accentColor));

  const vFin = new THREE.BoxGeometry(0.08, 0.92, 0.42);
  vFin.rotateX(-0.22);
  vFin.translate(0, 0.58, -3.28);
  parts.push(normalizePart(vFin, hullColor));

  const tailDuct = new THREE.TorusGeometry(0.24, 0.05, 6, 12);
  tailDuct.rotateY(Math.PI * 0.5);
  tailDuct.translate(0, 0.45, -3.32);
  parts.push(normalizePart(tailDuct, accentColor));

  for (const side of [-1, 1]) {
    const skid = new THREE.BoxGeometry(0.08, 0.07, 2.15);
    skid.translate(side * 0.54, -0.52, 0.15);
    parts.push(normalizePart(skid, skidColor));

    const strutF = new THREE.BoxGeometry(0.06, 0.34, 0.06);
    strutF.rotateZ(side * 0.32);
    strutF.translate(side * 0.46, -0.36, 0.65);
    parts.push(normalizePart(strutF, skidColor));

    const strutR = new THREE.BoxGeometry(0.06, 0.34, 0.06);
    strutR.rotateZ(side * 0.32);
    strutR.translate(side * 0.46, -0.36, -0.45);
    parts.push(normalizePart(strutR, skidColor));
  }

  return mergeParts(parts);
}

/**
 * Build a spinning four-blade main helicopter rotor and hub assembly.
 *
 * Returns
 * -------
 * geometry
 *     Merged mast, hub cap, and four rotor blades.
 */
function createHeliRotorGeometry() {
  const parts = [];

  const mast = new THREE.CylinderGeometry(0.06, 0.08, 0.32, 6);
  mast.translate(0, 0.12, 0);
  parts.push(normalizePart(mast));

  const hub = new THREE.CylinderGeometry(0.16, 0.16, 0.1, 8);
  hub.translate(0, 0.28, 0);
  parts.push(normalizePart(hub));

  const bladeA = new THREE.BoxGeometry(5.6, 0.035, 0.16);
  bladeA.translate(0, 0.3, 0);
  parts.push(normalizePart(bladeA));

  const bladeB = new THREE.BoxGeometry(0.16, 0.035, 5.6);
  bladeB.translate(0, 0.3, 0);
  parts.push(normalizePart(bladeB));

  return mergeParts(parts);
}

/**
 * Build a flat spinning rooftop HVAC cooling fan blade assembly.
 *
 * Returns
 * -------
 * geometry
 *     Merged cross-shaped cooling fan blades and center hub.
 */
function createHvacFanGeometry() {
  const parts = [];

  const hub = new THREE.CylinderGeometry(0.14, 0.14, 0.08, 8);
  hub.translate(0, 0.04, 0);
  parts.push(normalizePart(hub));

  const bladeA = new THREE.BoxGeometry(1.12, 0.03, 0.18);
  bladeA.translate(0, 0.05, 0);
  parts.push(normalizePart(bladeA));

  const bladeB = new THREE.BoxGeometry(0.18, 0.03, 1.12);
  bladeB.translate(0, 0.05, 0);
  parts.push(normalizePart(bladeB));

  return mergeParts(parts);
}

/**
 * Sample a position and forward tangent along an open polyline without ping-pong.
 *
 * Parameters
 * ----------
 * loop
 *     Polyline descriptor from buildClosedLoop.
 * distance
 *     Arc length clamped into the range [0, loop.totalLen].
 * out
 *     Reusable output object to avoid per-frame allocations.
 */
function sampleOpenDistance(loop, distance, out) {
  const { points, cumLen } = loop;
  const maxLen = loop.totalLen;
  const d = Math.max(0, Math.min(maxLen, distance));
  const segCount = points.length - 1;
  let seg = segCount - 1;
  for (let i = 0; i < segCount; i += 1) {
    if (d <= cumLen[i + 1]) {
      seg = i;
      break;
    }
  }
  const a = points[seg];
  const b = points[seg + 1];
  const segLen = Math.max(0.0001, cumLen[seg + 1] - cumLen[seg]);
  const t = clamp01((d - cumLen[seg]) / segLen);
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const inv = 1 / Math.max(0.0001, Math.hypot(dx, dz));
  const tx = dx * inv;
  const tz = dz * inv;

  out.x = a.x + dx * t;
  out.y = a.y + (b.y - a.y) * t;
  out.z = a.z + dz * t;
  out.tx = tx;
  out.tz = tz;
  out.rx = -tz;
  out.rz = tx;
}

/**
 * Build a sleek vertex-colored articulated metro car body facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged metallic slate and blue car shell, livery stripe, roof pods,
 *     undercarriage, and articulated coupler end caps.
 */
function createMetroCarBodyGeometry() {
  const parts = [];
  const bodyColor = "#3d5166";
  const roofColor = "#53677c";
  const stripeColor = "#6bb4e8";
  const skirtColor = "#1f2933";
  const bellowsColor = "#181d22";

  const shell = new THREE.BoxGeometry(1.18, 1.08, 3.24);
  shell.translate(0, 0.84, 0);
  parts.push(normalizePart(shell, bodyColor));

  const roof = new THREE.BoxGeometry(1.1, 0.14, 3.16);
  roof.translate(0, 1.42, 0);
  parts.push(normalizePart(roof, roofColor));

  const hvacA = new THREE.BoxGeometry(0.68, 0.12, 0.68);
  hvacA.translate(0, 1.53, -0.78);
  parts.push(normalizePart(hvacA, roofColor));

  const hvacB = new THREE.BoxGeometry(0.68, 0.12, 0.68);
  hvacB.translate(0, 1.53, 0.78);
  parts.push(normalizePart(hvacB, roofColor));

  for (const side of [-1, 1]) {
    const stripe = new THREE.BoxGeometry(0.04, 0.14, 3.2);
    stripe.translate(side * 0.59, 0.58, 0);
    parts.push(normalizePart(stripe, stripeColor));
  }

  const skirt = new THREE.BoxGeometry(1.06, 0.24, 3.1);
  skirt.translate(0, 0.26, 0);
  parts.push(normalizePart(skirt, skirtColor));

  for (const endZ of [-1.67, 1.67]) {
    const bellows = new THREE.BoxGeometry(0.86, 0.88, 0.12);
    bellows.translate(0, 0.8, endZ);
    parts.push(normalizePart(bellows, bellowsColor));
  }

  for (const bogieZ of [-0.96, 0.96]) {
    const bogie = new THREE.BoxGeometry(0.92, 0.18, 0.64);
    bogie.translate(0, 0.12, bogieZ);
    parts.push(normalizePart(bogie, bellowsColor));
  }

  return mergeParts(parts);
}

/**
 * Build HDR glowing passenger window bands matching a metro car body.
 *
 * Returns
 * -------
 * geometry
 *     Merged side window strips and end cab windshields.
 */
function createMetroCarWindowGeometry() {
  const parts = [];
  const winZOffsets = [-1.06, -0.35, 0.35, 1.06];

  for (const side of [-1, 1]) {
    for (let i = 0; i < winZOffsets.length; i += 1) {
      const pane = new THREE.BoxGeometry(0.03, 0.34, 0.52);
      pane.translate(side * 0.592, 0.98, winZOffsets[i]);
      parts.push(normalizePart(pane));
    }
  }

  for (const endZ of [-1.62, 1.62]) {
    const windshield = new THREE.BoxGeometry(0.82, 0.32, 0.03);
    windshield.translate(0, 1.0, endZ);
    parts.push(normalizePart(windshield));
  }

  return mergeParts(parts);
}

/**
 * Build a graceful rotating Ferris wheel rim, truss, spokes, and hub geometry.
 *
 * Parameters
 * ----------
 * wheelRadius
 *     Outer radius of the Ferris wheel in world units.
 *
 * Returns
 * -------
 * geometry
 *     Merged vertex-colored structural frame centered at the axle in the XY plane.
 */
function createFerrisWheelFrameGeometry(wheelRadius) {
  const parts = [];
  const frameLight = "#d6dde6";
  const frameMid = "#7f90a3";
  const hubColor = "#344457";
  const halfDepth = 0.42;

  for (const side of [-1, 1]) {
    const z = side * halfDepth;

    const outerRim = new THREE.TorusGeometry(wheelRadius, 0.11, 6, 48);
    outerRim.translate(0, 0, z);
    parts.push(normalizePart(outerRim, frameLight));

    const midRim = new THREE.TorusGeometry(wheelRadius * 0.72, 0.08, 6, 36);
    midRim.translate(0, 0, z * 0.92);
    parts.push(normalizePart(midRim, frameMid));

    const innerRim = new THREE.TorusGeometry(wheelRadius * 0.34, 0.07, 6, 24);
    innerRim.translate(0, 0, z * 0.85);
    parts.push(normalizePart(innerRim, frameMid));
  }

  for (let i = 0; i < FERRIS_GONDOLA_COUNT; i += 1) {
    const angle = (i / FERRIS_GONDOLA_COUNT) * Math.PI * 2;
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);

    for (const side of [-1, 1]) {
      const spoke = new THREE.BoxGeometry(wheelRadius, 0.065, 0.065);
      spoke.rotateZ(angle);
      spoke.translate(ca * wheelRadius * 0.5, sa * wheelRadius * 0.5, side * halfDepth * 0.88);
      parts.push(normalizePart(spoke, frameLight));
    }

    const crossbar = new THREE.BoxGeometry(0.08, 0.08, halfDepth * 2.08);
    crossbar.translate(ca * wheelRadius, sa * wheelRadius, 0);
    parts.push(normalizePart(crossbar, hubColor));
  }

  const hub = new THREE.CylinderGeometry(0.72, 0.72, halfDepth * 2.25, 16);
  hub.rotateX(Math.PI * 0.5);
  parts.push(normalizePart(hub, hubColor));

  return mergeParts(parts);
}

/**
 * Build a hanging Ferris wheel passenger gondola with pivot at the origin.
 *
 * Returns
 * -------
 * geometry
 *     Vertex-colored hanger, canopy roof, cabin glass band, and floor tub.
 */
function createFerrisGondolaGeometry() {
  const parts = [];
  const roofColor = "#e8ecf2";
  const windowColor = "#ffe7ad";
  const tubColor = "#3b5670";

  const hanger = new THREE.BoxGeometry(0.06, 0.44, 0.06);
  hanger.translate(0, -0.22, 0);
  parts.push(normalizePart(hanger, roofColor));

  const roof = new THREE.BoxGeometry(0.84, 0.14, 0.68);
  roof.translate(0, -0.46, 0);
  parts.push(normalizePart(roof, roofColor));

  const cabin = new THREE.BoxGeometry(0.76, 0.36, 0.6);
  cabin.translate(0, -0.71, 0);
  parts.push(normalizePart(cabin, windowColor));

  const tub = new THREE.BoxGeometry(0.82, 0.28, 0.66);
  tub.translate(0, -1.03, 0);
  parts.push(normalizePart(tub, tubColor));

  return mergeParts(parts);
}

/**
 * Create a tiny 64x64 additive radial canvas texture for streetlight asphalt pools.
 *
 * Returns
 * -------
 * texture
 *     CanvasTexture with warm radial falloff, or null in headless Node environments.
 */
function createLampPoolTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  let ctx = null;
  try {
    ctx = canvas.getContext("2d");
  } catch {
    return null;
  }
  if (!ctx) return null;

  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, "rgba(255, 224, 150, 0.72)");
  grad.addColorStop(0.35, "rgba(255, 198, 108, 0.34)");
  grad.addColorStop(0.7, "rgba(255, 178, 86, 0.10)");
  grad.addColorStop(1.0, "rgba(255, 165, 70, 0.0)");

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Normalize building bounding box descriptors into plain 2D AABBs.
 *
 * Accepts objects with minX/maxX/minZ/maxZ, min/max Vector3-like pairs,
 * x/z with width/depth (or w/d), or cx/cz with halfW/halfD.
 *
 * Parameters
 * ----------
 * rawBoxes
 *     Array of candidate building AABB descriptors.
 *
 * Returns
 * -------
 * boxes
 *     Array of normalized objects with finite minX, maxX, minZ, and maxZ.
 */
function normalizeBuildingBoxes(rawBoxes) {
  if (!Array.isArray(rawBoxes) || rawBoxes.length === 0) return [];
  const out = [];
  for (let i = 0; i < rawBoxes.length; i += 1) {
    const b = rawBoxes[i];
    if (!b || typeof b !== "object") continue;
    let minX;
    let maxX;
    let minZ;
    let maxZ;

    if (
      Number.isFinite(Number(b.minX))
      && Number.isFinite(Number(b.maxX))
      && Number.isFinite(Number(b.minZ))
      && Number.isFinite(Number(b.maxZ))
    ) {
      minX = Number(b.minX);
      maxX = Number(b.maxX);
      minZ = Number(b.minZ);
      maxZ = Number(b.maxZ);
    } else if (
      b.min && b.max
      && Number.isFinite(Number(b.min.x))
      && Number.isFinite(Number(b.max.x))
      && Number.isFinite(Number(b.min.z))
      && Number.isFinite(Number(b.max.z))
    ) {
      minX = Number(b.min.x);
      maxX = Number(b.max.x);
      minZ = Number(b.min.z);
      maxZ = Number(b.max.z);
    } else if (
      Number.isFinite(Number(b.cx))
      && Number.isFinite(Number(b.cz))
      && Number.isFinite(Number(b.halfW))
      && Number.isFinite(Number(b.halfD))
    ) {
      const cx = Number(b.cx);
      const cz = Number(b.cz);
      const hw = Math.abs(Number(b.halfW));
      const hd = Math.abs(Number(b.halfD));
      minX = cx - hw;
      maxX = cx + hw;
      minZ = cz - hd;
      maxZ = cz + hd;
    } else if (
      Number.isFinite(Number(b.x))
      && Number.isFinite(Number(b.z))
      && Number.isFinite(Number(b.width ?? b.w))
      && Number.isFinite(Number(b.depth ?? b.d))
    ) {
      const cx = Number(b.x);
      const cz = Number(b.z);
      const hw = Math.abs(Number(b.width ?? b.w)) * 0.5;
      const hd = Math.abs(Number(b.depth ?? b.d)) * 0.5;
      minX = cx - hw;
      maxX = cx + hw;
      minZ = cz - hd;
      maxZ = cz + hd;
    } else {
      continue;
    }

    if (maxX < minX) {
      const tmp = minX;
      minX = maxX;
      maxX = tmp;
    }
    if (maxZ < minZ) {
      const tmp = minZ;
      minZ = maxZ;
      maxZ = tmp;
    }
    if (maxX - minX < 0.01 || maxZ - minZ < 0.01) continue;
    out.push({ minX, maxX, minZ, maxZ });
  }
  return out;
}

/**
 * Push a 2D point outside any overlapping building AABB onto open pavement.
 *
 * Parameters
 * ----------
 * px
 *     Initial world X coordinate.
 * pz
 *     Initial world Z coordinate.
 * boxes
 *     Normalized building AABBs from normalizeBuildingBoxes.
 * margin
 *     Extra clearance padding around each building footprint.
 * out
 *     Reusable output object receiving adjusted x and z coordinates.
 */
function pushOutOfBuildingBoxes(px, pz, boxes, margin, out) {
  let x = px;
  let z = pz;
  for (let pass = 0; pass < 2; pass += 1) {
    let pushed = false;
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i];
      const minX = b.minX - margin;
      const maxX = b.maxX + margin;
      const minZ = b.minZ - margin;
      const maxZ = b.maxZ + margin;
      if (x > minX && x < maxX && z > minZ && z < maxZ) {
        const dl = x - minX;
        const dr = maxX - x;
        const db = z - minZ;
        const df = maxZ - z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) {
          x = minX;
        } else if (m === dr) {
          x = maxX;
        } else if (m === db) {
          z = minZ;
        } else {
          z = maxZ;
        }
        pushed = true;
      }
    }
    if (!pushed) break;
  }
  out.x = x;
  out.z = z;
}

/**
 * Create a lightweight pooled 2D spatial hash grid for fast proximity queries.
 *
 * Parameters
 * ----------
 * cellSize
 *     Square grid cell width in world units.
 *
 * Returns
 * -------
 * grid
 *     Object exposing clear, insert, and query methods with bucket pooling.
 */
function createSpatialHashGrid(cellSize = SPATIAL_CELL_SIZE) {
  const safeCell = Math.max(0.5, Number(cellSize) || SPATIAL_CELL_SIZE);
  const invCell = 1 / safeCell;
  const cells = new Map();
  const activeBuckets = [];

  function cellKey(cx, cz) {
    return (cx + 32768) * 65536 + (cz + 32768);
  }

  function clear() {
    for (let i = 0; i < activeBuckets.length; i += 1) {
      activeBuckets[i].length = 0;
    }
    activeBuckets.length = 0;
  }

  function insert(x, z, r, index) {
    const minCx = Math.floor((x - r) * invCell);
    const maxCx = Math.floor((x + r) * invCell);
    const minCz = Math.floor((z - r) * invCell);
    const maxCz = Math.floor((z + r) * invCell);
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cz = minCz; cz <= maxCz; cz += 1) {
        const key = cellKey(cx, cz);
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        if (bucket.length === 0) {
          activeBuckets.push(bucket);
        }
        bucket.push(index);
      }
    }
  }

  function query(x, z, radius, callback) {
    const minCx = Math.floor((x - radius) * invCell);
    const maxCx = Math.floor((x + radius) * invCell);
    const minCz = Math.floor((z - radius) * invCell);
    const maxCz = Math.floor((z + radius) * invCell);
    for (let cx = minCx; cx <= maxCx; cx += 1) {
      for (let cz = minCz; cz <= maxCz; cz += 1) {
        const bucket = cells.get(cellKey(cx, cz));
        if (!bucket || bucket.length === 0) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          if (callback(bucket[i]) === true) return true;
        }
      }
    }
    return false;
  }

  return { clear, insert, query };
}

/**
 * Find the closest point and arc length on any sidewalk path to a 2D coordinate.
 *
 * Parameters
 * ----------
 * px
 *     World X coordinate.
 * pz
 *     World Z coordinate.
 * walkPaths
 *     Array of polyline descriptors built by buildClosedLoop.
 *
 * Returns
 * -------
 * match
 *     Object with path, pathIndex, dist, x, y, z, side, and distSq, or null.
 */
function nearestPointOnWalkPaths(px, pz, walkPaths) {
  let best = null;
  let bestDistSq = Infinity;
  for (let p = 0; p < walkPaths.length; p += 1) {
    const loop = walkPaths[p];
    const pts = loop.points;
    const cumLen = loop.cumLen;
    const segCount = loop.open ? pts.length - 1 : pts.length;
    for (let i = 0; i < segCount; i += 1) {
      const a = pts[i];
      const b = loop.open ? pts[i + 1] : pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLenSq = dx * dx + dz * dz;
      const t = segLenSq > 0.00001
        ? clamp01(((px - a.x) * dx + (pz - a.z) * dz) / segLenSq)
        : 0;
      const cx = a.x + dx * t;
      const cy = a.y + (b.y - a.y) * t;
      const cz = a.z + dz * t;
      const ex = px - cx;
      const ez = pz - cz;
      const dSq = ex * ex + ez * ez;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        const segLen = Math.sqrt(segLenSq);
        const inv = segLen > 0.0001 ? 1 / segLen : 0;
        const rx = -dz * inv;
        const rz = dx * inv;
        const side = (ex * rx + ez * rz) >= 0 ? 1 : -1;
        best = {
          path: loop,
          pathIndex: p,
          dist: cumLen[i] + segLen * t,
          x: cx,
          y: cy,
          z: cz,
          side,
          distSq: dSq,
        };
      }
    }
  }
  return best;
}

/**
 * Normalize caller-provided doorway descriptors and snap each to a sidewalk path.
 *
 * Parameters
 * ----------
 * rawDoorways
 *     Array of doorway points or descriptor objects.
 * walkPaths
 *     Available pedestrian sidewalk polylines.
 *
 * Returns
 * -------
 * doorways
 *     Normalized doorway records ready for building entry and exit transitions.
 */
function normalizeDoorways(rawDoorways, walkPaths) {
  if (!Array.isArray(rawDoorways) || rawDoorways.length === 0 || walkPaths.length === 0) {
    return [];
  }
  const out = [];
  for (let i = 0; i < rawDoorways.length; i += 1) {
    const raw = rawDoorways[i];
    const p = toPoint3(raw, 0.08);
    if (!p) continue;
    const isObj = raw && typeof raw === "object" && !Array.isArray(raw);
    const nearest = nearestPointOnWalkPaths(p.x, p.z, walkPaths);
    if (!nearest) continue;
    let entryX = p.x;
    let entryZ = p.z;
    if (isObj && Number.isFinite(Number(raw.entryX)) && Number.isFinite(Number(raw.entryZ))) {
      entryX = Number(raw.entryX);
      entryZ = Number(raw.entryZ);
    } else if (
      Math.hypot(entryX - nearest.x, entryZ - nearest.z) < 0.2
      && isObj
      && Number.isFinite(Number(raw.nx ?? raw.normalX))
      && Number.isFinite(Number(raw.nz ?? raw.normalZ))
    ) {
      const nx = Number(raw.nx ?? raw.normalX);
      const nz = Number(raw.nz ?? raw.normalZ);
      entryX = p.x - nx * 0.55;
      entryZ = p.z - nz * 0.55;
    }
    const unlockGrowth = isObj && Number.isFinite(Number(raw.unlockGrowth))
      ? clamp01(raw.unlockGrowth)
      : nearest.path.unlockGrowth;
    out.push({
      x: nearest.x,
      y: Number.isFinite(p.y) ? p.y : nearest.y,
      z: nearest.z,
      entryX,
      entryZ,
      path: nearest.path,
      pathIndex: nearest.pathIndex,
      dist: nearest.dist,
      side: nearest.side,
      unlockGrowth,
    });
  }
  return out;
}

/**
 * Derive fallback building doorways from building footprints and sidewalk paths.
 *
 * Parameters
 * ----------
 * buildings
 *     Normalized building AABBs from normalizeBuildingBoxes.
 * walkPaths
 *     Available pedestrian sidewalk polylines.
 *
 * Returns
 * -------
 * doorways
 *     Array of derived doorway descriptors placed on nearby building faces.
 */
function deriveFallbackDoorways(buildings, walkPaths) {
  if (buildings.length === 0 || walkPaths.length === 0) return [];
  const maxDistSq = FALLBACK_DOORWAY_MAX_DIST * FALLBACK_DOORWAY_MAX_DIST;
  const out = [];
  for (let i = 0; i < buildings.length; i += 1) {
    const b = buildings[i];
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const candidates = [
      { x: cx, z: b.minZ },
      { x: cx, z: b.maxZ },
      { x: b.minX, z: cz },
      { x: b.maxX, z: cz },
    ];
    let bestDoor = null;
    let bestDistSq = maxDistSq;
    for (let c = 0; c < candidates.length; c += 1) {
      const cand = candidates[c];
      const nearest = nearestPointOnWalkPaths(cand.x, cand.z, walkPaths);
      if (nearest && nearest.distSq < bestDistSq) {
        bestDistSq = nearest.distSq;
        bestDoor = {
          x: nearest.x,
          y: nearest.y,
          z: nearest.z,
          entryX: cand.x,
          entryZ: cand.z,
          path: nearest.path,
          pathIndex: nearest.pathIndex,
          dist: nearest.dist,
          side: nearest.side,
          unlockGrowth: nearest.path.unlockGrowth,
        };
      }
    }
    if (bestDoor) {
      out.push(bestDoor);
    }
  }
  return out;
}

/**
 * Create the continuous living city motion layer.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object with optional trafficLoops, sidewalkPaths,
 *     buildingBoxes, doorways, fountainPos, lampPositions,
 *     trafficLightPositions, rooftopSpots, metroTrack, ferrisPos,
 *     cityRadius, seed, and reducedMotion.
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
    buildingBoxes = [],
    doorways: rawDoorways = [],
    fountainPos = null,
    lampPositions = [],
    trafficLightPositions = [],
    rooftopSpots = [],
    metroTrack = null,
    ferrisPos = null,
    cityRadius = 42,
    seed = 42,
    reducedMotion: initialReduced = false,
  } = options;

  const normalizedBuildings = normalizeBuildingBoxes(buildingBoxes);

  const rng = mulberry32(seed);
  const group = new THREE.Group();
  group.name = "living-city-motion";

  const radius = Math.max(8, Number(cityRadius) || 42);
  const fountain = toPoint3(fountainPos, 0.05);

  const loops = [];
  for (let i = 0; i < trafficLoops.length; i += 1) {
    const built = buildClosedLoop(trafficLoops[i], 0.05, 1.2);
    if (built) loops.push(built);
  }

  const walkPaths = [];
  for (let i = 0; i < sidewalkPaths.length; i += 1) {
    const built = buildClosedLoop(sidewalkPaths[i], 0.08, 0.7);
    if (built) walkPaths.push(built);
  }

  // Only generate circular fallback rings when no real paths exist at all
  if (loops.length === 0 && walkPaths.length === 0) {
    loops.push(createCircleLoop(0, 0.05, 0, radius * 0.42, 28));
    loops.push(createCircleLoop(0, 0.05, 0, radius * 0.72, 36));
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.36, 24));
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.56, 30));
    walkPaths.push(createCircleLoop(0, 0.08, 0, radius * 0.78, 36));
  } else if (walkPaths.length === 0 && loops.length > 0) {
    for (let i = 0; i < loops.length; i += 1) {
      walkPaths.push(loops[i]);
    }
  } else if (loops.length === 0 && walkPaths.length > 0) {
    for (let i = 0; i < walkPaths.length; i += 1) {
      loops.push(walkPaths[i]);
    }
  }

  if (fountain) {
    walkPaths.push(createRectLoop(fountain.x, fountain.y, fountain.z, 5.4, 5.4, 0.5));
    walkPaths.push(createRectLoop(fountain.x, fountain.y, fountain.z, 8.4, 8.4, 0.6));
  }

  const parsedDoorways = normalizeDoorways(rawDoorways, walkPaths);
  const doorways = parsedDoorways.length > 0
    ? parsedDoorways
    : deriveFallbackDoorways(normalizedBuildings, walkPaths);

  const entryExitLoops = [];
  for (let i = 0; i < loops.length; i += 1) {
    if (loops[i].open && loops[i].entryExit) {
      entryExitLoops.push({ loop: loops[i], loopIndex: i });
    }
  }

  const lamps = [];
  for (let i = 0; i < lampPositions.length; i += 1) {
    const p = toPoint3(lampPositions[i], 2.2);
    if (p) lamps.push(p);
  }

  const trafficLights = [];
  for (let i = 0; i < trafficLightPositions.length; i += 1) {
    const entry = trafficLightPositions[i];
    const p = toPoint3(entry, 3.2);
    if (!p) continue;
    const axis = entry && typeof entry === "object" && entry.axis ? String(entry.axis).toLowerCase() : "ns";
    trafficLights.push({ x: p.x, y: p.y, z: p.z, axis });
  }

  const beacons = [];
  const hvacFans = [];
  for (let i = 0; i < rooftopSpots.length; i += 1) {
    const entry = rooftopSpots[i];
    const p = toPoint3(entry, 6);
    if (!p) continue;
    const kind = entry && typeof entry === "object" && entry.kind ? String(entry.kind).toLowerCase() : "";
    const height = entry && typeof entry === "object" && Number.isFinite(Number(entry.height))
      ? Number(entry.height)
      : p.y;
    if (kind === "beacon" || (kind !== "hvac" && height >= 12)) {
      beacons.push({
        x: p.x,
        y: p.y,
        z: p.z,
        phase: rng() * Math.PI * 2,
      });
    }
    if (kind === "hvac" || (kind !== "beacon" && i % 1 === 0)) {
      hvacFans.push({
        x: p.x,
        y: p.y,
        z: p.z,
        angle: rng() * Math.PI * 2,
        speed: (3.2 + rng() * 2.8) * 1.2,
        scale: 0.72 + rng() * 0.45,
      });
    }
  }

  // Elevated metro track descriptor
  let metroLoop = null;
  if (metroTrack && Array.isArray(metroTrack.points) && metroTrack.points.length >= 2) {
    const trackY = Number.isFinite(Number(metroTrack.y)) ? Number(metroTrack.y) : 6.0;
    const normalizedMetroPts = [];
    for (let i = 0; i < metroTrack.points.length; i += 1) {
      const pt = toPoint3(metroTrack.points[i], trackY);
      if (!pt) continue;
      if (Number.isFinite(Number(metroTrack.y))) {
        pt.y = trackY;
      }
      normalizedMetroPts.push(pt);
    }
    if (normalizedMetroPts.length >= 2) {
      metroLoop = buildClosedLoop({ points: normalizedMetroPts, isClosed: false }, trackY, 0);
    }
  }

  // Ferris wheel placement descriptor
  let ferris = null;
  if (ferrisPos && typeof ferrisPos === "object" && ("x" in ferrisPos) && ("z" in ferrisPos)) {
    const fRadius = Math.max(3, Number(ferrisPos.radius) || 9);
    const fY = Number.isFinite(Number(ferrisPos.y)) ? Number(ferrisPos.y) : (fRadius + 2.2);
    ferris = {
      x: Number(ferrisPos.x) || 0,
      y: fY,
      z: Number(ferrisPos.z) || 0,
      radius: fRadius,
      yaw: Number(ferrisPos.yaw) || 0,
    };
  }

  const geometries = [];
  const materials = [];
  const textures = [];

  const trackGeo = (g) => {
    geometries.push(g);
    return g;
  };
  const trackMat = (m) => {
    materials.push(m);
    return m;
  };
  const trackTex = (t) => {
    if (t) textures.push(t);
    return t;
  };

  // Vehicle geometries and materials for 8 distinct archetypes (16 draw calls total)
  const motoBodyGeo = trackGeo(createMotoBodyGeometry());
  const motoTrimGeo = trackGeo(createMotoTrimGeometry());
  const sedanBodyGeo = trackGeo(createSedanBodyGeometry());
  const sedanCabinGeo = trackGeo(createSedanCabinGeometry());
  const hatchBodyGeo = trackGeo(createHatchBodyGeometry());
  const hatchCabinGeo = trackGeo(createHatchCabinGeometry());
  const suv7BodyGeo = trackGeo(createSuv7BodyGeometry());
  const suv7CabinGeo = trackGeo(createSuv7CabinGeometry());
  const policeBodyGeo = trackGeo(createPoliceBodyGeometry());
  const fireBodyGeo = trackGeo(createFireTruckBodyGeometry());
  const busBodyGeo = trackGeo(createBusBodyGeometry());
  const busGlassGeo = trackGeo(createBusGlassGeometry());
  const vanBodyGeo = trackGeo(createVanBodyGeometry());
  const vanCabinGeo = trackGeo(createVanCabinGeometry());
  const lensGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.05));
  const beaconBarGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.08, 0.11));

  const carBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.36,
    metalness: 0.3,
  }));
  const carCabinMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#1e2935",
    roughness: 0.16,
    metalness: 0.68,
  }));
  const busBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.44,
    metalness: 0.18,
  }));
  const vertexTrimMat = trackMat(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.38,
    metalness: 0.36,
  }));
  const emergencyBodyMat = trackMat(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.34,
  }));
  const busGlassMat = trackMat(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.2,
    metalness: 0.6,
  }));
  const vehicleLightMat = trackMat(new THREE.MeshBasicMaterial({
    color: "#b8b8b8",
    toneMapped: false,
  }));
  const emergencyLightMat = trackMat(new THREE.MeshBasicMaterial({
    color: "#ffffff",
    toneMapped: false,
  }));

  const motoBodies = new THREE.InstancedMesh(motoBodyGeo, carBodyMat, MOTO_COUNT);
  const motoTrims = new THREE.InstancedMesh(motoTrimGeo, vertexTrimMat, MOTO_COUNT);
  const sedanBodies = new THREE.InstancedMesh(sedanBodyGeo, carBodyMat, SEDAN_COUNT);
  const sedanCabins = new THREE.InstancedMesh(sedanCabinGeo, carCabinMat, SEDAN_COUNT);
  const hatchBodies = new THREE.InstancedMesh(hatchBodyGeo, carBodyMat, HATCH_COUNT);
  const hatchCabins = new THREE.InstancedMesh(hatchCabinGeo, carCabinMat, HATCH_COUNT);
  const suv7Bodies = new THREE.InstancedMesh(suv7BodyGeo, carBodyMat, SUV7_COUNT);
  const suv7Cabins = new THREE.InstancedMesh(suv7CabinGeo, carCabinMat, SUV7_COUNT);
  const policeBodies = new THREE.InstancedMesh(policeBodyGeo, emergencyBodyMat, POLICE_COUNT);
  const fireBodies = new THREE.InstancedMesh(fireBodyGeo, emergencyBodyMat, FIRE_COUNT);
  const busBodies = new THREE.InstancedMesh(busBodyGeo, busBodyMat, BUS_COUNT);
  const busGlass = new THREE.InstancedMesh(busGlassGeo, busGlassMat, BUS_COUNT);
  const vanBodies = new THREE.InstancedMesh(vanBodyGeo, busBodyMat, VAN_COUNT);
  const vanCabins = new THREE.InstancedMesh(vanCabinGeo, carCabinMat, VAN_COUNT);

  const motoLightBase = 0;
  const sedanLightBase = motoLightBase + MOTO_COUNT * 2;
  const hatchLightBase = sedanLightBase + SEDAN_COUNT * 4;
  const suv7LightBase = hatchLightBase + HATCH_COUNT * 4;
  const policeLightBase = suv7LightBase + SUV7_COUNT * 4;
  const fireLightBase = policeLightBase + POLICE_COUNT * 4;
  const vanLightBase = fireLightBase + FIRE_COUNT * 4;
  const busLightBase = vanLightBase + VAN_COUNT * 4;
  const metroLightBase = busLightBase + BUS_COUNT * 4;
  const metroLightSlots = metroLoop ? 4 : 0;
  const totalLightSlots = metroLightBase + metroLightSlots;
  const vehicleLights = new THREE.InstancedMesh(lensGeo, vehicleLightMat, totalLightSlots);

  const policeEmergencyBase = 0;
  const fireEmergencyBase = POLICE_COUNT * 2;
  const totalEmergencySlots = (POLICE_COUNT + FIRE_COUNT) * 2;
  const emergencyLights = new THREE.InstancedMesh(beaconBarGeo, emergencyLightMat, totalEmergencySlots);

  motoBodies.name = "living-motorcycles-body";
  motoTrims.name = "living-motorcycles-trim";
  sedanBodies.name = "living-sedans-body";
  sedanCabins.name = "living-sedans-cabin";
  hatchBodies.name = "living-hatchbacks-body";
  hatchCabins.name = "living-hatchbacks-cabin";
  suv7Bodies.name = "living-suv7-body";
  suv7Cabins.name = "living-suv7-cabin";
  policeBodies.name = "living-police";
  fireBodies.name = "living-fire-trucks";
  busBodies.name = "living-buses-body";
  busGlass.name = "living-buses-glass";
  vanBodies.name = "living-vans-body";
  vanCabins.name = "living-vans-cabin";
  vehicleLights.name = "living-vehicle-lights";
  emergencyLights.name = "living-emergency-lights";

  const vehicleMeshes = [
    motoBodies,
    motoTrims,
    sedanBodies,
    sedanCabins,
    hatchBodies,
    hatchCabins,
    suv7Bodies,
    suv7Cabins,
    policeBodies,
    fireBodies,
    busBodies,
    busGlass,
    vanBodies,
    vanCabins,
    vehicleLights,
    emergencyLights,
  ];
  for (let i = 0; i < vehicleMeshes.length; i += 1) {
    vehicleMeshes[i].frustumCulled = false;
    group.add(vehicleMeshes[i]);
  }

  // Sculpted multi-part pedestrian archetypes (3 archetypes x 3 meshes = 9 draw calls)
  const pedUpperMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.03,
  }));
  const pedLegMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
  }));

  const pedDummy = new THREE.Object3D();
  pedDummy.rotation.order = "YXZ";

  const pedArchetypeCounts = new Array(PED_ARCHETYPE_COUNT).fill(0);
  for (let i = 0; i < PED_COUNT; i += 1) {
    pedArchetypeCounts[i % PED_ARCHETYPE_COUNT] += 1;
  }

  const pedArchetypes = [];
  for (let a = 0; a < PED_ARCHETYPE_COUNT; a += 1) {
    const cap = pedArchetypeCounts[a];
    const upperLayers = createPedUpperArchetypeGeometries(a);
    const upperGeo = trackGeo(upperLayers.garment);
    const detailGeo = trackGeo(upperLayers.detail);
    const leftLegGeo = trackGeo(createPedLegGeometry(a, -1));
    const rightLegGeo = trackGeo(createPedLegGeometry(a, 1));

    const upper = new THREE.InstancedMesh(upperGeo, pedUpperMat, cap);
    const detail = new THREE.InstancedMesh(detailGeo, pedUpperMat, cap);
    const leftLeg = new THREE.InstancedMesh(leftLegGeo, pedLegMat, cap);
    const rightLeg = new THREE.InstancedMesh(rightLegGeo, pedLegMat, cap);

    upper.name = `living-pedestrians-arch${a}-upper`;
    detail.name = `living-pedestrians-arch${a}-detail`;
    leftLeg.name = `living-pedestrians-arch${a}-left-leg`;
    rightLeg.name = `living-pedestrians-arch${a}-right-leg`;
    upper.frustumCulled = false;
    detail.frustumCulled = false;
    leftLeg.frustumCulled = false;
    rightLeg.frustumCulled = false;

    group.add(upper, detail, leftLeg, rightLeg);
    pedArchetypes.push({ capacity: cap, upper, detail, leftLeg, rightLeg });
  }

  // Fountain water spray (draw call 7)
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

  // Streetlamp glow globes (draw call 8)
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

  // Asphalt streetlight additive light-pool discs (draw call 9 when texture supported)
  let lampPoolMesh = null;
  let lampPoolMat = null;
  if (lamps.length > 0) {
    const lampPoolTex = trackTex(createLampPoolTexture());
    if (lampPoolTex) {
      const lampPoolGeo = trackGeo(new THREE.PlaneGeometry(3.4, 3.4));
      lampPoolGeo.rotateX(-Math.PI * 0.5);
      lampPoolMat = trackMat(new THREE.MeshBasicMaterial({
        color: "#ffd98a",
        map: lampPoolTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }));
      lampPoolMesh = new THREE.InstancedMesh(lampPoolGeo, lampPoolMat, lamps.length);
      lampPoolMesh.name = "living-lamp-pools";
      lampPoolMesh.frustumCulled = false;
      lampPoolMesh.visible = false;
      group.add(lampPoolMesh);
    }
  }

  // High-altitude bird flock (draw call 9)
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

  // Skyline helicopter with spinning rotor and navigation strobes (draw calls 10 to 12)
  const heliGroup = new THREE.Group();
  heliGroup.name = "living-skyline-helicopter";

  const heliBodyGeo = trackGeo(createHeliBodyGeometry());
  const heliBodyMat = trackMat(new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.36,
    metalness: 0.38,
  }));
  const heliBody = new THREE.Mesh(heliBodyGeo, heliBodyMat);
  heliBody.name = "living-heli-body";

  const heliRotorGeo = trackGeo(createHeliRotorGeometry());
  const heliRotorMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#24292e",
    roughness: 0.42,
    metalness: 0.52,
  }));
  const heliRotor = new THREE.Mesh(heliRotorGeo, heliRotorMat);
  heliRotor.name = "living-heli-rotor";
  heliRotor.position.set(0, 0.62, 0.02);

  const strobeGeo = trackGeo(new THREE.SphereGeometry(0.11, 6, 5));
  const strobeMat = trackMat(new THREE.MeshBasicMaterial({
    color: "#ffffff",
    toneMapped: false,
  }));
  const heliStrobes = new THREE.InstancedMesh(strobeGeo, strobeMat, 3);
  heliStrobes.name = "living-heli-strobes";
  heliStrobes.frustumCulled = false;

  const tmpColor = new THREE.Color();
  tmpColor.set("#ff2e2e");
  heliStrobes.setColorAt(0, tmpColor);
  tmpColor.set("#28e86b");
  heliStrobes.setColorAt(1, tmpColor);
  tmpColor.set("#fff0d4");
  heliStrobes.setColorAt(2, tmpColor);
  if (heliStrobes.instanceColor) heliStrobes.instanceColor.needsUpdate = true;

  heliGroup.add(heliBody, heliRotor, heliStrobes);
  heliGroup.scale.setScalar(1.05);
  group.add(heliGroup);

  // Cycling intersection traffic lights plus shared HDR Ferris rim lights
  let trafficLightMesh = null;
  const ferrisLightSlots = ferris ? FERRIS_RIM_LIGHT_COUNT : 0;
  if (trafficLights.length > 0 || ferrisLightSlots > 0) {
    const tlGeo = trackGeo(new THREE.SphereGeometry(0.16, 8, 6));
    const tlMat = trackMat(new THREE.MeshBasicMaterial({
      color: "#ffffff",
      toneMapped: false,
    }));
    trafficLightMesh = new THREE.InstancedMesh(tlGeo, tlMat, trafficLights.length + ferrisLightSlots);
    trafficLightMesh.name = "living-traffic-lights";
    trafficLightMesh.frustumCulled = false;
    group.add(trafficLightMesh);
  }

  // Pulsing red rooftop aviation obstruction beacons
  let beaconMesh = null;
  let beaconMat = null;
  if (beacons.length > 0) {
    const beaconGeo = trackGeo(new THREE.SphereGeometry(0.18, 8, 6));
    beaconMat = trackMat(new THREE.MeshBasicMaterial({
      color: "#ff2a2a",
      toneMapped: false,
    }));
    beaconMesh = new THREE.InstancedMesh(beaconGeo, beaconMat, beacons.length);
    beaconMesh.name = "living-aviation-beacons";
    beaconMesh.frustumCulled = false;
    group.add(beaconMesh);
  }

  // Spinning rooftop HVAC cooling fans
  let hvacFanMesh = null;
  if (hvacFans.length > 0) {
    const hvacGeo = trackGeo(createHvacFanGeometry());
    const hvacMat = trackMat(new THREE.MeshStandardMaterial({
      color: "#2d333b",
      roughness: 0.55,
      metalness: 0.5,
    }));
    hvacFanMesh = new THREE.InstancedMesh(hvacGeo, hvacMat, hvacFans.length);
    hvacFanMesh.name = "living-hvac-fans";
    hvacFanMesh.frustumCulled = false;
    group.add(hvacFanMesh);
  }

  // Moving 4-car illuminated elevated metro train (2 draw calls)
  let metroBodies = null;
  let metroWindows = null;
  let metroWindowMat = null;
  if (metroLoop) {
    const metroBodyGeo = trackGeo(createMetroCarBodyGeometry());
    const metroBodyMat = trackMat(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.34,
      metalness: 0.54,
    }));
    metroBodies = new THREE.InstancedMesh(metroBodyGeo, metroBodyMat, METRO_CAR_COUNT);
    metroBodies.name = "living-metro-bodies";
    metroBodies.frustumCulled = false;

    const metroWindowGeo = trackGeo(createMetroCarWindowGeometry());
    metroWindowMat = trackMat(new THREE.MeshBasicMaterial({
      color: "#ffe4a6",
      toneMapped: false,
    }));
    metroWindows = new THREE.InstancedMesh(metroWindowGeo, metroWindowMat, METRO_CAR_COUNT);
    metroWindows.name = "living-metro-windows";
    metroWindows.frustumCulled = false;

    group.add(metroBodies, metroWindows);
  }

  // Rotating illuminated Ferris wheel with 16 upright gondolas (2 draw calls)
  let ferrisGroup = null;
  let ferrisWheelMesh = null;
  let ferrisGondolaMesh = null;
  let ferrisGondolaMat = null;
  if (ferris) {
    ferrisGroup = new THREE.Group();
    ferrisGroup.name = "living-ferris-wheel";
    ferrisGroup.position.set(ferris.x, ferris.y, ferris.z);
    ferrisGroup.rotation.y = ferris.yaw;

    const ferrisFrameGeo = trackGeo(createFerrisWheelFrameGeometry(ferris.radius));
    const ferrisFrameMat = trackMat(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.5,
    }));
    ferrisWheelMesh = new THREE.Mesh(ferrisFrameGeo, ferrisFrameMat);
    ferrisWheelMesh.name = "living-ferris-frame";

    const ferrisGondolaGeo = trackGeo(createFerrisGondolaGeometry());
    ferrisGondolaMat = trackMat(new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.35,
      metalness: 0.25,
      emissive: new THREE.Color("#ffd98a"),
      emissiveIntensity: 0.22,
    }));
    ferrisGondolaMesh = new THREE.InstancedMesh(ferrisGondolaGeo, ferrisGondolaMat, FERRIS_GONDOLA_COUNT);
    ferrisGondolaMesh.name = "living-ferris-gondolas";
    ferrisGondolaMesh.frustumCulled = false;

    ferrisGroup.add(ferrisWheelMesh, ferrisGondolaMesh);
    group.add(ferrisGroup);
  }

  /**
   * Create deterministic road vehicle agents assigned across available traffic loops.
   *
   * Parameters
   * ----------
   * count
   *     Number of agents to generate for this archetype.
   * speedMin
   *     Minimum cruising speed in meters per second.
   * speedSpan
   *     Random speed range added above speedMin.
   * laneRatioMin
   *     Minimum fraction of clamped lane width for lateral offset.
   * laneRatioMax
   *     Maximum fraction of clamped lane width for lateral offset.
   * scaleBase
   *     Base uniform scale factor.
   * scaleSpan
   *     Random uniform scale variation added above scaleBase.
   * halfLen
   *     Unscaled vehicle half-length along forward Z for headway spacing.
   * radius
   *     Unscaled bounding radius in XZ for spatial hash queries.
   * bodyMesh
   *     Optional InstancedMesh receiving per-instance body colors.
   * palette
   *     Optional hex color array used when bodyMesh is provided.
   *
   * Returns
   * -------
   * agents
   *     Array of vehicle state descriptors.
   */
  const allVehicles = [];
  const vehicleGrid = createSpatialHashGrid(SPATIAL_CELL_SIZE);
  const pedGrid = createSpatialHashGrid(1.6);
  const laneGroups = [];
  for (let li = 0; li < loops.length * 2; li += 1) {
    laneGroups.push([]);
  }
  let nextVehicleId = 0;
  const initSample = { x: 0, y: 0, z: 0, tx: 0, tz: 1, rx: 1, rz: 0 };

  function buildFleet(
    count,
    speedMin,
    speedSpan,
    laneRatioMin,
    laneRatioMax,
    scaleBase,
    scaleSpan,
    halfLen,
    radius,
    bodyMesh = null,
    palette = null,
  ) {
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const loopIndex = i % loops.length;
      const loop = loops[loopIndex];
      const direction = i % 2 === 0 ? 1 : -1;
      const maxLane = Math.min(0.65, (loop.width ?? 4.2) * 0.24);
      const lo = Math.min(maxLane, Math.max(0.14, maxLane * laneRatioMin));
      const hi = Math.min(maxLane, Math.max(lo, maxLane * laneRatioMax));
      const wrapLen = loop.open && !loop.entryExit ? loop.totalLen * 2 : loop.totalLen;
      const scale = scaleBase + rng() * scaleSpan;
      const offset = lo + rng() * (hi - lo);
      const dist = ((i / Math.max(1, count)) * wrapLen + rng() * 3.0) % wrapLen;
      if (bodyMesh && palette && palette.length > 0) {
        tmpColor.set(palette[Math.floor(rng() * palette.length)]);
        bodyMesh.setColorAt(i, tmpColor);
      }
      sampleLoop(loop, dist, direction, initSample);
      const edgeScale = (loop.open && loop.entryExit)
        ? clamp01(Math.min(dist, Math.max(0, loop.totalLen - dist)) / VEHICLE_EDGE_FADE_DIST)
        : 1;
      const vehicle = {
        id: nextVehicleId,
        meshSlot: i,
        bodyMesh,
        palette,
        loop,
        loopIndex,
        direction,
        laneKey: loopIndex * 2 + (direction >= 0 ? 0 : 1),
        offset,
        dist,
        progress: direction >= 0 ? dist : (loop.entryExit ? (loop.totalLen - dist) : ((wrapLen - dist) % wrapLen)),
        speed: speedMin + rng() * speedSpan,
        speedFactor: 1,
        halfLen,
        radius,
        sx: scale,
        sy: scale,
        sz: scale,
        phase: rng() * Math.PI * 2,
        x: initSample.x + initSample.rx * offset,
        y: initSample.y,
        z: initSample.z + initSample.rz * offset,
        tx: initSample.tx,
        tz: initSample.tz,
        rx: initSample.rx,
        rz: initSample.rz,
        yaw: Math.atan2(initSample.tx, initSample.tz),
        gateScale: 1,
        edgeScale,
        active: true,
      };
      nextVehicleId += 1;
      list.push(vehicle);
      allVehicles.push(vehicle);
    }
    if (bodyMesh && bodyMesh.instanceColor) bodyMesh.instanceColor.needsUpdate = true;
    return list;
  }

  // Build deterministic agent states for all 8 vehicle archetypes
  const motos = buildFleet(MOTO_COUNT, 11, 5, 0.3, 0.92, 0.95, 0.14, 0.34, 0.38, motoBodies, MOTO_PALETTE);
  const sedans = buildFleet(SEDAN_COUNT, 9.5, 4.5, 0.55, 0.96, 0.94, 0.12, 0.68, 0.72, sedanBodies, SEDAN_PALETTE);
  const hatchbacks = buildFleet(HATCH_COUNT, 9, 4, 0.55, 0.96, 0.94, 0.12, 0.58, 0.64, hatchBodies, HATCH_PALETTE);
  const suvs7 = buildFleet(SUV7_COUNT, 9.5, 4, 0.58, 0.96, 0.96, 0.1, 0.8, 0.84, suv7Bodies, SUV7_PALETTE);
  const police = buildFleet(POLICE_COUNT, 12, 4.5, 0.55, 0.96, 0.98, 0.06, 0.72, 0.76);
  const fireTrucks = buildFleet(FIRE_COUNT, 10, 4, 0.72, 0.96, 0.96, 0.06, 1.38, 1.42);
  const vans = buildFleet(VAN_COUNT, 8.5, 3.5, 0.65, 0.96, 0.96, 0.08, 0.96, 1.0, vanBodies, VAN_PALETTE);
  const buses = buildFleet(BUS_COUNT, 7.5, 3.5, 0.75, 0.96, 0.95, 0.08, 1.44, 1.48, busBodies, BUS_PALETTE);

  const peds = [];
  const pedNextSlot = new Array(PED_ARCHETYPE_COUNT).fill(0);
  let pendingPair = null;
  for (let i = 0; i < PED_COUNT; i += 1) {
    const archetype = i % PED_ARCHETYPE_COUNT;
    const slot = pedNextSlot[archetype];
    pedNextSlot[archetype] += 1;
    const archMeshes = pedArchetypes[archetype];

    let path;
    let direction;
    let maxPedOffset;
    let laneOffset;
    let dist;
    let speed;
    let partnerIdx = -1;

    if (pendingPair) {
      path = pendingPair.path;
      direction = pendingPair.direction;
      maxPedOffset = pendingPair.maxPedOffset;
      laneOffset = pendingPair.laneOffset;
      dist = pendingPair.dist;
      speed = pendingPair.speed;
      partnerIdx = pendingPair.partnerIdx;
      pendingPair = null;
    } else {
      path = walkPaths[i % walkPaths.length];
      direction = rng() > 0.5 ? 1 : -1;
      maxPedOffset = path.width ? Math.min(0.92, Math.max(0.38, path.width * 0.46)) : 0.56;
      const wrapLen = path.open ? path.totalLen * 2 : path.totalLen;
      dist = rng() * wrapLen;
      speed = 2.0 + rng() * 1.4;
      const sharedLane = (rng() * 2 - 1) * maxPedOffset * 0.94;

      // Pair roughly 26 percent of pedestrians into side-by-side walking partners
      if (i + 1 < PED_COUNT && rng() < 0.15) {
        const pairSide = rng() > 0.5 ? 1 : -1;
        laneOffset = Math.max(-maxPedOffset, Math.min(maxPedOffset, sharedLane - pairSide * 0.34));
        partnerIdx = i + 1;
        pendingPair = {
          partnerIdx: i,
          path,
          direction,
          maxPedOffset,
          laneOffset: Math.max(-maxPedOffset, Math.min(maxPedOffset, sharedLane + pairSide * 0.34)),
          dist,
          speed,
        };
      } else {
        laneOffset = sharedLane;
      }
    }

    tmpColor.set(PED_UPPER_PALETTE[Math.floor(rng() * PED_UPPER_PALETTE.length)]);
    archMeshes.upper.setColorAt(slot, tmpColor);
    tmpColor.set(PED_LOWER_PALETTE[Math.floor(rng() * PED_LOWER_PALETTE.length)]);
    archMeshes.leftLeg.setColorAt(slot, tmpColor);
    archMeshes.rightLeg.setColorAt(slot, tmpColor);

    const buildX = 0.82 + rng() * 0.4;
    const heightY = 0.82 + rng() * 0.36;
    const buildZ = buildX * (0.92 + rng() * 0.16);
    const phase = rng() * Math.PI * 2;
    peds.push({
      archetype,
      slot,
      path,
      direction,
      laneOffset,
      maxPedOffset,
      partnerIdx,
      dist,
      speed,
      strideFreq: 7.5 + (speed - 2.0) * 1.8 + rng() * 1.0,
      phase,
      stridePhase: phase,
      strideBlend: 1,
      scale: 0.95 + rng() * 0.1,
      heightY,
      buildX,
      buildZ,
      wanderAmp: 0.08 + rng() * 0.14,
      wanderFreq: 0.42 + rng() * 0.58,
      wanderPhase: rng() * Math.PI * 2,
      wanderAmp2: 0.03 + rng() * 0.07,
      wanderFreq2: 1.05 + rng() * 0.85,
      wanderPhase2: rng() * Math.PI * 2,
      avoidOffset: 0,
      state: "walking",
      tripTimer: PED_TRIP_MIN + rng() * PED_TRIP_SPAN,
      doorway: null,
      portalT: 0,
      portalStartX: 0,
      portalStartY: 0,
      portalStartZ: 0,
      x: 0,
      z: 0,
      active: false,
    });
  }
  for (let a = 0; a < PED_ARCHETYPE_COUNT; a += 1) {
    const archMeshes = pedArchetypes[a];
    if (archMeshes.upper.instanceColor) archMeshes.upper.instanceColor.needsUpdate = true;
    if (archMeshes.leftLeg.instanceColor) archMeshes.leftLeg.instanceColor.needsUpdate = true;
    if (archMeshes.rightLeg.instanceColor) archMeshes.rightLeg.instanceColor.needsUpdate = true;
  }

  const droplets = [];
  for (let i = 0; i < FOUNTAIN_DROP_COUNT; i += 1) {
    droplets.push({
      angle: (i / FOUNTAIN_DROP_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.2,
      phase: rng(),
      speed: (0.58 + rng() * 0.22) * 1.15,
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
      angularSpeed: (0.1 + rng() * 0.14) * 1.8 * (flock % 2 === 0 ? 1 : -1),
      bobPhase: rng() * Math.PI * 2,
      scale: 0.9 + rng() * 0.55,
    });
  }

  // Pre-assign headlight and taillight colors in fixed per-archetype slots
  const headCol = new THREE.Color(HEADLIGHT_COLOR);
  const tailCol = new THREE.Color(TAILLIGHT_COLOR);
  const ferrisWarmCol = new THREE.Color(FERRIS_LIGHT_WARM);
  const ferrisCyanCol = new THREE.Color(FERRIS_LIGHT_CYAN);
  for (let i = 0; i < MOTO_COUNT; i += 1) {
    const base = motoLightBase + i * 2;
    vehicleLights.setColorAt(base, headCol);
    vehicleLights.setColorAt(base + 1, tailCol);
  }
  const fourLightFleets = [
    [sedanLightBase, SEDAN_COUNT],
    [hatchLightBase, HATCH_COUNT],
    [suv7LightBase, SUV7_COUNT],
    [policeLightBase, POLICE_COUNT],
    [fireLightBase, FIRE_COUNT],
    [vanLightBase, VAN_COUNT],
    [busLightBase, BUS_COUNT],
  ];
  for (let f = 0; f < fourLightFleets.length; f += 1) {
    const [offset, count] = fourLightFleets[f];
    for (let i = 0; i < count; i += 1) {
      const base = offset + i * 4;
      vehicleLights.setColorAt(base, headCol);
      vehicleLights.setColorAt(base + 1, headCol);
      vehicleLights.setColorAt(base + 2, tailCol);
      vehicleLights.setColorAt(base + 3, tailCol);
    }
  }
  if (vehicleLights.instanceColor) vehicleLights.instanceColor.needsUpdate = true;

  // Reusable math temporaries
  const dummy = new THREE.Object3D();
  const sample = { x: 0, y: 0, z: 0, tx: 0, tz: 1, rx: 1, rz: 0 };

  let growth = 1;
  let nightTarget = 0;
  let nightLevel = 0;
  let simTime = 0;
  let heliAngle = rng() * Math.PI * 2;
  let metroPhase = 0.25;
  let ferrisAngle = 0;
  let activeMotos = MOTO_COUNT;
  let activeSedans = SEDAN_COUNT;
  let activeHatchbacks = HATCH_COUNT;
  let activeSuvs7 = SUV7_COUNT;
  let activePolice = POLICE_COUNT;
  let activeFire = FIRE_COUNT;
  let activeVans = VAN_COUNT;
  let activeBuses = BUS_COUNT;
  let activePeds = PED_COUNT;
  let activeDrops = fountain ? FOUNTAIN_DROP_COUNT : 0;
  let activeLamps = lamps.length;
  let activeTrafficLights = trafficLights.length;
  let activeBeacons = beacons.length;
  let activeHvacFans = hvacFans.length;
  let metroActive = Boolean(metroLoop);
  let ferrisActive = Boolean(ferris);

  /**
   * Hide one instance matrix cleanly by setting scale to zero.
   *
   * Parameters
   * ----------
   * mesh
   *     Target InstancedMesh.
   * index
   *     Instance slot index to hide.
   */
  function hideInstance(mesh, index) {
    dummy.position.set(0, -10, 0);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  /**
   * Place static streetlamp glow globes and asphalt light-pools for active lamps.
   */
  function syncLampMatrices() {
    const maxLampR = 48;
    const isLampUnlocked = (lp) => {
      if (growth <= 0.14) return false;
      const rNorm = Math.min(1, Math.hypot(lp.x, lp.z) / maxLampR);
      const ring = rNorm < 0.25 ? 0 : (rNorm < 0.5 ? 1 : (rNorm < 0.75 ? 2 : 3));
      const thresholds = [0.20, 0.38, 0.56, 0.74];
      return growth >= thresholds[ring];
    };
    if (lampMesh) {
      for (let i = 0; i < lamps.length; i += 1) {
        const lp = lamps[i];
        if (!isLampUnlocked(lp)) {
          hideInstance(lampMesh, i);
          continue;
        }
        dummy.position.set(lp.x, lp.y, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lampMesh.setMatrixAt(i, dummy.matrix);
      }
      lampMesh.count = activeLamps > 0 ? lamps.length : 0;
      lampMesh.instanceMatrix.needsUpdate = true;
    }
    if (lampPoolMesh) {
      for (let i = 0; i < lamps.length; i += 1) {
        const lp = lamps[i];
        if (!isLampUnlocked(lp)) {
          hideInstance(lampPoolMesh, i);
          continue;
        }
        dummy.position.set(lp.x, 0.15, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lampPoolMesh.setMatrixAt(i, dummy.matrix);
      }
      lampPoolMesh.count = activeLamps > 0 ? lamps.length : 0;
      lampPoolMesh.instanceMatrix.needsUpdate = true;
      lampPoolMesh.visible = activeLamps > 0 && nightLevel > 0.02;
    }
  }

  /**
   * Update emissive intensities for headlights, taillights, lamps, metro, and Ferris wheel.
   */
  function syncEmissives() {
    const n = nightLevel;
    const lightGain = 0.78 + n * 1.18;
    vehicleLightMat.color.setRGB(lightGain, lightGain, lightGain);
    if (lampMat) {
      lampMat.emissiveIntensity = 0.2 + n * 1.9;
    }
    if (lampPoolMat && lampPoolMesh) {
      lampPoolMat.opacity = n * 0.44;
      lampPoolMesh.visible = activeLamps > 0 && n > 0.02;
    }
    if (beaconMat) {
      const beaconGain = 0.85 + n * 0.75;
      beaconMat.color.setRGB(beaconGain, 0.16 * beaconGain, 0.16 * beaconGain);
    }
    if (metroWindowMat) {
      const metroGain = 0.78 + n * 0.92;
      metroWindowMat.color.setRGB(
        metroGain * 1.0,
        metroGain * 0.89,
        metroGain * 0.65,
      );
    }
    if (ferrisGondolaMat) {
      ferrisGondolaMat.emissiveIntensity = 0.16 + n * 0.85;
    }
  }

  /**
   * Count how many agents in a list are unlocked at the current city growth.
   *
   * Parameters
   * ----------
   * list
   *     Array of vehicle or pedestrian state descriptors.
   * pathField
   *     Property name storing the path descriptor ("loop" or "path").
   *
   * Returns
   * -------
   * count
   *     Number of agents with unlock scale strictly greater than zero.
   */
  function countUnlocked(list, pathField) {
    if (growth <= 0) return 0;
    let total = 0;
    for (let i = 0; i < list.length; i += 1) {
      if (computeUnlockScale(growth, list[i][pathField].unlockGrowth) > 0) {
        total += 1;
      }
    }
    return total;
  }

  /**
   * Set the city growth progress controlling entity population and road gating.
   *
   * Parameters
   * ----------
   * t
   *     Normalized growth value from 0 (forest) to 1 (full city).
   */
  function setGrowth(t) {
    growth = clamp01(t);

    activeMotos = countUnlocked(motos, "loop");
    activeSedans = countUnlocked(sedans, "loop");
    activeHatchbacks = countUnlocked(hatchbacks, "loop");
    activeSuvs7 = countUnlocked(suvs7, "loop");
    activePolice = countUnlocked(police, "loop");
    activeFire = countUnlocked(fireTrucks, "loop");
    activeVans = countUnlocked(vans, "loop");
    activeBuses = countUnlocked(buses, "loop");
    activePeds = countUnlocked(peds, "path");

    const propStart = 0.20;
    if (growth <= propStart) {
      activeDrops = 0;
      activeLamps = 0;
      activeTrafficLights = 0;
      activeBeacons = 0;
      activeHvacFans = 0;
    } else {
      const u = (growth - propStart) / (1 - propStart);
      activeDrops = fountain
        ? Math.round(FOUNTAIN_DROP_COUNT * Math.min(1, Math.max(0, (u - 0.05) / 0.45)))
        : 0;
      activeLamps = Math.round(lamps.length * Math.min(1, Math.max(0, u / 0.72)));
      activeTrafficLights = Math.round(trafficLights.length * Math.min(1, Math.max(0, u / 0.75)));
      activeBeacons = Math.round(beacons.length * Math.min(1, Math.max(0, (u - 0.18) / 0.6)));
      activeHvacFans = Math.round(hvacFans.length * Math.min(1, Math.max(0, (u - 0.15) / 0.65)));
    }

    metroActive = Boolean(metroLoop) && growth > METRO_GROWTH_START;
    ferrisActive = Boolean(ferris) && growth > FERRIS_GROWTH_START;

    const anyRoadVehicle = (
      activeMotos
      + activeSedans
      + activeHatchbacks
      + activeSuvs7
      + activePolice
      + activeFire
      + activeVans
      + activeBuses
    ) > 0;
    const anyEmergency = (activePolice + activeFire) > 0;

    motoBodies.count = activeMotos > 0 ? MOTO_COUNT : 0;
    motoTrims.count = activeMotos > 0 ? MOTO_COUNT : 0;
    sedanBodies.count = activeSedans > 0 ? SEDAN_COUNT : 0;
    sedanCabins.count = activeSedans > 0 ? SEDAN_COUNT : 0;
    hatchBodies.count = activeHatchbacks > 0 ? HATCH_COUNT : 0;
    hatchCabins.count = activeHatchbacks > 0 ? HATCH_COUNT : 0;
    suv7Bodies.count = activeSuvs7 > 0 ? SUV7_COUNT : 0;
    suv7Cabins.count = activeSuvs7 > 0 ? SUV7_COUNT : 0;
    policeBodies.count = activePolice > 0 ? POLICE_COUNT : 0;
    fireBodies.count = activeFire > 0 ? FIRE_COUNT : 0;
    busBodies.count = activeBuses > 0 ? BUS_COUNT : 0;
    busGlass.count = activeBuses > 0 ? BUS_COUNT : 0;
    vanBodies.count = activeVans > 0 ? VAN_COUNT : 0;
    vanCabins.count = activeVans > 0 ? VAN_COUNT : 0;
    vehicleLights.count = (anyRoadVehicle || metroActive) ? totalLightSlots : 0;
    if (vehicleLights.count > 0) {
      for (let k = 0; k < metroLightBase; k += 1) {
        hideInstance(vehicleLights, k);
      }
      vehicleLights.instanceMatrix.needsUpdate = true;
    }
    emergencyLights.count = anyEmergency ? totalEmergencySlots : 0;
    for (let a = 0; a < PED_ARCHETYPE_COUNT; a += 1) {
      const archMeshes = pedArchetypes[a];
      const count = activePeds > 0 ? archMeshes.capacity : 0;
      archMeshes.upper.count = count;
      archMeshes.detail.count = count;
      archMeshes.leftLeg.count = count;
      archMeshes.rightLeg.count = count;
    }
    if (fountainMesh) fountainMesh.count = activeDrops;
    if (trafficLightMesh) {
      trafficLightMesh.count = activeTrafficLights + (ferrisActive ? FERRIS_RIM_LIGHT_COUNT : 0);
    }
    if (beaconMesh) beaconMesh.count = activeBeacons;
    if (hvacFanMesh) hvacFanMesh.count = activeHvacFans;
    if (metroBodies && metroWindows) {
      metroBodies.visible = metroActive;
      metroWindows.visible = metroActive;
      metroBodies.count = metroActive ? METRO_CAR_COUNT : 0;
      metroWindows.count = metroActive ? METRO_CAR_COUNT : 0;
    }
    if (ferrisGroup) {
      ferrisGroup.visible = ferrisActive;
    }
    heliGroup.visible = growth > HELI_GROWTH_START;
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
   *     When true, scales motion gracefully to 0.2x instead of stopping.
   */
  const dirtyVehicleColorMeshes = new Set();
  const pedColorDirty = new Array(PED_ARCHETYPE_COUNT).fill(false);

  /**
   * Respawn an entryExit vehicle at a city-edge portal with a fresh body color.
   *
   * Parameters
   * ----------
   * vehicle
   *     Vehicle agent descriptor reaching the outer edge of an entryExit route.
   */
  function respawnEntryExitVehicle(vehicle) {
    let targetLoop = vehicle.loop;
    let targetLoopIndex = vehicle.loopIndex;
    if (entryExitLoops.length > 0) {
      const unlocked = [];
      for (let i = 0; i < entryExitLoops.length; i += 1) {
        if (computeUnlockScale(growth, entryExitLoops[i].loop.unlockGrowth) > 0) {
          unlocked.push(entryExitLoops[i]);
        }
      }
      const pool = unlocked.length > 0 ? unlocked : entryExitLoops;
      const pick = pool[Math.floor(rng() * pool.length)];
      targetLoop = pick.loop;
      targetLoopIndex = pick.loopIndex;
    }

    const direction = rng() > 0.5 ? 1 : -1;
    const maxLane = Math.min(0.65, (targetLoop.width ?? 4.2) * 0.24);
    const minLane = Math.min(maxLane, 0.14);

    vehicle.loop = targetLoop;
    vehicle.loopIndex = targetLoopIndex;
    vehicle.direction = direction;
    vehicle.laneKey = targetLoopIndex * 2 + (direction >= 0 ? 0 : 1);
    vehicle.offset = Math.max(minLane, Math.min(maxLane, vehicle.offset));
    vehicle.dist = direction >= 0 ? 0 : targetLoop.totalLen;
    vehicle.progress = 0;
    vehicle.speedFactor = 1;
    vehicle.edgeScale = 0;

    if (vehicle.bodyMesh && vehicle.palette && vehicle.palette.length > 0) {
      tmpColor.set(vehicle.palette[Math.floor(rng() * vehicle.palette.length)]);
      vehicle.bodyMesh.setColorAt(vehicle.meshSlot, tmpColor);
      dirtyVehicleColorMeshes.add(vehicle.bodyMesh);
    }
  }

  /**
   * Advance road vehicle headway, intersection yielding, and city entry/exit motion.
   *
   * Parameters
   * ----------
   * subDt
   *     Sub-step real delta time in seconds.
   * subStep
   *     Motion-scaled sub-step delta time in seconds.
   */
  function stepVehicles(subDt, subStep) {
    for (let li = 0; li < laneGroups.length; li += 1) {
      laneGroups[li].length = 0;
    }
    vehicleGrid.clear();

    for (let i = 0; i < allVehicles.length; i += 1) {
      const v = allVehicles[i];
      const gateScale = computeUnlockScale(growth, v.loop.unlockGrowth);
      v.gateScale = gateScale;
      if (gateScale <= 0) {
        v.active = false;
        continue;
      }
      v.active = true;
      const isPortal = v.loop.open && v.loop.entryExit;
      const wrap = v.loop.open && !isPortal ? v.loop.totalLen * 2 : v.loop.totalLen;
      v.progress = v.direction >= 0
        ? v.dist
        : (isPortal ? (v.loop.totalLen - v.dist) : ((wrap - v.dist) % wrap));
      if (v.progress < 0) v.progress += wrap;
      laneGroups[v.laneKey].push(v);
      vehicleGrid.insert(v.x, v.z, v.radius * v.sz * gateScale, i);
    }

    for (let li = 0; li < laneGroups.length; li += 1) {
      const lane = laneGroups[li];
      const count = lane.length;
      if (count === 0) continue;

      if (count > 1) {
        lane.sort((a, b) => a.progress - b.progress);
      }

      const loop = lane[0].loop;
      const isPortal = loop.open && loop.entryExit;
      const wrap = loop.open && !isPortal ? loop.totalLen * 2 : loop.totalLen;

      for (let k = 0; k < count; k += 1) {
        const v = lane[k];
        const selfHalf = v.halfLen * v.sz * v.gateScale;
        const selfR = v.radius * v.sz * v.gateScale;
        let laneFactor = 1;
        let maxAdv = Infinity;

        if (count > 1) {
          const ahead = lane[(k + 1) % count];
          const isWrapPair = isPortal && k === count - 1;
          if (!isWrapPair) {
            const aheadHalf = ahead.halfLen * ahead.sz * ahead.gateScale;
            const minHeadway = selfHalf + aheadHalf + VEHICLE_HEADWAY_GAP;
            let gap = ahead.progress - v.progress;
            if (gap < 0) gap += wrap;
            if (gap <= minHeadway) {
              laneFactor = 0;
              maxAdv = 0;
            } else {
              maxAdv = gap - minHeadway;
              if (gap < minHeadway + VEHICLE_BRAKE_ZONE) {
                laneFactor = clamp01((gap - minHeadway) / VEHICLE_BRAKE_ZONE);
              }
            }
          }
        }

        let crossFactor = 1;
        const lookAhead = selfHalf + 2.2;
        const qx = v.x + v.tx * lookAhead;
        const qz = v.z + v.tz * lookAhead;
        const qRadius = lookAhead + selfR + 2.0;

        vehicleGrid.query(qx, qz, qRadius, (otherIdx) => {
          const other = allVehicles[otherIdx];
          if (other === v || !other.active) return false;
          if (other.loopIndex === v.loopIndex && other.direction === v.direction) return false;
          const align = Math.abs(v.tx * other.tx + v.tz * other.tz);
          if (other.loopIndex === v.loopIndex && align >= 0.72) return false;
          if (align >= 0.72) return false;

          const dx = other.x - v.x;
          const dz = other.z - v.z;
          const forwardProj = dx * v.tx + dz * v.tz;
          if (forwardProj < -0.25) return false;

          const dist = Math.hypot(dx, dz);
          const otherR = other.radius * other.sz * other.gateScale;
          const safeCross = selfHalf + otherR + VEHICLE_CROSS_CLEARANCE;
          if (dist < safeCross) {
            const otherForwardProj = (-dx) * other.tx + (-dz) * other.tz;
            const shouldYield = otherForwardProj < forwardProj - 0.15
              || (Math.abs(otherForwardProj - forwardProj) <= 0.15 && other.id < v.id);
            if (shouldYield) {
              const f = clamp01((dist - (selfHalf + otherR + 0.35)) / Math.max(0.5, VEHICLE_CROSS_CLEARANCE - 0.35));
              if (f < crossFactor) crossFactor = f;
              if (crossFactor <= 0.02) return true;
            }
          }
          return false;
        });

        const targetFactor = Math.min(laneFactor, crossFactor);
        if (laneFactor <= 0.01) {
          v.speedFactor = 0;
        } else {
          const damp = Math.min(1, subDt * 6.5);
          v.speedFactor += (targetFactor - v.speedFactor) * damp;
        }

        const desiredAdv = v.speed * v.speedFactor * subStep;
        const adv = Math.min(desiredAdv, maxAdv);
        if (adv > 0) {
          const nextDist = v.dist + adv * v.direction;
          if (isPortal) {
            if ((v.direction >= 0 && nextDist >= v.loop.totalLen) || (v.direction < 0 && nextDist <= 0)) {
              respawnEntryExitVehicle(v);
            } else {
              v.dist = Math.max(0, Math.min(v.loop.totalLen, nextDist));
            }
          } else {
            v.dist = nextDist % wrap;
            if (v.dist < 0) v.dist += wrap;
          }
        }

        sampleLoop(v.loop, v.dist, v.direction, sample);
        v.x = sample.x + sample.rx * v.offset;
        v.y = sample.y;
        v.z = sample.z + sample.rz * v.offset;
        v.tx = sample.tx;
        v.tz = sample.tz;
        v.rx = sample.rx;
        v.rz = sample.rz;
        v.yaw = Math.atan2(sample.tx, sample.tz);
        if (v.loop.open && v.loop.entryExit) {
          const edgeDist = Math.min(v.dist, Math.max(0, v.loop.totalLen - v.dist));
          v.edgeScale = clamp01(edgeDist / VEHICLE_EDGE_FADE_DIST);
        } else {
          v.edgeScale = 1;
        }
      }
    }

    // Refresh spatial hash with live post-step vehicle positions for pedestrians
    vehicleGrid.clear();
    for (let i = 0; i < allVehicles.length; i += 1) {
      const v = allVehicles[i];
      if (!v.active) continue;
      vehicleGrid.insert(v.x, v.z, v.radius * v.sz * v.gateScale, i);
    }
  }

  /**
   * Find the nearest unlocked doorway within search radius of a pedestrian.
   *
   * Parameters
   * ----------
   * px
   *     Pedestrian world X coordinate.
   * pz
   *     Pedestrian world Z coordinate.
   * path
   *     Pedestrian's current sidewalk path descriptor.
   *
   * Returns
   * -------
   * doorway
   *     Nearest matching doorway descriptor or null.
   */
  function findNearbyDoorway(px, pz, path) {
    if (doorways.length === 0) return null;
    const maxSq = DOORWAY_SEARCH_RADIUS * DOORWAY_SEARCH_RADIUS;
    let best = null;
    let bestSq = maxSq;
    for (let i = 0; i < doorways.length; i += 1) {
      const d = doorways[i];
      if (computeUnlockScale(growth, d.unlockGrowth) <= 0) continue;
      const dx = d.x - px;
      const dz = d.z - pz;
      const distSq = dx * dx + dz * dz;
      const scoreSq = d.path === path ? distSq : distSq * 1.25;
      if (distSq <= maxSq && scoreSq < bestSq) {
        bestSq = scoreSq;
        best = d;
      }
    }
    return best;
  }

  /**
   * Re-initialize a pedestrian emerging from a building doorway as a new person.
   *
   * Parameters
   * ----------
   * ped
   *     Pedestrian agent state descriptor.
   * doorway
   *     Target doorway descriptor where the pedestrian emerges.
   */
  function respawnPedestrianAtDoorway(ped, doorway) {
    const archMeshes = pedArchetypes[ped.archetype];
    tmpColor.set(PED_UPPER_PALETTE[Math.floor(rng() * PED_UPPER_PALETTE.length)]);
    archMeshes.upper.setColorAt(ped.slot, tmpColor);
    tmpColor.set(PED_LOWER_PALETTE[Math.floor(rng() * PED_LOWER_PALETTE.length)]);
    archMeshes.leftLeg.setColorAt(ped.slot, tmpColor);
    archMeshes.rightLeg.setColorAt(ped.slot, tmpColor);
    pedColorDirty[ped.archetype] = true;

    const buildX = 0.82 + rng() * 0.4;
    ped.buildX = buildX;
    ped.heightY = 0.82 + rng() * 0.36;
    ped.buildZ = buildX * (0.92 + rng() * 0.16);
    ped.scale = 0.95 + rng() * 0.1;

    ped.speed = 2.0 + rng() * 1.4;
    ped.strideFreq = 7.5 + (ped.speed - 2.0) * 1.8 + rng() * 1.0;
    ped.direction = rng() > 0.5 ? 1 : -1;
    if (doorway.path) {
      ped.path = doorway.path;
      ped.dist = doorway.dist;
      ped.maxPedOffset = doorway.path.width
        ? Math.min(0.92, Math.max(0.38, doorway.path.width * 0.46))
        : 0.56;
    }
    ped.laneOffset = (rng() * 2 - 1) * ped.maxPedOffset * 0.94;
    ped.partnerIdx = -1;
    ped.avoidOffset = 0;
    ped.strideBlend = 1;
    ped.doorway = doorway;
    ped.state = "exiting";
    ped.portalT = 0;
  }

  /**
   * Advance pedestrian walking, avoidance, vehicle yielding, and doorway lifecycle.
   *
   * Parameters
   * ----------
   * subDt
   *     Sub-step real delta time in seconds.
   * subStep
   *     Motion-scaled sub-step delta time in seconds.
   * timeRef
   *     Elapsed animation clock reference in seconds.
   * writeMatrices
   *     When true, writes final poses to pedestrian InstancedMeshes.
   */
  function stepPedestrians(subDt, subStep, timeRef, writeMatrices) {
    if (activePeds <= 0) return;

    const pedOutPos = { x: 0, z: 0 };
    const pedBlendRate = Math.min(1, subDt * 7.5);
    const pedAvoidRate = Math.min(1, subDt * 6.0);
    const hasBuildings = normalizedBuildings.length > 0;
    const pedQueryRadius = PED_VEHICLE_YIELD_DIST + 1.6;
    const hasDoorways = doorways.length > 0;

    pedGrid.clear();
    for (let i = 0; i < PED_COUNT; i += 1) {
      const p = peds[i];
      if (p.active) {
        pedGrid.insert(p.x, p.z, 0.25, i);
      }
    }

    for (let i = 0; i < PED_COUNT; i += 1) {
      const ped = peds[i];
      const archMeshes = pedArchetypes[ped.archetype];
      const slot = ped.slot;
      const gateScale = computeUnlockScale(growth, ped.path.unlockGrowth);
      if (gateScale <= 0) {
        ped.active = false;
        if (writeMatrices) {
          hideInstance(archMeshes.upper, slot);
          hideInstance(archMeshes.detail, slot);
          hideInstance(archMeshes.leftLeg, slot);
          hideInstance(archMeshes.rightLeg, slot);
        }
        continue;
      }

      if (ped.state === "inside") {
        ped.portalT -= subStep;
        ped.active = false;
        if (ped.portalT <= 0) {
          if (hasDoorways) {
            const unlocked = [];
            for (let dIdx = 0; dIdx < doorways.length; dIdx += 1) {
              if (computeUnlockScale(growth, doorways[dIdx].unlockGrowth) > 0) {
                unlocked.push(doorways[dIdx]);
              }
            }
            const pool = unlocked.length > 0 ? unlocked : doorways;
            const targetDoor = pool[Math.floor(rng() * pool.length)];
            respawnPedestrianAtDoorway(ped, targetDoor);
          } else {
            ped.state = "walking";
            ped.tripTimer = PED_TRIP_MIN + rng() * PED_TRIP_SPAN;
            ped.portalT = 0;
          }
        }
        if (writeMatrices && ped.state === "inside") {
          hideInstance(archMeshes.upper, slot);
          hideInstance(archMeshes.detail, slot);
          hideInstance(archMeshes.leftLeg, slot);
          hideInstance(archMeshes.rightLeg, slot);
        }
        continue;
      }

      if (ped.state === "entering" || ped.state === "exiting") {
        const d = ped.doorway;
        if (!d) {
          ped.state = "walking";
          ped.tripTimer = PED_TRIP_MIN + rng() * PED_TRIP_SPAN;
        } else {
          ped.portalT += subStep / PED_PORTAL_DURATION;
          if (ped.portalT >= 1) {
            if (ped.state === "entering") {
              ped.state = "inside";
              ped.portalT = PED_INSIDE_MIN + rng() * PED_INSIDE_SPAN;
              ped.active = false;
              if (writeMatrices) {
                hideInstance(archMeshes.upper, slot);
                hideInstance(archMeshes.detail, slot);
                hideInstance(archMeshes.leftLeg, slot);
                hideInstance(archMeshes.rightLeg, slot);
              }
              continue;
            }
            ped.state = "walking";
            ped.tripTimer = PED_TRIP_MIN + rng() * PED_TRIP_SPAN;
            ped.portalT = 0;
            ped.doorway = null;
          } else {
            const t = clamp01(ped.portalT);
            const isEntering = ped.state === "entering";
            const startX = isEntering ? ped.portalStartX : d.entryX;
            const startZ = isEntering ? ped.portalStartZ : d.entryZ;
            const startY = isEntering ? ped.portalStartY : d.y;
            const endX = isEntering ? d.entryX : d.x;
            const endZ = isEntering ? d.entryZ : d.z;
            const endY = d.y;
            const px = startX + (endX - startX) * t;
            const py = startY + (endY - startY) * t;
            const pz = startZ + (endZ - startZ) * t;
            const portalScale = isEntering ? (1 - t) : t;
            ped.stridePhase += ped.strideFreq * subStep;
            ped.x = px;
            ped.z = pz;
            ped.active = false;

            if (writeMatrices) {
              const sinStride = Math.sin(ped.stridePhase);
              const bob = Math.abs(sinStride) * PED_STRIDE_BOB_M * gateScale * portalScale;
              const legSwing = sinStride * PED_LEG_SWING_RAD;
              const torsoTwist = sinStride * PED_TORSO_TWIST_RAD;
              const shoulderSway = sinStride * PED_SHOULDER_SWAY_RAD;
              const yaw = Math.atan2(endX - startX, endZ - startZ);
              const ps = ped.scale * gateScale * portalScale;
              const sx = ps * ped.buildX;
              const sy = ps * ped.heightY;
              const sz = ps * ped.buildZ;
              const hipY = py + (PED_HIP_Y * sy) + bob * 0.45;

              pedDummy.position.set(px, py + bob, pz);
              pedDummy.rotation.set(0.055, yaw + torsoTwist, shoulderSway);
              pedDummy.scale.set(sx, sy, sz);
              pedDummy.updateMatrix();
              archMeshes.upper.setMatrixAt(slot, pedDummy.matrix);
              archMeshes.detail.setMatrixAt(slot, pedDummy.matrix);

              pedDummy.position.set(px, hipY, pz);
              pedDummy.rotation.set(legSwing, yaw, 0);
              pedDummy.scale.set(sx, sy, sz);
              pedDummy.updateMatrix();
              archMeshes.leftLeg.setMatrixAt(slot, pedDummy.matrix);

              pedDummy.position.set(px, hipY, pz);
              pedDummy.rotation.set(-legSwing, yaw, 0);
              pedDummy.scale.set(sx, sy, sz);
              pedDummy.updateMatrix();
              archMeshes.rightLeg.setMatrixAt(slot, pedDummy.matrix);
            }
            continue;
          }
        }
      }

      // Sample current position to check proximity to live vehicles and nearby pedestrians
      sampleLoop(ped.path, ped.dist, ped.direction, sample);
      const wander = Math.sin(timeRef * ped.wanderFreq + ped.wanderPhase) * ped.wanderAmp
        + Math.sin(timeRef * ped.wanderFreq2 + ped.wanderPhase2) * ped.wanderAmp2;
      const preLat = Math.max(-ped.maxPedOffset, Math.min(ped.maxPedOffset, ped.laneOffset + wander + ped.avoidOffset));
      let checkX = sample.x + sample.rx * preLat;
      let checkZ = sample.z + sample.rz * preLat;
      if (hasBuildings) {
        pushOutOfBuildingBoxes(checkX, checkZ, normalizedBuildings, PED_BUILDING_MARGIN, pedOutPos);
        checkX = pedOutPos.x;
        checkZ = pedOutPos.z;
      }

      // Cross-path 2D separation combining forward overtaking and isotropic close-range spread
      let avoidAccum = 0;
      let avoidWeight = 0;
      pedGrid.query(checkX, checkZ, 1.35, (otherIdx) => {
        if (otherIdx === i || otherIdx === ped.partnerIdx) return false;
        const other = peds[otherIdx];
        if (!other.active) return false;
        const dx = other.x - checkX;
        const dz = other.z - checkZ;
        const distSq = dx * dx + dz * dz;
        const forward = dx * sample.tx + dz * sample.tz;
        const lateral = dx * sample.rx + dz * sample.rz;

        const inForwardCone = forward > 0 && forward < 1.35 && Math.abs(lateral) < 0.54;
        const inCloseRange = distSq < 0.64 * 0.64;
        if (!inForwardCone && !inCloseRange) return false;

        let urgency = 0;
        if (inForwardCone) {
          urgency = Math.max(urgency, 1 - forward / 1.35);
        }
        if (inCloseRange) {
          const dist = Math.sqrt(distSq);
          urgency = Math.max(urgency, (1 - dist / 0.64) * 1.15);
        }
        const pushSign = lateral > 0.02
          ? -1
          : lateral < -0.02
            ? 1
            : (ped.laneOffset <= 0 ? 1 : -1);
        let chosenSign = pushSign;
        const desired = ped.laneOffset + pushSign * 0.56 * urgency;
        if (desired > ped.maxPedOffset) chosenSign = -1;
        else if (desired < -ped.maxPedOffset) chosenSign = 1;
        const stepMag = 0.36 + 0.3 * urgency;
        avoidAccum += chosenSign * stepMag * urgency;
        avoidWeight += urgency;
        return false;
      });
      const avoidTarget = avoidWeight > 0 ? avoidAccum / avoidWeight : 0;
      ped.avoidOffset += (avoidTarget - ped.avoidOffset) * pedAvoidRate;

      const nearVehicle = vehicleGrid.query(checkX, checkZ, pedQueryRadius, (vIdx) => {
        const v = allVehicles[vIdx];
        if (!v.active) return false;
        const vr = v.radius * v.sz * v.gateScale;
        const yieldThreshold = Math.max(PED_VEHICLE_YIELD_DIST, vr * 0.72 + 0.24);
        const dx = v.x - checkX;
        const dz = v.z - checkZ;
        return (dx * dx + dz * dz) < (yieldThreshold * yieldThreshold);
      });

      const blendTarget = nearVehicle ? 0 : 1;
      ped.strideBlend += (blendTarget - ped.strideBlend) * pedBlendRate;
      const strideAmt = clamp01(ped.strideBlend);

      const pedWrap = ped.path.open ? ped.path.totalLen * 2 : ped.path.totalLen;
      if (strideAmt > 0.005) {
        ped.dist = (ped.dist + ped.speed * subStep * ped.direction * strideAmt) % pedWrap;
        if (ped.dist < 0) ped.dist += pedWrap;
      }
      ped.stridePhase += ped.strideFreq * subStep * strideAmt;

      sampleLoop(ped.path, ped.dist, ped.direction, sample);

      const sinStride = Math.sin(ped.stridePhase);
      const bob = Math.abs(sinStride) * PED_STRIDE_BOB_M * gateScale * strideAmt;
      const sway = sinStride * 0.03 * strideAmt;
      const legSwing = sinStride * PED_LEG_SWING_RAD * strideAmt;
      const torsoTwist = sinStride * PED_TORSO_TWIST_RAD * strideAmt;
      const shoulderSway = sinStride * PED_SHOULDER_SWAY_RAD * strideAmt;
      const leanX = 0.055 * strideAmt;

      const weave = Math.sin(timeRef * ped.wanderFreq + ped.wanderPhase) * ped.wanderAmp
        + Math.sin(timeRef * ped.wanderFreq2 + ped.wanderPhase2) * ped.wanderAmp2;
      const rawLat = ped.laneOffset + weave + ped.avoidOffset;
      const clampedLat = Math.max(-ped.maxPedOffset, Math.min(ped.maxPedOffset, rawLat)) + sway;
      const rawPx = sample.x + sample.rx * clampedLat;
      const rawPz = sample.z + sample.rz * clampedLat;
      let px = rawPx;
      let pz = rawPz;
      if (hasBuildings) {
        pushOutOfBuildingBoxes(px, pz, normalizedBuildings, PED_BUILDING_MARGIN, pedOutPos);
        px = pedOutPos.x;
        pz = pedOutPos.z;
        if (Math.hypot(px - rawPx, pz - rawPz) > 0.015) {
          ped.laneOffset *= (1 - Math.min(0.25, subDt * 1.8));
        }
      }
      ped.x = px;
      ped.z = pz;
      ped.active = true;

      if (hasDoorways) {
        ped.tripTimer -= subStep;
        if (ped.tripTimer <= 0) {
          const nearby = findNearbyDoorway(px, pz, ped.path);
          if (nearby) {
            ped.doorway = nearby;
            ped.portalStartX = px;
            ped.portalStartY = sample.y;
            ped.portalStartZ = pz;
            ped.state = "entering";
            ped.portalT = 0;
            ped.active = false;
          }
        }
      }

      if (writeMatrices) {
        const yaw = Math.atan2(sample.tx, sample.tz);
        const ps = ped.scale * gateScale;
        const sx = ps * ped.buildX;
        const sy = ps * ped.heightY;
        const sz = ps * ped.buildZ;
        const hipY = sample.y + (PED_HIP_Y * sy) + bob * 0.45;

        pedDummy.position.set(px, sample.y + bob, pz);
        pedDummy.rotation.set(leanX, yaw + torsoTwist, shoulderSway);
        pedDummy.scale.set(sx, sy, sz);
        pedDummy.updateMatrix();
        archMeshes.upper.setMatrixAt(slot, pedDummy.matrix);
        archMeshes.detail.setMatrixAt(slot, pedDummy.matrix);

        pedDummy.position.set(px, hipY, pz);
        pedDummy.rotation.set(legSwing, yaw, 0);
        pedDummy.scale.set(sx, sy, sz);
        pedDummy.updateMatrix();
        archMeshes.leftLeg.setMatrixAt(slot, pedDummy.matrix);

        pedDummy.position.set(px, hipY, pz);
        pedDummy.rotation.set(-legSwing, yaw, 0);
        pedDummy.scale.set(sx, sy, sz);
        pedDummy.updateMatrix();
        archMeshes.rightLeg.setMatrixAt(slot, pedDummy.matrix);
      }
    }

    if (writeMatrices) {
      for (let a = 0; a < PED_ARCHETYPE_COUNT; a += 1) {
        const archMeshes = pedArchetypes[a];
        archMeshes.upper.instanceMatrix.needsUpdate = true;
        archMeshes.detail.instanceMatrix.needsUpdate = true;
        archMeshes.leftLeg.instanceMatrix.needsUpdate = true;
        archMeshes.rightLeg.instanceMatrix.needsUpdate = true;
        if (pedColorDirty[a]) {
          if (archMeshes.upper.instanceColor) archMeshes.upper.instanceColor.needsUpdate = true;
          if (archMeshes.leftLeg.instanceColor) archMeshes.leftLeg.instanceColor.needsUpdate = true;
          if (archMeshes.rightLeg.instanceColor) archMeshes.rightLeg.instanceColor.needsUpdate = true;
          pedColorDirty[a] = false;
        }
      }
    }
  }

  function update(dt = 0.016, elapsed = 0, reducedMotion = initialReduced) {
    const safeDt = Math.max(0, Math.min(MAX_FRAME_DT, Number(dt) || 0));
    const speedScale = reducedMotion ? 0.2 : 1.0;
    const step = safeDt * speedScale;
    const subSteps = Math.max(1, Math.ceil(safeDt / MAX_SUBSTEP_DT));
    const subDt = safeDt / subSteps;
    const subStep = subDt * speedScale;
    const timeRef = Number.isFinite(Number(elapsed)) && Number(elapsed) > 0 ? Number(elapsed) : (simTime + step);

    // Smooth dusk/night interpolation if drifting
    if (Math.abs(nightLevel - nightTarget) > 0.001) {
      nightLevel += (nightTarget - nightLevel) * Math.min(1, safeDt * 4.5);
      syncEmissives();
    }

    dirtyVehicleColorMeshes.clear();
    for (let s = 0; s < subSteps; s += 1) {
      simTime += subStep;
      stepVehicles(subDt, subStep);
      stepPedestrians(subDt, subStep, timeRef, s === subSteps - 1);
    }

    if (dirtyVehicleColorMeshes.size > 0) {
      for (const mesh of dirtyVehicleColorMeshes) {
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }

    /**
     * Write matrices for a four-light road vehicle archetype from updated poses.
     *
     * Parameters
     * ----------
     * list
     *     Array of vehicle state objects.
     * bodyMesh
     *     Primary vehicle body InstancedMesh.
     * trimMesh
     *     Optional cabin, glass, or trim InstancedMesh matching bodyMesh.
     * lightBase
     *     Starting slot index inside vehicleLights.
     * frontZ
     *     Local forward distance to headlights.
     * rearZ
     *     Local backward distance to taillights.
     * spreadX
     *     Half lateral spacing between paired lamps.
     * lampHeight
     *     Local vertical height of lamps above ground.
     * lampScale
     *     Scale multiplier applied to headlight and taillight lenses.
     * onPose
     *     Optional callback invoked for unlocked emergency vehicles to update beacons.
     */
    function updateFourLightFleet(
      list,
      bodyMesh,
      trimMesh,
      lightBase,
      frontZ,
      rearZ,
      spreadX,
      lampHeight,
      lampScale,
      onPose = null,
    ) {
      for (let i = 0; i < list.length; i += 1) {
        const v = list[i];
        const gateScale = v.gateScale * (v.edgeScale ?? 1);
        const lBase = lightBase + i * 4;
        if (!v.active || gateScale <= 0) {
          hideInstance(bodyMesh, i);
          if (trimMesh) hideInstance(trimMesh, i);
          for (let k = 0; k < 4; k += 1) hideInstance(vehicleLights, lBase + k);
          if (onPose) onPose(i, 0, 0, 0, 0, 1, 1, 0, 0, v, 0);
          continue;
        }

        const px = v.x;
        const py = v.y;
        const pz = v.z;
        const tx = v.tx;
        const tz = v.tz;
        const rx = v.rx;
        const rz = v.rz;
        const yaw = v.yaw;
        const sx = v.sx * gateScale;
        const sy = v.sy * gateScale;
        const sz = v.sz * gateScale;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        bodyMesh.setMatrixAt(i, dummy.matrix);
        if (trimMesh) trimMesh.setMatrixAt(i, dummy.matrix);

        const fDist = frontZ * sz;
        const rDist = rearZ * sz;
        const sDist = spreadX * sx;
        const ly = py + lampHeight * sy;
        const ls = lampScale * gateScale;

        for (let s = 0; s < 2; s += 1) {
          const side = s === 0 ? -1 : 1;
          dummy.position.set(
            px + tx * fDist + rx * (sDist * side),
            ly,
            pz + tz * fDist + rz * (sDist * side),
          );
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(sx * ls, sy * ls, sz * ls);
          dummy.updateMatrix();
          vehicleLights.setMatrixAt(lBase + s, dummy.matrix);
        }

        for (let s = 0; s < 2; s += 1) {
          const side = s === 0 ? -1 : 1;
          dummy.position.set(
            px + tx * rDist + rx * (sDist * side),
            ly,
            pz + tz * rDist + rz * (sDist * side),
          );
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(sx * ls, sy * ls, sz * ls);
          dummy.updateMatrix();
          vehicleLights.setMatrixAt(lBase + 2 + s, dummy.matrix);
        }

        if (onPose) {
          onPose(i, px, py, pz, tx, tz, rx, rz, yaw, v, gateScale);
        }
      }
      bodyMesh.instanceMatrix.needsUpdate = true;
      if (trimMesh) trimMesh.instanceMatrix.needsUpdate = true;
    }

    // 1. Motorcycles and scooters (1 headlight + 1 taillight each)
    if (activeMotos > 0) {
      for (let i = 0; i < MOTO_COUNT; i += 1) {
        const v = motos[i];
        const gateScale = v.gateScale * (v.edgeScale ?? 1);
        const lBase = motoLightBase + i * 2;
        if (!v.active || gateScale <= 0) {
          hideInstance(motoBodies, i);
          hideInstance(motoTrims, i);
          hideInstance(vehicleLights, lBase);
          hideInstance(vehicleLights, lBase + 1);
          continue;
        }
        const px = v.x;
        const py = v.y;
        const pz = v.z;
        const yaw = v.yaw;
        const lean = Math.sin(timeRef * 2.2 + v.phase) * 0.04 * (0.25 + 0.75 * v.speedFactor);
        const sx = v.sx * gateScale;
        const sy = v.sy * gateScale;
        const sz = v.sz * gateScale;

        dummy.position.set(px, py, pz);
        dummy.rotation.set(0, yaw, lean);
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();
        motoBodies.setMatrixAt(i, dummy.matrix);
        motoTrims.setMatrixAt(i, dummy.matrix);

        dummy.position.set(px + v.tx * (0.29 * sz), py + 0.31 * sy, pz + v.tz * (0.29 * sz));
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.85 * sx, 0.9 * sy, 0.85 * sz);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lBase, dummy.matrix);

        dummy.position.set(px - v.tx * (0.27 * sz), py + 0.28 * sy, pz - v.tz * (0.27 * sz));
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(0.8 * sx, 0.85 * sy, 0.8 * sz);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lBase + 1, dummy.matrix);
      }
      motoBodies.instanceMatrix.needsUpdate = true;
      motoTrims.instanceMatrix.needsUpdate = true;
    }

    // 2. Four-seat sedans and coupes
    if (activeSedans > 0) {
      updateFourLightFleet(sedans, sedanBodies, sedanCabins, sedanLightBase, 0.65, -0.65, 0.18, 0.2, 1.0);
    }

    // 3. Five-seat hatchbacks and crossovers
    if (activeHatchbacks > 0) {
      updateFourLightFleet(hatchbacks, hatchBodies, hatchCabins, hatchLightBase, 0.56, -0.56, 0.18, 0.22, 0.98);
    }

    // 4. Seven-seat large SUVs and MPVs
    if (activeSuvs7 > 0) {
      updateFourLightFleet(suvs7, suv7Bodies, suv7Cabins, suv7LightBase, 0.77, -0.77, 0.22, 0.26, 1.12);
    }

    const emergencyGain = 1.45 + nightLevel * 1.15;
    let emergencyDirty = false;

    // 5. Police cruisers with alternating flashing red and blue HDR roof lightbars
    if (activePolice > 0) {
      updateFourLightFleet(
        police,
        policeBodies,
        null,
        policeLightBase,
        0.69,
        -0.69,
        0.19,
        0.22,
        1.05,
        (i, px, py, pz, tx, tz, rx, rz, yaw, v, gateScale) => {
          const eBase = policeEmergencyBase + i * 2;
          if (gateScale <= 0) {
            hideInstance(emergencyLights, eBase);
            hideInstance(emergencyLights, eBase + 1);
            return;
          }
          const flash = ((timeRef * 5.2 + v.phase) % 1) < 0.5;
          const redGain = flash ? emergencyGain : 0.14;
          const blueGain = flash ? 0.14 : emergencyGain;
          const redScale = (flash ? 1.2 : 0.85) * gateScale * v.sx;
          const blueScale = (flash ? 0.85 : 1.2) * gateScale * v.sx;
          const barY = py + 0.58 * v.sy * gateScale;
          const barSpread = 0.1 * v.sx * gateScale;
          const barZ = 0.02 * v.sz * gateScale;

          tmpColor.setRGB(1.0 * redGain, 0.08 * redGain, 0.12 * redGain);
          emergencyLights.setColorAt(eBase, tmpColor);
          dummy.position.set(px + tx * barZ - rx * barSpread, barY, pz + tz * barZ - rz * barSpread);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.setScalar(redScale);
          dummy.updateMatrix();
          emergencyLights.setMatrixAt(eBase, dummy.matrix);

          tmpColor.setRGB(0.1 * blueGain, 0.45 * blueGain, 1.0 * blueGain);
          emergencyLights.setColorAt(eBase + 1, tmpColor);
          dummy.position.set(px + tx * barZ + rx * barSpread, barY, pz + tz * barZ + rz * barSpread);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.setScalar(blueScale);
          dummy.updateMatrix();
          emergencyLights.setMatrixAt(eBase + 1, dummy.matrix);
        },
      );
      emergencyDirty = true;
    }

    // 6. Fire trucks with flashing red and amber HDR roof beacons
    if (activeFire > 0) {
      updateFourLightFleet(
        fireTrucks,
        fireBodies,
        null,
        fireLightBase,
        1.32,
        -1.24,
        0.25,
        0.28,
        1.22,
        (i, px, py, pz, tx, tz, rx, rz, yaw, v, gateScale) => {
          const eBase = fireEmergencyBase + i * 2;
          if (gateScale <= 0) {
            hideInstance(emergencyLights, eBase);
            hideInstance(emergencyLights, eBase + 1);
            return;
          }
          const flash = ((timeRef * 3.8 + v.phase) % 1) < 0.5;
          const redGain = flash ? emergencyGain : 0.18;
          const amberGain = flash ? 0.18 : emergencyGain;
          const beaconY = py + 0.85 * v.sy * gateScale;
          const beaconSpread = 0.22 * v.sx * gateScale;
          const cabZ = 0.96 * v.sz * gateScale;

          tmpColor.setRGB(1.0 * redGain, 0.08 * redGain, 0.08 * redGain);
          emergencyLights.setColorAt(eBase, tmpColor);
          dummy.position.set(px + tx * cabZ - rx * beaconSpread, beaconY, pz + tz * cabZ - rz * beaconSpread);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.setScalar((flash ? 1.38 : 0.9) * gateScale * v.sx);
          dummy.updateMatrix();
          emergencyLights.setMatrixAt(eBase, dummy.matrix);

          tmpColor.setRGB(1.0 * amberGain, 0.62 * amberGain, 0.08 * amberGain);
          emergencyLights.setColorAt(eBase + 1, tmpColor);
          dummy.position.set(px + tx * cabZ + rx * beaconSpread, beaconY, pz + tz * cabZ + rz * beaconSpread);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.setScalar((flash ? 0.9 : 1.38) * gateScale * v.sx);
          dummy.updateMatrix();
          emergencyLights.setMatrixAt(eBase + 1, dummy.matrix);
        },
      );
      emergencyDirty = true;
    }

    if (emergencyDirty) {
      emergencyLights.instanceMatrix.needsUpdate = true;
      if (emergencyLights.instanceColor) emergencyLights.instanceColor.needsUpdate = true;
    }

    // 7. Coach buses and city transit buses
    if (activeBuses > 0) {
      updateFourLightFleet(buses, busBodies, busGlass, busLightBase, 1.38, -1.38, 0.26, 0.28, 1.24);
    }

    // 8. Delivery vans and cab-over-engine box trucks
    if (activeVans > 0) {
      updateFourLightFleet(vans, vanBodies, vanCabins, vanLightBase, 0.92, -0.94, 0.21, 0.24, 1.08);
    }

    const anyRoadVehicle = (
      activeMotos
      + activeSedans
      + activeHatchbacks
      + activeSuvs7
      + activePolice
      + activeFire
      + activeVans
      + activeBuses
    ) > 0;

    // 4-car articulated elevated metro train gliding back and forth
    if (metroActive && metroLoop && metroBodies && metroWindows) {
      const trainSpan = (METRO_CAR_COUNT - 1) * METRO_CAR_SPACING;
      const travelSpan = Math.max(0, metroLoop.totalLen - trainSpan);
      const speedNorm = travelSpan > 1 ? (26 / travelSpan) : 0.4;
      metroPhase += step * speedNorm;
      const pingPong = metroPhase % 2;
      const goingForward = pingPong <= 1;
      const rawT = goingForward ? pingPong : (2 - pingPong);
      const smoothT = rawT * rawT * (3 - 2 * rawT);
      const centerDist = travelSpan > 0
        ? (trainSpan * 0.5 + smoothT * travelSpan)
        : (metroLoop.totalLen * 0.5);

      let leadX = 0;
      let leadY = 0;
      let leadZ = 0;
      let leadTx = 0;
      let leadTz = 1;
      let leadRx = 1;
      let leadRz = 0;
      let leadYaw = 0;
      let tailX = 0;
      let tailY = 0;
      let tailZ = 0;
      let tailTx = 0;
      let tailTz = 1;
      let tailRx = 1;
      let tailRz = 0;
      let tailYaw = 0;

      for (let i = 0; i < METRO_CAR_COUNT; i += 1) {
        const offsetFromCenter = ((METRO_CAR_COUNT - 1) * 0.5 - i) * METRO_CAR_SPACING;
        sampleOpenDistance(metroLoop, centerDist + offsetFromCenter, sample);
        const yaw = Math.atan2(sample.tx, sample.tz);

        dummy.position.set(sample.x, sample.y, sample.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        metroBodies.setMatrixAt(i, dummy.matrix);
        metroWindows.setMatrixAt(i, dummy.matrix);

        if (i === 0) {
          leadX = sample.x;
          leadY = sample.y;
          leadZ = sample.z;
          leadTx = sample.tx;
          leadTz = sample.tz;
          leadRx = sample.rx;
          leadRz = sample.rz;
          leadYaw = yaw;
        }
        if (i === METRO_CAR_COUNT - 1) {
          tailX = sample.x;
          tailY = sample.y;
          tailZ = sample.z;
          tailTx = sample.tx;
          tailTz = sample.tz;
          tailRx = sample.rx;
          tailRz = sample.rz;
          tailYaw = yaw;
        }
      }
      metroBodies.instanceMatrix.needsUpdate = true;
      metroWindows.instanceMatrix.needsUpdate = true;

      // Write metro headlights and taillights into their dedicated trailing slots
      const frontCol = goingForward ? headCol : tailCol;
      const rearCol = goingForward ? tailCol : headCol;
      let mLightIdx = metroLightBase;
      for (const side of [-1, 1]) {
        dummy.position.set(
          leadX + leadTx * 1.66 + leadRx * (0.34 * side),
          leadY + 0.62,
          leadZ + leadTz * 1.66 + leadRz * (0.34 * side),
        );
        dummy.rotation.set(0, leadYaw, 0);
        dummy.scale.set(1.9, 1.5, 1.5);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(mLightIdx, dummy.matrix);
        vehicleLights.setColorAt(mLightIdx, frontCol);
        mLightIdx += 1;
      }
      for (const side of [-1, 1]) {
        dummy.position.set(
          tailX - tailTx * 1.66 + tailRx * (0.34 * side),
          tailY + 0.62,
          tailZ - tailTz * 1.66 + tailRz * (0.34 * side),
        );
        dummy.rotation.set(0, tailYaw, 0);
        dummy.scale.set(1.9, 1.5, 1.5);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(mLightIdx, dummy.matrix);
        vehicleLights.setColorAt(mLightIdx, rearCol);
        mLightIdx += 1;
      }
      if (vehicleLights.instanceColor) vehicleLights.instanceColor.needsUpdate = true;
    } else if (metroLightSlots > 0 && anyRoadVehicle) {
      for (let k = 0; k < metroLightSlots; k += 1) {
        hideInstance(vehicleLights, metroLightBase + k);
      }
    }

    if (anyRoadVehicle || metroActive) {
      vehicleLights.instanceMatrix.needsUpdate = true;
    }

    // Pedestrians advance inside the sub-stepped loop above via stepPedestrians

    // Central Park fountain arcing droplets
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

    // High-altitude skyline helicopter sweeping above downtown
    if (heliGroup.visible) {
      heliAngle += step * 0.28;
      const rx = radius * 0.68;
      const rz = radius * 0.48;
      const hx = Math.cos(heliAngle) * rx;
      const hz = Math.sin(heliAngle) * rz;
      const hy = Math.max(24, radius * 0.56) + Math.sin(heliAngle * 2.0) * 1.5;

      const htx = -Math.sin(heliAngle) * rx;
      const htz = Math.cos(heliAngle) * rz;
      const hYaw = Math.atan2(htx, htz);

      heliGroup.position.set(hx, hy, hz);
      heliGroup.rotation.order = "YXZ";
      heliGroup.rotation.set(0.08, hYaw, -0.18 + Math.sin(heliAngle) * 0.05);
      heliRotor.rotation.y += step * 18.0;

      // Blinking port red, starboard green, and tail beacon strobes
      const navCycle = simTime * 2.2;
      const navPulse = (navCycle % 1) < 0.35 ? 1.25 : 0.25;
      const beaconCycle = (simTime * 1.4) % 1;
      const beaconPulse = (beaconCycle < 0.12 || (beaconCycle > 0.2 && beaconCycle < 0.32)) ? 1.55 : 0.18;

      dummy.position.set(-0.56, -0.02, 0.35);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(navPulse);
      dummy.updateMatrix();
      heliStrobes.setMatrixAt(0, dummy.matrix);

      dummy.position.set(0.56, -0.02, 0.35);
      dummy.scale.setScalar(navPulse);
      dummy.updateMatrix();
      heliStrobes.setMatrixAt(1, dummy.matrix);

      dummy.position.set(0, 1.04, -3.35);
      dummy.scale.setScalar(beaconPulse);
      dummy.updateMatrix();
      heliStrobes.setMatrixAt(2, dummy.matrix);
      heliStrobes.instanceMatrix.needsUpdate = true;
    }

    // Rotating Ferris wheel frame, upright gondolas, and shared HDR rim lights
    if (ferrisActive && ferris && ferrisWheelMesh && ferrisGondolaMesh) {
      ferrisAngle += step * 0.45;
      ferrisWheelMesh.rotation.z = ferrisAngle;

      for (let i = 0; i < FERRIS_GONDOLA_COUNT; i += 1) {
        const theta = ferrisAngle + (i / FERRIS_GONDOLA_COUNT) * Math.PI * 2;
        const gx = Math.cos(theta) * ferris.radius;
        const gy = Math.sin(theta) * ferris.radius;
        const sway = Math.sin(simTime * 1.4 + i * 0.8) * 0.04;
        dummy.position.set(gx, gy, 0);
        dummy.rotation.set(0, 0, sway);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        ferrisGondolaMesh.setMatrixAt(i, dummy.matrix);
      }
      ferrisGondolaMesh.instanceMatrix.needsUpdate = true;
    }

    // Cycling intersection traffic lights (4s cycle, N-S vs E-W offset by 2s)
    if (trafficLightMesh && (activeTrafficLights > 0 || ferrisActive)) {
      const nightGain = 0.85 + nightLevel * 0.45;
      for (let i = 0; i < activeTrafficLights; i += 1) {
        const tl = trafficLights[i];
        const isEW = tl.axis === "ew" || tl.axis === "e-w" || tl.axis === "x";
        const phase = (timeRef + (isEW ? 2.0 : 0.0)) % 4.0;

        if (phase < 1.6) {
          tmpColor.setRGB(0.18 * nightGain, 0.92 * nightGain, 0.42 * nightGain);
        } else if (phase < 2.0) {
          tmpColor.setRGB(1.0 * nightGain, 0.74 * nightGain, 0.16 * nightGain);
        } else {
          tmpColor.setRGB(1.0 * nightGain, 0.18 * nightGain, 0.18 * nightGain);
        }
        trafficLightMesh.setColorAt(i, tmpColor);

        dummy.position.set(tl.x, tl.y, tl.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        trafficLightMesh.setMatrixAt(i, dummy.matrix);
      }

      if (ferrisActive && ferris) {
        const cosYaw = Math.cos(ferris.yaw);
        const sinYaw = Math.sin(ferris.yaw);
        const rimGain = 0.9 + nightLevel * 1.15;
        const baseIdx = activeTrafficLights;
        for (let i = 0; i < FERRIS_RIM_LIGHT_COUNT; i += 1) {
          const theta = ferrisAngle + (i / FERRIS_RIM_LIGHT_COUNT) * Math.PI * 2;
          const localX = Math.cos(theta) * (ferris.radius + 0.14);
          const localY = Math.sin(theta) * (ferris.radius + 0.14);
          const localZ = (i % 2 === 0 ? 1 : -1) * 0.44;
          const worldX = ferris.x + localX * cosYaw + localZ * sinYaw;
          const worldY = ferris.y + localY;
          const worldZ = ferris.z - localX * sinYaw + localZ * cosYaw;
          const twinkle = 0.88 + 0.12 * Math.sin(timeRef * 3.0 + i * 0.7);
          const baseCol = i % 2 === 0 ? ferrisWarmCol : ferrisCyanCol;
          tmpColor.setRGB(
            baseCol.r * rimGain * twinkle,
            baseCol.g * rimGain * twinkle,
            baseCol.b * rimGain * twinkle,
          );
          trafficLightMesh.setColorAt(baseIdx + i, tmpColor);

          dummy.position.set(worldX, worldY, worldZ);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(1.15);
          dummy.updateMatrix();
          trafficLightMesh.setMatrixAt(baseIdx + i, dummy.matrix);
        }
      }

      trafficLightMesh.instanceMatrix.needsUpdate = true;
      if (trafficLightMesh.instanceColor) trafficLightMesh.instanceColor.needsUpdate = true;
    }

    // Pulsing red rooftop aviation obstruction beacons
    if (beaconMesh && activeBeacons > 0) {
      const nightBoost = 1.0 + nightLevel * 0.55;
      for (let i = 0; i < activeBeacons; i += 1) {
        const beacon = beacons[i];
        const wave = 0.5 + 0.5 * Math.sin(timeRef * 2.6 + beacon.phase);
        const pulseScale = 0.65 + wave * 0.65 * nightBoost;
        dummy.position.set(beacon.x, beacon.y, beacon.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(pulseScale);
        dummy.updateMatrix();
        beaconMesh.setMatrixAt(i, dummy.matrix);
      }
      beaconMesh.instanceMatrix.needsUpdate = true;
    }

    // Spinning rooftop HVAC cooling fans
    if (hvacFanMesh && activeHvacFans > 0) {
      for (let i = 0; i < activeHvacFans; i += 1) {
        const fan = hvacFans[i];
        fan.angle += fan.speed * step;
        dummy.position.set(fan.x, fan.y, fan.z);
        dummy.rotation.set(0, fan.angle, 0);
        dummy.scale.setScalar(fan.scale);
        dummy.updateMatrix();
        hvacFanMesh.setMatrixAt(i, dummy.matrix);
      }
      hvacFanMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Return live counts of animated city entities and current growth value.
   *
   * Returns
   * -------
   * info
   *     Snapshot containing movingCars, movingBuses, walkingPeople,
   *     lamps, litLamps, trafficLights, beacons, hvacFans, birds,
   *     metroActive, ferrisActive, growth, and vehicleBreakdown.
   */
  function stats() {
    const movingCars = (
      activeMotos
      + activeSedans
      + activeHatchbacks
      + activeSuvs7
      + activePolice
      + activeFire
      + activeVans
    );
    return {
      movingCars,
      movingBuses: activeBuses,
      walkingPeople: activePeds,
      lamps: activeLamps,
      litLamps: (nightLevel > 0.15 || nightTarget > 0.15) ? activeLamps : 0,
      trafficLights: activeTrafficLights,
      beacons: activeBeacons,
      hvacFans: activeHvacFans,
      birds: BIRD_COUNT,
      metroActive,
      ferrisActive,
      growth,
      vehicleBreakdown: {
        motorcycles: activeMotos,
        sedans: activeSedans,
        hatchbacks: activeHatchbacks,
        suvs7: activeSuvs7,
        police: activePolice,
        fireTrucks: activeFire,
        vans: activeVans,
        buses: activeBuses,
      },
    };
  }

  /**
   * Dispose all owned Three.js geometries, materials, and textures.
   */
  function dispose() {
    vehicleGrid.clear();
    pedGrid.clear();
    for (let li = 0; li < laneGroups.length; li += 1) {
      laneGroups[li].length = 0;
    }
    laneGroups.length = 0;
    for (let i = 0; i < geometries.length; i += 1) {
      geometries[i].dispose();
    }
    for (let i = 0; i < materials.length; i += 1) {
      materials[i].dispose();
    }
    for (let i = 0; i < textures.length; i += 1) {
      textures[i].dispose();
    }
    geometries.length = 0;
    materials.length = 0;
    textures.length = 0;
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

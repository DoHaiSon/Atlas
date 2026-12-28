/**
 * Continuous living city motion layer for Atlas Zoning.
 *
 * Drives urban traffic (compact hatchbacks, sedans, low wide sports coupes,
 * tall SUVs, classic yellow taxis, delivery vans, patrol cruisers, transit
 * and express buses, HDR headlights and taillights), walking pedestrians,
 * Central Park fountain spray, streetlamp glow globes and additive asphalt
 * light-pools, cycling intersection traffic lights, pulsing rooftop aviation
 * beacons, spinning HVAC cooling fans, high-altitude circling bird flocks, a
 * skyline patrol helicopter, an optional 4-car illuminated elevated metro
 * train, and an optional rotating Ferris wheel within twenty draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const CAR_COUNT = 500;
const BUS_COUNT = 60;
const PED_COUNT = 1600;
const FOUNTAIN_DROP_COUNT = 36;
const BIRD_COUNT = 24;
const METRO_CAR_COUNT = 4;
const METRO_CAR_SPACING = 3.55;
const FERRIS_GONDOLA_COUNT = 16;
const FERRIS_RIM_LIGHT_COUNT = 32;
const GROWTH_START = 0.08;
const HELI_GROWTH_START = 0.35;
const METRO_GROWTH_START = 0.25;
const FERRIS_GROWTH_START = 0.2;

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
const HATCHBACK_PALETTE = [
  "#c85a4b",
  "#4c7a96",
  "#7a9668",
  "#d9c36a",
  "#cfd5db",
  "#525962",
  "#8b6b8e",
  "#e4e1d9",
];
const SPORTS_PALETTE = [
  "#b82e2e",
  "#1e4d7b",
  "#eceae4",
  "#262b30",
  "#c86d28",
  "#346a52",
  "#9ea6b0",
];
const SUV_PALETTE = [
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
];
const PATROL_PALETTE = [
  "#1d2c42",
  "#22344d",
  "#e6eaef",
  "#1a2536",
];
const TAXI_COLOR = "#d4a026";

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
  "#3f5870",
  "#40454d",
  "#6e3b3f",
  "#d9d2c5",
  "#586149",
  "#2f3d52",
  "#9a5b46",
  "#7b7d75",
  "#b88d5c",
  "#5c4d6b",
  "#4c7278",
  "#c4745a",
  "#8a9286",
  "#2d3136",
  "#a89f91",
  "#68788c",
];

const PED_LOWER_PALETTE = [
  "#2c3138",
  "#364454",
  "#4a4742",
  "#262b30",
  "#5d584b",
  "#3f4842",
  "#525961",
];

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
 *     closed, and optional width.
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
  const explicitClosed = isObj
    ? (rawEntry.isClosed === false || rawEntry.closed === false
      ? false
      : (rawEntry.isClosed === true || rawEntry.closed === true ? true : null))
    : null;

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
  return { points, cumLen, totalLen, open, width };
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
    const cycle = len * 2;
    let pingPong = distance % cycle;
    if (pingPong < 0) pingPong += cycle;
    if (pingPong <= len) {
      d = pingPong;
    } else {
      d = cycle - pingPong;
      travelDir *= -1;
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
 * Build a sculpted multi-part car body geometry facing positive Z.
 *
 * Returns
 * -------
 * geometry
 *     Merged car chassis, fenders, hood, trunk, bumpers, and wheels geometry.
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
 * Create the continuous living city motion layer.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object with optional trafficLoops, sidewalkPaths,
 *     fountainPos, lampPositions, trafficLightPositions, rooftopSpots,
 *     metroTrack, ferrisPos, cityRadius, seed, and reducedMotion.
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
    trafficLightPositions = [],
    rooftopSpots = [],
    metroTrack = null,
    ferrisPos = null,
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
        speed: (3.2 + rng() * 2.8) * 2.5 * 2.5,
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

  // Vehicle geometries and materials (draw calls 1 to 4)
  const carBodyGeo = trackGeo(createCarBodyGeometry());
  const carCabinGeo = trackGeo(createCarCabinGeometry());
  const busBodyGeo = trackGeo(createBusBodyGeometry());
  const lensGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.06, 0.05));

  const carBodyMat = trackMat(new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.36,
    metalness: 0.3,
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
  const vehicleLightMat = trackMat(new THREE.MeshBasicMaterial({
    color: "#b8b8b8",
    toneMapped: false,
  }));

  const carBodies = new THREE.InstancedMesh(carBodyGeo, carBodyMat, CAR_COUNT);
  const carCabins = new THREE.InstancedMesh(carCabinGeo, carCabinMat, CAR_COUNT);
  const busBodies = new THREE.InstancedMesh(busBodyGeo, busBodyMat, BUS_COUNT);
  const totalVehicles = CAR_COUNT + BUS_COUNT;
  const metroLightSlots = metroLoop ? 4 : 0;
  const vehicleLights = new THREE.InstancedMesh(lensGeo, vehicleLightMat, totalVehicles * 4 + metroLightSlots);

  carBodies.name = "living-cars-body";
  carCabins.name = "living-cars-cabin";
  busBodies.name = "living-buses";
  vehicleLights.name = "living-vehicle-lights";

  carBodies.frustumCulled = false;
  carCabins.frustumCulled = false;
  busBodies.frustumCulled = false;
  vehicleLights.frustumCulled = false;

  group.add(carBodies, carCabins, busBodies, vehicleLights);

  // Pedestrian geometries and materials (draw calls 5 and 6)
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

  // Build deterministic agent states
  const cars = [];
  for (let i = 0; i < CAR_COUNT; i += 1) {
    const loop = loops[i % loops.length];
    const direction = i % 2 === 0 ? 1 : -1;
    const maxLane = Math.min(0.65, (loop.width ?? 4.2) * 0.24);
    const minLane = Math.min(maxLane * 0.55, 0.34);
    let colorHex;
    let sx = 1.0;
    let sy = 1.0;
    let sz = 1.0;
    let speed = 21 + rng() * 15;

    const archetypeRoll = i % 20;
    if (archetypeRoll === 0) {
      // Dark-navy or white patrol cruiser
      colorHex = PATROL_PALETTE[Math.floor(rng() * PATROL_PALETTE.length)];
      sx = 1.04;
      sy = 1.04;
      sz = 1.08;
      speed = 28 + rng() * 8;
    } else if (archetypeRoll === 1 || archetypeRoll === 2) {
      // White or slate delivery van
      colorHex = VAN_PALETTE[Math.floor(rng() * VAN_PALETTE.length)];
      sx = 1.12;
      sy = 1.48;
      sz = 1.28;
      speed = 21 + rng() * 7;
    } else if (archetypeRoll === 3 || archetypeRoll === 4) {
      // Classic yellow taxi
      colorHex = TAXI_COLOR;
      sx = 1.0;
      sy = 1.04;
      sz = 1.02;
      speed = 24 + rng() * 9;
    } else if (archetypeRoll === 5 || archetypeRoll === 6 || archetypeRoll === 7) {
      // Tall urban SUV
      colorHex = SUV_PALETTE[Math.floor(rng() * SUV_PALETTE.length)];
      sx = 1.1;
      sy = 1.28;
      sz = 1.12;
      speed = 22 + rng() * 10;
    } else if (archetypeRoll === 8 || archetypeRoll === 9) {
      // Low wide sports coupe
      colorHex = SPORTS_PALETTE[Math.floor(rng() * SPORTS_PALETTE.length)];
      sx = 1.12;
      sy = 0.78;
      sz = 1.1;
      speed = 30 + rng() * 6;
    } else if (archetypeRoll >= 10 && archetypeRoll <= 13) {
      // Compact hatchback
      colorHex = HATCHBACK_PALETTE[Math.floor(rng() * HATCHBACK_PALETTE.length)];
      sx = 0.9;
      sy = 0.96;
      sz = 0.84;
      speed = 22 + rng() * 10;
    } else {
      // Standard urban sedan
      colorHex = CAR_PALETTE[Math.floor(rng() * CAR_PALETTE.length)];
      const baseScale = 0.94 + rng() * 0.12;
      sx = baseScale;
      sy = baseScale;
      sz = baseScale;
      speed = 23 + rng() * 11;
    }

    tmpColor.set(colorHex);
    carBodies.setColorAt(i, tmpColor);

    const wrapLen = loop.open ? loop.totalLen * 2 : loop.totalLen;
    cars.push({
      loop,
      direction,
      offset: minLane + rng() * (maxLane - minLane),
      dist: rng() * wrapLen,
      speed,
      sx,
      sy,
      sz,
    });
  }
  if (carBodies.instanceColor) carBodies.instanceColor.needsUpdate = true;

  const buses = [];
  for (let i = 0; i < BUS_COUNT; i += 1) {
    const loop = loops[i % loops.length];
    const direction = i % 2 === 0 ? 1 : -1;
    const maxLane = Math.min(0.65, (loop.width ?? 4.2) * 0.24);
    const isExpress = i % 3 === 0;
    const colorHex = BUS_PALETTE[i % BUS_PALETTE.length];
    tmpColor.set(colorHex);
    busBodies.setColorAt(i, tmpColor);

    const wrapLen = loop.open ? loop.totalLen * 2 : loop.totalLen;
    buses.push({
      loop,
      direction,
      offset: Math.min(maxLane, Math.max(0.2, maxLane * 0.92)),
      dist: ((i / BUS_COUNT) * wrapLen + rng() * 2.5) % wrapLen,
      speed: isExpress ? (19.5 + rng() * 4.5) : (15.0 + rng() * 5.0),
      scale: isExpress ? (1.0 + rng() * 0.06) : (0.94 + rng() * 0.06),
    });
  }
  if (busBodies.instanceColor) busBodies.instanceColor.needsUpdate = true;

  const peds = [];
  for (let i = 0; i < PED_COUNT; i += 1) {
    const path = walkPaths[i % walkPaths.length];
    const direction = rng() > 0.5 ? 1 : -1;
    const maxPedOffset = path.width ? Math.min(0.42, path.width * 0.32) : 0.34;
    tmpColor.set(PED_UPPER_PALETTE[Math.floor(rng() * PED_UPPER_PALETTE.length)]);
    pedUpper.setColorAt(i, tmpColor);
    tmpColor.set(PED_LOWER_PALETTE[Math.floor(rng() * PED_LOWER_PALETTE.length)]);
    pedLower.setColorAt(i, tmpColor);

    const wrapLen = path.open ? path.totalLen * 2 : path.totalLen;
    const speed = 6.5 + rng() * 4.5;
    peds.push({
      path,
      direction,
      laneOffset: (rng() - 0.5) * 2 * maxPedOffset,
      dist: rng() * wrapLen,
      speed,
      strideFreq: 14.0 + (speed - 6.5) * 1.8 + rng() * 2.0,
      phase: rng() * Math.PI * 2,
      scale: 0.88 + rng() * 0.26,
    });
  }
  if (pedUpper.instanceColor) pedUpper.instanceColor.needsUpdate = true;
  if (pedLower.instanceColor) pedLower.instanceColor.needsUpdate = true;

  const droplets = [];
  for (let i = 0; i < FOUNTAIN_DROP_COUNT; i += 1) {
    droplets.push({
      angle: (i / FOUNTAIN_DROP_COUNT) * Math.PI * 2 + (rng() - 0.5) * 0.2,
      phase: rng(),
      speed: (0.58 + rng() * 0.22) * 2.4 * 2.5,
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
      angularSpeed: (0.1 + rng() * 0.14) * 9 * (flock % 2 === 0 ? 1 : -1),
      bobPhase: rng() * Math.PI * 2,
      scale: 0.9 + rng() * 0.55,
    });
  }

  // Pre-assign headlight and taillight colors in the merged light mesh
  const headCol = new THREE.Color(HEADLIGHT_COLOR);
  const tailCol = new THREE.Color(TAILLIGHT_COLOR);
  const ferrisWarmCol = new THREE.Color(FERRIS_LIGHT_WARM);
  const ferrisCyanCol = new THREE.Color(FERRIS_LIGHT_CYAN);
  for (let i = 0; i < totalVehicles; i += 1) {
    const base = i * 4;
    vehicleLights.setColorAt(base, headCol);
    vehicleLights.setColorAt(base + 1, headCol);
    vehicleLights.setColorAt(base + 2, tailCol);
    vehicleLights.setColorAt(base + 3, tailCol);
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
  let activeCars = CAR_COUNT;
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
   * Place static streetlamp glow globes and asphalt light-pools for active lamps.
   */
  function syncLampMatrices() {
    if (lampMesh) {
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
    if (lampPoolMesh) {
      for (let i = 0; i < activeLamps; i += 1) {
        const lp = lamps[i];
        dummy.position.set(lp.x, 0.08, lp.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        lampPoolMesh.setMatrixAt(i, dummy.matrix);
      }
      lampPoolMesh.count = activeLamps;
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
      activeTrafficLights = 0;
      activeBeacons = 0;
      activeHvacFans = 0;
    } else {
      const u = (growth - GROWTH_START) / (1 - GROWTH_START);
      activeCars = Math.round(CAR_COUNT * Math.min(1, u * 1.15));
      activeBuses = Math.round(BUS_COUNT * Math.min(1, Math.max(0, (u - 0.08) / 0.92)));
      activePeds = Math.round(PED_COUNT * Math.min(1, u * 1.05));
      activeDrops = fountain
        ? Math.round(FOUNTAIN_DROP_COUNT * Math.min(1, Math.max(0, (u - 0.08) / 0.45)))
        : 0;
      activeLamps = Math.round(lamps.length * Math.min(1, Math.max(0, (u - 0.04) / 0.5)));
      activeTrafficLights = Math.round(trafficLights.length * Math.min(1, Math.max(0, (u - 0.05) / 0.5)));
      activeBeacons = Math.round(beacons.length * Math.min(1, Math.max(0, (u - 0.18) / 0.6)));
      activeHvacFans = Math.round(hvacFans.length * Math.min(1, Math.max(0, (u - 0.15) / 0.65)));
    }

    metroActive = Boolean(metroLoop) && growth > METRO_GROWTH_START;
    ferrisActive = Boolean(ferris) && growth > FERRIS_GROWTH_START;

    carBodies.count = activeCars;
    carCabins.count = activeCars;
    busBodies.count = activeBuses;
    vehicleLights.count = (activeCars + activeBuses) * 4 + (metroActive ? 4 : 0);
    pedUpper.count = activePeds;
    pedLower.count = activePeds;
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
  function update(dt = 0.016, elapsed = 0, reducedMotion = initialReduced) {
    const safeDt = Math.max(0, Math.min(0.1, Number(dt) || 0));
    const speedScale = reducedMotion ? 0.2 : 1.0;
    const step = safeDt * speedScale;
    simTime += step;
    const timeRef = Number.isFinite(Number(elapsed)) && Number(elapsed) > 0 ? Number(elapsed) : simTime;

    // Smooth dusk/night interpolation if drifting
    if (Math.abs(nightLevel - nightTarget) > 0.001) {
      nightLevel += (nightTarget - nightLevel) * Math.min(1, safeDt * 4.5);
      syncEmissives();
    }

    // Cars, SUVs, sports sedans, and taxis plus paired headlights and taillights
    let lightIdx = 0;
    for (let i = 0; i < activeCars; i += 1) {
      const car = cars[i];
      const carWrap = car.loop.open ? car.loop.totalLen * 2 : car.loop.totalLen;
      car.dist = (car.dist + car.speed * step * car.direction) % carWrap;
      if (car.dist < 0) car.dist += carWrap;
      sampleLoop(car.loop, car.dist, car.direction, sample);

      const px = sample.x + sample.rx * car.offset;
      const pz = sample.z + sample.rz * car.offset;
      const py = sample.y;
      const yaw = Math.atan2(sample.tx, sample.tz);

      dummy.position.set(px, py, pz);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(car.sx, car.sy, car.sz);
      dummy.updateMatrix();
      carBodies.setMatrixAt(i, dummy.matrix);
      carCabins.setMatrixAt(i, dummy.matrix);

      const front = 0.65 * car.sz;
      const rear = -0.65 * car.sz;
      const spread = 0.18 * car.sx;
      const lampY = py + 0.21 * car.sy;

      for (const side of [-1, 1]) {
        dummy.position.set(
          px + sample.tx * front + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * front + sample.rz * (spread * side),
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(car.sx, car.sy, car.sz);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }

      for (const side of [-1, 1]) {
        dummy.position.set(
          px + sample.tx * rear + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * rear + sample.rz * (spread * side),
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(car.sx, car.sy, car.sz);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }
    }

    // Transit buses plus paired headlights and taillights
    for (let i = 0; i < activeBuses; i += 1) {
      const bus = buses[i];
      const busWrap = bus.loop.open ? bus.loop.totalLen * 2 : bus.loop.totalLen;
      bus.dist = (bus.dist + bus.speed * step * bus.direction) % busWrap;
      if (bus.dist < 0) bus.dist += busWrap;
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
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }

      for (const side of [-1, 1]) {
        dummy.position.set(
          px + sample.tx * rear + sample.rx * (spread * side),
          lampY,
          pz + sample.tz * rear + sample.rz * (spread * side),
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(bus.scale * 1.25);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        lightIdx += 1;
      }
    }

    // 4-car articulated elevated metro train gliding back and forth
    if (metroActive && metroLoop && metroBodies && metroWindows) {
      const trainSpan = (METRO_CAR_COUNT - 1) * METRO_CAR_SPACING;
      const travelSpan = Math.max(0, metroLoop.totalLen - trainSpan);
      const speedNorm = travelSpan > 1 ? ((7.8 * 9) / travelSpan) : 0.72;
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

      // Reuse 4 slots in vehicleLights for bright front headlights and rear taillights
      const frontCol = goingForward ? headCol : tailCol;
      const rearCol = goingForward ? tailCol : headCol;
      for (const side of [-1, 1]) {
        dummy.position.set(
          leadX + leadTx * 1.66 + leadRx * (0.34 * side),
          leadY + 0.62,
          leadZ + leadTz * 1.66 + leadRz * (0.34 * side),
        );
        dummy.rotation.set(0, leadYaw, 0);
        dummy.scale.set(1.9, 1.5, 1.5);
        dummy.updateMatrix();
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        vehicleLights.setColorAt(lightIdx, frontCol);
        lightIdx += 1;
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
        vehicleLights.setMatrixAt(lightIdx, dummy.matrix);
        vehicleLights.setColorAt(lightIdx, rearCol);
        lightIdx += 1;
      }
      if (vehicleLights.instanceColor) vehicleLights.instanceColor.needsUpdate = true;
    }

    if (activeCars > 0) {
      carBodies.instanceMatrix.needsUpdate = true;
      carCabins.instanceMatrix.needsUpdate = true;
    }
    if (activeBuses > 0) {
      busBodies.instanceMatrix.needsUpdate = true;
    }
    if (activeCars + activeBuses > 0 || metroActive) {
      vehicleLights.instanceMatrix.needsUpdate = true;
    }

    // Walking pedestrians with subtle stride bob and sway
    for (let i = 0; i < activePeds; i += 1) {
      const ped = peds[i];
      const pedWrap = ped.path.open ? ped.path.totalLen * 2 : ped.path.totalLen;
      ped.dist = (ped.dist + ped.speed * step * ped.direction) % pedWrap;
      if (ped.dist < 0) ped.dist += pedWrap;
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
      heliAngle += step * 1.26;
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
      heliRotor.rotation.y += step * 64.0;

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
      ferrisAngle += step * 1.98;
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
   *     metroActive, ferrisActive, and growth.
   */
  function stats() {
    return {
      movingCars: activeCars,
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
    };
  }

  /**
   * Dispose all owned Three.js geometries, materials, and textures.
   */
  function dispose() {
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

/**
 * Procedural monumental 90-degree orthogonal metropolis fabric with strict
 * obstacle-free street segments, granite sidewalks, rectangular central park,
 * reflecting pool fountain, traffic lights, streetlamps, and diverse
 * multi-family architecture built with Atlas's real styled building system.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { addStyledBuilding } from "../buildings/facade.js";
import { STYLE_FAMILIES, variantFor } from "../buildings/styles.js";
import { ZONING_STYLE } from "../style.js";
import { getZoningPbrTextures } from "../pbr-textures.js";

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const REUSABLE_MAT4 = new THREE.Matrix4();
const REUSABLE_POS = new THREE.Vector3();
const REUSABLE_QUAT = new THREE.Quaternion();
const REUSABLE_SCALE = new THREE.Vector3();
const REUSABLE_EULER = new THREE.Euler();

const ROAD_CLEARANCE_MARGIN = 1.4;
const BUILDING_CLEARANCE_MARGIN = 0.85;
const CONCRETE_GROUND_Y = 0.08;
const ASPHALT_Y = 0.14;
const MARKING_Y = 0.165;
const SIDEWALK_TOP_Y = 0.24;
const SIDEWALK_THICKNESS = SIDEWALK_TOP_Y;
const PARK_TOP_Y = 0.26;
const CONCRETE_DAY_COLOR = "#6c727c";
const CONCRETE_NIGHT_COLOR = "#2b313c";
const MAX_INFILL_HEIGHT = 2.8;
const ROAD_END_TRIM = 0.8;

const FAMILY_KEYS = Object.freeze(Object.keys(STYLE_FAMILIES));
const ACCENT_PALETTE = Object.freeze([
  "#3b82f6",
  "#ef4444",
  "#f59e0b",
  "#10b981",
  "#8b5cf6",
  "#06b6d4",
  "#f97316",
  "#64748b",
  "#ec4899",
  "#eab308",
]);

const SKYSCRAPER_GLASS_COLORS = Object.freeze([
  "#26384b",
  "#2e4359",
  "#223344",
  "#34495e",
  "#1f364d",
  "#395167",
]);

const SKYSCRAPER_STONE_COLORS = Object.freeze([
  "#383e4a",
  "#4c525e",
  "#7c5649",
  "#8d857b",
  "#5c4d46",
  "#3e4652",
]);

const LED_CROWN_PALETTE = Object.freeze([
  "#ffd078",
  "#5ce8ff",
  "#52f09a",
  "#d884ff",
  "#ff8468",
  "#78a6ff",
  "#ffe866",
  "#4cf0d2",
  "#ff6ec7",
  "#ffa94d",
]);

const METRO_VIADUCT_Y = 4.8;
const FERRIS_RADIUS = 6.2;
const MAX_INFILL_BUILDINGS = 140;
const HIGHWAY_CORRIDOR_LEN = 22;
const MAX_BUILDING_DOORWAYS = 120;

const GROUND_ROAD_RANGES = Object.freeze([
  [0.04, 0.18],
  [0.22, 0.36],
  [0.40, 0.54],
  [0.58, 0.72],
]);

const TIER_RANGES = Object.freeze([
  [0.16, 0.32],
  [0.34, 0.50],
  [0.52, 0.68],
  [0.70, 0.88],
]);

const FIXTURE_RANGES = Object.freeze([
  [0.18, 0.30],
  [0.36, 0.48],
  [0.54, 0.66],
  [0.72, 0.84],
]);

/**
 * Create a deterministic Mulberry32 pseudorandom number generator.
 *
 * Parameters
 * ----------
 * seed
 *     Integer seed value
 *
 * Returns
 * -------
 * rng
 *     Function returning repeatable floats in [0, 1)
 */
function createRng(seed) {
  let state = (seed | 0) >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Clamp a scalar value to the inclusive range [min, max].
 *
 * Parameters
 * ----------
 * value
 *     Input scalar
 * min
 *     Lower bound
 * max
 *     Upper bound
 *
 * Returns
 * -------
 * clamped
 *     Value bounded within [min, max]
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute a smooth Hermite ramp from edge0 to edge1.
 *
 * Parameters
 * ----------
 * edge0
 *     Start threshold where output is 0
 * edge1
 *     End threshold where output is 1
 * x
 *     Input progress value
 *
 * Returns
 * -------
 * ramp
 *     Smoothly eased value in [0, 1]
 */
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Test whether two axis-aligned 2D rectangles overlap with optional margin.
 *
 * Parameters
 * ----------
 * a
 *     First box { minX, maxX, minZ, maxZ }
 * b
 *     Second box { minX, maxX, minZ, maxZ }
 * margin
 *     Expansion margin applied around box b
 *
 * Returns
 * -------
 * overlaps
 *     True when the two rectangles intersect
 */
function aabbOverlaps(a, b, margin = 0) {
  return (
    a.minX < b.maxX + margin &&
    a.maxX > b.minX - margin &&
    a.minZ < b.maxZ + margin &&
    a.maxZ > b.minZ - margin
  );
}

/**
 * Test whether an axis-aligned rectangle overlaps any obstacle in a list.
 *
 * Parameters
 * ----------
 * box
 *     Candidate box { minX, maxX, minZ, maxZ }
 * obstacles
 *     Array of obstacle boxes
 * margin
 *     Clearance expansion around each obstacle
 *
 * Returns
 * -------
 * blocked
 *     True if any obstacle intersects the candidate box
 */
function hitsObstacle(box, obstacles, margin = 0) {
  for (let i = 0; i < obstacles.length; i += 1) {
    if (aabbOverlaps(box, obstacles[i], margin)) {
      return true;
    }
  }
  return false;
}

/**
 * Build a normalized list of obstacle AABBs from buildingFootprints and
 * districtPositions fallback inputs.
 *
 * Parameters
 * ----------
 * buildingFootprints
 *     Optional array of AABBs { minX, maxX, minZ, maxZ }
 * districtPositions
 *     Optional array of circular district descriptors { x, z, r }
 *
 * Returns
 * -------
 * obstacles
 *     Array of obstacle boxes { minX, maxX, minZ, maxZ }
 */
function buildObstacles(buildingFootprints, districtPositions) {
  const obstacles = [];
  if (Array.isArray(buildingFootprints)) {
    for (let i = 0; i < buildingFootprints.length; i += 1) {
      const f = buildingFootprints[i];
      if (!f) continue;
      if (
        Number.isFinite(f.minX) &&
        Number.isFinite(f.maxX) &&
        Number.isFinite(f.minZ) &&
        Number.isFinite(f.maxZ)
      ) {
        obstacles.push({ minX: f.minX, maxX: f.maxX, minZ: f.minZ, maxZ: f.maxZ });
      }
    }
  }
  if (obstacles.length === 0 && Array.isArray(districtPositions)) {
    for (let i = 0; i < districtPositions.length; i += 1) {
      const d = districtPositions[i];
      if (!d || !Number.isFinite(d.x) || !Number.isFinite(d.z)) continue;
      const r = Number.isFinite(d.r) ? Math.max(1.5, d.r) : 5;
      obstacles.push({
        minX: d.x - r,
        maxX: d.x + r,
        minZ: d.z - r,
        maxZ: d.z + r,
      });
    }
  }
  return obstacles;
}

/**
 * Derive building doorway anchors from building AABBs adjacent to sidewalk
 * paths so pedestrians can enter and exit along real building facades.
 *
 * Parameters
 * ----------
 * buildingBoxes
 *     Array of building footprint boxes { minX, maxX, minZ, maxZ }
 * sidewalkPaths
 *     Array of sidewalk path descriptors with points and unlockGrowth
 * maxDoorways
 *     Maximum number of doorway records to return
 *
 * Returns
 * -------
 * doorways
 *     Array of doorway entries with facade, threshold, and sidewalk anchors
 */
function deriveBuildingDoorways(buildingBoxes, sidewalkPaths, maxDoorways = MAX_BUILDING_DOORWAYS) {
  if (!Array.isArray(buildingBoxes) || !Array.isArray(sidewalkPaths) || sidewalkPaths.length === 0) {
    return [];
  }

  // Precompute cumulative along-path distances for fast lookup
  const pathMeta = sidewalkPaths.map((p) => {
    const pts = Array.isArray(p?.points) ? p.points : [];
    const cumDist = [0];
    for (let i = 1; i < pts.length; i += 1) {
      const dx = pts[i].x - pts[i - 1].x;
      const dz = pts[i].z - pts[i - 1].z;
      cumDist.push(cumDist[i - 1] + Math.hypot(dx, dz));
    }
    return {
      pts,
      cumDist,
      unlockGrowth: Number.isFinite(p?.unlockGrowth) ? p.unlockGrowth : 1,
    };
  });

  const maxGap = 6.0;
  const thresholdDepth = 0.25;
  const candidates = [];

  for (let bi = 0; bi < buildingBoxes.length; bi += 1) {
    const b = buildingBoxes[bi];
    if (!b || b.maxX - b.minX < 0.8 || b.maxZ - b.minZ < 0.8) continue;

    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;

    let best = null;
    let bestGap = maxGap;

    for (let pi = 0; pi < pathMeta.length; pi += 1) {
      const { pts, cumDist, unlockGrowth } = pathMeta[pi];
      for (let si = 0; si < pts.length - 1; si += 1) {
        const ax = pts[si].x;
        const az = pts[si].z;
        const bx = pts[si + 1].x;
        const bz = pts[si + 1].z;
        const abx = bx - ax;
        const abz = bz - az;
        const abLenSq = abx * abx + abz * abz;
        if (abLenSq < 1e-6) continue;

        const t = clamp(((cx - ax) * abx + (cz - az) * abz) / abLenSq, 0, 1);
        const sideX = ax + abx * t;
        const sideZ = az + abz * t;

        // Skip sidewalk points that lie strictly inside the building footprint
        if (sideX >= b.minX && sideX <= b.maxX && sideZ >= b.minZ && sideZ <= b.maxZ) {
          continue;
        }

        const fx = clamp(sideX, b.minX, b.maxX);
        const fz = clamp(sideZ, b.minZ, b.maxZ);
        const dx = sideX - fx;
        const dz = sideZ - fz;
        const gap = Math.hypot(dx, dz);
        if (gap < 1e-3 || gap >= bestGap) continue;

        const invGap = 1 / gap;
        const nx = dx * invGap;
        const nz = dz * invGap;
        const segLen = Math.sqrt(abLenSq);

        bestGap = gap;
        best = {
          x: fx,
          z: fz,
          entryX: fx - nx * thresholdDepth,
          entryZ: fz - nz * thresholdDepth,
          sideX,
          sideZ,
          pathIndex: pi,
          dist: cumDist[si] + t * segLen,
          unlockGrowth,
        };
      }
    }

    if (best) candidates.push(best);
  }

  if (candidates.length <= maxDoorways) return candidates;

  // Stride evenly so retained doorways cover all rings and districts
  const sampled = [];
  for (let i = 0; i < maxDoorways; i += 1) {
    const idx = Math.floor((i * candidates.length) / maxDoorways);
    sampled.push(candidates[idx]);
  }
  return sampled;
}

/**
 * Convert a geometry to non-indexed form, ensure position, normal, color, and
 * uv attributes exist with matching item sizes, and drop any extra attributes
 * so mergeGeometries never fails or drops parts.
 *
 * Parameters
 * ----------
 * source
 *     Input Three.js BufferGeometry
 * fallbackColor
 *     Hex string or THREE.Color used when color attribute is absent
 *
 * Returns
 * -------
 * normalized
 *     New non-indexed BufferGeometry ready for mergeGeometries, or null
 */
function normalizeForMerge(source, fallbackColor = "#ffffff") {
  if (!source) return null;
  const posCheck = source.getAttribute("position");
  if (!posCheck || posCheck.count === 0) return null;

  const geo = source.index ? source.toNonIndexed() : source.clone();
  const pos = geo.getAttribute("position");
  const count = pos.count;

  // Ensure normal attribute exists with itemSize 3
  if (!geo.getAttribute("normal") || geo.getAttribute("normal").itemSize !== 3) {
    geo.computeVertexNormals();
    if (!geo.getAttribute("normal") || geo.getAttribute("normal").count !== count) {
      const norms = new Float32Array(count * 3);
      for (let i = 0; i < count; i += 1) {
        norms[i * 3 + 1] = 1;
      }
      geo.setAttribute("normal", new THREE.BufferAttribute(norms, 3));
    }
  }

  // Ensure uv attribute exists with itemSize 2
  const uvAttr = geo.getAttribute("uv");
  if (!uvAttr || uvAttr.itemSize !== 2 || uvAttr.count !== count) {
    const uvs = new Float32Array(count * 2);
    const normAttr = geo.getAttribute("normal");
    for (let i = 0; i < count; i += 1) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const ny = normAttr ? Math.abs(normAttr.getY(i)) : 0;
      const nx = normAttr ? Math.abs(normAttr.getX(i)) : 0;
      if (ny > 0.5) {
        uvs[i * 2] = px * 0.25;
        uvs[i * 2 + 1] = pz * 0.25;
      } else if (nx > 0.5) {
        uvs[i * 2] = pz * 0.25;
        uvs[i * 2 + 1] = py * 0.25;
      } else {
        uvs[i * 2] = px * 0.25;
        uvs[i * 2 + 1] = py * 0.25;
      }
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }

  // Ensure color attribute exists with itemSize 3
  const colorAttr = geo.getAttribute("color");
  if (!colorAttr || colorAttr.itemSize !== 3 || colorAttr.count !== count) {
    const c = fallbackColor instanceof THREE.Color ? fallbackColor : new THREE.Color(fallbackColor);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  }

  // Strip any extra non-standard attributes so all chunks match identically
  const allowed = new Set(["position", "normal", "uv", "color"]);
  const names = Object.keys(geo.attributes);
  for (let i = 0; i < names.length; i += 1) {
    if (!allowed.has(names[i])) {
      geo.deleteAttribute(names[i]);
    }
  }

  return geo;
}

/**
 * Safely normalize and merge an array of BufferGeometries into one buffer.
 *
 * Parameters
 * ----------
 * list
 *     Array of input BufferGeometry chunks
 * fallbackColor
 *     Default vertex color when missing
 *
 * Returns
 * -------
 * merged
 *     Merged BufferGeometry, or null when list is empty
 */
function safeMergeGeometries(list, fallbackColor = "#ffffff") {
  if (!Array.isArray(list) || list.length === 0) return null;
  const prepared = [];
  for (let i = 0; i < list.length; i += 1) {
    const norm = normalizeForMerge(list[i], fallbackColor);
    if (norm) prepared.push(norm);
  }
  if (prepared.length === 0) return null;
  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i += 1) {
    prepared[i].dispose();
  }
  return merged;
}

/**
 * Safely merge an array of line-segment geometries keeping only position.
 *
 * Parameters
 * ----------
 * list
 *     Array of line-segment BufferGeometries
 *
 * Returns
 * -------
 * merged
 *     Merged line geometry, or null when list is empty
 */
function safeMergeEdges(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  const prepared = [];
  for (let i = 0; i < list.length; i += 1) {
    const src = list[i];
    if (!src) continue;
    const pos = src.getAttribute("position");
    if (!pos || pos.count === 0) continue;
    const g = src.index ? src.toNonIndexed() : src.clone();
    const names = Object.keys(g.attributes);
    for (let k = 0; k < names.length; k += 1) {
      if (names[k] !== "position") g.deleteAttribute(names[k]);
    }
    prepared.push(g);
  }
  if (prepared.length === 0) return null;
  const merged = mergeGeometries(prepared, false);
  for (let i = 0; i < prepared.length; i += 1) {
    prepared[i].dispose();
  }
  return merged;
}

/**
 * Bake a vertex color and optional transform matrix onto a non-indexed copy
 * of a geometry with guaranteed position, normal, uv, and color attributes.
 *
 * Parameters
 * ----------
 * raw
 *     Source BufferGeometry
 * color
 *     Hex color string, integer, or THREE.Color
 * matrix
 *     Optional Matrix4 transform baked into vertices
 *
 * Returns
 * -------
 * baked
 *     Non-indexed BufferGeometry ready for collector storage
 */
function bakeColoredGeometry(raw, color, matrix = null) {
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  const pos = geo.getAttribute("position");
  const count = pos ? pos.count : 0;
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  if (!geo.getAttribute("uv")) {
    const uvs = new Float32Array(count * 2);
    const normAttr = geo.getAttribute("normal");
    for (let i = 0; i < count; i += 1) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const ny = normAttr ? Math.abs(normAttr.getY(i)) : 0;
      const nx = normAttr ? Math.abs(normAttr.getX(i)) : 0;
      if (ny > 0.5) {
        uvs[i * 2] = px * 0.25;
        uvs[i * 2 + 1] = pz * 0.25;
      } else if (nx > 0.5) {
        uvs[i * 2] = pz * 0.25;
        uvs[i * 2 + 1] = py * 0.25;
      } else {
        uvs[i * 2] = px * 0.25;
        uvs[i * 2 + 1] = py * 0.25;
      }
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }
  const c = color instanceof THREE.Color ? color : new THREE.Color(color ?? "#ffffff");
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Rotate a list of baked geometries around a vertical axis through (px, pz).
 *
 * Parameters
 * ----------
 * list
 *     Array of BufferGeometries
 * fromIndex
 *     First index in the array to rotate
 * px
 *     Pivot X coordinate
 * pz
 *     Pivot Z coordinate
 * rotY
 *     Yaw rotation in radians
 */
function rotateBatchSlice(list, fromIndex, px, pz, rotY) {
  if (Math.abs(rotY) < 1e-4) return;
  const t1 = new THREE.Matrix4().makeTranslation(-px, 0, -pz);
  const rot = new THREE.Matrix4().makeRotationY(rotY);
  const t2 = new THREE.Matrix4().makeTranslation(px, 0, pz);
  const m = new THREE.Matrix4().multiplyMatrices(t2, rot).multiply(t1);
  for (let i = fromIndex; i < list.length; i += 1) {
    list[i].applyMatrix4(m);
  }
}

/**
 * Clamp the vertical extent of a collector slice above baseY so decorative
 * spires, parapets, and crowns never push a low-rise infill building taller
 * than maxHeight.
 *
 * Parameters
 * ----------
 * lists
 *     Array of geometry slice descriptors { list, start }
 * baseY
 *     Ground elevation where the building base rests
 * maxHeight
 *     Maximum allowed height above baseY
 */
function capBatchSliceHeight(lists, baseY, maxHeight) {
  let maxY = baseY;
  for (let l = 0; l < lists.length; l += 1) {
    const { list, start } = lists[l];
    for (let i = start; i < list.length; i += 1) {
      const pos = list[i].getAttribute("position");
      if (!pos) continue;
      for (let k = 0; k < pos.count; k += 1) {
        const y = pos.getY(k);
        if (y > maxY) maxY = y;
      }
    }
  }
  const actualH = maxY - baseY;
  if (actualH <= maxHeight || actualH < 1e-4) return;
  const scaleY = maxHeight / actualH;
  const t1 = new THREE.Matrix4().makeTranslation(0, -baseY, 0);
  const sc = new THREE.Matrix4().makeScale(1, scaleY, 1);
  const t2 = new THREE.Matrix4().makeTranslation(0, baseY, 0);
  const m = new THREE.Matrix4().multiplyMatrices(t2, sc).multiply(t1);
  for (let l = 0; l < lists.length; l += 1) {
    const { list, start } = lists[l];
    for (let i = start; i < list.length; i += 1) {
      list[i].applyMatrix4(m);
    }
  }
}

/**
 * Create a batch collector compatible with Atlas's addStyledBuilding().
 *
 * Parameters
 * ----------
 * solidMat
 *     Optional facade material passed through to addStyledBuilding
 *
 * Returns
 * -------
 * collector
 *     Collector with solid, accent, windowsActive, windowsDormant, edges, and helpers
 */
function createStyledCollector(solidMat = null) {
  const solid = [];
  const accent = [];
  const windowsActive = [];
  const windowsDormant = [];
  const ledCrowns = [];
  const edges = [];

  /**
   * Append a transformed box geometry to a target collector array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array
   * width
   *     Box extent along X
   * height
   *     Box extent along Y
   * depth
   *     Box extent along Z
   * x
   *     Center X coordinate
   * y
   *     Center Y coordinate
   * z
   *     Center Z coordinate
   * color
   *     Hex string or THREE.Color
   * rotX
   *     Rotation around X in radians
   * rotY
   *     Rotation around Y in radians
   * rotZ
   *     Rotation around Z in radians
   * withEdges
   *     When true, also emit crease line segments
   */
  const addBox = (
    target,
    width,
    height,
    depth,
    x,
    y,
    z,
    color,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
    withEdges = false,
  ) => {
    const raw = new THREE.BoxGeometry(width, height, depth);
    REUSABLE_EULER.set(rotX, rotY, rotZ);
    REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
    REUSABLE_POS.set(x, y, z);
    REUSABLE_SCALE.set(1, 1, 1);
    REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
    target.push(bakeColoredGeometry(raw, color, REUSABLE_MAT4));
    if (withEdges) {
      const edgeGeo = new THREE.EdgesGeometry(raw, 28);
      edgeGeo.applyMatrix4(REUSABLE_MAT4);
      edges.push(edgeGeo);
    }
    raw.dispose();
  };

  /**
   * Append a transformed cylinder geometry to a target collector array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array
   * radiusTop
   *     Top radius
   * radiusBottom
   *     Bottom radius
   * height
   *     Cylinder height
   * radialSegments
   *     Circumference segments
   * x
   *     Center X coordinate
   * y
   *     Center Y coordinate
   * z
   *     Center Z coordinate
   * color
   *     Hex string or THREE.Color
   * rotX
   *     Rotation around X in radians
   * rotY
   *     Rotation around Y in radians
   * rotZ
   *     Rotation around Z in radians
   */
  const addCylinder = (
    target,
    radiusTop,
    radiusBottom,
    height,
    radialSegments,
    x,
    y,
    z,
    color,
    rotX = 0,
    rotY = 0,
    rotZ = 0,
  ) => {
    const raw = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, radialSegments);
    REUSABLE_EULER.set(rotX, rotY, rotZ);
    REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
    REUSABLE_POS.set(x, y, z);
    REUSABLE_SCALE.set(1, 1, 1);
    REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
    target.push(bakeColoredGeometry(raw, color, REUSABLE_MAT4));
    raw.dispose();
  };

  /**
   * Append a transformed cone geometry to a target collector array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array
   * radius
   *     Base radius
   * height
   *     Cone height
   * radialSegments
   *     Base facet count
   * x
   *     Center X coordinate
   * y
   *     Center Y coordinate
   * z
   *     Center Z coordinate
   * color
   *     Hex string or THREE.Color
   * rotY
   *     Rotation around Y in radians
   */
  const addCone = (target, radius, height, radialSegments, x, y, z, color, rotY = 0) => {
    const raw = new THREE.ConeGeometry(radius, height, radialSegments);
    REUSABLE_EULER.set(0, rotY, 0);
    REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
    REUSABLE_POS.set(x, y, z);
    REUSABLE_SCALE.set(1, 1, 1);
    REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
    target.push(bakeColoredGeometry(raw, color, REUSABLE_MAT4));
    raw.dispose();
  };

  /**
   * Append an arbitrary BufferGeometry transformed by a matrix.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array
   * raw
   *     Source BufferGeometry
   * color
   *     Hex string or THREE.Color
   * matrix
   *     Optional Matrix4 transform
   */
  const addGeo = (target, raw, color, matrix) => {
    target.push(bakeColoredGeometry(raw, color, matrix));
  };

  /**
   * Append edge line segments extracted from a geometry.
   *
   * Parameters
   * ----------
   * raw
   *     Source BufferGeometry
   * matrix
   *     Optional Matrix4 transform
   * thresholdAngle
   *     Crease angle threshold in degrees
   */
  const addEdges = (raw, matrix, thresholdAngle = 28) => {
    const edgeGeo = new THREE.EdgesGeometry(raw, thresholdAngle);
    if (matrix) {
      edgeGeo.applyMatrix4(matrix);
    }
    edges.push(edgeGeo);
  };

  /**
   * Dispose all temporary geometries stored in the collector arrays.
   */
  const disposeChunks = () => {
    const lists = [solid, accent, windowsActive, windowsDormant, ledCrowns, edges];
    for (let i = 0; i < lists.length; i += 1) {
      const arr = lists[i];
      for (let k = 0; k < arr.length; k += 1) {
        arr[k].dispose();
      }
      arr.length = 0;
    }
  };

  return {
    solid,
    accent,
    windowsActive,
    windowsDormant,
    ledCrowns,
    edges,
    solidMat,
    style: ZONING_STYLE,
    addBox,
    addCylinder,
    addCone,
    addGeo,
    addEdges,
    disposeChunks,
  };
}

/**
 * Accumulator that merges transformed BufferGeometry chunks into a single
 * low-draw-call non-indexed BufferGeometry with world-scaled UVs and colors.
 */
class GeometryBatch {
  /**
   * Initialize an empty geometry accumulator.
   *
   * Parameters
   * ----------
   * useColor
   *     When true, allocate and merge RGB vertex color buffers
   */
  constructor(useColor = true) {
    this.useColor = useColor;
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this._tempVec = new THREE.Vector3();
    this._tempNorm = new THREE.Vector3();
    this._normalMat = new THREE.Matrix3();
  }

  /**
   * Return whether no vertices have been accumulated.
   *
   * Returns
   * -------
   * empty
   *     True if empty
   */
  isEmpty() {
    return this.positions.length === 0;
  }

  /**
   * Append a transformed BufferGeometry tinted by colorHex.
   *
   * Parameters
   * ----------
   * source
   *     Input Three.js BufferGeometry
   * matrix
   *     Transform matrix applied to positions and normals
   * colorHex
   *     Vertex color tint
   * uvScaleX
   *     Horizontal UV scale factor
   * uvScaleY
   *     Vertical UV scale factor
   */
  add(source, matrix, colorHex = 0xffffff, uvScaleX = 1, uvScaleY = 1) {
    const geom = source.index ? source.toNonIndexed() : source;
    const posAttr = geom.getAttribute("position");
    if (!posAttr) {
      if (geom !== source) geom.dispose();
      return;
    }
    const normAttr = geom.getAttribute("normal");
    const uvAttr = geom.getAttribute("uv");
    const count = posAttr.count;
    this._normalMat.getNormalMatrix(matrix);
    const color = colorHex instanceof THREE.Color ? colorHex : new THREE.Color(colorHex);
    const v = this._tempVec;
    const n = this._tempNorm;

    for (let i = 0; i < count; i += 1) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      this.positions.push(v.x, v.y, v.z);
      if (normAttr) {
        n.fromBufferAttribute(normAttr, i).applyMatrix3(this._normalMat).normalize();
      } else {
        n.set(0, 1, 0);
      }
      this.normals.push(n.x, n.y, n.z);
      if (uvAttr) {
        this.uvs.push(uvAttr.getX(i) * uvScaleX, uvAttr.getY(i) * uvScaleY);
      } else {
        this.uvs.push(0, 0);
      }
      if (this.useColor) {
        this.colors.push(color.r, color.g, color.b);
      }
    }
    if (geom !== source) geom.dispose();
  }

  /**
   * Append an axis-aligned or Y-rotated box centered on x, z with base at y0.
   *
   * Parameters
   * ----------
   * x
   *     Center X coordinate
   * y0
   *     Bottom Y coordinate
   * z
   *     Center Z coordinate
   * width
   *     Extent along X
   * height
   *     Extent along Y
   * depth
   *     Extent along Z
   * rotY
   *     Yaw angle in radians
   * colorHex
   *     Vertex color tint
   * uvRepeat
   *     World-unit tiling multiplier for UVs
   */
  addBox(x, y0, z, width, height, depth, rotY = 0, colorHex = 0xffffff, uvRepeat = 0.2) {
    const geom = new THREE.BoxGeometry(width, height, depth);
    const posAttr = geom.getAttribute("position");
    const normAttr = geom.getAttribute("normal");
    const uvAttr = geom.getAttribute("uv");
    if (uvAttr && uvRepeat > 0) {
      for (let i = 0; i < posAttr.count; i += 1) {
        const nx = Math.abs(normAttr.getX(i));
        const ny = Math.abs(normAttr.getY(i));
        const px = posAttr.getX(i);
        const py = posAttr.getY(i);
        const pz = posAttr.getZ(i);
        if (ny > 0.5) {
          uvAttr.setXY(i, (px + width * 0.5) * uvRepeat, (pz + depth * 0.5) * uvRepeat);
        } else if (nx > 0.5) {
          uvAttr.setXY(i, (pz + depth * 0.5) * uvRepeat, (py + height * 0.5) * uvRepeat);
        } else {
          uvAttr.setXY(i, (px + width * 0.5) * uvRepeat, (py + height * 0.5) * uvRepeat);
        }
      }
    }
    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y0 + height * 0.5, z),
      new THREE.Quaternion().setFromAxisAngle(UP_AXIS, rotY),
      new THREE.Vector3(1, 1, 1),
    );
    this.add(geom, mat, colorHex, 1, 1);
    geom.dispose();
  }

  /**
   * Append a flat horizontal rectangular slab at height y.
   *
   * Parameters
   * ----------
   * x
   *     Center X coordinate
   * y
   *     Elevation of the horizontal quad
   * z
   *     Center Z coordinate
   * width
   *     Extent along X
   * depth
   *     Extent along Z
   * colorHex
   *     Vertex color tint
   * uvRepeat
   *     UV repeat per world meter
   */
  addFlatRect(x, y, z, width, depth, colorHex = 0xffffff, uvRepeat = 0.2) {
    const geom = new THREE.PlaneGeometry(width, depth);
    geom.rotateX(-Math.PI * 0.5);
    const uvAttr = geom.getAttribute("uv");
    const posAttr = geom.getAttribute("position");
    if (uvAttr && uvRepeat > 0) {
      for (let i = 0; i < posAttr.count; i += 1) {
        uvAttr.setXY(i, (posAttr.getX(i) + x) * uvRepeat, (posAttr.getZ(i) + z) * uvRepeat);
      }
    }
    const mat = new THREE.Matrix4().makeTranslation(x, y, z);
    this.add(geom, mat, colorHex, 1, 1);
    geom.dispose();
  }

  /**
   * Append a vertical cylinder with its base resting at y0.
   *
   * Parameters
   * ----------
   * x
   *     Center X coordinate
   * y0
   *     Bottom Y coordinate
   * z
   *     Center Z coordinate
   * radiusTop
   *     Top radius
   * radiusBottom
   *     Bottom radius
   * height
   *     Cylinder height
   * segments
   *     Radial segments
   * colorHex
   *     Vertex color tint
   */
  addCylinder(x, y0, z, radiusTop, radiusBottom, height, segments = 10, colorHex = 0xffffff) {
    const geom = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
    const mat = new THREE.Matrix4().makeTranslation(x, y0 + height * 0.5, z);
    this.add(geom, mat, colorHex, 1, 1);
    geom.dispose();
  }

  /**
   * Convert accumulated arrays into a Three.js BufferGeometry.
   *
   * Returns
   * -------
   * geometry
   *     Merged non-indexed BufferGeometry
   */
  toGeometry() {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geom.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geom.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    if (this.useColor) {
      geom.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    }
    return geom;
  }
}

/**
 * Add a charming low-rise commercial or mixed-use corner building strictly
 * bounded to 1.1m-2.8m into the provided styled collector.
 *
 * Parameters
 * ----------
 * col
 *     Styled geometry collector
 * params
 *     Building placement { x, y, z, w, d, h, styleKind, seed, rng, rooftopSpots }
 */
function addMonumentalSkyscraper(col, params) {
  const { x, y, z, w, d, h, styleKind, rng, rooftopSpots } = params;
  const isArtDeco = styleKind === "artdeco";
  const bodyColor = isArtDeco
    ? SKYSCRAPER_STONE_COLORS[Math.floor(rng() * SKYSCRAPER_STONE_COLORS.length)]
    : SKYSCRAPER_GLASS_COLORS[Math.floor(rng() * SKYSCRAPER_GLASS_COLORS.length)];
  const trimColor = isArtDeco ? "#8d857b" : "#4c525e";
  const balconyColor = isArtDeco ? "#7c5649" : "#383e4a";
  const metalColor = "#2a303a";
  const plinthColor = isArtDeco ? "#383e4a" : "#2f3540";
  const glassColor = isArtDeco ? "#26384b" : "#1f3246";
  const crownLedColor = LED_CROWN_PALETTE[Math.floor(rng() * LED_CROWN_PALETTE.length)];

  // Strictly clamp total height into [1.1, 2.8] so hero repo towers stay 5x-10x taller
  const targetH = clamp(h, 1.1, MAX_INFILL_HEIGHT);
  const seamGap = 0.015;
  const plinthH = 0.1;
  const corniceH = 0.045;
  const ledH = 0.035;
  const pentH = targetH >= 2.2 ? Math.min(0.19, 0.12 + rng() * 0.07) : 0.1;
  const roofCapH = 0.025;
  const fixedOverhead = plinthH + seamGap + corniceH * 2 + seamGap * 2 + ledH + pentH + roofCapH + seamGap;

  const usableH = Math.max(0.6, targetH - fixedOverhead);
  const podiumH = clamp(usableH * 0.36, 0.28, 0.68);
  const shaftTotal = Math.max(0.32, usableH - podiumH);

  // Ground podium plinth with vertical separation to prevent Z-fighting
  let curY = y;
  col.addBox(col.solid, w + 0.14, plinthH, d + 0.14, x, curY + plinthH * 0.5, z, plinthColor, 0, 0, 0, true);
  curY += plinthH + seamGap;

  col.addBox(col.solid, w, podiumH, d, x, curY + podiumH * 0.5, z, bodyColor, 0, 0, 0, true);
  col.addBox(col.windowsActive, w + 0.04, Math.max(0.15, podiumH * 0.62), d + 0.04, x, curY + podiumH * 0.48, z, glassColor);
  curY += podiumH;

  col.addBox(col.accent, w + 0.14, corniceH, d + 0.14, x, curY + corniceH * 0.5, z, trimColor);
  curY += corniceH + seamGap;

  // Build 1-2 compact upper commercial or townhome stories
  const tiers = targetH >= 2.15
    ? [
        { scale: 0.94, share: 0.6 },
        { scale: 0.84, share: 0.4 },
      ]
    : [{ scale: 0.93, share: 1.0 }];

  let topW = w;
  let topD = d;

  for (let i = 0; i < tiers.length; i += 1) {
    const tier = tiers[i];
    const tw = w * tier.scale;
    const td = d * tier.scale;
    const th = shaftTotal * tier.share;

    col.addBox(col.solid, tw, th, td, x, curY + th * 0.5, z, bodyColor, 0, 0, 0, true);

    // Glazed facade with horizontal spandrel band
    col.addBox(col.windowsActive, tw + 0.04, Math.max(0.12, th - 0.05), td + 0.04, x, curY + th * 0.5, z, glassColor);
    const slabY = curY + th * 0.18;
    col.addBox(col.accent, tw + 0.12, 0.05, td + 0.12, x, slabY, z, balconyColor);

    // Vertical corner pilasters framing the facade
    const pilasterW = isArtDeco ? 0.12 : 0.08;
    const px = tw * 0.5 + 0.025;
    const pz = td * 0.5 + 0.025;
    col.addBox(col.accent, pilasterW, th, pilasterW, x + px, curY + th * 0.5, z + pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x - px, curY + th * 0.5, z + pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x + px, curY + th * 0.5, z - pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x - px, curY + th * 0.5, z - pz, trimColor);

    curY += th;
    if (i === tiers.length - 1) {
      col.addBox(col.solid, tw + 0.14, corniceH, td + 0.14, x, curY + corniceH * 0.5, z, trimColor);
      curY += corniceH + seamGap;
    }
    topW = tw;
    topD = td;
  }

  // Subtle architectural LED roofline accent strip
  col.addBox(col.ledCrowns, topW + 0.08, ledH, topD + 0.08, x, curY + ledH * 0.5, z, crownLedColor);
  curY += ledH + seamGap;

  // Compact rooftop mechanical penthouse and cap
  const pentW = topW * 0.48;
  const pentD = topD * 0.48;
  col.addBox(col.solid, pentW, pentH, pentD, x, curY + pentH * 0.5, z, metalColor, 0, 0, 0, true);
  curY += pentH + seamGap;
  col.addBox(col.accent, pentW + 0.08, roofCapH, pentD + 0.08, x, curY + roofCapH * 0.5, z, trimColor);
  curY += roofCapH;

  if (rooftopSpots) {
    rooftopSpots.push({ x, y: curY, z, height: curY - y, kind: "hvac" });
  }
}

/**
 * Add a warm timber park bench aligned along the X or Z axis.
 *
 * Parameters
 * ----------
 * solidBatch
 *     Batch accumulator for bench geometry
 * x
 *     Center X coordinate
 * y
 *     Ground top surface Y
 * z
 *     Center Z coordinate
 * rotY
 *     Yaw rotation in radians
 */
function addParkBench(solidBatch, x, y, z, rotY) {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  solidBatch.addBox(x, y + 0.28, z, 1.35, 0.08, 0.42, rotY, "#8d5b34", 0.35);
  solidBatch.addBox(x - sin * 0.18, y + 0.46, z - cos * 0.18, 1.35, 0.26, 0.07, rotY, "#7d4f2b", 0.35);
  const legOff = 0.52;
  solidBatch.addBox(x - cos * legOff, y, z + sin * legOff, 0.09, 0.3, 0.38, rotY, "#262b30", 0.4);
  solidBatch.addBox(x + cos * legOff, y, z - sin * legOff, 0.09, 0.3, 0.38, rotY, "#262b30", 0.4);
}

const PLAZA_PROP_TYPES = Object.freeze([
  "newsstand",
  "food_kiosk",
  "cafe_parasol",
  "bistro_table",
  "bike_rack",
  "sculpture",
  "fountain_obelisk",
  "pergola_gazebo",
  "solar_shelter",
  "wayfinding_totem",
  "planter_box",
  "plaza_arch",
  "clock_pillar",
  "flowerbed",
  "bench",
  "bollard",
  "street_banner",
  "drinking_fountain",
  "trash_bin",
  "mailbox",
  "rooftop_billboard",
  "water_tower",
]);

/**
 * Append one procedural street or plaza prop into the existing per-ring batches
 * so draw calls remain minimal.
 *
 * Parameters
 * ----------
 * solidBatch
 *     GeometryBatch for architectural solids and canopies.
 * poleBatch
 *     GeometryBatch for steel poles, frames, and dark hardware.
 * glowBatch
 *     GeometryBatch for illuminated screens and accent lamps.
 * x, y, z
 *     World ground anchor position.
 * rotY
 *     Yaw rotation in radians.
 * propType
 *     Key from PLAZA_PROP_TYPES.
 * accentColor
 *     Hex color string used for awnings, flowers, and glowing panels.
 */
function addStreetAndPlazaProp(solidBatch, poleBatch, glowBatch, x, y, z, rotY, propType, accentColor = "#c45b46") {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const wx = (lx, lz) => x + lx * cos - lz * sin;
  const wz = (lx, lz) => z + lx * sin + lz * cos;

  switch (propType) {
    case "newsstand":
      solidBatch.addBox(x, y, z, 0.95, 0.85, 0.65, rotY, "#43534a", 0.35);
      solidBatch.addBox(wx(0, 0.08), y + 0.85, wz(0, 0.08), 1.15, 0.08, 0.88, rotY, accentColor, 0.25);
      glowBatch.addBox(wx(0, 0.33), y + 0.42, wz(0, 0.33), 0.72, 0.34, 0.04, rotY, "#ffe4a8", 0.1);
      break;
    case "food_kiosk":
      solidBatch.addBox(x, y, z, 1.25, 0.92, 0.82, rotY, "#d8cbb8", 0.3);
      solidBatch.addBox(x, y + 0.92, z, 1.48, 0.1, 1.08, rotY, accentColor, 0.25);
      solidBatch.addBox(wx(0, 0.45), y + 0.44, wz(0, 0.45), 1.12, 0.06, 0.24, rotY, "#7c5838", 0.2);
      glowBatch.addBox(wx(0, 0.76), y + 0.76, wz(0, 0.76), 0.96, 0.16, 0.06, rotY, "#ffcf70", 0.1);
      break;
    case "cafe_parasol":
      poleBatch.addCylinder(x, y, z, 0.03, 0.036, 1.38, 6, "#323842");
      solidBatch.addCylinder(x, y + 1.32, z, 0.12, 0.92, 0.34, 8, accentColor);
      solidBatch.addCylinder(x, y + 0.44, z, 0.28, 0.28, 0.05, 8, "#cdc5b8");
      break;
    case "bistro_table":
      poleBatch.addCylinder(x, y, z, 0.03, 0.08, 0.48, 6, "#2c3138");
      solidBatch.addCylinder(x, y + 0.48, z, 0.26, 0.26, 0.04, 8, "#dfd7c8");
      solidBatch.addBox(wx(-0.34, 0), y + 0.26, wz(-0.34, 0), 0.18, 0.05, 0.18, rotY, accentColor, 0.1);
      solidBatch.addBox(wx(0.34, 0), y + 0.26, wz(0.34, 0), 0.18, 0.05, 0.18, rotY, accentColor, 0.1);
      break;
    case "bike_rack":
      for (let i = -2; i <= 2; i += 1) {
        const bx = wx(i * 0.22, 0);
        const bz = wz(i * 0.22, 0);
        poleBatch.addBox(bx, y, bz, 0.04, 0.36, 0.28, rotY, "#4b5563", 0.1);
      }
      break;
    case "sculpture":
      solidBatch.addBox(x, y, z, 0.82, 0.22, 0.82, rotY, "#cbc5ba", 0.25);
      solidBatch.addBox(x, y + 0.22, z, 0.36, 0.95, 0.36, rotY + 0.45, accentColor, 0.2);
      solidBatch.addCylinder(x, y + 1.05, z, 0.28, 0.08, 0.56, 6, "#d4b46a");
      break;
    case "fountain_obelisk":
      solidBatch.addCylinder(x, y, z, 0.72, 0.76, 0.26, 10, "#cdc7bd");
      solidBatch.addCylinder(x, y + 0.26, z, 0.22, 0.3, 1.05, 4, "#dfd9cf");
      solidBatch.addCylinder(x, y + 1.31, z, 0.02, 0.22, 0.38, 4, "#e6dfd5");
      break;
    case "pergola_gazebo":
      for (const [lx, lz] of [[-0.75, -0.75], [0.75, -0.75], [-0.75, 0.75], [0.75, 0.75]]) {
        poleBatch.addBox(wx(lx, lz), y, wz(lx, lz), 0.09, 1.38, 0.09, rotY, "#5e4632", 0.15);
      }
      for (let i = -2; i <= 2; i += 1) {
        solidBatch.addBox(wx(0, i * 0.34), y + 1.38, wz(0, i * 0.34), 1.72, 0.07, 0.11, rotY, "#7a5b3e", 0.2);
      }
      solidBatch.addBox(x, y + 1.45, z, 1.4, 0.06, 1.4, rotY, "#4c7246", 0.25);
      break;
    case "solar_shelter":
      poleBatch.addBox(wx(-0.68, -0.22), y, wz(-0.68, -0.22), 0.08, 1.25, 0.08, rotY, "#334155", 0.1);
      poleBatch.addBox(wx(0.68, -0.22), y, wz(0.68, -0.22), 0.08, 1.25, 0.08, rotY, "#334155", 0.1);
      solidBatch.addBox(x, y + 1.25, z, 1.65, 0.08, 0.78, rotY, "#1e3a5f", 0.25);
      glowBatch.addBox(x, y + 1.2, z, 1.35, 0.03, 0.22, rotY, "#bae6fd", 0.1);
      break;
    case "wayfinding_totem":
      poleBatch.addBox(x, y, z, 0.28, 1.18, 0.12, rotY, "#262e38", 0.15);
      glowBatch.addBox(x, y + 0.42, z, 0.22, 0.62, 0.14, rotY, "#67e8f9", 0.1);
      break;
    case "planter_box":
      solidBatch.addBox(x, y, z, 0.96, 0.32, 0.48, rotY, "#9c9487", 0.25);
      solidBatch.addBox(x, y + 0.32, z, 0.84, 0.16, 0.36, rotY, "#4c7447", 0.2);
      break;
    case "plaza_arch":
      poleBatch.addBox(wx(-0.78, 0), y, wz(-0.78, 0), 0.18, 1.65, 0.18, rotY, "#b8b1a6", 0.2);
      poleBatch.addBox(wx(0.78, 0), y, wz(0.78, 0), 0.18, 1.65, 0.18, rotY, "#b8b1a6", 0.2);
      solidBatch.addBox(x, y + 1.65, z, 1.88, 0.24, 0.28, rotY, accentColor, 0.25);
      break;
    case "clock_pillar":
      poleBatch.addCylinder(x, y, z, 0.1, 0.14, 1.48, 8, "#2a303a");
      glowBatch.addBox(x, y + 1.48, z, 0.38, 0.38, 0.16, rotY, "#fef3c7", 0.15);
      break;
    case "flowerbed":
      solidBatch.addBox(x, y, z, 1.15, 0.16, 0.62, rotY, "#7a7267", 0.2);
      solidBatch.addBox(x, y + 0.16, z, 1.0, 0.1, 0.48, rotY, "#4f7a44", 0.2);
      solidBatch.addBox(wx(-0.26, 0), y + 0.26, wz(-0.26, 0), 0.22, 0.08, 0.22, rotY, accentColor, 0.1);
      solidBatch.addBox(wx(0.24, 0.04), y + 0.26, wz(0.24, 0.04), 0.22, 0.08, 0.22, rotY, "#f6c945", 0.1);
      break;
    case "bench":
      addParkBench(solidBatch, x, y, z, rotY);
      break;
    case "bollard":
      poleBatch.addCylinder(x, y, z, 0.055, 0.06, 0.48, 6, "#2c3138");
      glowBatch.addCylinder(x, y + 0.44, z, 0.058, 0.058, 0.06, 6, "#fde68a");
      break;
    case "street_banner":
      poleBatch.addCylinder(x, y, z, 0.035, 0.045, 2.05, 6, "#374151");
      solidBatch.addBox(wx(0.22, 0), y + 1.15, wz(0.22, 0), 0.38, 0.72, 0.03, rotY, accentColor, 0.15);
      break;
    case "drinking_fountain":
      poleBatch.addCylinder(x, y, z, 0.09, 0.11, 0.62, 8, "#64748b");
      solidBatch.addCylinder(x, y + 0.62, z, 0.18, 0.12, 0.09, 8, "#94a3b8");
      break;
    case "trash_bin":
      poleBatch.addCylinder(x, y, z, 0.14, 0.12, 0.48, 8, "#334155");
      solidBatch.addCylinder(x, y + 0.48, z, 0.15, 0.15, 0.04, 8, "#64748b");
      break;
    case "mailbox":
      poleBatch.addBox(x, y, z, 0.28, 0.68, 0.24, rotY, accentColor, 0.15);
      solidBatch.addBox(x, y + 0.68, z, 0.32, 0.06, 0.28, rotY, "#1e293b", 0.15);
      break;
    case "rooftop_billboard":
      poleBatch.addBox(wx(-0.32, 0), y, wz(-0.32, 0), 0.05, 0.85, 0.05, rotY, "#334155", 0.1);
      poleBatch.addBox(wx(0.32, 0), y, wz(0.32, 0), 0.05, 0.85, 0.05, rotY, "#334155", 0.1);
      glowBatch.addBox(x, y + 0.65, z, 1.05, 0.52, 0.06, rotY, accentColor, 0.15);
      break;
    case "water_tower":
      for (const [lx, lz] of [[-0.22, -0.22], [0.22, -0.22], [-0.22, 0.22], [0.22, 0.22]]) {
        poleBatch.addBox(wx(lx, lz), y, wz(lx, lz), 0.045, 0.68, 0.045, rotY, "#334155", 0.1);
      }
      solidBatch.addCylinder(x, y + 0.68, z, 0.32, 0.32, 0.58, 10, "#8c6d4e");
      solidBatch.addCylinder(x, y + 1.26, z, 0.04, 0.36, 0.24, 10, "#475569");
      break;
    default:
      addParkBench(solidBatch, x, y, z, rotY);
      break;
  }
}

/**
 * Add a matte steel streetlamp pole and warm luminaire head.
 *
 * Parameters
 * ----------
 * poleBatch
 *     Batch accumulator for dark steel lamp poles
 * lampGlowBatch
 *     Batch accumulator for glowing luminaire lenses
 * x
 *     Lamp X coordinate
 * y
 *     Base elevation Y
 * z
 *     Lamp Z coordinate
 * armDirX
 *     X component of horizontal arm direction pointing toward the street
 * armDirZ
 *     Z component of horizontal arm direction pointing toward the street
 */
function addStreetLamp(poleBatch, lampGlowBatch, x, y, z, armDirX, armDirZ) {
  const h = 3.9;
  poleBatch.addCylinder(x, y, z, 0.06, 0.11, 0.55, 8, "#262b32");
  poleBatch.addCylinder(x, y + 0.55, z, 0.04, 0.058, h - 0.55, 8, "#2d343d");
  const armLen = 0.72;
  const ax = x + armDirX * armLen * 0.5;
  const az = z + armDirZ * armLen * 0.5;
  const armYaw = Math.atan2(armDirX, armDirZ);
  poleBatch.addBox(ax, y + h - 0.05, az, 0.07, 0.07, armLen, armYaw, "#262b32", 0.2);
  const lx = x + armDirX * armLen;
  const lz = z + armDirZ * armLen;
  poleBatch.addBox(lx, y + h - 0.11, lz, 0.22, 0.09, 0.34, armYaw, "#1e2329", 0.2);
  lampGlowBatch.addBox(lx, y + h - 0.13, lz, 0.18, 0.04, 0.26, armYaw, "#ffe4ad", 0.2);
}

/**
 * Add a subtle traffic light pole with red, amber, and green signal lenses.
 *
 * Parameters
 * ----------
 * poleBatch
 *     Batch accumulator for dark steel poles and housings
 * lensBatch
 *     Batch accumulator for glowing red/amber/green signal lenses
 * x
 *     Pole X coordinate
 * y
 *     Base elevation Y
 * z
 *     Pole Z coordinate
 * rotY
 *     Facing angle around Y in radians
 */
function addTrafficLight(poleBatch, lensBatch, x, y, z, rotY) {
  const h = 3.45;
  poleBatch.addCylinder(x, y, z, 0.055, 0.08, h, 8, "#22272e");
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const hx = x + sin * 0.55;
  const hz = z + cos * 0.55;
  poleBatch.addBox(hx * 0.5 + x * 0.5, y + h - 0.08, hz * 0.5 + z * 0.5, 0.06, 0.06, 0.65, rotY, "#22272e", 0.2);
  poleBatch.addBox(hx, y + h - 0.68, hz, 0.24, 0.72, 0.22, rotY, "#191d22", 0.2);
  // Red, amber, green tiny signal lenses
  const lx = hx + sin * 0.115;
  const lz = hz + cos * 0.115;
  lensBatch.addBox(lx, y + h - 0.22, lz, 0.11, 0.11, 0.04, rotY, "#ff3b30", 0.2);
  lensBatch.addBox(lx, y + h - 0.4, lz, 0.11, 0.11, 0.04, rotY, "#ffcc00", 0.2);
  lensBatch.addBox(lx, y + h - 0.58, lz, 0.11, 0.11, 0.04, rotY, "#34c759", 0.2);
}

/**
 * Add a painted white lane directional arrow flat on the boulevard asphalt.
 *
 * Parameters
 * ----------
 * markingBatch
 *     Batch accumulator for flat road markings
 * x
 *     Center X coordinate of the arrow
 * z
 *     Center Z coordinate of the arrow
 * dirX
 *     X component of travel direction unit vector
 * dirZ
 *     Z component of travel direction unit vector
 */
function addLaneArrow(markingBatch, x, z, dirX, dirZ) {
  const y = MARKING_Y + 0.003;
  const sideX = -dirZ;
  const sideZ = dirX;
  // Shaft segment
  const sx = x - dirX * 0.28;
  const sz = z - dirZ * 0.28;
  if (Math.abs(dirZ) > 0.5) {
    markingBatch.addFlatRect(sx, y, sz, 0.14, 0.85, "#e6e4dc", 1);
    // Arrowhead bars tapering forward
    markingBatch.addFlatRect(x + dirX * 0.2, y, z + dirZ * 0.2, 0.54, 0.18, "#e6e4dc", 1);
    markingBatch.addFlatRect(x + dirX * 0.38, y, z + dirZ * 0.38, 0.34, 0.18, "#e6e4dc", 1);
    markingBatch.addFlatRect(x + dirX * 0.54, y, z + dirZ * 0.54, 0.16, 0.16, "#e6e4dc", 1);
  } else {
    markingBatch.addFlatRect(sx, y, sz, 0.85, 0.14, "#e6e4dc", 1);
    markingBatch.addFlatRect(x + dirX * 0.2, y, z + dirZ * 0.2, 0.18, 0.54, "#e6e4dc", 1);
    markingBatch.addFlatRect(x + dirX * 0.38, y, z + dirZ * 0.38, 0.18, 0.34, "#e6e4dc", 1);
    markingBatch.addFlatRect(x + dirX * 0.54, y, z + dirZ * 0.54, 0.16, 0.16, "#e6e4dc", 1);
  }
  void sideX;
  void sideZ;
}

/**
 * Add a raised concrete center median island with stone curbs and manicured
 * dark-green shrub planters along a wide main boulevard segment.
 *
 * Parameters
 * ----------
 * curbBatch
 *     Batch accumulator for raised concrete curb slabs
 * shrubBatch
 *     Batch accumulator for dark-green shrub planter beds
 * x
 *     Center X coordinate
 * z
 *     Center Z coordinate
 * length
 *     Length of the median island along the boulevard axis
 * alongZ
 *     True when the boulevard runs North-South, false for East-West
 */
function addMedianIsland(curbBatch, shrubBatch, x, z, length, alongZ) {
  const islandW = 0.65;
  const curbH = 0.16;
  const w = alongZ ? islandW : length;
  const d = alongZ ? length : islandW;
  curbBatch.addBox(x, ASPHALT_Y, z, w, curbH, d, 0, "#686e78", 0.35);

  const planterLen = Math.max(1.2, length - 0.7);
  const planterW = 0.42;
  const pw = alongZ ? planterW : planterLen;
  const pd = alongZ ? planterLen : planterW;
  shrubBatch.addBox(x, ASPHALT_Y + curbH, z, pw, 0.18, pd, 0, "#26472c", 0.4);

  const bushCount = Math.max(2, Math.floor(planterLen / 1.45));
  for (let i = 0; i < bushCount; i += 1) {
    const t = bushCount === 1 ? 0 : i / (bushCount - 1) - 0.5;
    const off = t * (planterLen - 0.65);
    const bx = alongZ ? x : x + off;
    const bz = alongZ ? z + off : z;
    const bushCol = i % 2 === 0 ? "#2e5432" : "#38633b";
    shrubBatch.addBox(bx, ASPHALT_Y + curbH + 0.12, bz, 0.34, 0.24, 0.34, 0, bushCol, 0.45);
  }
}

/**
 * Add an overhead dark-steel avenue gantry sign spanning a main boulevard.
 *
 * Parameters
 * ----------
 * poleBatch
 *     Batch accumulator for dark steel columns and overhead truss
 * glowBatch
 *     Batch accumulator for subtle overhead sign illumination strips
 * x
 *     Center X coordinate of the boulevard cross-section
 * z
 *     Center Z coordinate of the boulevard cross-section
 * spanWidth
 *     Full roadway width to span between curb-side columns
 * alongZ
 *     True when the roadway runs North-South, false for East-West
 */
function addOverheadGantry(poleBatch, glowBatch, x, z, spanWidth, alongZ) {
  const clearY = 3.65;
  const postOff = spanWidth * 0.5 + 0.42;
  const trussLen = spanWidth + 1.05;
  const signPanelW = Math.min(3.2, spanWidth * 0.58);

  if (alongZ) {
    poleBatch.addCylinder(x - postOff, SIDEWALK_TOP_Y, z, 0.1, 0.13, clearY + 0.55, 8, "#232830");
    poleBatch.addCylinder(x + postOff, SIDEWALK_TOP_Y, z, 0.1, 0.13, clearY + 0.55, 8, "#232830");
    poleBatch.addBox(x, clearY, z, trussLen, 0.22, 0.24, 0, "#262c36", 0.3);
    poleBatch.addBox(x, clearY + 0.24, z, signPanelW, 0.68, 0.12, 0, "#1d4234", 0.3);
    glowBatch.addBox(x, clearY + 0.18, z + 0.08, signPanelW - 0.22, 0.06, 0.04, 0, "#d8f0ff", 0.2);
    glowBatch.addBox(x, clearY + 0.18, z - 0.08, signPanelW - 0.22, 0.06, 0.04, 0, "#d8f0ff", 0.2);
  } else {
    poleBatch.addCylinder(x, SIDEWALK_TOP_Y, z - postOff, 0.1, 0.13, clearY + 0.55, 8, "#232830");
    poleBatch.addCylinder(x, SIDEWALK_TOP_Y, z + postOff, 0.1, 0.13, clearY + 0.55, 8, "#232830");
    poleBatch.addBox(x, clearY, z, 0.24, 0.22, trussLen, 0, "#262c36", 0.3);
    poleBatch.addBox(x, clearY + 0.24, z, 0.12, 0.68, signPanelW, 0, "#1d4234", 0.3);
    glowBatch.addBox(x + 0.08, clearY + 0.18, z, 0.04, 0.06, signPanelW - 0.22, 0, "#d8f0ff", 0.2);
    glowBatch.addBox(x - 0.08, clearY + 0.18, z, 0.04, 0.06, signPanelW - 0.22, 0, "#d8f0ff", 0.2);
  }
}

/**
 * Add a warm-lit glass bus-stop shelter aligned cleanly along an avenue sidewalk.
 *
 * Parameters
 * ----------
 * poleBatch
 *     Batch accumulator for dark steel shelter frame and bench
 * glowBatch
 *     Batch accumulator for warm interior light strips and glowing ad panel
 * x
 *     Shelter center X coordinate
 * y
 *     Sidewalk top elevation Y
 * z
 *     Shelter center Z coordinate
 * alongZ
 *     True when the shelter runs parallel to the Z axis, false for X axis
 * faceSign
 *     +1 or -1 indicating which side faces the roadway
 */
function addBusStopShelter(poleBatch, glowBatch, x, y, z, alongZ, faceSign) {
  const len = 2.45;
  const depth = 0.72;
  const roofH = 1.85;
  const rotY = alongZ ? 0 : Math.PI * 0.5;
  const backOff = -faceSign * (depth * 0.44);

  if (alongZ) {
    poleBatch.addBox(x, y + roofH, z, depth + 0.18, 0.08, len + 0.16, 0, "#252b34", 0.3);
    poleBatch.addBox(x + backOff, y, z - len * 0.42, 0.07, roofH, 0.07, 0, "#2a313b", 0.3);
    poleBatch.addBox(x + backOff, y, z + len * 0.42, 0.07, roofH, 0.07, 0, "#2a313b", 0.3);
    poleBatch.addBox(x + backOff, y + 0.12, z, 0.04, roofH - 0.16, len * 0.8, 0, "#465a6e", 0.3);
    poleBatch.addBox(x + backOff * 0.55, y + 0.36, z, 0.26, 0.07, len * 0.58, 0, "#6d4c32", 0.35);
    // Warm-lit shelter ceiling strip and illuminated transit ad box
    glowBatch.addBox(x, y + roofH - 0.06, z, 0.22, 0.05, len - 0.32, 0, "#ffd890", 0.2);
    glowBatch.addBox(x + backOff, y + 0.34, z - len * 0.42 + 0.16, 0.06, 1.12, 0.28, 0, "#ffcf7c", 0.2);
  } else {
    poleBatch.addBox(x, y + roofH, z, len + 0.16, 0.08, depth + 0.18, 0, "#252b34", 0.3);
    poleBatch.addBox(x - len * 0.42, y, z + backOff, 0.07, roofH, 0.07, 0, "#2a313b", 0.3);
    poleBatch.addBox(x + len * 0.42, y, z + backOff, 0.07, roofH, 0.07, 0, "#2a313b", 0.3);
    poleBatch.addBox(x, y + 0.12, z + backOff, len * 0.8, roofH - 0.16, 0.04, 0, "#465a6e", 0.3);
    poleBatch.addBox(x, y + 0.36, z + backOff * 0.55, len * 0.58, 0.07, 0.26, 0, "#6d4c32", 0.35);
    glowBatch.addBox(x, y + roofH - 0.06, z, len - 0.32, 0.05, 0.22, 0, "#ffd890", 0.2);
    glowBatch.addBox(x - len * 0.42 + 0.16, y + 0.34, z + backOff, 0.28, 1.12, 0.06, 0, "#ffcf7c", 0.2);
  }
  void rotY;
}

/**
 * Append a sleek elevated concrete metro rail viaduct and warm-lit covered
 * central station canopy spanning along an East-West avenue corridor.
 *
 * Parameters
 * ----------
 * concreteBatch
 *     GeometryBatch for viaduct deck, safety rails, piers, and station canopy
 * steelBatch
 *     GeometryBatch for running rails and station columns
 * glowBatch
 *     GeometryBatch for warm station strip lights and canopy glazing glow
 * corridorZ
 *     Z coordinate of the East-West boulevard centerline
 * xStart
 *     West endpoint X coordinate
 * xEnd
 *     East endpoint X coordinate
 * pierXs
 *     Array of X coordinates for slender concrete support piers
 * deckY
 *     Top elevation of the running guideway deck
 */
function addElevatedMetroViaduct(concreteBatch, steelBatch, glowBatch, corridorZ, xStart, xEnd, pierXs, deckY) {
  const spanLen = xEnd - xStart;
  if (spanLen < 10) return;
  const cx = (xStart + xEnd) * 0.5;
  const deckW = 2.35;
  const deckThick = 0.54;
  const deckBottom = deckY - deckThick;

  // Main box-girder guideway deck
  concreteBatch.addBox(cx, deckBottom, corridorZ, spanLen, deckThick, deckW, 0, "#b8bcc2", 0.18);
  // Subtle soffit spine beam
  concreteBatch.addBox(cx, deckBottom - 0.34, corridorZ, spanLen, 0.34, deckW * 0.58, 0, "#9ca2ab", 0.18);

  // Low concrete safety parapet rails along both sides
  const railH = 0.58;
  const railT = 0.18;
  const railOffZ = deckW * 0.5 - railT * 0.5;
  concreteBatch.addBox(cx, deckY, corridorZ - railOffZ, spanLen, railH, railT, 0, "#cfd3d8", 0.2);
  concreteBatch.addBox(cx, deckY, corridorZ + railOffZ, spanLen, railH, railT, 0, "#cfd3d8", 0.2);

  // Twin steel guideway running rails
  steelBatch.addBox(cx, deckY, corridorZ - 0.48, spanLen, 0.08, 0.1, 0, "#3a4048", 0.25);
  steelBatch.addBox(cx, deckY, corridorZ + 0.48, spanLen, 0.08, 0.1, 0, "#3a4048", 0.25);

  // Slender concrete T-piers descending to ground
  for (let i = 0; i < pierXs.length; i += 1) {
    const px = pierXs[i];
    concreteBatch.addBox(px, 0, corridorZ, 0.72, deckBottom - 0.28, 0.84, 0, "#a8aeb6", 0.2);
    concreteBatch.addBox(px, deckBottom - 0.48, corridorZ, 0.96, 0.48, deckW * 0.92, 0, "#b4bac2", 0.2);
  }

  // Covered warm-lit metro station canopy centered on the viaduct
  const stLen = Math.min(13.5, spanLen * 0.22);
  const stPlatW = 1.45;
  const canopyH = 2.65;
  const northPlatZ = corridorZ - deckW * 0.5 - stPlatW * 0.5;
  const southPlatZ = corridorZ + deckW * 0.5 + stPlatW * 0.5;
  const totalW = deckW + stPlatW * 2 + 0.45;

  // Platform slabs
  concreteBatch.addBox(cx, deckY - 0.28, northPlatZ, stLen, 0.34, stPlatW, 0, "#c8ccd2", 0.24);
  concreteBatch.addBox(cx, deckY - 0.28, southPlatZ, stLen, 0.34, stPlatW, 0, "#c8ccd2", 0.24);

  // Canopy columns along platform outer edges
  const colOffsets = [-stLen * 0.42, -stLen * 0.14, stLen * 0.14, stLen * 0.42];
  for (let i = 0; i < colOffsets.length; i += 1) {
    const ox = cx + colOffsets[i];
    steelBatch.addCylinder(ox, deckY + 0.06, northPlatZ - stPlatW * 0.32, 0.065, 0.08, canopyH, 6, "#2c323b");
    steelBatch.addCylinder(ox, deckY + 0.06, southPlatZ + stPlatW * 0.32, 0.065, 0.08, canopyH, 6, "#2c323b");
  }

  // Sleek cantilevered roof canopy and curved spine crown
  concreteBatch.addBox(cx, deckY + canopyH, corridorZ, stLen + 0.9, 0.22, totalW, 0, "#dce0e6", 0.22);
  steelBatch.addBox(cx, deckY + canopyH + 0.22, corridorZ, stLen + 0.4, 0.12, totalW * 0.45, 0, "#3a424d", 0.25);

  // Warm-lit station interior strip lights and glowing edge fascia
  glowBatch.addBox(cx, deckY + canopyH - 0.08, northPlatZ, stLen - 0.8, 0.08, 0.34, 0, "#ffd280", 0.2);
  glowBatch.addBox(cx, deckY + canopyH - 0.08, southPlatZ, stLen - 0.8, 0.08, 0.34, 0, "#ffd280", 0.2);
  glowBatch.addBox(cx, deckY + 0.08, northPlatZ - stPlatW * 0.42, stLen - 0.9, 1.05, 0.08, 0, "#ffc86b", 0.2);
  glowBatch.addBox(cx, deckY + 0.08, southPlatZ + stPlatW * 0.42, stLen - 0.9, 1.05, 0.08, 0, "#ffc86b", 0.2);
  glowBatch.addBox(cx, deckY + canopyH + 0.02, corridorZ - totalW * 0.5 - 0.02, stLen + 0.9, 0.1, 0.06, 0, "#ffd280", 0.2);
  glowBatch.addBox(cx, deckY + canopyH + 0.02, corridorZ + totalW * 0.5 + 0.02, stLen + 0.9, 0.1, 0.06, 0, "#ffd280", 0.2);
}

/**
 * Append a sculpted steel A-frame support structure for the rotating Ferris
 * wheel, oriented along yaw with the wheel axle hub at (cx, hubY, cz).
 *
 * Parameters
 * ----------
 * concreteBatch
 *     GeometryBatch for base plinth pads
 * steelBatch
 *     GeometryBatch for angled A-frame legs, bracing, and axle collar
 * glowBatch
 *     GeometryBatch for hub accent rings
 * cx
 *     Wheel center X coordinate
 * baseY
 *     Ground top elevation beneath the support legs
 * cz
 *     Wheel center Z coordinate
 * hubY
 *     Axle hub elevation Y
 * yaw
 *     Horizontal rotation angle around Y in radians
 */
function addFerrisWheelAFrame(concreteBatch, steelBatch, glowBatch, cx, baseY, cz, hubY, yaw = 0) {
  const height = hubY - baseY;
  const footSpan = 3.2;
  const axleHalf = 1.15;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);

  /**
   * Transform a local (lx, lz) offset around (cx, cz) by yaw.
   */
  const toWorld = (lx, lz) => ({
    x: cx + lx * cos + lz * sin,
    z: cz - lx * sin + lz * cos,
  });

  /**
   * Append an oriented cylindrical strut between two 3D points.
   */
  const addStrut = (ax, ay, az, bx, by, bz, rTop, rBot, color) => {
    const start = new THREE.Vector3(ax, ay, az);
    const end = new THREE.Vector3(bx, by, bz);
    const dir = new THREE.Vector3().subVectors(end, start);
    const len = dir.length();
    if (len < 0.05) return;
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(UP_AXIS, dir.normalize());
    const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
    const cyl = new THREE.CylinderGeometry(rTop, rBot, len, 6);
    steelBatch.add(cyl, mat, color, 1, 1);
    cyl.dispose();
  };

  for (const side of [-1, 1]) {
    const zOff = side * axleHalf;
    const leftFoot = toWorld(-footSpan, zOff);
    const rightFoot = toWorld(footSpan, zOff);
    const hub = toWorld(0, zOff);

    // Concrete foundation plinth pads
    concreteBatch.addBox(leftFoot.x, baseY, leftFoot.z, 0.9, 0.42, 0.9, yaw, "#c2c6cc", 0.3);
    concreteBatch.addBox(rightFoot.x, baseY, rightFoot.z, 0.9, 0.42, 0.9, yaw, "#c2c6cc", 0.3);

    // Sculpted angled tubular steel A-frame legs
    addStrut(leftFoot.x, baseY + 0.32, leftFoot.z, hub.x, hubY, hub.z, 0.14, 0.24, "#dde3ec");
    addStrut(rightFoot.x, baseY + 0.32, rightFoot.z, hub.x, hubY, hub.z, 0.14, 0.24, "#dde3ec");

    // Horizontal cross-bracing tie bar midway up the A-frame
    const midY = baseY + height * 0.46;
    const midSpan = footSpan * (1 - 0.46);
    const leftMid = toWorld(-midSpan, zOff);
    const rightMid = toWorld(midSpan, zOff);
    addStrut(leftMid.x, midY, leftMid.z, rightMid.x, midY, rightMid.z, 0.08, 0.08, "#9aa6b5");
  }

  // Horizontal axle shaft spanning between both A-frame peaks
  const hubA = toWorld(0, -axleHalf - 0.28);
  const hubB = toWorld(0, axleHalf + 0.28);
  addStrut(hubA.x, hubY, hubA.z, hubB.x, hubY, hubB.z, 0.22, 0.22, "#454e59");

  // Glowing LED accent collar around the central axle hub
  const hubGlowA = toWorld(0, -axleHalf - 0.05);
  const hubGlowB = toWorld(0, axleHalf + 0.05);
  glowBatch.addBox(hubGlowA.x, hubY - 0.32, hubGlowA.z, 0.64, 0.64, 0.12, yaw, "#5ce8ff", 0.2);
  glowBatch.addBox(hubGlowB.x, hubY - 0.32, hubGlowB.z, 0.64, 0.64, 0.12, yaw, "#5ce8ff", 0.2);
}

const PARKED_CAR_COLORS = Object.freeze([
  "#3a4450",
  "#6b727a",
  "#2c3238",
  "#5a4a42",
  "#3b4d5a",
  "#7c7870",
  "#4a3538",
  "#3f4f46",
]);

/**
 * Append a sleek muted-color parked sedan into two shared geometry batches
 * so all curbside parked cars render in only two draw calls.
 *
 * Parameters
 * ----------
 * bodyBatch
 *     GeometryBatch for car chassis, cabin shell, and dark tires
 * glassBatch
 *     GeometryBatch for tinted cabin glazing and subtle trim
 * x
 *     Center X coordinate on the roadway
 * y
 *     Asphalt top elevation Y
 * z
 *     Center Z coordinate on the roadway
 * rotY
 *     Heading angle around Y in radians (0 aligns length along Z)
 * colorHex
 *     Muted body paint hex string
 */
function addParkedCar(bodyBatch, glassBatch, x, y, z, rotY, colorHex) {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const bodyLen = 2.08;
  const bodyW = 0.94;
  const bodyH = 0.38;
  const wheelY = y + 0.14;

  // Lower body shell slightly above ground for clear wheels
  bodyBatch.addBox(x, y + 0.15, z, bodyW, bodyH, bodyLen, rotY, colorHex, 0.4);
  // Subtle roofed cabin set slightly toward the rear
  const cabOff = -0.14;
  const cx = x + sin * cabOff;
  const cz = z + cos * cabOff;
  bodyBatch.addBox(cx, y + 0.53, cz, bodyW - 0.14, 0.31, 1.06, rotY, colorHex, 0.4);
  glassBatch.addBox(cx, y + 0.56, cz, bodyW - 0.1, 0.2, 0.96, rotY, "#1e2936", 0.3);

  // Four low-profile dark tires tucked beneath body corners
  const wxOff = bodyW * 0.44;
  const wzOff = bodyLen * 0.31;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const lx = sx * wxOff;
      const lz = sz * wzOff;
      const wx = x + lx * cos + lz * sin;
      const wz = z - lx * sin + lz * cos;
      bodyBatch.addBox(wx, wheelY - 0.13, wz, 0.16, 0.26, 0.34, rotY, "#181b20", 0.3);
    }
  }
}

/**
 * Append a strictly 90-degree orthogonal native street extension connecting a
 * hero district pad edge to an open orthogonal avenue.
 *
 * Parameters
 * ----------
 * asphaltBatch
 *     GeometryBatch for roadway asphalt at ASPHALT_Y
 * sidewalkBatch
 *     GeometryBatch for granite curb trims and flanking sidewalks
 * markingBatch
 *     GeometryBatch for white dashed lane lines, edge lines, and crosswalks
 * poleBatch
 *     GeometryBatch for flanking streetlamp poles
 * lampGlowBatch
 *     GeometryBatch for warm streetlamp glow lenses
 * ax
 *     Start X coordinate
 * az
 *     Start Z coordinate
 * bx
 *     End X coordinate
 * bz
 *     End Z coordinate
 * addCrosswalkEnd
 *     When true, paint zebra crosswalk stripes at the (bx, bz) avenue junction
 * isDryLand
 *     Dry-land predicate preventing placement over water
 * streetW
 *     Asphalt roadway width in meters
 */
function addOrthogonalConnectorSegment(
  asphaltBatch,
  sidewalkBatch,
  markingBatch,
  poleBatch,
  lampGlowBatch,
  ax,
  az,
  bx,
  bz,
  addCrosswalkEnd,
  isDryLand,
  streetW = 3.6,
) {
  const dx = bx - ax;
  const dz = bz - az;
  const isAlongX = Math.abs(dx) >= Math.abs(dz);
  const len = isAlongX ? Math.abs(dx) : Math.abs(dz);
  if (len < 0.6) return;

  const mx = (ax + bx) * 0.5;
  const mz = (az + bz) * 0.5;
  const hw = streetW * 0.5;
  const curbW = 0.18;
  const walkW = 0.85;
  const curbOff = hw + curbW * 0.5;
  const walkOff = hw + curbW + walkW * 0.5;
  const apronSize = streetW + 0.8;

  // Flush asphalt junction aprons merge connectors cleanly into avenues and pads
  if (isDryLand(ax, az)) {
    asphaltBatch.addFlatRect(ax, ASPHALT_Y + 0.002, az, apronSize, apronSize, "#20242c", 0.48);
  }
  if (isDryLand(bx, bz)) {
    asphaltBatch.addFlatRect(bx, ASPHALT_Y + 0.002, bz, apronSize, apronSize, "#20242c", 0.48);
  }

  if (isAlongX) {
    asphaltBatch.addFlatRect(mx, ASPHALT_Y, mz, len, streetW, "#242830", 0.48);

    // Granite curbs and raised sidewalks on north and south flanks
    for (const side of [-1, 1]) {
      sidewalkBatch.addBox(mx, 0.02, mz + side * curbOff, len, SIDEWALK_THICKNESS, curbW, 0, "#a8a39b", 0.52);
      sidewalkBatch.addBox(mx, 0, mz + side * walkOff, len, SIDEWALK_THICKNESS, walkW, 0, "#c8c5bd", 0.52);
    }

    // White edge curb lines
    markingBatch.addFlatRect(mx, MARKING_Y, mz - hw + 0.14, len, 0.06, "#d8d8d2", 1);
    markingBatch.addFlatRect(mx, MARKING_Y, mz + hw - 0.14, len, 0.06, "#d8d8d2", 1);

    // Center white dashed lane markings
    const xMin = Math.min(ax, bx);
    const xMax = Math.max(ax, bx);
    const dashLen = 1.2;
    const dashGap = 1.0;
    for (let x = xMin + 0.5; x + dashLen < xMax - 0.5; x += dashLen + dashGap) {
      markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, mz, dashLen, 0.08, "#eceae2", 1);
    }

    // Zebra crosswalk at the avenue junction end
    if (addCrosswalkEnd && len >= 1.2) {
      const dirX = Math.sign(dx) || 1;
      const bandX = bx - dirX * 0.55;
      const stripeCount = 4;
      for (let s = 0; s < stripeCount; s += 1) {
        const sz = mz - hw + 0.35 + ((streetW - 0.7) * s) / (stripeCount - 1);
        if (isDryLand(bandX, sz)) {
          markingBatch.addFlatRect(bandX, MARKING_Y + 0.002, sz, 0.72, 0.22, "#eceae2", 1);
        }
      }
    }

    // Dual-sided streetlamps matching native avenue rhythm
    if (len >= 4.5) {
      const lampOffset = hw + curbW + 0.35;
      if (isDryLand(mx, mz - lampOffset)) {
        addStreetLamp(poleBatch, lampGlowBatch, mx, SIDEWALK_TOP_Y, mz - lampOffset, 0, 1);
      }
      if (isDryLand(mx, mz + lampOffset)) {
        addStreetLamp(poleBatch, lampGlowBatch, mx, SIDEWALK_TOP_Y, mz + lampOffset, 0, -1);
      }
    }
  } else {
    asphaltBatch.addFlatRect(mx, ASPHALT_Y, mz, streetW, len, "#242830", 0.48);

    // Granite curbs and raised sidewalks on west and east flanks
    for (const side of [-1, 1]) {
      sidewalkBatch.addBox(mx + side * curbOff, 0.02, mz, curbW, SIDEWALK_THICKNESS, len, 0, "#a8a39b", 0.52);
      sidewalkBatch.addBox(mx + side * walkOff, 0, mz, walkW, SIDEWALK_THICKNESS, len, 0, "#c8c5bd", 0.52);
    }

    // White edge curb lines
    markingBatch.addFlatRect(mx - hw + 0.14, MARKING_Y, mz, 0.06, len, "#d8d8d2", 1);
    markingBatch.addFlatRect(mx + hw - 0.14, MARKING_Y, mz, 0.06, len, "#d8d8d2", 1);

    // Center white dashed lane markings
    const zMin = Math.min(az, bz);
    const zMax = Math.max(az, bz);
    const dashLen = 1.2;
    const dashGap = 1.0;
    for (let z = zMin + 0.5; z + dashLen < zMax - 0.5; z += dashLen + dashGap) {
      markingBatch.addFlatRect(mx, MARKING_Y, z + dashLen * 0.5, 0.08, dashLen, "#eceae2", 1);
    }

    // Zebra crosswalk at the avenue junction end
    if (addCrosswalkEnd && len >= 1.2) {
      const dirZ = Math.sign(dz) || 1;
      const bandZ = bz - dirZ * 0.55;
      const stripeCount = 4;
      for (let s = 0; s < stripeCount; s += 1) {
        const sx = mx - hw + 0.35 + ((streetW - 0.7) * s) / (stripeCount - 1);
        if (isDryLand(sx, bandZ)) {
          markingBatch.addFlatRect(sx, MARKING_Y + 0.002, bandZ, 0.22, 0.72, "#eceae2", 1);
        }
      }
    }

    // Dual-sided streetlamps matching native avenue rhythm
    if (len >= 4.5) {
      const lampOffset = hw + curbW + 0.35;
      if (isDryLand(mx - lampOffset, mz)) {
        addStreetLamp(poleBatch, lampGlowBatch, mx - lampOffset, SIDEWALK_TOP_Y, mz, 1, 0);
      }
      if (isDryLand(mx + lampOffset, mz)) {
        addStreetLamp(poleBatch, lampGlowBatch, mx + lampOffset, SIDEWALK_TOP_Y, mz, -1, 0);
      }
    }
  }
}

/**
 * Create the complete monumental 90-degree orthogonal metropolis fabric.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing districts, districtPositions,
 *     buildingFootprints, cityRadius, heightAt, seed, and visualSeed
 *
 * Returns
 * -------
 * fabric
 *     Object with group, trafficLoops, sidewalkPaths, fountainPos,
 *     lampPositions, trafficLightPositions, rooftopSpots, roadPolylines,
 *     buildingBoxes, doorways, setGrowth, setNight, setWetness, update, stats, and dispose
 */
export function createBustlingCityFabric(options = {}) {
  const {
    districts = [],
    districtPositions = [],
    buildingFootprints = [],
    cityRadius = 42,
    heightAt = () => 0,
    sampleLand = null,
    waterLevel = -0.7,
    seed = 42,
    visualSeed,
  } = options;

  /**
   * Test whether a single world (x, z) point sits safely on dry land above
   * the water level and outside river, lake, and coastal margins.
   *
   * Parameters
   * ----------
   * x
   *     World X coordinate
   * z
   *     World Z coordinate
   *
   * Returns
   * -------
   * dry
   *     True when the location is safe for roads, parks, and buildings
   */
  function isDryLand(x, z) {
    if (typeof sampleLand === "function") {
      const s = sampleLand(x, z);
      return Boolean(
        s &&
          s.height > waterLevel + 0.45 &&
          (s.river ?? 0) < 0.02 &&
          (s.lake ?? 0) < 0.04 &&
          (s.coast ?? -99) < -10,
      );
    }
    return heightAt(x, z) > waterLevel + 0.45;
  }

  /**
   * Test whether an axis-aligned 2D box is strictly on dry land by sampling
   * its center and all four corners.
   *
   * Parameters
   * ----------
   * minX
   *     Minimum X bound
   * maxX
   *     Maximum X bound
   * minZ
   *     Minimum Z bound
   * maxZ
   *     Maximum Z bound
   *
   * Returns
   * -------
   * dry
   *     True when center and all corners are dry land
   */
  function isBoxDry(minX, maxX, minZ, maxZ) {
    const cx = (minX + maxX) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    return (
      isDryLand(cx, cz) &&
      isDryLand(minX, minZ) &&
      isDryLand(maxX, minZ) &&
      isDryLand(minX, maxZ) &&
      isDryLand(maxX, maxZ)
    );
  }

  /**
   * Test whether samples along a horizontal segment remain on dry land.
   *
   * Parameters
   * ----------
   * ax
   *     Start X coordinate
   * az
   *     Start Z coordinate
   * bx
   *     End X coordinate
   * bz
   *     End Z coordinate
   * steps
   *     Number of interpolation steps along the segment
   *
   * Returns
   * -------
   * dry
   *     True when every sample along the segment is dry land
   */
  function isSegmentDry(ax, az, bx, bz, steps = 6) {
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      if (!isDryLand(ax + (bx - ax) * t, az + (bz - az) * t)) {
        return false;
      }
    }
    return true;
  }

  const effectiveSeed = Number.isFinite(visualSeed)
    ? visualSeed
    : Number.isFinite(seed)
      ? seed
      : 42;
  const rng = createRng(effectiveSeed);
  const obstacles = buildObstacles(buildingFootprints, districtPositions);
  const textures = getZoningPbrTextures();

  const group = new THREE.Group();
  group.name = "bustling-city-fabric";

  const ringGroundGroups = Array.from({ length: 4 }, (_, i) => {
    const g = new THREE.Group();
    g.name = `metro-ring-ground-${i}`;
    return g;
  });
  const ringFixtureGroups = Array.from({ length: 4 }, (_, i) => {
    const g = new THREE.Group();
    g.name = `metro-ring-fixtures-${i}`;
    return g;
  });
  const parkGroup = new THREE.Group();
  parkGroup.name = "metro-central-park";
  const metroViaductGroup = new THREE.Group();
  metroViaductGroup.name = "metro-elevated-viaduct";
  const ferrisGroup = new THREE.Group();
  ferrisGroup.name = "metro-ferris-aframe";
  const ledCrownGroup = new THREE.Group();
  ledCrownGroup.name = "metro-led-crowns";
  const buildingRoot = new THREE.Group();
  buildingRoot.name = "metro-buildings";

  group.add(
    ...ringGroundGroups,
    ...ringFixtureGroups,
    parkGroup,
    metroViaductGroup,
    ferrisGroup,
    ledCrownGroup,
    buildingRoot,
  );

  const ownedGeometries = [];
  const ownedMaterials = [];

  /**
   * Track a material for clean disposal.
   *
   * Parameters
   * ----------
   * mat
   *     Three.js material instance
   *
   * Returns
   * -------
   * material
   *     The registered material
   */
  function trackMat(mat) {
    ownedMaterials.push(mat);
    return mat;
  }

  /**
   * Create a mesh from a BufferGeometry, register ownership, and attach shadows.
   *
   * Parameters
   * ----------
   * geo
   *     BufferGeometry to wrap
   * mat
   *     Material to apply
   * name
   *     Debug mesh name
   * castShadow
   *     Enable shadow casting
   * receiveShadow
   *     Enable shadow receiving
   *
   * Returns
   * -------
   * mesh
   *     Created THREE.Mesh or null when geometry is missing
   */
  function registerGeoMesh(geo, mat, name, castShadow = false, receiveShadow = false) {
    if (!geo) return null;
    ownedGeometries.push(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }

  /**
   * Build a mesh from a GeometryBatch accumulator and register ownership.
   *
   * Parameters
   * ----------
   * batch
   *     GeometryBatch instance
   * mat
   *     Material to apply
   * name
   *     Debug mesh name
   * castShadow
   *     Enable shadow casting
   * receiveShadow
   *     Enable shadow receiving
   *
   * Returns
   * -------
   * mesh
   *     Created THREE.Mesh or null if batch is empty
   */
  function registerBatchMesh(batch, mat, name, castShadow = false, receiveShadow = false) {
    if (batch.isEmpty()) return null;
    return registerGeoMesh(batch.toGeometry(), mat, name, castShadow, receiveShadow);
  }

  // Shared PBR materials
  const concreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(CONCRETE_DAY_COLOR),
      map: textures?.concreteMap ?? null,
      normalMap: textures?.concreteNormal ?? null,
      roughness: 0.88,
      metalness: 0.04,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    }),
  );

  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures?.asphaltMap ?? null,
      normalMap: textures?.asphaltNormal ?? null,
      roughness: 0.42,
      metalness: 0.08,
      envMapIntensity: 1.55,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: 0,
    }),
  );

  const markingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.FrontSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );

  const sidewalkMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures?.pavingMap ?? null,
      normalMap: textures?.pavingNormal ?? null,
      roughness: 0.86,
      metalness: 0.03,
    }),
  );

  const grassMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures?.grassMap ?? null,
      normalMap: textures?.grassNormal ?? null,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  const waterMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x3b8ea5,
      roughness: 0.14,
      metalness: 0.25,
      transparent: true,
      opacity: 0.86,
    }),
  );

  const fixtureMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.65,
      metalness: 0.45,
    }),
  );

  const lampGlowMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: new THREE.Color("#ffd580"),
      emissiveIntensity: 0.35,
      roughness: 0.3,
    }),
  );

  const signalLensMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: new THREE.Color("#ffffff"),
      emissiveIntensity: 0.65,
      roughness: 0.25,
    }),
  );

  const solidBuildingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
      envMapIntensity: 0.72,
    }),
  );
  solidBuildingMat.onBeforeCompile = (shader) => {
    if (!shader || typeof shader.vertexShader !== "string" || typeof shader.fragmentShader !== "string") return;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vSolidWorldY;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec4 sAoWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  sAoWp = instanceMatrix * sAoWp;
#endif
sAoWp = modelMatrix * sAoWp;
vSolidWorldY = sAoWp.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSolidWorldY;")
      .replace(
        "#include <opaque_fragment>",
        `float sContactAo = mix(0.68, 1.0, smoothstep(0.0, 2.2, vSolidWorldY));
outgoingLight *= sContactAo;
#include <opaque_fragment>`,
      );
  };
  solidBuildingMat.customProgramCacheKey = () => "metro-solid-ao-v1";

  const accentBuildingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.62,
      metalness: 0.18,
    }),
  );

  const aptGlassUniforms = {
    uNight: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const winActiveMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: new THREE.Color("#ffcf87"),
      emissiveIntensity: 0.0,
      roughness: 0.05,
      metalness: 0.28,
      envMapIntensity: 2.3,
    }),
  );
  winActiveMat.onBeforeCompile = (shader) => {
    if (!shader || typeof shader.vertexShader !== "string" || typeof shader.fragmentShader !== "string") return;
    if (shader.uniforms) {
      Object.assign(shader.uniforms, aptGlassUniforms);
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorldPos;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vec4 aWp = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  aWp = instanceMatrix * aWp;
#endif
aWp = modelMatrix * aWp;
vWorldPos = aWp.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uNight;
uniform float uTime;
varying vec3 vWorldPos;`,
      )
      .replace(
        "#include <opaque_fragment>",
        `{
  vec3 aEye = normalize(vViewPosition);
  vec3 aN = normalize(normal);
  float aNoV = clamp(dot(aN, aEye), 0.0, 1.0);
  float aF0 = 0.05;
  float aFres = aF0 + (1.0 - aF0) * pow(1.0 - aNoV, 4.5);
  vec3 aRefl = normalize(inverseTransformDirection(reflect(-aEye, aN), viewMatrix));

  // Daytime HDRI-style sky and soft cloud reflection
  vec3 aDayHorizon = vec3(0.76, 0.85, 0.94);
  vec3 aDayZenith = vec3(0.24, 0.48, 0.78);
  vec3 aNightHorizon = vec3(0.08, 0.11, 0.17);
  vec3 aNightZenith = vec3(0.02, 0.03, 0.07);
  vec3 aSkyH = mix(aDayHorizon, aNightHorizon, uNight);
  vec3 aSkyZ = mix(aDayZenith, aNightZenith, uNight);
  vec3 aSky = mix(aSkyH, aSkyZ, smoothstep(-0.08, 0.58, aRefl.y));
  float aCloudA = sin(aRefl.x * 5.0 + aRefl.z * 3.6) * cos(aRefl.z * 4.2 - aRefl.x * 2.3);
  float aCloudB = sin(aRefl.x * 12.1 - aRefl.z * 9.0 + 1.1);
  float aCloud = smoothstep(0.16, 0.74, aCloudA * 0.65 + aCloudB * 0.35) * smoothstep(0.02, 0.34, aRefl.y);
  aSky = mix(aSky, vec3(0.94, 0.97, 1.0), aCloud * 0.28 * (1.0 - uNight));
  float aHorizBand = smoothstep(0.06, 0.0, abs(aRefl.y - 0.03)) * 0.26;
  aSky += aSkyH * aHorizBand;

  // Fine narrow vertical window panes framed by dark mullions and slabs
  float aPaneU = fract((vWorldPos.x + vWorldPos.z) * 2.2);
  float aPaneV = fract(vWorldPos.y * 1.4);
  float aMaskU = smoothstep(0.16, 0.22, aPaneU) * (1.0 - smoothstep(0.78, 0.84, aPaneU));
  float aMaskV = smoothstep(0.15, 0.21, aPaneV) * (1.0 - smoothstep(0.80, 0.86, aPaneV));
  float aPaneMask = aMaskU * aMaskV;
  float aFrameMask = 1.0 - aPaneMask;

  // Discrete world-space window cell hashing
  vec3 aCell = floor(vec3(vWorldPos.x * 2.2, vWorldPos.y * 1.4, vWorldPos.z * 2.2));
  float aHash = fract(sin(dot(aCell, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
  float aHash2 = fract(sin(dot(aCell + vec3(19.7, 7.3, 31.1), vec3(269.5, 183.3, 41.9))) * 43758.5453123);

  // Subtle interior parallax depth tint for daytime glazing
  vec2 aParallax = (aEye.xy / max(0.35, abs(aEye.z) + 0.35)) * 0.14;
  vec2 aCellUv = fract(vec2(vWorldPos.x + vWorldPos.z, vWorldPos.y) * vec2(2.2, 1.4) + aParallax);
  float aDepthShade = mix(0.66, 1.0, smoothstep(0.0, 0.85, aCellUv.y));
  vec3 aInteriorDay = mix(vec3(0.10, 0.15, 0.21), vec3(0.22, 0.27, 0.33), aHash2) * aDepthShade;

  // Selective per-room night lighting palette:
  // ~74% dark reflective glass, ~14% warm gold, ~6% crisp white, ~4% amber, ~2% magenta/cyan accent
  vec3 aWarmGold = vec3(1.0, 0.824, 0.502);
  vec3 aCoolWhite = vec3(0.859, 0.918, 1.0);
  vec3 aAmber = vec3(1.0, 0.612, 0.259);
  vec3 aMagenta = vec3(0.95, 0.45, 0.88);
  vec3 aCyan = vec3(0.361, 0.910, 1.0);
  vec3 aRoomCol = vec3(0.0);
  float aRoomLit = 0.0;
  if (aHash >= 0.98) {
    aRoomCol = mix(aCyan, aMagenta, step(0.5, aHash2));
    aRoomLit = 1.0;
  } else if (aHash >= 0.94) {
    aRoomCol = aAmber;
    aRoomLit = 1.0;
  } else if (aHash >= 0.88) {
    aRoomCol = aCoolWhite;
    aRoomLit = 1.0;
  } else if (aHash >= 0.74) {
    aRoomCol = aWarmGold;
    aRoomLit = 1.0;
  }

  // Slow live room on/off transitions over uTime
  float aRate = 0.06 + 0.11 * aHash2;
  float aWave = sin(uTime * aRate + aHash2 * 62.8318);
  float aCanSwitch = step(0.80, aHash2);
  float aLiveToggle = mix(1.0, smoothstep(-0.28, 0.28, aWave), aCanSwitch);

  float aBlind = mix(0.66, 1.0, smoothstep(0.18, 0.82, aPaneV));
  float aHdrIntensity = mix(1.05, 1.55, aHash2);
  float aReflMix = clamp(0.24 + 0.72 * aFres, 0.0, 0.94);

  vec3 aPaneBase = mix(aInteriorDay, vec3(0.02, 0.03, 0.05), uNight);
  outgoingLight = mix(aPaneBase, aSky, aReflMix);

  // Subtle daytime sun glint
  vec3 aSunDir = normalize(vec3(0.55, 0.68, 0.48));
  float aSunGlint = pow(max(dot(aRefl, aSunDir), 0.0), 36.0) * 0.55;
  outgoingLight += vec3(1.0, 0.96, 0.88) * aSunGlint * (1.0 - uNight) * (0.35 + 0.65 * aFres);

  // Darken mullions and spandrels so narrow panes read sharply
  outgoingLight *= mix(1.0, 0.18, aFrameMask * mix(0.6, 0.9, uNight));

  outgoingLight += aRoomCol * aRoomLit * aPaneMask * aBlind * aLiveToggle * aHdrIntensity * uNight;
}
#include <opaque_fragment>`,
      );
  };
  winActiveMat.customProgramCacheKey = () => "metro-apt-glass-v3";

  const ledCrownMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.35, 0.35, 0.35),
      vertexColors: true,
      toneMapped: false,
    }),
  );

  const viaductConcreteMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.84,
      metalness: 0.06,
    }),
  );

  const steelSupportMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.45,
      metalness: 0.65,
    }),
  );

  const stationGlowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color(0.4, 0.4, 0.4),
      vertexColors: true,
      toneMapped: false,
    }),
  );

  const winDormantMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.35,
      metalness: 0.25,
    }),
  );

  const edgeLineMat = trackMat(
    new THREE.LineBasicMaterial({
      color: 0x1b222c,
      transparent: true,
      opacity: 0.26,
    }),
  );

  // -------------------------------------------------------------------------
  // 1. 90-degree Orthogonal Metropolitan Grid (ZERO roundabouts / circles)
  // -------------------------------------------------------------------------
  const halfExtent = Math.max(54, Math.min(72, Math.round(cityRadius * 1.45)));
  const numBlocks = Math.max(6, Math.min(7, Math.round((halfExtent * 2) / 17.5)));
  const numLines = numBlocks + 1;
  const targetTotalSpan = halfExtent * 2;
  const gridSpacing = targetTotalSpan / numBlocks;

  /**
   * Generate non-uniform block spans strictly within [11.5, 21.5] meters.
   *
   * Parameters
   * ----------
   * count
   *     Number of block spans along the axis
   * totalTarget
   *     Desired total span across all blocks
   *
   * Returns
   * -------
   * spans
   *     Array of varied block center-to-center widths in meters
   */
  const buildNonUniformSpans = (count, totalTarget) => {
    const minSpan = 11.5;
    const maxSpan = 21.5;
    const raw = [];
    let rawSum = 0;
    for (let i = 0; i < count; i += 1) {
      const s = minSpan + rng() * (maxSpan - minSpan);
      raw.push(s);
      rawSum += s;
    }
    const scale = totalTarget / Math.max(1e-6, rawSum);
    return raw.map((s) => clamp(s * scale, minSpan, maxSpan));
  };

  /**
   * Assign street classes and roadway widths across three distinct tiers.
   *
   * Parameters
   * ----------
   * lineCount
   *     Total grid lines along the axis
   * centerIndex
   *     Primary central boulevard index
   *
   * Returns
   * -------
   * layout
   *     Object containing classes and widths arrays
   */
  const buildStreetClassesAndWidths = (lineCount, centerIndex) => {
    const classes = [];
    const widths = [];
    let hasArterial = false;
    let hasSide = false;
    for (let i = 0; i < lineCount; i += 1) {
      const isBoulevard = i === 0 || i === lineCount - 1 || i === centerIndex;
      let cls;
      if (isBoulevard) {
        cls = "boulevard";
      } else {
        cls = rng() < 0.5 ? "arterial" : "side";
      }
      if (cls === "arterial") hasArterial = true;
      if (cls === "side") hasSide = true;
      classes.push(cls);
    }
    // Ensure every seed contains at least one arterial and one side street
    if (!hasArterial || !hasSide) {
      const interior = [];
      for (let i = 1; i < lineCount - 1; i += 1) {
        if (i !== centerIndex) interior.push(i);
      }
      if (interior.length >= 2) {
        if (!hasArterial) classes[interior[0]] = "arterial";
        if (!hasSide) classes[interior[interior.length - 1]] = "side";
      }
    }
    for (let i = 0; i < lineCount; i += 1) {
      const cls = classes[i];
      if (cls === "boulevard") {
        widths.push(6.2 + rng() * 1.0);
      } else if (cls === "arterial") {
        widths.push(4.2 + rng() * 0.8);
      } else {
        widths.push(2.8 + rng() * 0.7);
      }
    }
    return { classes, widths };
  };

  const midIdx = Math.floor(numLines / 2);
  const spansX = buildNonUniformSpans(numBlocks, targetTotalSpan);
  const spansZ = buildNonUniformSpans(numBlocks, targetTotalSpan);
  const sumX = spansX.reduce((acc, v) => acc + v, 0);
  const sumZ = spansZ.reduce((acc, v) => acc + v, 0);

  const gridX = [-sumX * 0.5];
  const gridZ = [-sumZ * 0.5];
  for (let i = 0; i < numBlocks; i += 1) {
    gridX.push(gridX[i] + spansX[i]);
    gridZ.push(gridZ[i] + spansZ[i]);
  }

  const layoutX = buildStreetClassesAndWidths(numLines, midIdx);
  const layoutZ = buildStreetClassesAndWidths(numLines, midIdx);
  const roadClassesX = layoutX.classes;
  const roadClassesZ = layoutZ.classes;
  const roadWidthsX = layoutX.widths;
  const roadWidthsZ = layoutZ.widths;

  const maxCityR = Math.max(1, halfExtent * 1.15);

  /**
   * Compute radial ring index (0..3) from distance to city center.
   *
   * Parameters
   * ----------
   * x
   *     World X coordinate
   * z
   *     World Z coordinate
   *
   * Returns
   * -------
   * ring
   *     Integer ring index in [0, 3]
   */
  function ringFor(x, z) {
    const rNorm = Math.hypot(x, z) / maxCityR;
    if (rNorm < 0.34) return 0;
    if (rNorm < 0.56) return 1;
    if (rNorm < 0.78) return 2;
    return 3;
  }

  /**
   * Return the growth threshold at which trees should clear at (x, z),
   * right before that concentric ring paves concrete ground and roads.
   *
   * Parameters
   * ----------
   * x
   *     World X coordinate
   * z
   *     World Z coordinate
   *
   * Returns
   * -------
   * threshold
   *     Normalized growth threshold in [0, 1]
   */
  function clearAt(x, z) {
    return GROUND_ROAD_RANGES[ringFor(x, z)][0];
  }

  const concreteGroundBatches = Array.from({ length: 4 }, () => new GeometryBatch(false));
  const asphaltBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const markingBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const sidewalkBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const connectorSidewalkBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const grassBatch = new GeometryBatch(true);
  const parkSolidBatch = new GeometryBatch(true);
  const waterBatch = new GeometryBatch(true);
  const poleBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const lampGlowBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const signalLensBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const parkedCarBodyBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));
  const parkedCarGlassBatches = Array.from({ length: 4 }, () => new GeometryBatch(true));

  const trafficLoops = [];
  const sidewalkPaths = [];
  const roadPolylines = [];
  const lampPositions = [];
  const trafficLightPositions = [];
  const rooftopSpots = [];

  let roadSegments = 0;
  let infillBuildings = 0;

  // Track open segments along X (NS avenues) and Z (EW streets)
  const openNS = Array.from({ length: numLines }, () => new Array(numBlocks).fill(false));
  const openEW = Array.from({ length: numLines }, () => new Array(numBlocks).fill(false));

  // Pre-compute obstacle-free dry segments before superblock plaza merging
  for (let ix = 0; ix < numLines; ix += 1) {
    const cx = gridX[ix];
    const hw = roadWidthsX[ix] * 0.5;
    for (let iz = 0; iz < numBlocks; iz += 1) {
      const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
      const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
      if (z1 - z0 <= 0.5) continue;
      const box = { minX: cx - hw, maxX: cx + hw, minZ: z0, maxZ: z1 };
      if (hitsObstacle(box, obstacles, ROAD_CLEARANCE_MARGIN)) continue;
      if (!isBoxDry(box.minX, box.maxX, box.minZ, box.maxZ)) continue;
      openNS[ix][iz] = true;
    }
  }
  for (let iz = 0; iz < numLines; iz += 1) {
    const cz = gridZ[iz];
    const hd = roadWidthsZ[iz] * 0.5;
    for (let ix = 0; ix < numBlocks; ix += 1) {
      const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
      const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
      if (x1 - x0 <= 0.5) continue;
      const box = { minX: x0, maxX: x1, minZ: cz - hd, maxZ: cz + hd };
      if (hitsObstacle(box, obstacles, ROAD_CLEARANCE_MARGIN)) continue;
      if (!isBoxDry(box.minX, box.maxX, box.minZ, box.maxZ)) continue;
      openEW[iz][ix] = true;
    }
  }

  /**
   * Count open road segments incident to grid intersection (ix, iz).
   *
   * Parameters
   * ----------
   * ix
   *     Column grid line index
   * iz
   *     Row grid line index
   *
   * Returns
   * -------
   * degree
   *     Number of open cardinal arms meeting the intersection
   */
  const intersectionDegree = (ix, iz) => {
    let deg = 0;
    if (iz > 0 && openNS[ix][iz - 1]) deg += 1;
    if (iz < numBlocks && openNS[ix][iz]) deg += 1;
    if (ix > 0 && openEW[iz][ix - 1]) deg += 1;
    if (ix < numBlocks && openEW[iz][ix]) deg += 1;
    return deg;
  };

  // Randomly merge 2-4 non-critical inner cross-street segments into superblocks / plazas
  const mergeCandidates = [];
  for (let ix = 1; ix < numLines - 1; ix += 1) {
    if (roadClassesX[ix] === "boulevard") continue;
    const cx = gridX[ix];
    const hw = roadWidthsX[ix] * 0.5;
    for (let iz = 1; iz < numBlocks - 1; iz += 1) {
      if (!openNS[ix][iz]) continue;
      const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
      const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
      const box = { minX: cx - hw, maxX: cx + hw, minZ: z0, maxZ: z1 };
      if (hitsObstacle(box, obstacles, 6.5)) continue;
      mergeCandidates.push({ axis: "NS", ix, iz, box, cx, cz: (z0 + z1) * 0.5, w: roadWidthsX[ix], d: z1 - z0 });
    }
  }
  for (let iz = 1; iz < numLines - 1; iz += 1) {
    if (roadClassesZ[iz] === "boulevard") continue;
    const cz = gridZ[iz];
    const hd = roadWidthsZ[iz] * 0.5;
    for (let ix = 1; ix < numBlocks - 1; ix += 1) {
      if (!openEW[iz][ix]) continue;
      const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
      const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
      const box = { minX: x0, maxX: x1, minZ: cz - hd, maxZ: cz + hd };
      if (hitsObstacle(box, obstacles, 6.5)) continue;
      mergeCandidates.push({ axis: "EW", ix, iz, box, cx: (x0 + x1) * 0.5, cz, w: x1 - x0, d: roadWidthsZ[iz] });
    }
  }

  for (let i = mergeCandidates.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = mergeCandidates[i];
    mergeCandidates[i] = mergeCandidates[j];
    mergeCandidates[j] = tmp;
  }

  const targetMerges = 2 + Math.floor(rng() * 3);
  const mergedSegments = [];
  for (let i = 0; i < mergeCandidates.length && mergedSegments.length < targetMerges; i += 1) {
    const cand = mergeCandidates[i];
    if (cand.axis === "NS") {
      if (intersectionDegree(cand.ix, cand.iz) <= 2 || intersectionDegree(cand.ix, cand.iz + 1) <= 2) continue;
      openNS[cand.ix][cand.iz] = false;
    } else {
      if (intersectionDegree(cand.ix, cand.iz) <= 2 || intersectionDegree(cand.ix + 1, cand.iz) <= 2) continue;
      openEW[cand.iz][cand.ix] = false;
    }
    mergedSegments.push(cand);
  }

  // Pave merged inner segments as granite pedestrian superblock plazas
  for (let i = 0; i < mergedSegments.length; i += 1) {
    const seg = mergedSegments[i];
    const rIdx = ringFor(seg.cx, seg.cz);
    sidewalkBatches[rIdx].addBox(seg.cx, 0, seg.cz, seg.w + 0.1, SIDEWALK_THICKNESS, seg.d + 0.1, 0, "#c8c5bd", 0.52);
    const accent = ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
    addStreetAndPlazaProp(
      sidewalkBatches[rIdx],
      poleBatches[rIdx],
      lampGlowBatches[rIdx],
      seg.cx,
      SIDEWALK_TOP_Y,
      seg.cz,
      seg.axis === "NS" ? 0 : Math.PI * 0.5,
      "planter_box",
      accent,
    );
  }

  let gantryCount = 0;
  let busShelterCount = 0;

  // Build North-South Avenue segments
  for (let ix = 0; ix < numLines; ix += 1) {
    const cx = gridX[ix];
    const w = roadWidthsX[ix];
    const hw = w * 0.5;
    const roadClass = roadClassesX[ix];
    const isBoulevard = roadClass === "boulevard";
    const isArterial = roadClass === "arterial";

    for (let iz = 0; iz < numBlocks; iz += 1) {
      if (!openNS[ix][iz]) continue;
      const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
      const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
      const segLen = z1 - z0;
      if (segLen <= 0.5) continue;

      roadSegments += 1;

      const cz = (z0 + z1) * 0.5;
      const rIdx = ringFor(cx, cz);
      const asphaltBatch = asphaltBatches[rIdx];
      const markingBatch = markingBatches[rIdx];
      const sidewalkBatch = sidewalkBatches[rIdx];
      const poleBatch = poleBatches[rIdx];
      const lampGlowBatch = lampGlowBatches[rIdx];
      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, w, segLen, "#242830", 0.48);

      // Lane markings, medians, directional arrows, gantries, and bus shelters by class
      if (isBoulevard) {
        markingBatch.addFlatRect(cx - 0.42, MARKING_Y, cz, 0.07, segLen - 0.8, "#d8b24c", 1);
        markingBatch.addFlatRect(cx + 0.42, MARKING_Y, cz, 0.07, segLen - 0.8, "#d8b24c", 1);
        const dashLen = 1.5;
        const dashGap = 1.5;
        const innerLaneOff = hw * 0.54;
        for (let z = z0 + 0.8; z + dashLen < z1 - 0.6; z += dashLen + dashGap) {
          markingBatch.addFlatRect(cx - innerLaneOff, MARKING_Y, z + dashLen * 0.5, 0.07, dashLen, "#eceae2", 1);
          markingBatch.addFlatRect(cx + innerLaneOff, MARKING_Y, z + dashLen * 0.5, 0.07, dashLen, "#eceae2", 1);
        }
        if (segLen >= 7.0) {
          addMedianIsland(sidewalkBatch, sidewalkBatch, cx, cz, segLen - 2.6, true);
        }
        if (segLen >= 9.0) {
          addLaneArrow(markingBatch, cx + hw * 0.54, z0 + 3.0, 0, -1);
          addLaneArrow(markingBatch, cx - hw * 0.54, z1 - 3.0, 0, 1);
        }
        if (gantryCount < 4 && segLen >= 10.0 && ix === midIdx && isDryLand(cx, cz + segLen * 0.24)) {
          addOverheadGantry(poleBatch, lampGlowBatch, cx, cz + segLen * 0.24, w, true);
          gantryCount += 1;
        }
      } else if (isArterial) {
        const dashLen = 1.6;
        const dashGap = 1.4;
        for (let z = z0 + 0.8; z + dashLen < z1 - 0.6; z += dashLen + dashGap) {
          markingBatch.addFlatRect(cx, MARKING_Y, z + dashLen * 0.5, 0.09, dashLen, "#eceae2", 1);
        }
        if (busShelterCount < 6 && segLen >= 9.0 && iz % 2 === 1) {
          const shelterX = cx + hw + 0.56;
          const shelterZ = cz - segLen * 0.22;
          if (isDryLand(shelterX, shelterZ)) {
            addBusStopShelter(poleBatch, lampGlowBatch, shelterX, SIDEWALK_TOP_Y, shelterZ, true, -1);
            busShelterCount += 1;
          }
        }
      } else {
        const dashLen = 1.1;
        const dashGap = 1.5;
        for (let z = z0 + 0.8; z + dashLen < z1 - 0.6; z += dashLen + dashGap) {
          markingBatch.addFlatRect(cx, MARKING_Y, z + dashLen * 0.5, 0.06, dashLen, "#dcdad2", 1);
        }
      }

      // Edge curb lines
      markingBatch.addFlatRect(cx - hw + 0.14, MARKING_Y, cz, 0.07, segLen, "#d8d8d2", 1);
      markingBatch.addFlatRect(cx + hw - 0.14, MARKING_Y, cz, 0.07, segLen, "#d8d8d2", 1);

      roadPolylines.push({
        points: [
          { x: cx, z: z0 },
          { x: cx, z: z1 },
        ],
        halfWidth: hw + 0.4,
      });

      // Streetlamps along dry avenue sides
      const lampOffset = hw + 0.58;
      const midZ = cz;
      if (isDryLand(cx - lampOffset, midZ)) {
        addStreetLamp(poleBatch, lampGlowBatch, cx - lampOffset, SIDEWALK_TOP_Y, midZ, 1, 0);
        lampPositions.push({ x: cx - lampOffset, y: SIDEWALK_TOP_Y + 3.8, z: midZ });
      }
      if (isDryLand(cx + lampOffset, midZ)) {
        addStreetLamp(poleBatch, lampGlowBatch, cx + lampOffset, SIDEWALK_TOP_Y, midZ, -1, 0);
        lampPositions.push({ x: cx + lampOffset, y: SIDEWALK_TOP_Y + 3.8, z: midZ });
      }
    }
  }

  // Build East-West Street segments
  for (let iz = 0; iz < numLines; iz += 1) {
    const cz = gridZ[iz];
    const d = roadWidthsZ[iz];
    const hd = d * 0.5;
    const roadClass = roadClassesZ[iz];
    const isBoulevard = roadClass === "boulevard";
    const isArterial = roadClass === "arterial";

    for (let ix = 0; ix < numBlocks; ix += 1) {
      if (!openEW[iz][ix]) continue;
      const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
      const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
      const segLen = x1 - x0;
      if (segLen <= 0.5) continue;

      roadSegments += 1;

      const cx = (x0 + x1) * 0.5;
      const rIdx = ringFor(cx, cz);
      const asphaltBatch = asphaltBatches[rIdx];
      const markingBatch = markingBatches[rIdx];
      const sidewalkBatch = sidewalkBatches[rIdx];
      const poleBatch = poleBatches[rIdx];
      const lampGlowBatch = lampGlowBatches[rIdx];
      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, segLen, d, "#242830", 0.48);

      // Lane markings, medians, directional arrows, gantries, and bus shelters by class
      if (isBoulevard) {
        markingBatch.addFlatRect(cx, MARKING_Y, cz - 0.42, segLen - 0.8, 0.07, "#d8b24c", 1);
        markingBatch.addFlatRect(cx, MARKING_Y, cz + 0.42, segLen - 0.8, 0.07, "#d8b24c", 1);
        const dashLen = 1.5;
        const dashGap = 1.5;
        const innerLaneOff = hd * 0.54;
        for (let x = x0 + 0.8; x + dashLen < x1 - 0.6; x += dashLen + dashGap) {
          markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, cz - innerLaneOff, dashLen, 0.07, "#eceae2", 1);
          markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, cz + innerLaneOff, dashLen, 0.07, "#eceae2", 1);
        }
        if (segLen >= 7.0) {
          addMedianIsland(sidewalkBatch, sidewalkBatch, cx, cz, segLen - 2.6, false);
        }
        if (segLen >= 9.0) {
          addLaneArrow(markingBatch, x0 + 3.0, cz - hd * 0.54, -1, 0);
          addLaneArrow(markingBatch, x1 - 3.0, cz + hd * 0.54, 1, 0);
        }
        if (gantryCount < 4 && segLen >= 10.0 && iz === midIdx && isDryLand(cx + segLen * 0.24, cz)) {
          addOverheadGantry(poleBatch, lampGlowBatch, cx + segLen * 0.24, cz, d, false);
          gantryCount += 1;
        }
      } else if (isArterial) {
        const dashLen = 1.6;
        const dashGap = 1.4;
        for (let x = x0 + 0.8; x + dashLen < x1 - 0.6; x += dashLen + dashGap) {
          markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, cz, dashLen, 0.09, "#eceae2", 1);
        }
        if (busShelterCount < 8 && segLen >= 9.0 && ix % 2 === 0) {
          const shelterX = cx - segLen * 0.22;
          const shelterZ = cz + hd + 0.56;
          if (isDryLand(shelterX, shelterZ)) {
            addBusStopShelter(poleBatch, lampGlowBatch, shelterX, SIDEWALK_TOP_Y, shelterZ, false, -1);
            busShelterCount += 1;
          }
        }
      } else {
        const dashLen = 1.1;
        const dashGap = 1.5;
        for (let x = x0 + 0.8; x + dashLen < x1 - 0.6; x += dashLen + dashGap) {
          markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, cz, dashLen, 0.06, "#dcdad2", 1);
        }
      }

      // Edge curb lines
      markingBatch.addFlatRect(cx, MARKING_Y, cz - hd + 0.14, segLen, 0.07, "#d8d8d2", 1);
      markingBatch.addFlatRect(cx, MARKING_Y, cz + hd - 0.14, segLen, 0.07, "#d8d8d2", 1);

      roadPolylines.push({
        points: [
          { x: x0, z: cz },
          { x: x1, z: cz },
        ],
        halfWidth: hd + 0.4,
      });

      // Streetlamps along dry street sides
      const lampOffset = hd + 0.58;
      if (isDryLand(cx, cz - lampOffset)) {
        addStreetLamp(poleBatch, lampGlowBatch, cx, SIDEWALK_TOP_Y, cz - lampOffset, 0, 1);
        lampPositions.push({ x: cx, y: SIDEWALK_TOP_Y + 3.8, z: cz - lampOffset });
      }
      if (isDryLand(cx, cz + lampOffset)) {
        addStreetLamp(poleBatch, lampGlowBatch, cx, SIDEWALK_TOP_Y, cz + lampOffset, 0, -1);
        lampPositions.push({ x: cx, y: SIDEWALK_TOP_Y + 3.8, z: cz + lampOffset });
      }
    }
  }

  // Build open intersections with zebra crosswalks, white stop bars, and traffic light poles
  for (let ix = 0; ix < numLines; ix += 1) {
    for (let iz = 0; iz < numLines; iz += 1) {
      const cx = gridX[ix];
      const cz = gridZ[iz];
      const w = roadWidthsX[ix];
      const d = roadWidthsZ[iz];
      const hw = w * 0.5;
      const hd = d * 0.5;

      const hasN = iz > 0 && openNS[ix][iz - 1];
      const hasS = iz < numBlocks && openNS[ix][iz];
      const hasW = ix > 0 && openEW[iz][ix - 1];
      const hasE = ix < numBlocks && openEW[iz][ix];
      const degree = (hasN ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0) + (hasE ? 1 : 0);
      if (degree === 0) continue;

      const intBox = { minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd };
      if (hitsObstacle(intBox, obstacles, ROAD_CLEARANCE_MARGIN)) continue;
      if (!isBoxDry(intBox.minX, intBox.maxX, intBox.minZ, intBox.maxZ)) continue;

      const rIdx = ringFor(cx, cz);
      const asphaltBatch = asphaltBatches[rIdx];
      const markingBatch = markingBatches[rIdx];
      const poleBatch = poleBatches[rIdx];
      const signalLensBatch = signalLensBatches[rIdx];
      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, w, d, "#20242c", 0.48);

      // Zebra crosswalks and white stop bars on connected arms
      const stripeCount = Math.max(4, Math.floor(Math.min(w, d) / 0.72));
      const stripeDepth = 1.05;
      const stripeThick = 0.28;
      const stopBarThick = 0.22;
      if (hasN) {
        const zBand = cz - hd - stripeDepth * 0.5 - 0.15;
        for (let s = 0; s < stripeCount; s += 1) {
          const sx = cx - hw + 0.45 + ((w - 0.9) * s) / Math.max(1, stripeCount - 1);
          markingBatch.addFlatRect(sx, MARKING_Y + 0.002, zBand, stripeThick, stripeDepth, "#eceae2", 1);
        }
        markingBatch.addFlatRect(cx - hw * 0.48, MARKING_Y + 0.003, zBand - stripeDepth * 0.5 - 0.36, hw * 0.82, stopBarThick, "#f0eee6", 1);
      }
      if (hasS) {
        const zBand = cz + hd + stripeDepth * 0.5 + 0.15;
        for (let s = 0; s < stripeCount; s += 1) {
          const sx = cx - hw + 0.45 + ((w - 0.9) * s) / Math.max(1, stripeCount - 1);
          markingBatch.addFlatRect(sx, MARKING_Y + 0.002, zBand, stripeThick, stripeDepth, "#eceae2", 1);
        }
        markingBatch.addFlatRect(cx + hw * 0.48, MARKING_Y + 0.003, zBand + stripeDepth * 0.5 + 0.36, hw * 0.82, stopBarThick, "#f0eee6", 1);
      }
      if (hasW) {
        const xBand = cx - hw - stripeDepth * 0.5 - 0.15;
        for (let s = 0; s < stripeCount; s += 1) {
          const sz = cz - hd + 0.45 + ((d - 0.9) * s) / Math.max(1, stripeCount - 1);
          markingBatch.addFlatRect(xBand, MARKING_Y + 0.002, sz, stripeDepth, stripeThick, "#eceae2", 1);
        }
        markingBatch.addFlatRect(xBand - stripeDepth * 0.5 - 0.36, MARKING_Y + 0.003, cz + hd * 0.48, stopBarThick, hd * 0.82, "#f0eee6", 1);
      }
      if (hasE) {
        const xBand = cx + hw + stripeDepth * 0.5 + 0.15;
        for (let s = 0; s < stripeCount; s += 1) {
          const sz = cz - hd + 0.45 + ((d - 0.9) * s) / Math.max(1, stripeCount - 1);
          markingBatch.addFlatRect(xBand, MARKING_Y + 0.002, sz, stripeDepth, stripeThick, "#eceae2", 1);
        }
        markingBatch.addFlatRect(xBand + stripeDepth * 0.5 + 0.36, MARKING_Y + 0.003, cz - hd * 0.48, stopBarThick, hd * 0.82, "#f0eee6", 1);
      }

      // Traffic light poles at major open dry intersections
      const isMajor = (w > 5.0 || d > 5.0) && degree >= 3;
      if (isMajor) {
        const ax = cx - hw - 0.48;
        const az = cz - hd - 0.48;
        const bx = cx + hw + 0.48;
        const bz = cz + hd + 0.48;
        if (isDryLand(ax, az)) {
          addTrafficLight(poleBatch, signalLensBatch, ax, SIDEWALK_TOP_Y, az, 0);
          trafficLightPositions.push({ x: ax, y: SIDEWALK_TOP_Y + 3.05, z: az, axis: "z" });
        }
        if (isDryLand(bx, bz)) {
          addTrafficLight(poleBatch, signalLensBatch, bx, SIDEWALK_TOP_Y, bz, Math.PI);
          trafficLightPositions.push({ x: bx, y: SIDEWALK_TOP_Y + 3.05, z: bz, axis: "z" });
        }
      }
    }
  }

  /**
   * Extend an outer-boundary arterial or boulevard road outward beyond the
   * city perimeter when the corridor sits cleanly on dry land.
   *
   * Parameters
   * ----------
   * axis
   *     Corridor orientation, either "ns" or "ew"
   * centerCoord
   *     Road centerline X (for "ns") or Z (for "ew")
   * startEdge
   *     Outer edge of the perimeter intersection slab
   * dir
   *     Outward direction sign, -1 for north/west or 1 for south/east
   * width
   *     Full asphalt road width in meters
   *
   * Returns
   * -------
   * extended
   *     True when the 22m corridor was safely paved
   */
  const tryAddHighwayExtension = (axis, centerCoord, startEdge, dir, width) => {
    const hw = width * 0.5;
    const endEdge = startEdge + dir * HIGHWAY_CORRIDOR_LEN;
    const minCoord = Math.min(startEdge, endEdge);
    const maxCoord = Math.max(startEdge, endEdge);
    const midCoord = (minCoord + maxCoord) * 0.5;
    const extBox =
      axis === "ns"
        ? { minX: centerCoord - hw, maxX: centerCoord + hw, minZ: minCoord, maxZ: maxCoord }
        : { minX: minCoord, maxX: maxCoord, minZ: centerCoord - hw, maxZ: centerCoord + hw };

    if (hitsObstacle(extBox, obstacles, ROAD_CLEARANCE_MARGIN)) return false;
    if (!isBoxDry(extBox.minX, extBox.maxX, extBox.minZ, extBox.maxZ)) return false;

    const rIdx = 3;
    const asphaltBatch = asphaltBatches[rIdx];
    const markingBatch = markingBatches[rIdx];
    const sidewalkBatch = sidewalkBatches[rIdx];
    const dashLen = 1.6;
    const dashGap = 1.4;
    const curbW = 0.55;

    if (axis === "ns") {
      asphaltBatch.addFlatRect(centerCoord, ASPHALT_Y, midCoord, width, HIGHWAY_CORRIDOR_LEN, "#242830", 0.48);
      markingBatch.addFlatRect(centerCoord - hw + 0.14, MARKING_Y, midCoord, 0.07, HIGHWAY_CORRIDOR_LEN, "#d8d8d2", 1);
      markingBatch.addFlatRect(centerCoord + hw - 0.14, MARKING_Y, midCoord, 0.07, HIGHWAY_CORRIDOR_LEN, "#d8d8d2", 1);
      sidewalkBatch.addBox(centerCoord - hw - curbW * 0.5, 0, midCoord, curbW, SIDEWALK_THICKNESS, HIGHWAY_CORRIDOR_LEN, 0, "#c8c5bd", 0.52);
      sidewalkBatch.addBox(centerCoord + hw + curbW * 0.5, 0, midCoord, curbW, SIDEWALK_THICKNESS, HIGHWAY_CORRIDOR_LEN, 0, "#c8c5bd", 0.52);
      for (let z = minCoord + 0.8; z + dashLen < maxCoord - 0.6; z += dashLen + dashGap) {
        markingBatch.addFlatRect(centerCoord, MARKING_Y, z + dashLen * 0.5, 0.09, dashLen, "#eceae2", 1);
      }
      roadPolylines.push({
        points: [
          { x: centerCoord, z: startEdge },
          { x: centerCoord, z: endEdge },
        ],
        halfWidth: hw + 0.4,
      });
    } else {
      asphaltBatch.addFlatRect(midCoord, ASPHALT_Y, centerCoord, HIGHWAY_CORRIDOR_LEN, width, "#242830", 0.48);
      markingBatch.addFlatRect(midCoord, MARKING_Y, centerCoord - hw + 0.14, HIGHWAY_CORRIDOR_LEN, 0.07, "#d8d8d2", 1);
      markingBatch.addFlatRect(midCoord, MARKING_Y, centerCoord + hw - 0.14, HIGHWAY_CORRIDOR_LEN, 0.07, "#d8d8d2", 1);
      sidewalkBatch.addBox(midCoord, 0, centerCoord - hw - curbW * 0.5, HIGHWAY_CORRIDOR_LEN, SIDEWALK_THICKNESS, curbW, 0, "#c8c5bd", 0.52);
      sidewalkBatch.addBox(midCoord, 0, centerCoord + hw + curbW * 0.5, HIGHWAY_CORRIDOR_LEN, SIDEWALK_THICKNESS, curbW, 0, "#c8c5bd", 0.52);
      for (let x = minCoord + 0.8; x + dashLen < maxCoord - 0.6; x += dashLen + dashGap) {
        markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, centerCoord, dashLen, 0.09, "#eceae2", 1);
      }
      roadPolylines.push({
        points: [
          { x: startEdge, z: centerCoord },
          { x: endEdge, z: centerCoord },
        ],
        halfWidth: hw + 0.4,
      });
    }

    roadSegments += 1;
    return true;
  };

  // Export clean unobstructed traffic loops / boulevard segments
  // Merge contiguous open runs along each avenue and street so vehicles never cross obstacles
  for (let ix = 0; ix < numLines; ix += 1) {
    const cx = gridX[ix];
    const w = roadWidthsX[ix];
    const isMajorHighwayLine =
      ix > 0 &&
      ix < numLines - 1 &&
      (roadClassesX[ix] === "arterial" || roadClassesX[ix] === "boulevard");
    let runStart = -1;
    for (let iz = 0; iz <= numBlocks; iz += 1) {
      const ok = iz < numBlocks && openNS[ix][iz];
      if (ok && runStart < 0) runStart = iz;
      if (!ok && runStart >= 0) {
        let z0 = gridZ[runStart] + ROAD_END_TRIM;
        let z1 = gridZ[iz] - ROAD_END_TRIM;
        if (z1 - z0 >= gridSpacing * 0.9 - ROAD_END_TRIM * 2) {
          let isEntryExit = false;
          if (isMajorHighwayLine && runStart === 0) {
            const startEdge = gridZ[0] - roadWidthsZ[0] * 0.5;
            if (tryAddHighwayExtension("ns", cx, startEdge, -1, w)) {
              z0 = startEdge - HIGHWAY_CORRIDOR_LEN + ROAD_END_TRIM;
              isEntryExit = true;
            }
          }
          if (isMajorHighwayLine && iz === numBlocks) {
            const startEdge = gridZ[numBlocks] + roadWidthsZ[numBlocks] * 0.5;
            if (tryAddHighwayExtension("ns", cx, startEdge, 1, w)) {
              z1 = startEdge + HIGHWAY_CORRIDOR_LEN - ROAD_END_TRIM;
              isEntryExit = true;
            }
          }
          const loopRing = Math.max(ringFor(cx, z0), ringFor(cx, z1), ringFor(cx, (z0 + z1) * 0.5));
          trafficLoops.push({
            points: [
              { x: cx, y: ASPHALT_Y + 0.06, z: z0 },
              { x: cx, y: ASPHALT_Y + 0.06, z: z1 },
            ],
            width: w,
            twoWay: true,
            ...(isEntryExit ? { entryExit: true, open: true } : {}),
            unlockGrowth: GROUND_ROAD_RANGES[loopRing][1] + 0.04,
          });
        }
        runStart = -1;
      }
    }
  }

  for (let iz = 0; iz < numLines; iz += 1) {
    const cz = gridZ[iz];
    const d = roadWidthsZ[iz];
    const isMajorHighwayLine =
      iz > 0 &&
      iz < numLines - 1 &&
      (roadClassesZ[iz] === "arterial" || roadClassesZ[iz] === "boulevard");
    let runStart = -1;
    for (let ix = 0; ix <= numBlocks; ix += 1) {
      const ok = ix < numBlocks && openEW[iz][ix];
      if (ok && runStart < 0) runStart = ix;
      if (!ok && runStart >= 0) {
        let x0 = gridX[runStart] + ROAD_END_TRIM;
        let x1 = gridX[ix] - ROAD_END_TRIM;
        if (x1 - x0 >= gridSpacing * 0.9 - ROAD_END_TRIM * 2) {
          let isEntryExit = false;
          if (isMajorHighwayLine && runStart === 0) {
            const startEdge = gridX[0] - roadWidthsX[0] * 0.5;
            if (tryAddHighwayExtension("ew", cz, startEdge, -1, d)) {
              x0 = startEdge - HIGHWAY_CORRIDOR_LEN + ROAD_END_TRIM;
              isEntryExit = true;
            }
          }
          if (isMajorHighwayLine && ix === numBlocks) {
            const startEdge = gridX[numBlocks] + roadWidthsX[numBlocks] * 0.5;
            if (tryAddHighwayExtension("ew", cz, startEdge, 1, d)) {
              x1 = startEdge + HIGHWAY_CORRIDOR_LEN - ROAD_END_TRIM;
              isEntryExit = true;
            }
          }
          const loopRing = Math.max(ringFor(x0, cz), ringFor(x1, cz), ringFor((x0 + x1) * 0.5, cz));
          trafficLoops.push({
            points: [
              { x: x0, y: ASPHALT_Y + 0.06, z: cz },
              { x: x1, y: ASPHALT_Y + 0.06, z: cz },
            ],
            width: d,
            twoWay: true,
            ...(isEntryExit ? { entryExit: true, open: true } : {}),
            unlockGrowth: GROUND_ROAD_RANGES[loopRing][1] + 0.04,
          });
        }
        runStart = -1;
      }
    }
  }

  // Add closed outer perimeter loop if all four boundary runs are completely open
  const outerClearN = openEW[0].every(Boolean);
  const outerClearS = openEW[numLines - 1].every(Boolean);
  const outerClearW = openNS[0].every(Boolean);
  const outerClearE = openNS[numLines - 1].every(Boolean);
  if (outerClearN && outerClearS && outerClearW && outerClearE) {
    const outerRing = Math.max(
      ringFor(gridX[0], gridZ[0]),
      ringFor(gridX[numLines - 1], gridZ[numLines - 1]),
    );
    trafficLoops.unshift({
      points: [
        { x: gridX[0], y: ASPHALT_Y + 0.06, z: gridZ[0] },
        { x: gridX[numLines - 1], y: ASPHALT_Y + 0.06, z: gridZ[0] },
        { x: gridX[numLines - 1], y: ASPHALT_Y + 0.06, z: gridZ[numLines - 1] },
        { x: gridX[0], y: ASPHALT_Y + 0.06, z: gridZ[numLines - 1] },
        { x: gridX[0], y: ASPHALT_Y + 0.06, z: gridZ[0] },
      ],
      width: 5.4,
      twoWay: true,
      unlockGrowth: GROUND_ROAD_RANGES[outerRing][1] + 0.04,
    });
  }

  // -------------------------------------------------------------------------
  // 2. City Blocks, Granite Sidewalks, and Central Park Selection
  // -------------------------------------------------------------------------
  const blocks = [];
  const parkCandidates = [];

  for (let bx = 0; bx < numBlocks; bx += 1) {
    for (let bz = 0; bz < numBlocks; bz += 1) {
      const minX = gridX[bx] + roadWidthsX[bx] * 0.5;
      const maxX = gridX[bx + 1] - roadWidthsX[bx + 1] * 0.5;
      const minZ = gridZ[bz] + roadWidthsZ[bz] * 0.5;
      const maxZ = gridZ[bz + 1] - roadWidthsZ[bz + 1] * 0.5;
      const bw = maxX - minX;
      const bd = maxZ - minZ;
      if (bw < 6 || bd < 6) continue;

      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const blockBox = { minX, maxX, minZ, maxZ };
      const isWet = !isBoxDry(minX, maxX, minZ, maxZ);
      const blocked = isWet || hitsObstacle(blockBox, obstacles, BUILDING_CLEARANCE_MARGIN);
      const distCenter = Math.hypot(cx, cz);

      const idx = blocks.length;
      blocks.push({ bx, bz, minX, maxX, minZ, maxZ, bw, bd, cx, cz, blocked, isWet, distCenter });

      if (!blocked) {
        parkCandidates.push({ idx, distCenter });
      }
    }
  }

  let parkBlockIndex = -1;
  if (parkCandidates.length > 0) {
    parkCandidates.sort((a, b) => a.distCenter - b.distCenter);
    const poolSize = Math.min(4, parkCandidates.length);
    parkBlockIndex = parkCandidates[Math.floor(rng() * poolSize)].idx;
  }

  // Lay continuous architectural concrete slabs over all dry-land city tiles
  const concretePad = 1.5;
  const concMinX = gridX[0] - roadWidthsX[0] * 0.5 - concretePad;
  const concMaxX = gridX[numLines - 1] + roadWidthsX[numLines - 1] * 0.5 + concretePad;
  const concMinZ = gridZ[0] - roadWidthsZ[0] * 0.5 - concretePad;
  const concMaxZ = gridZ[numLines - 1] + roadWidthsZ[numLines - 1] * 0.5 + concretePad;
  const tileTarget = 4.0;
  const tileCols = Math.max(1, Math.round((concMaxX - concMinX) / tileTarget));
  const tileRows = Math.max(1, Math.round((concMaxZ - concMinZ) / tileTarget));
  const tileW = (concMaxX - concMinX) / tileCols;
  const tileD = (concMaxZ - concMinZ) / tileRows;
  const parkBlock = parkBlockIndex >= 0 ? blocks[parkBlockIndex] : null;
  const parkLawnBox = parkBlock
    ? {
        minX: parkBlock.cx - Math.max(4, parkBlock.bw - 2.4) * 0.5,
        maxX: parkBlock.cx + Math.max(4, parkBlock.bw - 2.4) * 0.5,
        minZ: parkBlock.cz - Math.max(4, parkBlock.bd - 2.4) * 0.5,
        maxZ: parkBlock.cz + Math.max(4, parkBlock.bd - 2.4) * 0.5,
      }
    : null;

  for (let ix = 0; ix < tileCols; ix += 1) {
    const tMinX = concMinX + ix * tileW;
    const tMaxX = tMinX + tileW;
    const tcx = (tMinX + tMaxX) * 0.5;
    for (let iz = 0; iz < tileRows; iz += 1) {
      const tMinZ = concMinZ + iz * tileD;
      const tMaxZ = tMinZ + tileD;
      const tcz = (tMinZ + tMaxZ) * 0.5;
      if (!isBoxDry(tMinX, tMaxX, tMinZ, tMaxZ)) continue;
      if (hitsObstacle({ minX: tMinX, maxX: tMaxX, minZ: tMinZ, maxZ: tMaxZ }, obstacles, 0)) {
        continue;
      }
      if (
        parkLawnBox &&
        tMinX >= parkLawnBox.minX &&
        tMaxX <= parkLawnBox.maxX &&
        tMinZ >= parkLawnBox.minZ &&
        tMaxZ <= parkLawnBox.maxZ
      ) {
        continue;
      }
      concreteGroundBatches[ringFor(tcx, tcz)].addFlatRect(tcx, CONCRETE_GROUND_Y, tcz, tileW, tileD, "#ffffff", 0.42);
    }
  }

  // Fallback park position if every single block is partially covered
  let fountainPos = new THREE.Vector3(0, PARK_TOP_Y + 0.25, 0);

  if (parkBlockIndex >= 0) {
    const pb = blocks[parkBlockIndex];
    const parkRing = ringFor(pb.cx, pb.cz);
    const parkSidewalkBatch = sidewalkBatches[parkRing];
    const parkPoleBatch = poleBatches[parkRing];
    pb.isPark = true;
    fountainPos = new THREE.Vector3(pb.cx, PARK_TOP_Y + 0.25, pb.cz);

    // Granite sidewalk surround + recessed park lawn
    parkSidewalkBatch.addBox(pb.cx, 0, pb.cz, pb.bw, SIDEWALK_THICKNESS, pb.bd, 0, "#c8c4bc", 0.52);
    const lawnW = Math.max(4, pb.bw - 2.4);
    const lawnD = Math.max(4, pb.bd - 2.4);
    grassBatch.addBox(pb.cx, SIDEWALK_TOP_Y - 0.02, pb.cz, lawnW, 0.04, lawnD, 0, "#5e8c4c", 0.28);

    // Cross stone promenade paths
    parkSidewalkBatch.addBox(pb.cx, SIDEWALK_TOP_Y, pb.cz, pb.bw - 0.4, 0.035, 1.85, 0, "#d4cfc6", 0.52);
    parkSidewalkBatch.addBox(pb.cx, SIDEWALK_TOP_Y, pb.cz, 1.85, 0.035, pb.bd - 0.4, 0, "#d4cfc6", 0.52);

    // Central rectangular reflecting pool and tiered fountain
    const poolW = Math.min(5.2, lawnW * 0.56);
    const poolD = Math.min(4.0, lawnD * 0.46);
    parkSolidBatch.addBox(pb.cx, PARK_TOP_Y, pb.cz, poolW + 0.5, 0.34, poolD + 0.5, 0, "#cdc7bd", 0.35);
    waterBatch.addFlatRect(pb.cx, PARK_TOP_Y + 0.28, pb.cz, poolW, poolD, "#3b8ea5", 0.4);
    // Fountain pedestal and tiers
    parkSolidBatch.addCylinder(pb.cx, PARK_TOP_Y + 0.06, pb.cz, 0.36, 0.48, 0.72, 10, "#dfd9cf");
    parkSolidBatch.addBox(pb.cx, PARK_TOP_Y + 0.72, pb.cz, 1.45, 0.14, 1.45, 0, "#d8d2c7", 0.3);
    parkSolidBatch.addCylinder(pb.cx, PARK_TOP_Y + 0.86, pb.cz, 0.2, 0.28, 0.62, 10, "#e2ddd4");
    parkSolidBatch.addBox(pb.cx, PARK_TOP_Y + 1.42, pb.cz, 0.82, 0.1, 0.82, 0, "#dfd9cf", 0.3);

    // Warm timber benches framing the reflecting pool
    addParkBench(parkSolidBatch, pb.cx, PARK_TOP_Y, pb.cz - poolD * 0.5 - 1.05, 0);
    addParkBench(parkSolidBatch, pb.cx, PARK_TOP_Y, pb.cz + poolD * 0.5 + 1.05, Math.PI);
    addParkBench(parkSolidBatch, pb.cx - poolW * 0.5 - 1.05, PARK_TOP_Y, pb.cz, Math.PI * 0.5);
    addParkBench(parkSolidBatch, pb.cx + poolW * 0.5 + 1.05, PARK_TOP_Y, pb.cz, -Math.PI * 0.5);

    // Dark steel perimeter bollards around the park
    const bOffX = pb.bw * 0.5 - 0.35;
    const bOffZ = pb.bd * 0.5 - 0.35;
    const bxCoords = [-bOffX, -bOffX * 0.5, 0, bOffX * 0.5, bOffX];
    const bzCoords = [-bOffZ, -bOffZ * 0.5, 0, bOffZ * 0.5, bOffZ];
    for (let i = 0; i < bxCoords.length; i += 1) {
      parkPoleBatch.addCylinder(pb.cx + bxCoords[i], SIDEWALK_TOP_Y, pb.cz - bOffZ, 0.06, 0.06, 0.52, 6, "#2c3138");
      parkPoleBatch.addCylinder(pb.cx + bxCoords[i], SIDEWALK_TOP_Y, pb.cz + bOffZ, 0.06, 0.06, 0.52, 6, "#2c3138");
    }
    for (let i = 1; i < bzCoords.length - 1; i += 1) {
      parkPoleBatch.addCylinder(pb.cx - bOffX, SIDEWALK_TOP_Y, pb.cz + bzCoords[i], 0.06, 0.06, 0.52, 6, "#2c3138");
      parkPoleBatch.addCylinder(pb.cx + bOffX, SIDEWALK_TOP_Y, pb.cz + bzCoords[i], 0.06, 0.06, 0.52, 6, "#2c3138");
    }

    // Cafe umbrellas and seed-varied plaza furniture at lawn corners and entrances
    const parkGlowBatch = lampGlowBatches[parkRing];
    const umbColors = [
      ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)],
      ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)],
    ];
    const cornerProps = [
      [-lawnW * 0.32, -lawnD * 0.3, 0],
      [lawnW * 0.32, lawnD * 0.3, Math.PI],
      [-lawnW * 0.32, lawnD * 0.3, Math.PI * 0.5],
      [lawnW * 0.32, -lawnD * 0.3, -Math.PI * 0.5],
    ];
    const parkPool = [
      "cafe_parasol",
      "pergola_gazebo",
      "sculpture",
      "food_kiosk",
      "flowerbed",
      "bistro_table",
      "newsstand",
      "clock_pillar",
      "fountain_obelisk",
    ];
    for (let i = 0; i < cornerProps.length; i += 1) {
      const [ux, uz, yaw] = cornerProps[i];
      const propKind = i < 2
        ? parkPool[Math.floor(rng() * 4)]
        : parkPool[Math.floor(rng() * parkPool.length)];
      const accent = i < 2 ? umbColors[i] : ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
      addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx + ux, PARK_TOP_Y, pb.cz + uz, yaw, propKind, accent);
    }
    const edgeAccent = ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
    addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx, SIDEWALK_TOP_Y, pb.maxZ - 0.65, 0, "plaza_arch", edgeAccent);
    addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx + 1.4, SIDEWALK_TOP_Y, pb.minZ + 0.65, Math.PI, "wayfinding_totem", edgeAccent);
    addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx - 1.5, SIDEWALK_TOP_Y, pb.minZ + 0.65, Math.PI, "bike_rack", edgeAccent);
    addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx + 1.6, SIDEWALK_TOP_Y, pb.maxZ - 0.65, 0, "drinking_fountain", edgeAccent);
    addStreetAndPlazaProp(parkSolidBatch, parkPoleBatch, parkGlowBatch, pb.cx - 1.6, SIDEWALK_TOP_Y, pb.maxZ - 0.65, 0, "mailbox", edgeAccent);

    // Park promenade sidewalk loop
    const parkUnlock = GROUND_ROAD_RANGES[parkRing][1] + 0.04;
    sidewalkPaths.push({
      points: [
        { x: pb.minX + 1.2, y: SIDEWALK_TOP_Y, z: pb.minZ + 1.2 },
        { x: pb.maxX - 1.2, y: SIDEWALK_TOP_Y, z: pb.minZ + 1.2 },
        { x: pb.maxX - 1.2, y: SIDEWALK_TOP_Y, z: pb.maxZ - 1.2 },
        { x: pb.minX + 1.2, y: SIDEWALK_TOP_Y, z: pb.maxZ - 1.2 },
        { x: pb.minX + 1.2, y: SIDEWALK_TOP_Y, z: pb.minZ + 1.2 },
      ],
      width: 1.85,
      unlockGrowth: parkUnlock,
    });
    if (pb.bw >= 9 && pb.bd >= 9) {
      sidewalkPaths.push({
        points: [
          { x: pb.minX + 2.6, y: SIDEWALK_TOP_Y, z: pb.minZ + 2.6 },
          { x: pb.maxX - 2.6, y: SIDEWALK_TOP_Y, z: pb.minZ + 2.6 },
          { x: pb.maxX - 2.6, y: SIDEWALK_TOP_Y, z: pb.maxZ - 2.6 },
          { x: pb.minX + 2.6, y: SIDEWALK_TOP_Y, z: pb.maxZ - 2.6 },
          { x: pb.minX + 2.6, y: SIDEWALK_TOP_Y, z: pb.minZ + 2.6 },
        ],
        width: 1.65,
        unlockGrowth: parkUnlock,
      });
    }
  }

  // -------------------------------------------------------------------------
  // 3. Populate 4 Outward Growth Tiers with 160-220+ Diverse Buildings
  // -------------------------------------------------------------------------
  const tierCollectors = [
    createStyledCollector(solidBuildingMat),
    createStyledCollector(solidBuildingMat),
    createStyledCollector(solidBuildingMat),
    createStyledCollector(solidBuildingMat),
  ];

  // Track placed footprints to prevent building-vs-building overlaps
  const placedBoxes = [];

  /**
   * Determine growth tier index (0..3) based on distance from city center.
   *
   * Parameters
   * ----------
   * x
   *     World X coordinate
   * z
   *     World Z coordinate
   *
   * Returns
   * -------
   * tierIndex
   *     Integer in [0, 3]
   */
  function pickTier(x, z) {
    return ringFor(x, z);
  }

  let familyCursor = Math.floor(rng() * FAMILY_KEYS.length);

  /**
   * Attempt to place one styled building or monumental skyscraper at (x, z).
   *
   * Parameters
   * ----------
   * x
   *     Lot center X
   * z
   *     Lot center Z
   * w
   *     Footprint width along X
   * d
   *     Footprint depth along Z
   * h
   *     Total building height
   * rotY
   *     Cardinal rotation angle (0, PI/2, PI, -PI/2)
   * isSkyscraper
   *     When true, construct a stepped glass/Art Deco tower
   *
   * Returns
   * -------
   * placed
   *     True if the building was added without colliding with obstacles
   */
  function tryPlaceLot(x, z, w, d, h, rotY, isSkyscraper = false) {
    if (infillBuildings >= MAX_INFILL_BUILDINGS) return false;
    const halfW = w * 0.5;
    const halfD = d * 0.5;
    const box = { minX: x - halfW, maxX: x + halfW, minZ: z - halfD, maxZ: z + halfD };

    if (!isBoxDry(box.minX, box.maxX, box.minZ, box.maxZ)) return false;
    if (hitsObstacle(box, obstacles, BUILDING_CLEARANCE_MARGIN)) return false;
    if (hitsObstacle(box, placedBoxes, 0.25)) return false;

    const lotH = clamp(h, 1.1, MAX_INFILL_HEIGHT);
    const tierIdx = pickTier(x, z);
    const col = tierCollectors[tierIdx];
    const baseY = SIDEWALK_TOP_Y;

    const sStart = col.solid.length;
    const aStart = col.accent.length;
    const waStart = col.windowsActive.length;
    const wdStart = col.windowsDormant.length;
    const lcStart = col.ledCrowns.length;
    const eStart = col.edges.length;

    if (isSkyscraper) {
      addMonumentalSkyscraper(col, {
        x,
        y: baseY,
        z,
        w,
        d,
        h: lotH,
        styleKind: rng() < 0.42 ? "artdeco" : "curtain",
        seed,
        rng,
        rooftopSpots,
      });
    } else {
      // Cycle through all 18 architectural families for maximum visual variety
      const family = FAMILY_KEYS[(familyCursor + Math.floor(rng() * 5)) % FAMILY_KEYS.length];
      familyCursor = (familyCursor + 1 + Math.floor(rng() * 3)) % FAMILY_KEYS.length;
      const repoTag = `metro_${infillBuildings}_${family}_${Math.round(x)}_${Math.round(z)}`;
      const variant = variantFor(repoTag, family, seed);
      const accent = ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
      const distFromCenter = Math.hypot(x, z);
      const distNorm = distFromCenter / Math.max(1, halfExtent);
      const detail = distNorm < 0.38 ? "medium" : distFromCenter > cityRadius * 0.92 ? "low" : "mid";

      addStyledBuilding(
        col,
        {
          x,
          y: baseY,
          z,
          width: w,
          height: lotH,
          depth: d,
          isDormant: false,
          node: { repoName: repoTag },
        },
        {
          family,
          variant,
          accent,
          lit: rng() < 0.14,
          archived: false,
          detail,
        },
      );

      if (lotH >= 2.1) {
        rooftopSpots.push({ x, y: baseY + lotH, z, height: lotH, kind: "hvac" });
      }
    }

    // Cap total emitted height (including decorative spires/crowns) strictly to MAX_INFILL_HEIGHT
    capBatchSliceHeight(
      [
        { list: col.solid, start: sStart },
        { list: col.accent, start: aStart },
        { list: col.windowsActive, start: waStart },
        { list: col.windowsDormant, start: wdStart },
        { list: col.ledCrowns, start: lcStart },
        { list: col.edges, start: eStart },
      ],
      baseY,
      MAX_INFILL_HEIGHT,
    );

    // Rotate building chunks around its own lot center so entrances face the street
    rotateBatchSlice(col.solid, sStart, x, z, rotY);
    rotateBatchSlice(col.accent, aStart, x, z, rotY);
    rotateBatchSlice(col.windowsActive, waStart, x, z, rotY);
    rotateBatchSlice(col.windowsDormant, wdStart, x, z, rotY);
    rotateBatchSlice(col.ledCrowns, lcStart, x, z, rotY);
    rotateBatchSlice(col.edges, eStart, x, z, rotY);

    placedBoxes.push(box);
    infillBuildings += 1;
    return true;
  }

  // Pack open rectangular blocks with granite sidewalks and low-rise lots (1.1m-2.8m)
  let skyscraperCount = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.isPark) continue;

    // Only pave a full block sidewalk slab if the block itself is obstacle-free and dry
    if (!b.blocked) {
      const bRing = ringFor(b.cx, b.cz);
      const bUnlock = GROUND_ROAD_RANGES[bRing][1] + 0.04;
      sidewalkBatches[bRing].addBox(b.cx, 0, b.cz, b.bw, SIDEWALK_THICKNESS, b.bd, 0, "#c8c5bd", 0.52);
      sidewalkPaths.push({
        points: [
          { x: b.minX + 0.74, y: SIDEWALK_TOP_Y, z: b.minZ + 0.74 },
          { x: b.maxX - 0.74, y: SIDEWALK_TOP_Y, z: b.minZ + 0.74 },
          { x: b.maxX - 0.74, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.74 },
          { x: b.minX + 0.74, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.74 },
          { x: b.minX + 0.74, y: SIDEWALK_TOP_Y, z: b.minZ + 0.74 },
        ],
        width: 1.24,
        unlockGrowth: bUnlock,
      });
      if (b.bw >= 11 && b.bd >= 11) {
        sidewalkPaths.push({
          points: [
            { x: b.minX + 0.42, y: SIDEWALK_TOP_Y, z: b.minZ + 0.42 },
            { x: b.maxX - 0.42, y: SIDEWALK_TOP_Y, z: b.minZ + 0.42 },
            { x: b.maxX - 0.42, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.42 },
            { x: b.minX + 0.42, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.42 },
            { x: b.minX + 0.42, y: SIDEWALK_TOP_Y, z: b.minZ + 0.42 },
          ],
          width: 0.76,
          unlockGrowth: bUnlock,
        });
      }
    }

    const pad = 1.48;
    const innerMinX = b.minX + pad;
    const innerMaxX = b.maxX - pad;
    const innerMinZ = b.minZ + pad;
    const innerMaxZ = b.maxZ - pad;
    const iw = innerMaxX - innerMinX;
    const id = innerMaxZ - innerMinZ;
    if (iw < 3 || id < 3) continue;

    const isDowntown = b.distCenter < halfExtent * 0.62;
    const isMidtown = b.distCenter < halfExtent * 0.92;
    const bRing = ringFor(b.cx, b.cz);
    const blockIsCourtyard = !b.blocked && isDowntown && rng() < 0.24;

    // Split each block into clean orthogonal lots capped for smooth frame budget
    const cols = iw >= 11.5 && isDowntown && rng() < 0.35 ? 3 : 2;
    const rows = id >= 11.5 && isDowntown && rng() < 0.35 ? 3 : 2;
    const cellW = iw / cols;
    const cellD = id / rows;
    const lotGap = 0.72;

    for (let cx = 0; cx < cols; cx += 1) {
      for (let cz = 0; cz < rows; cz += 1) {
        if (infillBuildings >= MAX_INFILL_BUILDINGS) break;
        const lx = innerMinX + cellW * (cx + 0.5);
        const lz = innerMinZ + cellD * (cz + 0.5);
        const maxW = Math.max(2.3, cellW - lotGap);
        const maxD = Math.max(2.3, cellD - lotGap);
        const w = clamp(maxW * (0.82 + rng() * 0.16), 2.35, 4.8);
        const d = clamp(maxD * (0.82 + rng() * 0.16), 2.35, 4.8);

        // Pick cardinal yaw facing the nearest perimeter street
        let rotY = 0;
        if (cz === 0) rotY = Math.PI;
        else if (cz === rows - 1) rotY = 0;
        else if (cx === 0) rotY = -Math.PI * 0.5;
        else if (cx === cols - 1) rotY = Math.PI * 0.5;

        const isCorner = (cx === 0 || cx === cols - 1) && (cz === 0 || cz === rows - 1);

        // Leave an occasional pocket plaza or corner kiosk lot for varied urban rhythm
        const isPocketPlaza =
          (blockIsCourtyard && cx === Math.floor(cols / 2) && cz === Math.floor(rows / 2)) ||
          (!b.blocked && isCorner && rng() < 0.08);
        if (isPocketPlaza && isBoxDry(lx - 1.2, lx + 1.2, lz - 1.2, lz + 1.2) && !hitsObstacle({ minX: lx - 1.2, maxX: lx + 1.2, minZ: lz - 1.2, maxZ: lz + 1.2 }, obstacles, BUILDING_CLEARANCE_MARGIN)) {
          const propChoice = PLAZA_PROP_TYPES[Math.floor(rng() * PLAZA_PROP_TYPES.length)];
          const accent = ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
          addStreetAndPlazaProp(sidewalkBatches[bRing], poleBatches[bRing], lampGlowBatches[bRing], lx, SIDEWALK_TOP_Y, lz, rotY, propChoice, accent);
          addStreetAndPlazaProp(sidewalkBatches[bRing], poleBatches[bRing], lampGlowBatches[bRing], lx + 0.9, SIDEWALK_TOP_Y, lz - 0.7, rotY + Math.PI * 0.5, "planter_box", accent);
          continue;
        }

        const wantsSkyscraper =
          isDowntown && isCorner && skyscraperCount < 14 && rng() < 0.45 && w >= 2.8 && d >= 2.8;

        if (wantsSkyscraper) {
          const h = 1.9 + rng() * 0.9;
          if (tryPlaceLot(lx, lz, w, d, h, rotY, true)) {
            skyscraperCount += 1;
          }
        } else {
          const h = isDowntown
            ? 1.9 + rng() * 0.9
            : isMidtown
              ? 1.5 + rng() * 0.9
              : 1.1 + rng() * 0.8;
          tryPlaceLot(lx, lz, w, d, h, rotY, false);
        }
      }
    }

    // Add seed-varied street furniture along open block sidewalk corners
    if (!b.blocked && rng() < 0.65) {
      const sidePropPool = ["newsstand", "solar_shelter", "wayfinding_totem", "bike_rack", "street_banner", "trash_bin", "mailbox", "bollard", "planter_box", "flowerbed"];
      const pickProp = sidePropPool[Math.floor(rng() * sidePropPool.length)];
      const accent = ACCENT_PALETTE[Math.floor(rng() * ACCENT_PALETTE.length)];
      const sx = rng() < 0.5 ? b.minX + 0.65 : b.maxX - 0.65;
      const sz = rng() < 0.5 ? b.minZ + 0.65 : b.maxZ - 0.65;
      if (isDryLand(sx, sz)) {
        addStreetAndPlazaProp(sidewalkBatches[bRing], poleBatches[bRing], lampGlowBatches[bRing], sx, SIDEWALK_TOP_Y, sz, Math.floor(rng() * 4) * (Math.PI * 0.5), pickProp, accent);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2b. Hero GitHub District Pedestrian Connectors & Perimeter Sidewalk Loops
  // -------------------------------------------------------------------------
  if (Array.isArray(districts)) {
    for (let i = 0; i < districts.length; i += 1) {
      const dist = districts[i];
      if (!dist || !Number.isFinite(dist.x) || !Number.isFinite(dist.z)) continue;
      const padW = Number.isFinite(dist.padWidth) ? dist.padWidth : 8;
      const padD = Number.isFinite(dist.padDepth) ? dist.padDepth : 8;
      const pMinX = dist.x - padW * 0.5;
      const pMaxX = dist.x + padW * 0.5;
      const pMinZ = dist.z - padD * 0.5;
      const pMaxZ = dist.z + padD * 0.5;

      // Push dry district-perimeter pedestrian loop so walkers circle hero towers
      if (isBoxDry(pMinX - 0.78, pMaxX + 0.78, pMinZ - 0.78, pMaxZ + 0.78)) {
        const dRing = ringFor(dist.x, dist.z);
        sidewalkPaths.push({
          points: [
            { x: pMinX - 0.78, y: SIDEWALK_TOP_Y, z: pMinZ - 0.78 },
            { x: pMaxX + 0.78, y: SIDEWALK_TOP_Y, z: pMinZ - 0.78 },
            { x: pMaxX + 0.78, y: SIDEWALK_TOP_Y, z: pMaxZ + 0.78 },
            { x: pMinX - 0.78, y: SIDEWALK_TOP_Y, z: pMaxZ + 0.78 },
            { x: pMinX - 0.78, y: SIDEWALK_TOP_Y, z: pMinZ - 0.78 },
          ],
          width: 1.32,
          unlockGrowth: GROUND_ROAD_RANGES[dRing][1] + 0.04,
        });
      }

      const connStreetW = 3.6;
      const connHalfW = connStreetW * 0.5;
      const ownPadBox = { minX: pMinX - 0.1, maxX: pMaxX + 0.1, minZ: pMinZ - 0.1, maxZ: pMaxZ + 0.1 };
      const otherObstacles = obstacles.filter(
        (ob) => !aabbOverlaps(ob, ownPadBox, 0.2),
      );

      /**
       * Check whether a strictly axis-aligned connector leg is dry and clear
       * of all infill buildings and other hero district obstacles.
       *
       * Parameters
       * ----------
       * ax
       *     Start X coordinate
       * az
       *     Start Z coordinate
       * bx
       *     End X coordinate
       * bz
       *     End Z coordinate
       *
       * Returns
       * -------
       * clear
       *     True when the segment is dry and collision-free
       */
      const isOrthogonalLegClear = (ax, az, bx, bz) => {
        if (!isSegmentDry(ax, az, bx, bz, 6)) return false;
        const alongX = Math.abs(bx - ax) >= Math.abs(bz - az);
        const legBox = alongX
          ? {
              minX: Math.min(ax, bx) + 0.25,
              maxX: Math.max(ax, bx) - 0.25,
              minZ: az - connHalfW,
              maxZ: az + connHalfW,
            }
          : {
              minX: ax - connHalfW,
              maxX: ax + connHalfW,
              minZ: Math.min(az, bz) + 0.25,
              maxZ: Math.max(az, bz) - 0.25,
            };
        if (legBox.maxX <= legBox.minX || legBox.maxZ <= legBox.minZ) {
          return true;
        }
        if (hitsObstacle(legBox, otherObstacles, 0.2)) return false;
        if (hitsObstacle(legBox, placedBoxes, 0.15)) return false;
        return true;
      };

      const edgeMidpoints = [
        { x: dist.x, z: pMinZ, axis: "Z" },
        { x: dist.x, z: pMaxZ, axis: "Z" },
        { x: pMinX, z: dist.z, axis: "X" },
        { x: pMaxX, z: dist.z, axis: "X" },
      ];

      let bestLegs = null;
      let bestDist = Infinity;

      // Pass 1: strictly pure-X or pure-Z straight street extensions
      for (let e = 0; e < edgeMidpoints.length; e += 1) {
        const em = edgeMidpoints[e];
        if (!isDryLand(em.x, em.z)) continue;

        if (em.axis === "X") {
          for (let ix = 0; ix < numLines; ix += 1) {
            const rcx = gridX[ix];
            const hw = roadWidthsX[ix] * 0.5;
            const targetX = em.x < rcx ? rcx - hw : rcx + hw;
            const dLen = Math.abs(targetX - em.x);
            if (dLen < 0.7 || dLen >= bestDist || dLen > 38) continue;
            for (let iz = 0; iz < numBlocks; iz += 1) {
              if (!openNS[ix][iz]) continue;
              const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
              const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
              if (em.z < z0 + 0.5 || em.z > z1 - 0.5) continue;
              if (isOrthogonalLegClear(em.x, em.z, targetX, em.z)) {
                bestDist = dLen;
                bestLegs = [{ ax: em.x, az: em.z, bx: targetX, bz: em.z }];
              }
            }
          }
        } else {
          for (let iz = 0; iz < numLines; iz += 1) {
            const rcz = gridZ[iz];
            const hd = roadWidthsZ[iz] * 0.5;
            const targetZ = em.z < rcz ? rcz - hd : rcz + hd;
            const dLen = Math.abs(targetZ - em.z);
            if (dLen < 0.7 || dLen >= bestDist || dLen > 38) continue;
            for (let ix = 0; ix < numBlocks; ix += 1) {
              if (!openEW[iz][ix]) continue;
              const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
              const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
              if (em.x < x0 + 0.5 || em.x > x1 - 0.5) continue;
              if (isOrthogonalLegClear(em.x, em.z, em.x, targetZ)) {
                bestDist = dLen;
                bestLegs = [{ ax: em.x, az: em.z, bx: em.x, bz: targetZ }];
              }
            }
          }
        }
      }

      // Pass 2: clean 90-degree L-junction if no straight pure-X/Z segment fit
      if (!bestLegs) {
        for (let e = 0; e < edgeMidpoints.length; e += 1) {
          const em = edgeMidpoints[e];
          if (!isDryLand(em.x, em.z)) continue;

          if (em.axis === "Z") {
            for (let ix = 0; ix < numLines; ix += 1) {
              const rcx = gridX[ix];
              const hw = roadWidthsX[ix] * 0.5;
              const targetX = em.x < rcx ? rcx - hw : rcx + hw;
              for (let iz = 0; iz < numBlocks; iz += 1) {
                if (!openNS[ix][iz]) continue;
                const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
                const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
                const cornerZ = clamp(em.z, z0 + 0.8, z1 - 0.8);
                const len1 = Math.abs(cornerZ - em.z);
                const len2 = Math.abs(targetX - em.x);
                const total = len1 + len2;
                if (len1 < 1.2 || len2 < 1.2 || total >= bestDist || total > 38) continue;
                if (
                  isOrthogonalLegClear(em.x, em.z, em.x, cornerZ) &&
                  isOrthogonalLegClear(em.x, cornerZ, targetX, cornerZ)
                ) {
                  bestDist = total;
                  bestLegs = [
                    { ax: em.x, az: em.z, bx: em.x, bz: cornerZ },
                    { ax: em.x, az: cornerZ, bx: targetX, bz: cornerZ },
                  ];
                }
              }
            }
          } else {
            for (let iz = 0; iz < numLines; iz += 1) {
              const rcz = gridZ[iz];
              const hd = roadWidthsZ[iz] * 0.5;
              const targetZ = em.z < rcz ? rcz - hd : rcz + hd;
              for (let ix = 0; ix < numBlocks; ix += 1) {
                if (!openEW[iz][ix]) continue;
                const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
                const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
                const cornerX = clamp(em.x, x0 + 0.8, x1 - 0.8);
                const len1 = Math.abs(cornerX - em.x);
                const len2 = Math.abs(targetZ - em.z);
                const total = len1 + len2;
                if (len1 < 1.2 || len2 < 1.2 || total >= bestDist || total > 38) continue;
                if (
                  isOrthogonalLegClear(em.x, em.z, cornerX, em.z) &&
                  isOrthogonalLegClear(cornerX, em.z, cornerX, targetZ)
                ) {
                  bestDist = total;
                  bestLegs = [
                    { ax: em.x, az: em.z, bx: cornerX, bz: em.z },
                    { ax: cornerX, az: em.z, bx: cornerX, bz: targetZ },
                  ];
                }
              }
            }
          }
        }
      }

      if (bestLegs) {
        const connSidewalkOffset = connHalfW + 0.18 + 0.425;
        let maxRing = 0;
        for (let l = 0; l < bestLegs.length; l += 1) {
          const leg = bestLegs[l];
          const isLast = l === bestLegs.length - 1;
          const cRing = ringFor((leg.ax + leg.bx) * 0.5, (leg.az + leg.bz) * 0.5);
          maxRing = Math.max(maxRing, ringFor(leg.ax, leg.az), ringFor(leg.bx, leg.bz), cRing);

          addOrthogonalConnectorSegment(
            asphaltBatches[cRing],
            connectorSidewalkBatches[cRing],
            markingBatches[cRing],
            poleBatches[cRing],
            lampGlowBatches[cRing],
            leg.ax,
            leg.az,
            leg.bx,
            leg.bz,
            isLast && bestDist > 1.2,
            isDryLand,
            connStreetW,
          );

          // Square asphalt corner pad where an L-junction bends at 90 degrees
          if (!isLast) {
            asphaltBatches[cRing].addFlatRect(leg.bx, ASPHALT_Y, leg.bz, connStreetW, connStreetW, "#20242c", 0.48);
          }

          const legDx = leg.bx - leg.ax;
          const legDz = leg.bz - leg.az;
          const legLen = Math.hypot(legDx, legDz);
          if (legLen > 0.05) {
            const nx = -legDz / legLen;
            const nz = legDx / legLen;
            const legUnlock = GROUND_ROAD_RANGES[maxRing][1] + 0.04;
            for (const side of [-1, 1]) {
              const ox = nx * side * connSidewalkOffset;
              const oz = nz * side * connSidewalkOffset;
              sidewalkPaths.push({
                points: [
                  { x: leg.ax + ox, y: SIDEWALK_TOP_Y, z: leg.az + oz },
                  { x: leg.bx + ox, y: SIDEWALK_TOP_Y, z: leg.bz + oz },
                ],
                width: 0.82,
                unlockGrowth: legUnlock,
              });
            }
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2c. Curbside Parked Cars Along Open Dry Boulevards (Per-Ring Batches)
  // -------------------------------------------------------------------------
  const maxParkedCars = 26;
  let parkedCarCount = 0;

  for (let ix = 0; ix < numLines && parkedCarCount < maxParkedCars; ix += 1) {
    const cx = gridX[ix];
    const hw = roadWidthsX[ix] * 0.5;
    if (hw < 2.0) continue;
    for (let iz = 0; iz < numBlocks && parkedCarCount < maxParkedCars; iz += 1) {
      if (!openNS[ix][iz]) continue;
      if ((ix + iz) % 2 !== 0 && parkedCarCount > 10) continue;
      const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
      const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
      if (z1 - z0 < 7.8) continue;
      const side = (ix + iz) % 2 === 0 ? 1 : -1;
      const carX = cx + side * (hw - 0.62);
      const carZ = (z0 + z1) * 0.5 + (rng() - 0.5) * 2.2;
      if (!isDryLand(carX, carZ)) continue;
      const carColor = PARKED_CAR_COLORS[Math.floor(rng() * PARKED_CAR_COLORS.length)];
      const carRing = ringFor(carX, carZ);
      addParkedCar(
        parkedCarBodyBatches[carRing],
        parkedCarGlassBatches[carRing],
        carX,
        ASPHALT_Y,
        carZ,
        side > 0 ? 0 : Math.PI,
        carColor,
      );
      parkedCarCount += 1;
    }
  }

  for (let iz = 0; iz < numLines && parkedCarCount < maxParkedCars; iz += 1) {
    const cz = gridZ[iz];
    const hd = roadWidthsZ[iz] * 0.5;
    if (hd < 2.0) continue;
    for (let ix = 0; ix < numBlocks && parkedCarCount < maxParkedCars; ix += 1) {
      if (!openEW[iz][ix]) continue;
      const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
      const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
      if (x1 - x0 < 7.8) continue;
      const side = (ix + iz) % 2 === 0 ? 1 : -1;
      const carX = (x0 + x1) * 0.5 + (rng() - 0.5) * 2.2;
      const carZ = cz + side * (hd - 0.62);
      if (!isDryLand(carX, carZ)) continue;
      const carColor = PARKED_CAR_COLORS[Math.floor(rng() * PARKED_CAR_COLORS.length)];
      const carRing = ringFor(carX, carZ);
      addParkedCar(
        parkedCarBodyBatches[carRing],
        parkedCarGlassBatches[carRing],
        carX,
        ASPHALT_Y,
        carZ,
        side > 0 ? -Math.PI * 0.5 : Math.PI * 0.5,
        carColor,
      );
      parkedCarCount += 1;
    }
  }

  // Build static infrastructure meshes partitioned by radial ring
  for (let r = 0; r < 4; r += 1) {
    const gGroup = ringGroundGroups[r];
    const fGroup = ringFixtureGroups[r];

    const concreteGroundMesh = registerBatchMesh(
      concreteGroundBatches[r],
      concreteMat,
      `metro_concrete_ground_r${r}`,
      false,
      true,
    );
    if (concreteGroundMesh) gGroup.add(concreteGroundMesh);

    const asphaltMesh = registerBatchMesh(asphaltBatches[r], asphaltMat, `metro_asphalt_r${r}`, false, true);
    const markingMesh = registerBatchMesh(markingBatches[r], markingMat, `metro_markings_r${r}`, false, false);
    if (asphaltMesh) gGroup.add(asphaltMesh);
    if (markingMesh) gGroup.add(markingMesh);

    const sidewalkMesh = registerBatchMesh(sidewalkBatches[r], sidewalkMat, `metro_sidewalks_r${r}`, false, true);
    if (sidewalkMesh) gGroup.add(sidewalkMesh);

    const connectorSidewalkMesh = registerBatchMesh(
      connectorSidewalkBatches[r],
      sidewalkMat,
      `metro_district_connectors_r${r}`,
      false,
      true,
    );
    if (connectorSidewalkMesh) gGroup.add(connectorSidewalkMesh);

    const poleMesh = registerBatchMesh(poleBatches[r], fixtureMat, `metro_poles_r${r}`, true, true);
    const lampGlowMesh = registerBatchMesh(lampGlowBatches[r], lampGlowMat, `metro_lamp_glow_r${r}`, false, false);
    const signalLensMesh = registerBatchMesh(signalLensBatches[r], signalLensMat, `metro_signal_lenses_r${r}`, false, false);
    if (poleMesh) fGroup.add(poleMesh);
    if (lampGlowMesh) fGroup.add(lampGlowMesh);
    if (signalLensMesh) fGroup.add(signalLensMesh);

    const parkedCarBodyMesh = registerBatchMesh(
      parkedCarBodyBatches[r],
      accentBuildingMat,
      `metro_parked_car_bodies_r${r}`,
      true,
      true,
    );
    const parkedCarGlassMesh = registerBatchMesh(
      parkedCarGlassBatches[r],
      winDormantMat,
      `metro_parked_car_glass_r${r}`,
      false,
      false,
    );
    if (parkedCarBodyMesh) fGroup.add(parkedCarBodyMesh);
    if (parkedCarGlassMesh) fGroup.add(parkedCarGlassMesh);
  }

  const grassMesh = registerBatchMesh(grassBatch, grassMat, "metro_park_grass", false, true);
  const parkSolidMesh = registerBatchMesh(parkSolidBatch, sidewalkMat, "metro_park_furniture", true, true);
  const waterMesh = registerBatchMesh(waterBatch, waterMat, "metro_park_pool", false, true);
  if (grassMesh) parkGroup.add(grassMesh);
  if (parkSolidMesh) parkGroup.add(parkSolidMesh);
  if (waterMesh) parkGroup.add(waterMesh);

  // Merge each growth tier into draw-call-efficient meshes
  const tierGroups = [];
  for (let i = 0; i < tierCollectors.length; i += 1) {
    const col = tierCollectors[i];
    const tg = new THREE.Group();
    tg.name = `metro_tier_${i}`;

    const mSolid = registerGeoMesh(
      safeMergeGeometries(col.solid, "#8d857b"),
      solidBuildingMat,
      `metro_tier_${i}_solid`,
      true,
      true,
    );
    const mAccent = registerGeoMesh(
      safeMergeGeometries(col.accent, "#4c525e"),
      accentBuildingMat,
      `metro_tier_${i}_accent`,
      false,
      true,
    );
    const mWinActive = registerGeoMesh(
      safeMergeGeometries(col.windowsActive, "#364a60"),
      winActiveMat,
      `metro_tier_${i}_win_active`,
      false,
      false,
    );
    if (mWinActive) {
      mWinActive.userData.growLit = true;
    }
    const mWinDormant = registerGeoMesh(
      safeMergeGeometries(col.windowsDormant, "#4b5868"),
      winDormantMat,
      `metro_tier_${i}_win_dormant`,
      false,
      false,
    );
    const mLedCrowns = registerGeoMesh(
      safeMergeGeometries(col.ledCrowns, "#ffd078"),
      ledCrownMat,
      `metro_tier_${i}_led_crowns`,
      false,
      false,
    );
    const edgeGeo = safeMergeEdges(col.edges);
    let mEdges = null;
    if (edgeGeo) {
      ownedGeometries.push(edgeGeo);
      mEdges = new THREE.LineSegments(edgeGeo, edgeLineMat);
      mEdges.name = `metro_tier_${i}_edges`;
    }

    if (mSolid) tg.add(mSolid);
    if (mAccent) tg.add(mAccent);
    if (mWinActive) tg.add(mWinActive);
    if (mWinDormant) tg.add(mWinDormant);
    if (mEdges) tg.add(mEdges);
    if (mLedCrowns) ledCrownGroup.add(mLedCrowns);

    col.disposeChunks();
    buildingRoot.add(tg);
    tierGroups.push(tg);
  }

  // -------------------------------------------------------------------------
  // 4. Elevated Metro Rail Viaduct & Warm-Lit Central Station (Dry-Safe)
  // -------------------------------------------------------------------------
  const viaductCandidates = [1, numLines - 2, 0, numLines - 1].filter((idx) => idx >= 0 && idx < numLines);
  let metroZIdx = viaductCandidates[0] ?? 1;
  let bestOpenCount = -1;
  let bestSpanStart = 0;
  let bestSpanEnd = 0;

  for (let i = 0; i < viaductCandidates.length; i += 1) {
    const idx = viaductCandidates[i];
    const cz = gridZ[idx];
    let runStart = -1;
    for (let ix = 0; ix <= numBlocks; ix += 1) {
      const segDry =
        ix < numBlocks &&
        openEW[idx][ix] &&
        isBoxDry(gridX[ix], gridX[ix + 1], cz - 1.4, cz + 1.4);
      if (segDry && runStart < 0) runStart = ix;
      if (!segDry && runStart >= 0) {
        const count = ix - runStart;
        if (count > bestOpenCount) {
          bestOpenCount = count;
          metroZIdx = idx;
          bestSpanStart = runStart;
          bestSpanEnd = ix;
        }
        runStart = -1;
      }
    }
  }

  const metroZ = gridZ[metroZIdx];
  const metroStartX = bestOpenCount > 0 ? gridX[bestSpanStart] : gridX[0];
  const metroEndX = bestOpenCount > 0 ? gridX[bestSpanEnd] : gridX[0];
  const pierXs = [];
  if (bestOpenCount > 0 && metroEndX - metroStartX >= 10) {
    for (let ix = bestSpanStart; ix <= bestSpanEnd; ix += 1) {
      const px = gridX[ix];
      const pierBox = { minX: px - 0.65, maxX: px + 0.65, minZ: metroZ - 0.65, maxZ: metroZ + 0.65 };
      if (!hitsObstacle(pierBox, obstacles, 0.8) && isBoxDry(pierBox.minX, pierBox.maxX, pierBox.minZ, pierBox.maxZ)) {
        pierXs.push(px);
      }
    }
  }

  if (bestOpenCount > 0 && metroEndX - metroStartX >= 10 && pierXs.length >= 2) {
    const viaductConcreteBatch = new GeometryBatch(true);
    const viaductSteelBatch = new GeometryBatch(true);
    const stationGlowBatch = new GeometryBatch(true);
    addElevatedMetroViaduct(
      viaductConcreteBatch,
      viaductSteelBatch,
      stationGlowBatch,
      metroZ,
      metroStartX,
      metroEndX,
      pierXs,
      METRO_VIADUCT_Y,
    );
    const vConcMesh = registerBatchMesh(viaductConcreteBatch, viaductConcreteMat, "metro_viaduct_concrete", true, true);
    const vSteelMesh = registerBatchMesh(viaductSteelBatch, steelSupportMat, "metro_viaduct_steel", true, true);
    const vGlowMesh = registerBatchMesh(stationGlowBatch, stationGlowMat, "metro_station_glow", false, false);
    if (vConcMesh) metroViaductGroup.add(vConcMesh);
    if (vSteelMesh) metroViaductGroup.add(vSteelMesh);
    if (vGlowMesh) metroViaductGroup.add(vGlowMesh);
  }

  const metroTrack = {
    points: [
      { x: metroStartX, y: METRO_VIADUCT_Y, z: metroZ },
      { x: metroEndX, y: METRO_VIADUCT_Y, z: metroZ },
    ],
    y: METRO_VIADUCT_Y,
  };

  // -------------------------------------------------------------------------
  // 5. Illuminated Ferris Wheel A-Frame Support near Central Park Edge
  // -------------------------------------------------------------------------
  let ferrisX = 0;
  let ferrisZ = gridZ[numLines - 1] + 8.5;
  let ferrisYaw = 0;
  let ferrisBaseY = SIDEWALK_TOP_Y;
  if (parkBlockIndex >= 0) {
    const pb = blocks[parkBlockIndex];
    ferrisX = pb.cx;
    ferrisZ = pb.minZ + 2.4;
    ferrisBaseY = PARK_TOP_Y;
    ferrisYaw = 0;
  }
  const ferrisHubY = ferrisBaseY + 7.2;
  if (isBoxDry(ferrisX - 3.6, ferrisX + 3.6, ferrisZ - 1.6, ferrisZ + 1.6)) {
    const ferrisConcreteBatch = new GeometryBatch(true);
    const ferrisSteelBatch = new GeometryBatch(true);
    const ferrisGlowBatch = new GeometryBatch(true);
    addFerrisWheelAFrame(
      ferrisConcreteBatch,
      ferrisSteelBatch,
      ferrisGlowBatch,
      ferrisX,
      ferrisBaseY,
      ferrisZ,
      ferrisHubY,
      ferrisYaw,
    );
    const fConcMesh = registerBatchMesh(ferrisConcreteBatch, viaductConcreteMat, "metro_ferris_plinth", true, true);
    const fSteelMesh = registerBatchMesh(ferrisSteelBatch, steelSupportMat, "metro_ferris_steel", true, true);
    const fGlowMesh = registerBatchMesh(ferrisGlowBatch, ledCrownMat, "metro_ferris_hub_glow", false, false);
    if (fConcMesh) ferrisGroup.add(fConcMesh);
    if (fSteelMesh) ferrisGroup.add(fSteelMesh);
    if (fGlowMesh) ferrisGroup.add(fGlowMesh);
  }

  const ferrisPos = {
    x: ferrisX,
    y: ferrisHubY,
    z: ferrisZ,
    radius: FERRIS_RADIUS,
    yaw: ferrisYaw,
  };

  // winActiveMat uses its dedicated metro-apt-glass-v3 shader above

  /**
   * Drive outward urban growth animation from pure forest (0) to dense city (1).
   *
   * Parameters
   * ----------
   * t
   *     Normalized growth progress in [0, 1]
   */
  function setGrowth(t) {
    const g = clamp(Number.isFinite(t) ? t : 0, 0, 1);
    group.visible = g > 0.005;

    for (let i = 0; i < 4; i += 1) {
      const [g0, g1] = GROUND_ROAD_RANGES[i];
      const groundScale = smoothstep(g0, g1, g);
      ringGroundGroups[i].visible = groundScale > 0.005;
      ringGroundGroups[i].scale.set(1, Math.max(0.01, groundScale), 1);

      const [t0, t1] = TIER_RANGES[i];
      const tierScale = smoothstep(t0, t1, g);
      tierGroups[i].visible = tierScale > 0.005;
      tierGroups[i].scale.set(1, Math.max(0.01, tierScale), 1);

      const [f0, f1] = FIXTURE_RANGES[i];
      const fixScale = smoothstep(f0, f1, g);
      ringFixtureGroups[i].visible = fixScale > 0.005;
      ringFixtureGroups[i].scale.set(1, Math.max(0.01, fixScale), 1);
    }

    const parkScale = smoothstep(0.08, 0.34, g);
    parkGroup.visible = parkScale > 0.005;
    parkGroup.scale.set(1, Math.max(0.01, parkScale), 1);

    const viaductScale = smoothstep(0.55, 0.85, g);
    metroViaductGroup.visible = viaductScale > 0.005;
    metroViaductGroup.scale.set(1, Math.max(0.01, viaductScale), 1);

    const ferrisScale = smoothstep(0.42, 0.72, g);
    ferrisGroup.visible = ferrisScale > 0.005;
    ferrisGroup.scale.set(1, Math.max(0.01, ferrisScale), 1);

    ledCrownGroup.visible = g > 0.85;
  }

  /**
   * Toggle glowing office windows, LED crowns, station lights, streetlamps,
   * and signal lenses between day and night.
   *
   * Parameters
   * ----------
   * isNight
   *     True for dusk/night illumination, false for daylight
   */
  function setNight(isNight) {
    const night = Boolean(isNight);
    concreteMat.color.set(night ? CONCRETE_NIGHT_COLOR : CONCRETE_DAY_COLOR);
    aptGlassUniforms.uNight.value = night ? 1.0 : 0.0;
    winActiveMat.emissiveIntensity = 0.0;
    lampGlowMat.emissiveIntensity = night ? 1.8 : 0.25;
    signalLensMat.emissiveIntensity = night ? 1.25 : 0.55;
    const ledBoost = night ? 1.9 : 0.35;
    ledCrownMat.color.setRGB(ledBoost, ledBoost, ledBoost);
    const stationBoost = night ? 1.75 : 0.4;
    stationGlowMat.color.setRGB(stationBoost, stationBoost, stationBoost);
  }

  /**
   * Modulate road, concrete, and sidewalk PBR roughness and reflectivity to
   * simulate wet streets and puddle reflections during rain or storms.
   *
   * Parameters
   * ----------
   * wetness
   *     Normalized surface wetness in [0, 1]
   */
  function setWetness(wetness) {
    const w = clamp(Number.isFinite(wetness) ? wetness : 0, 0, 1);
    asphaltMat.roughness = 0.42 + (0.12 - 0.42) * w;
    asphaltMat.metalness = 0.08 + (0.24 - 0.08) * w;
    asphaltMat.envMapIntensity = 1.55 + (2.9 - 1.55) * w;
    concreteMat.roughness = 0.88 + (0.24 - 0.88) * w;
    concreteMat.envMapIntensity = 1.0 + (2.1 - 1.0) * w;
    sidewalkMat.roughness = 0.86 + (0.28 - 0.86) * w;
  }

  /**
   * Advance animated shader clocks for live per-apartment window switching.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds
   * elapsed
   *     Total elapsed time in seconds
   */
  function update(dt, elapsed) {
    if (Number.isFinite(elapsed)) {
      aptGlassUniforms.uTime.value = elapsed;
    } else if (Number.isFinite(dt)) {
      aptGlassUniforms.uTime.value += dt;
    }
  }

  /**
   * Return summary metrics for diagnostics, tests, and scene telemetry.
   *
   * Returns
   * -------
   * summary
   *     Object containing infillBuildings, roadSegments, lamps, plazaRadius,
   *     skyscrapers, and blocks
   */
  function stats() {
    return {
      infillBuildings,
      roadSegments,
      lamps: lampPositions.length,
      plazaRadius: parkBlockIndex >= 0 ? Math.min(blocks[parkBlockIndex].bw, blocks[parkBlockIndex].bd) * 0.5 : 0,
      skyscrapers: skyscraperCount,
      blocks: blocks.length,
    };
  }

  /**
   * Dispose geometries and materials owned by this module while leaving shared
   * PBR textures untouched.
   */
  function dispose() {
    for (let i = 0; i < ownedGeometries.length; i += 1) {
      ownedGeometries[i].dispose();
    }
    ownedGeometries.length = 0;
    for (let i = 0; i < ownedMaterials.length; i += 1) {
      ownedMaterials[i].dispose();
    }
    ownedMaterials.length = 0;
  }

  const buildingBoxes = [
    ...obstacles.map((b) => ({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ })),
    ...placedBoxes.map((b) => ({ minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ })),
  ];
  const doorways = deriveBuildingDoorways(buildingBoxes, sidewalkPaths, MAX_BUILDING_DOORWAYS);

  setGrowth(1.0);

  return {
    group,
    trafficLoops,
    sidewalkPaths,
    fountainPos,
    lampPositions,
    trafficLightPositions,
    rooftopSpots,
    roadPolylines,
    buildingBoxes,
    doorways,
    metroTrack,
    ferrisPos,
    setGrowth,
    clearAt,
    setNight,
    setWetness,
    update,
    stats,
    dispose,
  };
}

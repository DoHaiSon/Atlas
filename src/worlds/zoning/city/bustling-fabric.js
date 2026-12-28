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
const ASPHALT_Y = 0.05;
const MARKING_Y = 0.072;
const SIDEWALK_TOP_Y = 0.14;
const SIDEWALK_THICKNESS = 0.14;
const PARK_TOP_Y = 0.16;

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
]);

const METRO_VIADUCT_Y = 4.8;
const FERRIS_RADIUS = 6.2;
const MAX_INFILL_BUILDINGS = 140;

const TIER_RANGES = Object.freeze([
  [0.06, 0.3],
  [0.28, 0.56],
  [0.52, 0.78],
  [0.74, 0.98],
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
 * Add a dark mid-rise boutique office or architectural brick-and-slate
 * apartment block into the provided styled collector.
 *
 * Parameters
 * ----------
 * col
 *     Styled geometry collector
 * params
 *     Tower placement { x, y, z, w, d, h, styleKind, seed, rng, rooftopSpots }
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

  // Ground podium plinth
  const podiumH = Math.min(1.9, h * 0.22);
  col.addBox(col.solid, w + 0.16, 0.24, d + 0.16, x, y + 0.12, z, plinthColor, 0, 0, 0, true);
  col.addBox(col.solid, w, podiumH, d, x, y + 0.24 + podiumH * 0.5, z, bodyColor, 0, 0, 0, true);
  col.addBox(col.windowsActive, w + 0.04, podiumH * 0.62, d + 0.04, x, y + 0.24 + podiumH * 0.44, z, glassColor);
  col.addBox(col.accent, w + 0.14, 0.09, d + 0.14, x, y + 0.24 + podiumH, z, trimColor);

  // Build compact mid-rise stepped tiers
  const tiers = isArtDeco
    ? [
        { scale: 0.94, share: 0.58 },
        { scale: 0.82, share: 0.34 },
      ]
    : [
        { scale: 0.92, share: 0.62 },
        { scale: 0.78, share: 0.3 },
      ];

  const shaftTotal = Math.max(2.2, h - podiumH - 0.85);
  let curY = y + 0.24 + podiumH;
  let topW = w;
  let topD = d;

  for (let i = 0; i < tiers.length; i += 1) {
    const tier = tiers[i];
    const tw = w * tier.scale;
    const td = d * tier.scale;
    const th = shaftTotal * tier.share;

    col.addBox(col.solid, tw, th, td, x, curY + th * 0.5, z, bodyColor, 0, 0, 0, true);

    // Glazed curtain wall with subtle dark spandrel floor bands
    col.addBox(col.windowsActive, tw + 0.04, th - 0.1, td + 0.04, x, curY + th * 0.5, z, glassColor);
    const floorStep = 1.15;
    const floors = Math.max(2, Math.floor(th / floorStep));
    const stepH = th / floors;
    const bandOverhang = 0.08;
    for (let f = 0; f < floors; f += 1) {
      const slabY = curY + stepH * (f + 0.1);
      col.addBox(
        col.accent,
        tw + bandOverhang * 2,
        0.06,
        td + bandOverhang * 2,
        x,
        slabY,
        z,
        balconyColor,
      );
    }

    // Vertical corner pilasters framing the facade
    const pilasterW = isArtDeco ? 0.14 : 0.09;
    const px = tw * 0.5 + 0.03;
    const pz = td * 0.5 + 0.03;
    col.addBox(col.accent, pilasterW, th, pilasterW, x + px, curY + th * 0.5, z + pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x - px, curY + th * 0.5, z + pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x + px, curY + th * 0.5, z - pz, trimColor);
    col.addBox(col.accent, pilasterW, th, pilasterW, x - px, curY + th * 0.5, z - pz, trimColor);

    // Dark parapet cornice ledge
    col.addBox(col.solid, tw + 0.16, 0.11, td + 0.16, x, curY + th + 0.055, z, trimColor);
    curY += th + 0.11;
    topW = tw;
    topD = td;
  }

  // Subtle architectural LED roofline accent strip
  col.addBox(col.ledCrowns, topW + 0.1, 0.12, topD + 0.1, x, curY + 0.06, z, crownLedColor);
  curY += 0.12;

  // Compact rooftop mechanical penthouse
  const pentW = topW * 0.52;
  const pentD = topD * 0.52;
  const pentH = Math.min(0.55, 0.32 + rng() * 0.22);
  col.addBox(col.solid, pentW, pentH, pentD, x, curY + pentH * 0.5, z, metalColor, 0, 0, 0, true);
  col.addBox(col.accent, pentW + 0.1, 0.06, pentD + 0.1, x, curY + pentH + 0.03, z, trimColor);
  curY += pentH + 0.06;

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

/**
 * Create the complete monumental 90-degree orthogonal metropolis fabric.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing districts, districtPositions,
 *     buildingFootprints, cityRadius, heightAt, and seed
 *
 * Returns
 * -------
 * fabric
 *     Object with group, trafficLoops, sidewalkPaths, fountainPos,
 *     lampPositions, trafficLightPositions, rooftopSpots, roadPolylines,
 *     setGrowth, setNight, update, stats, and dispose
 */
export function createBustlingCityFabric(options = {}) {
  const {
    districts = [],
    districtPositions = [],
    buildingFootprints = [],
    cityRadius = 42,
    heightAt = () => 0,
    seed = 42,
  } = options;

  const rng = createRng(Number.isFinite(seed) ? seed : 42);
  const obstacles = buildObstacles(buildingFootprints, districtPositions);
  const textures = getZoningPbrTextures();

  const group = new THREE.Group();
  group.name = "bustling-city-fabric";

  const roadGroup = new THREE.Group();
  roadGroup.name = "metro-road-grid";
  const sidewalkGroup = new THREE.Group();
  sidewalkGroup.name = "metro-sidewalks";
  const parkGroup = new THREE.Group();
  parkGroup.name = "metro-central-park";
  const fixtureGroup = new THREE.Group();
  fixtureGroup.name = "metro-street-fixtures";
  const metroViaductGroup = new THREE.Group();
  metroViaductGroup.name = "metro-elevated-viaduct";
  const ferrisGroup = new THREE.Group();
  ferrisGroup.name = "metro-ferris-aframe";
  const ledCrownGroup = new THREE.Group();
  ledCrownGroup.name = "metro-led-crowns";
  const buildingRoot = new THREE.Group();
  buildingRoot.name = "metro-buildings";

  group.add(roadGroup, sidewalkGroup, parkGroup, fixtureGroup, metroViaductGroup, ferrisGroup, ledCrownGroup, buildingRoot);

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
  const asphaltMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      map: textures?.asphaltMap ?? null,
      normalMap: textures?.asphaltNormal ?? null,
      roughness: 0.42,
      metalness: 0.08,
      envMapIntensity: 1.55,
      side: THREE.DoubleSide,
    }),
  );

  const markingMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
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
  const gridSpacing = (halfExtent * 2) / numBlocks;

  const gridX = [];
  const gridZ = [];
  const roadWidthsX = [];
  const roadWidthsZ = [];
  const midIdx = Math.floor(numLines / 2);

  for (let i = 0; i < numLines; i += 1) {
    const pos = -halfExtent + i * gridSpacing;
    gridX.push(pos);
    gridZ.push(pos);
    const isMain = i === 0 || i === numLines - 1 || i === midIdx || (numLines >= 8 && i === midIdx - 1);
    roadWidthsX.push(isMain ? 5.4 : 4.2);
    roadWidthsZ.push(isMain ? 5.4 : 4.2);
  }

  const asphaltBatch = new GeometryBatch(true);
  const markingBatch = new GeometryBatch(true);
  const sidewalkBatch = new GeometryBatch(true);
  const grassBatch = new GeometryBatch(true);
  const parkSolidBatch = new GeometryBatch(true);
  const waterBatch = new GeometryBatch(true);
  const poleBatch = new GeometryBatch(true);
  const lampGlowBatch = new GeometryBatch(true);
  const signalLensBatch = new GeometryBatch(true);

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

  let gantryCount = 0;
  let busShelterCount = 0;

  // Build North-South Avenue segments
  for (let ix = 0; ix < numLines; ix += 1) {
    const cx = gridX[ix];
    const w = roadWidthsX[ix];
    const hw = w * 0.5;
    const isMain = w >= 5.0;

    for (let iz = 0; iz < numBlocks; iz += 1) {
      const z0 = gridZ[iz] + roadWidthsZ[iz] * 0.5;
      const z1 = gridZ[iz + 1] - roadWidthsZ[iz + 1] * 0.5;
      const segLen = z1 - z0;
      if (segLen <= 0.5) continue;

      const box = { minX: cx - hw, maxX: cx + hw, minZ: z0, maxZ: z1 };
      if (hitsObstacle(box, obstacles, ROAD_CLEARANCE_MARGIN)) {
        continue;
      }

      openNS[ix][iz] = true;
      roadSegments += 1;

      const cz = (z0 + z1) * 0.5;
      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, w, segLen, "#242830", 0.25);

      // Lane markings, medians, directional arrows, gantries, and bus shelters
      if (isMain) {
        markingBatch.addFlatRect(cx - 0.36, MARKING_Y, cz, 0.07, segLen - 0.8, "#d8b24c", 1);
        markingBatch.addFlatRect(cx + 0.36, MARKING_Y, cz, 0.07, segLen - 0.8, "#d8b24c", 1);
        if (segLen >= 7.0) {
          addMedianIsland(sidewalkBatch, grassBatch, cx, cz, segLen - 2.6, true);
        }
        if (segLen >= 9.0) {
          addLaneArrow(markingBatch, cx + hw * 0.52, z0 + 3.0, 0, -1);
          addLaneArrow(markingBatch, cx - hw * 0.52, z1 - 3.0, 0, 1);
        }
        if (gantryCount < 4 && segLen >= 10.0 && ix === midIdx) {
          addOverheadGantry(poleBatch, lampGlowBatch, cx, cz + segLen * 0.24, w, true);
          gantryCount += 1;
        }
        if (busShelterCount < 6 && segLen >= 9.5 && iz % 2 === 1) {
          const shelterX = cx + hw + 0.56;
          const shelterZ = cz - segLen * 0.24;
          addBusStopShelter(poleBatch, lampGlowBatch, shelterX, SIDEWALK_TOP_Y, shelterZ, true, -1);
          busShelterCount += 1;
        }
      } else {
        const dashLen = 1.6;
        const dashGap = 1.4;
        for (let z = z0 + 0.8; z + dashLen < z1 - 0.6; z += dashLen + dashGap) {
          markingBatch.addFlatRect(cx, MARKING_Y, z + dashLen * 0.5, 0.09, dashLen, "#eceae2", 1);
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

      // Streetlamps along avenue sides
      const lampOffset = hw + 0.58;
      const midZ = cz;
      const groundL = heightAt(cx - lampOffset, midZ);
      const groundR = heightAt(cx + lampOffset, midZ);
      addStreetLamp(poleBatch, lampGlowBatch, cx - lampOffset, SIDEWALK_TOP_Y, midZ, 1, 0);
      lampPositions.push({ x: cx - lampOffset, y: groundL + 3.8, z: midZ });
      addStreetLamp(poleBatch, lampGlowBatch, cx + lampOffset, SIDEWALK_TOP_Y, midZ, -1, 0);
      lampPositions.push({ x: cx + lampOffset, y: groundR + 3.8, z: midZ });
    }
  }

  // Build East-West Street segments
  for (let iz = 0; iz < numLines; iz += 1) {
    const cz = gridZ[iz];
    const d = roadWidthsZ[iz];
    const hd = d * 0.5;
    const isMain = d >= 5.0;

    for (let ix = 0; ix < numBlocks; ix += 1) {
      const x0 = gridX[ix] + roadWidthsX[ix] * 0.5;
      const x1 = gridX[ix + 1] - roadWidthsX[ix + 1] * 0.5;
      const segLen = x1 - x0;
      if (segLen <= 0.5) continue;

      const box = { minX: x0, maxX: x1, minZ: cz - hd, maxZ: cz + hd };
      if (hitsObstacle(box, obstacles, ROAD_CLEARANCE_MARGIN)) {
        continue;
      }

      openEW[iz][ix] = true;
      roadSegments += 1;

      const cx = (x0 + x1) * 0.5;
      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, segLen, d, "#242830", 0.25);

      // Lane markings, medians, directional arrows, gantries, and bus shelters
      if (isMain) {
        markingBatch.addFlatRect(cx, MARKING_Y, cz - 0.36, segLen - 0.8, 0.07, "#d8b24c", 1);
        markingBatch.addFlatRect(cx, MARKING_Y, cz + 0.36, segLen - 0.8, 0.07, "#d8b24c", 1);
        if (segLen >= 7.0) {
          addMedianIsland(sidewalkBatch, grassBatch, cx, cz, segLen - 2.6, false);
        }
        if (segLen >= 9.0) {
          addLaneArrow(markingBatch, x0 + 3.0, cz - hd * 0.52, -1, 0);
          addLaneArrow(markingBatch, x1 - 3.0, cz + hd * 0.52, 1, 0);
        }
        if (gantryCount < 4 && segLen >= 10.0 && iz === midIdx) {
          addOverheadGantry(poleBatch, lampGlowBatch, cx + segLen * 0.24, cz, d, false);
          gantryCount += 1;
        }
        if (busShelterCount < 8 && segLen >= 9.5 && ix % 2 === 0 && iz === midIdx) {
          const shelterX = cx - segLen * 0.24;
          const shelterZ = cz + hd + 0.56;
          addBusStopShelter(poleBatch, lampGlowBatch, shelterX, SIDEWALK_TOP_Y, shelterZ, false, -1);
          busShelterCount += 1;
        }
      } else {
        const dashLen = 1.6;
        const dashGap = 1.4;
        for (let x = x0 + 0.8; x + dashLen < x1 - 0.6; x += dashLen + dashGap) {
          markingBatch.addFlatRect(x + dashLen * 0.5, MARKING_Y, cz, dashLen, 0.09, "#eceae2", 1);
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

      // Streetlamps along street sides
      const lampOffset = hd + 0.58;
      const groundT = heightAt(cx, cz - lampOffset);
      const groundB = heightAt(cx, cz + lampOffset);
      addStreetLamp(poleBatch, lampGlowBatch, cx, SIDEWALK_TOP_Y, cz - lampOffset, 0, 1);
      lampPositions.push({ x: cx, y: groundT + 3.8, z: cz - lampOffset });
      addStreetLamp(poleBatch, lampGlowBatch, cx, SIDEWALK_TOP_Y, cz + lampOffset, 0, -1);
      lampPositions.push({ x: cx, y: groundB + 3.8, z: cz + lampOffset });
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

      asphaltBatch.addFlatRect(cx, ASPHALT_Y, cz, w, d, "#20242c", 0.25);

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

      // Traffic light poles at major open intersections
      const isMajor = (w > 5.0 || d > 5.0) && degree >= 3;
      if (isMajor) {
        const ax = cx - hw - 0.48;
        const az = cz - hd - 0.48;
        const bx = cx + hw + 0.48;
        const bz = cz + hd + 0.48;
        addTrafficLight(poleBatch, signalLensBatch, ax, SIDEWALK_TOP_Y, az, 0);
        addTrafficLight(poleBatch, signalLensBatch, bx, SIDEWALK_TOP_Y, bz, Math.PI);
        trafficLightPositions.push(
          { x: ax, y: SIDEWALK_TOP_Y + 3.05, z: az, axis: "z" },
          { x: bx, y: SIDEWALK_TOP_Y + 3.05, z: bz, axis: "z" },
        );
      }
    }
  }

  // Export clean unobstructed traffic loops / boulevard segments
  // Merge contiguous open runs along each avenue and street so vehicles never cross obstacles
  for (let ix = 0; ix < numLines; ix += 1) {
    const cx = gridX[ix];
    const w = roadWidthsX[ix];
    let runStart = -1;
    for (let iz = 0; iz <= numBlocks; iz += 1) {
      const ok = iz < numBlocks && openNS[ix][iz];
      if (ok && runStart < 0) runStart = iz;
      if (!ok && runStart >= 0) {
        const z0 = gridZ[runStart];
        const z1 = gridZ[iz];
        if (z1 - z0 >= gridSpacing * 0.9) {
          trafficLoops.push({
            points: [
              { x: cx, y: ASPHALT_Y + 0.06, z: z0 },
              { x: cx, y: ASPHALT_Y + 0.06, z: z1 },
            ],
            width: w,
            twoWay: true,
          });
        }
        runStart = -1;
      }
    }
  }

  for (let iz = 0; iz < numLines; iz += 1) {
    const cz = gridZ[iz];
    const d = roadWidthsZ[iz];
    let runStart = -1;
    for (let ix = 0; ix <= numBlocks; ix += 1) {
      const ok = ix < numBlocks && openEW[iz][ix];
      if (ok && runStart < 0) runStart = ix;
      if (!ok && runStart >= 0) {
        const x0 = gridX[runStart];
        const x1 = gridX[ix];
        if (x1 - x0 >= gridSpacing * 0.9) {
          trafficLoops.push({
            points: [
              { x: x0, y: ASPHALT_Y + 0.06, z: cz },
              { x: x1, y: ASPHALT_Y + 0.06, z: cz },
            ],
            width: d,
            twoWay: true,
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
    });
  }

  // -------------------------------------------------------------------------
  // 2. City Blocks, Granite Sidewalks, and Central Park Selection
  // -------------------------------------------------------------------------
  const blocks = [];
  let parkBlockIndex = -1;
  let bestParkDist = Infinity;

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
      const blocked = hitsObstacle(blockBox, obstacles, BUILDING_CLEARANCE_MARGIN);
      const distCenter = Math.hypot(cx, cz);

      const idx = blocks.length;
      blocks.push({ bx, bz, minX, maxX, minZ, maxZ, bw, bd, cx, cz, blocked, distCenter });

      if (!blocked && distCenter < bestParkDist) {
        bestParkDist = distCenter;
        parkBlockIndex = idx;
      }
    }
  }

  // Fallback park position if every single block is partially covered
  let fountainPos = new THREE.Vector3(0, PARK_TOP_Y + 0.25, 0);

  if (parkBlockIndex >= 0) {
    const pb = blocks[parkBlockIndex];
    pb.isPark = true;
    fountainPos = new THREE.Vector3(pb.cx, PARK_TOP_Y + 0.25, pb.cz);

    // Granite sidewalk surround + recessed park lawn
    sidewalkBatch.addBox(pb.cx, 0, pb.cz, pb.bw, SIDEWALK_THICKNESS, pb.bd, 0, "#c8c4bc", 0.22);
    const lawnW = Math.max(4, pb.bw - 2.4);
    const lawnD = Math.max(4, pb.bd - 2.4);
    grassBatch.addBox(pb.cx, SIDEWALK_TOP_Y - 0.02, pb.cz, lawnW, 0.04, lawnD, 0, "#5e8c4c", 0.28);

    // Cross stone promenade paths
    sidewalkBatch.addBox(pb.cx, SIDEWALK_TOP_Y, pb.cz, pb.bw - 0.4, 0.035, 1.85, 0, "#d4cfc6", 0.3);
    sidewalkBatch.addBox(pb.cx, SIDEWALK_TOP_Y, pb.cz, 1.85, 0.035, pb.bd - 0.4, 0, "#d4cfc6", 0.3);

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
      poleBatch.addCylinder(pb.cx + bxCoords[i], SIDEWALK_TOP_Y, pb.cz - bOffZ, 0.06, 0.06, 0.52, 6, "#2c3138");
      poleBatch.addCylinder(pb.cx + bxCoords[i], SIDEWALK_TOP_Y, pb.cz + bOffZ, 0.06, 0.06, 0.52, 6, "#2c3138");
    }
    for (let i = 1; i < bzCoords.length - 1; i += 1) {
      poleBatch.addCylinder(pb.cx - bOffX, SIDEWALK_TOP_Y, pb.cz + bzCoords[i], 0.06, 0.06, 0.52, 6, "#2c3138");
      poleBatch.addCylinder(pb.cx + bOffX, SIDEWALK_TOP_Y, pb.cz + bzCoords[i], 0.06, 0.06, 0.52, 6, "#2c3138");
    }

    // Cafe umbrellas at two lawn corners
    const umbColors = ["#c45b46", "#3f7a8c"];
    const umbOffsets = [
      [-lawnW * 0.32, -lawnD * 0.3],
      [lawnW * 0.32, lawnD * 0.3],
    ];
    for (let i = 0; i < umbOffsets.length; i += 1) {
      const [ux, uz] = umbOffsets[i];
      poleBatch.addCylinder(pb.cx + ux, PARK_TOP_Y, pb.cz + uz, 0.035, 0.04, 1.55, 6, "#3a4048");
      parkSolidBatch.addCylinder(pb.cx + ux, PARK_TOP_Y + 1.48, pb.cz + uz, 0.14, 1.05, 0.42, 8, umbColors[i]);
    }

    // Park promenade sidewalk loop
    sidewalkPaths.push({
      points: [
        { x: pb.minX + 0.85, y: SIDEWALK_TOP_Y, z: pb.minZ + 0.85 },
        { x: pb.maxX - 0.85, y: SIDEWALK_TOP_Y, z: pb.minZ + 0.85 },
        { x: pb.maxX - 0.85, y: SIDEWALK_TOP_Y, z: pb.maxZ - 0.85 },
        { x: pb.minX + 0.85, y: SIDEWALK_TOP_Y, z: pb.maxZ - 0.85 },
        { x: pb.minX + 0.85, y: SIDEWALK_TOP_Y, z: pb.minZ + 0.85 },
      ],
    });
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
    const r = Math.hypot(x, z) / Math.max(1, halfExtent * 1.15);
    if (r < 0.34) return 0;
    if (r < 0.56) return 1;
    if (r < 0.78) return 2;
    return 3;
  }

  let familyCursor = 0;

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

    if (hitsObstacle(box, obstacles, BUILDING_CLEARANCE_MARGIN)) return false;
    if (hitsObstacle(box, placedBoxes, 0.25)) return false;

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
        h,
        styleKind: rng() < 0.42 ? "artdeco" : "curtain",
        seed,
        rng,
        rooftopSpots,
      });
    } else {
      // Cycle through all 9 architectural families for maximum visual variety
      const family = FAMILY_KEYS[(familyCursor + Math.floor(rng() * 3)) % FAMILY_KEYS.length];
      familyCursor += 1;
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
          height: h,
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

      if (h >= 5.0) {
        rooftopSpots.push({ x, y: baseY + h, z, height: h, kind: "hvac" });
      }
    }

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

  // Pack open rectangular blocks with granite sidewalks and dense lots
  let skyscraperCount = 0;

  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.isPark) continue;

    // Only pave a full block sidewalk slab if the block itself is obstacle-free
    if (!b.blocked) {
      sidewalkBatch.addBox(b.cx, 0, b.cz, b.bw, SIDEWALK_THICKNESS, b.bd, 0, "#c8c5bd", 0.22);
      sidewalkPaths.push({
        points: [
          { x: b.minX + 0.6, y: SIDEWALK_TOP_Y, z: b.minZ + 0.6 },
          { x: b.maxX - 0.6, y: SIDEWALK_TOP_Y, z: b.minZ + 0.6 },
          { x: b.maxX - 0.6, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.6 },
          { x: b.minX + 0.6, y: SIDEWALK_TOP_Y, z: b.maxZ - 0.6 },
          { x: b.minX + 0.6, y: SIDEWALK_TOP_Y, z: b.minZ + 0.6 },
        ],
      });
    }

    const pad = 1.1;
    const innerMinX = b.minX + pad;
    const innerMaxX = b.maxX - pad;
    const innerMinZ = b.minZ + pad;
    const innerMaxZ = b.maxZ - pad;
    const iw = innerMaxX - innerMinX;
    const id = innerMaxZ - innerMinZ;
    if (iw < 3 || id < 3) continue;

    const isDowntown = b.distCenter < halfExtent * 0.62;
    const isMidtown = b.distCenter < halfExtent * 0.92;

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
        const wantsSkyscraper =
          isDowntown && isCorner && skyscraperCount < 14 && rng() < 0.45 && w >= 2.8 && d >= 2.8;

        if (wantsSkyscraper) {
          const h = 6.4 + rng() * 3.1;
          if (tryPlaceLot(lx, lz, w, d, h, rotY, true)) {
            skyscraperCount += 1;
          }
        } else {
          const h = isDowntown
            ? 5.6 + rng() * 3.8
            : isMidtown
              ? 4.2 + rng() * 3.6
              : 3.2 + rng() * 2.8;
          tryPlaceLot(lx, lz, w, d, h, rotY, false);
        }
      }
    }
  }

  // Build static infrastructure meshes
  const asphaltMesh = registerBatchMesh(asphaltBatch, asphaltMat, "metro_asphalt", false, true);
  const markingMesh = registerBatchMesh(markingBatch, markingMat, "metro_markings", false, false);
  if (asphaltMesh) roadGroup.add(asphaltMesh);
  if (markingMesh) roadGroup.add(markingMesh);

  const sidewalkMesh = registerBatchMesh(sidewalkBatch, sidewalkMat, "metro_sidewalks", false, true);
  if (sidewalkMesh) sidewalkGroup.add(sidewalkMesh);

  const grassMesh = registerBatchMesh(grassBatch, grassMat, "metro_park_grass", false, true);
  const parkSolidMesh = registerBatchMesh(parkSolidBatch, sidewalkMat, "metro_park_furniture", true, true);
  const waterMesh = registerBatchMesh(waterBatch, waterMat, "metro_park_pool", false, true);
  if (grassMesh) parkGroup.add(grassMesh);
  if (parkSolidMesh) parkGroup.add(parkSolidMesh);
  if (waterMesh) parkGroup.add(waterMesh);

  const poleMesh = registerBatchMesh(poleBatch, fixtureMat, "metro_poles", true, true);
  const lampGlowMesh = registerBatchMesh(lampGlowBatch, lampGlowMat, "metro_lamp_glow", false, false);
  const signalLensMesh = registerBatchMesh(signalLensBatch, signalLensMat, "metro_signal_lenses", false, false);
  if (poleMesh) fixtureGroup.add(poleMesh);
  if (lampGlowMesh) fixtureGroup.add(lampGlowMesh);
  if (signalLensMesh) fixtureGroup.add(signalLensMesh);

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
  // 4. Elevated Metro Rail Viaduct & Warm-Lit Central Station
  // -------------------------------------------------------------------------
  const viaductCandidates = [1, numLines - 2, 0, numLines - 1].filter((idx) => idx >= 0 && idx < numLines);
  let metroZIdx = viaductCandidates[0] ?? 1;
  let bestOpenCount = -1;
  for (let i = 0; i < viaductCandidates.length; i += 1) {
    const idx = viaductCandidates[i];
    let count = 0;
    for (let ix = 0; ix < numBlocks; ix += 1) {
      if (openEW[idx][ix]) count += 1;
    }
    if (count > bestOpenCount) {
      bestOpenCount = count;
      metroZIdx = idx;
    }
  }
  const metroZ = gridZ[metroZIdx];
  const metroStartX = gridX[0];
  const metroEndX = gridX[numLines - 1];
  const pierXs = [];
  for (let ix = 0; ix < numLines; ix += 1) {
    const px = gridX[ix];
    const pierBox = { minX: px - 0.6, maxX: px + 0.6, minZ: metroZ - 0.6, maxZ: metroZ + 0.6 };
    if (!hitsObstacle(pierBox, obstacles, 0.8)) {
      pierXs.push(px);
    }
  }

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
  const ferrisConcreteBatch = new GeometryBatch(true);
  const ferrisSteelBatch = new GeometryBatch(true);
  const ferrisGlowBatch = new GeometryBatch(true);
  addFerrisWheelAFrame(ferrisConcreteBatch, ferrisSteelBatch, ferrisGlowBatch, ferrisX, ferrisBaseY, ferrisZ, ferrisHubY, ferrisYaw);
  const fConcMesh = registerBatchMesh(ferrisConcreteBatch, viaductConcreteMat, "metro_ferris_plinth", true, true);
  const fSteelMesh = registerBatchMesh(ferrisSteelBatch, steelSupportMat, "metro_ferris_steel", true, true);
  const fGlowMesh = registerBatchMesh(ferrisGlowBatch, ledCrownMat, "metro_ferris_hub_glow", false, false);
  if (fConcMesh) ferrisGroup.add(fConcMesh);
  if (fSteelMesh) ferrisGroup.add(fSteelMesh);
  if (fGlowMesh) ferrisGroup.add(fGlowMesh);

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

    const roadScale = smoothstep(0.02, 0.24, g);
    roadGroup.visible = roadScale > 0.005;
    roadGroup.scale.set(1, Math.max(0.01, roadScale), 1);

    const swScale = smoothstep(0.05, 0.28, g);
    sidewalkGroup.visible = swScale > 0.005;
    sidewalkGroup.scale.set(1, Math.max(0.01, swScale), 1);

    const parkScale = smoothstep(0.08, 0.34, g);
    parkGroup.visible = parkScale > 0.005;
    parkGroup.scale.set(1, Math.max(0.01, parkScale), 1);

    const fixScale = smoothstep(0.2, 0.52, g);
    fixtureGroup.visible = fixScale > 0.005;
    fixtureGroup.scale.set(1, Math.max(0.01, fixScale), 1);

    const viaductScale = smoothstep(0.18, 0.5, g);
    metroViaductGroup.visible = viaductScale > 0.005;
    metroViaductGroup.scale.set(1, Math.max(0.01, viaductScale), 1);

    const ferrisScale = smoothstep(0.24, 0.58, g);
    ferrisGroup.visible = ferrisScale > 0.005;
    ferrisGroup.scale.set(1, Math.max(0.01, ferrisScale), 1);

    ledCrownGroup.visible = g > 0.35;

    for (let i = 0; i < tierGroups.length; i += 1) {
      const [e0, e1] = TIER_RANGES[i];
      const s = smoothstep(e0, e1, g);
      tierGroups[i].visible = s > 0.005;
      tierGroups[i].scale.set(1, Math.max(0.01, s), 1);
    }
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

  // Keep reference to districts parameter for deterministic telemetry consistency
  void districts;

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
    metroTrack,
    ferrisPos,
    setGrowth,
    setNight,
    update,
    stats,
    dispose,
  };
}

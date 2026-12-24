import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ZONING_STYLE } from "./style.js";
import { disposeObject3D } from "../kit/renderer.js";
import {
  ISO_DIRECTION,
  cityRadius,
  fitIsoDistance,
  signText,
  startHereHeight,
  zoneAtlasByArea,
} from "./answer-look.js";
import { createDistrictSign, signHalfTan } from "./signs.js";
import { signFitDistance } from "../kit/framing.js";
import { pageIsDark, watchPageTheme } from "../kit/scene-theme.js";
import { buildRelations, buildTimeline, profileSeed } from "../../semantic/index.js";
import { createEndlessLand } from "./land/index.js";
import { createCityLife } from "./life/index.js";
import { createGrowthField, tagGrowth } from "./growth-field.js";
import { createCityHistory } from "./history.js";

/** Farthest opening camera: past it the land's haze (land/index.js viewRange) hides the city. */
const MAX_OPEN_DISTANCE = 170;
const LABEL_NDC = new THREE.Vector3();
/** Labels stay faded this long after the shown year changes. */
const LABEL_FADE_MS = 1400;
/** Room kept free under area names for the timeline bar at the bottom of the scene. */
const LABEL_BOTTOM_PX = 96;
import {
  DEFAULT_TIER,
  addRepoDetail,
  buildOutskirts,
  createDistrictLod,
  cloudBand,
  districtLabelShown,
  getTier,
  convexHull,
  pickLabelSpot,
  outskirtsClearance,
  planOutskirts,
  viewDirection,
} from "./scale/index.js";
import { MAX_CARS } from "./growth.js";
import { createInfraHook } from "./growth/infra.js";
import {
  addDataSigns,
  addStyledBuilding,
  beaconRepos,
  buildingSigns,
  createSignBoard,
  familyFor,
  FORK_DISTRICT_ID,
  FORK_SUBURB_LABEL,
  isForkNode,
  placeForkSuburb,
  buildingSize,
  variantFor,
} from "./buildings/index.js";

let state = null;
let pending = null;
// Year picked on the timeline; null shows the latest year.
let requestedYear = null;
// When the shown year last changed: labels fade while the timeline plays (scale hook).
let yearMovedAt = -Infinity;

const TYPE_TO_ARCHETYPE = Object.freeze({
  "web-app": "plaza",
  "api-backend": "plaza",
  "desktop-app": "plaza",
  "game-or-demo": "plaza",
  "profile-readme": "plaza",
  "paper-code": "campus",
  "learning-impl": "campus",
  "notebook-experiments": "campus",
  "course-materials": "campus",
  "book-or-notes": "campus",
  "cli-tool": "workshop",
  library: "workshop",
  plugin: "workshop",
  "scheduled-scraper": "workshop",
  "bot-automation": "workshop",
  "iac-devops": "workshop",
  "ci-action": "workshop",
  "benchmark-eval": "workshop",
  dataset: "archive",
  template: "archive",
  "dotfiles-config": "archive",
  uncertain: "archive",
});

const SHAPE_TO_ARCHETYPE = Object.freeze({
  circle: "plaza",
  square: "campus",
  triangle: "campus",
  diamond: "archive",
  ring: "archive",
});

const REUSABLE_MAT4 = new THREE.Matrix4();
const REUSABLE_POS = new THREE.Vector3();
const REUSABLE_QUAT = new THREE.Quaternion();
const REUSABLE_SCALE = new THREE.Vector3();
const REUSABLE_EULER = new THREE.Euler();
const REUSABLE_COLOR = new THREE.Color();

/**
 * Convert a numeric or hexadecimal seed value into an unsigned 32-bit integer.
 *
 * Parameters
 * ----------
 * seed
 *     Seed supplied as a hex string or number.
 *
 * Returns
 * -------
 * seedInt
 *     Unsigned 32-bit seed integer.
 */
function parseSeedInt(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  if (typeof seed === "string") {
    const parsed = parseInt(seed.trim(), 16);
    if (Number.isFinite(parsed)) {
      return parsed >>> 0;
    }
  }
  return 42;
}

/**
 * Create a deterministic mulberry32 pseudo-random generator function.
 *
 * Parameters
 * ----------
 * seedInt
 *     Unsigned 32-bit integer seed.
 *
 * Returns
 * -------
 * random
 *     Callable returning floats uniformly distributed in [0, 1).
 */
function createRng(seedInt) {
  let a = seedInt >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * Clamp a numeric value into the inclusive interval [min, max].
 *
 * Parameters
 * ----------
 * value
 *     Input number.
 * min
 *     Lower inclusive bound.
 * max
 *     Upper inclusive bound.
 *
 * Returns
 * -------
 * clamped
 *     Bounded value.
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Wrap an angular difference into [-PI, PI].
 *
 * Parameters
 * ----------
 * angle
 *     Angle in radians.
 *
 * Returns
 * -------
 * wrapped
 *     Equivalent angle within [-PI, PI].
 */
function normalizeAngle(angle) {
  let result = angle;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
}

/**
 * Construct a normalized non-indexed geometry carrying a constant vertex color.
 *
 * Parameters
 * ----------
 * sourceGeo
 *     Input BufferGeometry to clone and transform.
 * colorInput
 *     Hex string, integer, or THREE.Color applied uniformly to vertices.
 * matrix
 *     Optional THREE.Matrix4 baked into vertex positions and normals.
 *
 * Returns
 * -------
 * geometry
 *     Normalized non-indexed BufferGeometry with position, normal, and color attributes.
 */
function bakeColoredGeometry(sourceGeo, colorInput, matrix = null) {
  const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  geo.deleteAttribute("uv");
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("tangent");
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const posAttr = geo.getAttribute("position");
  const count = posAttr.count;
  const col = colorInput instanceof THREE.Color ? colorInput : REUSABLE_COLOR.set(colorInput);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return tagGrowth(geo);
}

/**
 * Merge a list of normalized colored BufferGeometries and dispose intermediates.
 *
 * Parameters
 * ----------
 * geos
 *     Array of normalized BufferGeometry items carrying position, normal, and color.
 *
 * Returns
 * -------
 * merged
 *     Combined BufferGeometry or null when the input list is empty.
 */
function safeMergeGeometries(geos) {
  if (!geos || geos.length === 0) {
    return null;
  }
  const merged = geos.length === 1 ? geos[0].clone() : mergeGeometries(geos, false);
  for (const geo of geos) {
    geo.dispose();
  }
  return merged;
}

/**
 * Merge colored geometry items while preserving an existing source pool when requested.
 *
 * Parameters
 * ----------
 * geos
 *     Array of normalized BufferGeometry objects to combine without disposing inputs.
 *
 * Returns
 * -------
 * merged
 *     Combined BufferGeometry or null when no geometries are supplied.
 */
function mergeWithoutDispose(geos) {
  if (!geos || geos.length === 0) {
    return null;
  }
  if (geos.length === 1) {
    return geos[0].clone();
  }
  return mergeGeometries(geos, false);
}

/**
 * Create a collector that gathers geometry batches for vertex-colored merging.
 *
 * Returns
 * -------
 * collector
 *     Helper object with addBox, addCylinder, addCone, addGeo, addEdges, and lists.
 */
function createBatchCollector() {
  const solid = [];
  const accent = [];
  const windowsActive = [];
  const windowsDormant = [];
  const edges = [];
  // Growth slot that every part added next follows (see growth-field.js).
  let growSlot = 0;
  let growBase = 0;
  const setSlot = (slot = 0, baseY = 0) => {
    growSlot = slot;
    growBase = baseY;
  };
  const tag = (geo) => tagGrowth(geo, growSlot, growBase);

  /**
   * Append a transformed box geometry to a chosen batch array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array (solid, accent, windowsActive, or windowsDormant).
   * width
   *     Box size along X.
   * height
   *     Box size along Y.
   * depth
   *     Box size along Z.
   * x
   *     Center X coordinate.
   * y
   *     Center Y coordinate.
   * z
   *     Center Z coordinate.
   * color
   *     Hex string or THREE.Color.
   * rotX
   *     Optional rotation around X in radians.
   * rotY
   *     Optional rotation around Y in radians.
   * rotZ
   *     Optional rotation around Z in radians.
   * withEdges
   *     True to append crisp dark outline segments for this box.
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
    target.push(tag(bakeColoredGeometry(raw, color, REUSABLE_MAT4)));
    if (withEdges) {
      const edgeGeo = new THREE.EdgesGeometry(raw, 28);
      edgeGeo.applyMatrix4(REUSABLE_MAT4);
      edges.push(tag(edgeGeo));
    }
    raw.dispose();
  };

  /**
   * Append a transformed cylinder geometry to a chosen batch array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array.
   * radiusTop
   *     Top cylinder radius.
   * radiusBottom
   *     Bottom cylinder radius.
   * height
   *     Cylinder height.
   * radialSegments
   *     Number of faceted sides around the circumference.
   * x
   *     Center X coordinate.
   * y
   *     Center Y coordinate.
   * z
   *     Center Z coordinate.
   * color
   *     Hex string or THREE.Color.
   * rotX
   *     Optional rotation around X in radians.
   * rotY
   *     Optional rotation around Y in radians.
   * rotZ
   *     Optional rotation around Z in radians.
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
    target.push(tag(bakeColoredGeometry(raw, color, REUSABLE_MAT4)));
    raw.dispose();
  };

  /**
   * Append a transformed cone geometry to a chosen batch array.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array.
   * radius
   *     Base radius of the cone.
   * height
   *     Cone height.
   * radialSegments
   *     Facet count around the cone base.
   * x
   *     Center X coordinate.
   * y
   *     Center Y coordinate.
   * z
   *     Center Z coordinate.
   * color
   *     Hex string or THREE.Color.
   * rotY
   *     Optional rotation around Y in radians.
   */
  const addCone = (target, radius, height, radialSegments, x, y, z, color, rotY = 0) => {
    const raw = new THREE.ConeGeometry(radius, height, radialSegments);
    REUSABLE_EULER.set(0, rotY, 0);
    REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
    REUSABLE_POS.set(x, y, z);
    REUSABLE_SCALE.set(1, 1, 1);
    REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
    target.push(tag(bakeColoredGeometry(raw, color, REUSABLE_MAT4)));
    raw.dispose();
  };

  /**
   * Append an arbitrary BufferGeometry transformed by position, rotation, and scale.
   *
   * Parameters
   * ----------
   * target
   *     Target geometry array.
   * raw
   *     Source BufferGeometry (disposed by caller if needed).
   * color
   *     Hex string or THREE.Color.
   * matrix
   *     Transform matrix baked into vertices.
   */
  const addGeo = (target, raw, color, matrix) => {
    target.push(tag(bakeColoredGeometry(raw, color, matrix)));
  };

  /**
   * Append edge line segments for an already-transformed BufferGeometry.
   *
   * Parameters
   * ----------
   * raw
   *     Source BufferGeometry.
   * matrix
   *     World-space transform applied to extracted edges.
   * thresholdAngle
   *     Edge crease angle in degrees.
   */
  const addEdges = (raw, matrix, thresholdAngle = 28) => {
    const edgeGeo = new THREE.EdgesGeometry(raw, thresholdAngle);
    if (matrix) {
      edgeGeo.applyMatrix4(matrix);
    }
    edges.push(tag(edgeGeo));
  };

  return {
    solid,
    accent,
    windowsActive,
    windowsDormant,
    edges,
    addBox,
    addCylinder,
    addCone,
    addGeo,
    addEdges,
    setSlot,
    tag,
  };
}

/**
 * True when a repo reads as dormant: from the answers when present, otherwise
 * from archived status or a very low recency brightness.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node, optionally carrying a `look` from answer-look.js.
 *
 * Returns
 * -------
 * dormant
 *     Boolean.
 */
function isNodeDormant(node) {
  if (node?.look) return node.look.dormant;
  return Boolean(node?.archived) || (node?.brightness ?? 1) < 0.12;
}

/**
 * Resolve a cluster's architectural district archetype from dormancy and repo kinds.
 *
 * Parameters
 * ----------
 * cluster
 *     Cluster record from atlas.clusters.
 * clusterNodes
 *     Array of atlas nodes assigned to this cluster.
 *
 * Returns
 * -------
 * archetype
 *     One of "plaza", "campus", "workshop", "archive", or "museum".
 */
function resolveDistrictArchetype(cluster, clusterNodes) {
  const allDormant =
    clusterNodes.length > 0 && clusterNodes.every((n) => isNodeDormant(n));
  if (cluster?.isDormant || allDormant) {
    return "museum";
  }

  const votes = { plaza: 0, campus: 0, workshop: 0, archive: 0 };
  for (const node of clusterNodes) {
    const typeId = node.typeId;
    if (typeId && TYPE_TO_ARCHETYPE[typeId]) {
      const target = TYPE_TO_ARCHETYPE[typeId];
      votes[target] += typeId === "uncertain" ? 0.5 : 1.5;
    } else if (node.shape && SHAPE_TO_ARCHETYPE[node.shape]) {
      votes[SHAPE_TO_ARCHETYPE[node.shape]] += 0.8;
    } else {
      votes.archive += 0.4;
    }
  }

  let best = "archive";
  let bestScore = -1;
  for (const key of ["campus", "workshop", "plaza", "archive"]) {
    if (votes[key] > bestScore) {
      bestScore = votes[key];
      best = key;
    }
  }
  return best;
}

/**
 * Compute building dimensions: height from stars, footprint from repo size and
 * the language's style family (buildings/styles.js).
 *
 * Parameters
 * ----------
 * node
 *     Repository node object from atlas.nodes.
 * archetype
 *     District archetype (unused; kept for the call site).
 * isBridge
 *     True when the repo bridges two semantic clusters.
 * isDormant
 *     True when the repo or its district is dormant/archived.
 * rng
 *     Deterministic pseudo-random generator for minor footprint variation.
 *
 * Returns
 * -------
 * metrics
 *     Object with width, height, depth, and prominence score.
 */
function computeBuildingDimensions(node, archetype, isBridge, isDormant, rng) {
  return buildingSize(node, familyFor(node.language), {
    isBridge,
    isDormant,
    jitterX: rng(),
    jitterZ: rng(),
  });
}

/**
 * Group atlas nodes into district descriptors and compute non-overlapping pad layouts.
 *
 * Parameters
 * ----------
 * atlas
 *     Input AtlasData object.
 * bridgeMap
 *     Map of repoName to bridge metadata entries.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * layout
 *     Object with districts array, nodePlacements array, and cityBounds object.
 */
function computeCityLayout(atlas, bridgeMap, rng, tier = DEFAULT_TIER) {
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const rawClusters = Array.isArray(atlas?.clusters) ? atlas.clusters : [];
  const clusterById = new Map();
  for (const cluster of rawClusters) {
    clusterById.set(cluster.id, cluster);
  }

  const grouped = new Map();
  for (const cluster of rawClusters) {
    grouped.set(cluster.id, []);
  }
  for (const node of nodes) {
    // Forks of others' repos move to their own suburb at the city edge.
    const cid = isForkNode(node)
      ? FORK_DISTRICT_ID
      : clusterById.has(node.clusterId)
        ? node.clusterId
        : -1;
    if (!grouped.has(cid)) {
      grouped.set(cid, []);
    }
    grouped.get(cid).push(node);
  }

  const districts = [];
  const orderedIds = [...grouped.keys()].sort((a, b) => a - b);
  orderedIds.forEach((cid, idx) => {
    const clusterNodes = grouped.get(cid);
    if (!clusterNodes || clusterNodes.length === 0) {
      return;
    }
    const cluster = clusterById.get(cid) ?? {
      id: cid,
      ...(cid === FORK_DISTRICT_ID ? { areaId: "forks" } : {}),
      label: cid === FORK_DISTRICT_ID ? FORK_SUBURB_LABEL : cid === -1 ? "Outskirts" : `District ${cid + 1}`,
      repoNames: clusterNodes.map((n) => n.repoName),
      centroid: { x: 0, y: 0 },
      isDormant: false,
    };
    const archetype = resolveDistrictArchetype(cluster, clusterNodes);
    const theme = ZONING_STYLE.districts[archetype] ?? ZONING_STYLE.districts.archive;
    const isDormant = archetype === "museum";

    const avgBrightness =
      clusterNodes.reduce((sum, n) => sum + clamp(Number(n.brightness ?? 0.5), 0, 1), 0) /
      clusterNodes.length;
    const recency = isDormant ? Math.min(avgBrightness, 0.14) : avgBrightness;

    const sized = clusterNodes.map((node) => {
      const isBridge = bridgeMap.has(node.repoName);
      const repoDormant = isDormant || isNodeDormant(node);
      const dims = computeBuildingDimensions(node, archetype, isBridge, repoDormant, rng);
      // Scale hook (scale/tier.js): bigger houses in small places.
      if (tier.buildingScale !== 1 || tier.heightScale !== 1) {
        dims.width = +(dims.width * tier.buildingScale).toFixed(3);
        dims.depth = +(dims.depth * tier.buildingScale).toFixed(3);
        dims.height = +(dims.height * tier.heightScale).toFixed(3);
      }
      return {
        node,
        isBridge,
        bridgeMeta: bridgeMap.get(node.repoName) ?? null,
        isDormant: repoDormant,
        ...dims,
      };
    });

    // Start-here repos become the district's landmarks: tallest and nearest the centre.
    const ordinaryMax = Math.max(
      2,
      ...sized.filter((s) => !s.node.look?.startHere).map((s) => s.height),
    );
    for (const s of sized) {
      if (!s.node.look?.startHere) continue;
      s.height = +startHereHeight(s.height, ordinaryMax).toFixed(3);
      s.prominence += 1000;
    }

    sized.sort((a, b) => b.prominence - a.prominence);

    const n = sized.length;
    const addFeatureSlot =
      n >= 4 && (archetype === "plaza" || archetype === "campus" || archetype === "museum");
    const totalSlots = addFeatureSlot ? n + 1 : n;
    const cols = Math.max(1, Math.ceil(Math.sqrt(totalSlots * 1.15)));
    const rows = Math.max(1, Math.ceil(totalSlots / cols));

    const maxFootX = Math.max(...sized.map((s) => s.width), 1.4);
    const maxFootZ = Math.max(...sized.map((s) => s.depth), 1.4);
    // Scale hook: small places give each house a yard.
    const bs = tier.buildingScale;
    const cellX = clamp(maxFootX + 0.85, 2.55 * bs, 3.35 * bs) + tier.yard;
    const cellZ = clamp(maxFootZ + 0.85, 2.55 * bs, 3.35 * bs) + tier.yard;
    // Scale hook: yards already give room, so their pads need less margin.
    const margin = 2.0 + (n >= 12 ? 0.5 : 0.25) - Math.min(1.2, tier.yard * 0.5);
    const padWidth = cols * cellX + margin * 2;
    const padDepth = rows * cellZ + margin * 2;

    const cxRaw = Number(cluster.centroid?.x ?? 0);
    const cyRaw = Number(cluster.centroid?.y ?? 0);
    const spreadAngle = (idx / Math.max(1, orderedIds.length)) * Math.PI * 2 + 0.45;
    const baseRadius = 11.5 + orderedIds.length * 1.15;
    const seedX = cxRaw * 20 + Math.cos(spreadAngle) * (Math.hypot(cxRaw, cyRaw) < 0.25 ? baseRadius * 0.72 : baseRadius * 0.35);
    const seedZ = cyRaw * 20 + Math.sin(spreadAngle) * (Math.hypot(cxRaw, cyRaw) < 0.25 ? baseRadius * 0.72 : baseRadius * 0.35);

    districts.push({
      id: cid,
      cluster,
      archetype,
      theme,
      isDormant,
      recency,
      elevation: theme.elevation,
      padWidth,
      padDepth,
      x: seedX,
      z: seedZ,
      cols,
      rows,
      cellX,
      cellZ,
      addFeatureSlot,
      featurePos: { x: 0, z: 0 },
      buildings: sized,
      repoCount: n,
      maxBuildingHeight: Math.max(...sized.map((s) => s.height), 2),
    });
  });

  const minGap = tier.districtGap;
  for (let iter = 0; iter < 150; iter += 1) {
    for (let i = 0; i < districts.length; i += 1) {
      for (let j = i + 1; j < districts.length; j += 1) {
        const a = districts[i];
        const b = districts[j];
        const reqX = (a.padWidth + b.padWidth) * 0.5 + minGap;
        const reqZ = (a.padDepth + b.padDepth) * 0.5 + minGap;
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        if (Math.abs(dx) < 0.01 && Math.abs(dz) < 0.01) {
          dx = (j - i) * 0.5;
          dz = ((i + j) % 2 === 0 ? 1 : -1) * 0.5;
        }
        const overlapX = reqX - Math.abs(dx);
        const overlapZ = reqZ - Math.abs(dz);
        if (overlapX > 0 && overlapZ > 0) {
          if (overlapX < overlapZ) {
            const push = (dx >= 0 ? 1 : -1) * (overlapX * 0.52);
            a.x -= push;
            b.x += push;
          } else {
            const push = (dz >= 0 ? 1 : -1) * (overlapZ * 0.52);
            a.z -= push;
            b.z += push;
          }
        }
      }
    }
    for (const d of districts) {
      d.x *= 0.992;
      d.z *= 0.992;
    }
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const d of districts) {
    minX = Math.min(minX, d.x - d.padWidth * 0.5);
    maxX = Math.max(maxX, d.x + d.padWidth * 0.5);
    minZ = Math.min(minZ, d.z - d.padDepth * 0.5);
    maxZ = Math.max(maxZ, d.z + d.padDepth * 0.5);
  }

  const offsetX = districts.length > 0 ? (minX + maxX) * 0.5 : 0;
  const offsetZ = districts.length > 0 ? (minZ + maxZ) * 0.5 : 0;
  for (const d of districts) {
    d.x = +(d.x - offsetX).toFixed(3);
    d.z = +(d.z - offsetZ).toFixed(3);
  }
  if (districts.some((d) => d.id === FORK_DISTRICT_ID)) {
    placeForkSuburb(districts, rng() * Math.PI * 2);
  }

  const districtById = new Map();
  for (const d of districts) {
    districtById.set(d.id, d);
  }

  const nodePlacements = [];
  for (const d of districts) {
    const slots = [];
    const midCol = (d.cols - 1) * 0.5;
    const midRow = (d.rows - 1) * 0.5;
    for (let r = 0; r < d.rows; r += 1) {
      for (let c = 0; c < d.cols; c += 1) {
        const lx = (c - midCol) * d.cellX;
        const lz = (r - midRow) * d.cellZ;
        slots.push({
          x: d.x + lx,
          z: d.z + lz,
          lx,
          lz,
          distCenter: Math.hypot(lx, lz),
          taken: false,
        });
      }
    }

    if (d.addFeatureSlot && slots.length > d.buildings.length) {
      slots.sort((a, b) => a.distCenter - b.distCenter);
      const centerSlot = slots[0];
      centerSlot.taken = true;
      d.featurePos = { x: centerSlot.x, z: centerSlot.z };
    } else {
      d.featurePos = {
        x: d.x,
        z: d.z + d.padDepth * 0.5 - 1.15,
      };
    }

    const freeSlots = slots.filter((s) => !s.taken);
    for (const b of d.buildings) {
      const avail = freeSlots.filter((s) => !s.taken);
      if (avail.length === 0) break;
      let chosen = avail[0];

      if (b.isBridge && b.bridgeMeta) {
        const partner = districtById.get(b.bridgeMeta.secondaryClusterId);
        if (partner) {
          let bestDist = Infinity;
          for (const slot of avail) {
            const dist = Math.hypot(partner.x - slot.x, partner.z - slot.z);
            if (dist < bestDist) {
              bestDist = dist;
              chosen = slot;
            }
          }
        }
      } else {
        let bestDist = Infinity;
        for (const slot of avail) {
          if (slot.distCenter < bestDist) {
            bestDist = slot.distCenter;
            chosen = slot;
          }
        }
      }

      chosen.taken = true;
      const placed = {
        ...b,
        districtId: d.id,
        archetype: d.archetype,
        districtElevation: d.elevation,
        x: +chosen.x.toFixed(3),
        z: +chosen.z.toFixed(3),
        y: d.elevation,
        cellX: d.cellX,
        cellZ: d.cellZ,
      };
      nodePlacements.push(placed);
      b.x = placed.x;
      b.z = placed.z;
      b.y = placed.y;
    }
  }

  let halfSpanX = 24;
  let halfSpanZ = 24;
  if (districts.length > 0) {
    halfSpanX = Math.max(...districts.map((d) => Math.abs(d.x) + d.padWidth * 0.5)) + 9.5;
    halfSpanZ = Math.max(...districts.map((d) => Math.abs(d.z) + d.padDepth * 0.5)) + 9.5;
  }
  // Scale hook: the slab's size range comes from the tier.
  const terrainHalf = clamp(Math.max(halfSpanX, halfSpanZ), tier.cityHalf[0], tier.cityHalf[1]);

  return {
    districts,
    districtById,
    nodePlacements,
    terrainHalf,
    boundsHalf: Math.max(4, Math.max(halfSpanX, halfSpanZ) - 9.5),
    tier,
  };
}

/**
 * Compute an affinity score matrix between district pairs using similarity and dependencies.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing optional similarityMatrix and dependencyEdges.
 * districts
 *     District array from computeCityLayout.
 *
 * Returns
 * -------
 * affinity
 *     Map keyed by "a:b" (a < b) storing normalized similarity weight in [0, 1].
 */
function computeClusterAffinity(atlas, districts) {
  const affinity = new Map();
  const nodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const sim = atlas?.similarityMatrix;
  const nodeClusterByIndex = new Map();
  const nodeClusterByName = new Map();
  nodes.forEach((n, idx) => {
    nodeClusterByIndex.set(idx, n.clusterId);
    nodeClusterByName.set(n.repoName, n.clusterId);
  });

  const sums = new Map();
  const counts = new Map();

  if (Array.isArray(sim) && sim.length === nodes.length) {
    for (let i = 0; i < nodes.length; i += 1) {
      const ca = nodeClusterByIndex.get(i);
      const row = sim[i];
      if (!Array.isArray(row)) continue;
      for (let j = i + 1; j < nodes.length; j += 1) {
        const cb = nodeClusterByIndex.get(j);
        if (ca === cb) continue;
        const key = ca < cb ? `${ca}:${cb}` : `${cb}:${ca}`;
        const val = Math.max(0, Number(row[j] ?? 0));
        sums.set(key, (sums.get(key) ?? 0) + val);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }

  const depBoost = new Map();
  for (const edge of atlas?.dependencyEdges ?? []) {
    const ca = nodeClusterByName.get(edge.source ?? edge.from);
    const cb = nodeClusterByName.get(edge.target ?? edge.to);
    if (ca === undefined || cb === undefined || ca === cb) continue;
    const key = ca < cb ? `${ca}:${cb}` : `${cb}:${ca}`;
    depBoost.set(key, (depBoost.get(key) ?? 0) + 1);
  }

  for (let i = 0; i < districts.length; i += 1) {
    for (let j = i + 1; j < districts.length; j += 1) {
      const a = districts[i];
      const b = districts[j];
      const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
      const avgSim = (counts.get(key) ?? 0) > 0 ? sums.get(key) / counts.get(key) : 0;
      const deps = Math.min(0.35, (depBoost.get(key) ?? 0) * 0.05);
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      const prox = 1 / (1 + dist * 0.06);
      affinity.set(key, avgSim * 0.72 + deps + prox * 0.28);
    }
  }
  return affinity;
}

/**
 * Project a direction vector onto the outer boundary edge of a rectangular district pad.
 *
 * Parameters
 * ----------
 * district
 *     District layout record with center and pad dimensions.
 * targetX
 *     World X coordinate being faced.
 * targetZ
 *     World Z coordinate being faced.
 * inset
 *     Optional distance inward from the exact outer edge (negative extends outward).
 *
 * Returns
 * -------
 * anchor
 *     Object containing boundary x, z coordinates and outward unit normal nx, nz.
 */
function projectToPadEdge(district, targetX, targetZ, inset = 0) {
  const dx = targetX - district.x;
  const dz = targetZ - district.z;
  const hx = Math.max(0.5, district.padWidth * 0.5 - inset);
  const hz = Math.max(0.5, district.padDepth * 0.5 - inset);
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) {
    return { x: district.x + hx, z: district.z, nx: 1, nz: 0 };
  }
  const tx = Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : Infinity;
  const tz = Math.abs(dz) > 1e-4 ? hz / Math.abs(dz) : Infinity;
  const t = Math.min(tx, tz);
  const nx = tx < tz ? Math.sign(dx) : 0;
  const nz = tx < tz ? 0 : Math.sign(dz);
  return {
    x: district.x + dx * t,
    z: district.z + dz * t,
    nx,
    nz,
  };
}

/**
 * Test whether a line segment crosses through the interior of any given district pad.
 *
 * Parameters
 * ----------
 * ax
 *     Segment start X.
 * az
 *     Segment start Z.
 * bx
 *     Segment end X.
 * bz
 *     Segment end Z.
 * districts
 *     District list to check against.
 * ignoreIds
 *     Set of endpoint district IDs excluded from intersection blocking.
 *
 * Returns
 * -------
 * blocked
 *     True when the segment passes inside an intermediate district rectangle.
 */
function segmentCrossesDistrict(ax, az, bx, bz, districts, ignoreIds) {
  const steps = 12;
  for (let s = 1; s < steps; s += 1) {
    const t = s / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    for (const d of districts) {
      if (ignoreIds.has(d.id)) continue;
      if (
        Math.abs(px - d.x) < d.padWidth * 0.5 + 0.6 &&
        Math.abs(pz - d.z) < d.padDepth * 0.5 + 0.6
      ) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Build the connected paved road graph and arched bridge span definitions between districts.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData containing bridgeRepos and similarity data.
 * layout
 *     Computed layout containing districts and districtById.
 *
 * Returns
 * -------
 * network
 *     Object containing roadSegments array and bridgeSpans array.
 */
function buildTransportNetwork(atlas, layout) {
  const { districts, districtById } = layout;
  const affinity = computeClusterAffinity(atlas, districts);
  const bridgeSpans = [];
  const bridgePairKeys = new Set();

  const rawBridges = Array.isArray(atlas?.bridgeRepos) ? atlas.bridgeRepos : [];
  for (const br of rawBridges) {
    if (bridgeSpans.length >= 8) break;
    const da = districtById.get(br.primaryClusterId);
    const db = districtById.get(br.secondaryClusterId);
    if (!da || !db || da.id === db.id) continue;
    const key = da.id < db.id ? `${da.id}:${db.id}` : `${db.id}:${da.id}`;
    if (bridgePairKeys.has(key)) continue;

    const repoNode = da.buildings.find((b) => b.node.repoName === br.repoName);
    const refX = repoNode ? repoNode.x : da.x;
    const refZ = repoNode ? repoNode.z : da.z;
    const startEdge = projectToPadEdge(da, db.x, db.z, 0.15);
    const endEdge = projectToPadEdge(db, refX, refZ, 0.15);

    const sx = startEdge.x;
    const sz = startEdge.z;
    const ex = endEdge.x;
    const ez = endEdge.z;
    const length = Math.hypot(ex - sx, ez - sz);
    if (length < 2.2) continue;

    const archPeak = clamp(length * 0.19, 1.05, 2.25);
    bridgePairKeys.add(key);
    bridgeSpans.push({
      key,
      repoName: br.repoName,
      fromId: da.id,
      toId: db.id,
      startX: sx,
      startZ: sz,
      startY: da.elevation,
      endX: ex,
      endZ: ez,
      endY: db.elevation,
      length,
      dirX: (ex - sx) / length,
      dirZ: (ez - sz) / length,
      nx: -(ez - sz) / length,
      nz: (ex - sx) / length,
      archPeak,
      deckWidth: 2.1,
      activity: Math.max(da.recency, db.recency),
    });
  }

  const roadSegments = [];
  const connectedKeys = new Set();

  if (districts.length >= 2) {
    const visited = new Set([districts[0].id]);
    while (visited.size < districts.length) {
      let bestPair = null;
      let bestScore = Infinity;
      for (const a of districts) {
        if (!visited.has(a.id)) continue;
        for (const b of districts) {
          if (visited.has(b.id)) continue;
          const dist = Math.hypot(b.x - a.x, b.z - a.z);
          const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
          const aff = affinity.get(key) ?? 0;
          const score = dist * (1.25 - Math.min(0.65, aff * 0.7));
          if (score < bestScore) {
            bestScore = score;
            bestPair = [a, b, key];
          }
        }
      }
      if (!bestPair) break;
      const [da, db, key] = bestPair;
      visited.add(db.id);
      if (!bridgePairKeys.has(key)) {
        connectedKeys.add(key);
        roadSegments.push(createRoadSegment(da, db));
      }
    }

    const candidates = [];
    for (let i = 0; i < districts.length; i += 1) {
      for (let j = i + 1; j < districts.length; j += 1) {
        const a = districts[i];
        const b = districts[j];
        const key = a.id < b.id ? `${a.id}:${b.id}` : `${b.id}:${a.id}`;
        if (connectedKeys.has(key) || bridgePairKeys.has(key)) continue;
        const aff = affinity.get(key) ?? 0;
        const dist = Math.hypot(b.x - a.x, b.z - a.z);
        if (dist > 46) continue;
        const startEdge = projectToPadEdge(a, b.x, b.z, 0.25);
        const endEdge = projectToPadEdge(b, a.x, a.z, 0.25);
        if (
          segmentCrossesDistrict(
            startEdge.x,
            startEdge.z,
            endEdge.x,
            endEdge.z,
            districts,
            new Set([a.id, b.id]),
          )
        ) {
          continue;
        }
        candidates.push({ a, b, key, score: aff - dist * 0.008 });
      }
    }
    candidates.sort((c1, c2) => c2.score - c1.score);
    const maxExtra = Math.min(candidates.length, Math.max(2, Math.floor(districts.length * 0.85)));
    for (let k = 0; k < maxExtra; k += 1) {
      const c = candidates[k];
      connectedKeys.add(c.key);
      roadSegments.push(createRoadSegment(c.a, c.b));
    }
  }

  return { roadSegments, bridgeSpans };
}

/**
 * Create a clean straight road segment descriptor connecting the edges of two districts.
 *
 * Parameters
 * ----------
 * da
 *     First district layout record.
 * db
 *     Second district layout record.
 *
 * Returns
 * -------
 * segment
 *     Road descriptor with endpoints, direction, normal, width, and activity level.
 */
function createRoadSegment(da, db) {
  const startEdge = projectToPadEdge(da, db.x, db.z, 0.15);
  const endEdge = projectToPadEdge(db, da.x, da.z, 0.15);
  const sx = startEdge.x;
  const sz = startEdge.z;
  const ex = endEdge.x;
  const ez = endEdge.z;
  const length = Math.max(0.5, Math.hypot(ex - sx, ez - sz));
  const dirX = (ex - sx) / length;
  const dirZ = (ez - sz) / length;
  return {
    fromId: da.id,
    toId: db.id,
    startX: sx,
    startZ: sz,
    endX: ex,
    endZ: ez,
    startY: da.elevation,
    endY: db.elevation,
    length,
    dirX,
    dirZ,
    nx: -dirZ,
    nz: dirX,
    width: 2.3,
    activity: Math.max(da.recency, db.recency),
    isDormantRoute: da.isDormant && db.isDormant,
  };
}

/**
 * Build the sunlit city slab; the land around it streams in from land/index.js.
 *
 * Parameters
 * ----------
 * terrainHalf
 *     Half-width and half-depth of the playable sunlit terrain.
 *
 * Returns
 * -------
 * terrainGroup
 *     Three.js Group containing the terrain mesh named "walk-floor".
 */
function buildTerrainDiorama(terrainHalf) {
  const group = new THREE.Group();
  group.name = "zoning-terrain";

  const span = terrainHalf * 2;
  // Invisible floor that only catches the city's shadows; the land shows through.
  const walkFloor = new THREE.Mesh(
    new THREE.BoxGeometry(span, 0.9, span),
    new THREE.ShadowMaterial({ opacity: 0.22 }),
  );
  walkFloor.position.y = -0.45;
  walkFloor.receiveShadow = true;
  walkFloor.name = "walk-floor";
  group.add(walkFloor);

  // The country around the slab is the endless land (land/index.js).
  return group;
}

/**
 * Top heights of the stacked district slabs: curb ring, pad, and inlay.
 *
 * Each sits a few millimetres above the one below, so no two faces share a
 * plane and they cannot flicker against each other while the camera moves.
 *
 * Parameters
 * ----------
 * elevation
 *     District pad elevation.
 *
 * Returns
 * -------
 * tops
 *     Object with curb, pad, and inlay top heights.
 */
export function districtSlabTops(elevation) {
  return { curb: elevation - 0.008, pad: elevation, inlay: elevation + 0.017 };
}

/**
 * Append architectural pad slabs, curbs, terrace steps, plazas, and furniture for districts.
 *
 * Parameters
 * ----------
 * districts
 *     District layout descriptors.
 * batch
 *     Shared geometry batch collector.
 * rng
 *     Deterministic random generator.
 */
function populateDistrictGeometry(districts, batch, rng) {
  for (const d of districts) {
    batch.setSlot?.(d.growSlot ?? 0, 0);
    const { x, z, padWidth, padDepth, elevation, theme, archetype } = d;

    const tops = districtSlabTops(elevation);
    batch.addBox(
      batch.solid,
      padWidth + 0.55,
      tops.curb + 0.04,
      padDepth + 0.55,
      x,
      (tops.curb - 0.04) * 0.5,
      z,
      theme.curb,
      0,
      0,
      0,
      true,
    );

    batch.addBox(
      batch.solid,
      padWidth,
      0.06,
      padDepth,
      x,
      tops.pad - 0.03,
      z,
      theme.pad,
    );

    batch.addBox(
      batch.solid,
      padWidth - 0.9,
      0.018,
      padDepth - 0.9,
      x,
      tops.inlay - 0.009,
      z,
      theme.inlay,
    );

    if (archetype === "museum") {
      const stepH = elevation * 0.5;
      const stepColors = ["#cfc6b6", "#d8d0c1"];
      for (const dir of [-1, 1]) {
        batch.addBox(
          batch.solid,
          Math.min(4.2, padWidth * 0.48),
          stepH,
          0.72,
          x,
          stepH * 0.5,
          z + dir * (padDepth * 0.5 + 0.52),
          stepColors[0],
          0,
          0,
          0,
          true,
        );
        batch.addBox(
          batch.solid,
          0.72,
          stepH,
          Math.min(4.2, padDepth * 0.48),
          x + dir * (padWidth * 0.5 + 0.52),
          stepH * 0.5,
          z,
          stepColors[1],
          0,
          0,
          0,
          true,
        );
      }

      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const px = x + sx * (padWidth * 0.5 - 0.35);
          const pz = z + sz * (padDepth * 0.5 - 0.35);
          batch.addBox(batch.solid, 0.36, 0.62, 0.36, px, elevation + 0.31, pz, "#e7e1d5", 0, 0, 0, true);
          batch.addBox(batch.solid, 0.46, 0.12, 0.46, px, elevation + 0.66, pz, "#b8b0a1");
        }
      }

      const fx = d.featurePos.x;
      const fz = d.featurePos.z;
      batch.addBox(batch.solid, 1.35, 0.22, 1.35, fx, elevation + 0.11, fz, "#cbc3b4", 0, 0, 0, true);
      batch.addCylinder(batch.solid, 0.28, 0.38, 1.25, 4, fx, elevation + 0.82, fz, "#ebe6dc", 0, Math.PI * 0.25);
      batch.addCone(batch.solid, 0.28, 0.42, 4, fx, elevation + 1.65, fz, "#dfd8cb", Math.PI * 0.25);
    } else if (archetype === "plaza") {
      const fx = d.featurePos.x;
      const fz = d.featurePos.z;
      batch.addCylinder(batch.solid, 1.05, 1.12, 0.22, 8, fx, elevation + 0.11, fz, "#cbd5e1");
      batch.addCylinder(batch.accent, 0.88, 0.88, 0.14, 8, fx, elevation + 0.19, fz, ZONING_STYLE.waterColor);
      batch.addCylinder(batch.solid, 0.18, 0.26, 0.42, 6, fx, elevation + 0.34, fz, "#e2e8f0");
      batch.addCone(batch.accent, 0.22, 0.28, 6, fx, elevation + 0.66, fz, "#bae6fd");

      for (const sx of [-1, 1]) {
        batch.addBox(batch.solid, 0.72, 0.14, 0.24, fx + sx * 1.4, elevation + 0.14, fz, "#92400e");
      }
    } else if (archetype === "campus") {
      const fx = d.featurePos.x;
      const fz = d.featurePos.z;
      batch.addBox(batch.solid, 1.9, 0.05, 1.9, fx, elevation + 0.025, fz, "#8ec483");
      batch.addCylinder(batch.solid, 0.04, 0.05, 2.2, 6, fx, elevation + 1.1, fz, "#e2e8f0");
      batch.addBox(batch.accent, 0.68, 0.38, 0.05, fx + 0.34, elevation + 1.95, fz, theme.accent);
      batch.addBox(batch.solid, 0.45, 0.34, 0.45, fx - 0.55, elevation + 0.17, fz + 0.55, "#d6be9c");
    } else if (archetype === "workshop") {
      const fx = d.featurePos.x;
      const fz = d.featurePos.z;
      batch.addBox(batch.accent, Math.min(3.4, padWidth * 0.45), 0.03, 0.2, x, elevation + 0.02, z + padDepth * 0.5 - 0.35, theme.accent);
      batch.addBox(batch.solid, 0.52, 0.42, 0.52, fx - 0.35, elevation + 0.21, fz, "#d97706", 0, rng() * 0.25, 0, true);
      batch.addBox(batch.solid, 0.46, 0.36, 0.46, fx + 0.24, elevation + 0.18, fz + 0.14, "#64748b", 0, -0.18, 0, true);
      batch.addBox(batch.solid, 0.4, 0.32, 0.4, fx - 0.32, elevation + 0.58, fz + 0.02, "#fbbf24");
    } else if (archetype === "archive") {
      const fx = d.featurePos.x;
      const fz = d.featurePos.z;
      batch.addBox(batch.solid, 1.45, 0.22, 0.65, fx, elevation + 0.11, fz, "#94a3b8", 0, 0, 0, true);
      batch.addBox(batch.solid, 1.25, 0.16, 0.46, fx, elevation + 0.26, fz, "#5b9a72");
      batch.addCylinder(batch.solid, 0.16, 0.18, 0.55, 6, fx - 0.9, elevation + 0.27, fz, "#475569");
      batch.addCylinder(batch.solid, 0.16, 0.18, 0.55, 6, fx + 0.9, elevation + 0.27, fz, "#475569");
    }

    for (const sx of [-1, 1]) {
      const poleX = x + sx * (padWidth * 0.5 - 0.38);
      const poleZ = z + padDepth * 0.5 - 0.38;
      if (archetype !== "museum") {
        batch.addCylinder(batch.solid, 0.04, 0.055, 1.15, 6, poleX, elevation + 0.57, poleZ, "#334155");
        batch.addBox(batch.accent, 0.18, 0.14, 0.18, poleX, elevation + 1.18, poleZ, "#fef3c7");
      }
    }

    const signAnchorX = x;
    const signAnchorZ = z + padDepth * 0.5 - 0.42;
    batch.addCylinder(batch.solid, 0.05, 0.06, 1.1, 6, signAnchorX, elevation + 0.55, signAnchorZ, "#334155");
    batch.addBox(batch.accent, 0.28, 0.08, 0.14, signAnchorX, elevation + 1.1, signAnchorZ, theme.accent);
  }
}

/**
 * Append paved avenues, sidewalks, center lane dashes, and crosswalks between districts.
 *
 * Parameters
 * ----------
 * roadSegments
 *     Array of road segment descriptors from buildTransportNetwork.
 * batch
 *     Shared geometry batch collector.
 */
function populateRoadsGeometry(roadSegments, batch) {
  for (const seg of roadSegments) {
    batch.setSlot?.(seg.growSlot ?? 0, 0);
    const mx = (seg.startX + seg.endX) * 0.5;
    const mz = (seg.startZ + seg.endZ) * 0.5;
    const yaw = Math.atan2(seg.dirX, seg.dirZ);
    const fullLen = seg.length + 0.9;

    batch.addBox(
      batch.solid,
      seg.width + 0.72,
      0.06,
      fullLen,
      mx,
      0.025,
      mz,
      ZONING_STYLE.sidewalkColor,
      0,
      yaw,
      0,
    );

    batch.addBox(
      batch.solid,
      seg.width,
      0.045,
      fullLen - 0.1,
      mx,
      0.048,
      mz,
      ZONING_STYLE.roadColor,
      0,
      yaw,
      0,
    );

    const stripeCount = Math.max(1, Math.floor(seg.length / 1.9));
    for (let i = 0; i < stripeCount; i += 1) {
      const t = (i + 0.5) / stripeCount;
      if (t < 0.14 || t > 0.86) continue;
      const sx = seg.startX + (seg.endX - seg.startX) * t;
      const sz = seg.startZ + (seg.endZ - seg.startZ) * t;
      batch.addBox(batch.accent, 0.13, 0.015, 0.82, sx, 0.075, sz, ZONING_STYLE.stripeColor, 0, yaw, 0);
    }

    for (const endT of [0.06, 0.94]) {
      const cx = seg.startX + (seg.endX - seg.startX) * endT;
      const cz = seg.startZ + (seg.endZ - seg.startZ) * endT;
      for (let lane = -2; lane <= 2; lane += 1) {
        const px = cx + seg.nx * (lane * 0.38);
        const pz = cz + seg.nz * (lane * 0.38);
        batch.addBox(batch.accent, 0.18, 0.016, 0.5, px, 0.076, pz, ZONING_STYLE.stripeColor, 0, yaw, 0);
      }
    }
  }
}

/**
 * Append decorative canals, piers, arched truss ribs, and sloped decks for bridge repos.
 *
 * Parameters
 * ----------
 * bridgeSpans
 *     Array of bridge span descriptors from buildTransportNetwork.
 * batch
 *     Shared geometry batch collector.
 */
function populateBridgesGeometry(bridgeSpans, batch) {
  for (const br of bridgeSpans) {
    batch.setSlot?.(br.growSlot ?? 0, 0);
    const yaw = Math.atan2(br.dirX, br.dirZ);
    const mx = (br.startX + br.endX) * 0.5;
    const mz = (br.startZ + br.endZ) * 0.5;

    const canalLen = Math.max(1.8, br.length * 0.58);
    const canalWidth = br.deckWidth + 3.2;
    batch.addBox(batch.solid, canalWidth + 0.5, 0.035, canalLen + 0.4, mx, 0.015, mz, ZONING_STYLE.canalBorderColor, 0, yaw, 0);
    batch.addBox(batch.accent, canalWidth, 0.04, canalLen, mx, 0.025, mz, ZONING_STYLE.canalColor, 0, yaw, 0);

    const segs = Math.max(8, Math.min(14, Math.ceil(br.length * 1.1)));
    for (let i = 0; i < segs; i += 1) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const tm = (t0 + t1) * 0.5;
      const y0 = br.startY + (br.endY - br.startY) * t0 + 4 * t0 * (1 - t0) * br.archPeak;
      const y1 = br.startY + (br.endY - br.startY) * t1 + 4 * t1 * (1 - t1) * br.archPeak;
      const ym = (y0 + y1) * 0.5;
      const segLen = Math.hypot((t1 - t0) * br.length, y1 - y0) + 0.06;
      const pitch = -Math.atan2(y1 - y0, (t1 - t0) * br.length);

      const px = br.startX + (br.endX - br.startX) * tm;
      const pz = br.startZ + (br.endZ - br.startZ) * tm;

      batch.addBox(
        batch.solid,
        br.deckWidth,
        0.22,
        segLen,
        px,
        ym - 0.08,
        pz,
        ZONING_STYLE.bridgeDeckColor,
        pitch,
        yaw,
        0,
        i % 2 === 0,
      );

      for (const side of [-1, 1]) {
        const rx = px + br.nx * (side * (br.deckWidth * 0.5 + 0.1));
        const rz = pz + br.nz * (side * (br.deckWidth * 0.5 + 0.1));
        const archLift = br.archPeak * 1.25 * (4 * tm * (1 - tm));
        const archY = ym + 0.35 + archLift * 0.65;
        batch.addBox(
          batch.solid,
          0.18,
          0.24,
          segLen + 0.04,
          rx,
          archY,
          rz,
          ZONING_STYLE.bridgeColor,
          pitch,
          yaw,
          0,
          true,
        );

        batch.addBox(
          batch.solid,
          0.14,
          0.28,
          segLen,
          rx,
          ym + 0.18,
          rz,
          ZONING_STYLE.bridgeStoneColor,
          pitch,
          yaw,
          0,
        );

        if (i % 2 === 0 && i > 0 && i < segs) {
          const postH = Math.max(0.28, archY - ym);
          batch.addBox(
            batch.solid,
            0.09,
            postH,
            0.09,
            rx,
            ym + postH * 0.5,
            rz,
            ZONING_STYLE.bridgeColor,
          );
        }
      }

      if (i % 2 === 1) {
        batch.addBox(batch.accent, 0.1, 0.02, segLen * 0.55, px, ym + 0.045, pz, ZONING_STYLE.stripeColor, pitch, yaw, 0);
      }
    }

    for (const tEnd of [0.02, 0.98]) {
      const ex = br.startX + (br.endX - br.startX) * tEnd;
      const ez = br.startZ + (br.endZ - br.startZ) * tEnd;
      const ey = tEnd < 0.5 ? br.startY : br.endY;
      for (const side of [-1, 1]) {
        const px = ex + br.nx * (side * (br.deckWidth * 0.5 + 0.14));
        const pz = ez + br.nz * (side * (br.deckWidth * 0.5 + 0.14));
        batch.addBox(batch.solid, 0.42, 0.92, 0.42, px, ey + 0.46, pz, ZONING_STYLE.bridgeStoneColor, 0, yaw, 0, true);
        batch.addBox(batch.accent, 0.24, 0.24, 0.24, px, ey + 1.04, pz, ZONING_STYLE.beaconAmber, 0, yaw, 0);
      }
    }
  }
}

/**
 * Add the answer marks to one building: a beacon flag on start-here
 * landmarks, a rooftop crane on active repos, shutters on dormant ones and
 * scaffolding on repos that need tidying. Looks come from answer-look.js.
 *
 * Parameters
 * ----------
 * col
 *     Per-building batch collector.
 * p
 *     Building placement with node.look.
 * glow
 *     Array collecting unlit beacon geometry.
 */
function addAnswerMarks(col, p, glow) {
  const look = p.node.look;
  if (!look) return;
  const { x, y, z, width: w, height: h, depth: d } = p;
  const top = y + h + 0.06;
  const S = ZONING_STYLE;

  if (look.startHere) {
    const fx = x - w * 0.3;
    const fz = z - d * 0.3;
    col.addCylinder(col.solid, 0.035, 0.035, 1.5, 5, fx, top + 0.75, fz, S.roofDarkColor);
    col.addBox(col.accent, 0.03, 0.34, 0.56, fx, top + 1.3, fz + 0.28, S.landmarkFlag);
    const beacon = new THREE.OctahedronGeometry(0.16, 0);
    REUSABLE_MAT4.makeTranslation(fx, top + 1.62, fz);
    glow.push(col.tag(bakeColoredGeometry(beacon, S.landmarkBeacon, REUSABLE_MAT4)));
    beacon.dispose();
  }

  // Cranes come from the timeline layer (history.js) unless the caller wants them baked.
  if (look.crane && p.bakeCrane) {
    const cx = x + w * 0.28;
    const cz = z + d * 0.28;
    const mast = 1.35;
    const jib = Math.max(1.1, w * 1.05);
    col.addBox(col.accent, 0.1, mast, 0.1, cx, top + mast * 0.5, cz, S.craneColor);
    col.addBox(col.accent, jib, 0.08, 0.08, cx - jib * 0.32, top + mast, cz, S.craneColor);
    col.addBox(col.solid, 0.22, 0.16, 0.16, cx + jib * 0.2, top + mast - 0.08, cz, S.roofDarkColor);
    col.addBox(col.solid, 0.02, 0.5, 0.02, cx - jib * 0.7, top + mast - 0.25, cz, S.roofDarkColor);
  }

  if (look.shutters) {
    if (p.shutterSlot) col.setSlot(p.shutterSlot, y);
    const sh = Math.min(0.75, h * 0.3);
    const sy = y + sh * 0.5 + 0.02;
    col.addBox(col.solid, w * 0.7, sh, 0.05, x, sy, z + d * 0.5 + 0.03, S.shutterColor);
    col.addBox(col.solid, 0.05, sh, d * 0.7, x + w * 0.5 + 0.03, sy, z, S.shutterColor);
    for (let i = 1; i <= 3; i += 1) {
      const ly = y + 0.02 + (sh * i) / 4;
      col.addBox(col.solid, w * 0.7, 0.02, 0.06, x, ly, z + d * 0.5 + 0.035, S.shutterLine);
      col.addBox(col.solid, 0.06, 0.02, d * 0.7, x + w * 0.5 + 0.035, ly, z, S.shutterLine);
    }
    col.setSlot(p.growSlot ?? 0, y);
  }

  if (look.scaffold) {
    const sx = x + w * 0.5 + 0.2;
    const sHeight = Math.max(1.2, h * 0.6);
    for (const off of [-0.4, 0, 0.4]) {
      col.addBox(col.solid, 0.04, sHeight, 0.04, sx, y + sHeight * 0.5, z + d * off, S.scaffoldColor);
    }
    for (let ly = 0.7; ly < sHeight; ly += 0.7) {
      col.addBox(col.solid, 0.2, 0.03, d * 0.86, sx - 0.08, y + ly, z, S.scaffoldPlank);
    }
  }
}

/**
 * Construct merged per-building geometries via kit.builders.buildBuilding plus outlines.
 *
 * Parameters
 * ----------
 * placements
 *     Array of placed building metadata records.
 * kit
 *     Shared WorldKit exposing buildBuilding and getLanguageColor.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * result
 *     Object containing global building meshes, per-repo geometry slices, and pickables.
 */
function buildCityBuildings(placements, kit, rng, seedInt = 0, tier = DEFAULT_TIER, districts = []) {
  const globalSolid = [];
  const globalGlow = [];
  // Scale hook: cities keep each district's detail apart for distance LOD.
  const detailBuckets = new Map();
  const bucketOf = (p) => {
    const key = tier.lod ? p.districtId : 0;
    if (!detailBuckets.has(key)) detailBuckets.set(key, { key, accent: [], winActive: [], winDormant: [], edges: [] });
    return detailBuckets.get(key);
  };

  const nodeRecords = new Map();
  const pickables = [];
  const perRepoSlices = [];

  const beacons = beaconRepos(placements.map((p) => p.node));
  const signBoard = createSignBoard();

  for (const p of placements) {
    const langColor = kit.builders.getLanguageColor(p.node.language);
    const family = familyFor(p.node.language);
    const col = createBatchCollector();
    col.style = ZONING_STYLE;
    col.setSlot(p.growSlot ?? 0, p.y);
    const signs = buildingSigns(p.node, beacons);
    const shape = addStyledBuilding(col, p, {
      family,
      variant: variantFor(p.node.repoName, family, seedInt),
      accent: langColor,
      lit: Boolean(p.node.look?.lit),
      archived: signs.archived,
    });
    p.peakY = shape.peakY;

    addAnswerMarks(col, p, globalGlow);
    col.setSlot(p.growSlot ?? 0, p.y);
    addDataSigns(col, p, shape, signs, {
      glow: globalGlow,
      board: signBoard,
      accent: langColor,
      shutterTop: p.node.look?.shutters ? p.y + Math.min(0.75, p.height * 0.3) + 0.02 : 0,
      isBridge: p.isBridge,
    });
    // Scale hook: yards, gardens, fork copies and README shop fronts (hamlet, village).
    col.setSlot(p.growSlot ?? 0, p.y);
    addRepoDetail(col, p, tier, { board: signBoard, accent: langColor });

    if (p.node.isUncertain && !p.isDormant) {
      col.addBox(
        col.accent,
        p.width + 0.34,
        0.04,
        p.depth + 0.34,
        p.x,
        p.y + 0.04,
        p.z,
        "#cbd5e1",
        0,
        0,
        0,
        true,
      );
    }

    const solidGeo = safeMergeGeometries(col.solid);
    const accentGeo = safeMergeGeometries(col.accent);
    const winActiveGeo = safeMergeGeometries(col.windowsActive);
    const winDormantGeo = safeMergeGeometries(col.windowsDormant);
    const edgeGeo = safeMergeGeometries(col.edges);

    const bucket = bucketOf(p);
    if (solidGeo) globalSolid.push(solidGeo);
    if (accentGeo) bucket.accent.push(accentGeo);
    if (winActiveGeo) bucket.winActive.push(winActiveGeo);
    if (winDormantGeo) bucket.winDormant.push(winDormantGeo);
    if (edgeGeo) bucket.edges.push(edgeGeo);

    const proxyH = Math.max(p.height, (p.peakY ?? p.y + p.height) - p.y) + 0.3;
    const proxyGeo = new THREE.BoxGeometry(p.width + 0.22, proxyH, p.depth + 0.22);
    const proxyMat = new THREE.MeshBasicMaterial();
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.position.set(p.x, p.y + proxyH * 0.5, p.z);
    proxy.userData.repoName = p.node.repoName;
    proxy.userData.growSlot = p.growSlot ?? 0;
    proxy.updateMatrixWorld(true);
    pickables.push(proxy);

    const record = {
      node: p.node,
      position: new THREE.Vector3(p.x, p.y, p.z),
      height: p.height,
      width: p.width,
      depth: p.depth,
      districtId: p.districtId,
      isBridge: p.isBridge,
      isDormant: p.isDormant,
      solidGeo,
      accentGeo,
      winActiveGeo,
      winDormantGeo,
      edgeGeo,
    };
    nodeRecords.set(p.node.repoName, record);
    perRepoSlices.push(record);
  }

  const buildingGroup = new THREE.Group();
  buildingGroup.name = "zoning-buildings";

  const defaultSolidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.08,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const defaultWinActiveMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: ZONING_STYLE.windowActiveEmissive,
    emissiveIntensity: 0.22,
    roughness: 0.25,
    metalness: 0.28,
  });
  const defaultWinDormantMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.04,
  });
  const defaultAccentMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.42,
    metalness: 0.14,
  });
  const defaultEdgeMat = new THREE.LineBasicMaterial({
    color: ZONING_STYLE.edgeColor,
    transparent: true,
    opacity: ZONING_STYLE.edgeOpacity,
  });

  const mergedSolid = mergeWithoutDispose(globalSolid);
  if (mergedSolid) {
    const mesh = new THREE.Mesh(mergedSolid, defaultSolidMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingGroup.add(mesh);
  }
  // Dark today, but lit in the years the repo was still worked on.
  defaultWinDormantMat.emissive.set(ZONING_STYLE.windowActiveEmissive);
  defaultWinDormantMat.emissiveIntensity = 0.22;
  const lod = createDistrictLod(tier);
  const districtOf = new Map(districts.map((d) => [d.id, d]));
  for (const bucket of detailBuckets.values()) {
    const target = tier.lod ? new THREE.Group() : buildingGroup;
    const mergedWinActive = mergeWithoutDispose(bucket.winActive);
    if (mergedWinActive) {
      const mesh = new THREE.Mesh(mergedWinActive, defaultWinActiveMat);
      mesh.userData.growLit = true;
      target.add(mesh);
    }
    const mergedWinDormant = mergeWithoutDispose(bucket.winDormant);
    if (mergedWinDormant) {
      const mesh = new THREE.Mesh(mergedWinDormant, defaultWinDormantMat);
      mesh.userData.growLit = true;
      target.add(mesh);
    }
    const mergedAccent = mergeWithoutDispose(bucket.accent);
    if (mergedAccent) {
      const mesh = new THREE.Mesh(mergedAccent, defaultAccentMat);
      mesh.castShadow = true;
      target.add(mesh);
    }
    const mergedEdges = mergeWithoutDispose(bucket.edges);
    if (mergedEdges) {
      target.add(new THREE.LineSegments(mergedEdges, defaultEdgeMat));
    }
    if (target !== buildingGroup) {
      target.name = `zoning-detail-${bucket.key}`;
      buildingGroup.add(target);
      const d = districtOf.get(bucket.key);
      if (d) lod.add(target, new THREE.Vector3(d.x, d.elevation, d.z), Math.hypot(d.padWidth, d.padDepth) * 0.5);
    }
  }

  // Shop signs and billboards share one texture with the lights: one draw call.
  const signMesh = signBoard.build(globalGlow);
  const mergedGlow = signMesh ? null : mergeWithoutDispose(globalGlow);
  for (const geo of globalGlow) geo.dispose();
  const glowGroup = new THREE.Group();
  glowGroup.name = "zoning-landmark-beacons";
  if (signMesh) glowGroup.add(signMesh);
  if (mergedGlow) {
    glowGroup.add(
      new THREE.Mesh(mergedGlow, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })),
    );
  }

  return {
    buildingGroup,
    glowGroup,
    nodeRecords,
    pickables,
    perRepoSlices,
    lod,
  };
}

/**
 * Sample potential tree coordinates framing parks, avenues, and districts without collisions.
 *
 * Parameters
 * ----------
 * layout
 *     City layout containing districts, placements, and terrainHalf.
 * network
 *     Transport network containing roadSegments and bridgeSpans.
 * buildTree
 *     Procedural tree builder from WorldKit.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * treeGroup
 *     Three.js Group containing merged trunks and canopies (2 draw calls total).
 */
function buildCityTrees(layout, network, buildTree, rng) {
  const { districts, nodePlacements, terrainHalf } = layout;
  const { roadSegments, bridgeSpans } = network;

  const isBlocked = (tx, tz, clearance = 1.25) => {
    for (const d of districts) {
      if (
        Math.abs(tx - d.x) < d.padWidth * 0.5 + clearance &&
        Math.abs(tz - d.z) < d.padDepth * 0.5 + clearance
      ) {
        return true;
      }
    }
    for (const seg of roadSegments) {
      const rx = tx - seg.startX;
      const rz = tz - seg.startZ;
      const proj = rx * seg.dirX + rz * seg.dirZ;
      if (proj < -0.6 || proj > seg.length + 0.6) continue;
      const perp = Math.abs(rx * seg.nx + rz * seg.nz);
      if (perp < seg.width * 0.5 + clearance + 0.65) {
        return true;
      }
    }
    for (const br of bridgeSpans) {
      const rx = tx - br.startX;
      const rz = tz - br.startZ;
      const proj = rx * br.dirX + rz * br.dirZ;
      if (proj < -0.9 || proj > br.length + 0.9) continue;
      const perp = Math.abs(rx * br.nx + rz * br.nz);
      if (perp < br.deckWidth * 0.5 + 2.6) {
        return true;
      }
    }
    return Boolean(layout.keepClear?.(tx, tz));
  };

  const treeSpots = [];
  const registerSpot = (tx, tz, scale, palette, minSpace = 1.75) => {
    if (Math.abs(tx) > terrainHalf - 2.0 || Math.abs(tz) > terrainHalf - 2.0) return;
    for (const existing of treeSpots) {
      if (Math.hypot(tx - existing.x, tz - existing.z) < minSpace) return;
    }
    treeSpots.push({ x: tx, z: tz, scale, palette, y: 0 });
  };

  for (const seg of roadSegments) {
    const steps = Math.max(1, Math.floor(seg.length / 4.2));
    for (let i = 1; i <= steps; i += 1) {
      const t = i / (steps + 1);
      for (const side of [-1, 1]) {
        const offset = seg.width * 0.5 + 1.85;
        const tx = seg.startX + (seg.endX - seg.startX) * t + seg.nx * side * offset;
        const tz = seg.startZ + (seg.endZ - seg.startZ) * t + seg.nz * side * offset;
        if (!isBlocked(tx, tz, 0.7)) {
          const palette =
            rng() < 0.14
              ? ZONING_STYLE.blossomTreePalette
              : ZONING_STYLE.treePalettes[Math.floor(rng() * ZONING_STYLE.treePalettes.length)];
          registerSpot(tx, tz, 0.8 + rng() * 0.38, palette, 2.1);
        }
      }
    }
  }

  for (const d of districts) {
    const palette = d.isDormant
      ? ZONING_STYLE.dormantTreePalette
      : ZONING_STYLE.treePalettes[Math.floor(rng() * ZONING_STYLE.treePalettes.length)];
    const cornerOffsets = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of cornerOffsets) {
      const tx = d.x + sx * (d.padWidth * 0.5 + 1.85);
      const tz = d.z + sz * (d.padDepth * 0.5 + 1.85);
      if (!isBlocked(tx, tz, 0.55)) {
        registerSpot(tx, tz, 0.78 + rng() * 0.42, palette, 2.0);
      }
    }

    if (d.archetype === "plaza" || d.archetype === "campus") {
      const innerSpots = [
        [d.x - d.padWidth * 0.5 + 0.95, d.z - d.padDepth * 0.5 + 0.95],
        [d.x + d.padWidth * 0.5 - 0.95, d.z - d.padDepth * 0.5 + 0.95],
      ];
      for (const [ix, iz] of innerSpots) {
        const collidesBuilding = nodePlacements.some(
          (b) => Math.abs(ix - b.x) < b.width * 0.5 + 0.7 && Math.abs(iz - b.z) < b.depth * 0.5 + 0.7,
        );
        if (!collidesBuilding) {
          treeSpots.push({
            x: ix,
            z: iz,
            y: d.elevation,
            scale: 0.55 + rng() * 0.2,
            palette: rng() < 0.25 ? ZONING_STYLE.blossomTreePalette : palette,
          });
        }
      }
    }
  }

  const ringCount = 34;
  for (let i = 0; i < ringCount; i += 1) {
    const angle = (i / ringCount) * Math.PI * 2 + rng() * 0.12;
    const dist = terrainHalf - 4.2 - rng() * 3.8;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    if (!isBlocked(tx, tz, 1.0)) {
      const palette =
        rng() < 0.1
          ? ZONING_STYLE.blossomTreePalette
          : ZONING_STYLE.treePalettes[Math.floor(rng() * ZONING_STYLE.treePalettes.length)];
      registerSpot(tx, tz, 0.92 + rng() * 0.52, palette, 2.5);
    }
  }

  const trunkGeos = [];
  const canopyGeos = [];

  for (const spot of treeSpots.slice(0, 72)) {
    const tree = buildTree(spot.scale, spot.palette);
    tree.position.set(spot.x, spot.y, spot.z);
    tree.rotation.y = rng() * Math.PI * 2;
    tree.updateMatrixWorld(true);

    tree.traverse((child) => {
      if (!child.isMesh || !child.geometry || !child.material) return;
      const isTrunk = Boolean(child.geometry.parameters?.radiusBottom);
      const baked = bakeColoredGeometry(child.geometry, child.material.color, child.matrixWorld);
      if (isTrunk) {
        trunkGeos.push(baked);
      } else {
        canopyGeos.push(baked);
      }
    });
    disposeObject3D(tree);
  }

  const group = new THREE.Group();
  group.name = "zoning-trees";

  const mergedTrunks = safeMergeGeometries(trunkGeos);
  if (mergedTrunks) {
    const mesh = new THREE.Mesh(
      mergedTrunks,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const mergedCanopies = safeMergeGeometries(canopyGeos);
  if (mergedCanopies) {
    const mesh = new THREE.Mesh(
      mergedCanopies,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.82,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}

/**
 * Create a charming tiny low-poly survey scooter with headlamp and survey flag.
 *
 * Returns
 * -------
 * scooter
 *     Three.js Group facing +Z with animated wheel pivots in userData.wheels.
 */
function buildSurveyScooter() {
  const scooter = new THREE.Group();
  scooter.name = "survey-scooter";

  const bodyCol = new THREE.MeshStandardMaterial({
    color: ZONING_STYLE.scooterColor,
    roughness: 0.42,
    metalness: 0.14,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: ZONING_STYLE.scooterTrimColor,
    roughness: 0.72,
    metalness: 0.25,
  });
  const seatMat = new THREE.MeshStandardMaterial({
    color: ZONING_STYLE.scooterSeatColor,
    roughness: 0.82,
  });

  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 1.05), bodyCol);
  deck.position.set(0, 0.24, 0);
  deck.castShadow = true;
  scooter.add(deck);

  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.14), bodyCol);
  shield.position.set(0, 0.54, 0.36);
  shield.rotation.x = -0.18;
  shield.castShadow = true;
  scooter.add(shield);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.07, 0.07), trimMat);
  bar.position.set(0, 0.84, 0.3);
  bar.castShadow = true;
  scooter.add(bar);

  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.44), seatMat);
  seat.position.set(0, 0.36, -0.22);
  scooter.add(seat);

  const headlamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.11, 0.08),
    new THREE.MeshBasicMaterial({ color: "#fef9c3" }),
  );
  headlamp.position.set(0, 0.72, 0.44);
  scooter.add(headlamp);

  const wheels = [];
  for (const wz of [-0.36, 0.38]) {
    const wheel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 0.12, 8),
      trimMat,
    );
    wheel.rotation.z = Math.PI * 0.5;
    wheel.position.set(0, 0.15, wz);
    wheel.castShadow = true;
    scooter.add(wheel);
    wheels.push(wheel);
  }

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.78, 5), trimMat);
  mast.position.set(-0.16, 0.68, -0.45);
  scooter.add(mast);

  const flag = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.18, 0.03),
    new THREE.MeshStandardMaterial({ color: "#0ea5e9", roughness: 0.5 }),
  );
  flag.position.set(-0.02, 1.0, -0.45);
  scooter.add(flag);

  scooter.userData = { wheels, flag };
  return scooter;
}

/**
 * Sample ground or arched bridge deck elevation beneath an XZ coordinate.
 *
 * Parameters
 * ----------
 * x
 *     World X coordinate.
 * z
 *     World Z coordinate.
 * layout
 *     City layout containing district pads and elevations.
 * bridgeSpans
 *     Arched bridge descriptors.
 *
 * Returns
 * -------
 * height
 *     Elevation Y coordinate in world units.
 */
function sampleGroundHeight(x, z, layout, bridgeSpans) {
  for (const br of bridgeSpans) {
    const rx = x - br.startX;
    const rz = z - br.startZ;
    const proj = rx * br.dirX + rz * br.dirZ;
    if (proj >= -0.2 && proj <= br.length + 0.2) {
      const perp = Math.abs(rx * br.nx + rz * br.nz);
      if (perp <= br.deckWidth * 0.55) {
        const t = clamp(proj / br.length, 0, 1);
        return br.startY + (br.endY - br.startY) * t + 4 * t * (1 - t) * br.archPeak + 0.04;
      }
    }
  }
  for (const d of layout.districts) {
    if (Math.abs(x - d.x) <= d.padWidth * 0.52 && Math.abs(z - d.z) <= d.padDepth * 0.52) {
      return d.elevation;
    }
  }
  if (layout.land && Math.max(Math.abs(x), Math.abs(z)) > layout.terrainHalf) return layout.land.groundAt(x, z);
  return 0.04;
}

/**
 * Build instanced ambient vehicles traveling across roads and arched bridges.
 *
 * Parameters
 * ----------
 * network
 *     Transport network containing roadSegments and bridgeSpans.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * vehicles
 *     Object with group and update(dt) function respecting dt === 0.
 */
function buildAmbientVehicles(network, rng) {
  const routes = [];
  for (const seg of network.roadSegments) {
    routes.push({ kind: "road", ...seg, archPeak: 0 });
  }
  for (const br of network.bridgeSpans) {
    routes.push({ kind: "bridge", ...br });
  }

  // Today's traffic, used until the timeline sets counts from relations.
  let counts = routes.map((route) =>
    route.kind === "bridge"
      ? 1 + (route.activity > 0.55 ? 1 : 0)
      : route.isDormantRoute
        ? 0
        : route.activity > 0.65
          ? 2
          : 1,
  );
  const perRoute = Math.max(1, Math.min(MAX_CARS, Math.floor(40 / Math.max(1, routes.length))));
  const agents = [];
  for (const [routeIndex, route] of routes.entries()) {
    for (let i = 0; i < perRoute; i += 1) {
      const dir = i % 2 === 0 ? 1 : -1;
      const speed = (1.6 + route.activity * 2.1 + rng() * 0.7) / Math.max(1.5, route.length);
      agents.push({
        routeIndex,
        rank: i,
        route,
        t: rng(),
        dir,
        speed,
        laneOffset: dir * 0.48,
        color: ZONING_STYLE.vehiclePalette[Math.floor(rng() * ZONING_STYLE.vehiclePalette.length)],
      });
    }
  }

  const group = new THREE.Group();
  group.name = "zoning-vehicles";
  if (agents.length === 0) {
    return { group, update: () => {}, setCounts: () => {} };
  }

  const bodyGeo = new THREE.BoxGeometry(0.56, 0.28, 1.05);
  const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.14 });
  const cabinGeo = new THREE.BoxGeometry(0.46, 0.22, 0.58);
  const cabinMat = new THREE.MeshStandardMaterial({
    color: "#e0f2fe",
    roughness: 0.25,
    metalness: 0.35,
  });
  const wheelGeo = new THREE.BoxGeometry(0.62, 0.14, 0.76);
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.85 });

  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, agents.length);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, agents.length);
  const chassis = new THREE.InstancedMesh(wheelGeo, wheelMat, agents.length);
  bodies.castShadow = true;
  // Cars move every frame; a bounds check from the first frame would hide them at the screen edge.
  for (const mesh of [bodies, cabins, chassis]) mesh.frustumCulled = false;

  agents.forEach((a, i) => {
    REUSABLE_COLOR.set(a.color);
    bodies.setColorAt(i, REUSABLE_COLOR);
  });
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;

  group.add(bodies, cabins, chassis);

  /**
   * Place all instanced vehicle meshes at their current parametric positions.
   */
  const syncInstances = () => {
    for (let i = 0; i < agents.length; i += 1) {
      const a = agents[i];
      const r = a.route;
      const t = a.t;
      const px = r.startX + (r.endX - r.startX) * t + r.nx * a.laneOffset;
      const pz = r.startZ + (r.endZ - r.startZ) * t + r.nz * a.laneOffset;
      const baseY =
        r.kind === "bridge"
          ? r.startY + (r.endY - r.startY) * t + 4 * t * (1 - t) * r.archPeak + 0.04
          : 0.075;
      const slope =
        r.kind === "bridge"
          ? ((r.endY - r.startY) + 4 * (1 - 2 * t) * r.archPeak) / Math.max(1, r.length)
          : 0;
      const yaw = Math.atan2(r.dirX * a.dir, r.dirZ * a.dir);
      const pitch = -Math.atan(slope * a.dir);

      REUSABLE_EULER.set(pitch, yaw, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.setScalar(a.rank < (counts[a.routeIndex] ?? 0) ? 1 : 0);

      REUSABLE_POS.set(px, baseY + 0.24, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      bodies.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(px, baseY + 0.44, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      cabins.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(px, baseY + 0.1, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      chassis.setMatrixAt(i, REUSABLE_MAT4);
    }
    bodies.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    chassis.instanceMatrix.needsUpdate = true;
  };

  syncInstances();

  const update = (dt) => {
    if (dt <= 0) return;
    for (const a of agents) {
      a.t += a.dir * a.speed * dt;
      if (a.t > 0.96) {
        a.t = 0.96;
        a.dir = -1;
        a.laneOffset = -0.48;
      } else if (a.t < 0.04) {
        a.t = 0.04;
        a.dir = 1;
        a.laneOffset = 0.48;
      }
    }
    syncInstances();
  };

  const setCounts = (next) => {
    counts = Array.isArray(next) ? next : counts;
    syncInstances();
  };

  return { group, update, setCounts };
}

/**
 * Build instanced strolling pedestrians distributed more densely in recent districts.
 *
 * Parameters
 * ----------
 * districts
 *     District layout records with recency and pad bounds.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * pedestrians
 *     Object with group and update(dt) function respecting dt === 0.
 */
function buildAmbientPedestrians(districts, rng) {
  const walkers = [];
  for (const d of districts) {
    const count = d.isDormant ? (rng() < 0.55 ? 1 : 0) : Math.max(1, Math.round(1 + d.recency * 3.8));
    for (let i = 0; i < count; i += 1) {
      if (walkers.length >= 36) break;
      const edge = i % 4;
      const halfW = Math.max(1.2, d.padWidth * 0.5 - 0.52);
      const halfD = Math.max(1.2, d.padDepth * 0.5 - 0.52);
      walkers.push({
        districtId: d.id,
        rank: i,
        cx: d.x,
        cz: d.z,
        y: d.elevation,
        halfW,
        halfD,
        phase: (edge * 0.25 + rng() * 0.22) % 1,
        speed: (0.045 + d.recency * 0.05 + rng() * 0.025) * (rng() > 0.5 ? 1 : -1),
        bobOffset: rng() * Math.PI * 2,
        color:
          ZONING_STYLE.pedestrianPalette[
            Math.floor(rng() * ZONING_STYLE.pedestrianPalette.length)
          ],
      });
    }
  }

  const group = new THREE.Group();
  group.name = "zoning-pedestrians";
  if (walkers.length === 0) {
    return { group, update: () => {}, setDistricts: () => {} };
  }

  const torsoGeo = new THREE.BoxGeometry(0.18, 0.34, 0.14);
  const torsoMat = new THREE.MeshStandardMaterial({ roughness: 0.72 });
  const headGeo = new THREE.SphereGeometry(0.1, 6, 5);
  const headMat = new THREE.MeshStandardMaterial({ color: "#f1c7a4", roughness: 0.75 });

  const torsos = new THREE.InstancedMesh(torsoGeo, torsoMat, walkers.length);
  const heads = new THREE.InstancedMesh(headGeo, headMat, walkers.length);
  torsos.frustumCulled = false;
  heads.frustumCulled = false;
  walkers.forEach((w, i) => {
    REUSABLE_COLOR.set(w.color);
    torsos.setColorAt(i, REUSABLE_COLOR);
  });
  if (torsos.instanceColor) torsos.instanceColor.needsUpdate = true;

  group.add(torsos, heads);

  let clock = 0;
  // District states from the timeline: walkers only where the district exists.
  let districtStates = null;
  const walkerShown = (w) => {
    const info = districtStates?.get(w.districtId);
    if (!info) return true;
    return info.exists && (w.rank === 0 || w.rank < 1 + info.activeRepos * 2);
  };

  /**
   * Position all pedestrians along their rectangular district promenade paths.
   */
  const syncInstances = () => {
    for (let i = 0; i < walkers.length; i += 1) {
      const w = walkers[i];
      const u = ((w.phase % 1) + 1) % 1;
      let px = w.cx;
      let pz = w.cz;
      let yaw = 0;
      if (u < 0.25) {
        const k = u / 0.25;
        px = w.cx - w.halfW + k * w.halfW * 2;
        pz = w.cz + w.halfD;
        yaw = Math.PI * 0.5;
      } else if (u < 0.5) {
        const k = (u - 0.25) / 0.25;
        px = w.cx + w.halfW;
        pz = w.cz + w.halfD - k * w.halfD * 2;
        yaw = Math.PI;
      } else if (u < 0.75) {
        const k = (u - 0.5) / 0.25;
        px = w.cx + w.halfW - k * w.halfW * 2;
        pz = w.cz - w.halfD;
        yaw = -Math.PI * 0.5;
      } else {
        const k = (u - 0.75) / 0.25;
        px = w.cx - w.halfW;
        pz = w.cz - w.halfD + k * w.halfD * 2;
        yaw = 0;
      }

      const bob = Math.abs(Math.sin(clock * 6 + w.bobOffset)) * 0.04;
      REUSABLE_EULER.set(0, yaw, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.setScalar(walkerShown(w) ? 1 : 0);

      REUSABLE_POS.set(px, w.y + 0.17 + bob, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      torsos.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(px, w.y + 0.44 + bob, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      heads.setMatrixAt(i, REUSABLE_MAT4);
    }
    torsos.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
  };

  syncInstances();

  const update = (dt) => {
    if (dt <= 0) return;
    clock += dt;
    for (const w of walkers) {
      w.phase += w.speed * dt;
    }
    syncInstances();
  };

  const setDistricts = (states) => {
    districtStates = states ?? null;
    syncInstances();
  };

  return { group, update, setDistricts };
}

/**
 * Build drifting low-poly sunlit cloud clusters floating overhead.
 *
 * Parameters
 * ----------
 * terrainHalf
 *     Playable diorama half-extent controlling cloud drift wrap bounds.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * clouds
 *     Object containing group and update(dt) function respecting dt === 0.
 */
function buildDriftingClouds(terrainHalf, rng, band = [16.5, 23]) {
  const group = new THREE.Group();
  group.name = "zoning-clouds";
  const cloudItems = [];
  const wrapHalf = terrainHalf + 18;
  const cloudMat = new THREE.MeshStandardMaterial({
    color: ZONING_STYLE.cloudColor,
    roughness: 0.95,
    metalness: 0.0,
    flatShading: true,
    transparent: true,
    opacity: 0.92,
  });

  const count = 7;
  for (let i = 0; i < count; i += 1) {
    const parts = [];
    const puffCount = 3 + Math.floor(rng() * 3);
    for (let p = 0; p < puffCount; p += 1) {
      const r = 1.2 + rng() * 1.1;
      const puffGeo = new THREE.DodecahedronGeometry(r, 0);
      REUSABLE_POS.set((p - puffCount * 0.5) * 1.65, rng() * 0.55, (rng() - 0.5) * 1.35);
      REUSABLE_QUAT.identity();
      REUSABLE_SCALE.set(1.35, 0.58, 1.0);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      const tint = p === 0 ? ZONING_STYLE.cloudTint : ZONING_STYLE.cloudColor;
      parts.push(bakeColoredGeometry(puffGeo, tint, REUSABLE_MAT4));
      puffGeo.dispose();
    }
    const merged = safeMergeGeometries(parts);
    if (!merged) continue;
    const mat = cloudMat.clone();
    mat.vertexColors = true;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.position.set(
      (rng() * 2 - 1) * wrapHalf,
      band[0] + rng() * (band[1] - band[0]),
      (rng() * 2 - 1) * (terrainHalf + 8),
    );
    group.add(mesh);
    cloudItems.push({
      mesh,
      speed: 0.55 + rng() * 0.65,
    });
  }
  cloudMat.dispose();

  const update = (dt) => {
    if (dt <= 0) return;
    for (const item of cloudItems) {
      item.mesh.position.x += item.speed * dt;
      if (item.mesh.position.x > wrapHalf) {
        item.mesh.position.x = -wrapHalf;
      }
    }
  };

  return { group, update };
}

/**
 * Rebuild dynamic matched and dimmed building batches for active search queries.
 *
 * Parameters
 * ----------
 * query
 *     Trimmed lowercase search query string.
 */
function applySearchBatches(query) {
  const { searchGroup, buildingGroup, perRepoSlices } = state;
  while (searchGroup.children.length > 0) {
    const child = searchGroup.children[0];
    searchGroup.remove(child);
    disposeObject3D(child);
  }

  if (!query) {
    buildingGroup.visible = true;
    searchGroup.visible = false;
    return;
  }

  const matchedSolid = [];
  const matchedWinActive = [];
  const matchedWinDormant = [];
  const matchedAccent = [];
  const matchedEdges = [];
  const dimmedSolid = [];
  const dimmedEdges = [];

  for (const rec of perRepoSlices) {
    const n = rec.node;
    const haystack = [
      n.repoName,
      n.description,
      n.language,
      n.typeLabel,
      ...(n.topTerms ?? []),
    ]
      .join(" ")
      .toLowerCase();
    const matched = haystack.includes(query);

    if (matched) {
      if (rec.solidGeo) matchedSolid.push(rec.solidGeo);
      if (rec.winActiveGeo) matchedWinActive.push(rec.winActiveGeo);
      if (rec.winDormantGeo) matchedWinDormant.push(rec.winDormantGeo);
      if (rec.accentGeo) matchedAccent.push(rec.accentGeo);
      if (rec.edgeGeo) matchedEdges.push(rec.edgeGeo);
    } else {
      if (rec.solidGeo) dimmedSolid.push(rec.solidGeo);
      if (rec.edgeGeo) dimmedEdges.push(rec.edgeGeo);
    }
  }

  const mSolid = mergeWithoutDispose(matchedSolid);
  if (mSolid) {
    const mesh = new THREE.Mesh(
      mSolid,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        emissive: ZONING_STYLE.searchHighlight,
        emissiveIntensity: 0.28,
        roughness: 0.65,
        metalness: 0.1,
        flatShading: true,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    searchGroup.add(mesh);
  }

  const mWinA = mergeWithoutDispose(matchedWinActive);
  if (mWinA) {
    searchGroup.add(
      new THREE.Mesh(
        mWinA,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          emissive: ZONING_STYLE.windowActiveEmissive,
          emissiveIntensity: 0.3,
          roughness: 0.25,
        }),
      ),
    );
  }

  const mWinD = mergeWithoutDispose(matchedWinDormant);
  if (mWinD) {
    searchGroup.add(
      new THREE.Mesh(
        mWinD,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.85,
        }),
      ),
    );
  }

  const mAcc = mergeWithoutDispose(matchedAccent);
  if (mAcc) {
    searchGroup.add(
      new THREE.Mesh(
        mAcc,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.42,
        }),
      ),
    );
  }

  const mEdge = mergeWithoutDispose(matchedEdges);
  if (mEdge) {
    searchGroup.add(
      new THREE.LineSegments(
        mEdge,
        new THREE.LineBasicMaterial({
          color: ZONING_STYLE.edgeColor,
          transparent: true,
          opacity: 0.62,
        }),
      ),
    );
  }

  const dSolid = mergeWithoutDispose(dimmedSolid);
  if (dSolid) {
    searchGroup.add(
      new THREE.Mesh(
        dSolid,
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          roughness: 0.88,
          flatShading: true,
        }),
      ),
    );
  }

  const dEdge = mergeWithoutDispose(dimmedEdges);
  if (dEdge) {
    searchGroup.add(
      new THREE.LineSegments(
        dEdge,
        new THREE.LineBasicMaterial({
          color: ZONING_STYLE.edgeColor,
          transparent: true,
          opacity: 0.14,
        }),
      ),
    );
  }

  state.followGrowth?.(searchGroup);
  buildingGroup.visible = false;
  searchGroup.visible = true;
}

/**
 * Filter building opacity and highlight matching blocks against a search string.
 *
 * Parameters
 * ----------
 * query
 *     Search string matched against repoName, description, language, typeLabel, and terms.
 */
export function setSearchFilter(query) {
  flushPending();
  if (!state) return;
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  applySearchBatches(q);
  state.kit.renderer.needsRender = true;
}

/**
 * Draw elevated route ribbons and rooftop beacons connecting an ordered list of repositories.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered array of repository names to link.
 */
export function highlightFollowPath(repoNames = []) {
  flushPending();
  if (!state) return;
  const { followGroup } = state;
  while (followGroup.children.length > 0) {
    const child = followGroup.children[0];
    followGroup.remove(child);
    disposeObject3D(child);
  }
  if (!Array.isArray(repoNames) || repoNames.length < 2) {
    state.kit.renderer.needsRender = true;
    return;
  }
  const points = [];
  const pinMat = new THREE.MeshBasicMaterial({ color: ZONING_STYLE.followLine });
  for (const name of repoNames) {
    const rec = state.nodes.get(name);
    if (rec) {
      const topY = rec.position.y + rec.height + 0.9;
      points.push(new THREE.Vector3(rec.position.x, topY, rec.position.z));
      const pin = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), pinMat.clone());
      pin.position.set(rec.position.x, topY, rec.position.z);
      followGroup.add(pin);
    }
  }
  pinMat.dispose();

  if (points.length >= 2) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(18, points.length * 12), 0.16, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: ZONING_STYLE.followLine,
      transparent: true,
      opacity: 0.94,
    });
    followGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Smoothly focus the isometric camera and planner near a chosen repository building.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name.
 */
export function focusRepo(repoName) {
  flushPending();
  if (!state) return;
  const record = state.nodes.get(repoName);
  if (!record) return;
  const pos = record.position;
  const height = record.height ?? 2.5;
  const target = new THREE.Vector3(pos.x, pos.y + height * 0.45, pos.z);
  const cameraPos = new THREE.Vector3(pos.x + 11.5, pos.y + height + 10.5, pos.z + 11.5);

  const standOffset = Math.max(record.width, record.depth) * 0.65 + 1.15;
  const dirToCenter = new THREE.Vector2(-pos.x, -pos.z);
  if (dirToCenter.lengthSq() < 0.01) {
    dirToCenter.set(1, 1);
  }
  dirToCenter.normalize();
  const walkX = pos.x + dirToCenter.x * standOffset;
  const walkZ = pos.z + dirToCenter.y * standOffset;

  state.userOrbiting = false;
  if (state.kit.renderer.reducedMotion) {
    state.kit.renderer.camera.position.copy(cameraPos);
    if (state.kit.renderer.controls) {
      state.kit.renderer.controls.target.copy(target);
      state.kit.renderer.controls.update();
    }
    state.character.position.set(
      walkX,
      sampleGroundHeight(walkX, walkZ, state.layout, state.bridgeSpans),
      walkZ,
    );
    state.focusGoal = null;
  } else {
    state.focusGoal = { target, camera: cameraPos };
    state.controller.walkTo(walkX, walkZ);
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Move the camera so one area's district fills the view.
 *
 * Parameters
 * ----------
 * areaId
 *     Area.id from the answers.
 */
export function focusArea(areaId) {
  flushPending();
  if (!state) return;
  const district = state.layout.districts.find((d) => d.cluster?.areaId === areaId);
  if (!district) return;
  const renderer = state.kit.renderer;
  const radius = Math.hypot(district.padWidth, district.padDepth) * 0.5 + 1;
  const dist = Math.max(14, fitIsoDistance(radius, renderer.camera.aspect, renderer.camera.fov));
  const target = new THREE.Vector3(district.x, district.elevation + 1.5, district.z);
  const cameraPos = new THREE.Vector3(
    target.x + ISO_DIRECTION.x * dist,
    target.y + ISO_DIRECTION.y * dist,
    target.z + ISO_DIRECTION.z * dist,
  );
  // The camera stays on the area afterwards instead of following the planner.
  state.userOrbiting = true;
  if (renderer.reducedMotion || !renderer.controls) {
    renderer.camera.position.copy(cameraPos);
    if (renderer.controls) {
      renderer.controls.target.copy(target);
      renderer.controls.update();
    }
    state.focusGoal = null;
  } else {
    state.focusGoal = { target, camera: cameraPos };
  }
  renderer.needsRender = true;
}

/**
 * Outline one building. With moveCamera false (reduced motion, guided tour)
 * only the outline changes.
 *
 * Parameters
 * ----------
 * repoName
 *     Repository name, or null to clear.
 * options
 *     { moveCamera } (default true).
 */
export function highlightRepo(repoName, { moveCamera = true } = {}) {
  flushPending();
  if (!state) return;
  const group = state.highlightGroup;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3D(child);
  }
  const rec = repoName ? state.nodes.get(repoName) : null;
  if (rec) {
    const w = rec.width + 0.24;
    const h = (state.history ? state.history.heightOf(repoName) : rec.height) + 0.24;
    const d = rec.depth + 0.24;
    const shell = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({
        color: ZONING_STYLE.highlightColor,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    shell.position.set(rec.position.x, rec.position.y + h * 0.5 - 0.06, rec.position.z);
    group.add(shell);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(Math.max(w, d) * 0.75, Math.max(w, d) * 0.75 + 0.18, 32),
      new THREE.MeshBasicMaterial({ color: ZONING_STYLE.highlightColor, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rec.position.x, rec.position.y + 0.05, rec.position.z);
    group.add(ring);
    if (moveCamera) focusRepo(repoName);
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Return renderer metrics and zoning district counts.
 *
 * Returns
 * -------
 * stats
 *     Object with drawCalls, triangles, geometries, textures, world, repoCount, and clusterCount.
 */
/** Settlement tier of an atlas (hamlet ... metropolis); see scale/tier.js. */
export { getTier };

export function getStats() {
  flushPending();
  if (!state) {
    return {
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      world: ZONING_STYLE.id,
      repoCount: 0,
      clusterCount: 0,
    };
  }
  return {
    ...state.kit.renderer.getStats(),
    world: ZONING_STYLE.id,
    repoCount: state.nodes.size,
    clusterCount: state.clusterCount,
    tier: state.tier?.id ?? null,
    land: state.land?.stats() ?? null,
    life: state.life?.stats() ?? null,
  };
}

/**
 * Remove zoning event listeners, cached geometries, controller, and scene objects.
 */
export function dispose() {
  pending = null;
  if (!state) return;
  if (state.kit.renderer.controls && state.prevMaxDistance !== null) {
    state.kit.renderer.controls.maxDistance = state.prevMaxDistance;
  }
  const canvas = state.kit.renderer.renderer?.domElement;
  if (canvas) {
    canvas.removeEventListener("pointerdown", state.onPointerDown);
    canvas.removeEventListener("pointerup", state.onPointerUp);
  }
  if (state.kit.renderer.controls && state.onControlsStart) {
    state.kit.renderer.controls.removeEventListener("start", state.onControlsStart);
  }
  for (const proxy of state.pickables ?? []) {
    disposeObject3D(proxy);
  }
  for (const rec of state.perRepoSlices ?? []) {
    if (rec.solidGeo) rec.solidGeo.dispose();
    if (rec.accentGeo) rec.accentGeo.dispose();
    if (rec.winActiveGeo) rec.winActiveGeo.dispose();
    if (rec.winDormantGeo) rec.winDormantGeo.dispose();
    if (rec.edgeGeo) rec.edgeGeo.dispose();
  }
  state.history?.dispose();
  state.life?.dispose();
  state.land?.dispose();
  state.infra?.dispose();
  state.growth?.dispose();
  state.controller.dispose();
  state.stopThemeWatch?.();
  state.kit.renderer.setRenderCallback(null);
  state.kit.renderer.clearScene();
  state = null;
}

/**
 * Mount the daylight low-poly isometric zoning city for an atlas and deterministic seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, clusters, bridgeRepos, and optional similarityMatrix.
 * seed
 *     Hex string or numeric seed for deterministic layout, trees, and ambience.
 * kit
 *     Shared WorldKit instance providing renderer, builders, and callbacks.
 */
export function init(atlas, seed, kit) {
  dispose();
  // The host hands over the answers right after init; build once, with them,
  // at the end of this task. Any other call builds straight away.
  const job = { atlas, seed, kit, answers: null };
  pending = job;
  queueMicrotask(() => {
    if (pending === job) flushPending();
  });
}

/**
 * Build a waiting mount now, if one is queued.
 */
function flushPending() {
  if (!pending) return;
  const job = pending;
  pending = null;
  mount(job.atlas, job.seed, job.kit, job.answers);
}

/**
 * Take the five answers: districts become areas with plain-name signs and
 * buildings show start-here, activity and tidy marks. Rebuilds the city when
 * it is already up.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result.
 */
export function setAnswers(answers) {
  if (pending) {
    pending.answers = answers ?? null;
    return;
  }
  if (!state || state.answers === answers) return;
  const { atlas, seed, kit } = state.source;
  mount(atlas, seed, kit, answers ?? null);
}

/**
 * Build the city.
 *
 * Parameters
 * ----------
 * sourceAtlas
 *     AtlasData from the host.
 * seed
 *     Layout seed.
 * kit
 *     Shared WorldKit.
 * answers
 *     buildAnswers() result, or null.
 */
function mount(sourceAtlas, seed, kit, answers) {
  dispose();

  const atlas = zoneAtlasByArea(sourceAtlas, answers) ?? sourceAtlas;
  const renderer = kit.renderer;
  renderer.clearScene();
  renderer.scene.background = new THREE.Color(ZONING_STYLE.background);
  renderer.setBloomOptions(ZONING_STYLE.bloom);

  const rng = createRng(parseSeedInt(seed));

  const bridgeMap = new Map();
  for (const br of atlas?.bridgeRepos ?? []) {
    if (br?.repoName) {
      bridgeMap.set(br.repoName, br);
    }
  }

  // Scale hook: the whole profile's repo count picks hamlet ... metropolis.
  const tier = getTier(sourceAtlas);
  const layout = computeCityLayout(atlas, bridgeMap, rng, tier);
  const network = buildTransportNetwork(atlas, layout);
  const terrainHalf = layout.terrainHalf;

  // Growth slots: two per building (body, shutters), one per district, road and bridge.
  let slotCount = 1;
  for (const p of layout.nodePlacements) {
    p.growSlot = slotCount++;
    p.shutterSlot = slotCount++;
  }
  for (const d of layout.districts) d.growSlot = slotCount++;
  const routes = [...network.roadSegments, ...network.bridgeSpans];
  for (const r of routes) r.growSlot = slotCount++;
  const growth = createGrowthField(slotCount);
  const followGrowth = (group) => {
    group.traverse((o) => {
      if (!o.material || o.userData.growPatched) return;
      growth.patch(o.material, { lit: Boolean(o.userData.growLit) });
      if (o.castShadow) o.customDepthMaterial = growth.depthMaterial();
      o.userData.growPatched = true;
    });
  };

  const camDist = clamp(terrainHalf * 1.15, tier.walkCam[0], tier.walkCam[1]);
  const viewDir = viewDirection(tier);
  const isoOffset = new THREE.Vector3(camDist * 0.78, camDist * 0.72, camDist * 0.78);
  // Fit every district on screen, also on narrow phones.
  renderer.scene.fog = new THREE.Fog(ZONING_STYLE.fogColor, ZONING_STYLE.fogNear, ZONING_STYLE.fogFar);
  const prevMaxDistance = renderer.controls ? renderer.controls.maxDistance : null;
  const placeCamera = (dist) => {
    renderer.camera.position.set(viewDir.x * dist, 1.0 + viewDir.y * dist, viewDir.z * dist);
    renderer.scene.fog.near = Math.max(ZONING_STYLE.fogNear, dist + 8);
    renderer.scene.fog.far = Math.max(ZONING_STYLE.fogFar, dist + 95);
    if (renderer.controls) {
      // The land goes on: let people pull far back.
      renderer.controls.maxDistance = Math.max(prevMaxDistance ?? 85, 140, dist * 1.35);
      renderer.controls.target.set(0, 1.0, 0);
      renderer.controls.update();
    }
  };

  const hemi = new THREE.HemisphereLight(
    ZONING_STYLE.hemiSky,
    ZONING_STYLE.hemiGround,
    ZONING_STYLE.hemiIntensity,
  );
  renderer.scene.add(hemi);

  const sun = new THREE.DirectionalLight(
    ZONING_STYLE.sunColor,
    ZONING_STYLE.sunIntensity,
  );
  sun.position.set(terrainHalf * 0.95, terrainHalf * 1.45, terrainHalf * 0.85);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = terrainHalf * 5.2;
  const shadowBound = terrainHalf + 6;
  sun.shadow.camera.left = -shadowBound;
  sun.shadow.camera.right = shadowBound;
  sun.shadow.camera.top = shadowBound;
  sun.shadow.camera.bottom = -shadowBound;
  sun.shadow.bias = -0.0006;
  renderer.registerShadowLight(sun);
  renderer.scene.add(sun);

  const rim = new THREE.DirectionalLight(
    ZONING_STYLE.rimColor,
    ZONING_STYLE.rimIntensity,
  );
  rim.position.set(-terrainHalf, terrainHalf * 0.65, -terrainHalf * 0.85);
  renderer.scene.add(rim);

  const terrain = buildTerrainDiorama(terrainHalf);
  // The old slab hills drew 60 numbers here; keep drawing them so trees, cars
  // and clouds stay where they were.
  for (let i = 0; i < 60; i += 1) rng();
  const floorMesh = terrain.getObjectByName("walk-floor");
  renderer.scene.add(terrain);
  const land = createEndlessLand({ seed: profileSeed(sourceAtlas), cityHalf: terrainHalf, districts: layout.districts, routes });
  renderer.scene.add(land.group);
  layout.land = land;
  // Scale hook: fields and a stream round small places, ring road and suburbs round big ones.
  const outskirtsPlan = planOutskirts(tier, { half: layout.boundsHalf }, terrainHalf, profileSeed(sourceAtlas));
  layout.keepClear = outskirtsClearance(outskirtsPlan);
  const outskirts = buildOutskirts(outskirtsPlan, (x, z) => land.groundAt(x, z), terrainHalf, profileSeed(sourceAtlas));
  renderer.scene.add(outskirts);
  land.setClearAt(outskirts.userData.timeline?.clearAt);

  const infraCollector = createBatchCollector();
  populateDistrictGeometry(layout.districts, infraCollector, rng);
  populateRoadsGeometry(network.roadSegments, infraCollector);
  populateBridgesGeometry(network.bridgeSpans, infraCollector);

  const infraGroup = new THREE.Group();
  infraGroup.name = "zoning-infrastructure";
  const infraSolidGeo = safeMergeGeometries(infraCollector.solid);
  if (infraSolidGeo) {
    const mesh = new THREE.Mesh(
      infraSolidGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.84,
        metalness: 0.04,
        flatShading: true,
        // Push faces back a little so their outline edges never fight them for depth.
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    infraGroup.add(mesh);
  }
  const infraAccentGeo = safeMergeGeometries(infraCollector.accent);
  if (infraAccentGeo) {
    const mesh = new THREE.Mesh(
      infraAccentGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.34,
        metalness: 0.12,
        // Lane marks and crosswalks lie a few millimetres over curbs and pads: pull them forward.
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    mesh.receiveShadow = true;
    infraGroup.add(mesh);
  }
  const infraEdgesGeo = safeMergeGeometries(infraCollector.edges);
  if (infraEdgesGeo) {
    infraGroup.add(
      new THREE.LineSegments(
        infraEdgesGeo,
        new THREE.LineBasicMaterial({
          color: ZONING_STYLE.edgeColor,
          transparent: true,
          opacity: 0.28,
        }),
      ),
    );
  }
  renderer.scene.add(infraGroup);
  followGrowth(infraGroup);

  const { buildingGroup, glowGroup, nodeRecords, pickables, perRepoSlices, lod } = buildCityBuildings(
    layout.nodePlacements,
    kit,
    rng,
    parseSeedInt(seed),
    tier,
    layout.districts,
  );
  renderer.scene.add(buildingGroup);
  renderer.scene.add(glowGroup);
  followGrowth(buildingGroup);
  followGrowth(glowGroup);
  // The host's panels read the original nodes (their cluster ids), not the area copies.
  const sourceNodes = new Map((sourceAtlas?.nodes ?? []).map((n) => [n.repoName, n]));
  for (const rec of perRepoSlices) {
    rec.look = rec.node.look ?? null;
    rec.node = sourceNodes.get(rec.node.repoName) ?? rec.node;
  }

  const searchGroup = new THREE.Group();
  searchGroup.name = "zoning-search-overlay";
  searchGroup.visible = false;
  renderer.scene.add(searchGroup);

  const trees = buildCityTrees(layout, network, kit.builders.buildTree, rng);
  renderer.scene.add(trees);

  const signFit = [];
  // Scale hook: a metropolis names only its bigger districts, in bigger type.
  const labelRank = new Map(
    [...layout.districts].sort((a, b) => b.repoCount - a.repoCount).map((d, i) => [d.id, i]),
  );
  for (const d of layout.districts) {
    if (!districtLabelShown(tier, d.repoCount, labelRank.get(d.id))) continue;
    const { title, subtitle } = signText(d.cluster, d.repoCount);
    const sign = createDistrictSign(title, subtitle, {
      bg: d.isDormant ? ZONING_STYLE.labelDormantBg : ZONING_STYLE.labelBg,
      border: d.isDormant ? ZONING_STYLE.labelDormantBorder : ZONING_STYLE.labelBorder,
      title: d.isDormant ? ZONING_STYLE.labelDormantTitle : ZONING_STYLE.labelTitle,
      subtitle: d.isDormant ? ZONING_STYLE.labelDormantSubtitle : ZONING_STYLE.labelSubtitle,
    }, tier.labelFontPx);
    // Scale hook: the sign hangs below a pad corner, the front one (nearest the
    // camera) when it fits on screen, else the right or left one, so it never
    // covers the district's buildings.
    const hx = d.padWidth * 0.5;
    const hz = d.padDepth * 0.5;
    const top = d.elevation + d.maxBuildingHeight + 1.2;
    const anchors = [
      new THREE.Vector3(d.x + hx, d.elevation + 0.1, d.z + hz),
      new THREE.Vector3(d.x + hx, d.elevation + 0.1, d.z - hz),
      new THREE.Vector3(d.x - hx, d.elevation + 0.1, d.z + hz),
      // Last tries: above a back corner, higher than every building of the district.
      Object.assign(new THREE.Vector3(d.x - hx, top, d.z - hz), { above: true }),
      Object.assign(new THREE.Vector3(d.x + hx, top, d.z - hz), { above: true }),
      Object.assign(new THREE.Vector3(d.x - hx, top, d.z + hz), { above: true }),
    ];
    sign.position.copy(anchors[0]);
    if (sign.center) sign.center.set(0.5, -0.15);
    renderer.scene.add(sign);
    signFit.push({
      x: d.x,
      y: sign.position.y,
      z: d.z,
      halfTan: 0,
      widthPx: sign.userData.widthPx,
      sprite: sign,
      anchors,
      districtId: d.id,
      shownCount: d.repoCount,
      // The second line counts the repos standing in the year shown.
      relabel: (count) => {
        const line = sign.element?.lastElementChild;
        const text = signText(d.cluster, count).subtitle;
        if (line) line.textContent = text;
        sign.userData.subtitle = text;
      },
    });
  }
  // Scale hook: a hamlet names every house.
  const houseFit = [];
  if (tier.houseLabels) {
    const proxyOf = new Map(pickables.map((o) => [o.userData.repoName, o]));
    for (const p of layout.nodePlacements) {
      const n = p.node;
      const sub = [n.language, n.stars ? `★ ${n.stars}` : ""].filter(Boolean).join(" · ");
      const sign = createDistrictSign(n.repoName, sub, {
        bg: ZONING_STYLE.labelBg,
        border: ZONING_STYLE.labelBorder,
        title: ZONING_STYLE.labelTitle,
        subtitle: ZONING_STYLE.labelSubtitle,
      }, tier.houseFontPx);
      sign.position.set(p.x, (p.peakY ?? p.y + p.height) + 0.7, p.z);
      renderer.scene.add(sign);
      houseFit.push({ x: p.x, y: sign.position.y - 0.6, z: p.z, halfTan: 0, widthPx: sign.userData.widthPx, sprite: sign, proxy: proxyOf.get(n.repoName) });
    }
  }
  // Signs keep their size on screen; on phones step back until none is cut at the edge.
  // Until the visitor moves the camera, a resize or rotation re-frames the city.
  const cityR = cityRadius(layout.districts);
  let framedAspect = 0;
  let cameraTouched = false;
  const frameCity = () => {
    framedAspect = renderer.camera.aspect;
    const { aspect, fov } = renderer.camera;
    // Signs are fixed-size HTML; their width as a view angle depends on the screen height.
    const fit = [...signFit, ...houseFit];
    for (const entry of fit) entry.halfTan = signHalfTan(entry.widthPx, renderer.height, fov);
    // Scale hook: a metropolis on a phone would frame from beyond the haze; open closer instead.
    const want = Math.max(fitIsoDistance(cityR, aspect, fov) * tier.fitScale, signFitDistance(fit, viewDir, aspect, fov));
    placeCamera(Math.min(want, MAX_OPEN_DISTANCE));
    renderer.needsRender = true;
  };
  frameCity();
  land.fill(0, 0, 150);

  const vehicles = buildAmbientVehicles(network, rng);
  renderer.scene.add(vehicles.group);

  const pedestrians = buildAmbientPedestrians(layout.districts, rng);
  renderer.scene.add(pedestrians.group);

  // Scale hook: small places open with a low camera; keep clouds out of its way.
  const clouds = buildDriftingClouds(terrainHalf, rng, cloudBand(renderer.camera.position.y, tier));
  renderer.scene.add(clouds.group);

  // The city by year: timeline from creation and push dates, traffic from relations.
  let timeline = null;
  try {
    timeline = buildTimeline(sourceAtlas, [], null, answers ? { answers } : {});
  } catch {
    try {
      timeline = buildTimeline(sourceAtlas, [], null, { ...(answers ? { answers } : {}), referenceDate: new Date().toISOString() });
    } catch {
      timeline = null;
    }
  }
  let relations = null;
  try {
    relations = buildRelations(sourceAtlas, [], answers ? { answers } : {});
  } catch {
    relations = null;
  }
  const history = createCityHistory({
    scene: renderer.scene,
    renderer,
    field: growth,
    placements: layout.nodePlacements,
    districts: layout.districts,
    routes,
    signs: signFit,
    proxies: pickables,
    vehicles,
    pedestrians,
    timeline,
    relations,
    style: ZONING_STYLE,
  });
  if (requestedYear !== null) history.setYear(requestedYear, { snap: true });

  const followGroup = new THREE.Group();
  followGroup.name = "zoning-follow-path";
  renderer.scene.add(followGroup);

  const highlightGroup = new THREE.Group();
  highlightGroup.name = "zoning-highlight";
  renderer.scene.add(highlightGroup);

  let spawnX = 0;
  let spawnZ = 0;
  if (network.roadSegments.length > 0) {
    const first = network.roadSegments[0];
    spawnX = (first.startX + first.endX) * 0.5 + first.nx * 0.85;
    spawnZ = (first.startZ + first.endZ) * 0.5 + first.nz * 0.85;
  } else if (layout.districts.length > 0) {
    spawnX = layout.districts[0].x;
    spawnZ = layout.districts[0].z + layout.districts[0].padDepth * 0.5 + 1.3;
  }
  const spawnY = sampleGroundHeight(spawnX, spawnZ, layout, network.bridgeSpans);

  const character = kit.builders.buildCharacter("planner");
  character.position.set(spawnX, spawnY, spawnZ);
  character.rotation.y = Math.PI * 0.25;
  renderer.scene.add(character);

  const scooter = buildSurveyScooter();
  scooter.position.set(spawnX + 0.88, spawnY, spawnZ - 0.12);
  scooter.rotation.y = Math.PI * 0.25;
  renderer.scene.add(scooter);

  // Walk out into the country as far as you like.
  const walkBound = 2400;
  const controller = kit.createCharacterController(character, {
    mode: "isometric",
    cameraMode: "isometric",
    isoOffset,
    bounds: { minX: -walkBound, maxX: walkBound, minZ: -walkBound, maxZ: walkBound },
    speed: tier.walkSpeed,
  });
  if (typeof controller.setCameraMode === "function") {
    controller.setCameraMode("isometric");
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let scooterMountBlend = 0;
  let scooterClock = 0;

  /**
   * Convert a pointer event into normalized device coordinates.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointer event.
   *
   * Returns
   * -------
   * valid
   *     True when conversion succeeded.
   */
  const updatePointer = (event) => {
    const canvas = renderer.renderer?.domElement;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  };

  /**
   * Record pointer down coordinates to distinguish clicks from camera drags.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerdown event.
   */
  const onPointerDown = (event) => {
    pointerDownPos = { x: event.clientX, y: event.clientY };
    if (state) state.focusGoal = null;
  };

  /**
   * Release automatic follow framing once the user manually drags or zooms the camera.
   */
  const onControlsStart = () => {
    cameraTouched = true;
    if (state) {
      state.focusGoal = null;
      state.userOrbiting = true;
    }
  };

  /**
   * Send the planner riding toward a clicked ground spot. Buildings are picked
   * by the shared kit through pickables().
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerup event.
   */
  const onPointerUp = (event) => {
    const moved = Math.hypot(
      event.clientX - pointerDownPos.x,
      event.clientY - pointerDownPos.y,
    );
    if (moved > 6 || !updatePointer(event)) return;
    raycaster.setFromCamera(pointer, renderer.camera);
    const repoHits = raycaster.intersectObjects(pickables.filter((o) => o.visible), false);
    if (repoHits.length > 0) return;
    const groundTargets = floorMesh ? [floorMesh, infraGroup, land.mesh] : [infraGroup, land.mesh];
    const groundHits = raycaster.intersectObjects(groundTargets, true);
    if (groundHits.length > 0) {
      const pt = groundHits[0].point;
      if (state) state.userOrbiting = false;
      controller.walkTo(pt.x, pt.z);
      kit.notifyHintUsed("walk-click", { world: ZONING_STYLE.id });
    }
  };

  const canvas = renderer.renderer?.domElement;
  if (canvas) {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointerup", onPointerUp);
  }
  if (renderer.controls) {
    renderer.controls.addEventListener("start", onControlsStart);
  }

  state = {
    source: { atlas: sourceAtlas, seed, kit },
    answers,
    prevMaxDistance,
    land,
    highlightGroup,
    kit,
    controller,
    character,
    scooter,
    layout,
    tier,
    bridgeSpans: network.bridgeSpans,
    nodes: nodeRecords,
    clusterCount: layout.districts.length,
    buildingGroup,
    searchGroup,
    followGroup,
    pickables,
    perRepoSlices,
    growth,
    history,
    followGrowth,
    focusGoal: null,
    userOrbiting: true,
    onPointerDown,
    onPointerUp,
    onControlsStart,
  };

  const dayLook = {
    background: ZONING_STYLE.background,
    fogColor: ZONING_STYLE.fogColor,
    hemiColor: ZONING_STYLE.hemiSky,
    hemiGround: ZONING_STYLE.hemiGround,
    hemiIntensity: ZONING_STYLE.hemiIntensity,
    sunColor: ZONING_STYLE.sunColor,
    sunIntensity: ZONING_STYLE.sunIntensity,
    rimColor: ZONING_STYLE.rimColor,
    rimIntensity: ZONING_STYLE.rimIntensity,
  };
  // Life: day and night, lights, trains, boats, birds, fireworks (life/).
  const life = createCityLife({
    scene: renderer.scene,
    field: land.field,
    layout,
    network,
    relations,
    timeline,
    lights: { hemi, sun, rim },
    dayLook,
    nightLook: ZONING_STYLE.nightLook,
    buildingGroup,
    seed: profileSeed(sourceAtlas),
    reducedMotion: () => Boolean(renderer.reducedMotion),
  });
  state.life = life;
  // Rails, lamps, buses, boats and the land around follow the year too (growth/infra.js).
  state.infra = createInfraHook({ timeline, relations, layout, routes, life, land, parts: [outskirts.userData.timeline] });
  state.infra.apply(history.year(), { snap: true });
  const applyTheme = (dark) => {
    life.setTheme(dark);
    renderer.needsRender = true;
  };
  applyTheme(pageIsDark());
  state.stopThemeWatch = watchPageTheme(applyTheme);

  // Screen boxes of every district's buildings, refreshed when the camera moves.
  const districtBoxes = layout.districts.map((d) => {
    const hx = d.padWidth * 0.5;
    const hz = d.padDepth * 0.5;
    const pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [d.elevation, d.elevation + d.maxBuildingHeight]) pts.push(new THREE.Vector3(d.x + sx * hx * 0.9, y, d.z + sz * hz * 0.9));
    return pts;
  });
  let labelCamKey = "";
  const placeLabels = () => {
    const cam = renderer.camera;
    const key = `${cam.position.x.toFixed(2)},${cam.position.y.toFixed(2)},${cam.position.z.toFixed(2)},${cam.quaternion.x.toFixed(4)},${cam.quaternion.y.toFixed(4)},${renderer.width},${renderer.height}`;
    if (key === labelCamKey) return;
    labelCamKey = key;
    const W = renderer.width;
    const H = renderer.height;
    const toPx = (v) => {
      LABEL_NDC.copy(v).project(cam);
      return { x: ((LABEL_NDC.x + 1) / 2) * W, y: ((1 - LABEL_NDC.y) / 2) * H, visible: LABEL_NDC.z < 1 && LABEL_NDC.z > -1 };
    };
    const boxes = districtBoxes.map((pts) => convexHull(pts.map(toPx)));
    for (const e of signFit) {
      const el = e.sprite.element;
      if (!el || !e.anchors) continue;
      const fontPx = e.sprite.userData.fontPx ?? 15;
      const size = { w: e.widthPx, h: fontPx * 2.9 };
      const spots = e.anchors.map((a) => ({ ...toPx(a), above: Boolean(a.above) }));
      const i = pickLabelSpot(spots, size, boxes, { width: W, height: H, bottom: LABEL_BOTTOM_PX });
      if (i >= 0) {
        e.sprite.position.copy(e.anchors[i]);
        e.sprite.center?.set(0.5, e.anchors[i].above ? 1.15 : -0.15);
      }
      const shown = i >= 0 ? "" : "hidden";
      if (el.style.visibility !== shown) el.style.visibility = shown;
    }
  };

  renderer.setRenderCallback((dt) => {
    if (!state) return;
    if (state.focusGoal) cameraTouched = true;
    if (!cameraTouched && renderer.camera.aspect !== framedAspect) frameCity();
    const manualControl = controller.computeManualMove(renderer.camera);
    if (manualControl.active) {
      cameraTouched = true;
      state.userOrbiting = false;
      state.focusGoal = null;
    }

    const moveControls = state.userOrbiting || state.focusGoal ? null : renderer.controls;
    const step = controller.update(dt, renderer.camera, moveControls);
    const moving = Boolean(step?.moving);

    const groundY = sampleGroundHeight(
      character.position.x,
      character.position.z,
      layout,
      network.bridgeSpans,
    );

    if (dt > 0) {
      const targetBlend = moving ? 1 : 0;
      scooterMountBlend += (targetBlend - scooterMountBlend) * Math.min(1, dt * 8);
    }

    const deckLift = scooterMountBlend * 0.24;
    character.position.y = groundY + deckLift;

    const yaw = character.rotation.y;
    const sideX = Math.cos(yaw) * 0.88 * (1 - scooterMountBlend);
    const sideZ = -Math.sin(yaw) * 0.88 * (1 - scooterMountBlend);
    const scooterTargetX = character.position.x + sideX;
    const scooterTargetZ = character.position.z + sideZ;
    const scooterGroundY = sampleGroundHeight(
      scooterTargetX,
      scooterTargetZ,
      layout,
      network.bridgeSpans,
    );

    scooter.position.set(scooterTargetX, scooterGroundY, scooterTargetZ);
    const yawDiff = normalizeAngle(yaw - scooter.rotation.y);
    scooter.rotation.y += dt > 0 ? yawDiff * Math.min(1, dt * 10) : yawDiff;

    const parts = character.userData?.parts;
    if (parts && scooterMountBlend > 0.25) {
      const damp = 1 - scooterMountBlend * 0.85;
      parts.leftLeg.rotation.x *= damp;
      parts.rightLeg.rotation.x *= damp;
      parts.leftArm.rotation.x = -0.58 * scooterMountBlend;
      parts.rightArm.rotation.x = 0.08 * scooterMountBlend;
    }

    if (moving && dt > 0) {
      scooterClock += dt;
      for (const wheel of scooter.userData.wheels) {
        wheel.rotation.x += dt * 14;
      }
      scooter.userData.flag.rotation.y = Math.sin(scooterClock * 12) * 0.18;
    } else if (!moving) {
      scooter.userData.flag.rotation.y *= dt > 0 ? 1 - Math.min(1, dt * 6) : 0;
    }

    history.update(dt);
    state.infra?.update(dt);
    // Scale hook: house names follow their house on the timeline; far districts drop detail.
    for (const h of houseFit) if (h.proxy && h.sprite.visible !== h.proxy.visible) h.sprite.visible = h.proxy.visible;
    if (lod.update(renderer.camera)) renderer.needsRender = true;
    // While the timeline plays, labels fade so the buildings rising under them show.
    const fade = performance.now() - yearMovedAt < LABEL_FADE_MS ? "0.18" : "";
    for (const e of signFit) if (e.sprite.element && e.sprite.element.style.opacity !== fade) e.sprite.element.style.opacity = fade;
    for (const h of houseFit) if (h.sprite.element && h.sprite.element.style.opacity !== fade) h.sprite.element.style.opacity = fade;
    // Each area name takes the first spot that is on screen and covers no
    // district's buildings; with none, it hides rather than cover them.
    placeLabels();
    vehicles.update(dt);
    pedestrians.update(dt);
    clouds.update(dt);
    life.update(dt, renderer.controls?.target ?? character.position);
    land.update(
      renderer.controls?.target ?? character.position,
      renderer.camera,
      renderer.scene.fog,
      dt,
      renderer.scene.background,
    );

    if (state.focusGoal && renderer.controls && dt > 0) {
      const k = Math.min(1, dt * 4.5);
      renderer.controls.target.lerp(state.focusGoal.target, k);
      renderer.camera.position.lerp(state.focusGoal.camera, k);
      if (renderer.camera.position.distanceTo(state.focusGoal.camera) < 0.25) {
        state.focusGoal = null;
      }
    }
  });
  renderer.start();
}

/**
 * Show the city as it stood in one year: buildings rise from their repo's
 * start, cranes work on active repos, lights go out after the last push.
 *
 * Parameters
 * ----------
 * year
 *     Year on the timeline; null or out of range shows the latest year.
 */
export function setYear(year) {
  requestedYear = Number.isFinite(Number(year)) && year !== null ? Math.round(Number(year)) : null;
  if (!state?.history) return;
  const years = state.history.years();
  const shownBefore = state.history.year();
  state.history.setYear(requestedYear ?? years[years.length - 1]);
  if (shownBefore !== null && state.history.year() !== shownBefore) yearMovedAt = performance.now();
  state.life?.onYear(shownBefore, state.history.year());
  state.infra?.apply(state.history.year(), { snap: shownBefore !== null && state.history.year() < shownBefore - 1 });
  if (state.selected) state.history.select(state.selected);
}

/**
 * Buildings standing in the year shown, for the shared picking kit.
 *
 * Returns
 * -------
 * items
 *     [{ id, object3D, kind: "repo" }].
 */
export function pickables() {
  flushPending();
  if (!state) return [];
  const standing = (name) => (state.history ? state.history.exists(name) : true);
  return state.pickables
    .filter((o) => standing(o.userData.repoName))
    .map((o) => ({ id: o.userData.repoName, object3D: o, kind: "repo" }));
}

/**
 * Select a repo (the shared kit flies the camera): outline it and draw moving
 * links to related repos.
 *
 * Parameters
 * ----------
 * id
 *     Repo name, or null to clear.
 */
export function onSelect(id) {
  flushPending();
  if (!state) return;
  state.selected = id && state.nodes.has(id) ? id : null;
  highlightRepo(state.selected, { moveCamera: false });
  state.history?.select(state.selected);
}

/**
 * Hover a repo: outline it without moving the camera.
 *
 * Parameters
 * ----------
 * id
 *     Repo name, or null.
 */
export function onHover(id) {
  flushPending();
  if (!state || state.selected) return;
  highlightRepo(id && state.nodes.has(id) ? id : null, { moveCamera: false });
}

export default {
  init,
  dispose,
  setAnswers,
  setYear,
  pickables,
  onSelect,
  onHover,
  focusArea,
  highlightRepo,
  focusRepo,
  setSearchFilter,
  highlightFollowPath,
  getStats,
};

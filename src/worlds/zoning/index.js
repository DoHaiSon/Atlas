import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ZONING_STYLE } from "./style.js";
import { getZoningPbrTextures } from "./pbr-textures.js";
import { loadArchvizHdri } from "./metropolis/assets.js";
import { createEzForest } from "./forest/ez-forest.js";
import { createBustlingCityFabric } from "./city/bustling-fabric.js";
import { createLivingCityMotion } from "./city/living-motion.js";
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
import { WATER_LEVEL } from "./land/field.js";
import { createCityLife } from "./life/index.js";
import { createAmbient } from "./ambient/index.js";
import { createWeatherSystem } from "./ambient/weather.js";
import { createChristmasDecorations } from "./ambient/christmas.js";
import { createGrowthField, tagGrowth } from "./growth-field.js";
import { createCityHistory, moveMode } from "./history.js";
import { districtLinks } from "./roads/links.js";
import { bridgeDeckY, planRoutes } from "./roads/route.js";
import { populateBridges } from "./roads/bridge.js";
import { createRoadTips } from "./roads/tips.js";
import { addLaneGeometry, laneLook, planLanes } from "./roads/lanes.js";

/** Farthest opening camera: past it the land's haze (land/index.js viewRange) hides the city. */
const MAX_OPEN_DISTANCE = 215;
const LABEL_NDC = new THREE.Vector3();
const ORIGIN = new THREE.Vector3();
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
  cloudInView,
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
import { createResidents } from "./people/index.js";
import {
  addDataSigns,
  addStyledBuilding,
  applySkyGlass,
  detailLevel,
  beaconRepos,
  buildingSigns,
  createSignBoard,
  familyFor,
  buildingSize,
  variantFor,
} from "./buildings/index.js";

import { addServices, addZoneLot, districtGround, attachDistrictPanel, createViewTint, planServices, rushAt, rushCount, viewEntries, viewLegend, VIEW_IDS } from "./city/index.js";

let state = null;
let pending = null;
// Year picked on the timeline; null shows the latest year.
let requestedYear = null;
// Info view picked in the legend (city/); "none" keeps the city's own colours.
let requestedView = "none";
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
const CAR_EULER = new THREE.Euler(0, 0, 0, "YXZ");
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
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("tangent");
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const posAttr = geo.getAttribute("position");
  const normAttr = geo.getAttribute("normal");
  const count = posAttr.count;
  const uvScale = 0.45;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const nx = Math.abs(normAttr.getX(i));
    const ny = Math.abs(normAttr.getY(i));
    if (ny > 0.6) {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = z * uvScale;
    } else if (nx > 0.6) {
      uvs[i * 2] = z * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    } else {
      uvs[i * 2] = x * uvScale;
      uvs[i * 2 + 1] = y * uvScale;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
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
 * Construct a non-indexed leaf-card geometry preserving original UVs and outward normals.
 *
 * Parameters
 * ----------
 * sourceGeo
 *     Input BufferGeometry tagged as a leaf card.
 * colorInput
 *     Hex string, integer, or THREE.Color applied uniformly to vertices.
 * matrix
 *     Optional THREE.Matrix4 baked into vertex positions and normals.
 *
 * Returns
 * -------
 * geometry
 *     Normalized non-indexed BufferGeometry keeping [0, 1] UVs and outward-bent normals.
 */
function bakeLeafCardGeometry(sourceGeo, colorInput, matrix = null) {
  const geo = sourceGeo.index ? sourceGeo.toNonIndexed() : sourceGeo.clone();
  if (matrix) {
    geo.applyMatrix4(matrix);
  }
  geo.deleteAttribute("uv1");
  geo.deleteAttribute("tangent");
  if (!geo.getAttribute("normal")) {
    geo.computeVertexNormals();
  }
  const posAttr = geo.getAttribute("position");
  const count = posAttr.count;
  if (!geo.getAttribute("uv")) {
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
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
  const rawSize = buildingSize(node, familyFor(node.language), {
    isBridge,
    isDormant,
    jitterX: rng(),
    jitterZ: rng(),
  });
  // Elevate hero GitHub repo towers into the tallest skyline landmarks
  // while keeping dormant repos distinctly shorter than active ones
  const heroScale = isDormant ? 1.85 : 2.15;
  const height = +Math.min(24.5, rawSize.height * heroScale).toFixed(3);
  return {
    ...rawSize,
    height,
  };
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
    const cid = clusterById.has(node.clusterId) ? node.clusterId : -1;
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
      label: cid === -1 ? "Outskirts" : `District ${cid + 1}`,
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
      // Preserve start-here prominence above the taller hero skyline (cap at 24.5)
      const landmarkH = startHereHeight(s.height, ordinaryMax);
      s.height = +Math.min(24.5, Math.max(landmarkH, s.height * 1.15, ordinaryMax + 1.8)).toFixed(3);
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
 * District links from the relation edges and bridge repos of this city.
 *
 * Parameters
 * ----------
 * layout
 *     Layout with nodePlacements (node.repoName, districtId).
 * relations
 *     buildRelations() result, or null.
 * bridgeRepos
 *     Bridge repos in district ids.
 *
 * Returns
 * -------
 * links
 *     districtLinks() result.
 */
function cityLinks(layout, relations, bridgeRepos) {
  const districtOf = new Map(layout.nodePlacements.map((p) => [p.node.repoName, p.districtId]));
  let edges = [];
  try {
    edges = relations ? relations.edges(3) : [];
  } catch {
    edges = [];
  }
  return districtLinks(edges, districtOf, bridgeRepos ?? []);
}

/**
 * Roads and bridges only between districts the analysis links (roads/links.js).
 *
 * Parameters
 * ----------
 * layout
 *     Computed layout containing districts, terrainHalf, boundsHalf and tier.
 * links
 *     districtLinks() result.
 *
 * Returns
 * -------
 * network
 *     { roadSegments, bridgeSpans, laneSegments, links } (links: Map key -> link).
 *     Lanes (roads/lanes.js) are decoration only: not pickable, no traffic.
 */
function buildTransportNetwork(layout, links) {
  const ringHalf = layout.tier?.ringRoad ? Math.min(layout.terrainHalf - 1.6, layout.boundsHalf + 3.2) : null;
  const { roadSegments, bridgeSpans, unrouted } = planRoutes(layout.districts, links, { ringHalf });
  const laneSegments = planLanes(layout.districts, [...roadSegments, ...bridgeSpans]);
  const stats = { links: links.map((l) => l.key), roads: roadSegments.length, bridges: bridgeSpans.length, lanes: laneSegments.length, unrouted };
  return { roadSegments, bridgeSpans, laneSegments, links: new Map(links.map((l) => [l.key, l])), stats };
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
 * Blend two hex colors linearly using Three.js color math.
 *
 * Parameters
 * ----------
 * baseHex
 *     Starting hex color string.
 * targetHex
 *     Target hex color string to mix toward.
 * ratio
 *     Interpolation factor between 0 and 1.
 *
 * Returns
 * -------
 * color
 *     Blended hex color string.
 */
function mixHexColor(baseHex, targetHex, ratio) {
  return `#${new THREE.Color(baseHex).lerp(new THREE.Color(targetHex), ratio).getHexString()}`;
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
    const graniteCurb = d.isDormant ? mixHexColor(theme.curb, "#5c574f", 0.45) : theme.curb;
    const sidewalkColor = d.isDormant ? mixHexColor(theme.pad, "#9a9387", 0.35) : theme.pad;
    // Outer granite curb border grounding the city block
    batch.addBox(
      batch.solid,
      padWidth + 0.68,
      tops.curb + 0.04,
      padDepth + 0.68,
      x,
      (tops.curb - 0.04) * 0.5,
      z,
      graniteCurb,
      0,
      0,
      0,
      true,
    );

    // Architectural granite sidewalk apron resting flush on the curb
    batch.addBox(
      batch.solid,
      padWidth,
      0.06,
      padDepth,
      x,
      tops.pad - 0.03,
      z,
      sidewalkColor,
    );

    // Subtle stone coping frame outlining the inner plaza inlay
    const innerW = padWidth - 0.96;
    const innerD = padDepth - 0.96;
    const trimColor = mixHexColor(theme.inlay, graniteCurb, 0.42);
    batch.addBox(
      batch.solid,
      innerW + 0.22,
      0.012,
      innerD + 0.22,
      x,
      tops.inlay - 0.015,
      z,
      trimColor,
    );

    // Inner granite inlay retaining a subtle hint of the district zone color
    const inlayColor = mixHexColor(districtGround(d, theme.inlay), theme.inlay, 0.55);
    batch.addBox(
      batch.solid,
      innerW,
      0.018,
      innerD,
      x,
      tops.inlay - 0.009,
      z,
      // City hook: keep soft zone warmth without drifting back to bright white
      inlayColor,
    );

    // Landscaped corner planter beds framing each block
    if (archetype !== "museum" && padWidth > 4.5 && padDepth > 4.5) {
      const soilCol = d.isDormant ? "#5e6d57" : "#4b7f46";
      const shrubCol = d.isDormant ? "#6b7b63" : "#5e9754";
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          // Leave the front center-right corner lamp clear of tight overhang
          const cx = x + sx * (padWidth * 0.5 - 0.85);
          const cz = z + sz * (padDepth * 0.5 - 0.85);
          const hitsBuilding = (d.buildings ?? []).some(
            (b) => Math.abs(cx - b.x) < b.width * 0.5 + 0.55 && Math.abs(cz - b.z) < b.depth * 0.5 + 0.55,
          );
          if (hitsBuilding) continue;
          batch.addBox(batch.solid, 0.78, 0.14, 0.78, cx, tops.inlay + 0.06, cz, graniteCurb);
          batch.addBox(batch.solid, 0.62, 0.1, 0.62, cx, tops.inlay + 0.13, cz, soilCol);
          batch.addCylinder(batch.solid, 0.2, 0.26, 0.22, 6, cx, tops.inlay + 0.24, cz, shrubCol);
        }
      }
    }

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
 * Determine whether the origin (0, 0) is clear of district pads for a central plaza.
 *
 * Parameters
 * ----------
 * districts
 *     District layout descriptors.
 * clearance
 *     Radial half-box clearance required around the origin.
 *
 * Returns
 * -------
 * clear
 *     True when no district pad overlaps the central plaza footprint.
 */
function isOriginClearForPlaza(districts, clearance = 3.6) {
  if (!Array.isArray(districts) || districts.length === 0) return false;
  for (const d of districts) {
    if (
      Math.abs(d.x) < d.padWidth * 0.5 + clearance &&
      Math.abs(d.z) < d.padDepth * 0.5 + clearance
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Append a central civic roundabout plaza with stone ring, grass island, and fountain.
 *
 * Parameters
 * ----------
 * batch
 *     Shared geometry batch collector.
 */
function populateCentralPlaza(batch) {
  batch.setSlot?.(0, 0);
  // Outer granite curb ring
  batch.addCylinder(batch.solid, 3.45, 3.55, 0.06, 24, 0, 0.03, 0, ZONING_STYLE.districts.plaza.curb);
  // Granite walkway ring matching city sidewalks
  batch.addCylinder(batch.solid, 3.22, 3.26, 0.075, 24, 0, 0.038, 0, ZONING_STYLE.sidewalkColor);
  // Inner granite rim surrounding the manicured lawn
  batch.addCylinder(batch.solid, 2.38, 2.44, 0.11, 20, 0, 0.055, 0, ZONING_STYLE.districts.plaza.curb);
  // Manicured grass island
  batch.addCylinder(batch.solid, 2.22, 2.24, 0.125, 20, 0, 0.063, 0, "#5f8d4e");
  // Low carved stone fountain basin
  batch.addCylinder(batch.solid, 1.26, 1.35, 0.28, 16, 0, 0.2, 0, "#cbd4de");
  // Reflective blue water pool inside the basin
  batch.addCylinder(batch.accent, 1.08, 1.08, 0.16, 16, 0, 0.26, 0, ZONING_STYLE.waterColor);
  // Central stone fountain pedestal and overflow tier
  batch.addCylinder(batch.solid, 0.16, 0.25, 0.52, 10, 0, 0.44, 0, "#e5ebf2");
  batch.addCylinder(batch.solid, 0.54, 0.28, 0.12, 12, 0, 0.66, 0, "#d6dee8");
  batch.addCylinder(batch.accent, 0.44, 0.44, 0.05, 12, 0, 0.71, 0, "#7dd3fc");
  batch.addCone(batch.accent, 0.12, 0.34, 8, 0, 0.91, 0, "#bae6fd");

  // Cardinal ornamental shrubs and outer plaza benches
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2;
    const bx = Math.cos(angle) * 2.8;
    const bz = Math.sin(angle) * 2.8;
    batch.addBox(batch.solid, 0.64, 0.12, 0.24, bx, 0.14, bz, "#85583a", 0, -angle + Math.PI * 0.5);
    const sx = Math.cos(angle + Math.PI * 0.25) * 1.76;
    const sz = Math.sin(angle + Math.PI * 0.25) * 1.76;
    batch.addCylinder(batch.solid, 0.18, 0.24, 0.22, 6, sx, 0.22, sz, i % 2 === 0 ? "#4e8446" : "#6ea055");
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
    const lift = seg.lift ?? 0;

    batch.addBox(
      batch.solid,
      seg.width + 0.72,
      0.06,
      fullLen,
      mx,
      0.025 + lift,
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
      0.048 + lift,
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
      batch.addBox(batch.accent, 0.13, 0.015, 0.82, sx, 0.075 + lift, sz, ZONING_STYLE.stripeColor, 0, yaw, 0);
    }

    for (const endT of [0.06, 0.94]) {
      const cx = seg.startX + (seg.endX - seg.startX) * endT;
      const cz = seg.startZ + (seg.endZ - seg.startZ) * endT;
      for (let lane = -2; lane <= 2; lane += 1) {
        const px = cx + seg.nx * (lane * 0.38);
        const pz = cz + seg.nz * (lane * 0.38);
        batch.addBox(batch.accent, 0.18, 0.016, 0.5, px, 0.076 + lift, pz, ZONING_STYLE.stripeColor, 0, yaw, 0);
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
      detail: detailLevel(tier.id),
    });
    p.peakY = shape.peakY;
    p.floorStep = shape.floorStep;
    // City hook: a soft lot in the repo's zone colour (city/); big cities tint the pads only.
    if (!tier.lod) addZoneLot(col, p);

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

  const pbr = getZoningPbrTextures();
  const defaultSolidMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: pbr.facadeMap || null,
    normalMap: pbr.facadeNormal || null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr.facadeRoughness || pbr.roughnessMap || null,
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.95,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const defaultWinActiveMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    emissive: ZONING_STYLE.windowActiveEmissive,
    emissiveIntensity: 0.2,
    roughness: 0.08,
    metalness: 0.55,
    envMapIntensity: 1.85,
  });
  const defaultWinDormantMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.04,
  });
  const defaultAccentMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.28,
    metalness: 0.32,
    envMapIntensity: 1.35,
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
    if (ZONING_STYLE.edgeOpacity > 0) {
      const mergedEdges = mergeWithoutDispose(bucket.edges);
      if (mergedEdges) {
        target.add(new THREE.LineSegments(mergedEdges, defaultEdgeMat));
      }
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
  const mergedGlow = signMesh
    ? null
    : mergeWithoutDispose(
      globalGlow.map((g) => {
        const copy = g.clone();
        copy.deleteAttribute("uv");
        return copy;
      }),
    );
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
 * Return a copy of a tree palette tagged with a botanical species identifier.
 *
 * Parameters
 * ----------
 * palette
 *     Base tree palette with trunk, foliage, and foliageHighlight colors.
 * species
 *     One of "oak", "cypress", "pine", or "blossom".
 *
 * Returns
 * -------
 * taggedPalette
 *     Shallow palette copy containing the requested species field.
 */
function withSpecies(palette, species) {
  return { ...palette, species };
}

/**
 * Place architectural tree avenues, plaza groves, and hillside woods using leaf cards.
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
 * hasCentralPlaza
 *     True when a central civic roundabout plaza stands at the origin.
 *
 * Returns
 * -------
 * treeGroup
 *     Three.js Group containing merged trunks and leaf-card canopies (2 draw calls).
 */
function buildCityTrees(layout, network, buildTree, rng, hasCentralPlaza = false) {
  const { districts, nodePlacements, terrainHalf } = layout;
  const { roadSegments, bridgeSpans } = network;

  const isBlocked = (tx, tz, clearance = 1.25) => {
    if (hasCentralPlaza && Math.hypot(tx, tz) < 3.85) {
      return true;
    }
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
  const registerSpot = (tx, tz, scale, palette, minSpace = 1.85, y = 0) => {
    if (Math.abs(tx) > terrainHalf - 1.8 || Math.abs(tz) > terrainHalf - 1.8) return;
    for (const existing of treeSpots) {
      if (Math.hypot(tx - existing.x, tz - existing.z) < minSpace) return;
    }
    treeSpots.push({ x: tx, z: tz, scale, palette, y });
  };

  // Rhythmic symmetrical tree avenues framing roads
  roadSegments.forEach((seg, idx) => {
    const steps = Math.max(1, Math.floor(seg.length / 4.4));
    const isBlossomAve = idx % 4 === 1;
    const roadPalette = isBlossomAve
      ? withSpecies(ZONING_STYLE.blossomTreePalette, "blossom")
      : withSpecies(ZONING_STYLE.treePalettes[idx % ZONING_STYLE.treePalettes.length], "oak");
    for (let i = 1; i <= steps; i += 1) {
      const t = i / (steps + 1);
      for (const side of [-1, 1]) {
        const offset = seg.width * 0.5 + 1.85;
        const tx = seg.startX + (seg.endX - seg.startX) * t + seg.nx * side * offset;
        const tz = seg.startZ + (seg.endZ - seg.startZ) * t + seg.nz * side * offset;
        if (!isBlocked(tx, tz, 0.72)) {
          registerSpot(tx, tz, 0.84 + (i % 2) * 0.14 + rng() * 0.12, roadPalette, 2.15);
        }
      }
    }
  });

  // Framing corner cypress sentinels and boulevard edges around each district
  for (const d of districts) {
    const basePalette = d.isDormant
      ? ZONING_STYLE.dormantTreePalette
      : ZONING_STYLE.treePalettes[Math.floor(rng() * ZONING_STYLE.treePalettes.length)];
    const cornerSpecies = d.isDormant || d.archetype === "archive" ? "cypress" : "oak";
    const cornerOffsets = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    for (const [sx, sz] of cornerOffsets) {
      const tx = d.x + sx * (d.padWidth * 0.5 + 1.75);
      const tz = d.z + sz * (d.padDepth * 0.5 + 1.75);
      if (!isBlocked(tx, tz, 0.55)) {
        registerSpot(tx, tz, 0.85 + rng() * 0.25, withSpecies(basePalette, cornerSpecies), 2.0);
      }
    }

    // Rhythmic mid-side boulevard trees along longer district edges
    if (d.padWidth >= 9.5) {
      for (const sz of [-1, 1]) {
        const tx = d.x;
        const tz = d.z + sz * (d.padDepth * 0.5 + 1.75);
        if (!isBlocked(tx, tz, 0.55)) {
          registerSpot(tx, tz, 0.82 + rng() * 0.18, withSpecies(basePalette, "oak"), 2.1);
        }
      }
    }

    // Ornamental courtyard trees inside plazas and campuses
    if (d.archetype === "plaza" || d.archetype === "campus") {
      const innerSpecies = d.archetype === "plaza" ? "blossom" : "cypress";
      const innerPalette =
        d.archetype === "plaza"
          ? withSpecies(ZONING_STYLE.blossomTreePalette, innerSpecies)
          : withSpecies(basePalette, innerSpecies);
      const innerSpots = [
        [d.x - d.padWidth * 0.5 + 1.0, d.z - d.padDepth * 0.5 + 1.0],
        [d.x + d.padWidth * 0.5 - 1.0, d.z - d.padDepth * 0.5 + 1.0],
      ];
      for (const [ix, iz] of innerSpots) {
        const collidesBuilding = nodePlacements.some(
          (b) => Math.abs(ix - b.x) < b.width * 0.5 + 0.75 && Math.abs(iz - b.z) < b.depth * 0.5 + 0.75,
        );
        if (!collidesBuilding) {
          treeSpots.push({
            x: ix,
            z: iz,
            y: d.elevation,
            scale: 0.56 + rng() * 0.16,
            palette: innerPalette,
          });
        }
      }
    }
  }

  // Four symmetrical accent trees framing the central civic roundabout plaza
  if (hasCentralPlaza) {
    for (let i = 0; i < 4; i += 1) {
      const angle = i * Math.PI * 0.5 + Math.PI * 0.25;
      const tx = Math.cos(angle) * 4.35;
      const tz = Math.sin(angle) * 4.35;
      if (!isBlocked(tx, tz, 0.5)) {
        const pal =
          i % 2 === 0
            ? withSpecies(ZONING_STYLE.blossomTreePalette, "blossom")
            : withSpecies(ZONING_STYLE.treePalettes[0], "cypress");
        registerSpot(tx, tz, 0.78 + rng() * 0.16, pal, 2.0);
      }
    }
  }

  // Clustered hillside and park groves around the city edge (avoiding isolated trees)
  const groveCount = 7;
  for (let g = 0; g < groveCount; g += 1) {
    const baseAngle = (g / groveCount) * Math.PI * 2 + (rng() - 0.5) * 0.28;
    const baseDist = terrainHalf - 5.2 - rng() * 2.6;
    const gx = Math.cos(baseAngle) * baseDist;
    const gz = Math.sin(baseAngle) * baseDist;
    const groveSpecies = g % 3 === 0 ? "pine" : g % 3 === 1 ? "oak" : "cypress";
    const groveBase = ZONING_STYLE.treePalettes[g % ZONING_STYLE.treePalettes.length];
    const perGrove = 5;
    for (let k = 0; k < perGrove; k += 1) {
      const offAngle = (k / perGrove) * Math.PI * 2 + rng() * 0.55;
      const offR = k === 0 ? 0.3 : 1.8 + rng() * 2.4;
      const tx = gx + Math.cos(offAngle) * offR;
      const tz = gz + Math.sin(offAngle) * offR;
      if (!isBlocked(tx, tz, 0.95)) {
        const sp = k === perGrove - 1 && g % 2 === 0 ? "blossom" : groveSpecies;
        const pal =
          sp === "blossom"
            ? withSpecies(ZONING_STYLE.blossomTreePalette, "blossom")
            : withSpecies(groveBase, sp);
        registerSpot(tx, tz, 0.88 + rng() * 0.45, pal, 2.2);
      }
    }
  }

  const trunkGeos = [];
  const leafCardGeos = [];
  const canopyGeos = [];

  for (const spot of treeSpots.slice(0, 92)) {
    const tree = buildTree(spot.scale, spot.palette);
    tree.position.set(spot.x, spot.y, spot.z);
    tree.rotation.y = rng() * Math.PI * 2;
    tree.updateMatrixWorld(true);

    tree.traverse((child) => {
      if (!child.isMesh || !child.geometry || !child.material) return;
      if (child.userData?.isLeafCard) {
        leafCardGeos.push(bakeLeafCardGeometry(child.geometry, child.material.color, child.matrixWorld));
        return;
      }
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
  const pbr = getZoningPbrTextures();

  const mergedTrunks = safeMergeGeometries(trunkGeos);
  if (mergedTrunks) {
    const mesh = new THREE.Mesh(
      mergedTrunks,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        normalMap: pbr.barkNormal || null,
        normalScale: new THREE.Vector2(0.6, 0.6),
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const mergedLeafCards = safeMergeGeometries(leafCardGeos);
  if (mergedLeafCards) {
    const mesh = new THREE.Mesh(
      mergedLeafCards,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: pbr.leafCardMap || pbr.foliageMap || null,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        roughness: 0.72,
        flatShading: false,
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
        map: pbr.foliageMap || null,
        normalMap: pbr.foliageNormal || null,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughness: 0.78,
        flatShading: false,
      }),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  return group;
}

/**
 * Scatter instanced crossed grass-tuft quads with gentle wind sway in one draw call.
 *
 * Parameters
 * ----------
 * layout
 *     City layout containing districts and terrainHalf.
 * network
 *     Transport network containing roadSegments and bridgeSpans.
 * pbr
 *     Procedural PBR texture bundle from getZoningPbrTextures.
 * rng
 *     Deterministic random generator.
 * hasCentralPlaza
 *     True when a central civic roundabout plaza occupies the origin.
 *
 * Returns
 * -------
 * tufts
 *     Object with group, update(dt, reducedMotion), and count fields.
 */
function buildGrassTufts(layout, network, pbr, rng, hasCentralPlaza = false) {
  const group = new THREE.Group();
  group.name = "zoning-grass-tufts";
  if (!pbr?.grassTuftMap) {
    return { group, update: () => {}, count: 0 };
  }

  const { districts, terrainHalf } = layout;
  const { roadSegments, bridgeSpans } = network;

  const isTuftBlocked = (tx, tz) => {
    if (Math.abs(tx) > terrainHalf - 1.2 || Math.abs(tz) > terrainHalf - 1.2) return true;
    if (hasCentralPlaza && Math.hypot(tx, tz) < 3.55) return true;
    for (const d of districts) {
      if (
        Math.abs(tx - d.x) < d.padWidth * 0.5 + 0.5 &&
        Math.abs(tz - d.z) < d.padDepth * 0.5 + 0.5
      ) {
        return true;
      }
    }
    for (const seg of roadSegments) {
      const rx = tx - seg.startX;
      const rz = tz - seg.startZ;
      const proj = rx * seg.dirX + rz * seg.dirZ;
      if (proj < -0.5 || proj > seg.length + 0.5) continue;
      if (Math.abs(rx * seg.nx + rz * seg.nz) < seg.width * 0.5 + 0.72) return true;
    }
    for (const br of bridgeSpans) {
      const rx = tx - br.startX;
      const rz = tz - br.startZ;
      const proj = rx * br.dirX + rz * br.dirZ;
      if (proj < -0.8 || proj > br.length + 0.8) continue;
      if (Math.abs(rx * br.nx + rz * br.nz) < br.deckWidth * 0.5 + 1.4) return true;
    }
    return Boolean(layout.keepClear?.(tx, tz));
  };

  const candidates = [];
  const pushIfOpen = (tx, tz) => {
    if (candidates.length >= 120) return;
    if (!isTuftBlocked(tx, tz)) {
      candidates.push({
        x: tx,
        z: tz,
        yaw: rng() * Math.PI * 2,
        scaleX: 0.78 + rng() * 0.56,
        scaleY: 0.72 + rng() * 0.62,
        phase: rng() * Math.PI * 2,
      });
    }
  };

  // Ring of soft grass tufts around the central plaza stone apron
  if (hasCentralPlaza) {
    for (let i = 0; i < 16; i += 1) {
      const angle = (i / 16) * Math.PI * 2 + (rng() - 0.5) * 0.2;
      const dist = 3.7 + rng() * 0.95;
      pushIfOpen(Math.cos(angle) * dist, Math.sin(angle) * dist);
    }
  }

  // Tuft accents around district block corners and granite edges
  for (const d of districts) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = d.x + sx * (d.padWidth * 0.5 + 0.75 + rng() * 0.85);
        const cz = d.z + sz * (d.padDepth * 0.5 + 0.75 + rng() * 0.85);
        pushIfOpen(cx, cz);
      }
    }
  }

  // Fill remaining budget in nearby meadow clearings
  let attempts = 0;
  while (candidates.length < 120 && attempts < 520) {
    attempts += 1;
    const angle = rng() * Math.PI * 2;
    const dist = 5.0 + Math.sqrt(rng()) * Math.max(4, terrainHalf - 7.0);
    pushIfOpen(Math.cos(angle) * dist, Math.sin(angle) * dist);
  }

  if (candidates.length === 0) {
    return { group, update: () => {}, count: 0 };
  }

  // Build crossed vertical grass quad preserving [0, 1] UVs on both planes
  const q1 = new THREE.PlaneGeometry(0.58, 0.42).toNonIndexed();
  q1.translate(0, 0.21, 0);
  const q2 = new THREE.PlaneGeometry(0.58, 0.42).toNonIndexed();
  q2.rotateY(Math.PI * 0.5);
  q2.translate(0, 0.21, 0);
  const tuftGeo = mergeGeometries([q1, q2], false);
  q1.dispose();
  q2.dispose();
  if (!tuftGeo) {
    return { group, update: () => {}, count: 0 };
  }

  const tuftMat = new THREE.MeshStandardMaterial({
    map: pbr.grassTuftMap,
    alphaTest: 0.4,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0.0,
  });

  const mesh = new THREE.InstancedMesh(tuftGeo, tuftMat, candidates.length);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = false;

  const tints = ["#6d9751", "#7ea65c", "#5d8646", "#87ad63", "#4f7940"];
  candidates.forEach((c, i) => {
    REUSABLE_COLOR.set(tints[i % tints.length]);
    mesh.setColorAt(i, REUSABLE_COLOR);
  });
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  let elapsed = 0;
  const syncTufts = (time) => {
    for (let i = 0; i < candidates.length; i += 1) {
      const c = candidates[i];
      const swayX = Math.sin(time * 1.7 + c.phase) * 0.09;
      const swayZ = Math.cos(time * 1.3 + c.phase * 1.2) * 0.06;
      REUSABLE_EULER.set(swayX, c.yaw, swayZ);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_POS.set(c.x, 0, c.z);
      REUSABLE_SCALE.set(c.scaleX, c.scaleY, c.scaleX);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      mesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  syncTufts(0);
  group.add(mesh);

  const update = (dt, reducedMotion = false) => {
    if (reducedMotion || dt <= 0) return;
    elapsed += dt;
    syncTufts(elapsed);
  };

  return { group, update, count: candidates.length };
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
  // City hook: more cars at dawn and dusk, few at night (city/).
  let rush = 1;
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
    return { group, update: () => {}, setCounts: () => {}, setRush: () => {} };
  }

  // Lower sculpted sedan body with tapered hood and trunk silhouette.
  const bodyGeo = new THREE.BoxGeometry(0.54, 0.21, 1.12);
  const bodyPos = bodyGeo.attributes.position;
  for (let i = 0; i < bodyPos.count; i += 1) {
    if (bodyPos.getY(i) > 0) {
      const z = bodyPos.getZ(i);
      bodyPos.setX(i, bodyPos.getX(i) * 0.94);
      if (z > 0) bodyPos.setY(i, bodyPos.getY(i) - 0.025);
    }
  }
  bodyGeo.computeVertexNormals();
  const bodyMat = new THREE.MeshStandardMaterial({
    roughness: 0.28,
    metalness: 0.38,
    envMapIntensity: 1.25,
  });

  // Inset dark-tinted cabin greenhouse with raked windshield and rear glass.
  const cabinGeo = new THREE.BoxGeometry(0.44, 0.17, 0.56);
  const cabinPos = cabinGeo.attributes.position;
  for (let i = 0; i < cabinPos.count; i += 1) {
    if (cabinPos.getY(i) > 0) {
      cabinPos.setX(i, cabinPos.getX(i) * 0.84);
      const z = cabinPos.getZ(i);
      cabinPos.setZ(i, z > 0 ? z - 0.11 : z + 0.07);
    }
  }
  cabinGeo.translate(0, 0, -0.05);
  cabinGeo.computeVertexNormals();
  const cabinMat = new THREE.MeshStandardMaterial({
    color: "#1e293b",
    roughness: 0.1,
    metalness: 0.72,
    envMapIntensity: 1.65,
  });

  // Combined dark underbody sill and four cylindrical wheels in one draw call.
  const chassisParts = [];
  const sillGeo = new THREE.BoxGeometry(0.46, 0.08, 0.92);
  sillGeo.translate(0, 0.01, 0);
  chassisParts.push(sillGeo.toNonIndexed());
  sillGeo.dispose();
  for (const wx of [-0.26, 0.26]) {
    for (const wz of [-0.33, 0.33]) {
      const wheel = new THREE.CylinderGeometry(0.105, 0.105, 0.07, 8);
      wheel.rotateZ(Math.PI / 2);
      wheel.translate(wx, 0, wz);
      chassisParts.push(wheel.toNonIndexed());
      wheel.dispose();
    }
  }
  const wheelGeo = safeMergeGeometries(chassisParts);
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#1e293b", roughness: 0.88, metalness: 0.05 });

  const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, agents.length);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, agents.length);
  const chassis = new THREE.InstancedMesh(wheelGeo, wheelMat, agents.length);
  bodies.castShadow = true;
  cabins.castShadow = true;
  // Cars move every frame, a bounds check from the first frame would hide them at the screen edge.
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
      const baseY = r.kind === "bridge" ? bridgeDeckY(r, t) : 0.075 + (r.lift ?? 0);
      const slope =
        r.kind === "bridge"
          ? ((r.endY - r.startY) + 4 * (1 - 2 * t) * r.archPeak) / Math.max(1, r.length)
          : 0;
      const yaw = Math.atan2(r.dirX * a.dir, r.dirZ * a.dir);
      const pitch = -Math.atan(slope * a.dir);

      // Turn first, then tilt along the road (yaw before pitch).
      CAR_EULER.set(pitch, yaw, 0);
      REUSABLE_QUAT.setFromEuler(CAR_EULER);
      REUSABLE_SCALE.setScalar(a.rank < rushCount(counts[a.routeIndex], rush, perRoute) ? 1 : 0);

      REUSABLE_POS.set(px, baseY + 0.21, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      bodies.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(px, baseY + 0.37, pz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      cabins.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(px, baseY + 0.105, pz);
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

  const setRush = (k) => {
    rush = Number.isFinite(k) ? k : 1;
  };

  return { group, update, setCounts, setRush };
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
 * band
 *     [low, high] cloud heights.
 * view
 *     Opening camera ({ camera, target, fov, aspect }) or null; clouds that
 *     would sit in front of it move aside.
 *
 * Returns
 * -------
 * clouds
 *     Object containing group and update(dt) function respecting dt === 0.
 */
function buildDriftingClouds(terrainHalf, rng, band = [16.5, 23], view = null) {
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
    if (view) clearOpeningView(mesh.position, view, wrapHalf);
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
 * Move a cloud out of the opening camera's view (no random draws, so the
 * rest of the city stays the same): other places along its row, then the
 * mirrored row, else above the camera.
 *
 * Parameters
 * ----------
 * pos
 *     THREE.Vector3 cloud position, changed in place.
 * view
 *     { camera, target, fov, aspect }.
 * wrapHalf
 *     Drift wrap half-extent.
 */
function clearOpeningView(pos, view, wrapHalf) {
  // Also check where it drifts in the next few seconds.
  const blocked = (x, z) => [0, 6, 12].some((dx) => cloudInView(view, { x: x + dx, y: pos.y, z }));
  if (!blocked(pos.x, pos.z)) return;
  const wrap = (x) => ((((x + wrapHalf) % (2 * wrapHalf)) + 2 * wrapHalf) % (2 * wrapHalf)) - wrapHalf;
  for (const z of [pos.z, -pos.z]) {
    for (let k = 1; k <= 7; k += 1) {
      const x = wrap(pos.x + (k * wrapHalf) / 4);
      if (!blocked(x, z)) {
        pos.x = x;
        pos.z = z;
        return;
      }
    }
  }
  pos.y = view.camera.y + 6;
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

  if (ZONING_STYLE.edgeOpacity > 0) {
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

  if (ZONING_STYLE.edgeOpacity > 0) {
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

  if (state.kit.renderer.reducedMotion) {
    state.kit.renderer.camera.position.copy(cameraPos);
    if (state.kit.renderer.controls) {
      state.kit.renderer.controls.target.copy(target);
      state.kit.renderer.controls.update();
    }
    state.focusGoal = null;
  } else {
    state.focusGoal = { target, camera: cameraPos };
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
  const district = state.layout.districts.find(
    (d) => d.cluster?.areaId === areaId || (d.id === -1 && areaId === "outskirts") || `cluster-${d.id}` === areaId,
  );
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
    roads: state.roadStats ?? null,
    ambient: state.ambient?.stats() ?? null,
    forest: state.ezForest?.stats() ?? null,
    fabric: state.bustlingFabric?.stats() ?? null,
    motion: state.livingMotion?.stats() ?? null,
    weather: state.weather?.stats() ?? null,
    city: { view: state.view, services: (state.services ?? []).map((it) => it.kind) },
  };
}

/**
 * Remove zoning event listeners, cached geometries, and scene objects.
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
  // Materials go after the next scene's first frame, which reuses their shaders.
  const host = state.kit.renderer;
  const release = host.retireMaterial ? (m) => host.retireMaterial(m) : (m) => m.dispose();
  state.roadTips?.dispose();
  state.history?.dispose(release);
  state.life?.dispose(release);
  state.ambient?.dispose(release);
  state.ezForest?.dispose();
  state.livingMotion?.dispose();
  state.weather?.dispose();
  if (state.christmas?.group?.parent) {
    state.christmas.group.parent.remove(state.christmas.group);
  }
  state.christmas?.dispose?.();
  state.bustlingFabric?.dispose();
  state.land?.dispose(release);
  state.infra?.dispose();
  state.growth?.dispose(release);
  state.viewTint?.dispose();
  state.stopThemeWatch?.();
  state.unmountHdri?.();
  if (host.scene?.environment?.userData?.shared) {
    host.scene.environment = null;
  }
  if (host.scene?.background?.userData?.shared) {
    host.scene.background = null;
  }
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
  // Roads hook: relations decide which districts get a road (roads/).
  let relations = null;
  try {
    relations = buildRelations(sourceAtlas, [], answers ? { answers } : {});
  } catch {
    relations = null;
  }
  const network = buildTransportNetwork(layout, cityLinks(layout, relations, atlas?.bridgeRepos));
  const terrainHalf = layout.terrainHalf;

  // Growth slots: two per building (body, shutters), one per district, road and bridge.
  let slotCount = 1;
  for (const p of layout.nodePlacements) {
    p.growSlot = slotCount++;
    p.shutterSlot = slotCount++;
  }
  for (const d of layout.districts) d.growSlot = slotCount++;
  // Lanes last: life/ and cars index roads and bridges from the start.
  const routes = [...network.roadSegments, ...network.bridgeSpans, ...network.laneSegments];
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
  // Fit every district on screen, also on narrow phones.
  renderer.scene.fog = new THREE.Fog(ZONING_STYLE.fogColor, ZONING_STYLE.fogNear, ZONING_STYLE.fogFar);
  const prevMaxDistance = renderer.controls ? renderer.controls.maxDistance : null;
  const placeCamera = (dist, dir = viewDir) => {
    renderer.camera.position.set(dir.x * dist, 1.0 + dir.y * dist, dir.z * dist);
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
  const shadowBound = 68;
  sun.shadow.camera.left = -shadowBound;
  sun.shadow.camera.right = shadowBound;
  sun.shadow.camera.top = shadowBound;
  sun.shadow.camera.bottom = -shadowBound;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.035;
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
  renderer.scene.add(terrain);
  const flatCityHalf = Math.max(terrainHalf, Math.round(cityRadius(layout.districts) * 1.55) + 10);
  const land = createEndlessLand({ seed: profileSeed(sourceAtlas), cityHalf: flatCityHalf, districts: layout.districts, routes });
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
  const hasCentralPlaza = isOriginClearForPlaza(layout.districts);
  if (hasCentralPlaza) {
    populateCentralPlaza(infraCollector);
  }
  // City hook: parks, schools, water towers and depots where the data earns them (city/)
  const services = planServices(layout.districts, (x, z) => serviceBlocked(layout, network, x, z));
  addServices(infraCollector, services);
  const keepClearBefore = layout.keepClear;
  layout.keepClear = (x, z) =>
    Boolean(keepClearBefore?.(x, z)) ||
    (hasCentralPlaza && Math.hypot(x, z) < 3.6) ||
    services.some((it) => Math.hypot(it.x - x, it.z - z) < 2.3);
  // Legacy road and lane strips are disabled so they do not overlap the bustling city road grid
  // populateRoadsGeometry(network.roadSegments, infraCollector);
  // addLaneGeometry(network.laneSegments, infraCollector, laneLook(tier.id));
  populateBridges(network.bridgeSpans, infraCollector, ZONING_STYLE);

  const infraGroup = new THREE.Group();
  infraGroup.name = "zoning-infrastructure";
  const infraSolidGeo = safeMergeGeometries(infraCollector.solid);
  if (infraSolidGeo) {
    const mesh = new THREE.Mesh(
      infraSolidGeo,
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.48,
        metalness: 0.1,
        flatShading: false,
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
  if (ZONING_STYLE.edgeOpacity > 0) {
    const infraEdgesGeo = safeMergeGeometries(infraCollector.edges);
    if (infraEdgesGeo) {
      infraGroup.add(
        new THREE.LineSegments(
          infraEdgesGeo,
          new THREE.LineBasicMaterial({
            color: ZONING_STYLE.edgeColor,
            transparent: true,
            opacity: 0.12,
          }),
        ),
      );
    }
  } else {
    for (const geo of infraCollector.edges) geo.dispose();
  }
  renderer.scene.add(infraGroup);
  followGrowth(infraGroup);

  const visualSeed = (profileSeed(sourceAtlas) ^ parseSeedInt(seed)) >>> 0;
  const { buildingGroup, glowGroup, nodeRecords, pickables, perRepoSlices, lod } = buildCityBuildings(
    layout.nodePlacements,
    kit,
    rng,
    visualSeed,
    tier,
    layout.districts,
  );
  renderer.scene.add(buildingGroup);
  renderer.scene.add(glowGroup);
  followGrowth(buildingGroup);
  followGrowth(glowGroup);
  // City hook: info views recolour buildings through one texture (city/). The shader
  // change is added only once a view is picked, so the normal city costs nothing more.
  const viewTint = createViewTint(slotCount);
  const viewMats = [];
  buildingGroup.traverse((o) => {
    if (o.isMesh && o.material?.isMeshStandardMaterial && !o.userData.growLit) viewMats.push(o.material);
  });
  // Buildings hook: window glass catches the sky colours.
  const skyGlass = applySkyGlass(buildingGroup);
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

  const trees = buildCityTrees(layout, network, kit.builders.buildTree, rng, hasCentralPlaza);
  renderer.scene.add(trees);

  const grassTufts = buildGrassTufts(layout, network, getZoningPbrTextures(), rng, hasCentralPlaza);
  renderer.scene.add(grassTufts.group);

  const initialDark = pageIsDark();
  const signPillColors = (dark, dormant = false) => {
    if (dark) {
      return {
        bg: dormant ? "rgba(12, 18, 28, 0.72)" : "rgba(9, 14, 24, 0.84)",
        border: dormant ? "rgba(148, 163, 184, 0.16)" : "rgba(255, 255, 255, 0.14)",
        title: dormant ? "#cbd5e1" : "#f8fafc",
        subtitle: dormant ? "#94a3b8" : "#cbd5e1",
      };
    }
    return {
      bg: dormant ? "rgba(15, 23, 36, 0.62)" : "rgba(15, 23, 36, 0.74)",
      border: dormant ? "rgba(255, 255, 255, 0.14)" : "rgba(255, 255, 255, 0.18)",
      title: dormant ? "#e2e8f0" : "#f1f5f9",
      subtitle: dormant ? "#94a3b8" : "#cbd5e1",
    };
  };

  const signGroup = new THREE.Group();
  signGroup.name = "zoning-district-signs";
  renderer.scene.add(signGroup);
  const signFit = [];
  // Scale hook: a metropolis names only its bigger districts, in bigger type.
  const labelRank = new Map(
    [...layout.districts].sort((a, b) => b.repoCount - a.repoCount).map((d, i) => [d.id, i]),
  );
  for (const d of layout.districts) {
    if (!districtLabelShown(tier, d.repoCount, labelRank.get(d.id))) continue;
    const { title, subtitle } = signText(d.cluster, d.repoCount);
    const pill = signPillColors(initialDark, d.isDormant);
    const sign = createDistrictSign(title, subtitle, pill, tier.labelFontPx);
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
      Object.assign(new THREE.Vector3(d.x, top + 0.8, d.z), { above: true }),
    ];
    sign.position.copy(anchors[0]);
    if (sign.center) sign.center.set(0.5, -0.15);
    // City hook: tap a district sign to open Group Analysis without moving the camera
    const areaId = d.cluster?.areaId ?? (d.id === -1 ? "outskirts" : `cluster-${d.id}`);
    const subEl = attachDistrictPanel(
      sign.element,
      d.buildings.map((b) => b.node),
      atlas?.nodes ?? [],
      {
        onSelect: () => {
          kit?.selectArea?.(areaId);
        },
        onHover: (on) => kit?.hoverArea?.(on ? areaId : null),
      },
    );
    signGroup.add(sign);
    signFit.push({
      x: d.x,
      y: sign.position.y,
      z: d.z,
      halfTan: 0,
      widthPx: sign.userData.widthPx,
      sprite: sign,
      anchors,
      districtId: d.id,
      isDormant: d.isDormant,
      shownCount: d.repoCount,
      // The second line counts the repos standing in the year shown.
      relabel: (count) => {
        const line = subEl;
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
      const pill = signPillColors(initialDark, false);
      const sign = createDistrictSign(n.repoName, sub, pill, tier.houseFontPx);
      sign.position.set(p.x, (p.peakY ?? p.y + p.height) + 0.7, p.z);
      renderer.scene.add(sign);
      houseFit.push({ x: p.x, y: sign.position.y - 0.6, z: p.z, halfTan: 0, widthPx: sign.userData.widthPx, sprite: sign, proxy: proxyOf.get(n.repoName) });
    }
  }
  // Signs keep their size on screen, on phones step back until none is cut at the edge.
  // Until the visitor moves the camera, a resize or rotation re-frames the city.
  const cityR = cityRadius(layout.districts);
  const maxSkylineH = layout.districts.reduce((acc, d) => Math.max(acc, (d.elevation ?? 0) + (d.maxBuildingHeight ?? 0)), 0);
  const skylineBoost = maxSkylineH > 10 ? 1 + Math.min(0.08, (maxSkylineH - 10) * 0.004) : 1;
  let framedAspect = 0;
  let cameraTouched = false;
  const frameCity = () => {
    framedAspect = renderer.camera.aspect;
    const { aspect, fov } = renderer.camera;
    // Lower hero camera pitch on desktop landscape so the skyline rises against the twilight horizon.
    const dir = aspect >= 1.2
      ? new THREE.Vector3(viewDir.x, Math.min(viewDir.y, 0.36), viewDir.z).normalize()
      : viewDir;
    // Signs are fixed-size HTML, their width as a view angle depends on the screen height.
    const fit = [...signFit, ...houseFit];
    for (const entry of fit) entry.halfTan = signHalfTan(entry.widthPx, renderer.height, fov);
    // Frame the full panoramic city, hero skyline, Ferris wheel, metro, and surrounding forest.
    const fullCityR = tier.id === "hamlet" ? cityR * 1.65 : Math.max(cityR * 1.65, 56);
    const want = Math.max(fitIsoDistance(fullCityR, aspect, fov) * 1.12, signFitDistance(fit, dir, aspect, fov));
    placeCamera(Math.min(want, MAX_OPEN_DISTANCE), dir);
    renderer.needsRender = true;
  };
  frameCity();
  land.fill(0, 0, 145, 220);

  const districtPositions = layout.districts.map((d) => ({ x: d.x, z: d.z, r: Math.hypot(d.padWidth, d.padDepth) * 0.5 }));
  const buildingFootprints = layout.districts.map((d) => ({
    minX: d.x - d.padWidth * 0.5 - 1.2,
    maxX: d.x + d.padWidth * 0.5 + 1.2,
    minZ: d.z - d.padDepth * 0.5 - 1.2,
    maxZ: d.z + d.padDepth * 0.5 + 1.2,
  }));
  const heightAt = (x, z) => (land.heightAt ? land.heightAt(x, z) : 0);

  const worldSeed = visualSeed;
  const bustlingFabric = createBustlingCityFabric({
    districts: layout.districts,
    districtPositions,
    buildingFootprints,
    cityRadius: cityR,
    heightAt,
    sampleLand: (x, z) => land.field.sample(x, z),
    waterLevel: WATER_LEVEL,
    seed: worldSeed,
  });
  renderer.scene.add(bustlingFabric.group);

  const ezForest = createEzForest({
    districts: layout.districts,
    cityRadius: cityR,
    roadPolylines: bustlingFabric.roadPolylines,
    buildingFootprints,
    heightAt,
    waterLevel: WATER_LEVEL,
    seed: worldSeed,
    reducedMotion: Boolean(renderer.reducedMotion),
    clearAt: bustlingFabric.clearAt,
    onReady: () => {
      renderer.requestShadowUpdate?.();
      renderer.needsRender = true;
    },
  });
  renderer.scene.add(ezForest.group);

  const livingMotion = createLivingCityMotion({
    trafficLoops: bustlingFabric.trafficLoops,
    sidewalkPaths: bustlingFabric.sidewalkPaths,
    fountainPos: bustlingFabric.fountainPos,
    lampPositions: bustlingFabric.lampPositions,
    trafficLightPositions: bustlingFabric.trafficLightPositions ?? [],
    rooftopSpots: bustlingFabric.rooftopSpots ?? [],
    metroTrack: bustlingFabric.metroTrack ?? null,
    ferrisPos: bustlingFabric.ferrisPos ?? null,
    buildingBoxes: bustlingFabric.buildingBoxes ?? [],
    doorways: bustlingFabric.doorways ?? [],
    cityRadius: cityR,
    seed: worldSeed,
    reducedMotion: Boolean(renderer.reducedMotion),
  });
  renderer.scene.add(livingMotion.group);

  const weather = createWeatherSystem({
    seed: visualSeed,
    radius: 72,
    isNight: pageIsDark(),
    reducedMotion: Boolean(renderer.reducedMotion),
  });
  renderer.scene.add(weather.group);
  bustlingFabric.setWetness(weather.wetness);

  const christmas =
    weather.mode === "snow"
      ? createChristmasDecorations({
          lampPositions: bustlingFabric.lampPositions,
          fountainPos: bustlingFabric.fountainPos,
          districts: layout.districts,
          seed: visualSeed,
          isNight: pageIsDark(),
          reducedMotion: Boolean(renderer.reducedMotion),
        })
      : null;
  if (christmas) renderer.scene.add(christmas.group);

  const vehicles = buildAmbientVehicles(network, rng);
  renderer.scene.add(vehicles.group);

  // People hook: disable legacy block pedestrians so only livingMotion humans show.
  const pedestrians = createResidents(layout.districts, rng);
  pedestrians.group.visible = false;
  pedestrians.update(0);
  renderer.scene.add(pedestrians.group);

  // Scale hook: small places open with a low camera; keep clouds out of its way.
  const clouds = buildDriftingClouds(terrainHalf, rng, cloudBand(renderer.camera.position.y, tier), {
    camera: renderer.camera.position.clone(),
    target: renderer.controls?.target?.clone() ?? new THREE.Vector3(0, 1, 0),
    fov: renderer.camera.fov,
    aspect: renderer.camera.aspect,
  });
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
    reducedMotion: () => Boolean(renderer.reducedMotion),
  });
  if (requestedYear !== null) history.setYear(requestedYear, { snap: true });

  const followGroup = new THREE.Group();
  followGroup.name = "zoning-follow-path";
  renderer.scene.add(followGroup);

  const highlightGroup = new THREE.Group();
  highlightGroup.name = "zoning-highlight";
  renderer.scene.add(highlightGroup);

  /**
   * Stop a camera glide when the user starts a drag.
   */
  const onPointerDown = () => {
    if (state) state.focusGoal = null;
  };

  /**
   * Release automatic follow framing once the user manually drags or zooms the camera.
   */
  const onControlsStart = () => {
    cameraTouched = true;
    if (state) {
      state.cameraTouched = true;
      state.focusGoal = null;
    }
  };

  const canvas = renderer.renderer?.domElement;
  if (canvas) {
    canvas.addEventListener("pointerdown", onPointerDown);
  }
  if (renderer.controls) {
    renderer.controls.addEventListener("start", onControlsStart);
  }

  state = {
    source: { atlas: sourceAtlas, seed, kit },
    answers,
    prevMaxDistance,
    land,
    bustlingFabric,
    ezForest,
    livingMotion,
    weather,
    christmas,
    highlightGroup,
    kit,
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
    reducedMotion: () => Boolean(renderer.reducedMotion),
    followGrowth,
    viewTint,
    viewMats,
    services,
    view: "none",
    languageColor: kit.builders.getLanguageColor,
    focusGoal: null,
    cameraTouched: false,
    frameCity,
    onPointerDown,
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
  // Life: day and night, lights, buses, boats, birds, fireworks (life/).
  const life = createCityLife({
    scene: renderer.scene,
    field: land.field,
    layout,
    network,
    timeline,
    lights: { hemi, sun, rim },
    dayLook,
    nightLook: ZONING_STYLE.nightLook,
    buildingGroup,
    seed: profileSeed(sourceAtlas),
    reducedMotion: () => Boolean(renderer.reducedMotion),
  });
  state.life = life;
  state.roadStats = network.stats;
  // Roads hook: hover or tap a road to see why it links two districts.
  const repoNamesOf = new Map(layout.districts.map((d) => [d.id, d.buildings.map((b) => b.node.repoName)]));
  const districtStands = (id) => (repoNamesOf.get(id) ?? []).some((name) => history.exists(name));
  state.roadTips = createRoadTips({
    renderer,
    roads: network.roadSegments,
    bridges: network.bridgeSpans,
    links: network.links,
    nameOf: (id) => signText(layout.districtById.get(id)?.cluster ?? {}, 0).title,
    isShown: (r) => districtStands(r.fromId) && districtStands(r.toId),
    occluders: () => pickables,
  });
  // Ambient life: birds, balloons, kites, grazers, fish (ambient/).
  const ambient = createAmbient({
    scene: renderer.scene,
    field: land.field,
    layout,
    seed: profileSeed(sourceAtlas),
    night: () => life.night(),
    reducedMotion: () => Boolean(renderer.reducedMotion),
  });
  state.ambient = ambient;
  // Rails, lamps, buses, boats and the land around follow the year too (growth/infra.js).
  state.infra = createInfraHook({ timeline, layout, routes, life, land, parts: [outskirts.userData.timeline] });
  state.infra.apply(history.year(), { snap: true });
  let mounted = true;
  let hdriToken = 0;
  state.unmountHdri = () => {
    mounted = false;
    hdriToken += 1;
  };

  /**
   * Load and apply the Poly Haven HDRI environment and sky backdrop.
   *
   * Parameters
   * ----------
   * dark
   *     True for dusk lighting, false for daylight
   */
  const applyHdri = (dark) => {
    const token = ++hdriToken;
    const mode = dark ? "dusk" : "day";
    loadArchvizHdri(renderer.renderer, mode)
      .then((hdri) => {
        if (!hdri || !mounted || state?.land !== land || token !== hdriToken) return;
        renderer.scene.environment = hdri.envMap;
        renderer.scene.environmentIntensity = dark ? 0.52 : 1.05;
        if (dark) {
          renderer.scene.background = new THREE.Color(ZONING_STYLE.nightLook.background);
          if (land.sky) land.sky.visible = true;
        } else {
          renderer.scene.background = hdri.background;
          renderer.scene.backgroundBlurriness = 0.012;
          renderer.scene.backgroundIntensity = 1.0;
          if (land.sky) land.sky.visible = false;
        }
        renderer.requestShadowUpdate?.();
        renderer.needsRender = true;
      })
      .catch(() => {});
  };

  /**
   * Synchronize dark-glass sign pill colors with the active page theme.
   *
   * Parameters
   * ----------
   * dark
   *     True when dark theme is active
   */
  const applySignTheme = (dark) => {
    for (const entry of [...signFit, ...houseFit]) {
      const el = entry.sprite?.element;
      if (!el?.style) continue;
      const pill = signPillColors(dark, Boolean(entry.isDormant));
      el.style.background = pill.bg;
      el.style.borderColor = pill.border;
      if (el.children?.[0]?.style) el.children[0].style.color = pill.title;
      if (el.children?.[1]?.style) el.children[1].style.color = pill.subtitle;
    }
  };

  const applyTheme = (dark) => {
    life.setTheme(dark);
    bustlingFabric.setNight(dark);
    livingMotion.setNight(dark);
    weather.setNight(dark);
    state?.christmas?.setNight?.(dark);
    renderer.setEnvironmentIntensity?.(dark ? 0.52 : 1.05);
    renderer.setBloomOptions?.(
      dark
        ? { strength: 0.26, threshold: 0.90, radius: 0.38 }
        : { strength: 0.14, threshold: 0.98, radius: 0.30 },
    );
    if (dark && land.sky) land.sky.visible = true;
    applySignTheme(dark);
    applyHdri(dark);
    renderer.needsRender = true;
  };
  applyTheme(initialDark);
  renderer.requestShadowUpdate?.();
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
      let i = pickLabelSpot(spots, size, boxes, { width: W, height: H, bottom: LABEL_BOTTOM_PX });
      if (i < 0) {
        const lastIdx = spots.length - 1;
        if (lastIdx >= 0 && spots[lastIdx]?.visible !== false) {
          i = lastIdx;
        } else {
          i = spots.findIndex((s) => s && s.visible !== false);
        }
      }
      if (i >= 0) {
        e.sprite.position.copy(e.anchors[i]);
        e.sprite.center?.set(0.5, e.anchors[i].above ? 1.15 : -0.15);
      }
      const shown = i >= 0 ? "" : "hidden";
      if (el.style.visibility !== shown) el.style.visibility = shown;
    }
  };

    let lastGrowth = -1;
    let lastShadowGrowth = -1;
    let smoothGrowth = -1;
    let simElapsed = 0;
    renderer.setRenderCallback((dt) => {
    if (!state) return;
    const reduced = Boolean(renderer.reducedMotion);
    simElapsed += dt;
    if (!state.cameraTouched) cameraTouched = false;
    if (state.focusGoal) {
      cameraTouched = true;
      state.cameraTouched = true;
    }
    if (!cameraTouched && renderer.camera.aspect !== framedAspect) frameCity();

    history.update(dt);
    state.infra?.update(dt);
    const months = state.history?.months?.() ?? [];
    const curYear = state.history?.year?.();
    const targetGrowth = months.length > 1 && Number.isFinite(curYear)
      ? Math.max(0, Math.min(1, (curYear - months[0]) / (months[months.length - 1] - months[0])))
      : Number(life.stats?.()?.landGrowth ?? 1);
    if (smoothGrowth < 0) smoothGrowth = targetGrowth;
    else smoothGrowth += (targetGrowth - smoothGrowth) * (1 - Math.exp(-Math.min(0.1, dt) * 8.0));
    if (Math.abs(smoothGrowth - lastGrowth) > 0.0005) {
      lastGrowth = smoothGrowth;
      const hasCity = smoothGrowth > 0.05;
      infraGroup.visible = hasCity;
      buildingGroup.visible = hasCity;
      glowGroup.visible = hasCity;
      outskirts.visible = hasCity;
      signGroup.visible = smoothGrowth > 0.08;
      bustlingFabric.setGrowth(smoothGrowth);
      ezForest.setGrowth(smoothGrowth);
      livingMotion.setGrowth(smoothGrowth);
      christmas?.setGrowth?.(smoothGrowth);
      const crossedFloor =
        lastShadowGrowth >= 0 &&
        ((lastShadowGrowth <= 0.05 && hasCity) || (lastShadowGrowth > 0.05 && !hasCity));
      if (lastShadowGrowth < 0 || crossedFloor || Math.abs(smoothGrowth - lastShadowGrowth) > 0.04) {
        lastShadowGrowth = smoothGrowth;
        renderer.requestShadowUpdate?.();
      }
    }
    bustlingFabric.update?.(dt, simElapsed);
    ezForest.update(dt, simElapsed, reduced, weather.windStrength);
    livingMotion.update(dt, simElapsed, reduced);
    weather.update(dt, simElapsed, reduced);
    christmas?.update?.(dt, simElapsed, reduced);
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
    vehicles.setRush(rushAt(life.phase()));
    vehicles.update(0);
    pedestrians.update(0);
    clouds.update(dt * 4);
    grassTufts.update(dt, Boolean(renderer.reducedMotion));
    life.update(dt, renderer.controls?.target ?? ORIGIN);
    ambient.update(dt, renderer.controls?.target ?? ORIGIN);
    skyGlass.update(renderer.scene);
    land.update(
      renderer.controls?.target ?? ORIGIN,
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
  applyView(requestedView);
  // Compile the new glass and figure shaders while the loader still shows.
  renderer.renderer?.compileAsync?.(renderer.scene, renderer.camera)?.catch?.(() => {});
  renderer.start();
}

/**
 * Whether a service may stand at (x, z): clear of roads, bridges, lanes, districts and the outskirts.
 */
function serviceBlocked(layout, network, x, z) {
  for (const d of layout.districts) {
    if (Math.abs(x - d.x) < d.padWidth * 0.5 + 1.6 && Math.abs(z - d.z) < d.padDepth * 0.5 + 1.6) return true;
  }
  for (const seg of [...network.roadSegments, ...network.bridgeSpans, ...(network.laneSegments ?? [])]) {
    const rx = x - seg.startX;
    const rz = z - seg.startZ;
    const proj = rx * seg.dirX + rz * seg.dirZ;
    if (proj < -1.6 || proj > seg.length + 1.6) continue;
    if (Math.abs(rx * seg.nx + rz * seg.nz) < (seg.width ?? seg.deckWidth ?? 2) * 0.5 + 1.9) return true;
  }
  return Boolean(layout.keepClear?.(x, z));
}

function applyView(view) {
  if (!state?.viewTint) return;
  state.view = view;
  if (view !== "none") for (const m of state.viewMats) state.viewTint.patch(m);
  if (view === "none") state.viewTint.clear();
  else state.viewTint.paint(viewEntries(view, state.layout.nodePlacements, state.languageColor));
  state.kit.renderer.needsRender = true;
}

/**
 * Recolour buildings by one kind of data, like a city builder's info views.
 *
 * Parameters
 * ----------
 * view
 *     "none", "zones", "activity", "stars", "issues", "age" or "language".
 */
export function setView(view) {
  requestedView = VIEW_IDS.includes(view) ? view : "none";
  flushPending();
  applyView(requestedView);
}

/**
 * Legend rows for an info view of the city shown.
 *
 * Parameters
 * ----------
 * view
 *     View id.
 *
 * Returns
 * -------
 * rows
 *     Array of { color, key } or { color, text }.
 */
export function viewLegendRows(view) {
  flushPending();
  if (!state) return [];
  return viewLegend(view, state.layout.nodePlacements.map((p) => p.node), state.languageColor);
}

/** Info view shown now. */
export function currentView() {
  return requestedView;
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
  // A month is a fraction of a year (semantic/months.js); a whole year is its December.
  requestedYear = Number.isFinite(Number(year)) && year !== null ? Number(year) : null;
  if (!state?.history) return;
  const times = state.history.months();
  const shownBefore = state.history.year();
  state.history.setYear(requestedYear ?? times[times.length - 1]);
  const shown = state.history.year();
  if (shownBefore !== null && shown !== shownBefore) yearMovedAt = performance.now();
  state.life?.onYear(shownBefore, shown);
  const mode = moveMode(shownBefore, shown, Boolean(state.reducedMotion?.()));
  state.infra?.apply(shown, { snap: mode === "snap" && shownBefore !== null, settle: mode === "settle" });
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

/**
 * Reset the camera back to the default framed hero view of the city.
 */
export function resetView() {
  if (!state) return;
  state.cameraTouched = false;
  state.focusGoal = null;
  state.frameCity?.();
  if (state.kit?.renderer) {
    state.kit.renderer.needsRender = true;
  }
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
  resetView,
  setSearchFilter,
  highlightFollowPath,
  getStats,
  setView,
  viewLegendRows,
  currentView,
};

/**
 * Archipelago layout solver and architectural harbor quay builder for the
 * Metropolis zoning world. Arranges repository clusters into chamfered
 * urban headlands separated by navigable water channels and builds their
 * layered concrete seawall, granite coping, stone promenade, asphalt
 * boulevard ring, planted park beds, and dark timber boardwalk piers in
 * minimal merged draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { zoneAtlasByArea } from "../answer-look.js";
import { getArchvizTextures } from "./assets.js";

const CONTOUR_SEGMENTS = 48;
const FOOTING_BOT_Y = -1.4;
const FOOTING_TOP_Y = -0.16;
const SEAWALL_TOP_Y = 0.56;
const PROMENADE_TOP_Y = 0.58;
const BOULEVARD_TOP_Y = 0.61;
const DECK_Y = 0.62;
const COPING_TOP_Y = 0.64;
const LAWN_TOP_Y = 0.68;
const LAWN_Y = DECK_Y;
const TERRACE_Y = DECK_Y;
const QUAY_TOP_Y = PROMENADE_TOP_Y;

const FOOTING_SCALE = 1.055;
const COPING_OUTER_SCALE = 1.022;
const COPING_INNER_SCALE = 0.968;
const PROMENADE_SCALE = 0.985;
const LAWN_BED_OUTER_SCALE = 0.935;
const LAWN_BED_INNER_SCALE = 0.855;
const BOULEVARD_OUTER_SCALE = 0.835;
const BOULEVARD_INNER_SCALE = 0.705;
const INNER_DECK_SCALE = 0.695;
const BUILDING_PACK_SCALE = 0.665;
const MAX_CONTOUR_FACTOR = 1.12;

const PIER_LENGTH = 3.4;
const PIER_WIDTH = 1.02;
const PIER_DECK_Y = 0.52;
const PIER_PILE_BOT_Y = -1.5;
const PLAZA_MIN_RADIUS = 7.6;

const CYLINDER_TYPES = new Set([
  "library",
  "sdk-wrapper",
  "plugin",
  "api-backend",
  "browser-extension",
  "editor-extension",
  "monorepo",
]);

const PAVILION_TYPES = new Set([
  "paper-code",
  "official-impl",
  "learning-impl",
  "notebook-experiments",
  "course-materials",
  "book-or-notes",
  "awesome-list",
  "profile-readme",
  "dataset",
]);

/**
 * Clamp a numeric value into an inclusive range.
 *
 * Parameters
 * ----------
 * value
 *     Input number.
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
 * Deterministic seeded PRNG (mulberry32).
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
function makeRng(seed) {
  let state = (Number(seed) || 42) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stable integer hash from a string for deterministic per-item variation.
 *
 * Parameters
 * ----------
 * text
 *     Source string.
 *
 * Returns
 * -------
 * hash
 *     Unsigned 32-bit integer hash.
 */
function hashString(text) {
  let h = 2166136261;
  const s = String(text ?? "");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Determine archipelago tier id from total repository count.
 *
 * Parameters
 * ----------
 * count
 *     Total number of repository nodes.
 *
 * Returns
 * -------
 * tier
 *     One of "hamlet", "town", "city", or "metropolis".
 */
function resolveTier(count) {
  if (count <= 8) return "hamlet";
  if (count <= 40) return "town";
  if (count <= 140) return "city";
  return "metropolis";
}

/**
 * Compute importance score for sorting repositories inside an island.
 *
 * Parameters
 * ----------
 * node
 *     Atlas repository node.
 *
 * Returns
 * -------
 * score
 *     Non-negative numeric importance combining stars, size metric, and commits.
 */
function repoImportance(node) {
  const stars = Math.max(0, Number(node?.stars) || 0);
  const sizeMetric = Math.max(0, Number(node?.sizeMetric ?? node?.size ?? 0) || 0);
  const commitCount = Math.max(0, Number(node?.commitCount ?? node?.commits ?? 0) || 0);
  return Math.log1p(stars) * 2.2 + Math.log1p(sizeMetric) * 1.1 + Math.log1p(commitCount) * 0.8 + stars * 0.002;
}

/**
 * Assign an architectural building typology for a repository node.
 *
 * Parameters
 * ----------
 * node
 *     Atlas repository node.
 * rank
 *     Importance rank within the island (0 is highest).
 * repoCount
 *     Total repositories placed on the island.
 * isFlagship
 *     Whether this repository is the island flagship landmark.
 * isFork
 *     Whether this repository is a fork.
 *
 * Returns
 * -------
 * typology
 *     One of "villa", "supertall", "cylinder", "pavilion", or "heritage".
 */
function assignTypology(node, rank, repoCount, isFlagship, isFork) {
  if (isFork) return "villa";
  const stars = Math.max(0, Number(node?.stars) || 0);
  const sizeMetric = Math.max(0, Number(node?.sizeMetric ?? node?.size ?? 0) || 0);
  if (isFlagship || stars >= 500 || sizeMetric >= 80 || (rank === 0 && repoCount >= 3)) {
    return "supertall";
  }
  const typeId = String(node?.typeId ?? "").toLowerCase();
  if (CYLINDER_TYPES.has(typeId)) return "cylinder";
  if (PAVILION_TYPES.has(typeId)) return "pavilion";
  return "heritage";
}

/**
 * Compute base footprint and height for a lot from typology and importance.
 *
 * Parameters
 * ----------
 * typology
 *     Assigned architectural typology.
 * importance
 *     Repository importance score.
 * maxImportance
 *     Highest importance score on the island.
 * isFlagship
 *     Whether this repository is the flagship landmark.
 * rng
 *     Seeded random generator.
 *
 * Returns
 * -------
 * dims
 *     Object with width, depth, and height.
 */
function computeLotDimensions(typology, importance, maxImportance, isFlagship, rng) {
  const norm = maxImportance > 0 ? clamp(importance / maxImportance, 0, 1) : 0.35;
  const jitter = 0.92 + rng() * 0.16;

  if (typology === "villa") {
    return {
      width: 1.45 * jitter,
      depth: 1.25 * jitter,
      height: 1.65 + norm * 1.35,
    };
  }
  if (typology === "supertall") {
    const bonus = isFlagship ? 1.8 : 0;
    return {
      width: (1.75 + norm * 0.7) * jitter,
      depth: (1.65 + norm * 0.65) * jitter,
      height: 6.2 + norm * 7.2 + bonus,
    };
  }
  if (typology === "cylinder") {
    const d = (1.55 + norm * 0.55) * jitter;
    return {
      width: d,
      depth: d,
      height: 3.3 + norm * 4.1,
    };
  }
  if (typology === "pavilion") {
    return {
      width: (1.75 + norm * 0.5) * jitter,
      depth: (1.45 + norm * 0.4) * jitter,
      height: 1.9 + norm * 2.1,
    };
  }
  return {
    width: (1.4 + norm * 0.45) * jitter,
    depth: (1.3 + norm * 0.4) * jitter,
    height: 2.3 + norm * 3.0,
  };
}

/**
 * Generate a chamfered architectural harbor quay contour around the origin.
 *
 * Produces straight quay walls along primary faces with crisp 45-degree
 * chamfered corners so headlands read as engineered urban waterfronts while
 * remaining radially indexed for fast contour lookups.
 *
 * Parameters
 * ----------
 * radius
 *     Nominal island radius.
 * rng
 *     Seeded random generator.
 * segments
 *     Number of uniform polar contour samples.
 *
 * Returns
 * -------
 * contour
 *     Array of [x, z] local coordinate pairs ordered counter-clockwise.
 */
function generateContour(radius, rng, segments = CONTOUR_SEGMENTS) {
  const aspect = 1.0 + (rng() * 0.24 - 0.04);
  const rotation = (Math.floor(rng() * 12) * Math.PI) / 12 + (rng() - 0.5) * 0.08;
  const cosRot = Math.cos(-rotation);
  const sinRot = Math.sin(-rotation);

  const base = radius * 0.94;
  const hx = Math.min(radius * 1.06, base * Math.sqrt(aspect));
  const hz = Math.min(radius * 1.06, base / Math.sqrt(aspect));
  const chamfer = Math.min(hx, hz) * (0.28 + rng() * 0.14);
  const diagLimit = hx + hz - chamfer;
  const maxR = radius * (MAX_CONTOUR_FACTOR - 0.02);

  const points = [];
  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    const dx = Math.cos(theta);
    const dz = Math.sin(theta);

    // Transform unit ray into the chamfered quay's local orthogonal frame
    const ux = dx * cosRot - dz * sinRot;
    const uz = dx * sinRot + dz * cosRot;
    const ax = Math.abs(ux);
    const az = Math.abs(uz);

    const tx = ax > 1e-6 ? hx / ax : Infinity;
    const tz = az > 1e-6 ? hz / az : Infinity;
    const tc = ax + az > 1e-6 ? diagLimit / (ax + az) : Infinity;
    const r = clamp(Math.min(tx, tz, tc), radius * 0.72, maxR);
    points.push([dx * r, dz * r]);
  }
  return points;
}

/**
 * Interpolate an island contour radius at an arbitrary polar angle.
 *
 * Parameters
 * ----------
 * contour
 *     Array of [x, z] local contour points.
 * angle
 *     Angle in radians around local origin.
 *
 * Returns
 * -------
 * radius
 *     Interpolated shoreline distance from local origin.
 */
function contourRadiusAt(contour, angle) {
  const n = contour.length;
  if (n === 0) return 0;
  let a = angle % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  const f = (a / (Math.PI * 2)) * n;
  const i0 = Math.floor(f) % n;
  const i1 = (i0 + 1) % n;
  const t = f - Math.floor(f);
  const r0 = Math.hypot(contour[i0][0], contour[i0][1]);
  const r1 = Math.hypot(contour[i1][0], contour[i1][1]);
  return r0 + (r1 - r0) * t;
}

/**
 * Build a readable island title and subtitle from cluster metadata.
 *
 * Parameters
 * ----------
 * cluster
 *     Cluster record or null for synthetic groups.
 * repoCount
 *     Number of repositories on this island.
 * isForks
 *     Whether this is the dedicated forks islet.
 *
 * Returns
 * -------
 * labels
 *     Object containing id, name, and subtitle.
 */
function islandLabels(cluster, repoCount, isForks) {
  const subtitle = repoCount === 1 ? "1 repo" : `${repoCount} repos`;
  if (isForks) return { id: "forks", name: "Forks", subtitle };
  if (cluster?.id === -1 || !cluster) return { id: "outskirts", name: "Outskirts", subtitle };
  const rawName = cluster.label || cluster.name || cluster.title;
  const name = rawName ? String(rawName) : `District ${Number(cluster.id ?? 0) + 1}`;
  const id = cluster.areaId !== undefined ? String(cluster.areaId) : `cluster-${cluster.id}`;
  return { id, name, subtitle };
}

/**
 * Group atlas nodes into island descriptor records before spatial layout.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData with nodes and clusters.
 * answers
 *     Optional buildAnswers() result providing curated areas.
 *
 * Returns
 * -------
 * groups
 *     Array of unsorted island group descriptors with nodes and metadata.
 */
function groupReposForIslands(atlas, answers) {
  const zoned = answers?.areas?.length ? zoneAtlasByArea(atlas, answers) : null;
  const source = zoned ?? atlas ?? {};
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const clusters = Array.isArray(source.clusters) ? source.clusters : [];
  const clusterById = new Map(clusters.map((c) => [c.id, c]));

  const forks = [];
  const byCluster = new Map();

  for (const node of nodes) {
    if (!node) continue;
    const isFork = Boolean(node.isFork || node.fork);
    if (isFork) {
      forks.push(node);
      continue;
    }
    const cid = node.clusterId !== undefined && node.clusterId !== null ? node.clusterId : -1;
    if (!byCluster.has(cid)) byCluster.set(cid, []);
    byCluster.get(cid).push(node);
  }

  const groups = [];
  for (const [cid, groupNodes] of byCluster.entries()) {
    if (groupNodes.length === 0) continue;
    const cluster = clusterById.get(cid) ?? { id: cid, label: cid === -1 ? "Outskirts" : `District ${Number(cid) + 1}` };
    const { id, name, subtitle } = islandLabels(cluster, groupNodes.length, false);
    const isDormant = groupNodes.every((n) => Boolean(n.look?.dormant || n.archived));
    groups.push({ id, name, subtitle, cluster, nodes: groupNodes, isDormant, isForks: false });
  }

  groups.sort((a, b) => b.nodes.length - a.nodes.length || a.name.localeCompare(b.name));

  if (forks.length > 0) {
    const { id, name, subtitle } = islandLabels(null, forks.length, true);
    const isDormant = forks.every((n) => Boolean(n.look?.dormant || n.archived));
    groups.push({ id, name, subtitle, cluster: null, nodes: forks, isDormant, isForks: true });
  }

  return groups;
}

/**
 * Arrange islands harmoniously around (0, 0) with guaranteed navigable channels.
 *
 * Parameters
 * ----------
 * islands
 *     Array of island objects containing radius and isForks.
 * rng
 *     Seeded random generator.
 *
 * Returns
 * -------
 * arranged
 *     Same island array updated in place with x and z coordinates.
 */
function arrangeIslands(islands, rng) {
  const n = islands.length;
  if (n === 0) return islands;
  if (n === 1) {
    islands[0].x = 0;
    islands[0].z = 0;
    return islands;
  }

  const targetGap = n <= 5 ? 10.5 + rng() * 2.5 : n <= 10 ? 9.5 + rng() * 2.0 : 8.5 + rng() * 1.5;

  if (n === 2) {
    const angle = (rng() - 0.5) * 0.65;
    const dist = (islands[0].radius + islands[1].radius) * MAX_CONTOUR_FACTOR + targetGap;
    islands[0].x = -Math.cos(angle) * dist * 0.48;
    islands[0].z = -Math.sin(angle) * dist * 0.48;
    islands[1].x = Math.cos(angle) * dist * 0.52;
    islands[1].z = Math.sin(angle) * dist * 0.52;
  } else if (n === 3) {
    const baseAngle = rng() * Math.PI * 2;
    const avgR = (islands[0].radius + islands[1].radius + islands[2].radius) / 3;
    const ringR = avgR * MAX_CONTOUR_FACTOR * 1.2 + targetGap * 0.72;
    for (let i = 0; i < 3; i += 1) {
      const a = baseAngle + (i * Math.PI * 2) / 3;
      const offset = i === 0 ? ringR * 0.88 : ringR * (1.02 + rng() * 0.08);
      islands[i].x = Math.cos(a) * offset;
      islands[i].z = Math.sin(a) * offset;
    }
  } else {
    // Anchor the largest quay near center, orbit others in a golden-angle harbor ring
    islands[0].x = 0;
    islands[0].z = 0;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const startAngle = rng() * Math.PI * 2;
    for (let i = 1; i < n; i += 1) {
      const a = startAngle + i * golden;
      const forkPush = islands[i].isForks ? 5.5 : 0;
      const ringDist =
        islands[0].radius * MAX_CONTOUR_FACTOR +
        islands[i].radius * MAX_CONTOUR_FACTOR +
        targetGap +
        Math.sqrt(i - 1) * 7.2 +
        forkPush;
      islands[i].x = Math.cos(a) * ringDist;
      islands[i].z = Math.sin(a) * ringDist;
    }
  }

  // Pairwise relaxation to enforce strict zero overlap and navigable channel width
  const iterations = 140;
  for (let iter = 0; iter < iterations; iter += 1) {
    let moved = false;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const a = islands[i];
        const b = islands[j];
        let dx = b.x - a.x;
        let dz = b.z - a.z;
        let dist = Math.hypot(dx, dz);
        if (dist < 1e-4) {
          const fallback = (i * 1.7 + j * 2.3) % (Math.PI * 2);
          dx = Math.cos(fallback);
          dz = Math.sin(fallback);
          dist = 1;
        }
        const minDist = (a.radius + b.radius) * MAX_CONTOUR_FACTOR + targetGap;
        if (dist < minDist) {
          const push = (minDist - dist) * 0.55;
          const nx = dx / dist;
          const nz = dz / dist;
          const wa = i === 0 && n > 3 ? 0.25 : 0.5;
          const wb = 1 - wa;
          a.x -= nx * push * wa;
          a.z -= nz * push * wa;
          b.x += nx * push * wb;
          b.z += nz * push * wb;
          moved = true;
        }
      }
    }
    for (let i = 1; i < n; i += 1) {
      const pull = 0.008;
      islands[i].x *= 1 - pull;
      islands[i].z *= 1 - pull;
    }
    if (!moved && iter > 20) break;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const isl of islands) {
    minX = Math.min(minX, isl.x - isl.radius);
    maxX = Math.max(maxX, isl.x + isl.radius);
    minZ = Math.min(minZ, isl.z - isl.radius);
    maxZ = Math.max(maxZ, isl.z + isl.radius);
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  for (const isl of islands) {
    isl.x -= cx;
    isl.z -= cz;
  }

  return islands;
}

/**
 * Choose harbor pier angles pointing favorably toward the central channel.
 *
 * Parameters
 * ----------
 * island
 *     Positioned island descriptor.
 * rng
 *     Seeded random generator.
 *
 * Returns
 * -------
 * angles
 *     Array of 1 or 2 angles in radians.
 */
function chooseMarinaAngles(island, rng) {
  const dist = Math.hypot(island.x, island.z);
  const base = dist > 1 ? Math.atan2(-island.z, -island.x) : rng() * Math.PI * 2;
  if (island.radius < 7.5) return [base];
  const spread = 1.45 + rng() * 0.65;
  return [base - spread * 0.45, base + spread * 0.55];
}

/**
 * Pack repository lots cleanly inside the flat urban core of a harbor quay.
 *
 * Keeps lots clear of the waterfront promenade, planted park beds, and
 * internal asphalt boulevard ring so every building rests firmly at y = 0.62.
 *
 * Parameters
 * ----------
 * island
 *     Island descriptor with contour, radius, and marinaAngles.
 * nodes
 *     Sorted repository nodes belonging to this island.
 * bridgeNames
 *     Set of repository names flagged as bridges.
 * rng
 *     Seeded random generator.
 *
 * Returns
 * -------
 * lots
 *     Array of placed world-space lot objects.
 */
function packIslandLots(island, nodes, bridgeNames, rng) {
  if (nodes.length === 0) return [];
  const scored = nodes
    .map((node) => ({ node, importance: repoImportance(node) }))
    .sort((a, b) => b.importance - a.importance || String(a.node.repoName ?? "").localeCompare(String(b.node.repoName ?? "")));

  const maxImportance = scored[0]?.importance ?? 1;

  const baseSpecs = scored.map((entry, rank) => {
    const { node, importance } = entry;
    const isFork = Boolean(node.isFork || node.fork || island.isForks);
    const isFlagship =
      !isFork &&
      (Boolean(node.look?.startHere) ||
        (rank === 0 && (Number(node.stars) > 0 || Number(node.sizeMetric ?? node.size) > 0 || Number(node.commitCount ?? node.commits) > 0)));
    const typology = assignTypology(node, rank, scored.length, isFlagship, isFork);
    const dims = computeLotDimensions(typology, importance, maxImportance, isFlagship, rng);
    const isBridge = bridgeNames.has(node.repoName);
    const isDormant = Boolean(node.look?.dormant || node.archived || island.isDormant);
    return {
      repoName: String(node.repoName ?? `repo-${rank}`),
      node,
      importance,
      typology,
      baseWidth: dims.width,
      baseDepth: dims.depth,
      height: dims.height,
      isFlagship,
      isBridge,
      isDormant,
      isFork,
      rank,
    };
  });

  // Scale lot footprints so buildings stay framed inside the boulevard ring
  let densityScale = scored.length > 18
    ? clamp(Math.sqrt((island.radius * island.radius * 0.44) / (scored.length * 1.45)), 0.38, 0.94)
    : 0.96;

  let placed = [];
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let attempt = 0; attempt < 7; attempt += 1) {
    placed = [];
    const pad = clamp(0.4 * densityScale, 0.14, 0.46);
    let allFit = true;

    for (let i = 0; i < baseSpecs.length; i += 1) {
      const spec = baseSpecs[i];
      const width = spec.baseWidth * densityScale;
      const depth = spec.baseDepth * densityScale;
      const lotR = Math.hypot(width, depth) * 0.5;
      const isTopTier = spec.rank === 0 || spec.typology === "supertall" || spec.rank < Math.ceil(baseSpecs.length * 0.28);

      let chosenX = 0;
      let chosenZ = 0;
      let found = false;

      if (i === 0 && !spec.isFork) {
        chosenX = 0;
        chosenZ = 0;
        found = true;
      } else {
        const startStep = isTopTier ? 1 : Math.max(2, Math.floor(i * 0.6));
        const maxSteps = 280 + baseSpecs.length * 8;
        for (let s = startStep; s < maxSteps; s += 1) {
          const theta = s * golden + island.seedOffset;
          const radialFrac = Math.sqrt(s / Math.max(10, baseSpecs.length * 1.25));
          const maxR = contourRadiusAt(island.contour, theta) * BUILDING_PACK_SCALE - lotR - 0.18;
          if (maxR < 0.18) continue;
          const dist = Math.min(maxR, (isTopTier ? 0.2 : 0.38) + radialFrac * (maxR * 0.96));
          const cx = Math.cos(theta) * dist;
          const cz = Math.sin(theta) * dist;

          let collides = false;
          for (let j = 0; j < placed.length; j += 1) {
            const other = placed[j];
            const minSep = lotR + other._lotR + pad;
            const dx = cx - other._lx;
            const dz = cz - other._lz;
            if (dx * dx + dz * dz < minSep * minSep) {
              collides = true;
              break;
            }
          }
          if (!collides) {
            chosenX = cx;
            chosenZ = cz;
            found = true;
            break;
          }
        }
      }

      if (!found) {
        allFit = false;
        break;
      }

      const localDist = Math.hypot(chosenX, chosenZ);
      const localAngle = Math.atan2(chosenZ, chosenX);
      const rotY = localDist > 0.35 ? -localAngle + Math.PI * 0.5 : (rng() - 0.5) * 0.28;

      placed.push({
        repoName: spec.repoName,
        node: spec.node,
        x: island.x + chosenX,
        z: island.z + chosenZ,
        y: DECK_Y,
        width,
        depth,
        height: spec.height,
        rotY,
        typology: spec.typology,
        islandId: island.id,
        isFlagship: spec.isFlagship,
        isBridge: spec.isBridge,
        isDormant: spec.isDormant,
        isFork: spec.isFork,
        _lx: chosenX,
        _lz: chosenZ,
        _lotR: lotR,
      });
    }

    if (allFit) break;
    densityScale *= 0.84;
  }

  return placed.map(({ _lx, _lz, _lotR, ...lot }) => lot);
}

/**
 * Compute deterministic archipelago island positions, contours, and lot layout.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData containing nodes, clusters, and optional bridgeRepos.
 * answers
 *     Optional buildAnswers() result used to group districts by area.
 * seed
 *     Integer seed controlling contour and placement determinism.
 *
 * Returns
 * -------
 * layout
 *     Object with islands, lots, lotByName (Map), cityRadius, and tier.
 */
export function computeArchipelagoLayout(atlas, answers = null, seed = 42) {
  const rng = makeRng(seed);
  const allNodes = Array.isArray(atlas?.nodes) ? atlas.nodes : [];
  const tier = resolveTier(allNodes.length);
  const groups = groupReposForIslands(atlas, answers);

  if (groups.length === 0) {
    return { islands: [], lots: [], lotByName: new Map(), cityRadius: 12, tier };
  }

  const bridgeNames = new Set(
    (atlas?.bridgeRepos ?? []).map((b) => b?.repoName ?? b?.name).filter(Boolean),
  );

  const islands = groups.map((group) => {
    const islRng = makeRng((seed * 7919) ^ hashString(group.id));
    const radius = clamp(4.2 + Math.sqrt(group.nodes.length) * 2.1, 5.5, 16);
    const contour = generateContour(radius, islRng, CONTOUR_SEGMENTS);
    return {
      id: group.id,
      name: group.name,
      subtitle: group.subtitle,
      cluster: group.cluster,
      x: 0,
      z: 0,
      radius,
      contour,
      terraceY: TERRACE_Y,
      lawnY: LAWN_Y,
      isDormant: group.isDormant,
      isForks: group.isForks,
      lots: [],
      marinaAngles: [],
      seedOffset: islRng() * Math.PI * 2,
      _nodes: group.nodes,
    };
  });

  arrangeIslands(islands, rng);

  const allLots = [];
  const lotByName = new Map();
  let cityRadius = 12;

  for (const island of islands) {
    const islRng = makeRng((seed * 3571) ^ hashString(island.id));
    island.marinaAngles = chooseMarinaAngles(island, islRng);
    island.lots = packIslandLots(island, island._nodes, bridgeNames, islRng);
    delete island._nodes;
    delete island.seedOffset;

    for (const lot of island.lots) {
      allLots.push(lot);
      lotByName.set(lot.repoName, lot);
    }

    const reach = Math.hypot(island.x, island.z) + island.radius * MAX_CONTOUR_FACTOR + PIER_LENGTH;
    if (reach > cityRadius) cityRadius = reach;
  }

  return {
    islands,
    lots: allLots,
    lotByName,
    cityRadius: cityRadius + 10,
    tier,
  };
}

/**
 * Create a THREE.Shape in the XY plane matching a scaled local contour.
 *
 * Parameters
 * ----------
 * contour
 *     Array of [x, z] local contour vertices.
 * scale
 *     Radial scale factor applied to every contour vertex.
 *
 * Returns
 * -------
 * shape
 *     Closed THREE.Shape ready for ExtrudeGeometry.
 */
function contourToShape(contour, scale = 1) {
  const shape = new THREE.Shape();
  for (let i = 0; i < contour.length; i += 1) {
    const [x, z] = contour[i];
    const sx = x * scale;
    const sy = -z * scale;
    if (i === 0) shape.moveTo(sx, sy);
    else shape.lineTo(sx, sy);
  }
  shape.closePath();
  return shape;
}

/**
 * Build a ring THREE.Shape with an outer contour and an inner hole contour.
 *
 * Parameters
 * ----------
 * contour
 *     Array of [x, z] local contour vertices.
 * outerScale
 *     Radial multiplier for outer edge.
 * innerScale
 *     Radial multiplier for inner cutout.
 *
 * Returns
 * -------
 * shape
 *     Closed THREE.Shape with a hole path.
 */
function contourRingShape(contour, outerScale, innerScale) {
  const outer = contourToShape(contour, outerScale);
  const hole = new THREE.Path();
  for (let i = contour.length - 1; i >= 0; i -= 1) {
    const [x, z] = contour[i];
    const hx = x * innerScale;
    const hy = -z * innerScale;
    if (i === contour.length - 1) hole.moveTo(hx, hy);
    else hole.lineTo(hx, hy);
  }
  hole.closePath();
  outer.holes.push(hole);
  return outer;
}

/**
 * Assign world-space box-projected UV coordinates to a geometry so repeating
 * architectural textures maintain crisp real-world texel density.
 *
 * Parameters
 * ----------
 * geometry
 *     BufferGeometry positioned in world space.
 * scale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Input geometry updated with a world-scaled uv attribute.
 */
function applyWorldBoxUVs(geometry, scale) {
  const pos = geometry.getAttribute("position");
  let norm = geometry.getAttribute("normal");
  if (!norm) {
    geometry.computeVertexNormals();
    norm = geometry.getAttribute("normal");
  }
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uvs[i * 2] = px * scale;
      uvs[i * 2 + 1] = pz * scale;
    } else if (ax >= az) {
      uvs[i * 2] = pz * scale;
      uvs[i * 2 + 1] = py * scale;
    } else {
      uvs[i * 2] = px * scale;
      uvs[i * 2 + 1] = py * scale;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/**
 * Normalize a BufferGeometry for safe textured merging with consistent
 * non-indexed position, normal, and world-space UV attributes.
 *
 * Parameters
 * ----------
 * geometry
 *     Input Three.js BufferGeometry already transformed to world space.
 * uvScale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed BufferGeometry containing position, normal, and uv attributes.
 */
function prepareTexturedGeometry(geometry, uvScale) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position" && key !== "normal") g.deleteAttribute(key);
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  applyWorldBoxUVs(g, uvScale);
  geometry.dispose();
  return g;
}

/**
 * Extrude a closed shape into a horizontal world-space slab with optional bevel.
 *
 * Parameters
 * ----------
 * shape
 *     THREE.Shape defined in the XY plane.
 * x
 *     World X translation.
 * z
 *     World Z translation.
 * bottomY
 *     Bottom world Y elevation of the extrusion.
 * topY
 *     Top world Y elevation of the extrusion.
 * bevelSize
 *     Horizontal bevel extent in world units.
 * bevelThickness
 *     Vertical bevel thickness in world units.
 * bevelSegments
 *     Number of bevel subdivisions.
 *
 * Returns
 * -------
 * geometry
 *     Transformed ExtrudeGeometry ready for UV projection and merging.
 */
function extrudeSlab(shape, x, z, bottomY, topY, bevelSize = 0, bevelThickness = 0, bevelSegments = 1) {
  const useBevel = bevelSize > 0 && bevelThickness > 0;
  const depth = Math.max(0.01, topY - bottomY - (useBevel ? bevelThickness * 2 : 0));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: useBevel,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(x, bottomY + (useBevel ? bevelThickness : 0), z);
  return geo;
}

/**
 * Merge a list of normalized geometries if non-empty.
 *
 * Parameters
 * ----------
 * parts
 *     Array of compatible BufferGeometries.
 *
 * Returns
 * -------
 * merged
 *     Single merged BufferGeometry, or null when parts is empty.
 */
function mergeParts(parts) {
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}

/**
 * Safely attach optional PBR texture maps to a material descriptor without
 * failing when maps are null in headless environments.
 *
 * Parameters
 * ----------
 * params
 *     Base MeshStandardMaterial parameter object.
 * texSet
 *     Texture bundle containing optional map, normalMap, and roughnessMap.
 * includeRoughnessMap
 *     Whether to bind texSet.roughnessMap when present.
 *
 * Returns
 * -------
 * material
 *     Constructed THREE.MeshStandardMaterial instance.
 */
function createSafeStandardMaterial(params, texSet, includeRoughnessMap = true) {
  const options = { ...params };
  if (texSet?.map) options.map = texSet.map;
  if (texSet?.normalMap) options.normalMap = texSet.normalMap;
  if (includeRoughnessMap && texSet?.roughnessMap) options.roughnessMap = texSet.roughnessMap;
  return new THREE.MeshStandardMaterial(options);
}

/**
 * Build architectural waterfront harbor quays with concrete seawalls, granite
 * coping rims, stone promenades, internal asphalt boulevard rings, raised park
 * lawn beds, and dark timber boardwalk piers in minimal merged draw calls.
 *
 * Parameters
 * ----------
 * layout
 *     Result object returned by computeArchipelagoLayout().
 *
 * Returns
 * -------
 * result
 *     Object with group, islands, lots, groundYAt(x, z), cityRadius, and dispose().
 */
export function createArchipelagoIslands(layout) {
  const group = new THREE.Group();
  group.name = "metropolis-archipelago-islands";

  const islands = layout?.islands ?? [];
  const lots = layout?.lots ?? [];
  const cityRadius = layout?.cityRadius ?? 12;
  const tex = getArchvizTextures() ?? {};

  const concreteParts = [];
  const copingParts = [];
  const pavingParts = [];
  const asphaltParts = [];
  const grassParts = [];
  const timberParts = [];
  const steelParts = [];
  const poolParts = [];

  for (const island of islands) {
    const { x, z, contour, radius, marinaAngles } = island;

    // 1. Submerged-to-above-water stepped architectural concrete seawall
    const footingGeo = extrudeSlab(
      contourToShape(contour, FOOTING_SCALE),
      x,
      z,
      FOOTING_BOT_Y,
      FOOTING_TOP_Y,
      0.06,
      0.05,
      1,
    );
    concreteParts.push(prepareTexturedGeometry(footingGeo, 0.22));

    const seawallGeo = extrudeSlab(
      contourToShape(contour, 1.0),
      x,
      z,
      FOOTING_TOP_Y,
      SEAWALL_TOP_Y,
      0.025,
      0.02,
      1,
    );
    concreteParts.push(prepareTexturedGeometry(seawallGeo, 0.22));

    // 2. Overhanging granite coping rim (y = 0.56 .. 0.64)
    const copingGeo = extrudeSlab(
      contourRingShape(contour, COPING_OUTER_SCALE, COPING_INNER_SCALE),
      x,
      z,
      SEAWALL_TOP_Y,
      COPING_TOP_Y,
      0.015,
      0.01,
      1,
    );
    copingParts.push(prepareTexturedGeometry(copingGeo, 0.28));

    // 3. Granite waterfront promenade deck (y = 0.58)
    const promenadeGeo = extrudeSlab(
      contourToShape(contour, PROMENADE_SCALE),
      x,
      z,
      SEAWALL_TOP_Y - 0.1,
      PROMENADE_TOP_Y,
      0,
      0,
      0,
    );
    pavingParts.push(prepareTexturedGeometry(promenadeGeo, 0.24));

    // 4. Low concrete planter walls framing waterfront park beds
    const outerPlanterGeo = extrudeSlab(
      contourRingShape(contour, LAWN_BED_OUTER_SCALE + 0.012, LAWN_BED_OUTER_SCALE),
      x,
      z,
      PROMENADE_TOP_Y,
      LAWN_TOP_Y + 0.008,
      0.008,
      0.006,
      1,
    );
    concreteParts.push(prepareTexturedGeometry(outerPlanterGeo, 0.3));

    const innerPlanterGeo = extrudeSlab(
      contourRingShape(contour, LAWN_BED_INNER_SCALE, LAWN_BED_INNER_SCALE - 0.012),
      x,
      z,
      PROMENADE_TOP_Y,
      LAWN_TOP_Y + 0.008,
      0.008,
      0.006,
      1,
    );
    concreteParts.push(prepareTexturedGeometry(innerPlanterGeo, 0.3));

    // 5. Landscaped waterfront park lawn beds (y = 0.62 .. 0.68)
    const lawnGeo = extrudeSlab(
      contourRingShape(contour, LAWN_BED_OUTER_SCALE, LAWN_BED_INNER_SCALE),
      x,
      z,
      PROMENADE_TOP_Y,
      LAWN_TOP_Y,
      0,
      0,
      0,
    );
    grassParts.push(prepareTexturedGeometry(lawnGeo, 0.26));

    // 6. Internal asphalt boulevard ring (y = 0.61) with stone curb borders
    const outerCurbGeo = extrudeSlab(
      contourRingShape(contour, BOULEVARD_OUTER_SCALE + 0.016, BOULEVARD_OUTER_SCALE),
      x,
      z,
      PROMENADE_TOP_Y,
      DECK_Y + 0.015,
      0.008,
      0.006,
      1,
    );
    copingParts.push(prepareTexturedGeometry(outerCurbGeo, 0.3));

    const boulevardGeo = extrudeSlab(
      contourRingShape(contour, BOULEVARD_OUTER_SCALE, BOULEVARD_INNER_SCALE),
      x,
      z,
      PROMENADE_TOP_Y,
      BOULEVARD_TOP_Y,
      0,
      0,
      0,
    );
    asphaltParts.push(prepareTexturedGeometry(boulevardGeo, 0.25));

    const innerCurbGeo = extrudeSlab(
      contourRingShape(contour, BOULEVARD_INNER_SCALE, BOULEVARD_INNER_SCALE - 0.015),
      x,
      z,
      PROMENADE_TOP_Y,
      DECK_Y + 0.015,
      0.008,
      0.006,
      1,
    );
    copingParts.push(prepareTexturedGeometry(innerCurbGeo, 0.3));

    // 7. Flat architectural inner plaza deck for building lots (y = 0.62)
    const innerDeckGeo = extrudeSlab(
      contourToShape(contour, INNER_DECK_SCALE),
      x,
      z,
      PROMENADE_TOP_Y,
      DECK_Y,
      0,
      0,
      0,
    );
    pavingParts.push(prepareTexturedGeometry(innerDeckGeo, 0.22));

    // 8. Architectural rectangular reflecting basin on larger quays
    if (radius >= PLAZA_MIN_RADIUS) {
      const pAngle = marinaAngles[0] ?? 0;
      const pDist = contourRadiusAt(contour, pAngle) * 0.895;
      const px = x + Math.cos(pAngle) * pDist;
      const pz = z + Math.sin(pAngle) * pDist;
      const basinAngle = -pAngle + Math.PI * 0.5;

      const rimGeo = new THREE.BoxGeometry(2.6, 0.14, 1.35);
      rimGeo.rotateY(basinAngle);
      rimGeo.translate(px, PROMENADE_TOP_Y + 0.07, pz);
      concreteParts.push(prepareTexturedGeometry(rimGeo, 0.35));

      const waterGeo = new THREE.BoxGeometry(2.26, 0.06, 1.02);
      waterGeo.rotateY(basinAngle);
      waterGeo.translate(px, PROMENADE_TOP_Y + 0.12, pz);
      poolParts.push(prepareTexturedGeometry(waterGeo, 0.5));
    }

    // 9. Dark timber boardwalk piers with steel pilings and matte bollards
    for (const angle of marinaAngles) {
      const shoreR = contourRadiusAt(contour, angle);
      const startR = shoreR * 0.96;
      const centerR = startR + PIER_LENGTH * 0.5;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const perpX = -dz;
      const perpZ = dx;

      const deckGeo = new THREE.BoxGeometry(PIER_LENGTH, 0.12, PIER_WIDTH);
      deckGeo.rotateY(-angle);
      deckGeo.translate(x + dx * centerR, PIER_DECK_Y, z + dz * centerR);
      timberParts.push(prepareTexturedGeometry(deckGeo, 0.45));

      // Side fascia stringer beams for crisp architectural edge thickness
      for (const side of [-1, 1]) {
        const beamGeo = new THREE.BoxGeometry(PIER_LENGTH + 0.04, 0.18, 0.07);
        beamGeo.rotateY(-angle);
        beamGeo.translate(
          x + dx * centerR + perpX * (side * (PIER_WIDTH * 0.5 - 0.025)),
          PIER_DECK_Y - 0.02,
          z + dz * centerR + perpZ * (side * (PIER_WIDTH * 0.5 - 0.025)),
        );
        timberParts.push(prepareTexturedGeometry(beamGeo, 0.45));
      }

      // Vertical dark steel pilings extending into harbor seabed
      for (const along of [0.22, 0.56, 0.9]) {
        const pr = startR + PIER_LENGTH * along;
        for (const side of [-1, 1]) {
          const px = x + dx * pr + perpX * (side * (PIER_WIDTH * 0.44));
          const pz = z + dz * pr + perpZ * (side * (PIER_WIDTH * 0.44));
          const pileH = PIER_DECK_Y - PIER_PILE_BOT_Y + 0.16;
          const pileGeo = new THREE.CylinderGeometry(0.07, 0.08, pileH, 8);
          pileGeo.translate(px, PIER_PILE_BOT_Y + pileH * 0.5, pz);
          steelParts.push(prepareTexturedGeometry(pileGeo, 0.6));
        }
      }

      // Dark matte mooring bollards and cleats near pier edges
      for (const along of [0.46, 0.92]) {
        const br = startR + PIER_LENGTH * along;
        for (const side of [-1, 1]) {
          const bx = x + dx * br + perpX * (side * (PIER_WIDTH * 0.36));
          const bz = z + dz * br + perpZ * (side * (PIER_WIDTH * 0.36));
          const baseGeo = new THREE.BoxGeometry(0.18, 0.04, 0.18);
          baseGeo.rotateY(-angle);
          baseGeo.translate(bx, PIER_DECK_Y + 0.08, bz);
          steelParts.push(prepareTexturedGeometry(baseGeo, 1.0));

          const bollardGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.24, 10);
          bollardGeo.translate(bx, PIER_DECK_Y + 0.2, bz);
          steelParts.push(prepareTexturedGeometry(bollardGeo, 1.0));

          const capGeo = new THREE.CylinderGeometry(0.085, 0.065, 0.045, 10);
          capGeo.translate(bx, PIER_DECK_Y + 0.33, bz);
          steelParts.push(prepareTexturedGeometry(capGeo, 1.0));
        }
      }
    }
  }

  const meshes = [];
  const geometries = [];
  const materials = [];

  const addMergedMesh = (name, parts, material, castShadow, receiveShadow) => {
    const geo = mergeParts(parts);
    if (!geo) return;
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
    meshes.push(mesh);
    geometries.push(geo);
    materials.push(material);
  };

  addMergedMesh(
    "islands-concrete-seawalls",
    concreteParts,
    createSafeStandardMaterial(
      { color: 0xb7b3ac, roughness: 0.88, metalness: 0.04 },
      tex.concrete,
      true,
    ),
    true,
    true,
  );
  addMergedMesh(
    "islands-granite-coping",
    copingParts,
    createSafeStandardMaterial(
      { color: 0xd4d0c7, roughness: 0.78, metalness: 0.05 },
      tex.paving,
      false,
    ),
    true,
    true,
  );
  addMergedMesh(
    "islands-granite-promenade",
    pavingParts,
    createSafeStandardMaterial(
      { color: 0xc8c4bc, roughness: 0.82, metalness: 0.05 },
      tex.paving,
      false,
    ),
    true,
    true,
  );
  addMergedMesh(
    "islands-asphalt-boulevard",
    asphaltParts,
    createSafeStandardMaterial(
      { color: 0x6c7075, roughness: 0.90, metalness: 0.02 },
      tex.asphalt,
      true,
    ),
    false,
    true,
  );
  addMergedMesh(
    "islands-park-lawns",
    grassParts,
    createSafeStandardMaterial(
      { color: 0x8a9a76, roughness: 0.94, metalness: 0.0 },
      tex.grass,
      true,
    ),
    true,
    true,
  );
  addMergedMesh(
    "islands-timber-piers",
    timberParts,
    createSafeStandardMaterial(
      { color: 0x4e4238, roughness: 0.88, metalness: 0.02 },
      tex.bark,
      false,
    ),
    true,
    true,
  );
  addMergedMesh(
    "islands-steel-hardware",
    steelParts,
    new THREE.MeshStandardMaterial({
      color: 0x2b3038,
      roughness: 0.42,
      metalness: 0.72,
    }),
    true,
    true,
  );
  addMergedMesh(
    "islands-reflecting-basins",
    poolParts,
    new THREE.MeshStandardMaterial({
      color: 0x2a5c72,
      roughness: 0.12,
      metalness: 0.25,
    }),
    false,
    true,
  );

  /**
   * Sample the architectural harbor quay elevation at a world-space point.
   *
   * Parameters
   * ----------
   * x
   *     World X coordinate.
   * z
   *     World Z coordinate.
   *
   * Returns
   * -------
   * y
   *     Ground elevation in world units (0.0 over open water).
   */
  const groundYAt = (x, z) => {
    for (let i = 0; i < islands.length; i += 1) {
      const isl = islands[i];
      const lx = x - isl.x;
      const lz = z - isl.z;
      const r = Math.hypot(lx, lz);
      if (r > isl.radius * MAX_CONTOUR_FACTOR * 1.05) continue;
      const shoreR = contourRadiusAt(isl.contour, Math.atan2(lz, lx));
      if (r <= shoreR * INNER_DECK_SCALE) return DECK_Y;
      if (r <= shoreR * BOULEVARD_OUTER_SCALE) return BOULEVARD_TOP_Y;
      if (r <= shoreR * LAWN_BED_OUTER_SCALE && r >= shoreR * LAWN_BED_INNER_SCALE) return LAWN_TOP_Y;
      if (r <= shoreR * COPING_OUTER_SCALE) return PROMENADE_TOP_Y;
    }
    return 0.0;
  };

  /**
   * Release GPU geometries and materials created for the archipelago while
   * keeping shared archviz textures intact.
   *
   * Returns
   * -------
   * void
   *     No return value.
   */
  const dispose = () => {
    for (const geo of geometries) geo.dispose();
    for (const mat of materials) mat.dispose();
    group.clear();
  };

  return { group, islands, lots, groundYAt, cityRadius, dispose };
}

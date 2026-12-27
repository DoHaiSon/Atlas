/**
 * Archipelago layout solver and sculpted multi-tier island builder for the
 * Metropolis zoning world. Arranges repository clusters into organic harbor
 * islands separated by navigable water channels and builds their layered
 * basalt reef, limestone quay, boardwalk, marina pier, lawn, and skyline
 * terrace geometry in minimal merged draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { zoneAtlasByArea } from "../answer-look.js";

const CONTOUR_SEGMENTS = 28;
const LAWN_Y = 0.76;
const TERRACE_Y = 0.96;
const QUAY_TOP_Y = 0.52;
const QUAY_BOT_Y = 0.06;
const REEF_BOT_Y = -1.2;
const BOARDWALK_HEIGHT = 0.06;
const PIER_LENGTH = 3.2;
const PIER_WIDTH = 0.92;
const PIER_DECK_Y = 0.44;
const TERRACE_SCALE = 0.52;
const LAWN_SCALE = 0.92;
const REEF_SCALE = 1.12;
const MAX_CONTOUR_FACTOR = 1.14;
const PLAZA_MIN_RADIUS = 7.0;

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
 * Generate a smooth organic radial contour around the local origin.
 *
 * Parameters
 * ----------
 * radius
 *     Nominal island radius.
 * rng
 *     Seeded random generator.
 * segments
 *     Number of radial contour vertices.
 *
 * Returns
 * -------
 * contour
 *     Array of [x, z] local coordinate pairs ordered counter-clockwise.
 */
function generateContour(radius, rng, segments = CONTOUR_SEGMENTS) {
  const amp2 = 0.045 + rng() * 0.032;
  const amp3 = 0.03 + rng() * 0.026;
  const amp4 = 0.016 + rng() * 0.016;
  const p2 = rng() * Math.PI * 2;
  const p3 = rng() * Math.PI * 2;
  const p4 = rng() * Math.PI * 2;
  const points = [];
  for (let i = 0; i < segments; i += 1) {
    const theta = (i / segments) * Math.PI * 2;
    const harmonic =
      1 +
      amp2 * Math.sin(2 * theta + p2) +
      amp3 * Math.sin(3 * theta + p3) +
      amp4 * Math.sin(4 * theta + p4);
    const r = radius * clamp(harmonic, 0.87, MAX_CONTOUR_FACTOR);
    points.push([Math.cos(theta) * r, Math.sin(theta) * r]);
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
    // Anchor the largest island near center, orbit others in a golden-angle harbor ring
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

  // Pairwise relaxation to enforce strict zero overlap and dramatic channel width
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
    // Gentle centering pull so large archipelagos stay cohesive
    for (let i = 1; i < n; i += 1) {
      const pull = 0.008;
      islands[i].x *= 1 - pull;
      islands[i].z *= 1 - pull;
    }
    if (!moved && iter > 20) break;
  }

  // Re-center archipelago bounding box around origin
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
 * Choose marina pier angles pointing favorably toward the central harbor.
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
 * Pack repository lots cleanly inside an island contour with zero overlap.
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
  const hasPlaza = island.radius >= PLAZA_MIN_RADIUS;
  const plazaAngle = island.marinaAngles[0] ?? 0;
  const plazaR = contourRadiusAt(island.contour, plazaAngle) * 0.72;
  const plazaX = Math.cos(plazaAngle) * plazaR;
  const plazaZ = Math.sin(plazaAngle) * plazaR;
  const plazaClearR = 1.95;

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

  // Adapt lot footprint scale if the island is very crowded
  let densityScale = 1.0;
  if (scored.length > 24) {
    densityScale = clamp(Math.sqrt((island.radius * island.radius * 0.56) / (scored.length * 1.45)), 0.42, 1.0);
  }

  let placed = [];
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let attempt = 0; attempt < 6; attempt += 1) {
    placed = [];
    const pad = clamp(0.42 * densityScale, 0.14, 0.48);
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
        const maxSteps = 260 + baseSpecs.length * 8;
        for (let s = startStep; s < maxSteps; s += 1) {
          const theta = s * golden + island.seedOffset;
          const radialFrac = Math.sqrt(s / Math.max(10, baseSpecs.length * 1.25));
          const maxR = contourRadiusAt(island.contour, theta) * LAWN_SCALE - lotR - 0.35;
          if (maxR < 0.2) continue;
          const dist = Math.min(maxR, (isTopTier ? 0.25 : 0.45) + radialFrac * (maxR * 0.96));
          const cx = Math.cos(theta) * dist;
          const cz = Math.sin(theta) * dist;

          if (hasPlaza && Math.hypot(cx - plazaX, cz - plazaZ) < plazaClearR + lotR) {
            continue;
          }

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
      const terraceLimit = contourRadiusAt(island.contour, localAngle) * TERRACE_SCALE - lotR * 0.35;
      const y = localDist <= terraceLimit ? TERRACE_Y : LAWN_Y;
      const rotY = localDist > 0.35 ? -localAngle + Math.PI * 0.5 : (rng() - 0.5) * 0.4;

      placed.push({
        repoName: spec.repoName,
        node: spec.node,
        x: island.x + chosenX,
        z: island.z + chosenZ,
        y,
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
 * When rotated by -Math.PI / 2 around X, shape (x, -z) maps directly to
 * world (x, z) and positive extrusion depth maps directly to world +Y.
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
 * Normalize a BufferGeometry for safe merging with solid vertex colors.
 *
 * Parameters
 * ----------
 * geometry
 *     Input Three.js BufferGeometry.
 * hexColor
 *     Hex color applied uniformly to all vertices.
 *
 * Returns
 * -------
 * normalized
 *     Non-indexed BufferGeometry containing position, normal, and color attributes.
 */
function prepareColoredGeometry(geometry, hexColor) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  if (g.attributes.uv) g.deleteAttribute("uv");
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  const color = new THREE.Color(hexColor);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const o = i * 3;
    colors[o] = color.r;
    colors[o + 1] = color.g;
    colors[o + 2] = color.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.dispose();
  return g;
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
 * Build sculpted multi-tiered archipelago island meshes in <= 6 draw calls.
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

  const stoneParts = [];
  const lawnParts = [];
  const woodParts = [];
  const ironParts = [];
  const lanternParts = [];
  const poolParts = [];

  for (const island of islands) {
    const { x, z, contour, isDormant, isForks, radius, marinaAngles } = island;

    // 1. Submerged dark basalt reef shelf (y = -1.2 .. 0.06)
    const reefGeo = new THREE.ExtrudeGeometry(contourToShape(contour, REEF_SCALE), {
      depth: QUAY_BOT_Y - REEF_BOT_Y,
      bevelEnabled: true,
      bevelThickness: 0.16,
      bevelSize: 0.22,
      bevelSegments: 2,
      curveSegments: 1,
    });
    reefGeo.rotateX(-Math.PI / 2);
    reefGeo.translate(x, REEF_BOT_Y, z);
    stoneParts.push(prepareColoredGeometry(reefGeo, "#243842"));

    // 2. Warm limestone/granite quay sea-wall (y = 0.06 .. 0.52, beveled cap)
    const quayGeo = new THREE.ExtrudeGeometry(contourToShape(contour, 1.0), {
      depth: QUAY_TOP_Y - QUAY_BOT_Y - 0.06,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.09,
      bevelSegments: 2,
      curveSegments: 1,
    });
    quayGeo.rotateX(-Math.PI / 2);
    quayGeo.translate(x, QUAY_BOT_Y, z);
    stoneParts.push(prepareColoredGeometry(quayGeo, isDormant ? "#b8b1a6" : "#cfc6b6"));

    // 3. Waterfront wooden boardwalk rim around island perimeter
    const boardwalkGeo = new THREE.ExtrudeGeometry(contourRingShape(contour, 0.99, LAWN_SCALE - 0.02), {
      depth: BOARDWALK_HEIGHT,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.03,
      bevelSegments: 1,
      curveSegments: 1,
    });
    boardwalkGeo.rotateX(-Math.PI / 2);
    boardwalkGeo.translate(x, QUAY_TOP_Y, z);
    woodParts.push(prepareColoredGeometry(boardwalkGeo, "#8d6844"));

    // 4. Lush coastal emerald lawn terrace (y = 0.52 .. 0.76)
    const lawnGeo = new THREE.ExtrudeGeometry(contourToShape(contour, LAWN_SCALE), {
      depth: LAWN_Y - QUAY_TOP_Y - 0.04,
      bevelEnabled: true,
      bevelThickness: 0.04,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 1,
    });
    lawnGeo.rotateX(-Math.PI / 2);
    lawnGeo.translate(x, QUAY_TOP_Y, z);
    const lawnColor = isDormant ? "#627358" : isForks ? "#669458" : "#5c8a50";
    lawnParts.push(prepareColoredGeometry(lawnGeo, lawnColor));

    // 5. Elevated pale limestone downtown skyline terrace (y = 0.76 .. 0.96)
    const terraceGeo = new THREE.ExtrudeGeometry(contourToShape(contour, TERRACE_SCALE), {
      depth: TERRACE_Y - LAWN_Y - 0.03,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.05,
      bevelSegments: 2,
      curveSegments: 1,
    });
    terraceGeo.rotateX(-Math.PI / 2);
    terraceGeo.translate(x, LAWN_Y, z);
    stoneParts.push(prepareColoredGeometry(terraceGeo, isDormant ? "#cac5bc" : "#dcd6ca"));

    // 6. Pocket waterfront plaza and reflecting pool on larger islands
    if (radius >= PLAZA_MIN_RADIUS) {
      const pAngle = marinaAngles[0] ?? 0;
      const pDist = contourRadiusAt(contour, pAngle) * 0.72;
      const px = x + Math.cos(pAngle) * pDist;
      const pz = z + Math.sin(pAngle) * pDist;

      const rimGeo = new THREE.CylinderGeometry(1.42, 1.52, 0.14, 20);
      rimGeo.translate(px, LAWN_Y + 0.07, pz);
      stoneParts.push(prepareColoredGeometry(rimGeo, "#dcd6ca"));

      const poolGeo = new THREE.CylinderGeometry(1.14, 1.14, 0.05, 20);
      poolGeo.translate(px, LAWN_Y + 0.13, pz);
      poolParts.push(prepareColoredGeometry(poolGeo, "#3ba6d8"));
    }

    // 7. Wooden marina piers jutting into the bay with iron bollards and lanterns
    for (const angle of marinaAngles) {
      const shoreR = contourRadiusAt(contour, angle);
      const startR = shoreR * 0.94;
      const centerR = startR + PIER_LENGTH * 0.5;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const perpX = -dz;
      const perpZ = dx;

      // Planked wooden pier deck
      const deckGeo = new THREE.BoxGeometry(PIER_LENGTH, 0.14, PIER_WIDTH);
      deckGeo.rotateY(-angle);
      deckGeo.translate(x + dx * centerR, PIER_DECK_Y, z + dz * centerR);
      woodParts.push(prepareColoredGeometry(deckGeo, "#855f3c"));

      // Support pilings extending into seabed
      for (const along of [0.35, 0.85]) {
        const pr = startR + PIER_LENGTH * along;
        for (const side of [-1, 1]) {
          const px = x + dx * pr + perpX * (side * PIER_WIDTH * 0.42);
          const pz = z + dz * pr + perpZ * (side * PIER_WIDTH * 0.42);
          const pileGeo = new THREE.CylinderGeometry(0.08, 0.095, PIER_DECK_Y + 1.15, 8);
          pileGeo.translate(px, (PIER_DECK_Y - 1.15) * 0.5, pz);
          woodParts.push(prepareColoredGeometry(pileGeo, "#5d432c"));
        }
      }

      // Dark iron bollards near the pier flanks
      const endR = startR + PIER_LENGTH - 0.28;
      for (const side of [-1, 1]) {
        const bx = x + dx * endR + perpX * (side * (PIER_WIDTH * 0.36));
        const bz = z + dz * endR + perpZ * (side * (PIER_WIDTH * 0.36));
        const bollardGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.28, 8);
        bollardGeo.translate(bx, PIER_DECK_Y + 0.18, bz);
        ironParts.push(prepareColoredGeometry(bollardGeo, "#2d333a"));
      }

      // Dock lantern post and warm glowing lantern tip
      const lx = x + dx * (startR + PIER_LENGTH - 0.22);
      const lz = z + dz * (startR + PIER_LENGTH - 0.22);
      const postGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.92, 6);
      postGeo.translate(lx, PIER_DECK_Y + 0.5, lz);
      ironParts.push(prepareColoredGeometry(postGeo, "#2a3038"));

      const tipGeo = new THREE.SphereGeometry(0.12, 10, 8);
      tipGeo.translate(lx, PIER_DECK_Y + 1.0, lz);
      lanternParts.push(prepareColoredGeometry(tipGeo, "#ffd480"));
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
    "islands-stone-reef-terrace",
    stoneParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.04 }),
    true,
    true,
  );
  addMergedMesh(
    "islands-lawn",
    lawnParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0.0 }),
    true,
    true,
  );
  addMergedMesh(
    "islands-boardwalk-piers",
    woodParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.02 }),
    true,
    true,
  );
  addMergedMesh(
    "islands-iron-hardware",
    ironParts,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.72 }),
    true,
    true,
  );
  addMergedMesh(
    "islands-dock-lanterns",
    lanternParts,
    new THREE.MeshStandardMaterial({
      color: 0xffd27d,
      emissive: 0xffb347,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.05,
    }),
    false,
    false,
  );
  addMergedMesh(
    "islands-reflecting-pools",
    poolParts,
    new THREE.MeshStandardMaterial({
      color: 0x3ba6d8,
      emissive: 0x104c75,
      emissiveIntensity: 0.25,
      roughness: 0.14,
      metalness: 0.2,
    }),
    false,
    true,
  );

  /**
   * Sample the sculpted island ground elevation at a world-space point.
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
      if (r <= shoreR * TERRACE_SCALE) return isl.terraceY;
      if (r <= shoreR * LAWN_SCALE) return isl.lawnY;
      if (r <= shoreR * 1.03) return QUAY_TOP_Y;
    }
    return 0.0;
  };

  /**
   * Release GPU geometries and materials created for the archipelago.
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

/**
 * Metropolis architectural builder with photorealistic contemporary waterfront
 * architecture, Poly Haven PBR concrete and brick textures, reflective physical
 * curtain-wall glass, four distinct typologies, merged draw calls, picking
 * hitboxes, and dynamic timeline, view, search, night, and selection controls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { getLanguageColor } from "../../kit/builders.js";
import { viewColor, viewContext } from "../city/zones.js";
import { getArchvizTextures } from "./assets.js";

const TYPOLOGIES = ["tower", "research", "loft", "pavilion"];

const HEIGHT_RANGES = Object.freeze({
  tower: Object.freeze([4.4, 10.6]),
  research: Object.freeze([2.8, 6.4]),
  loft: Object.freeze([2.0, 4.2]),
  pavilion: Object.freeze([1.15, 2.55]),
});

const GLASS_DAY_COLOR = new THREE.Color(0x8ea9bd);
const GLASS_NIGHT_COLOR = new THREE.Color(0x1e2c3a);
const GLOW_DAY_COLOR = new THREE.Color(0x2b3642);
const GLOW_NIGHT_COLOR = new THREE.Color(0xffe1b3);

const PALETTE = Object.freeze({
  concreteWarm: "#cfc9be",
  concreteCool: "#b8bec4",
  concreteMid: "#9ea5ac",
  concreteLight: "#d7d0c4",
  brickWarm: "#a67563",
  brickMuted: "#8f6d60",
  darkMetal: "#242930",
  darkMetalSoft: "#323842",
  glassClear: "#e9f1f7",
  glassTintBlue: "#d6e6f2",
  glassTintSlate: "#cbd6df",
  glassLobby: "#dce6ee",
  glowWarm: "#ffd299",
  glowSoft: "#ffe3b8",
  glowAmber: "#ffc47d",
  beaconDay: "#d97706",
  beaconGlow: "#ffb454",
  dimColor: "#48515c",
  highlightRing: "#38bdf8",
  highlightGold: "#fbbf24",
});

/**
 * Compute a deterministic float in [0, 1) from a string seed.
 *
 * Parameters
 * ----------
 * text
 *     Input seed string.
 *
 * Returns
 * -------
 * value
 *     Pseudorandom float in [0, 1).
 */
function hashString(text) {
  let h = 2166136261;
  const s = String(text ?? "lot");
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

/**
 * Produce a deterministic float in [0, 1) from a seed and numeric index.
 *
 * Parameters
 * ----------
 * seed
 *     Base float seed in [0, 1).
 * index
 *     Integer variation index.
 *
 * Returns
 * -------
 * value
 *     Deterministic float in [0, 1).
 */
function seededNoise(seed, index) {
  const x = Math.sin((seed + 0.13) * 127.1 + index * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Blend two hex colors into a new THREE.Color instance.
 *
 * Parameters
 * ----------
 * hexA
 *     First CSS hex color.
 * hexB
 *     Second CSS hex color.
 * t
 *     Blend factor where 0 returns hexA and 1 returns hexB.
 *
 * Returns
 * -------
 * color
 *     Interpolated THREE.Color.
 */
function mixHex(hexA, hexB, t) {
  const c = new THREE.Color(hexA);
  return c.lerp(new THREE.Color(hexB), THREE.MathUtils.clamp(t, 0, 1));
}

/**
 * Compute a subtle desaturated accent color tied to a repository language.
 *
 * Parameters
 * ----------
 * language
 *     Programming language name or null.
 * fallback
 *     Default architectural trim hex color.
 *
 * Returns
 * -------
 * color
 *     Refined THREE.Color suitable for thin crown bands or lobby fascia trims.
 */
function subtleLanguageAccent(language, fallback = "#7d8894") {
  if (!language) return new THREE.Color(fallback);
  const raw = new THREE.Color(getLanguageColor(language));
  const neutral = new THREE.Color(fallback);
  return neutral.lerp(raw, 0.36);
}

/**
 * Map a night parameter that may be boolean or numeric into [0, 1].
 *
 * Parameters
 * ----------
 * night
 *     Boolean flag or numeric blend factor between day (0) and night (1).
 *
 * Returns
 * -------
 * value
 *     Clamped float in [0, 1].
 */
function normalizeNight(night) {
  if (typeof night === "boolean") return night ? 1 : 0;
  const num = Number(night ?? 0);
  if (!Number.isFinite(num)) return 0;
  return THREE.MathUtils.clamp(num, 0, 1);
}

/**
 * Safely attach non-null PBR texture maps from a shared texture descriptor.
 *
 * Parameters
 * ----------
 * material
 *     Three.js material receiving optional texture maps.
 * texSet
 *     Shared texture object containing optional map, normalMap, and roughnessMap.
 */
function applyOptionalMaps(material, texSet) {
  if (!texSet || typeof texSet !== "object") return;
  if (texSet.map) material.map = texSet.map;
  if (texSet.normalMap) material.normalMap = texSet.normalMap;
  if (texSet.roughnessMap) material.roughnessMap = texSet.roughnessMap;
}

/**
 * Safely fetch shared archviz textures without failing in headless environments.
 *
 * Returns
 * -------
 * textures
 *     Dictionary of shared texture descriptors or an empty object.
 */
function loadSharedTextures() {
  try {
    const tex = getArchvizTextures();
    return tex && typeof tex === "object" ? tex : {};
  } catch {
    return {};
  }
}

/**
 * Infer a contemporary waterfront architectural typology for a lot.
 *
 * Parameters
 * ----------
 * lot
 *     Layout lot entry.
 * rankT
 *     Normalized importance score in [0, 1].
 * seed
 *     Deterministic float in [0, 1).
 *
 * Returns
 * -------
 * typology
 *     One of "tower", "research", "loft", or "pavilion".
 */
function resolveTypology(lot, rankT, seed) {
  const declared = String(lot?.typology ?? lot?.archetype ?? lot?.type ?? "").toLowerCase();
  if (TYPOLOGIES.includes(declared)) return declared;
  if (declared === "supertall" || declared === "cylinder" || declared === "skyscraper") return "tower";
  if (declared === "campus" || declared === "science" || declared === "library") return "research";
  if (declared === "heritage" || declared === "warehouse" || declared === "tools" || declared === "cli") return "loft";
  if (declared === "gallery" || declared === "villa" || declared === "docs" || declared === "profile") return "pavilion";

  const lang = String(lot?.node?.language ?? lot?.language ?? "").toLowerCase();
  const isWebOrDocs = /markdown|mdx|html|css|astro|svelte|vue|text/.test(lang);
  const isSystemsOrCli = /rust|go|c\+\+|shell|bash|makefile|dockerfile|nix|zig/.test(lang);
  const isScienceOrLib = /python|julia|r|jupyter|matlab|haskell|ocaml/.test(lang);

  if (rankT >= 0.72) return "tower";
  if (rankT >= 0.44) {
    if (isScienceOrLib) return "research";
    if (isSystemsOrCli) return seed < 0.5 ? "loft" : "research";
    return seed < 0.45 ? "tower" : "research";
  }
  if (rankT >= 0.2) {
    if (isWebOrDocs) return "pavilion";
    return seed < 0.58 ? "loft" : "research";
  }
  return seed < 0.65 ? "pavilion" : "loft";
}

/**
 * Extract a numeric creation year from a lot or its atlas node.
 *
 * Parameters
 * ----------
 * lot
 *     Layout lot entry.
 *
 * Returns
 * -------
 * year
 *     Four-digit year number or null when unavailable.
 */
function extractCreatedYear(lot) {
  const raw = lot?.createdAt ?? lot?.node?.createdAt ?? lot?.node?.created_at ?? null;
  if (raw == null) return null;
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return raw > 10000 ? new Date(raw).getUTCFullYear() : Math.floor(raw);
  }
  const parsed = Date.parse(String(raw));
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).getUTCFullYear();
}

/**
 * Collect normalized lot records from flexible metropolis layout objects.
 *
 * Parameters
 * ----------
 * layout
 *     City layout object containing lots, nodePlacements, or buildings.
 *
 * Returns
 * -------
 * lots
 *     Array of normalized lot descriptors sorted in input order.
 */
function normalizeLots(layout) {
  const rawList = layout?.lots ?? layout?.nodePlacements ?? layout?.buildings ?? [];
  if (!Array.isArray(rawList) || rawList.length === 0) return [];

  const scores = rawList.map((item) => {
    const node = item?.node ?? item ?? {};
    const stars = Math.max(0, Number(node.stars ?? item.stars ?? 0));
    const commits = Math.max(0, Number(node.commits ?? node.commitCount ?? item.commits ?? 0));
    const size = Math.max(0, Number(node.size ?? item.size ?? 0));
    return Math.log1p(stars) * 2.2 + Math.log1p(commits) * 1.1 + Math.log1p(size) * 0.25;
  });
  const maxScore = Math.max(1e-3, ...scores);

  return rawList.map((item, idx) => {
    const node = item?.node ?? null;
    const repoName = String(item?.repoName ?? item?.name ?? node?.name ?? `repo-${idx}`);
    const seed = hashString(repoName);
    const rankT = THREE.MathUtils.clamp(scores[idx] / maxScore, 0, 1);
    const typology = resolveTypology(item, rankT, seed);
    const [minH, maxH] = HEIGHT_RANGES[typology];
    const requestedH = Number(item?.height);
    const height = Number.isFinite(requestedH) && requestedH > 0
      ? THREE.MathUtils.clamp(requestedH, minH * 0.85, maxH * 1.05)
      : THREE.MathUtils.lerp(minH, maxH, Math.pow(rankT, 0.85) * 0.78 + seed * 0.22);

    const width = Math.max(0.75, Number(item?.width ?? item?.w ?? THREE.MathUtils.lerp(1.0, 1.95, rankT * 0.6 + seed * 0.4)));
    const depth = Math.max(0.75, Number(item?.depth ?? item?.d ?? THREE.MathUtils.lerp(1.0, 1.95, rankT * 0.55 + (1 - seed) * 0.45)));
    const x = Number(item?.x ?? 0);
    const y = Number(item?.y ?? item?.elevation ?? item?.baseY ?? 0);
    const z = Number(item?.z ?? 0);
    const rotation = Number(item?.rotation ?? item?.yaw ?? 0);
    const islandId = item?.islandId ?? item?.clusterId ?? item?.districtId ?? node?.clusterId ?? 0;
    const clusterIdx = Number(item?.clusterIdx ?? node?.clusterIdx ?? islandId ?? 0);
    const islandIdx = Number(item?.islandIdx ?? islandId ?? 0);

    return {
      repoName,
      node: node ?? { name: repoName, language: item?.language ?? null },
      x,
      y,
      z,
      width,
      depth,
      height,
      rotation,
      islandId,
      clusterIdx: Number.isFinite(clusterIdx) ? clusterIdx : 0,
      islandIdx: Number.isFinite(islandIdx) ? islandIdx : 0,
      typology,
      rankT,
      seed,
      language: node?.language ?? item?.language ?? null,
      createdYear: extractCreatedYear(item),
    };
  });
}

/**
 * Prepare a BufferGeometry part for non-indexed merging with vertex colors
 * and optional world-space UV scaling for tiled masonry textures.
 *
 * Parameters
 * ----------
 * source
 *     Raw Three.js BufferGeometry instance.
 * matrix
 *     Local-to-world transformation matrix for this part.
 * color
 *     THREE.Color applied uniformly to all vertices in this part.
 * uvScale
 *     Optional world-space UV tiling multiplier for textured surfaces.
 *
 * Returns
 * -------
 * geometry
 *     Transformed non-indexed BufferGeometry containing position, normal, uv, and color.
 */
function preparePart(source, matrix, color, uvScale = 0) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();

  geo.applyMatrix4(matrix);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const count = posAttr.count;

  if (uvScale > 0) {
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i += 1) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const nx = Math.abs(normAttr.getX(i));
      const ny = Math.abs(normAttr.getY(i));
      const nz = Math.abs(normAttr.getZ(i));
      if (ny >= nx && ny >= nz) {
        uvs[i * 2] = x * uvScale;
        uvs[i * 2 + 1] = z * uvScale;
      } else if (nx >= nz) {
        uvs[i * 2] = z * uvScale;
        uvs[i * 2 + 1] = y * uvScale;
      } else {
        uvs[i * 2] = x * uvScale;
        uvs[i * 2 + 1] = y * uvScale;
      }
    }
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  } else if (!geo.attributes.uv) {
    geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }

  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  for (const key of Object.keys(geo.attributes)) {
    if (key !== "position" && key !== "normal" && key !== "uv" && key !== "color") {
      geo.deleteAttribute(key);
    }
  }
  return geo;
}

/**
 * Create a lightweight helper that appends transformed parts to per-material
 * lot geometry buckets.
 *
 * Parameters
 * ----------
 * lotMatrix
 *     Base world matrix positioned and rotated at the lot center.
 * lotLists
 *     Object holding concrete, brick, glass, metal, glow, accent, and beacon arrays.
 *
 * Returns
 * -------
 * adder
 *     Object with addBox, addCylinder, and addBeacon helpers.
 */
function createPartBuilder(lotMatrix, lotLists) {
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpS = new THREE.Vector3(1, 1, 1);
  const tmpP = new THREE.Vector3();
  const tmpE = new THREE.Euler();

  /**
   * Append a geometry transformed relative to the lot origin.
   *
   * Parameters
   * ----------
   * bucket
   *     Target material bucket name.
   * rawGeo
   *     Unplaced Three.js geometry.
   * color
   *     Vertex color for the part.
   * lx
   *     Local X offset.
   * ly
   *     Local Y center offset.
   * lz
   *     Local Z offset.
   * rotY
   *     Optional local Y rotation in radians.
   */
  function push(bucket, rawGeo, color, lx, ly, lz, rotY = 0) {
    tmpP.set(lx, ly, lz);
    tmpE.set(0, rotY, 0);
    tmpQ.setFromEuler(tmpE);
    tmpM.compose(tmpP, tmpQ, tmpS);
    tmpM.premultiply(lotMatrix);
    const uvScale = bucket === "concrete" ? 0.52 : bucket === "brick" ? 0.72 : 0;
    lotLists[bucket].push(preparePart(rawGeo, tmpM, color, uvScale));
  }

  return {
    addBox(bucket, w, h, d, yCenter, color, lx = 0, lz = 0, rotY = 0) {
      push(bucket, new THREE.BoxGeometry(w, h, d), color, lx, yCenter, lz, rotY);
    },
    addCylinder(bucket, rTop, rBottom, h, segments, yCenter, color, lx = 0, lz = 0) {
      push(bucket, new THREE.CylinderGeometry(rTop, rBottom, h, segments), color, lx, yCenter, lz);
    },
    addBeacon(radius, lx, ly, lz, color) {
      push("beacon", new THREE.SphereGeometry(radius, 10, 8), color, lx, ly, lz);
    },
  };
}

/**
 * Add evenly spaced dark anodized vertical mullions around all four faces of a
 * rectangular curtain-wall volume.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * w
 *     Glass volume width.
 * d
 *     Glass volume depth.
 * h
 *     Glass volume height.
 * yCenter
 *     Vertical center coordinate of the glass volume.
 * color
 *     Dark metal vertex color.
 * targetSpacing
 *     Approximate spacing between vertical mullions.
 * finThickness
 *     Cross-sectional width of each mullion.
 * finDepth
 *     Outward projection depth of each mullion.
 * bucket
 *     Target bucket name, defaults to "metal".
 */
function addFacadeMullions(b, w, d, h, yCenter, color, targetSpacing, finThickness, finDepth, bucket = "metal") {
  const countX = Math.max(2, Math.min(7, Math.round(w / targetSpacing)));
  const countZ = Math.max(2, Math.min(7, Math.round(d / targetSpacing)));
  const stepX = w / countX;
  const stepZ = d / countZ;

  for (let i = 0; i <= countX; i += 1) {
    const lx = -w * 0.5 + i * stepX;
    b.addBox(bucket, finThickness, h, finDepth, yCenter, color, lx, d * 0.5 + finDepth * 0.25);
    b.addBox(bucket, finThickness, h, finDepth, yCenter, color, lx, -d * 0.5 - finDepth * 0.25);
  }
  for (let j = 1; j < countZ; j += 1) {
    const lz = -d * 0.5 + j * stepZ;
    b.addBox(bucket, finDepth, h, finThickness, yCenter, color, w * 0.5 + finDepth * 0.25, lz);
    b.addBox(bucket, finDepth, h, finThickness, yCenter, color, -w * 0.5 - finDepth * 0.25, lz);
  }
}

/**
 * Add horizontal floor spandrels and selective warm interior glow strips along
 * a rectangular glass tier.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * w
 *     Glass volume width.
 * d
 *     Glass volume depth.
 * baseY
 *     Bottom elevation of the tier.
 * tierH
 *     Total height of the tier.
 * floorH
 *     Target floor-to-floor height.
 * seed
 *     Building deterministic seed.
 * seedOffset
 *     Numeric offset distinguishing tiers.
 * spandrelBucket
 *     Bucket for horizontal floor slabs ("metal" or "concrete").
 * spandrelCol
 *     Color for floor spandrel bands.
 * spandrelThickness
 *     Vertical height of each spandrel band.
 * glowChance
 *     Probability in [0, 1] that a given floor band emits warm light at night.
 */
function addFloorBandsAndGlow(
  b,
  w,
  d,
  baseY,
  tierH,
  floorH,
  seed,
  seedOffset,
  spandrelBucket,
  spandrelCol,
  spandrelThickness,
  glowChance,
) {
  const floors = Math.max(1, Math.floor(tierH / floorH));
  const stepH = tierH / floors;
  const glowColA = new THREE.Color(PALETTE.glowWarm);
  const glowColB = new THREE.Color(PALETTE.glowSoft);

  for (let f = 0; f < floors; f += 1) {
    const fy = baseY + f * stepH;
    if (f > 0) {
      b.addBox(spandrelBucket, w + 0.036, spandrelThickness, d + 0.036, fy, spandrelCol);
    }
    const r = seededNoise(seed, seedOffset + f * 7 + 3);
    if (r < glowChance) {
      const stripH = Math.min(0.11, stepH * 0.24);
      const stripY = fy + stepH * 0.42;
      const gCol = r < glowChance * 0.5 ? glowColA : glowColB;
      b.addBox("glow", w + 0.008, stripH, d + 0.008, stripY, gCol);
    }
  }
}

/**
 * Pick a concrete tone from the four subtle architectural concrete swatches.
 *
 * Parameters
 * ----------
 * seed
 *     Deterministic float in [0, 1).
 * offset
 *     Optional selection offset.
 *
 * Returns
 * -------
 * color
 *     Architectural concrete THREE.Color.
 */
function pickConcreteColor(seed, offset = 0) {
  const swatches = [
    PALETTE.concreteWarm,
    PALETTE.concreteCool,
    PALETTE.concreteMid,
    PALETTE.concreteLight,
  ];
  const idx = Math.floor(((seed + offset) % 1) * swatches.length) % swatches.length;
  return new THREE.Color(swatches[idx]);
}

/**
 * Build contemporary stepped glass curtain-wall high-rise geometry for tower
 * and supertall flagship repositories.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * lot
 *     Normalized lot descriptor.
 * accent
 *     Subtle language-derived accent THREE.Color.
 */
function buildTower(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const concrete = pickConcreteColor(seed, 0.0);
  const concreteTrim = mixHex(PALETTE.concreteLight, PALETTE.concreteWarm, seed);
  const metal = new THREE.Color(PALETTE.darkMetal);
  const metalSoft = new THREE.Color(PALETTE.darkMetalSoft);
  const glassCol = seed < 0.5 ? new THREE.Color(PALETTE.glassClear) : new THREE.Color(PALETTE.glassTintBlue);
  const lobbyGlow = new THREE.Color(PALETTE.glowAmber);
  const beaconCol = new THREE.Color(PALETTE.beaconGlow);

  // Grounded double-height stone podium with recessed warm lobby glazing
  const plinthH = 0.12;
  const podiumH = THREE.MathUtils.clamp(H * 0.12, 0.52, 0.96);
  const lobbyH = podiumH - plinthH;
  const lobbyY = plinthH + lobbyH * 0.5;

  b.addBox("concrete", w * 1.0, plinthH, d * 1.0, plinthH * 0.5, concrete);
  b.addBox("glass", w * 0.80, lobbyH, d * 0.80, lobbyY, glassCol);
  b.addBox("glow", w * 0.72, lobbyH * 0.42, d * 0.72, plinthH + lobbyH * 0.36, lobbyGlow);

  const pierW = Math.min(w, d) * 0.12;
  const px = w * 0.43;
  const pz = d * 0.43;
  b.addBox("concrete", pierW, lobbyH, pierW, lobbyY, concreteTrim, -px, -pz);
  b.addBox("concrete", pierW, lobbyH, pierW, lobbyY, concreteTrim, px, -pz);
  b.addBox("concrete", pierW, lobbyH, pierW, lobbyY, concreteTrim, -px, pz);
  b.addBox("concrete", pierW, lobbyH, pierW, lobbyY, concreteTrim, px, pz);

  // Cantilevered dark anodized entrance canopy
  const canopyY = plinthH + Math.min(lobbyH * 0.62, 0.42);
  b.addBox("metal", w * 0.56, 0.045, d * 0.24, canopyY, metal, 0, d * 0.54);

  // Podium roof slab with subtle semantic accent fascia line
  const capH = 0.13;
  b.addBox("concrete", w * 0.99, capH, d * 0.99, podiumH + capH * 0.5, concreteTrim);
  b.addBox("accent", w * 1.0, 0.036, d * 1.0, podiumH + capH + 0.018, accent);

  // Stepped curtain-wall shaft tiers with mullions, spandrels, and glow bands
  const shaftBase = podiumH + capH + 0.036;
  const penthouseH = THREE.MathUtils.clamp(H * 0.065, 0.28, 0.52);
  const shaftTotal = Math.max(2.0, H - shaftBase - penthouseH);

  const hasThreeTiers = H >= 6.8;
  const t1H = shaftTotal * (hasThreeTiers ? 0.50 : 0.64);
  const t2H = shaftTotal * (hasThreeTiers ? 0.30 : 0.36);
  const t3H = hasThreeTiers ? shaftTotal * 0.20 : 0;

  const w1 = w * 0.80;
  const d1 = d * 0.80;
  b.addBox("glass", w1, t1H, d1, shaftBase + t1H * 0.5, glassCol);
  addFacadeMullions(b, w1, d1, t1H, shaftBase + t1H * 0.5, metal, 0.34, 0.024, 0.036);
  addFloorBandsAndGlow(b, w1, d1, shaftBase, t1H, 0.42, seed, 10, "metal", metal, 0.042, 0.44);

  // Upper setback terrace slab with thin parapet coping
  const y1 = shaftBase + t1H;
  b.addBox("concrete", w1 + 0.08, 0.085, d1 + 0.08, y1 + 0.042, concreteTrim);

  const w2 = w * 0.64;
  const d2 = d * 0.64;
  const t2Base = y1 + 0.085;
  b.addBox("glass", w2, t2H, d2, t2Base + t2H * 0.5, glassCol);
  addFacadeMullions(b, w2, d2, t2H, t2Base + t2H * 0.5, metal, 0.32, 0.022, 0.032);
  addFloorBandsAndGlow(b, w2, d2, t2Base, t2H, 0.42, seed, 41, "metal", metal, 0.038, 0.40);

  let topY = t2Base + t2H;
  let topW = w2;
  let topD = d2;

  if (hasThreeTiers) {
    b.addBox("concrete", w2 + 0.07, 0.075, d2 + 0.07, topY + 0.037, concreteTrim);
    const t3Base = topY + 0.075;
    const w3 = w * 0.48;
    const d3 = d * 0.48;
    b.addBox("glass", w3, t3H, d3, t3Base + t3H * 0.5, glassCol);
    addFacadeMullions(b, w3, d3, t3H, t3Base + t3H * 0.5, metal, 0.30, 0.02, 0.03);
    addFloorBandsAndGlow(b, w3, d3, t3Base, t3H, 0.40, seed, 73, "metal", metal, 0.036, 0.36);
    topY = t3Base + t3H;
    topW = w3;
    topD = d3;
  }

  // Rooftop parapet and recessed mechanical penthouse
  b.addBox("concrete", topW + 0.06, 0.09, topD + 0.06, topY + 0.045, concrete);
  b.addBox("accent", topW + 0.075, 0.034, topD + 0.075, topY + 0.105, accent);
  const phBase = topY + 0.09;
  b.addBox("metal", topW * 0.68, penthouseH, topD * 0.68, phBase + penthouseH * 0.5, metalSoft);

  // Subtle architectural spire mast and aviation beacon for flagship towers
  if (H >= 5.6) {
    const spireH = THREE.MathUtils.clamp(H * 0.11, 0.55, 1.1);
    const spireBase = phBase + penthouseH;
    b.addCylinder("metal", 0.012, 0.036, spireH, 8, spireBase + spireH * 0.5, metal);
    b.addBeacon(0.056, 0, spireBase + spireH + 0.028, 0, beaconCol);
  }
}

/**
 * Build contemporary concrete and limestone research tower geometry with deep
 * vertical sun-shading fins framing recessed glass bays.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * lot
 *     Normalized lot descriptor.
 * accent
 *     Subtle language-derived accent THREE.Color.
 */
function buildResearch(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const concrete = pickConcreteColor(seed, 0.28);
  const limestone = mixHex(PALETTE.concreteLight, PALETTE.concreteWarm, 0.4 + seed * 0.4);
  const metal = new THREE.Color(PALETTE.darkMetal);
  const glassCol = seed < 0.5 ? new THREE.Color(PALETTE.glassTintSlate) : new THREE.Color(PALETTE.glassClear);
  const lobbyGlow = new THREE.Color(PALETTE.glowSoft);

  // Base plinth and recessed glazed ground level
  const plinthH = 0.12;
  const lobbyH = THREE.MathUtils.clamp(H * 0.15, 0.44, 0.68);
  b.addBox("concrete", w * 0.99, plinthH, d * 0.99, plinthH * 0.5, concrete);
  b.addBox("glass", w * 0.84, lobbyH, d * 0.84, plinthH + lobbyH * 0.5, glassCol);
  b.addBox("glow", w * 0.78, lobbyH * 0.45, d * 0.78, plinthH + lobbyH * 0.36, lobbyGlow);

  // Corner concrete piers and subtle horizontal canopy
  const pW = Math.min(w, d) * 0.13;
  const cx = w * 0.43;
  const cz = d * 0.43;
  const pY = plinthH + lobbyH * 0.5;
  b.addBox("concrete", pW, lobbyH, pW, pY, limestone, -cx, -cz);
  b.addBox("concrete", pW, lobbyH, pW, pY, limestone, cx, -cz);
  b.addBox("concrete", pW, lobbyH, pW, pY, limestone, -cx, cz);
  b.addBox("concrete", pW, lobbyH, pW, pY, limestone, cx, cz);
  b.addBox("metal", w * 0.52, 0.04, d * 0.20, plinthH + lobbyH * 0.72, metal, 0, d * 0.51);

  const bodyBase = plinthH + lobbyH;
  b.addBox("concrete", w * 0.96, 0.09, d * 0.96, bodyBase + 0.045, limestone);

  // Main recessed glass bay volume wrapped by deep vertical concrete fins
  const bodyY0 = bodyBase + 0.09;
  const parapetH = 0.18;
  const bodyH = Math.max(1.2, H - bodyY0 - parapetH);
  const gW = w * 0.86;
  const gD = d * 0.86;

  b.addBox("glass", gW, bodyH, gD, bodyY0 + bodyH * 0.5, glassCol);
  addFloorBandsAndGlow(b, gW, gD, bodyY0, bodyH, 0.46, seed, 19, "concrete", limestone, 0.068, 0.38);
  addFacadeMullions(b, gW, gD, bodyH, bodyY0 + bodyH * 0.5, limestone, 0.28, 0.042, 0.11, "concrete");

  // Rooftop concrete parapet, subtle semantic accent trim, and HVAC screen
  const topY = bodyY0 + bodyH;
  b.addBox("concrete", w * 0.96, parapetH, d * 0.96, topY + parapetH * 0.5, concrete);
  b.addBox("accent", w * 0.97, 0.035, d * 0.97, topY + parapetH + 0.017, accent);
  b.addBox("metal", w * 0.46, 0.22, d * 0.42, topY + parapetH + 0.11, metal, -w * 0.12, -d * 0.08);
}

/**
 * Build photographed brick waterfront warehouse and loft geometry with crisp
 * dark-steel window grids, concrete cornice, and rooftop skylight or HVAC box.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * lot
 *     Normalized lot descriptor.
 * accent
 *     Subtle language-derived accent THREE.Color.
 */
function buildLoft(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const brick = mixHex(PALETTE.brickWarm, PALETTE.brickMuted, seed * 0.85);
  const concrete = pickConcreteColor(seed, 0.55);
  const metal = new THREE.Color(PALETTE.darkMetal);
  const glassCol = new THREE.Color(PALETTE.glassTintSlate);
  const glowCol = new THREE.Color(PALETTE.glowWarm);

  // Ground concrete plinth and brick core
  const plinthH = 0.16;
  const corniceH = 0.14;
  const bodyH = Math.max(1.2, H - plinthH - corniceH);
  const bodyBase = plinthH;
  const bodyY = bodyBase + bodyH * 0.5;

  b.addBox("concrete", w * 0.98, plinthH, d * 0.98, plinthH * 0.5, concrete);
  b.addBox("brick", w * 0.92, bodyH, d * 0.92, bodyY, brick);

  // Crisp dark-steel window bay bands recessed along X and Z facades
  const floors = Math.max(2, Math.floor(bodyH / 0.56));
  const floorH = bodyH / floors;
  const winH = floorH * 0.56;

  for (let f = 0; f < floors; f += 1) {
    const wy = bodyBase + f * floorH + floorH * 0.52;
    const isLit = seededNoise(seed, 60 + f * 5) < 0.42;

    // Glazing ribbon wrapping past brick slightly for clean shadow framing
    b.addBox("glass", w * 0.94, winH, d * 0.72, wy, glassCol);
    b.addBox("glass", w * 0.72, winH, d * 0.94, wy, glassCol);

    if (isLit) {
      b.addBox("glow", w * 0.945, winH * 0.34, d * 0.70, wy - winH * 0.12, glowCol);
      b.addBox("glow", w * 0.70, winH * 0.34, d * 0.945, wy - winH * 0.12, glowCol);
    }

    // Dark-steel frame lintel and sill lines
    b.addBox("metal", w * 0.955, 0.032, d * 0.74, wy + winH * 0.51, metal);
    b.addBox("metal", w * 0.955, 0.032, d * 0.74, wy - winH * 0.51, metal);
    b.addBox("metal", w * 0.74, 0.032, d * 0.955, wy + winH * 0.51, metal);
    b.addBox("metal", w * 0.74, 0.032, d * 0.955, wy - winH * 0.51, metal);
  }

  // Vertical dark-steel window grid mullions
  addFacadeMullions(b, w * 0.92, d * 0.72, bodyH * 0.92, bodyY, metal, 0.34, 0.028, 0.034);
  addFacadeMullions(b, w * 0.72, d * 0.92, bodyH * 0.92, bodyY, metal, 0.34, 0.028, 0.034);

  // Projecting concrete cornice and subtle language fascia trim
  const corniceY = bodyBase + bodyH;
  b.addBox("concrete", w * 1.01, corniceH, d * 1.01, corniceY + corniceH * 0.5, concrete);
  b.addBox("accent", w * 1.02, 0.032, d * 1.02, corniceY + corniceH + 0.016, accent);

  // Rooftop skylight monitor and dark-metal HVAC unit
  const roofY = corniceY + corniceH;
  b.addBox("metal", w * 0.44, 0.12, d * 0.34, roofY + 0.06, metal, -w * 0.14, 0.05);
  b.addBox("glass", w * 0.38, 0.06, d * 0.28, roofY + 0.14, glassCol, -w * 0.14, 0.05);
  b.addBox("metal", w * 0.24, 0.18, d * 0.24, roofY + 0.09, metal, w * 0.24, -d * 0.16);
}

/**
 * Build sleek cantilevered concrete-and-glass waterfront pavilion geometry
 * with wide overhanging roof slab and warm lobby glazing.
 *
 * Parameters
 * ----------
 * b
 *     Lot part builder instance.
 * lot
 *     Normalized lot descriptor.
 * accent
 *     Subtle language-derived accent THREE.Color.
 */
function buildPavilion(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const concrete = pickConcreteColor(seed, 0.75);
  const concreteLight = new THREE.Color(PALETTE.concreteLight);
  const metal = new THREE.Color(PALETTE.darkMetal);
  const glassCol = new THREE.Color(PALETTE.glassClear);
  const lobbyGlow = new THREE.Color(PALETTE.glowSoft);

  // Elevated concrete deck plinth
  const plinthH = 0.14;
  b.addBox("concrete", w * 1.0, plinthH, d * 1.0, plinthH * 0.5, concrete);

  const roofH = 0.13;
  const hasClerestory = H >= 1.95;
  const bodyH = hasClerestory ? (H - plinthH - roofH) * 0.68 : Math.max(0.75, H - plinthH - roofH);
  const bodyY = plinthH + bodyH * 0.5;

  // Recessed transparent lobby glass with subtle warm interior illumination
  const gW = w * 0.78;
  const gD = d * 0.76;
  b.addBox("glass", gW, bodyH, gD, bodyY, glassCol);
  b.addBox("glow", gW * 0.88, bodyH * 0.44, gD * 0.86, plinthH + bodyH * 0.38, lobbyGlow);

  // Crisp perimeter dark-metal window mullions
  addFacadeMullions(b, gW, gD, bodyH, bodyY, metal, 0.38, 0.02, 0.026);

  // Slim corner structural columns supporting the cantilevered roof
  const colW = 0.055;
  const cx = w * 0.46;
  const cz = d * 0.44;
  b.addBox("metal", colW, bodyH, colW, bodyY, metal, -cx, -cz);
  b.addBox("metal", colW, bodyH, colW, bodyY, metal, cx, -cz);
  b.addBox("metal", colW, bodyH, colW, bodyY, metal, -cx, cz);
  b.addBox("metal", colW, bodyH, colW, bodyY, metal, cx, cz);

  // Wide overhanging cantilevered concrete roof slab and subtle fascia trim
  const roofY = plinthH + bodyH;
  b.addBox("concrete", w * 1.12, roofH, d * 1.10, roofY + roofH * 0.5, concreteLight);
  b.addBox("metal", w * 1.13, 0.028, d * 1.11, roofY + 0.02, metal);
  b.addBox("accent", w * 1.13, 0.028, d * 1.11, roofY + roofH + 0.014, accent);

  // Optional upper clerestory gallery volume for taller pavilions
  if (hasClerestory) {
    const clBase = roofY + roofH;
    const clH = Math.max(0.32, H - clBase - 0.09);
    const shiftX = (seed - 0.5) * w * 0.14;
    b.addBox("glass", w * 0.56, clH, d * 0.58, clBase + clH * 0.5, glassCol, shiftX, 0);
    b.addBox("glow", w * 0.48, clH * 0.45, d * 0.50, clBase + clH * 0.42, lobbyGlow, shiftX, 0);
    b.addBox("concrete", w * 0.68, 0.09, d * 0.68, clBase + clH + 0.045, concreteLight, shiftX, 0);
  }
}

/**
 * Append an array of non-indexed BufferGeometries into a master array and
 * return the resulting vertex range.
 *
 * Parameters
 * ----------
 * master
 *     Master array accumulating geometries for merging.
 * cursor
 *     Current vertex offset inside the eventual merged geometry.
 * lotGeos
 *     Per-lot array of prepared non-indexed geometries.
 *
 * Returns
 * -------
 * range
 *     Object with start vertex index, vertex count, and updated cursor.
 */
function appendRange(master, cursor, lotGeos) {
  let count = 0;
  for (const g of lotGeos) {
    master.push(g);
    count += g.attributes.position.count;
  }
  return { start: cursor, count, nextCursor: cursor + count };
}

/**
 * Merge prepared geometry parts into a single BufferGeometry, returning null
 * if no parts were supplied.
 *
 * Parameters
 * ----------
 * parts
 *     Array of prepared non-indexed BufferGeometry instances.
 *
 * Returns
 * -------
 * merged
 *     Single merged BufferGeometry or null.
 */
function mergeBucket(parts) {
  if (!parts.length) return null;
  const merged = parts.length === 1 ? parts[0].clone() : mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/**
 * Build an invisible hitbox mesh for picking and raycasting.
 *
 * Parameters
 * ----------
 * lot
 *     Normalized lot descriptor.
 *
 * Returns
 * -------
 * mesh
 *     Invisible raycastable THREE.Mesh aligned to the building volume.
 */
function createPickHitbox(lot) {
  const geo = new THREE.BoxGeometry(lot.width, lot.height, lot.depth);
  const mat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(lot.x, lot.y + lot.height * 0.5, lot.z);
  mesh.rotation.y = lot.rotation;
  mesh.name = `lot-hitbox-${lot.repoName}`;
  mesh.userData = {
    repoName: lot.repoName,
    repo: lot.node,
    clusterIdx: lot.clusterIdx,
    islandIdx: lot.islandIdx,
    id: lot.repoName,
    kind: "repo",
    meta: {
      repoName: lot.repoName,
      node: lot.node,
      x: lot.x,
      y: lot.y,
      z: lot.z,
      width: lot.width,
      depth: lot.depth,
      height: lot.height,
      islandId: lot.islandId,
    },
  };
  return mesh;
}

/**
 * Dispose all geometries and materials inside a THREE.Group.
 *
 * Parameters
 * ----------
 * target
 *     THREE.Group whose children will be removed and disposed.
 */
function clearGroup(target) {
  while (target.children.length > 0) {
    const child = target.children[0];
    target.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
      else child.material.dispose();
    }
  }
}

/**
 * Build the complete metropolis architectural ensemble from a city layout.
 *
 * Parameters
 * ----------
 * layout
 *     City layout object containing lots, nodePlacements, or buildings.
 * options
 *     Optional settings including initial night level (0 to 1) or dark boolean.
 *
 * Returns
 * -------
 * api
 *     Object with group, beaconsGroup, pickables, lotByName, setYear, setView,
 *     setSearchFilter, setNight, highlightRepo, getVisibleCount, getStats, and dispose.
 */
export function createMetropolisBuildings(layout, options = {}) {
  const initialNight = options.night != null
    ? normalizeNight(options.night)
    : normalizeNight(options.dark ? 1 : 0);

  const lots = normalizeLots(layout);
  const textures = loadSharedTextures();

  const group = new THREE.Group();
  group.name = "metropolis-buildings";

  const beaconsGroup = new THREE.Group();
  beaconsGroup.name = "zoning-landmark-beacons";

  const bucketKeys = ["concrete", "brick", "glass", "metal", "glow", "accent", "beacon"];
  const partArrays = {};
  const cursors = {};
  for (const key of bucketKeys) {
    partArrays[key] = [];
    cursors[key] = 0;
  }

  const lotByName = new Map();
  const lotRecords = [];
  const pickables = [];
  const tmpMatrix = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpEuler = new THREE.Euler();

  const typologyCounts = { tower: 0, research: 0, loft: 0, pavilion: 0 };

  for (const lot of lots) {
    typologyCounts[lot.typology] = (typologyCounts[lot.typology] ?? 0) + 1;
    const accent = subtleLanguageAccent(lot.language);
    const localLists = {
      concrete: [],
      brick: [],
      glass: [],
      metal: [],
      glow: [],
      accent: [],
      beacon: [],
    };

    tmpPos.set(lot.x, lot.y, lot.z);
    tmpEuler.set(0, lot.rotation, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);

    const builder = createPartBuilder(tmpMatrix, localLists);
    if (lot.typology === "tower") buildTower(builder, lot, accent);
    else if (lot.typology === "research") buildResearch(builder, lot, accent);
    else if (lot.typology === "loft") buildLoft(builder, lot, accent);
    else buildPavilion(builder, lot, accent);

    const ranges = {};
    for (const key of bucketKeys) {
      const r = appendRange(partArrays[key], cursors[key], localLists[key]);
      cursors[key] = r.nextCursor;
      ranges[key] = { start: r.start, count: r.count };
    }

    const hitbox = createPickHitbox(lot);
    pickables.push(hitbox);
    group.add(hitbox);

    const record = {
      ...lot,
      hitbox,
      visible: true,
      ranges,
    };
    lotRecords.push(record);
    lotByName.set(lot.repoName, record);
  }

  // Ensure beaconsGroup always contains exactly 1 merged Mesh for test invariants
  if (partArrays.beacon.length === 0) {
    const emptyGeo = new THREE.BoxGeometry(0.001, 0.001, 0.001);
    const m = new THREE.Matrix4().makeTranslation(0, -100, 0);
    partArrays.beacon.push(preparePart(emptyGeo, m, new THREE.Color(PALETTE.beaconDay)));
  }

  const geos = {};
  for (const key of bucketKeys) {
    geos[key] = mergeBucket(partArrays[key]);
  }

  // Architectural PBR concrete material with optional Poly Haven maps
  const concreteMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.05,
    envMapIntensity: 0.95,
  });
  applyOptionalMaps(concreteMat, textures.concrete);

  // Heritage brick loft material with optional Poly Haven maps
  const brickMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.02,
    envMapIntensity: 0.78,
  });
  applyOptionalMaps(brickMat, textures.brick);

  // Reflective curtain-wall physical glass material picking up real HDRI sky and clouds
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: GLASS_DAY_COLOR.clone().lerp(GLASS_NIGHT_COLOR, initialNight),
    vertexColors: true,
    metalness: 0.22,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 0.9,
    envMapIntensity: 2.3,
  });

  // Dark anodized aluminum mullions, spandrels, canopies, and mechanical screens
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.72,
    envMapIntensity: 1.35,
  });

  // Subtle warm interior window-band glow strips active at dusk and night
  const glowMat = new THREE.MeshStandardMaterial({
    color: GLOW_DAY_COLOR.clone().lerp(GLOW_NIGHT_COLOR, initialNight),
    vertexColors: true,
    emissive: new THREE.Color(0xffd299),
    emissiveIntensity: THREE.MathUtils.lerp(0.0, 1.35, initialNight),
    roughness: 0.32,
    metalness: 0.0,
  });

  // Subtle semantic language crown bands and lobby fascia trims
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.62,
    envMapIntensity: 1.2,
  });

  const beaconMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.beaconGlow),
    vertexColors: true,
    emissive: new THREE.Color(PALETTE.beaconGlow),
    emissiveIntensity: THREE.MathUtils.lerp(0.55, 2.6, initialNight),
    roughness: 0.25,
    metalness: 0.1,
  });

  const materials = {
    concrete: concreteMat,
    brick: brickMat,
    glass: glassMat,
    metal: metalMat,
    glow: glowMat,
    accent: accentMat,
    beacon: beaconMat,
  };

  const meshes = {};
  for (const key of ["concrete", "brick", "glass", "metal", "glow", "accent"]) {
    if (!geos[key]) {
      meshes[key] = null;
      continue;
    }
    const mesh = new THREE.Mesh(geos[key], materials[key]);
    mesh.name = `metropolis-${key}`;
    mesh.castShadow = key !== "glow";
    mesh.receiveShadow = key !== "glow";
    group.add(mesh);
    meshes[key] = mesh;
  }

  const beaconsMesh = new THREE.Mesh(geos.beacon, beaconMat);
  beaconsMesh.name = "zoning-landmark-beacons-mesh";
  beaconsGroup.add(beaconsMesh);
  meshes.beacon = beaconsMesh;

  // Cache base vertex arrays so dynamic year, view, and search updates stay zero-allocation
  const tintWeights = {
    concrete: 0.62,
    brick: 0.56,
    glass: 0.30,
    metal: 0.35,
    glow: 0.0,
    accent: 0.85,
    beacon: 0.0,
  };
  const buckets = {};
  for (const key of bucketKeys) {
    buckets[key] = geos[key]
      ? {
          geo: geos[key],
          basePos: new Float32Array(geos[key].attributes.position.array),
          baseCol: new Float32Array(geos[key].attributes.color.array),
          tintWeight: tintWeights[key],
        }
      : null;
  }

  let activeView = "none";
  let activeAtlas = null;
  let activeQuery = "";
  let currentNight = initialNight;
  let visibleCount = lotRecords.length;

  /**
   * Recompute vertex colors across architectural meshes based on the current
   * info view and search filter.
   */
  function applyColors() {
    const query = activeQuery.trim().toLowerCase();
    const hasQuery = query.length > 0;
    const nodes = activeAtlas?.nodes ?? lotRecords.map((r) => r.node);
    const ctx = activeView !== "none" ? viewContext(nodes) : {};
    const tmpCol = new THREE.Color();
    const dimCol = new THREE.Color(PALETTE.dimColor);
    const colorKeys = ["concrete", "brick", "glass", "metal", "accent"];
    const touched = {};

    for (const rec of lotRecords) {
      const hex = activeView !== "none" ? viewColor(rec.node, activeView, ctx, getLanguageColor) : null;
      const matches = !hasQuery
        || rec.repoName.toLowerCase().includes(query)
        || String(rec.language ?? "").toLowerCase().includes(query);

      for (const key of colorKeys) {
        const b = buckets[key];
        const range = rec.ranges[key];
        if (!b || range.count === 0) continue;

        const attr = b.geo.attributes.color.array;
        const base = b.baseCol;
        const end = range.start + range.count;

        if (hex) tmpCol.set(hex);

        for (let v = range.start; v < end; v += 1) {
          const i3 = v * 3;
          let r = base[i3];
          let g = base[i3 + 1];
          let bl = base[i3 + 2];

          if (hex && b.tintWeight > 0) {
            const w = b.tintWeight;
            r = r + (tmpCol.r - r) * w;
            g = g + (tmpCol.g - g) * w;
            bl = bl + (tmpCol.b - bl) * w;
          }

          if (hasQuery && !matches) {
            r = r * 0.28 + dimCol.r * 0.45;
            g = g * 0.28 + dimCol.g * 0.45;
            bl = bl * 0.28 + dimCol.b * 0.45;
          } else if (hasQuery && matches) {
            r = Math.min(1, r * 1.18 + 0.05);
            g = Math.min(1, g * 1.18 + 0.05);
            bl = Math.min(1, bl * 1.18 + 0.03);
          }

          attr[i3] = r;
          attr[i3 + 1] = g;
          attr[i3 + 2] = bl;
        }
        touched[key] = true;
      }
    }

    for (const key of colorKeys) {
      if (touched[key] && buckets[key]) {
        buckets[key].geo.attributes.color.needsUpdate = true;
      }
    }
  }

  /**
   * Toggle visibility of repositories created on or before the target year.
   *
   * Parameters
   * ----------
   * year
   *     Maximum year to show, or null to show every repository.
   *
   * Returns
   * -------
   * count
   *     Number of repositories currently visible.
   */
  function setYear(year) {
    const showAll = year == null || !Number.isFinite(Number(year));
    const cutoff = showAll ? Infinity : Number(year);
    const touched = {};
    let count = 0;

    for (const rec of lotRecords) {
      const shouldShow = showAll || rec.createdYear == null || rec.createdYear <= cutoff;
      if (shouldShow) count += 1;
      if (shouldShow === rec.visible) continue;

      rec.visible = shouldShow;
      rec.hitbox.visible = shouldShow;

      for (const key of bucketKeys) {
        const b = buckets[key];
        const range = rec.ranges[key];
        if (!b || range.count === 0) continue;

        const pos = b.geo.attributes.position.array;
        const base = b.basePos;
        const end = range.start + range.count;

        for (let v = range.start; v < end; v += 1) {
          const i3 = v * 3;
          if (shouldShow) {
            pos[i3] = base[i3];
            pos[i3 + 1] = base[i3 + 1];
            pos[i3 + 2] = base[i3 + 2];
          } else {
            pos[i3] = rec.x;
            pos[i3 + 1] = rec.y;
            pos[i3 + 2] = rec.z;
          }
        }
        touched[key] = true;
      }
    }

    for (const key of bucketKeys) {
      if (touched[key] && buckets[key]) {
        buckets[key].geo.attributes.position.needsUpdate = true;
        buckets[key].geo.computeBoundingSphere();
      }
    }

    visibleCount = count;
    return visibleCount;
  }

  /**
   * Apply an informational tinting mode to all buildings.
   *
   * Parameters
   * ----------
   * view
   *     View name: "none", "zones", "activity", "stars", "issues", "age", or "language".
   * atlas
   *     Optional atlas object providing the full node list for scale normalization.
   */
  function setView(view, atlas = null) {
    activeView = view || "none";
    if (atlas) activeAtlas = atlas;
    applyColors();
  }

  /**
   * Highlight repositories matching a search query and dim non-matching lots.
   *
   * Parameters
   * ----------
   * query
   *     Search string matching repository name or language.
   */
  function setSearchFilter(query) {
    activeQuery = String(query ?? "");
    applyColors();
  }

  /**
   * Update the day-to-night lighting state for curtain-wall glass, warm
   * interior glow strips, and rooftop aviation beacons.
   *
   * Parameters
   * ----------
   * night
   *     Boolean night flag or numeric blend factor in [0, 1].
   */
  function setNight(night) {
    currentNight = normalizeNight(night);
    glassMat.color.copy(GLASS_DAY_COLOR).lerp(GLASS_NIGHT_COLOR, currentNight);
    glowMat.color.copy(GLOW_DAY_COLOR).lerp(GLOW_NIGHT_COLOR, currentNight);
    glowMat.emissiveIntensity = THREE.MathUtils.lerp(0.0, 1.35, currentNight);
    beaconMat.emissiveIntensity = THREE.MathUtils.lerp(0.55, 2.6, currentNight);
  }

  /**
   * Populate a highlight group with a glowing cyan and gold ring plus a
   * vertical light beam around the selected repository.
   *
   * Parameters
   * ----------
   * repoName
   *     Name of the repository to highlight, or null to clear.
   * highlightGroup
   *     THREE.Group that receives the highlight meshes.
   */
  function highlightRepo(repoName, highlightGroup) {
    if (!highlightGroup) return;
    clearGroup(highlightGroup);
    if (!repoName) return;

    const rec = lotByName.get(repoName);
    if (!rec) return;

    const outerR = Math.hypot(rec.width, rec.depth) * 0.56 + 0.16;

    const baseRingGeo = new THREE.RingGeometry(outerR - 0.11, outerR + 0.08, 40);
    baseRingGeo.rotateX(-Math.PI * 0.5);
    const baseRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.highlightRing),
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const baseRing = new THREE.Mesh(baseRingGeo, baseRingMat);
    baseRing.position.set(rec.x, rec.y + 0.04, rec.z);
    highlightGroup.add(baseRing);

    const haloGeo = new THREE.TorusGeometry(outerR * 0.92, 0.045, 10, 40);
    haloGeo.rotateX(Math.PI * 0.5);
    const haloMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.highlightGold),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, haloMat);
    halo.position.set(rec.x, rec.y + rec.height + 0.25, rec.z);
    highlightGroup.add(halo);

    const beamH = Math.max(3.5, rec.height * 1.45);
    const beamGeo = new THREE.CylinderGeometry(outerR * 0.16, outerR * 0.62, beamH, 24, 1, true);
    const beamMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(PALETTE.highlightRing),
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(rec.x, rec.y + beamH * 0.5, rec.z);
    highlightGroup.add(beam);
  }

  /**
   * Return the current count of visible repositories.
   *
   * Returns
   * -------
   * count
   *     Number of visible repositories.
   */
  function getVisibleCount() {
    return visibleCount;
  }

  /**
   * Return summary statistics for the built metropolis architecture.
   *
   * Returns
   * -------
   * stats
   *     Object containing total count, visible count, draw calls, night level,
   *     and typology breakdown.
   */
  function getStats() {
    let drawCalls = 0;
    for (const key of bucketKeys) {
      if (meshes[key]) drawCalls += 1;
    }
    return {
      total: lotRecords.length,
      visible: visibleCount,
      drawCalls,
      night: currentNight,
      typologies: { ...typologyCounts },
    };
  }

  /**
   * Dispose every GPU geometry and material owned by this builder without
   * disposing shared PBR textures.
   */
  function dispose() {
    for (const key of bucketKeys) {
      if (geos[key]) geos[key].dispose();
      materials[key].dispose();
    }
    for (const p of pickables) {
      p.geometry.dispose();
      p.material.dispose();
    }
  }

  return {
    group,
    beaconsGroup,
    pickables,
    lotByName,
    setYear,
    setView,
    setSearchFilter,
    setNight,
    highlightRepo,
    getVisibleCount,
    getStats,
    dispose,
  };
}

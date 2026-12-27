/**
 * Metropolis architectural builder with a procedural world-space PBR facade
 * shader, five sculptural typologies, merged draw calls, picking hitboxes,
 * and dynamic timeline, view, search, night, and selection controls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { getLanguageColor } from "../../kit/builders.js";
import { viewColor, viewContext } from "../city/zones.js";

const FACADE_CACHE_KEY = "metro-facade-v1";
const TYPOLOGIES = ["supertall", "cylinder", "pavilion", "heritage", "villa"];

const HEIGHT_RANGES = Object.freeze({
  supertall: Object.freeze([4.5, 10.5]),
  cylinder: Object.freeze([3.4, 7.2]),
  pavilion: Object.freeze([1.6, 3.2]),
  heritage: Object.freeze([2.0, 4.4]),
  villa: Object.freeze([1.1, 2.0]),
});

const PALETTE = Object.freeze({
  limestone: "#dfd7c8",
  warmStone: "#d2c5b0",
  concrete: "#c9cdd2",
  darkConcrete: "#8c949e",
  slateRoof: "#46505c",
  copperRoof: "#5c8073",
  terracotta: "#b86b4f",
  terracottaWall: "#d49a79",
  sandstone: "#d6b892",
  stucco: "#ebe3d5",
  greenery: "#527a4d",
  greeneryLight: "#6a9160",
  glassBlue: "#7ea8c7",
  glassTeal: "#6fa3b0",
  glassSlate: "#75899e",
  glassBronze: "#948578",
  lobbyGlass: "#3a4d5f",
  steelTrim: "#9aa5b1",
  darkSteel: "#4f5966",
  beaconDay: "#d97706",
  beaconGlow: "#ffb454",
  dimColor: "#48515c",
  highlightRing: "#38bdf8",
  highlightGold: "#fbbf24",
});

/**
 * Deterministic hash in [0, 1) from a string seed.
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
 *     Refined THREE.Color suitable for roof trim, fins, or subtle glass tint.
 */
function subtleLanguageAccent(language, fallback = PALETTE.steelTrim) {
  if (!language) return new THREE.Color(fallback);
  const raw = new THREE.Color(getLanguageColor(language));
  const neutral = new THREE.Color(fallback);
  return neutral.lerp(raw, 0.42);
}

/**
 * Infer a sculptural architectural typology when a lot does not declare one.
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
 *     One of "supertall", "cylinder", "pavilion", "heritage", or "villa".
 */
function resolveTypology(lot, rankT, seed) {
  const declared = String(lot?.typology ?? lot?.archetype ?? lot?.type ?? "").toLowerCase();
  if (TYPOLOGIES.includes(declared)) return declared;
  if (rankT >= 0.82) return seed < 0.72 ? "supertall" : "cylinder";
  if (rankT >= 0.62) return seed < 0.48 ? "cylinder" : "supertall";
  if (rankT >= 0.38) return seed < 0.5 ? "pavilion" : "heritage";
  if (rankT >= 0.18) return seed < 0.58 ? "heritage" : "pavilion";
  return seed < 0.7 ? "villa" : "heritage";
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
 *     Array of normalized lot descriptors sorted in deterministic order.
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

    const width = Math.max(0.7, Number(item?.width ?? item?.w ?? THREE.MathUtils.lerp(0.95, 1.95, rankT * 0.6 + seed * 0.4)));
    const depth = Math.max(0.7, Number(item?.depth ?? item?.d ?? THREE.MathUtils.lerp(0.95, 1.95, rankT * 0.55 + (1 - seed) * 0.45)));
    const x = Number(item?.x ?? 0);
    const y = Number(item?.y ?? item?.elevation ?? item?.baseY ?? 0);
    const z = Number(item?.z ?? 0);
    const rotation = Number(item?.rotation ?? item?.yaw ?? 0);
    const islandId = item?.islandId ?? item?.clusterId ?? item?.districtId ?? node?.clusterId ?? 0;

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
      typology,
      rankT,
      seed,
      language: node?.language ?? item?.language ?? null,
      createdYear: extractCreatedYear(item),
    };
  });
}

/**
 * Prepare a BufferGeometry part for non-indexed merging with vertex colors.
 *
 * Parameters
 * ----------
 * source
 *     Raw Three.js BufferGeometry instance.
 * matrix
 *     Local-to-world transformation matrix for this part.
 * color
 *     THREE.Color applied uniformly to all vertices in this part.
 *
 * Returns
 * -------
 * geometry
 *     Transformed non-indexed BufferGeometry containing position, normal, uv, and color.
 */
function preparePart(source, matrix, color) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();

  geo.applyMatrix4(matrix);
  if (!geo.attributes.normal) geo.computeVertexNormals();
  const count = geo.attributes.position.count;
  if (!geo.attributes.uv) {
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
 * Create a lightweight helper that appends transformed parts to a lot bucket.
 *
 * Parameters
 * ----------
 * lotMatrix
 *     Base world matrix positioned and rotated at the lot center.
 * lotLists
 *     Object holding solid, glass, accent, and beacon geometry arrays.
 *
 * Returns
 * -------
 * adder
 *     Object with addBox, addCylinder, addCone, addDome, addRoofHip, and addBeacon.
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
   *     Target array name: "solid", "glass", "accent", or "beacon".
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
    lotLists[bucket].push(preparePart(rawGeo, tmpM, color));
  }

  return {
    addBox(bucket, w, h, d, yCenter, color, lx = 0, lz = 0, rotY = 0) {
      push(bucket, new THREE.BoxGeometry(w, h, d), color, lx, yCenter, lz, rotY);
    },
    addCylinder(bucket, rTop, rBottom, h, segments, yCenter, color, lx = 0, lz = 0) {
      push(bucket, new THREE.CylinderGeometry(rTop, rBottom, h, segments), color, lx, yCenter, lz);
    },
    addCone(bucket, radius, h, segments, yCenter, color, lx = 0, lz = 0) {
      push(bucket, new THREE.ConeGeometry(radius, h, segments), color, lx, yCenter, lz);
    },
    addDome(radius, yBase, color, scaleY = 0.72) {
      const g = new THREE.SphereGeometry(radius, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
      g.scale(1, scaleY, 1);
      push("glass", g, color, 0, yBase, 0);
    },
    addRoofHip(bucket, w, h, d, yBase, color, lx = 0, lz = 0) {
      const g = new THREE.ConeGeometry(1, h, 4);
      g.rotateY(Math.PI * 0.25);
      g.scale(w * Math.SQRT1_2, 1, d * Math.SQRT1_2);
      push(bucket, g, color, lx, yBase + h * 0.5, lz);
    },
    addBeacon(radius, lx, ly, lz, color) {
      push("beacon", new THREE.SphereGeometry(radius, 10, 8), color, lx, ly, lz);
    },
  };
}

/**
 * Build sculptural geometry parts for a supertall landmark tower.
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
function buildSupertall(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const stone = mixHex(PALETTE.limestone, PALETTE.concrete, 0.35 + seed * 0.3);
  const darkMetal = new THREE.Color(PALETTE.darkSteel);
  const glassTint = mixHex(
    seed < 0.5 ? PALETTE.glassBlue : PALETTE.glassTeal,
    accent.getStyle ? `#${accent.getHexString()}` : PALETTE.glassBlue,
    0.22,
  );
  const lobbyCol = new THREE.Color(PALETTE.lobbyGlass);
  const greenCol = new THREE.Color(PALETTE.greenery);
  const beaconCol = new THREE.Color(PALETTE.beaconGlow);

  const podiumH = THREE.MathUtils.clamp(H * 0.11, 0.42, 0.85);
  const plinthH = 0.14;
  b.addBox("solid", w * 1.0, plinthH, d * 1.0, plinthH * 0.5, stone);

  // Recessed glazed lobby framed by four structural corner columns
  const lobbyH = podiumH - plinthH;
  const lobbyY = plinthH + lobbyH * 0.5;
  b.addBox("glass", w * 0.78, lobbyH, d * 0.78, lobbyY, lobbyCol);
  const colW = Math.min(w, d) * 0.12;
  const cx = w * 0.42;
  const cz = d * 0.42;
  b.addBox("solid", colW, lobbyH, colW, lobbyY, stone, -cx, -cz);
  b.addBox("solid", colW, lobbyH, colW, lobbyY, stone, cx, -cz);
  b.addBox("solid", colW, lobbyH, colW, lobbyY, stone, -cx, cz);
  b.addBox("solid", colW, lobbyH, colW, lobbyY, stone, cx, cz);

  // Podium cap slab and subtle language lobby fin
  const capH = 0.14;
  b.addBox("solid", w * 0.98, capH, d * 0.98, podiumH + capH * 0.5, stone);
  b.addBox("accent", w * 0.99, 0.045, d * 0.99, podiumH + capH + 0.022, accent);

  // Three setback reflective glass curtain-wall tiers
  const baseShaftY = podiumH + capH;
  const shaftTotal = H - baseShaftY - 1.05;
  const t1H = Math.max(1.2, shaftTotal * 0.52);
  const t2H = Math.max(0.85, shaftTotal * 0.30);
  const t3H = Math.max(0.55, shaftTotal * 0.18);

  b.addBox("glass", w * 0.80, t1H, d * 0.80, baseShaftY + t1H * 0.5, glassTint);
  const y1 = baseShaftY + t1H;
  // Sky-garden terrace rim between lower and mid shaft
  b.addBox("solid", w * 0.84, 0.09, d * 0.84, y1 + 0.045, stone);
  b.addBox("solid", w * 0.78, 0.05, d * 0.78, y1 + 0.115, greenCol);

  b.addBox("glass", w * 0.64, t2H, d * 0.64, y1 + 0.09 + t2H * 0.5, glassTint);
  const y2 = y1 + 0.09 + t2H;
  b.addBox("accent", w * 0.67, 0.055, d * 0.67, y2 + 0.027, accent);

  b.addBox("glass", w * 0.48, t3H, d * 0.48, y2 + 0.055 + t3H * 0.5, glassTint);
  const y3 = y2 + 0.055 + t3H;

  // Mechanical penthouse crown
  const crownH = 0.28;
  b.addBox("solid", w * 0.40, crownH, d * 0.40, y3 + crownH * 0.5, darkMetal);
  b.addBox("accent", w * 0.43, 0.05, d * 0.43, y3 + crownH + 0.025, accent);

  // Tapered architectural spire and glowing aviation beacon tip
  const spireBase = y3 + crownH + 0.05;
  const spireH = THREE.MathUtils.clamp(H * 0.13, 0.75, 1.35);
  b.addCylinder("accent", 0.015, Math.min(w, d) * 0.055, spireH, 8, spireBase + spireH * 0.5, accent);
  b.addBeacon(0.068, 0, spireBase + spireH + 0.03, 0, beaconCol);
}

/**
 * Build sculptural geometry parts for a cylindrical glass-and-steel tower.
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
function buildCylinder(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const radius = Math.min(w, d) * 0.46;
  const concrete = mixHex(PALETTE.concrete, PALETTE.limestone, 0.35);
  const glassTint = mixHex(
    seed < 0.5 ? PALETTE.glassTeal : PALETTE.glassBlue,
    accent.getStyle ? `#${accent.getHexString()}` : PALETTE.glassTeal,
    0.2,
  );
  const beaconCol = new THREE.Color(PALETTE.beaconGlow);

  // Podium base
  const plinthH = 0.24;
  b.addCylinder("solid", radius * 1.06, radius * 1.12, plinthH, 20, plinthH * 0.5, concrete);
  b.addCylinder("accent", radius * 1.08, radius * 1.08, 0.045, 20, plinthH + 0.022, accent);

  // Main cylindrical glass shaft
  const shaftBase = plinthH + 0.045;
  const shaftH = H - shaftBase - radius * 0.65;
  b.addCylinder("glass", radius * 0.88, radius * 0.94, shaftH, 22, shaftBase + shaftH * 0.5, glassTint);

  // Cantilevered balcony ring slabs spaced along the shaft
  const ringCount = Math.max(3, Math.floor(shaftH / 0.85));
  for (let i = 1; i <= ringCount; i += 1) {
    const t = i / (ringCount + 0.4);
    const ry = shaftBase + shaftH * t;
    const rAtY = THREE.MathUtils.lerp(radius * 0.94, radius * 0.88, t);
    b.addCylinder("solid", rAtY + 0.09, rAtY + 0.06, 0.055, 22, ry, concrete);
  }

  // Crown collar and glass dome
  const collarY = shaftBase + shaftH;
  b.addCylinder("accent", radius * 0.92, radius * 0.92, 0.08, 22, collarY + 0.04, accent);
  b.addDome(radius * 0.82, collarY + 0.06, glassTint, 0.68);
  b.addBeacon(0.052, 0, collarY + 0.06 + radius * 0.82 * 0.68 + 0.03, 0, beaconCol);
}

/**
 * Build sculptural geometry parts for a cantilevered modern pavilion.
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
  const concrete = mixHex(PALETTE.concrete, PALETTE.limestone, 0.25 + seed * 0.25);
  const darkBase = new THREE.Color(PALETTE.darkConcrete);
  const glassTint = mixHex(PALETTE.glassSlate, `#${accent.getHexString()}`, 0.16);
  const greenCol = new THREE.Color(PALETTE.greeneryLight);

  const plinthH = 0.16;
  b.addBox("solid", w * 0.98, plinthH, d * 0.98, plinthH * 0.5, darkBase);

  const floorCount = H > 2.3 ? 3 : 2;
  const bodyH = H - plinthH - 0.26;
  const floorH = bodyH / floorCount;

  let curY = plinthH;
  for (let i = 0; i < floorCount; i += 1) {
    const recessed = i % 2 === 0;
    const gScale = recessed ? 0.80 : 0.88;
    const plateOffset = recessed ? 0.0 : (seed - 0.5) * 0.12;
    b.addBox("glass", w * gScale, floorH * 0.86, d * gScale, curY + floorH * 0.43, glassTint, plateOffset * w * 0.4, 0);
    // Cantilevered concrete floor plate
    const plateW = recessed ? w * 0.96 : w * 1.02;
    const plateD = recessed ? d * 0.96 : d * 0.92;
    b.addBox("solid", plateW, floorH * 0.16, plateD, curY + floorH * 0.92, concrete, plateOffset * w * 0.5, 0);
    curY += floorH;
  }

  // Thin language accent fascia on top cantilevered slab
  b.addBox("accent", w * 0.98, 0.04, d * 0.94, curY + 0.02, accent);

  // Rooftop greenery strip and glass skylight atrium
  b.addBox("solid", w * 0.28, 0.07, d * 0.72, curY + 0.075, greenCol, -w * 0.26, 0);
  b.addBox("glass", w * 0.44, 0.22, d * 0.54, curY + 0.15, glassTint, w * 0.14, 0);
  b.addBox("accent", w * 0.46, 0.035, d * 0.56, curY + 0.27, accent, w * 0.14, 0);
}

/**
 * Build sculptural geometry parts for a heritage masonry building.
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
function buildHeritage(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const limestone = new THREE.Color(PALETTE.limestone);
  const wallCol = mixHex(PALETTE.sandstone, PALETTE.terracottaWall, 0.25 + seed * 0.5);
  const roofCol = seed < 0.5 ? new THREE.Color(PALETTE.slateRoof) : new THREE.Color(PALETTE.copperRoof);
  const glassCol = mixHex(PALETTE.glassBronze, PALETTE.lobbyGlass, 0.3);

  const baseH = Math.min(0.68, H * 0.26);
  const roofH = THREE.MathUtils.clamp(H * 0.22, 0.42, 0.78);
  const upperH = Math.max(0.75, H - baseH - roofH);

  // Rusticated limestone base with recessed entrance glazing
  b.addBox("solid", w * 0.96, baseH, d * 0.96, baseH * 0.5, limestone);
  b.addBox("glass", w * 0.52, baseH * 0.72, d * 0.985, baseH * 0.36, glassCol);
  b.addBox("solid", w * 1.02, 0.08, d * 1.02, baseH + 0.04, limestone);

  // Upper terracotta/sandstone storeys with subtle glazed window bays
  const upperBase = baseH + 0.08;
  b.addBox("solid", w * 0.90, upperH, d * 0.90, upperBase + upperH * 0.5, wallCol);
  b.addBox("glass", w * 0.92, upperH * 0.72, d * 0.74, upperBase + upperH * 0.52, glassCol);
  b.addBox("glass", w * 0.74, upperH * 0.72, d * 0.92, upperBase + upperH * 0.52, glassCol);

  // Projecting stone cornice below the hipped roof
  const corniceY = upperBase + upperH;
  b.addBox("solid", w * 1.02, 0.1, d * 1.02, corniceY + 0.05, limestone);
  b.addBox("accent", w * 1.03, 0.035, d * 1.03, corniceY + 0.115, accent);

  // Hipped slate or copper roof
  b.addRoofHip("solid", w * 1.04, roofH, d * 1.04, corniceY + 0.11, roofCol);
}

/**
 * Build sculptural geometry parts for a tiered coastal villa residence.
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
function buildVilla(b, lot, accent) {
  const { width: w, depth: d, height: H, seed } = lot;
  const stucco = mixHex(PALETTE.stucco, PALETTE.warmStone, seed * 0.35);
  const stoneBase = new THREE.Color(PALETTE.warmStone);
  const terracotta = new THREE.Color(PALETTE.terracotta);
  const glassCol = mixHex(PALETTE.glassBlue, PALETTE.glassBronze, 0.45);
  const greenCol = new THREE.Color(PALETTE.greeneryLight);

  const plinthH = 0.14;
  const roofH = THREE.MathUtils.clamp(H * 0.28, 0.28, 0.48);
  const wallTotal = Math.max(0.62, H - plinthH - roofH);
  const lowerH = wallTotal * 0.58;
  const upperH = wallTotal * 0.42;

  b.addBox("solid", w * 0.96, plinthH, d * 0.96, plinthH * 0.5, stoneBase);
  b.addBox("solid", w * 0.88, lowerH, d * 0.86, plinthH + lowerH * 0.5, stucco);
  b.addBox("glass", w * 0.90, lowerH * 0.52, d * 0.62, plinthH + lowerH * 0.48, glassCol);

  // Upper tiered volume with small terrace garden patch
  const tY = plinthH + lowerH;
  b.addBox("solid", w * 0.62, upperH, d * 0.66, tY + upperH * 0.5, stucco, -w * 0.1, -d * 0.05);
  b.addBox("glass", w * 0.64, upperH * 0.56, d * 0.44, tY + upperH * 0.52, glassCol, -w * 0.1, -d * 0.05);
  b.addBox("solid", w * 0.22, 0.06, d * 0.54, tY + 0.03, greenCol, w * 0.30, 0);

  // Terracotta pitched roofs with overhanging eaves and subtle language ridge trim
  b.addRoofHip("solid", w * 0.96, roofH * 0.58, d * 0.94, tY - 0.02, terracotta);
  b.addBox("accent", w * 0.66, 0.035, d * 0.70, tY + upperH + 0.015, accent, -w * 0.1, -d * 0.05);
  const upperRoofY = tY + upperH + 0.02;
  b.addRoofHip("solid", w * 0.70, roofH * 0.76, d * 0.72, upperRoofY, terracotta, -w * 0.1, -d * 0.05);
}

/**
 * Create the custom world-space PBR architectural facade glass material.
 *
 * Parameters
 * ----------
 * initialNight
 *     Initial night factor in [0, 1].
 *
 * Returns
 * -------
 * result
 *     Object containing the MeshStandardMaterial and uniforms handle.
 */
function createFacadeGlassMaterial(initialNight = 0) {
  const uniforms = {
    uNight: { value: THREE.MathUtils.clamp(initialNight, 0, 1) },
  };

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.18,
    metalness: 0.62,
    envMapIntensity: 1.45,
  });

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = uniforms.uNight;

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vWorldPos;
varying vec3 vWorldNorm;`,
      )
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
vec4 metroWp = modelMatrix * vec4(transformed, 1.0);
vWorldPos = metroWp.xyz;
vWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
uniform float uNight;
varying vec3 vWorldPos;
varying vec3 vWorldNorm;

float metroHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}`,
      )
      .replace(
        "#include <opaque_fragment>",
        `{
  vec3 mN = normalize(vWorldNorm);
  float isVertical = step(abs(mN.y), 0.5);
  float horizCoord = abs(mN.x) > abs(mN.z) ? vWorldPos.z : vWorldPos.x;

  float floorScale = 2.6;
  float bayScale = 2.4;
  float fy = vWorldPos.y * floorScale;
  float fx = horizCoord * bayScale;

  vec2 cell = vec2(floor(fx), floor(fy));
  vec2 localUv = fract(vec2(fx, fy));

  float h1 = metroHash(cell + vec2(3.1, 7.3));
  float h2 = metroHash(cell * 1.37 + vec2(19.4, 5.2));
  float hBand = metroHash(vec2(cell.y, floor(vWorldPos.x * 0.4 + vWorldPos.z * 0.4)));

  // Crisp horizontal floor-slab spandrels and vertical metallic mullions
  float spandrel = 1.0 - smoothstep(0.14, 0.21, localUv.y) * (1.0 - smoothstep(0.86, 0.93, localUv.y));
  float mullion = 1.0 - smoothstep(0.06, 0.11, localUv.x) * (1.0 - smoothstep(0.89, 0.94, localUv.x));
  float frameMask = max(spandrel, mullion * 0.92);

  // Subtle recessed room depth and curtain variation
  float blindDrop = smoothstep(0.45 + h2 * 0.45, 0.52 + h2 * 0.45, localUv.y);
  vec3 skyTint = mix(vec3(0.46, 0.66, 0.86), vec3(0.76, 0.86, 0.96), smoothstep(0.0, 7.0, vWorldPos.y));
  vec3 roomDark = mix(vec3(0.08, 0.12, 0.18), vec3(0.18, 0.24, 0.31), h1);
  vec3 dayPane = mix(roomDark, skyTint, 0.36 + 0.22 * (1.0 - blindDrop));
  vec3 spandrelCol = vec3(0.24, 0.27, 0.31) * (0.85 + 0.25 * hBand);

  // Soft ground ambient occlusion darkening near street level
  float groundAo = mix(0.62, 1.0, smoothstep(0.0, 1.65, vWorldPos.y));

  // Warm golden illuminated office windows at dusk and night
  float litChance = mix(0.15, 0.72, smoothstep(0.15, 0.85, uNight));
  float isLit = step(1.0 - litChance, h1) * step(0.22, localUv.y);
  float glowShape = (1.0 - frameMask) * (1.0 - blindDrop * 0.45);
  vec3 warmColor = mix(vec3(1.0, 0.66, 0.28), vec3(1.0, 0.88, 0.64), h2);
  vec3 nightGlow = warmColor * isLit * glowShape * uNight * (0.85 + 0.55 * h2);

  vec3 facadeBase = mix(outgoingLight * 0.55 + dayPane * 0.65, spandrelCol, frameMask);
  float nightDim = mix(1.0, 0.38, uNight);
  vec3 finalVert = facadeBase * groundAo * nightDim + nightGlow;
  outgoingLight = mix(outgoingLight * groundAo * mix(1.0, 0.52, uNight), finalVert, isVertical);
}
#include <opaque_fragment>`,
      );
  };

  material.customProgramCacheKey = () => FACADE_CACHE_KEY;
  material.needsUpdate = true;

  return { material, uniforms };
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
 * Build an empty invisible hitbox geometry for picking and raycasting.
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
 *     Optional settings including initial night level (0 to 1).
 *
 * Returns
 * -------
 * api
 *     Object with group, beaconsGroup, pickables, lotByName, setYear, setView,
 *     setSearchFilter, setNight, highlightRepo, getVisibleCount, getStats, and dispose.
 */
export function createMetropolisBuildings(layout, options = {}) {
  const initialNight = THREE.MathUtils.clamp(Number(options.night ?? 0), 0, 1);
  const lots = normalizeLots(layout);

  const group = new THREE.Group();
  group.name = "metropolis-buildings";

  const beaconsGroup = new THREE.Group();
  beaconsGroup.name = "zoning-landmark-beacons";

  const solidParts = [];
  const glassParts = [];
  const accentParts = [];
  const beaconParts = [];

  let solidCursor = 0;
  let glassCursor = 0;
  let accentCursor = 0;
  let beaconCursor = 0;

  const lotByName = new Map();
  const lotRecords = [];
  const pickables = [];
  const tmpMatrix = new THREE.Matrix4();
  const tmpQuat = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const tmpScale = new THREE.Vector3(1, 1, 1);
  const tmpEuler = new THREE.Euler();

  const typologyCounts = { supertall: 0, cylinder: 0, pavilion: 0, heritage: 0, villa: 0 };

  for (const lot of lots) {
    typologyCounts[lot.typology] = (typologyCounts[lot.typology] ?? 0) + 1;
    const accent = subtleLanguageAccent(lot.language);
    const localLists = { solid: [], glass: [], accent: [], beacon: [] };

    tmpPos.set(lot.x, lot.y, lot.z);
    tmpEuler.set(0, lot.rotation, 0);
    tmpQuat.setFromEuler(tmpEuler);
    tmpMatrix.compose(tmpPos, tmpQuat, tmpScale);

    const builder = createPartBuilder(tmpMatrix, localLists);
    if (lot.typology === "supertall") buildSupertall(builder, lot, accent);
    else if (lot.typology === "cylinder") buildCylinder(builder, lot, accent);
    else if (lot.typology === "pavilion") buildPavilion(builder, lot, accent);
    else if (lot.typology === "heritage") buildHeritage(builder, lot, accent);
    else buildVilla(builder, lot, accent);

    const solidRange = appendRange(solidParts, solidCursor, localLists.solid);
    solidCursor = solidRange.nextCursor;
    const glassRange = appendRange(glassParts, glassCursor, localLists.glass);
    glassCursor = glassRange.nextCursor;
    const accentRange = appendRange(accentParts, accentCursor, localLists.accent);
    accentCursor = accentRange.nextCursor;
    const beaconRange = appendRange(beaconParts, beaconCursor, localLists.beacon);
    beaconCursor = beaconRange.nextCursor;

    const hitbox = createPickHitbox(lot);
    pickables.push(hitbox);
    group.add(hitbox);

    const record = {
      ...lot,
      hitbox,
      visible: true,
      ranges: {
        solid: { start: solidRange.start, count: solidRange.count },
        glass: { start: glassRange.start, count: glassRange.count },
        accent: { start: accentRange.start, count: accentRange.count },
        beacon: { start: beaconRange.start, count: beaconRange.count },
      },
    };
    lotRecords.push(record);
    lotByName.set(lot.repoName, record);
  }

  // Ensure beaconsGroup always contains exactly 1 merged Mesh for test invariants
  if (beaconParts.length === 0) {
    const emptyGeo = new THREE.BoxGeometry(0.001, 0.001, 0.001);
    const m = new THREE.Matrix4().makeTranslation(0, -100, 0);
    beaconParts.push(preparePart(emptyGeo, m, new THREE.Color(PALETTE.beaconDay)));
  }

  const solidGeo = mergeBucket(solidParts);
  const glassGeo = mergeBucket(glassParts);
  const accentGeo = mergeBucket(accentParts);
  const beaconGeo = mergeBucket(beaconParts);

  const solidMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.72,
    metalness: 0.08,
    envMapIntensity: 0.9,
  });

  const facade = createFacadeGlassMaterial(initialNight);
  const glassMat = facade.material;

  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.65,
    envMapIntensity: 1.25,
  });

  const beaconMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(PALETTE.beaconGlow),
    vertexColors: true,
    emissive: new THREE.Color(PALETTE.beaconGlow),
    emissiveIntensity: THREE.MathUtils.lerp(0.65, 2.8, initialNight),
    roughness: 0.25,
    metalness: 0.1,
  });

  const solidMesh = solidGeo ? new THREE.Mesh(solidGeo, solidMat) : null;
  if (solidMesh) {
    solidMesh.name = "metropolis-solid";
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    group.add(solidMesh);
  }

  const glassMesh = glassGeo ? new THREE.Mesh(glassGeo, glassMat) : null;
  if (glassMesh) {
    glassMesh.name = "metropolis-glass";
    glassMesh.castShadow = true;
    glassMesh.receiveShadow = true;
    group.add(glassMesh);
  }

  const accentMesh = accentGeo ? new THREE.Mesh(accentGeo, accentMat) : null;
  if (accentMesh) {
    accentMesh.name = "metropolis-accent";
    accentMesh.castShadow = true;
    accentMesh.receiveShadow = true;
    group.add(accentMesh);
  }

  const beaconsMesh = new THREE.Mesh(beaconGeo, beaconMat);
  beaconsMesh.name = "zoning-landmark-beacons-mesh";
  beaconsGroup.add(beaconsMesh);

  // Cache base vertex arrays so dynamic year/view/search updates stay zero-allocation
  const buckets = {
    solid: solidGeo
      ? {
          geo: solidGeo,
          basePos: new Float32Array(solidGeo.attributes.position.array),
          baseCol: new Float32Array(solidGeo.attributes.color.array),
          tintWeight: 0.72,
        }
      : null,
    glass: glassGeo
      ? {
          geo: glassGeo,
          basePos: new Float32Array(glassGeo.attributes.position.array),
          baseCol: new Float32Array(glassGeo.attributes.color.array),
          tintWeight: 0.42,
        }
      : null,
    accent: accentGeo
      ? {
          geo: accentGeo,
          basePos: new Float32Array(accentGeo.attributes.position.array),
          baseCol: new Float32Array(accentGeo.attributes.color.array),
          tintWeight: 0.82,
        }
      : null,
    beacon: beaconGeo
      ? {
          geo: beaconGeo,
          basePos: new Float32Array(beaconGeo.attributes.position.array),
          baseCol: new Float32Array(beaconGeo.attributes.color.array),
          tintWeight: 0,
        }
      : null,
  };

  let activeView = "none";
  let activeAtlas = null;
  let activeQuery = "";
  let currentNight = initialNight;
  let visibleCount = lotRecords.length;

  /**
   * Recompute vertex colors across solid, glass, and accent meshes based on
   * the current info view and search filter.
   */
  function applyColors() {
    const query = activeQuery.trim().toLowerCase();
    const hasQuery = query.length > 0;
    const nodes = activeAtlas?.nodes ?? lotRecords.map((r) => r.node);
    const ctx = activeView !== "none" ? viewContext(nodes) : {};
    const tmpCol = new THREE.Color();
    const dimCol = new THREE.Color(PALETTE.dimColor);

    const touched = { solid: false, glass: false, accent: false };

    for (const rec of lotRecords) {
      const hex = activeView !== "none" ? viewColor(rec.node, activeView, ctx, getLanguageColor) : null;
      const matches = !hasQuery
        || rec.repoName.toLowerCase().includes(query)
        || String(rec.language ?? "").toLowerCase().includes(query);

      for (const key of ["solid", "glass", "accent"]) {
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

          if (hex) {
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
            r = Math.min(1, r * 1.18 + 0.06);
            g = Math.min(1, g * 1.18 + 0.06);
            bl = Math.min(1, bl * 1.18 + 0.04);
          }

          attr[i3] = r;
          attr[i3 + 1] = g;
          attr[i3 + 2] = bl;
        }
        touched[key] = true;
      }
    }

    for (const key of ["solid", "glass", "accent"]) {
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
    const touched = { solid: false, glass: false, accent: false, beacon: false };
    let count = 0;

    for (const rec of lotRecords) {
      const shouldShow = showAll || rec.createdYear == null || rec.createdYear <= cutoff;
      if (shouldShow) count += 1;
      if (shouldShow === rec.visible) continue;

      rec.visible = shouldShow;
      rec.hitbox.visible = shouldShow;

      for (const key of ["solid", "glass", "accent", "beacon"]) {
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

    for (const key of ["solid", "glass", "accent", "beacon"]) {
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
   * Update the day-to-night lighting factor for facade windows and beacons.
   *
   * Parameters
   * ----------
   * night
   *     Night blend factor in [0, 1].
   */
  function setNight(night) {
    currentNight = THREE.MathUtils.clamp(Number(night ?? 0), 0, 1);
    facade.uniforms.uNight.value = currentNight;
    beaconMat.emissiveIntensity = THREE.MathUtils.lerp(0.65, 2.8, currentNight);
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
    const drawCalls = (solidMesh ? 1 : 0) + (glassMesh ? 1 : 0) + (accentMesh ? 1 : 0) + 1;
    return {
      total: lotRecords.length,
      visible: visibleCount,
      drawCalls,
      night: currentNight,
      typologies: { ...typologyCounts },
    };
  }

  /**
   * Dispose every GPU geometry and material owned by this builder.
   */
  function dispose() {
    if (solidGeo) solidGeo.dispose();
    if (glassGeo) glassGeo.dispose();
    if (accentGeo) accentGeo.dispose();
    if (beaconGeo) beaconGeo.dispose();
    solidMat.dispose();
    glassMat.dispose();
    accentMat.dispose();
    beaconMat.dispose();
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

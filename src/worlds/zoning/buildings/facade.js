/**
 * Draw one Zoning building into a batch collector: podium plinth, tiered
 * architectural body, family-specific facade framing, ground storey,
 * landscaped setback terraces and detailed roof silhouette. Everything is
 * baked into the collector's merged batches, so a building adds no draw calls.
 */
import * as THREE from "three";
import { STYLE_FAMILIES, hashString } from "./styles.js";
import { bakeWeather, floorTint, groundStorey, hash3, rooftopPlan } from "./weather.js";
import { getZoningPbrTextures } from "../pbr-textures.js";

const PLINTH = 0.22;
const Z_EPS = 0.04;
const GREY = new THREE.Color("#8b949e");
const ARCHIVE_GREY = new THREE.Color("#9a9a94");
const MAT = new THREE.Matrix4();
const POS = new THREE.Vector3();
const QUAT = new THREE.Quaternion();
const SCALE = new THREE.Vector3();
const EULER = new THREE.Euler();

const ROOF_TILE = "#854537";
const ROOF_SLATE = "#363e49";
const ROOF_ZINC = "#56606a";
const ROOF_COPPER = "#527d72";
const ROOF_GOLD = "#a68635";
const PLANTER_GREEN = "#486e45";
const HEDGE_GREEN = "#395d3a";
const HEDGE_LIGHT = "#547a4a";
const STEEL_DARK = "#262e38";
const CONCRETE_LIGHT = "#bfb9ae";
const BRICK_CHIMNEY = "#733d2f";

/**
 * Safely attach optional photographed or procedural PBR maps to a facade
 * material without failing in jsdom or Node environments. Never disposes
 * shared textures marked with userData.shared.
 *
 * Parameters
 * ----------
 * material
 *     Three.js MeshStandardMaterial or compatible facade material.
 * family
 *     Style family key selecting brick, concrete, or generic facade maps.
 * textures
 *     Optional bundle from getZoningPbrTextures().
 *
 * Returns
 * -------
 * applied
 *     True if at least one map was attached.
 */
export function applyFacadePbrMaps(material, family = "plain", textures = null) {
  if (!material || !material.isMaterial) return false;
  const pbr = textures ?? getZoningPbrTextures();
  if (!pbr) return false;
  const isBrick = family === "brick" || family === "boutique" || family === "academic" || family === "terracotta";
  const isConcrete = family === "industrial" || family === "utility" || family === "stone" || family === "pavilion" || family === "brutalist" || family === "neoclassical" || family === "nordic";
  const map = isBrick && Boolean(pbr.brickMap)
    ? pbr.brickMap
    : isConcrete && Boolean(pbr.concreteMap)
      ? pbr.concreteMap
      : Boolean(pbr.facadeMap)
        ? pbr.facadeMap
        : null;
  const normalMap = isBrick && Boolean(pbr.brickNormal)
    ? pbr.brickNormal
    : isConcrete && Boolean(pbr.concreteNormal)
      ? pbr.concreteNormal
      : Boolean(pbr.facadeNormal)
        ? pbr.facadeNormal
        : null;
  const roughnessMap = isBrick && Boolean(pbr.brickRoughness)
    ? pbr.brickRoughness
    : isConcrete && Boolean(pbr.concreteRoughness)
      ? pbr.concreteRoughness
      : Boolean(pbr.facadeRoughness)
        ? pbr.facadeRoughness
        : Boolean(pbr.roughnessMap)
          ? pbr.roughnessMap
          : null;
  let changed = false;
  if (map) {
    material.map = map;
    changed = true;
  }
  if (normalMap) {
    material.normalMap = normalMap;
    changed = true;
  }
  if (roughnessMap) {
    material.roughnessMap = roughnessMap;
    changed = true;
  }
  if (changed) {
    material.needsUpdate = true;
  }
  return changed;
}

/**
 * Compose the shared matrix from a position, Y rotation and scale.
 *
 * Parameters
 * ----------
 * x, y, z
 *     World translation coordinates.
 * rotY
 *     Rotation around the Y axis in radians.
 * sx, sy, sz
 *     Scale factors along each axis.
 *
 * Returns
 * -------
 * matrix
 *     The shared Matrix4 updated in place.
 */
function compose(x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) {
  EULER.set(0, rotY, 0);
  QUAT.setFromEuler(EULER);
  POS.set(x, y, z);
  SCALE.set(sx, sy, sz);
  return MAT.compose(POS, QUAT, SCALE);
}

/**
 * Push a horizontal elevation away from any tier join height so slabs do
 * not share a coplanar face with a setback terrace or roof.
 *
 * Parameters
 * ----------
 * targetY
 *     Desired vertical coordinate.
 * joins
 *     List of tier boundary Y coordinates to clear.
 * clearance
 *     Minimum vertical separation from each join height.
 *
 * Returns
 * -------
 * y
 *     Adjusted vertical coordinate cleared from every join.
 */
function nudgeFromJoins(targetY, joins, clearance = Z_EPS) {
  let y = targetY;
  for (const jy of joins) {
    if (Math.abs(y - jy) < clearance) {
      y = y >= jy ? jy + clearance : jy - clearance;
    }
  }
  return y;
}

/**
 * Colour as hex after a lightness shift and an optional grey-out.
 *
 * Parameters
 * ----------
 * hex
 *     Base colour string.
 * tint
 *     Lightness offset applied via HSL.
 * grey
 *     Blend factor toward grey in [0, 1].
 * archived
 *     True to blend toward warm archive grey instead of cool grey.
 *
 * Returns
 * -------
 * color
 *     Shaded hex colour string.
 */
function shade(hex, tint = 0, grey = 0, archived = false) {
  const c = new THREE.Color(hex);
  if (tint) c.offsetHSL(0, 0, tint);
  if (grey > 0) c.lerp(archived ? ARCHIVE_GREY : GREY, grey);
  return `#${c.getHexString()}`;
}

/**
 * Build a non-indexed geometry from flat triangle positions.
 *
 * Parameters
 * ----------
 * tris
 *     Array of [x, y, z] triples, three per triangle.
 *
 * Returns
 * -------
 * geo
 *     BufferGeometry with flat normals.
 */
function trianglesGeometry(tris) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tris.flat()), 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Gable roof prism with its ridge along the longer side.
 *
 * Parameters
 * ----------
 * w
 *     Roof span along X.
 * rh
 *     Ridge height above the eave.
 * d
 *     Roof span along Z.
 *
 * Returns
 * -------
 * geo
 *     Gable prism BufferGeometry.
 */
function gableGeometry(w, rh, d) {
  const alongX = w >= d;
  const hw = w / 2;
  const hd = d / 2;
  if (alongX) {
    const a = [-hw, 0, -hd], b = [hw, 0, -hd], c = [hw, 0, hd], e = [-hw, 0, hd];
    const r1 = [-hw, rh, 0], r2 = [hw, rh, 0];
    return trianglesGeometry([e, c, r2, e, r2, r1, b, a, r1, b, r1, r2, a, e, r1, c, b, r2]);
  }
  const a = [-hw, 0, -hd], b = [hw, 0, -hd], c = [hw, 0, hd], e = [-hw, 0, hd];
  const r1 = [0, rh, -hd], r2 = [0, rh, hd];
  return trianglesGeometry([c, b, r1, c, r1, r2, a, e, r2, a, r2, r1, e, c, r2, b, a, r1]);
}

/**
 * One sawtooth skylight bay with vertical north-light face toward +z and
 * slope down toward -z.
 *
 * Parameters
 * ----------
 * w
 *     Bay width along X.
 * rh
 *     Peak height above deck.
 * d
 *     Bay depth along Z.
 *
 * Returns
 * -------
 * geo
 *     Sawtooth wedge BufferGeometry.
 */
function sawGeometry(w, rh, d) {
  const hw = w / 2;
  const hd = d / 2;
  const a = [-hw, 0, -hd], b = [hw, 0, -hd], c = [hw, 0, hd], e = [-hw, 0, hd];
  const t1 = [-hw, rh, hd], t2 = [hw, rh, hd];
  return trianglesGeometry([e, c, t2, e, t2, t1, b, a, t1, b, t1, t2, a, e, t1, c, b, t2]);
}

/**
 * Flat quads facing one side, used for windows, reveals and thin framing.
 *
 * Parameters
 * ----------
 * quads
 *     Array of { x, y, z, w, h, face } with face one of "+x", "-x", "+z", "-z".
 *
 * Returns
 * -------
 * geo
 *     Merged quad BufferGeometry with outward normals.
 */
function quadsGeometry(quads) {
  const pos = [];
  const nor = [];
  for (const q of quads) {
    const hw = q.w / 2;
    const hh = q.h / 2;
    let corners;
    let n;
    if (q.face === "+z" || q.face === "-z") {
      const s = q.face === "+z" ? 1 : -1;
      corners = [
        [q.x - hw * s, q.y - hh, q.z],
        [q.x + hw * s, q.y - hh, q.z],
        [q.x + hw * s, q.y + hh, q.z],
        [q.x - hw * s, q.y + hh, q.z],
      ];
      n = [0, 0, s];
    } else {
      const s = q.face === "+x" ? 1 : -1;
      corners = [
        [q.x, q.y - hh, q.z + hw * s],
        [q.x, q.y - hh, q.z - hw * s],
        [q.x, q.y + hh, q.z - hw * s],
        [q.x, q.y + hh, q.z + hw * s],
      ];
      n = [s, 0, 0];
    }
    for (const i of [0, 1, 2, 0, 2, 3]) {
      pos.push(...corners[i]);
      nor.push(...n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nor), 3));
  return geo;
}

/**
 * Split the building body into tiers that step back as they rise.
 *
 * Parameters
 * ----------
 * height
 *     Total building height above ground.
 * setbacks
 *     Requested setback count from the variant.
 *
 * Returns
 * -------
 * tiers
 *     Array of { share, scale } describing vertical proportion and plan scale.
 */
function tierPlan(height, setbacks) {
  const body = Math.max(0.6, height - PLINTH);
  let steps = setbacks;
  if (body < 3.2) steps = 0;
  else if (body < 4.6) steps = Math.min(steps, 1);
  if (steps === 0) return [{ share: 1, scale: 1 }];
  if (steps === 1) return [{ share: 0.68, scale: 1 }, { share: 0.32, scale: 0.74 }];
  return [{ share: 0.54, scale: 1 }, { share: 0.27, scale: 0.78 }, { share: 0.19, scale: 0.58 }];
}

/**
 * Describe the two faces visible from the default isometric view (+z and +x).
 *
 * Parameters
 * ----------
 * cx, cz
 *     Tier center on the XZ plane.
 * tw, td
 *     Tier width and depth.
 *
 * Returns
 * -------
 * faces
 *     Face descriptors with length and local-to-world position mapper.
 */
function frontFaces(cx, cz, tw, td) {
  return [
    { face: "+z", len: tw, out: (u, y, o) => ({ x: cx + u, y, z: cz + td / 2 + o }) },
    { face: "+x", len: td, out: (u, y, o) => ({ x: cx + tw / 2 + o, y, z: cz - u }) },
  ];
}

/**
 * Add a box oriented flat against a front face.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * target
 *     Target batch array on the collector.
 * f
 *     Face descriptor from frontFaces().
 * u
 *     Horizontal offset along the face.
 * y
 *     Vertical center coordinate.
 * out
 *     Normal projection offset from the face.
 * len
 *     Dimension along the face.
 * h
 *     Box height.
 * thick
 *     Dimension perpendicular to the face.
 * color
 *     Hex colour string.
 */
function faceBox(col, target, f, u, y, out, len, h, thick, color) {
  const at = f.out(u, y, out);
  if (f.face === "+z") col.addBox(target, len, h, thick, at.x, at.y, at.z, color);
  else col.addBox(target, thick, h, len, at.x, at.y, at.z, color);
}

/**
 * Build window quads for one rectangular tier based on facade pattern.
 *
 * Parameters
 * ----------
 * pattern
 *     Facade pattern key ("bands", "grid", "strips", "arched", "sparse",
 *     "curtain", "louvers", "chevron", "diagrid", "terraced", "ribbon", "bay").
 * cx, cz
 *     Tier center in XZ.
 * tw, td
 *     Tier width and depth.
 * startY, y1
 *     Bottom and top heights of the windowed zone.
 * variant
 *     Building variant descriptor.
 *
 * Returns
 * -------
 * quads
 *     Array of window quad objects.
 */
function tierWindows(pattern, cx, cz, tw, td, startY, y1, variant) {
  const quads = [];
  const step = variant.floorStep;
  const span = y1 - startY;
  const floors = Math.max(0, Math.min(16, Math.floor((span - 0.12) / step)));
  const gap = 0.02;
  const faces = [
    { face: "+z", len: tw, at: (u, y) => ({ x: cx + u, y, z: cz + td / 2 + gap }) },
    { face: "-z", len: tw, at: (u, y) => ({ x: cx + u, y, z: cz - td / 2 - gap }) },
    { face: "+x", len: td, at: (u, y) => ({ x: cx + tw / 2 + gap, y, z: cz + u }) },
    { face: "-x", len: td, at: (u, y) => ({ x: cx - tw / 2 - gap, y, z: cz + u }) },
  ];
  for (const f of faces) {
    if (pattern === "strips" || pattern === "curtain" || pattern === "diagrid") {
      const cols = Math.max(2, Math.round(f.len * variant.columns * (pattern === "curtain" ? 1.5 : 1.35)));
      const cell = f.len / cols;
      const top = y1 - 0.12;
      const bottom = startY + 0.06;
      if (top - bottom < 0.2) continue;
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        const wFrac = pattern === "curtain" ? 0.84 : pattern === "diagrid" ? 0.78 : 0.62;
        quads.push({ ...f.at(u, (top + bottom) / 2), w: cell * wFrac, h: top - bottom, face: f.face });
      }
      continue;
    }
    const cols = Math.max(1, Math.round(f.len * variant.columns * (pattern === "sparse" ? 0.5 : pattern === "bay" ? 0.85 : 1)));
    const cell = f.len / cols;
    const back = f.face === "-z" || f.face === "-x";
    for (let r = 0; r < floors; r += 1) {
      if (pattern === "sparse" && r % 2 === 1) continue;
      const fy = startY + step * (r + 0.5);
      if (fy + step * 0.3 > y1 - 0.08) break;
      if (back || pattern === "ribbon" || pattern === "terraced") {
        const wRatio = pattern === "ribbon" ? 0.92 : pattern === "terraced" ? 0.86 : 0.78;
        const hRatio = pattern === "terraced" ? 0.48 : pattern === "ribbon" ? 0.4 : 0.32;
        quads.push({ ...f.at(0, fy), w: f.len * wRatio, h: step * hRatio, face: f.face, row: r });
        continue;
      }
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        let wide = Math.min(0.29, cell * 0.54);
        let tall = step * 0.52;
        if (pattern === "arched") {
          wide = Math.min(0.18, cell * 0.44);
          tall = step * 0.64;
        } else if (pattern === "sparse") {
          tall = step * 0.34;
        } else if (pattern === "bay") {
          wide = Math.min(0.36, cell * 0.66);
          tall = step * 0.58;
        } else if (pattern === "chevron") {
          wide = Math.min(0.24, cell * 0.5);
          tall = step * 0.6;
        } else if (pattern === "louvers") {
          wide = Math.min(0.32, cell * 0.72);
          tall = step * 0.56;
        }
        quads.push({ ...f.at(u, fy), w: wide, h: tall, face: f.face, row: r, col: c });
      }
    }
  }
  return quads;
}

/**
 * Give each window pane a subtle reflectance shift and brighter upper half
 * so glazing catches the sky naturally.
 *
 * Parameters
 * ----------
 * geo
 *     Non-indexed window geometry with position and color attributes.
 * seed
 *     Building hash seed.
 */
function varyGlass(geo, seed) {
  const pos = geo?.getAttribute?.("position");
  const color = geo?.getAttribute?.("color");
  if (!pos || !color) return;
  for (let q = 0; q < pos.count; q += 6) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < 6 && q + k < pos.count; k += 1) {
      minY = Math.min(minY, pos.getY(q + k));
      maxY = Math.max(maxY, pos.getY(q + k));
    }
    const pane = 0.8 + hash3(seed, q, 3) * 0.34;
    for (let k = 0; k < 6 && q + k < pos.count; k += 1) {
      const i = q + k;
      const top = pos.getY(i) > (minY + maxY) / 2 ? 1.16 : 0.88;
      color.setXYZ(i, color.getX(i) * pane * top, color.getY(i) * pane * top, color.getZ(i) * pane * top);
    }
  }
  color.needsUpdate = true;
}

/**
 * Add recessed window bays, projecting sills, stone lintels, mullions and
 * transoms on front faces according to detail level.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * quads
 *     Front-facing window quads.
 * pattern
 *     Facade pattern key.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addWindowDetail(col, quads, pattern, colors, level) {
  const reveal = [];
  for (const q of quads) {
    reveal.push({
      ...q,
      w: q.w + 0.06,
      h: q.h + 0.06,
      ...(q.face === "+z" ? { z: q.z - 0.009 } : { x: q.x - 0.009 }),
    });
  }
  if (reveal.length > 0) {
    const geo = quadsGeometry(reveal);
    col.addGeo(col.solid, geo, colors.reveal, null);
    geo.dispose();
  }
  if (level === "low") return;
  const bars = [];
  const lintels = [];
  const keystones = [];
  for (const q of quads) {
    const alongZ = q.face === "+x";
    const box = (w, h, t, dy, out, color, target = col.accent) => {
      if (alongZ) col.addBox(target, t, h, w, q.x + out, q.y + dy, q.z, color);
      else col.addBox(target, w, h, t, q.x, q.y + dy, q.z + out, color);
    };
    box(q.w + 0.09, 0.036, 0.08, -q.h / 2 - 0.032, 0.03, colors.trim);
    if (level !== "full") continue;
    lintels.push({
      ...q,
      ...(q.face === "+z" ? { z: q.z + 0.006 } : { x: q.x + 0.006 }),
      y: q.y + q.h / 2 + 0.034,
      w: q.w + 0.07,
      h: 0.048,
    });
    if (pattern === "arched") {
      keystones.push({
        ...q,
        ...(q.face === "+z" ? { z: q.z + 0.011 } : { x: q.x + 0.011 }),
        y: q.y + q.h / 2 + 0.045,
        w: 0.046,
        h: 0.068,
      });
    }
    const ahead = q.face === "+z" ? { z: q.z + 0.007 } : { x: q.x + 0.007 };
    if (q.w > 0.13) bars.push({ ...q, ...ahead, w: 0.016 });
    if (q.h > 0.24) bars.push({ ...q, ...ahead, y: q.y + q.h * 0.18, h: 0.014 });
  }
  const sets = [
    [bars, colors.mullion],
    [lintels, pattern === "arched" ? colors.trim : colors.lintel],
    [keystones, colors.trim],
  ];
  for (const [list, color] of sets) {
    if (list.length === 0) continue;
    const geo = quadsGeometry(list);
    col.addGeo(col.accent, geo, color, null);
    geo.dispose();
  }
}

/**
 * Add horizontal metallic spandrel bands and vertical architectural fins
 * across a glass high-rise tier.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, z
 *     Tier center.
 * tw, td
 *     Tier width and depth.
 * startY, y1
 *     Vertical range of the curtain wall.
 * variant
 *     Building variant descriptor.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addCurtainWallDetail(col, x, z, tw, td, startY, y1, variant, colors, level) {
  if (level === "low") return;
  const step = variant.floorStep;
  for (let fy = startY + step; fy < y1 - 0.12; fy += step) {
    col.addBox(col.accent, tw + 0.055, 0.075, td + 0.055, x, fy, z, colors.metal);
  }
  const midY = (startY + y1) / 2;
  const finH = y1 - startY - 0.04;
  if (finH < 0.2) return;
  for (const f of frontFaces(x, z, tw, td)) {
    const rawCols = Math.max(2, Math.round(f.len * variant.columns * 1.35));
    const stepCol = level === "full" ? 1 : 2;
    for (let k = 1; k < rawCols; k += stepCol) {
      const u = -f.len / 2 + (f.len * k) / rawCols;
      faceBox(col, col.accent, f, u, midY, 0.04, 0.024, finH, 0.072, colors.mullion);
    }
    if (level === "full") {
      for (const side of [-1, 1]) {
        faceBox(col, col.solid, f, side * (f.len / 2 - 0.015), midY, 0.028, 0.05, finH, 0.05, colors.metal);
      }
    }
  }
}

/**
 * Add cantilevered architectural concrete floor plates and vertical
 * brise-soleil louvers for modern stone campus buildings.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, z
 *     Tier center.
 * tw, td
 *     Tier width and depth.
 * startY, y1
 *     Vertical span of upper floors.
 * variant
 *     Building variant descriptor.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addCampusPlatesAndLouvers(col, x, z, tw, td, startY, y1, variant, colors, level) {
  if (level === "low") return;
  const step = variant.floorStep;
  for (let fy = startY; fy < y1 - 0.14; fy += step) {
    col.addBox(col.solid, tw + 0.18, 0.068, td + 0.18, x, fy, z, colors.trim);
  }
  if (level !== "full") return;
  const finH = y1 - startY - 0.16;
  if (finH < 0.3) return;
  for (const f of frontFaces(x, z, tw, td)) {
    const count = Math.max(2, Math.round(f.len / 0.28));
    for (let k = 1; k < count; k += 1) {
      if ((k + Math.floor(colors.seed % 3)) % 2 !== 0) continue;
      const u = -f.len / 2 + (f.len * k) / count;
      faceBox(col, col.accent, f, u, (startY + y1) / 2, 0.055, 0.02, finH, 0.095, colors.metal);
    }
  }
}

/**
 * Add structural steel pilaster bays and masonry dado band for industrial
 * and utility buildings.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, z
 *     Tier center.
 * tw, td
 *     Tier width and depth.
 * startY, y1
 *     Vertical span above the ground storey.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addIndustrialBays(col, x, z, tw, td, startY, y1, colors, level) {
  if (level === "low") return;
  const h = y1 - startY;
  const midY = (startY + y1) / 2;
  if (h < 0.25) return;
  for (const f of frontFaces(x, z, tw, td)) {
    const bays = Math.max(2, Math.round(f.len / 0.52));
    for (let k = 0; k <= bays; k += 1) {
      const u = -f.len / 2 + (f.len * k) / bays;
      faceBox(col, col.solid, f, u, midY, 0.026, 0.058, h, 0.052, colors.mullion);
    }
    if (level === "full") {
      faceBox(col, col.accent, f, 0, startY + 0.08, 0.024, f.len, 0.05, 0.04, colors.steel);
    }
  }
}

/**
 * Add a stone string course with optional dentil blocks along the top of a
 * heritage tier.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * cx, y1, cz
 *     Top center of the tier.
 * tw, td
 *     Tier width and depth.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 * heritage
 *     True for brick, academic and boutique families.
 */
function addCornice(col, cx, y1, cz, tw, td, colors, level, heritage) {
  if (level !== "low") {
    col.addBox(col.solid, tw + 0.16, 0.05, td + 0.16, cx, y1 - 0.066, cz, colors.trim);
  }
  col.addBox(col.solid, tw + 0.08, 0.068, td + 0.08, cx, y1 + 0.002, cz, heritage ? colors.trim : colors.accent);
  if (heritage && level === "full") {
    for (const f of frontFaces(cx, cz, tw, td)) {
      const count = Math.max(4, Math.round(f.len / 0.14));
      for (let k = 0; k < count; k += 1) {
        const u = -f.len / 2 + (f.len * (k + 0.5)) / count;
        faceBox(col, col.solid, f, u, y1 - 0.118, 0.048, 0.048, 0.042, 0.055, colors.trim);
      }
    }
  }
}

/**
 * Add landscaped greenery planter strips and stone curbs along exposed
 * setback terraces between tiers.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * cx, y, cz
 *     Base height of the upper tier.
 * tw, td
 *     Upper tier width and depth.
 * prevW, prevD
 *     Lower tier width and depth.
 * colors
 *     Resolved building colour dictionary.
 * grey
 *     Grey-out factor for dormant or archived buildings.
 * archived
 *     True if archived.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addPlanterStrip(col, cx, y, cz, tw, td, prevW, prevD, colors, grey, archived, level) {
  if (level === "low") return;
  const gapZ = (prevD - td) / 2;
  const gapX = (prevW - tw) / 2;
  const planterC = shade(PLANTER_GREEN, 0, grey, archived);
  const shrubC = shade(HEDGE_GREEN, 0, grey, archived);
  if (gapZ > 0.14) {
    const stripD = Math.min(0.18, gapZ * 0.72);
    const sz = cz + td / 2 + gapZ * 0.5;
    col.addBox(col.solid, prevW - 0.08, 0.08, stripD + 0.04, cx, y + 0.01, sz, colors.trim);
    col.addBox(col.solid, prevW - 0.14, 0.07, stripD, cx, y + 0.058, sz, planterC);
    if (level === "full") {
      const shrubs = Math.max(2, Math.round(prevW / 0.36));
      for (let k = 0; k < shrubs; k += 1) {
        const sx = cx - (prevW - 0.32) / 2 + ((prevW - 0.32) * (k + 0.5)) / shrubs;
        col.addBox(col.solid, 0.12, 0.08, 0.1, sx, y + 0.128, sz, k % 2 ? shrubC : planterC);
      }
    }
  }
  if (gapX > 0.14) {
    const stripW = Math.min(0.18, gapX * 0.72);
    const sx = cx + tw / 2 + gapX * 0.5;
    col.addBox(col.solid, stripW + 0.04, 0.08, prevD - 0.08, sx, y + 0.016, cz, colors.trim);
    col.addBox(col.solid, stripW, 0.07, prevD - 0.14, sx, y + 0.064, cz, planterC);
  }
}

/**
 * Draw the ground storey matching the style family: double-height columned
 * glass lobby, rusticated stone shopfront with awnings, recessed campus
 * loggia, or industrial loading dock with steel canopy.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * familyKey
 *     Style family key.
 * x, z
 *     Building center in XZ.
 * tw, td
 *     Ground tier width and depth.
 * y0
 *     Base height of the ground storey.
 * gh
 *     Ground storey height.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 *
 * Returns
 * -------
 * result
 *     { glass, kind } containing front glass quads and ground-floor archetype.
 */
function addGroundFloor(col, familyKey, x, z, tw, td, y0, gh, colors, level) {
  const kind = familyKey === "glass"
    ? "lobby"
    : ["stone", "pavilion"].includes(familyKey)
      ? "campus"
      : ["industrial", "utility"].includes(familyKey)
        ? "works"
        : "shop";
  const glass = [];
  const faces = frontFaces(x, z, tw, td);
  const mull = level === "low" ? 0 : level === "medium" ? 0.48 : 0.28;

  if (kind === "lobby" && level !== "low") {
    // Stone and steel podium collar wrapping the double-height base.
    col.addBox(col.solid, tw + 0.08, 0.12, td + 0.08, x, y0 + 0.06, z, colors.plinth);
  }

  for (const f of faces) {
    const isDoorSide = f.face === "+z";
    const usable = f.len - 0.16;
    if (usable < 0.4) continue;

    if (kind === "works") {
      if (isDoorSide) {
        const dw = Math.min(0.68, usable * 0.5);
        const dh = Math.min(0.6, gh * 0.72);
        const du = Math.min(usable / 2 - dw / 2, 0.38);
        faceBox(col, col.solid, f, du, y0 + dh / 2, 0.015, dw, dh, 0.036, colors.shutter);
        if (level !== "low") {
          for (let k = 1; k < 5; k += 1) {
            faceBox(col, col.accent, f, du, y0 + (dh * k) / 5, 0.034, dw, 0.013, 0.012, colors.mullion);
          }
          // Projecting steel loading dock canopy with slim brackets.
          const canopyAt = f.out(du, y0 + dh + 0.05, 0.18);
          col.addBox(col.accent, dw + 0.18, 0.032, 0.34, canopyAt.x, canopyAt.y, canopyAt.z, colors.steel, 0.14, 0, 0);
          col.addBox(col.solid, dw + 0.12, 0.06, 0.22, x + du, y0 + 0.03, z + td / 2 + 0.11, colors.plinth);
          if (level === "full") {
            for (const side of [-1, 1]) {
              faceBox(col, col.accent, f, du + side * (dw * 0.46), y0 + dh - 0.03, 0.14, 0.022, 0.12, 0.022, colors.steel);
            }
          }
        }
      }
      const sy = y0 + gh * 0.78;
      glass.push({ ...f.out(isDoorSide ? -usable * 0.22 : 0, sy, 0.02), w: usable * (isDoorSide ? 0.42 : 0.8), h: gh * 0.16, face: f.face });
      continue;
    }

    if (kind === "shop" && level !== "low") {
      // Rusticated stone courses along the ground-storey base.
      const courses = level === "full" ? 3 : 2;
      for (let k = 0; k < courses; k += 1) {
        faceBox(col, col.solid, f, 0, y0 + 0.08 + k * 0.16, 0.008, f.len + 0.02, 0.035, 0.022, colors.plinth);
      }
    }

    const top = kind === "lobby" || kind === "campus" ? y0 + gh - 0.08 : y0 + gh * 0.72;
    const bottom = kind === "lobby" || kind === "campus" ? y0 + 0.04 : y0 + 0.14;
    const doorHalf = isDoorSide ? 0.24 : 0;
    const spans = doorHalf > 0
      ? [[-usable / 2, -doorHalf], [doorHalf, usable / 2]]
      : [[-usable / 2, usable / 2]];

    for (const [a, b] of spans) {
      if (b - a < 0.14) continue;
      const mid = (a + b) / 2;
      const len = b - a;
      glass.push({ ...f.out(mid, (top + bottom) / 2, 0.018), w: len, h: top - bottom, face: f.face });
      if (level === "low") continue;
      faceBox(col, col.solid, f, mid, (top + bottom) / 2, 0.005, len + 0.06, top - bottom + 0.06, 0.014, colors.reveal);
      if (kind === "shop") {
        faceBox(col, col.solid, f, mid, y0 + 0.07, 0.026, len + 0.04, 0.14, 0.04, colors.plinth);
      }
      if (mull > 0) {
        const n = Math.max(1, Math.round(len / mull));
        for (let k = 1; k < n; k += 1) {
          faceBox(col, col.accent, f, a + (len * k) / n, (top + bottom) / 2, 0.028, 0.018, top - bottom, 0.014, colors.mullion);
        }
        if (kind === "lobby" || kind === "campus") {
          faceBox(col, col.accent, f, mid, bottom + (top - bottom) * 0.76, 0.03, len, 0.018, 0.016, colors.mullion);
        }
      }
    }

    if ((kind === "lobby" || kind === "campus") && level !== "low") {
      // Slender perimeter structural columns framing the recessed glazing.
      const colCount = Math.max(2, Math.round(f.len / 0.56));
      for (let k = 0; k <= colCount; k += 1) {
        const u = -f.len / 2 + 0.06 + ((f.len - 0.12) * k) / colCount;
        faceBox(col, col.solid, f, u, y0 + gh * 0.5, 0.055, 0.055, gh, 0.065, kind === "lobby" ? colors.metal : colors.trim);
      }
    }

    if (kind === "shop" && level !== "low") {
      faceBox(col, col.solid, f, 0, y0 + gh * 0.86, 0.022, f.len - 0.04, gh * 0.16, 0.038, colors.fascia);
      if (level === "full") {
        const aw = usable * (isDoorSide ? 0.36 : 0.8);
        for (const [a, b] of spans) {
          const mid = (a + b) / 2;
          const len = Math.min(aw, b - a);
          const at = f.out(mid, top + 0.035, 0.12);
          if (f.face === "+z") {
            col.addBox(col.accent, len, 0.026, 0.25, at.x, at.y, at.z, colors.awning, 0.42, 0, 0);
            col.addBox(col.accent, len, 0.032, 0.014, at.x, at.y - 0.058, at.z + 0.11, colors.trim);
          } else {
            col.addBox(col.accent, 0.25, 0.026, len, at.x, at.y, at.z, colors.awning, 0, 0, -0.42);
            col.addBox(col.accent, 0.014, 0.032, len, at.x + 0.11, at.y - 0.058, at.z, colors.trim);
          }
        }
      }
    }
  }

  col.addBox(col.solid, tw + 0.08, 0.055, td + 0.08, x, y0 + gh, z, colors.trim);
  return { glass, kind };
}

/**
 * Add dormer windows onto a pitched hip or mansard roof slope.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, topY, z
 *     Roof base center.
 * tw, td
 *     Top tier width and depth.
 * rh
 *     Roof height.
 * colors
 *     Resolved building colour dictionary.
 * roofColor
 *     Hex colour for dormer caps.
 */
function addDormers(col, x, topY, z, tw, td, rh, colors, roofColor) {
  if (tw < 1.1 || td < 1.1) return;
  const dw = 0.2;
  const dh = Math.min(0.24, rh * 0.54);
  const dy = topY + dh * 0.55;
  const countZ = Math.max(1, Math.min(3, Math.floor(tw / 0.62)));
  const glass = [];
  for (let i = 0; i < countZ; i += 1) {
    const dx = x - ((countZ - 1) * 0.42) / 2 + i * 0.42;
    const dz = z + td * 0.38;
    col.addBox(col.solid, dw, dh, 0.2, dx, dy, dz, colors.body);
    col.addBox(col.solid, dw + 0.05, 0.035, 0.24, dx, dy + dh / 2 + 0.016, dz, roofColor);
    glass.push({ x: dx, y: dy, z: dz + 0.105, w: dw * 0.62, h: dh * 0.6, face: "+z" });
  }
  const countX = Math.max(1, Math.min(2, Math.floor(td / 0.68)));
  for (let i = 0; i < countX; i += 1) {
    const dz = z - ((countX - 1) * 0.42) / 2 + i * 0.42;
    const dx = x + tw * 0.38;
    col.addBox(col.solid, 0.2, dh, dw, dx, dy, dz, colors.body);
    col.addBox(col.solid, 0.24, 0.035, dw + 0.05, dx, dy + dh / 2 + 0.016, dz, roofColor);
    glass.push({ x: dx + 0.105, y: dy, z: dz, w: dw * 0.62, h: dh * 0.6, face: "+x" });
  }
  if (glass.length > 0) {
    const geo = quadsGeometry(glass);
    col.addGeo(colors.windowTarget, geo, colors.glass, null);
    geo.dispose();
  }
}

/**
 * Add realistic rooftop clutter from rooftopPlan() onto a flat deck.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * items
 *     Item list returned by rooftopPlan().
 * x, deckY, z
 *     Deck center coordinates.
 * colors
 *     Resolved building colour dictionary.
 */
function addRoofClutter(col, items, x, deckY, z, colors) {
  const S = col.style;
  for (const it of items) {
    const ix = x + it.x;
    const iz = z + it.z;
    if (it.kind === "stair") {
      col.addBox(col.solid, it.w, it.h, it.d, ix, deckY + it.h / 2, iz, colors.bodyDark, 0, 0, 0, true);
      col.addBox(col.solid, it.w + 0.04, 0.03, it.d + 0.04, ix, deckY + it.h + 0.015, iz, colors.trim);
      col.addBox(col.solid, it.w * 0.42, it.h * 0.7, 0.012, ix, deckY + it.h * 0.35, iz + it.d / 2 + 0.006, colors.door);
    } else if (it.kind === "ac") {
      col.addBox(col.accent, it.w, it.h, it.d, ix, deckY + it.h / 2, iz, colors.metal);
      if (colors.level !== "low") {
        col.addCylinder(col.accent, it.d * 0.34, it.d * 0.34, 0.014, 8, ix + it.w * 0.16, deckY + it.h + 0.007, iz, colors.mullion);
        col.addBox(col.solid, it.w * 0.4, 0.014, it.d * 0.6, ix - it.w * 0.22, deckY + it.h + 0.007, iz, colors.steel);
      }
    } else if (it.kind === "tank") {
      const r = it.w / 2;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        col.addBox(col.solid, 0.025, 0.2, 0.025, ix + lx * r * 0.6, deckY + 0.1, iz + lz * r * 0.6, S.roofDarkColor);
      }
      col.addCylinder(col.solid, r, r, it.h * 0.6, 8, ix, deckY + 0.2 + it.h * 0.3, iz, colors.tank);
      col.addCone(col.solid, r * 1.08, it.h * 0.24, 8, ix, deckY + 0.2 + it.h * 0.6 + it.h * 0.12, iz, colors.tankTop);
    } else if (it.kind === "vent") {
      col.addCylinder(col.accent, 0.028, 0.028, it.h, 6, ix, deckY + it.h / 2, iz, colors.metal);
      col.addCylinder(col.accent, 0.048, 0.048, 0.022, 6, ix, deckY + it.h, iz, colors.mullion);
    }
  }
}

/**
 * Add sculptural relief elements for the expanded facade patterns
 * ("louvers", "chevron", "diagrid", "terraced", "ribbon", "bay").
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * pattern
 *     Facade pattern key.
 * x, z
 *     Tier center in XZ.
 * tw, td
 *     Tier width and depth.
 * startY, y1
 *     Vertical span of the patterned facade zone.
 * variant
 *     Building variant descriptor.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addFacadePatternDetail(col, pattern, x, z, tw, td, startY, y1, variant, colors, level) {
  if (level === "low") return;
  const h = y1 - startY;
  const midY = (startY + y1) / 2;
  const step = variant.floorStep;
  if (h < 0.25) return;

  if (pattern === "louvers") {
    for (const f of frontFaces(x, z, tw, td)) {
      const count = Math.max(3, Math.round(f.len / (level === "full" ? 0.22 : 0.36)));
      for (let k = 1; k < count; k += 1) {
        const u = -f.len / 2 + (f.len * k) / count;
        faceBox(col, col.accent, f, u, midY, 0.055, 0.022, h - 0.08, 0.085, colors.trim);
      }
    }
    return;
  }

  if (pattern === "chevron") {
    const bandCount = Math.max(1, Math.min(8, Math.floor(h / (step * 1.1))));
    for (let r = 0; r < bandCount; r += 1) {
      const fy = startY + step * (r + 0.5);
      if (fy > y1 - 0.12) break;
      for (const f of frontFaces(x, z, tw, td)) {
        const atL = f.out(-f.len * 0.22, fy, 0.045);
        const atR = f.out(f.len * 0.22, fy, 0.045);
        const barLen = Math.min(f.len * 0.44, 0.92);
        if (f.face === "+z") {
          col.addBox(col.accent, barLen, 0.036, 0.04, atL.x, atL.y, atL.z, colors.trim, 0, 0, 0.32);
          col.addBox(col.accent, barLen, 0.036, 0.04, atR.x, atR.y, atR.z, colors.trim, 0, 0, -0.32);
        } else {
          col.addBox(col.accent, 0.04, 0.036, barLen, atL.x, atL.y, atL.z, colors.trim, -0.32, 0, 0);
          col.addBox(col.accent, 0.04, 0.036, barLen, atR.x, atR.y, atR.z, colors.trim, 0.32, 0, 0);
        }
      }
    }
    return;
  }

  if (pattern === "diagrid") {
    const diagCount = Math.max(2, Math.min(6, Math.round(h / Math.max(0.65, tw * 0.6))));
    const segH = h / diagCount;
    for (let r = 0; r < diagCount; r += 1) {
      const fy = startY + segH * (r + 0.5);
      for (const f of frontFaces(x, z, tw, td)) {
        const barLen = Math.hypot(f.len * 0.52, segH);
        const tilt = Math.atan2(segH, f.len * 0.52);
        const at = f.out(0, fy, 0.042);
        if (f.face === "+z") {
          col.addBox(col.accent, barLen, 0.034, 0.045, at.x, at.y, at.z, colors.metal, 0, 0, tilt);
          col.addBox(col.accent, barLen, 0.034, 0.045, at.x, at.y, at.z, colors.metal, 0, 0, -tilt);
        } else {
          col.addBox(col.accent, 0.045, 0.034, barLen, at.x, at.y, at.z, colors.metal, tilt, 0, 0);
          col.addBox(col.accent, 0.045, 0.034, barLen, at.x, at.y, at.z, colors.metal, -tilt, 0, 0);
        }
      }
    }
    return;
  }

  if (pattern === "terraced") {
    for (let fy = startY + step * 0.92; fy < y1 - 0.1; fy += step) {
      const overhang = 0.18;
      col.addBox(col.solid, tw + overhang, 0.06, td + overhang, x, fy, z, colors.trim);
      if (level === "full") {
        col.addBox(col.solid, tw + overhang * 0.85, 0.045, 0.06, x, fy + 0.055, z + td / 2 + 0.06, PLANTER_GREEN);
        col.addBox(col.solid, 0.06, 0.045, td + overhang * 0.85, x + tw / 2 + 0.06, fy + 0.055, z, HEDGE_GREEN);
      }
    }
    return;
  }

  if (pattern === "ribbon") {
    for (let fy = startY + step; fy < y1 - 0.1; fy += step) {
      col.addBox(col.solid, tw + 0.08, 0.065, td + 0.08, x, fy - step * 0.18, z, colors.trim);
      col.addBox(col.accent, tw + 0.095, 0.024, td + 0.095, x, fy - step * 0.14, z, colors.metal);
    }
    return;
  }

  if (pattern === "bay") {
    for (const f of frontFaces(x, z, tw, td)) {
      const bays = Math.max(1, Math.min(3, Math.round(f.len / 0.85)));
      for (let k = 0; k < bays; k += 1) {
        const u = -f.len / 2 + (f.len * (k + 0.5)) / bays;
        faceBox(col, col.solid, f, u, midY, 0.06, Math.min(0.42, f.len / (bays * 1.45)), h - 0.12, 0.12, colors.bodyDark);
        faceBox(col, col.accent, f, u, y1 - 0.08, 0.07, Math.min(0.48, f.len / (bays * 1.38)), 0.045, 0.14, colors.trim);
      }
    }
  }
}

/**
 * Add ground-level architectural podium detailing matching variant.podiumStyle.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * podiumStyle
 *     Podium style key ("colonnade", "arcade", "cantilever", "stepped", "recessed", "none").
 * x, z
 *     Building center in XZ.
 * tw, td
 *     Ground tier width and depth.
 * y0
 *     Base elevation of the ground storey.
 * gh
 *     Ground storey height.
 * colors
 *     Resolved building colour dictionary.
 * level
 *     Detail level ("low", "medium", "full").
 */
function addPodiumStyle(col, podiumStyle, x, z, tw, td, y0, gh, colors, level) {
  if (level === "low" || !podiumStyle || podiumStyle === "none" || podiumStyle === "recessed") return;
  const topY = y0 + gh;
  if (podiumStyle === "colonnade") {
    for (const f of frontFaces(x, z, tw, td)) {
      const cols = Math.max(3, Math.round(f.len / 0.48));
      for (let k = 0; k <= cols; k += 1) {
        const u = -f.len / 2 + 0.08 + ((f.len - 0.16) * k) / cols;
        const at = f.out(u, y0 + gh * 0.5, 0.11);
        col.addCylinder(col.solid, 0.036, 0.042, gh, 8, at.x, at.y, at.z, colors.trim);
      }
    }
    col.addBox(col.solid, tw + 0.24, 0.08, td + 0.24, x, topY + Z_EPS, z, colors.trim);
  } else if (podiumStyle === "arcade") {
    for (const f of frontFaces(x, z, tw, td)) {
      const bays = Math.max(2, Math.round(f.len / 0.62));
      for (let k = 0; k <= bays; k += 1) {
        const u = -f.len / 2 + 0.08 + ((f.len - 0.16) * k) / bays;
        faceBox(col, col.solid, f, u, y0 + gh * 0.48, 0.12, 0.085, gh * 0.96, 0.11, colors.plinth);
      }
      faceBox(col, col.solid, f, 0, topY - 0.04, 0.12, f.len + 0.18, 0.11, 0.14, colors.trim);
    }
  } else if (podiumStyle === "cantilever") {
    col.addBox(col.solid, tw + 0.34, 0.09, td + 0.34, x, topY + Z_EPS, z, colors.metal);
    col.addBox(col.accent, tw + 0.3, 0.055, td + 0.3, x, topY + Z_EPS + 0.065, z, colors.plinth);
  } else if (podiumStyle === "stepped") {
    col.addBox(col.solid, tw + 0.42, 0.065, td + 0.42, x, y0 + 0.032, z, colors.plinth);
    col.addBox(col.solid, tw + 0.26, 0.065, td + 0.26, x, y0 + 0.098, z, colors.trim);
  }
}

/**
 * Add an optional deterministic rooftop prop on flat or gently sloped decks.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * propKind
 *     Prop key ("cooling", "satellite", "solar", "greenhouse", "billboard",
 *     "watertower", "spire", "none").
 * x, deckY, z
 *     Deck center coordinates.
 * tw, td
 *     Top tier width and depth.
 * colors
 *     Resolved building colour dictionary.
 * grey
 *     Grey-out factor.
 * archived
 *     True when building is archived.
 * level
 *     Detail level ("low", "medium", "full").
 *
 * Returns
 * -------
 * extraY
 *     Top elevation reached by the prop.
 */
function addRooftopProp(col, propKind, x, deckY, z, tw, td, colors, grey, archived, level) {
  if (level === "low" || !propKind || propKind === "none") return deckY;
  const base = deckY + Z_EPS;
  const m = Math.min(tw, td);
  if (propKind === "cooling") {
    const w = Math.min(0.42, tw * 0.34);
    const d = Math.min(0.32, td * 0.28);
    col.addBox(col.accent, w, 0.22, d, x + tw * 0.16, base + 0.11, z - td * 0.14, colors.metal);
    col.addCylinder(col.solid, d * 0.32, d * 0.36, 0.08, 8, x + tw * 0.16, base + 0.26, z - td * 0.14, colors.steel);
    return base + 0.3;
  }
  if (propKind === "satellite") {
    const sx = x - tw * 0.18;
    const sz = z - td * 0.16;
    col.addCylinder(col.solid, 0.024, 0.036, 0.22, 6, sx, base + 0.11, sz, colors.steel);
    col.addCylinder(col.accent, 0.14, 0.04, 0.08, 10, sx, base + 0.24, sz, shade("#cbd5e1", 0, grey, archived), 0.55, 0.4, 0);
    col.addCylinder(col.solid, 0.008, 0.014, 0.18, 6, sx + 0.04, base + 0.31, sz + 0.02, colors.metal);
    return base + 0.4;
  }
  if (propKind === "solar") {
    const rows = Math.max(1, Math.min(3, Math.floor(td / 0.45)));
    const pw = tw * 0.62;
    for (let i = 0; i < rows; i += 1) {
      const rz = z - td * 0.24 + (rows === 1 ? 0 : (i / (rows - 1)) * td * 0.48);
      col.addBox(col.accent, pw, 0.02, 0.18, x, base + 0.1, rz, shade("#1d3d5c", 0, grey, archived), 0.42, 0, 0);
      col.addBox(col.solid, pw * 0.85, 0.08, 0.025, x, base + 0.04, rz, colors.steel);
    }
    return base + 0.2;
  }
  if (propKind === "greenhouse") {
    const gw = Math.min(0.56, tw * 0.52);
    const gd = Math.min(0.42, td * 0.42);
    col.addBox(colors.windowTarget, gw, 0.22, gd, x, base + 0.11, z, shade("#a5d8e6", 0, grey, archived));
    col.addBox(col.solid, gw + 0.04, 0.03, gd + 0.04, x, base + 0.22, z, colors.trim);
    col.addBox(col.solid, gw * 0.88, 0.06, gd * 0.84, x, base + 0.03, z, shade(PLANTER_GREEN, 0, grey, archived));
    return base + 0.25;
  }
  if (propKind === "billboard") {
    const bw = Math.min(0.76, tw * 0.7);
    const bz = z + td * 0.24;
    col.addBox(col.solid, 0.03, 0.28, 0.03, x - bw * 0.34, base + 0.14, bz, colors.steel);
    col.addBox(col.solid, 0.03, 0.28, 0.03, x + bw * 0.34, base + 0.14, bz, colors.steel);
    col.addBox(col.accent, bw, 0.24, 0.04, x, base + 0.32, bz, colors.accent);
    return base + 0.44;
  }
  if (propKind === "watertower") {
    const r = Math.min(0.16, m * 0.14);
    const tx = x - tw * 0.2;
    const tz = z - td * 0.18;
    for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      col.addBox(col.solid, 0.022, 0.24, 0.022, tx + lx * r * 0.58, base + 0.12, tz + lz * r * 0.58, colors.steel);
    }
    col.addCylinder(col.solid, r, r, 0.26, 8, tx, base + 0.37, tz, shade("#8b6f52", 0, grey, archived));
    col.addCone(col.solid, r * 1.12, 0.12, 8, tx, base + 0.56, tz, shade("#475569", 0, grey, archived));
    return base + 0.62;
  }
  if (propKind === "spire") {
    const sh = Math.min(0.95, 0.42 + m * 0.28);
    col.addCylinder(col.accent, 0.014, 0.036, sh, 6, x, base + sh / 2, z, colors.metal);
    return base + sh;
  }
  return deckY;
}

/**
 * Add the roof silhouette on top of the highest tier.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * kind
 *     Roof kind key.
 * familyKey
 *     Style family key.
 * x, topY, z
 *     Base center of the roof.
 * tw, td
 *     Width and depth of the top tier.
 * colors
 *     Resolved building colour dictionary.
 * grey
 *     Grey-out factor.
 * archived
 *     True if building is archived.
 *
 * Returns
 * -------
 * peakY
 *     World Y coordinate of the roof's highest point.
 */
function addRoof(col, kind, familyKey, x, topY, z, tw, td, colors, grey, archived) {
  const S = col.style;
  const level = colors.level ?? "full";
  const flatSlab = (color = "#6e737a") => {
    if (level === "low") {
      col.addBox(col.solid, tw * 0.94, 0.15, td * 0.94, x, topY + 0.045, z, shade(color, 0, grey, archived), 0, 0, 0, true);
      return topY + 0.12;
    }
    const pt = 0.055;
    const ph = 0.16;
    const slabTop = topY + 0.07;
    col.addBox(col.solid, tw - pt, 0.04, td - pt, x, slabTop - 0.02, z, shade(color, 0, grey, archived));
    for (const [sx, sz, lw, ld, alongZ] of [
      [0, td / 2 - pt / 2, tw, pt, false],
      [0, -td / 2 + pt / 2, tw, pt, false],
      [tw / 2 - pt / 2, 0, pt, td - pt * 2, true],
      [-tw / 2 + pt / 2, 0, pt, td - pt * 2, true],
    ]) {
      const wallH = ph + 0.08;
      col.addBox(col.solid, lw, wallH, ld, x + sx, topY + ph - wallH / 2 + 0.03, z + sz, colors.body);
      const capW = alongZ ? lw + 0.03 : lw + 0.03;
      const capD = alongZ ? Math.max(0.02, ld - 0.03) : ld + 0.03;
      col.addBox(col.solid, capW, 0.028, capD, x + sx, topY + ph + 0.044, z + sz, colors.trim);
    }
    return slabTop;
  };
  const clutter = (deck) => addRoofClutter(col, rooftopPlan(colors.seed ?? 0, tw - 0.12, td - 0.12, familyKey, level), x, deck, z, colors);
  const chimney = (rh) => {
    if (!["brick", "boutique", "academic", "plain"].includes(familyKey) || hash3(colors.seed ?? 0, 9) < 0.25) return;
    const side = hash3(colors.seed ?? 0, 10) < 0.5 ? -1 : 1;
    const cx = x + side * tw * 0.28;
    const cz = z - td * 0.14;
    const ch = rh * 0.78 + 0.3;
    col.addBox(col.solid, 0.15, ch + 0.03, 0.15, cx, topY + (ch - 0.03) / 2, cz, shade(BRICK_CHIMNEY, 0, grey, archived), 0, 0, 0, true);
    col.addBox(col.solid, 0.19, 0.04, 0.19, cx, topY + ch + 0.02, cz, colors.trim);
    if (level === "full") {
      col.addCylinder(col.solid, 0.026, 0.032, 0.08, 6, cx - 0.035, topY + ch + 0.07, cz, shade("#5b4a42", 0, grey, archived));
      col.addCylinder(col.solid, 0.026, 0.032, 0.08, 6, cx + 0.035, topY + ch + 0.07, cz, shade("#5b4a42", 0, grey, archived));
    }
  };

  const traditional = ["brick", "boutique", "academic", "plain"].includes(familyKey);
  const tiled = traditional && !colors.slateRoof ? ROOF_TILE : ROOF_SLATE;
  const roofColor = shade(tiled, 0, grey, archived);
  const m = Math.min(tw, td);

  switch (kind) {
    case "gable": {
      const rh = Math.min(0.86, m * 0.45);
      col.addBox(col.solid, tw * 1.07, 0.09, td * 1.07, x, topY + 0.022, z, colors.trim);
      const geo = gableGeometry(tw * 1.05, rh, td * 1.05);
      col.addGeo(col.solid, geo, roofColor, compose(x, topY + 0.055, z));
      col.addEdges(geo, MAT, 20);
      geo.dispose();
      chimney(rh);
      return topY + 0.055 + rh;
    }
    case "hip": {
      const rh = Math.min(0.82, m * 0.43);
      col.addBox(col.solid, tw * 1.08, 0.09, td * 1.08, x, topY + 0.022, z, colors.trim);
      const geo = new THREE.ConeGeometry(Math.SQRT1_2, rh, 4);
      const k = 1.05;
      col.addGeo(col.solid, geo, roofColor, compose(x, topY + 0.055 + rh / 2, z, Math.PI / 4, tw * k, 1, td * k));
      geo.dispose();
      if (traditional && level === "full") addDormers(col, x, topY + 0.06, z, tw, td, rh, colors, roofColor);
      chimney(rh);
      return topY + 0.055 + rh;
    }
    case "mansard": {
      const rh = Math.min(0.64, m * 0.34);
      const slateC = shade(ROOF_SLATE, 0, grey, archived);
      const base = topY + 0.03;
      const geo = new THREE.CylinderGeometry(0.62 * Math.SQRT1_2, Math.SQRT1_2, rh, 4);
      col.addGeo(col.solid, geo, slateC, compose(x, base + rh / 2, z, Math.PI / 4, tw * 1.04, 1, td * 1.04));
      geo.dispose();
      col.addBox(col.solid, tw * 0.64, 0.055, td * 0.64, x, base + rh + 0.015, z, colors.trim);
      col.addBox(col.solid, tw * 0.58, 0.035, td * 0.58, x, base + rh + 0.058, z, shade(ROOF_ZINC, 0, grey, archived));
      if (level !== "low") addDormers(col, x, base + 0.02, z, tw, td, rh, colors, slateC);
      chimney(rh);
      return base + rh + 0.08;
    }
    case "dome": {
      const r = m * 0.36;
      col.addCylinder(col.solid, r * 1.08, r * 1.08, 0.25, 14, x, topY + 0.095, z, colors.trim);
      if (level === "full") {
        col.addCylinder(colors.windowTarget, r * 1.09, r * 1.09, 0.08, 12, x, topY + 0.12, z, colors.glass);
      }
      const geo = new THREE.SphereGeometry(r, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2);
      const domeColor = shade(familyKey === "academic" ? ROOF_GOLD : ROOF_COPPER, 0, grey, archived);
      col.addGeo(col.accent, geo, domeColor, compose(x, topY + 0.22, z));
      geo.dispose();
      col.addCylinder(col.solid, r * 0.22, r * 0.24, 0.14, 8, x, topY + 0.22 + r + 0.04, z, colors.trim);
      col.addCylinder(col.solid, 0.018, 0.028, 0.34, 6, x, topY + 0.22 + r + 0.26, z, S.roofDarkColor);
      return topY + 0.22 + r + 0.43;
    }
    case "spire": {
      const top = flatSlab("#545b64");
      // Stepped mechanical penthouse crown with louvered accent panels.
      const phW = tw * 0.62;
      const phD = td * 0.62;
      const phH = Math.min(0.42, m * 0.28);
      col.addBox(col.solid, phW, phH + 0.02, phD, x, top + (phH - 0.02) / 2, z, colors.bodyDark, 0, 0, 0, true);
      col.addBox(col.solid, phW + 0.06, 0.036, phD + 0.06, x, top + phH + 0.018, z, colors.metal);
      if (level !== "low") {
        col.addBox(col.accent, phW + 0.018, phH * 0.42, phD + 0.018, x, top + phH * 0.52, z, colors.steel);
      }
      const base = top + phH + 0.036;
      const sh = Math.min(1.9, 0.85 + m * 0.48);
      col.addCylinder(col.solid, m * 0.11, m * 0.15, 0.28, 8, x, base + 0.14, z, colors.metal);
      col.addCone(col.accent, m * 0.09, sh * 0.62, 8, x, base + 0.28 + sh * 0.31, z, shade(ROOF_ZINC, 0.08, grey, archived));
      col.addCylinder(col.solid, 0.012, 0.026, sh * 0.55, 6, x, base + 0.28 + sh * 0.62 + sh * 0.275, z, colors.metal);
      return base + 0.28 + sh * 1.17;
    }
    case "garden": {
      const top = flatSlab("#78766e");
      // Landscaped terrace with concrete planters, layered foliage and glass skylight.
      const deckW = tw * 0.84;
      const deckD = td * 0.84;
      col.addBox(col.solid, deckW, 0.07, deckD, x, top + 0.015, z, shade(PLANTER_GREEN, 0, grey, archived));
      col.addBox(col.solid, deckW * 0.36, 0.07, deckD * 0.34, x, top + 0.06, z, shade(CONCRETE_LIGHT, 0, grey, archived));
      if (level !== "low") {
        col.addBox(colors.windowTarget, deckW * 0.3, 0.09, deckD * 0.28, x, top + 0.11, z, colors.glass);
        col.addBox(col.solid, 0.24, 0.18, 0.24, x - tw * 0.26, top + 0.14, z - td * 0.22, shade(HEDGE_GREEN, 0, grey, archived));
        col.addBox(col.solid, 0.2, 0.15, 0.2, x + tw * 0.26, top + 0.12, z + td * 0.2, shade(HEDGE_LIGHT, 0, grey, archived));
      }
      if (level === "full") {
        col.addBox(col.solid, tw * 0.54, 0.1, 0.12, x, top + 0.1, z - td * 0.3, shade(HEDGE_GREEN, 0, grey, archived));
        col.addBox(col.solid, 0.12, 0.1, td * 0.44, x - tw * 0.3, top + 0.1, z + td * 0.08, shade(HEDGE_LIGHT, 0, grey, archived));
      }
      return top + 0.24;
    }
    case "helipad": {
      const top = flatSlab("#464d56");
      col.addCylinder(col.solid, m * 0.35, m * 0.35, 0.02, 16, x, top + 0.02, z, "#cbd5e1");
      col.addCylinder(col.accent, m * 0.28, m * 0.28, 0.02, 16, x, top + 0.032, z, shade("#475569", 0, grey, archived));
      col.addCylinder(col.accent, m * 0.22, m * 0.22, 0.02, 16, x, top + 0.044, z, shade("#e2e8f0", 0, grey, archived));
      col.addCylinder(col.solid, m * 0.18, m * 0.18, 0.02, 16, x, top + 0.056, z, shade("#334155", 0, grey, archived));
      // Subtle H marking bars.
      const hw = m * 0.08;
      col.addBox(col.accent, 0.032, 0.016, m * 0.18, x - hw, top + 0.076, z, "#f8fafc");
      col.addBox(col.accent, 0.032, 0.016, m * 0.18, x + hw, top + 0.076, z, "#f8fafc");
      col.addBox(col.accent, hw * 2, 0.016, 0.032, x, top + 0.076, z, "#f8fafc");
      return top + 0.095;
    }
    case "tanks": {
      const top = flatSlab("#63676d");
      const tr = Math.min(0.22, m * 0.15);
      const tx = x + tw * 0.2;
      const tz = z - td * 0.16;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        col.addBox(col.solid, 0.028, 0.24, 0.028, tx + lx * tr * 0.6, top + 0.1, tz + lz * tr * 0.6, colors.steel);
      }
      col.addCylinder(col.solid, tr, tr, 0.36, 10, tx, top + 0.4, tz, shade("#6b7480", 0, grey, archived));
      col.addCylinder(col.accent, tr * 1.08, tr * 1.08, 0.03, 10, tx, top + 0.24, tz, colors.steel);
      col.addCone(col.solid, tr * 1.08, 0.14, 10, tx, top + 0.65, tz, shade("#4b535e", 0, grey, archived));
      // Cooling duct box and twin exhaust stacks.
      col.addBox(col.solid, tw * 0.32, 0.24, td * 0.22, x - tw * 0.18, top + 0.1, z + td * 0.18, colors.metal);
      col.addCylinder(col.accent, 0.036, 0.036, 0.32, 8, x - tw * 0.24, top + 0.34, z - td * 0.14, colors.steel);
      col.addCylinder(col.accent, 0.036, 0.036, 0.24, 8, x - tw * 0.1, top + 0.3, z - td * 0.14, colors.metal);
      return top + 0.72;
    }
    case "sawtooth": {
      const bays = td >= 1.35 ? 3 : 2;
      const bd = (td * 0.96) / bays;
      const rh = Math.min(0.42, bd * 0.68);
      const base = topY + 0.03;
      const quads = [];
      for (let i = 0; i < bays; i += 1) {
        const bz = z - td * 0.48 + bd * (i + 0.5);
        const geo = sawGeometry(tw * 0.96, rh, bd);
        col.addGeo(col.solid, geo, roofColor, compose(x, base, bz));
        col.addEdges(geo, MAT, 20);
        geo.dispose();
        quads.push({ x, y: base + rh * 0.5, z: bz + bd / 2 + 0.014, w: tw * 0.88, h: rh * 0.74, face: "+z" });
        if (level !== "low") {
          // Gutter divider beam between north-light bays.
          col.addBox(col.accent, tw * 0.98, 0.03, 0.05, x, base + 0.02, bz - bd / 2, colors.steel);
        }
      }
      const glass = quadsGeometry(quads);
      col.addGeo(colors.windowTarget, glass, colors.glass, null);
      glass.dispose();
      if (level !== "low") {
        // Cylindrical factory exhaust vent beside the skylight bays.
        col.addCylinder(col.solid, 0.06, 0.06, 0.26, 8, x + tw * 0.34, base + rh * 0.65, z - td * 0.34, colors.steel);
        col.addCylinder(col.accent, 0.082, 0.082, 0.035, 8, x + tw * 0.34, base + rh * 0.65 + 0.13, z - td * 0.34, colors.metal);
      }
      return base + rh + 0.04;
    }
    case "clock": {
      const top = flatSlab();
      const ts = Math.min(0.5, m * 0.34);
      const th = 0.78;
      col.addBox(col.solid, ts, th + 0.02, ts, x, top + (th - 0.02) / 2, z, colors.body, 0, 0, 0, true);
      col.addBox(col.solid, ts + 0.08, 0.045, ts + 0.08, x, top + th + 0.022, z, colors.trim);
      const face = quadsGeometry([
        { x, y: top + th * 0.68, z: z + ts / 2 + 0.014, w: ts * 0.66, h: ts * 0.66, face: "+z" },
        { x: x + ts / 2 + 0.014, y: top + th * 0.68, z, w: ts * 0.66, h: ts * 0.66, face: "+x" },
      ]);
      col.addGeo(col.accent, face, "#f5f1e6", null);
      face.dispose();
      const capH = 0.36;
      const cap = new THREE.ConeGeometry(Math.SQRT1_2, capH, 4);
      col.addGeo(col.solid, cap, roofColor, compose(x, top + th + 0.045 + capH / 2, z, Math.PI / 4, ts * 1.12, 1, ts * 1.12));
      cap.dispose();
      return top + th + 0.045 + capH;
    }
    case "pyramid": {
      const rh = Math.min(1.05, m * 0.56);
      col.addBox(col.solid, tw * 1.04, 0.08, td * 1.04, x, topY + Z_EPS, z, colors.trim);
      const geo = new THREE.ConeGeometry(Math.SQRT1_2, rh, 4);
      col.addGeo(col.accent, geo, shade(ROOF_ZINC, 0.06, grey, archived), compose(x, topY + 0.08 + rh / 2, z, Math.PI / 4, tw * 0.96, 1, td * 0.96));
      geo.dispose();
      col.addCylinder(col.solid, 0.02, 0.04, 0.28, 6, x, topY + 0.08 + rh + 0.14, z, colors.metal);
      return topY + 0.08 + rh + 0.28;
    }
    case "crown": {
      const top = flatSlab("#3c434d");
      const ch = Math.min(0.68, 0.34 + m * 0.2);
      const steps = 3;
      let curY = top + Z_EPS;
      for (let i = 0; i < steps; i += 1) {
        const sc = 0.88 - i * 0.18;
        const sh = ch / steps;
        col.addBox(col.solid, tw * sc, sh, td * sc, x, curY + sh / 2, z, i === steps - 1 ? colors.trim : colors.bodyDark, 0, 0, 0, true);
        col.addBox(col.accent, tw * sc + 0.04, 0.032, td * sc + 0.04, x, curY + sh, z, colors.metal);
        curY += sh + 0.02;
      }
      return curY + 0.06;
    }
    case "pagoda": {
      const tiersCount = m >= 1.4 ? 3 : 2;
      let curY = topY + Z_EPS;
      let peak = curY;
      for (let i = 0; i < tiersCount; i += 1) {
        const sc = 1.0 - i * 0.26;
        const eaveW = tw * (sc + 0.16);
        const eaveD = td * (sc + 0.16);
        const coreH = 0.24;
        col.addBox(col.solid, tw * sc * 0.8, coreH, td * sc * 0.8, x, curY + coreH / 2, z, colors.body);
        col.addBox(col.solid, eaveW, 0.06, eaveD, x, curY + coreH + 0.03, z, shade(ROOF_SLATE, 0.02, grey, archived));
        curY += coreH + 0.08;
        peak = curY;
      }
      col.addCylinder(col.accent, 0.015, 0.035, 0.34, 6, x, curY + 0.17, z, shade(ROOF_GOLD, 0, grey, archived));
      return peak + 0.34;
    }
    case "solar": {
      const top = flatSlab("#545b64");
      const rows = Math.max(2, Math.min(4, Math.floor(td / 0.36)));
      const pw = tw * 0.78;
      for (let i = 0; i < rows; i += 1) {
        const rz = z - td * 0.32 + (i / Math.max(1, rows - 1)) * td * 0.64;
        col.addBox(col.accent, pw, 0.024, 0.22, x, top + Z_EPS + 0.12, rz, shade("#193856", 0, grey, archived), 0.36, 0, 0);
        col.addBox(col.solid, pw * 0.9, 0.09, 0.03, x, top + Z_EPS + 0.045, rz, colors.steel);
      }
      return top + Z_EPS + 0.26;
    }
    case "lantern": {
      const top = flatSlab("#63686f");
      const lw = tw * 0.48;
      const ld = td * 0.48;
      const lh = Math.min(0.46, 0.26 + m * 0.14);
      col.addBox(colors.windowTarget, lw, lh, ld, x, top + Z_EPS + lh / 2, z, colors.glass);
      col.addBox(col.solid, lw + 0.12, 0.06, ld + 0.12, x, top + Z_EPS + lh + 0.03, z, colors.trim);
      const capH = 0.26;
      const cap = new THREE.ConeGeometry(Math.SQRT1_2, capH, 4);
      col.addGeo(col.accent, cap, roofColor, compose(x, top + Z_EPS + lh + 0.06 + capH / 2, z, Math.PI / 4, lw * 1.16, 1, ld * 1.16));
      cap.dispose();
      return top + Z_EPS + lh + 0.06 + capH;
    }
    case "butterfly": {
      const base = topY + Z_EPS + 0.04;
      const wingW = tw * 0.56;
      const lift = Math.min(0.28, m * 0.18);
      col.addBox(col.solid, wingW, 0.06, td * 1.04, x - tw * 0.24, base + lift * 0.4, z, shade(ROOF_ZINC, 0, grey, archived), 0, 0, -0.24);
      col.addBox(col.solid, wingW, 0.06, td * 1.04, x + tw * 0.24, base + lift * 0.4, z, shade(ROOF_ZINC, 0, grey, archived), 0, 0, 0.24);
      col.addBox(col.accent, tw * 0.18, 0.08, td * 0.96, x, base, z, colors.steel);
      return base + lift + 0.12;
    }
    case "penthouse": {
      const top = flatSlab("#5d626a");
      const pw = tw * 0.68;
      const pd = td * 0.64;
      const ph = Math.min(0.56, 0.34 + m * 0.16);
      col.addBox(col.solid, pw, ph, pd, x, top + Z_EPS + ph / 2, z, colors.bodyDark, 0, 0, 0, true);
      col.addBox(colors.windowTarget, pw + 0.02, ph * 0.45, pd + 0.02, x, top + Z_EPS + ph * 0.52, z, colors.glass);
      col.addBox(col.solid, pw + 0.12, 0.05, pd + 0.12, x, top + Z_EPS + ph + 0.025, z, colors.trim);
      return top + Z_EPS + ph + 0.06;
    }
    case "arch": {
      const base = topY + Z_EPS + 0.03;
      const r = Math.min(tw, td) * 0.44;
      col.addBox(col.solid, tw * 1.02, 0.06, td * 1.02, x, base, z, colors.trim);
      const geo = new THREE.CylinderGeometry(r, r, td * 0.92, 12, 1, false, 0, Math.PI);
      geo.rotateZ(Math.PI / 2);
      geo.rotateY(Math.PI / 2);
      col.addGeo(col.accent, geo, shade(ROOF_ZINC, 0.04, grey, archived), compose(x, base + 0.03, z, 0, 1, 0.68, 1));
      geo.dispose();
      return base + r * 0.72 + 0.06;
    }
    case "spire_twin": {
      const top = flatSlab("#4f5660");
      const sh = Math.min(1.85, 0.75 + m * 0.48);
      const off = tw * 0.22;
      for (const side of [-1, 1]) {
        col.addBox(col.solid, tw * 0.28, 0.24, td * 0.34, x + side * off, top + Z_EPS + 0.12, z, colors.bodyDark);
        col.addCone(col.accent, m * 0.065, sh * 0.52, 8, x + side * off, top + Z_EPS + 0.24 + sh * 0.26, z, shade(ROOF_ZINC, 0.08, grey, archived));
        col.addCylinder(col.solid, 0.012, 0.022, sh * 0.48, 6, x + side * off, top + Z_EPS + 0.24 + sh * 0.52 + sh * 0.24, z, colors.metal);
      }
      return top + Z_EPS + 0.24 + sh;
    }
    default: {
      const top = flatSlab();
      if (["glass", "stone"].includes(familyKey) && level !== "low") {
        // Architectural penthouse enclosure above standard flat roofs.
        const pw = tw * 0.48;
        const pd = td * 0.44;
        const ph = 0.28;
        col.addBox(col.solid, pw, ph + 0.02, pd, x - tw * 0.12, top + (ph - 0.02) / 2, z - td * 0.14, shade(ROOF_SLATE, 0.04, grey, archived), 0, 0, 0, true);
        col.addBox(col.solid, pw + 0.045, 0.03, pd + 0.045, x - tw * 0.12, top + ph + 0.015, z - td * 0.14, colors.metal);
      } else {
        clutter(top);
      }
      return top + 0.34;
    }
  }
}

/**
 * Add signature twilight ArchViz articulation to tall hero skyscrapers
 * (h >= 10.5), alternating deterministically between a cantilevered
 * dark-balcony high-rise and a sculpted corner-fin corporate tower.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, y, z
 *     Building base center coordinates.
 * w, h, d
 *     Base footprint width, total height and depth.
 * bodyTopY
 *     World Y coordinate of the top of the highest tier.
 * topW, topD
 *     Width and depth of the highest tier.
 * gh
 *     Ground storey height.
 * colors
 *     Resolved building colour dictionary.
 * seed
 *     Deterministic building hash seed.
 * level
 *     Detail level ("low", "medium", "full").
 * tiers
 *     Optional tier bounds array of { y0, y1, tw, td } used to keep ledges
 *     and bands clear of setback terraces.
 *
 * Returns
 * -------
 * crownPeakY
 *     Highest Y reached by the hero articulation, or bodyTopY when skipped.
 */
function addHeroSkyscraperArticulation(col, x, y, z, w, h, d, bodyTopY, topW, topD, gh, colors, seed, level, tiers = []) {
  if (level === "low") return bodyTopY;
  const bronze = "#343946";
  const charcoal = "#22262e";
  const slateWeb = "#2a303b";
  const smokedGlass = "#19212c";
  const crownGlow = "#ffcf86";
  const isBalconyTower = (seed & 1) === 0;
  const shaftStartY = y + PLINTH + gh + 0.15;
  const shaftH = bodyTopY - shaftStartY;
  if (shaftH < 2.0) return bodyTopY;
  const joins = tiers.slice(0, -1).map((t) => t.y1);
  joins.push(bodyTopY);
  const tierAt = (fy) => {
    for (const t of tiers) {
      if (fy >= t.y0 && fy <= t.y1) return t;
    }
    return { tw: Math.min(w, topW), td: Math.min(d, topD) };
  };

  if (isBalconyTower) {
    // Dark charcoal-slate core vertical accent strips on front faces
    const coreH = shaftH - 0.18;
    const coreMidY = shaftStartY + coreH / 2;
    for (const f of frontFaces(x, z, w, d)) {
      for (const frac of [-0.28, 0.28]) {
        faceBox(col, col.solid, f, f.len * frac, coreMidY, 0.028, 0.09, coreH, 0.06, charcoal);
      }
    }

    // Thin dark-bronze wrap-around horizontal balcony ledges every ~1.35m,
    // clamped to the active tier footprint and stopped below the sky-loggia
    const ledgeStep = 1.35;
    for (let fy = shaftStartY + 0.45; fy < bodyTopY - 2.6; fy += ledgeStep) {
      const ledgeY = nudgeFromJoins(fy + Z_EPS, joins, 0.14);
      if (ledgeY >= bodyTopY - 2.55) break;
      const t = tierAt(ledgeY);
      const lw = t.tw;
      const ld = t.td;
      col.addBox(col.solid, lw + 0.22, 0.045, ld + 0.22, x, ledgeY, z, bronze);
      if (level === "full") {
        col.addBox(col.accent, lw + 0.23, 0.022, ld + 0.23, x, ledgeY + 0.065, z, charcoal);
      }
    }

    // Recessed double-height sky-loggia near the top
    const loggiaBottom = nudgeFromJoins(bodyTopY - 2.35, joins, 0.08);
    const loggiaH = 1.25;
    const loggiaTop = loggiaBottom + loggiaH;
    const loggiaMidY = loggiaBottom + loggiaH / 2;
    col.addBox(col.solid, topW + 0.05, loggiaH, topD + 0.05, x, loggiaMidY, z, smokedGlass);
    col.addBox(col.solid, topW + 0.24, 0.055, topD + 0.24, x, loggiaBottom - Z_EPS, z, bronze);
    col.addBox(col.solid, topW + 0.24, 0.055, topD + 0.24, x, loggiaTop + Z_EPS, z, bronze);
    if (level === "full") {
      for (const f of frontFaces(x, z, topW, topD)) {
        for (const frac of [-0.36, -0.12, 0.12, 0.36]) {
          faceBox(col, col.accent, f, f.len * frac, loggiaMidY, 0.075, 0.045, loggiaH, 0.06, bronze);
        }
      }
      col.addBox(colors.windowTarget, topW + 0.09, 0.045, topD + 0.09, x, loggiaTop - 0.06, z, crownGlow);
    }

    // Sleek illuminated architectural crown rim cleared above bodyTopY and cornice
    const crownRimBottom = bodyTopY + 0.08;
    col.addBox(col.solid, topW + 0.20, 0.10, topD + 0.20, x, crownRimBottom + 0.05, z, charcoal);
    col.addBox(colors.windowTarget, topW + 0.23, 0.036, topD + 0.23, x, crownRimBottom + 0.05, z, crownGlow);
    return crownRimBottom + 0.10;
  }

  // Sculpted corner-fin corporate tower
  // Multi-story louvered concrete base podium
  const podiumH = Math.min(2.15, Math.max(1.2, gh + 0.95));
  const podiumBase = y + PLINTH;
  const podiumTopY = nudgeFromJoins(podiumBase + podiumH, joins, 0.08);
  const podiumSpan = podiumTopY - podiumBase;
  const podiumMidY = podiumBase + podiumSpan / 2;
  col.addBox(col.solid, w + 0.16, 0.09, d + 0.16, x, podiumTopY, z, bronze);
  for (const f of frontFaces(x, z, w, d)) {
    const louverCount = Math.max(4, Math.round(f.len / (level === "full" ? 0.18 : 0.30)));
    for (let k = 1; k < louverCount; k += 1) {
      const u = -f.len / 2 + (f.len * k) / louverCount;
      faceBox(col, col.accent, f, u, podiumMidY, 0.065, 0.028, podiumSpan - 0.12, 0.095, slateWeb);
    }
  }

  // Bold sweeping vertical corner buttress fins rising up the full height
  const finBottom = podiumBase + Z_EPS;
  const finH = bodyTopY - finBottom + 0.18;
  const finMidY = finBottom + finH / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const fx = x + sx * (w / 2 + 0.04);
      const fz = z + sz * (d / 2 + 0.04);
      col.addBox(col.solid, 0.16, finH, 0.16, fx, finMidY, fz, charcoal);
      col.addBox(col.accent, 0.08, finH + 0.16, 0.24, fx + sx * 0.03, finMidY + 0.08, fz, bronze);
      col.addBox(col.accent, 0.24, finH + 0.16, 0.08, fx, finMidY + 0.08, fz + sz * 0.03, bronze);
    }
  }

  // Deep recessed dark smoked-glass bay framing mullions on front faces
  const bayMidY = (podiumTopY + bodyTopY) / 2;
  const bayH = bodyTopY - podiumTopY - 0.08;
  if (bayH > 0.5) {
    for (const f of frontFaces(x, z, w, d)) {
      const bays = level === "full" ? 3 : 2;
      for (let k = 1; k < bays; k += 1) {
        const u = -f.len / 2 + (f.len * k) / bays;
        faceBox(col, col.solid, f, u, bayMidY, 0.045, 0.055, bayH, 0.09, smokedGlass);
      }
    }
  }

  // Rooftop mechanical crown and antenna spire cleared above bodyTopY
  const crownW = topW * 0.72;
  const crownD = topD * 0.72;
  const crownH = 0.56;
  const crownBase = bodyTopY + 0.04;
  col.addBox(col.solid, crownW, crownH, crownD, x, crownBase + crownH / 2, z, charcoal, 0, 0, 0, true);
  col.addBox(col.accent, crownW + 0.08, 0.06, crownD + 0.08, x, crownBase + crownH + 0.01, z, bronze);
  col.addBox(colors.windowTarget, crownW + 0.03, 0.032, crownD + 0.03, x, crownBase + crownH - 0.08, z, crownGlow);
  const spireBase = crownBase + crownH + 0.04;
  const spireH = Math.min(2.1, h * 0.18);
  col.addCylinder(col.solid, 0.035, 0.06, spireH * 0.35, 8, x, spireBase + spireH * 0.175, z, bronze);
  col.addCylinder(col.accent, 0.012, 0.028, spireH * 0.65, 6, x, spireBase + spireH * 0.675, z, colors.metal);
  return spireBase + spireH;
}

/**
 * Draw a styled building into the collector.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector from index.js, with style set to ZONING_STYLE.
 * p
 *     Placement { x, y, z, width, height, depth, isDormant, node }.
 * look
 *     { family, variant, accent, lit, archived, detail } where accent is the
 *     language colour, lit marks a start-here landmark and detail is a
 *     detailLevel() value ("full" when left out).
 *
 * Returns
 * -------
 * shape
 *     { bodyTopY, peakY, topW, topD, frontZ, doorY, roofFlat, frontWindows,
 *     round, floorStep } used by data signs. frontWindows holds window quads
 *     on the +z and +x faces of the lowest tier.
 */
export function addStyledBuilding(col, p, look) {
  const fam = STYLE_FAMILIES[look.family] ?? STYLE_FAMILIES.plain;
  const { variant } = look;
  const level = look.detail ?? "full";
  const { x, y, z, width: w, height: h, depth: d } = p;
  const seed = hashString(`${p.node?.repoName ?? ""}:${x.toFixed(2)}:${z.toFixed(2)}`);
  const dormant = Boolean(p.isDormant);
  const archived = Boolean(look.archived);
  const grey = archived ? 0.78 : dormant ? 0.62 : 0;
  const body = shade(variant.body, variant.tint, grey, archived);
  const heritage = ["brick", "academic", "boutique"].includes(look.family);
  const campus = ["stone", "pavilion"].includes(look.family);
  const industrial = ["industrial", "utility"].includes(look.family);

  const colors = {
    body,
    bodyDark: shade(variant.body, variant.tint - 0.09, grey, archived),
    reveal: shade(variant.body, variant.tint - 0.34, grey * 0.6, archived),
    trim: shade(fam.trim, 0, grey * 0.7, archived),
    lintel: shade(fam.trim, -0.09, grey * 0.7, archived),
    plinth: shade(fam.plinth, 0, grey * 0.5, archived),
    fascia: shade(fam.plinth, -0.11, grey * 0.5, archived),
    accent: shade(look.accent ?? "#8a97a6", 0, grey, archived),
    awning: shade(look.accent ?? "#8a97a6", -0.08, grey, archived),
    mullion: shade("#242b35", 0, grey * 0.4, archived),
    metal: shade("#8c95a0", 0, grey * 0.4, archived),
    steel: shade(STEEL_DARK, 0, grey * 0.4, archived),
    shutter: shade("#626973", 0, grey * 0.4, archived),
    door: shade("#362b24", 0, grey * 0.5, archived),
    tank: shade("#646d77", 0, grey, archived),
    tankTop: shade("#404750", 0, grey, archived),
    glass: dormant ? col.style.windowDormantColor : look.lit ? col.style.landmarkWindow : fam.glass,
    windowTarget: dormant ? col.windowsDormant : col.windowsActive,
    slateRoof: Boolean(variant.slateRoof),
    level,
    seed,
  };
  if (col.solidMat && col.solidMat.isMaterial) {
    applyFacadePbrMaps(col.solidMat, look.family);
  }
  const solidStart = col.solid.length;
  const accentStart = col.accent.length;
  const addGlass = (quads) => {
    if (quads.length === 0) return;
    const geo = quadsGeometry(quads);
    col.addGeo(colors.windowTarget, geo, colors.glass, null);
    geo.dispose();
    varyGlass(colors.windowTarget[colors.windowTarget.length - 1], seed);
  };

  col.addBox(col.solid, w + 0.22, PLINTH, d + 0.22, x, y + PLINTH / 2, z, colors.plinth, 0, 0, 0, true);

  const plan = tierPlan(h, variant.setbacks);
  const bodyH = Math.max(0.6, h - PLINTH);
  const gh = groundStorey(bodyH * plan[0].share, variant.floorStep);
  let base = y + PLINTH;
  let topW = w;
  let topD = d;
  const windows = [];
  let frontWindows = [];
  let ground = null;
  const tierBounds = [];

  plan.forEach((tier, i) => {
    const th = bodyH * tier.share;
    const tw = w * tier.scale;
    const td = d * tier.scale;
    const y0 = base;
    const y1 = base + th;
    const tierEmbed = i > 0 ? Z_EPS : 0;
    const tierBottom = y0 - tierEmbed;
    const tierH = th + tierEmbed;
    const startY = i === 0 ? y0 + gh : y0;
    tierBounds.push({ y0, y1, tw, td });

    if (i > 0 && !fam.round) {
      addPlanterStrip(col, x, y0, z, tw, td, topW, topD, colors, grey, archived, level);
    }

    if (fam.round) {
      const r = tw / 2;
      const geo = new THREE.CylinderGeometry(r, r, tierH, 14, Math.max(1, Math.min(12, Math.round(th / variant.floorStep))));
      col.addGeo(col.solid, geo, colors.body, compose(x, tierBottom + tierH / 2, z));
      col.addEdges(geo, MAT, 40);
      geo.dispose();
      const step = variant.floorStep;
      for (let fy = (i === 0 ? startY : y0) + step * 0.55; fy + 0.12 < y1; fy += step) {
        col.addCylinder(colors.windowTarget, r + 0.015, r + 0.015, step * 0.42, 14, x, fy, z, colors.glass);
        if (level !== "low") {
          // Cantilevered circular floor plate ring.
          col.addCylinder(col.solid, r + 0.075, r + 0.075, 0.04, 14, x, fy - step * 0.28, z, colors.trim);
        }
      }
      if (i === 0) {
        col.addCylinder(colors.windowTarget, r + 0.012, r + 0.012, gh * 0.72, 14, x, y0 + gh * 0.44, z, colors.glass);
        col.addCylinder(col.solid, r + 0.08, r + 0.08, 0.055, 14, x, y0 + gh, z, colors.trim);
      }
      if (level === "full") {
        // Vertical brise-soleil ribs around the round pavilion drum.
        const ribs = 10;
        for (let k = 0; k < ribs; k += 1) {
          const ang = (Math.PI * 2 * k) / ribs;
          const rx = x + Math.cos(ang) * (r + 0.032);
          const rz = z + Math.sin(ang) * (r + 0.032);
          col.addBox(col.accent, 0.025, th - 0.14, 0.025, rx, y0 + th / 2, rz, colors.metal, 0, -ang, 0);
        }
      }
      col.addCylinder(col.solid, r + 0.1, r + 0.1, 0.045, 14, x, y1 - 0.065, z, colors.trim);
      col.addCylinder(col.solid, r + 0.05, r + 0.05, 0.068, 14, x, y1 + 0.002, z, colors.accent);
    } else {
      const segs = level === "low" ? 1 : Math.max(1, Math.min(16, Math.round(th / variant.floorStep)));
      const geo = new THREE.BoxGeometry(tw, tierH, td, 1, segs, 1);
      col.addGeo(col.solid, geo, colors.body, compose(x, tierBottom + tierH / 2, z));
      col.addEdges(geo, MAT, 28);
      geo.dispose();
      const added = col.solid[col.solid.length - 1];
      const pos = added?.getAttribute?.("position");
      const color = added?.getAttribute?.("color");
      if (pos && color) {
        const rowH = th / segs;
        for (let k = 0; k < pos.count; k += 1) {
          const t = floorTint(seed + i * 977, Math.round((pos.getY(k) - y0) / rowH));
          color.setXYZ(k, color.getX(k) * t, color.getY(k) * t, color.getZ(k) * t);
        }
      }
      if (i === 0) {
        ground = addGroundFloor(col, look.family, x, z, tw, td, y0, gh, colors, level);
        addPodiumStyle(col, variant.podiumStyle, x, z, tw, td, y0, gh, colors, level);
      }

      if (variant.facade === "bands") {
        const step = variant.floorStep;
        for (let fy = startY + step * 0.55; fy + 0.12 < y1; fy += step) {
          col.addBox(colors.windowTarget, tw + 0.032, step * 0.36, td + 0.032, x, fy, z, colors.glass);
          if (level !== "low") {
            col.addBox(col.accent, tw + 0.06, 0.034, td + 0.06, x, fy - step * 0.21, z, look.family === "glass" ? colors.metal : colors.trim);
            if (level === "full") {
              for (const f of frontFaces(x, z, tw, td)) {
                const n = Math.max(2, Math.round(f.len / 0.26));
                for (let k = 1; k < n; k += 1) {
                  faceBox(col, col.accent, f, -f.len / 2 + (f.len * k) / n, fy, 0.025, 0.018, step * 0.38, 0.018, colors.mullion);
                }
              }
            }
          }
        }
      } else {
        const quads = tierWindows(variant.facade, x, z, tw, td, startY, y1, variant);
        windows.push(...quads);
        const front = quads.filter((q) => q.face === "+z" || q.face === "+x");
        if (i === 0) frontWindows = front;
        if (variant.facade === "strips" || variant.facade === "curtain") {
          addCurtainWallDetail(col, x, z, tw, td, startY, y1, variant, colors, level);
        } else if (["louvers", "chevron", "diagrid", "terraced", "ribbon", "bay"].includes(variant.facade)) {
          addFacadePatternDetail(col, variant.facade, x, z, tw, td, startY, y1, variant, colors, level);
        } else {
          addWindowDetail(col, front, variant.facade, colors, level);
        }
      }

      if (heritage && level !== "low") {
        // Projecting stone string courses every second floor on heritage facades.
        const step = variant.floorStep;
        for (let fy = startY + step * 2; fy < y1 - 0.32; fy += step * 2) {
          col.addBox(col.solid, tw + 0.08, 0.038, td + 0.08, x, fy, z, colors.trim);
        }
      }

      if (campus) {
        addCampusPlatesAndLouvers(col, x, z, tw, td, startY, y1, variant, colors, level);
      }

      if (industrial) {
        addIndustrialBays(col, x, z, tw, td, startY, y1, colors, level);
      }

      if (variant.balconies && i === 0 && (variant.facade === "grid" || variant.facade === "arched" || campus)) {
        const step = variant.floorStep;
        const posts = level === "full" ? 6 : 0;
        for (let fy = startY + step * 0.08; fy + step * 0.6 < y1; fy += step * 2) {
          for (const f of frontFaces(x, z, tw, td)) {
            const bl = f.len * 0.56;
            faceBox(col, col.solid, f, 0, fy, 0.1, bl, 0.048, 0.2, colors.trim);
            faceBox(col, col.accent, f, 0, fy + 0.17, 0.19, bl, 0.022, 0.022, colors.mullion);
            if (posts > 0) {
              for (let k = 0; k <= posts; k += 1) {
                faceBox(col, col.accent, f, -bl / 2 + (bl * k) / posts, fy + 0.09, 0.19, 0.014, 0.14, 0.014, colors.mullion);
              }
            } else if (level !== "low") {
              faceBox(col, col.accent, f, 0, fy + 0.1, 0.19, bl, 0.12, 0.012, campus ? colors.glass : colors.accent);
            }
          }
        }
      }

      addCornice(col, x, y1, z, tw, td, colors, level, heritage);
    }

    base = y1;
    topW = tw;
    topD = td;
  });

  addGlass(windows);
  if (ground?.glass.length) addGlass(ground.glass);

  // Recessed entrance door with stone frame, step and sleek canopy on +z.
  const frontZ = z + (fam.round ? w / 2 : d / 2);
  const doorY = y + PLINTH + 0.25;
  const doorH = Math.min(0.52, gh * 0.72);
  if (level !== "low") {
    col.addBox(col.solid, 0.38, doorH + 0.05, 0.032, x, y + PLINTH + (doorH + 0.05) / 2, frontZ + 0.012, colors.reveal);
    col.addBox(col.solid, 0.48, 0.05, 0.18, x, y + PLINTH + 0.025, frontZ + 0.09, colors.plinth);
  }
  col.addBox(col.solid, 0.28, doorH, 0.03, x, y + PLINTH + doorH / 2, frontZ + 0.02, colors.door);
  col.addBox(col.accent, 0.52, 0.036, 0.24, x, y + PLINTH + doorH + 0.06, frontZ + 0.12, look.family === "glass" || campus ? colors.metal : colors.accent);

  const bodyTopY = base;
  const roofKind = fam.round && !["dome", "flat", "spire", "garden", "lantern", "arch"].includes(variant.roof) ? "dome" : variant.roof;
  const roofPeakY = addRoof(col, roofKind, look.family, x, bodyTopY, z, topW, topD, colors, grey, archived);
  const flatDeckRoof = ["flat", "garden", "penthouse", "solar"].includes(roofKind);
  const propPeakY = flatDeckRoof && variant.rooftopProp && variant.rooftopProp !== "none"
    ? addRooftopProp(col, variant.rooftopProp, x, bodyTopY + 0.07, z, topW, topD, colors, grey, archived, level)
    : bodyTopY;
  const heroPeakY = h >= 10.5 && !fam.round
    ? addHeroSkyscraperArticulation(col, x, y, z, w, h, d, bodyTopY, topW, topD, gh, colors, seed, level, tierBounds)
    : bodyTopY;
  const peakY = Math.max(roofPeakY, propPeakY, heroPeakY);

  for (const [list, from] of [[col.solid, solidStart], [col.accent, accentStart]]) {
    for (let k = from; k < list.length; k += 1) {
      const g = list[k];
      const pos = g?.getAttribute?.("position");
      const nor = g?.getAttribute?.("normal");
      const color = g?.getAttribute?.("color");
      if (!pos || !color) continue;
      bakeWeather(pos.array, nor?.array ?? null, color.array, y, seed);
      color.needsUpdate = true;
    }
  }

  return {
    bodyTopY,
    peakY,
    topW,
    topD,
    frontZ,
    doorY,
    roofFlat: !["gable", "hip", "mansard", "dome", "sawtooth", "pyramid", "pagoda", "butterfly", "arch"].includes(roofKind),
    frontWindows,
    round: fam.round,
    floorStep: variant.floorStep,
  };
}

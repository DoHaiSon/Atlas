/**
 * Draw one Zoning building into a batch collector: plinth, body tiers,
 * windows, door and roof, all from its style family and variant
 * (styles.js). Everything is baked into the collector's merged batches, so a
 * building adds no draw calls.
 */
import * as THREE from "three";
import { STYLE_FAMILIES } from "./styles.js";

const PLINTH = 0.22;
const GREY = new THREE.Color("#8b949e");
const ARCHIVE_GREY = new THREE.Color("#9a9a94");
const MAT = new THREE.Matrix4();
const POS = new THREE.Vector3();
const QUAT = new THREE.Quaternion();
const SCALE = new THREE.Vector3();
const EULER = new THREE.Euler();

const ROOF_TILE = "#9a4a3a";
const ROOF_SLATE = "#56606d";
const ROOF_COPPER = "#6fa69a";
const ROOF_GOLD = "#c9a227";

/**
 * Compose the shared matrix from a position, Y rotation and scale.
 */
function compose(x, y, z, rotY = 0, sx = 1, sy = 1, sz = 1) {
  EULER.set(0, rotY, 0);
  QUAT.setFromEuler(EULER);
  POS.set(x, y, z);
  SCALE.set(sx, sy, sz);
  return MAT.compose(POS, QUAT, SCALE);
}

/**
 * Colour as hex after a lightness shift and an optional grey-out.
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
 * Gable roof: a prism with its ridge along the longer side.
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
 * One sawtooth bay: vertical face toward +z, slope down to -z.
 */
function sawGeometry(w, rh, d) {
  const hw = w / 2;
  const hd = d / 2;
  const a = [-hw, 0, -hd], b = [hw, 0, -hd], c = [hw, 0, hd], e = [-hw, 0, hd];
  const t1 = [-hw, rh, hd], t2 = [hw, rh, hd];
  return trianglesGeometry([e, c, t2, e, t2, t1, b, a, t1, b, t1, t2, a, e, t1, c, b, t2]);
}

/**
 * Flat quads facing one side, for windows. Each quad is
 * { x, y, z, w, h, face } with face one of "+x", "-x", "+z", "-z".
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
 * Split the body into tiers that step back as they rise.
 */
function tierPlan(height, setbacks) {
  const body = Math.max(0.6, height - PLINTH);
  let steps = setbacks;
  if (body < 3.2) steps = 0;
  else if (body < 4.6) steps = Math.min(steps, 1);
  if (steps === 0) return [{ share: 1, scale: 1 }];
  if (steps === 1) return [{ share: 0.68, scale: 1 }, { share: 0.32, scale: 0.74 }];
  return [{ share: 0.55, scale: 1 }, { share: 0.27, scale: 0.78 }, { share: 0.18, scale: 0.58 }];
}

/**
 * Window quads for one box tier, by facade pattern.
 */
function tierWindows(pattern, cx, cz, tw, td, y0, y1, variant, skipGround) {
  const quads = [];
  const span = y1 - y0;
  const step = variant.floorStep;
  const floors = Math.max(1, Math.min(10, Math.floor((span - 0.12) / step)));
  const gap = 0.02;
  const faces = [
    { face: "+z", len: tw, at: (u, y) => ({ x: cx + u, y, z: cz + td / 2 + gap }) },
    { face: "-z", len: tw, at: (u, y) => ({ x: cx + u, y, z: cz - td / 2 - gap }) },
    { face: "+x", len: td, at: (u, y) => ({ x: cx + tw / 2 + gap, y, z: cz + u }) },
    { face: "-x", len: td, at: (u, y) => ({ x: cx - tw / 2 - gap, y, z: cz + u }) },
  ];
  for (const f of faces) {
    if (pattern === "strips") {
      const cols = Math.max(2, Math.round(f.len * variant.columns * 1.3));
      const cell = f.len / cols;
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        const top = y1 - 0.1;
        const bottom = y0 + (skipGround ? step * 0.9 : 0.1);
        if (top - bottom < 0.2) continue;
        quads.push({ ...f.at(u, (top + bottom) / 2), w: cell * 0.46, h: top - bottom, face: f.face });
      }
      continue;
    }
    const cols = Math.max(1, Math.round(f.len * variant.columns * (pattern === "sparse" ? 0.5 : 1)));
    const cell = f.len / cols;
    // Back faces, seldom seen from the default view, get one ribbon per floor.
    const back = f.face === "-z" || f.face === "-x";
    for (let r = skipGround ? 1 : 0; r < floors; r += 1) {
      if (pattern === "sparse" && r % 2 === 1) continue;
      const fy = y0 + step * (r + 0.55);
      if (fy + step * 0.3 > y1) break;
      if (back) {
        quads.push({ ...f.at(0, fy), w: f.len * 0.78, h: step * 0.3, face: f.face });
        continue;
      }
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        const wide = pattern === "arched" ? Math.min(0.17, cell * 0.42) : Math.min(0.3, cell * 0.56);
        const tall = pattern === "arched" ? step * 0.64 : pattern === "sparse" ? step * 0.34 : step * 0.44;
        quads.push({ ...f.at(u, fy), w: wide, h: tall, face: f.face });
      }
    }
  }
  return { quads, floors };
}

/**
 * Add the roof on the top tier; returns the height of its highest point.
 */
function addRoof(col, kind, familyKey, x, topY, z, tw, td, colors, grey, archived) {
  const S = col.style;
  const flatSlab = (color = colors.trim) => {
    col.addBox(col.solid, tw * 0.94, 0.12, td * 0.94, x, topY + 0.06, z, color, 0, 0, 0, true);
    return topY + 0.12;
  };
  const traditional = ["brick", "boutique", "academic", "plain"].includes(familyKey);
  const tiled = traditional && !colors.slateRoof ? ROOF_TILE : ROOF_SLATE;
  const roofColor = shade(tiled, 0, grey, archived);
  const m = Math.min(tw, td);

  switch (kind) {
    case "gable": {
      const rh = Math.min(0.85, m * 0.45);
      const geo = gableGeometry(tw * 1.04, rh, td * 1.04);
      col.addGeo(col.solid, geo, roofColor, compose(x, topY, z));
      col.addEdges(geo, MAT, 20);
      geo.dispose();
      return topY + rh;
    }
    case "hip": {
      const rh = Math.min(0.8, m * 0.42);
      const geo = new THREE.ConeGeometry(Math.SQRT1_2, rh, 4);
      const k = 1.04;
      col.addGeo(col.solid, geo, roofColor, compose(x, topY + rh / 2, z, Math.PI / 4, tw * k, 1, td * k));
      geo.dispose();
      return topY + rh;
    }
    case "mansard": {
      const rh = Math.min(0.62, m * 0.32);
      const geo = new THREE.CylinderGeometry(0.62 * Math.SQRT1_2, Math.SQRT1_2, rh, 4);
      col.addGeo(col.solid, geo, shade(ROOF_SLATE, 0, grey, archived), compose(x, topY + rh / 2, z, Math.PI / 4, tw * 1.02, 1, td * 1.02));
      geo.dispose();
      col.addBox(col.solid, tw * 0.6, 0.06, td * 0.6, x, topY + rh + 0.03, z, colors.trim);
      return topY + rh + 0.06;
    }
    case "dome": {
      const r = m * 0.36;
      col.addCylinder(col.solid, r * 1.06, r * 1.06, 0.18, 12, x, topY + 0.09, z, colors.trim);
      const geo = new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      const domeColor = shade(familyKey === "academic" ? ROOF_GOLD : ROOF_COPPER, 0, grey, archived);
      col.addGeo(col.accent, geo, domeColor, compose(x, topY + 0.18, z));
      geo.dispose();
      col.addCylinder(col.solid, 0.02, 0.03, 0.28, 5, x, topY + 0.18 + r + 0.14, z, S.roofDarkColor);
      return topY + 0.18 + r + 0.28;
    }
    case "spire": {
      const top = flatSlab();
      const sh = Math.min(1.6, 0.7 + m * 0.4);
      col.addCylinder(col.solid, m * 0.18, m * 0.2, 0.3, 8, x, top + 0.15, z, colors.trim);
      col.addCone(col.solid, m * 0.17, sh, 8, x, top + 0.3 + sh / 2, z, shade(ROOF_SLATE, 0.05, grey, archived));
      return top + 0.3 + sh;
    }
    case "garden": {
      const top = flatSlab();
      col.addBox(col.solid, tw * 0.8, 0.06, td * 0.8, x, top + 0.03, z, shade("#86b36b", 0, grey, archived));
      col.addBox(col.solid, 0.22, 0.2, 0.22, x - tw * 0.22, top + 0.16, z - td * 0.2, shade("#4d915c", 0, grey, archived));
      col.addBox(col.solid, 0.18, 0.16, 0.18, x + tw * 0.24, top + 0.14, z + td * 0.18, shade("#5c9e47", 0, grey, archived));
      return top + 0.26;
    }
    case "helipad": {
      const top = flatSlab(shade("#475569", 0, grey, archived));
      col.addCylinder(col.solid, m * 0.34, m * 0.34, 0.03, 14, x, top + 0.015, z, "#e2e8f0");
      col.addCylinder(col.accent, m * 0.24, m * 0.24, 0.035, 14, x, top + 0.02, z, shade("#f59e0b", 0, grey, archived));
      return top + 0.04;
    }
    case "tanks": {
      const top = flatSlab();
      const tr = Math.min(0.24, m * 0.16);
      const tx = x + tw * 0.2;
      const tz = z - td * 0.18;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        col.addBox(col.solid, 0.03, 0.22, 0.03, tx + lx * tr * 0.6, top + 0.11, tz + lz * tr * 0.6, S.roofDarkColor);
      }
      col.addCylinder(col.solid, tr, tr, 0.36, 8, tx, top + 0.4, tz, shade("#8b5e3c", 0, grey, archived));
      col.addCone(col.solid, tr * 1.08, 0.14, 8, tx, top + 0.65, tz, shade("#5b4636", 0, grey, archived));
      col.addBox(col.solid, tw * 0.26, 0.2, td * 0.22, x - tw * 0.2, top + 0.1, z + td * 0.2, S.roofUnitColor);
      return top + 0.72;
    }
    case "sawtooth": {
      const bays = td >= 1.4 ? 3 : 2;
      const bd = (td * 0.96) / bays;
      const rh = Math.min(0.42, bd * 0.7);
      const quads = [];
      for (let i = 0; i < bays; i += 1) {
        const bz = z - td * 0.48 + bd * (i + 0.5);
        const geo = sawGeometry(tw * 0.96, rh, bd);
        col.addGeo(col.solid, geo, roofColor, compose(x, topY, bz));
        col.addEdges(geo, MAT, 20);
        geo.dispose();
        quads.push({ x, y: topY + rh * 0.5, z: bz + bd / 2 + 0.012, w: tw * 0.86, h: rh * 0.7, face: "+z" });
      }
      const glass = quadsGeometry(quads);
      col.addGeo(colors.windowTarget, glass, colors.glass, null);
      glass.dispose();
      return topY + rh;
    }
    case "clock": {
      const top = flatSlab();
      const ts = Math.min(0.5, m * 0.34);
      const th = 0.75;
      col.addBox(col.solid, ts, th, ts, x, top + th / 2, z, colors.body, 0, 0, 0, true);
      const face = quadsGeometry([
        { x, y: top + th * 0.68, z: z + ts / 2 + 0.012, w: ts * 0.66, h: ts * 0.66, face: "+z" },
        { x: x + ts / 2 + 0.012, y: top + th * 0.68, z, w: ts * 0.66, h: ts * 0.66, face: "+x" },
      ]);
      col.addGeo(col.accent, face, "#fffbeb", null);
      face.dispose();
      const capH = 0.34;
      const cap = new THREE.ConeGeometry(Math.SQRT1_2, capH, 4);
      col.addGeo(col.solid, cap, roofColor, compose(x, top + th + capH / 2, z, Math.PI / 4, ts * 1.1, 1, ts * 1.1));
      cap.dispose();
      return top + th + capH;
    }
    default: {
      const top = flatSlab();
      col.addBox(col.solid, tw * 0.3, 0.2, td * 0.26, x - tw * 0.16, top + 0.1, z - td * 0.14, S.roofUnitColor, 0, 0, 0, true);
      return top + 0.2;
    }
  }
}

/**
 * Draw a styled building into the collector.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector from index.js, with `style` set to ZONING_STYLE.
 * p
 *     Placement { x, y, z, width, height, depth, isDormant, node }.
 * look
 *     { family, variant, accent, lit, archived } where accent is the
 *     language colour and lit marks a start-here landmark.
 *
 * Returns
 * -------
 * shape
 *     { bodyTopY, peakY, topW, topD, roofFlat, frontWindows, doorY } used by
 *     the data signs; frontWindows are window quads on the +z and +x faces of
 *     the lowest tier.
 */
export function addStyledBuilding(col, p, look) {
  const S = col.style;
  const fam = STYLE_FAMILIES[look.family] ?? STYLE_FAMILIES.plain;
  const { variant } = look;
  const { x, y, z, width: w, height: h, depth: d } = p;
  const dormant = Boolean(p.isDormant);
  const archived = Boolean(look.archived);
  const grey = archived ? 0.78 : dormant ? 0.62 : 0;
  const colors = {
    body: shade(variant.body, variant.tint, grey, archived),
    trim: shade(fam.trim, 0, grey * 0.7, archived),
    accent: shade(look.accent ?? "#94a3b8", 0, grey, archived),
    glass: dormant ? S.windowDormantColor : look.lit ? S.landmarkWindow : fam.glass,
    windowTarget: dormant ? col.windowsDormant : col.windowsActive,
    slateRoof: Boolean(variant.slateRoof),
  };

  col.addBox(col.solid, w + 0.2, PLINTH, d + 0.2, x, y + PLINTH / 2, z, shade(fam.plinth, 0, grey * 0.5, archived), 0, 0, 0, true);

  const plan = tierPlan(h, variant.setbacks);
  const bodyH = Math.max(0.6, h - PLINTH);
  let base = y + PLINTH;
  let topW = w;
  let topD = d;
  const windows = [];
  let frontWindows = [];

  plan.forEach((tier, i) => {
    const th = bodyH * tier.share;
    const tw = w * tier.scale;
    const td = d * tier.scale;
    const y0 = base;
    const y1 = base + th;
    if (fam.round) {
      const r = tw / 2;
      const geo = new THREE.CylinderGeometry(r, r, th, 12);
      col.addGeo(col.solid, geo, colors.body, compose(x, y0 + th / 2, z));
      col.addEdges(geo, MAT, 40);
      geo.dispose();
      const step = variant.floorStep;
      for (let fy = y0 + step * (i === 0 ? 1.2 : 0.55); fy + 0.12 < y1; fy += step) {
        col.addCylinder(colors.windowTarget, r + 0.015, r + 0.015, 0.18, 12, x, fy, z, colors.glass);
      }
    } else {
      col.addBox(col.solid, tw, th, td, x, y0 + th / 2, z, colors.body, 0, 0, 0, true);
      if (variant.facade === "bands") {
        const step = variant.floorStep;
        for (let fy = y0 + step * (i === 0 ? 1.2 : 0.6); fy + 0.12 < y1; fy += step) {
          col.addBox(colors.windowTarget, tw + 0.03, 0.2, td + 0.03, x, fy, z, colors.glass);
        }
      } else {
        const { quads } = tierWindows(variant.facade, x, z, tw, td, y0, y1, variant, i === 0);
        windows.push(...quads);
        if (i === 0) frontWindows = quads.filter((q) => q.face === "+z" || q.face === "+x");
      }
      if (variant.balconies && i === 0 && (variant.facade === "grid" || variant.facade === "arched")) {
        const step = variant.floorStep;
        for (let fy = y0 + step * 1.15; fy + step * 0.5 < y1; fy += step * 2) {
          col.addBox(col.solid, tw * 0.56, 0.05, 0.2, x, fy, z + td / 2 + 0.1, colors.trim);
          col.addBox(col.solid, tw * 0.56, 0.12, 0.02, x, fy + 0.08, z + td / 2 + 0.2, colors.accent);
          col.addBox(col.solid, 0.2, 0.05, td * 0.56, x + tw / 2 + 0.1, fy, z, colors.trim);
          col.addBox(col.solid, 0.02, 0.12, td * 0.56, x + tw / 2 + 0.2, fy + 0.08, z, colors.accent);
        }
      }
    }
    // A thin cornice in the language colour caps each tier.
    if (fam.round) col.addCylinder(col.solid, tw / 2 + 0.04, tw / 2 + 0.04, 0.07, 14, x, y1 - 0.035, z, colors.accent);
    else col.addBox(col.solid, tw + 0.06, 0.07, td + 0.06, x, y1 - 0.035, z, colors.accent);
    base = y1;
    topW = tw;
    topD = td;
  });

  if (windows.length > 0) {
    const geo = quadsGeometry(windows);
    col.addGeo(colors.windowTarget, geo, colors.glass, null);
    geo.dispose();
  }

  // Door and awning on the +z side.
  const frontZ = z + (fam.round ? w / 2 : d / 2);
  const doorY = y + PLINTH + 0.25;
  col.addBox(col.solid, 0.3, 0.48, 0.04, x, doorY, frontZ + 0.02, shade("#3f3a36", 0, grey * 0.5, archived));
  col.addBox(col.accent, 0.46, 0.04, 0.2, x, doorY + 0.3, frontZ + 0.1, colors.accent);

  const bodyTopY = base;
  const roofKind = fam.round && !["dome", "flat", "spire"].includes(variant.roof) ? "dome" : variant.roof;
  const peakY = addRoof(col, roofKind, look.family, x, bodyTopY, z, topW, topD, colors, grey, archived);

  return {
    bodyTopY,
    peakY,
    topW,
    topD,
    frontZ,
    doorY,
    roofFlat: !["gable", "hip", "mansard", "dome", "sawtooth"].includes(roofKind),
    frontWindows,
    round: fam.round,
  };
}

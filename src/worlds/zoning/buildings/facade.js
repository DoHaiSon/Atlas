/**
 * Draw one Zoning building into a batch collector: plinth, body tiers,
 * windows, door and roof, all from its style family and variant
 * (styles.js). Everything is baked into the collector's merged batches, so a
 * building adds no draw calls.
 */
import * as THREE from "three";
import { STYLE_FAMILIES, hashString } from "./styles.js";
import { bakeWeather, floorTint, groundStorey, hash3, rooftopPlan } from "./weather.js";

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
 * The two faces seen from the default view, +z (door side) and +x, with
 * helpers to place boxes and quads on them.
 */
function frontFaces(cx, cz, tw, td) {
  return [
    { face: "+z", len: tw, out: (u, y, o) => ({ x: cx + u, y, z: cz + td / 2 + o }) },
    { face: "+x", len: td, out: (u, y, o) => ({ x: cx + tw / 2 + o, y, z: cz - u }) },
  ];
}

/**
 * Add a box lying flat against a front face: len runs along the face,
 * thick sticks out of it.
 */
function faceBox(col, target, f, u, y, out, len, h, thick, color) {
  const at = f.out(u, y, out);
  if (f.face === "+z") col.addBox(target, len, h, thick, at.x, at.y, at.z, color);
  else col.addBox(target, thick, h, len, at.x, at.y, at.z, color);
}

/**
 * Window quads for one box tier, by facade pattern. Rows start at startY,
 * above the ground storey on the lowest tier.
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
    if (pattern === "strips") {
      const cols = Math.max(2, Math.round(f.len * variant.columns * 1.3));
      const cell = f.len / cols;
      const top = y1 - 0.14;
      const bottom = startY + 0.08;
      if (top - bottom < 0.2) continue;
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        quads.push({ ...f.at(u, (top + bottom) / 2), w: cell * 0.5, h: top - bottom, face: f.face });
      }
      continue;
    }
    const cols = Math.max(1, Math.round(f.len * variant.columns * (pattern === "sparse" ? 0.5 : 1)));
    const cell = f.len / cols;
    // Back faces, seldom seen from the default view, get one ribbon per floor.
    const back = f.face === "-z" || f.face === "-x";
    for (let r = 0; r < floors; r += 1) {
      if (pattern === "sparse" && r % 2 === 1) continue;
      const fy = startY + step * (r + 0.5);
      if (fy + step * 0.3 > y1 - 0.08) break;
      if (back) {
        quads.push({ ...f.at(0, fy), w: f.len * 0.78, h: step * 0.3, face: f.face });
        continue;
      }
      for (let c = 0; c < cols; c += 1) {
        const u = -f.len / 2 + cell * (c + 0.5);
        const wide = pattern === "arched" ? Math.min(0.17, cell * 0.42) : Math.min(0.28, cell * 0.52);
        const tall = pattern === "arched" ? step * 0.62 : pattern === "sparse" ? step * 0.36 : step * 0.5;
        quads.push({ ...f.at(u, fy), w: wide, h: tall, face: f.face, row: r, col: c });
      }
    }
  }
  return quads;
}

/**
 * Give each window pane its own shade (curtains, lights, sky) and a lighter
 * top, as glass catches the sky.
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
    const pane = 0.84 + hash3(seed, q, 3) * 0.26;
    for (let k = 0; k < 6 && q + k < pos.count; k += 1) {
      const i = q + k;
      const top = pos.getY(i) > (minY + maxY) / 2 ? 1.1 : 0.94;
      color.setXYZ(i, color.getX(i) * pane * top, color.getY(i) * pane * top, color.getZ(i) * pane * top);
    }
  }
  color.needsUpdate = true;
}

/**
 * Frames, sills, lintels and mullions around front windows.
 */
function addWindowDetail(col, quads, pattern, colors, level) {
  const reveal = [];
  for (const q of quads) {
    reveal.push({ ...q, w: q.w + 0.05, h: q.h + 0.05, ...(q.face === "+z" ? { z: q.z - 0.008 } : { x: q.x - 0.008 }) });
  }
  if (reveal.length > 0) {
    const geo = quadsGeometry(reveal);
    col.addGeo(col.solid, geo, colors.reveal, null);
    geo.dispose();
  }
  if (level === "low") return;
  const bars = [];
  const lintels = [];
  for (const q of quads) {
    const alongZ = q.face === "+x";
    const box = (w, h, t, dy, out, color, target = col.accent) => {
      if (alongZ) col.addBox(target, t, h, w, q.x + out, q.y + dy, q.z, color);
      else col.addBox(target, w, h, t, q.x, q.y + dy, q.z + out, color);
    };
    box(q.w + 0.08, 0.03, 0.07, -q.h / 2 - 0.03, 0.025, colors.trim);
    if (level !== "full") continue;
    lintels.push({ ...q, ...(q.face === "+z" ? { z: q.z + 0.004 } : { x: q.x + 0.004 }), y: q.y + q.h / 2 + 0.03, w: q.w + 0.06, h: 0.04 });
    // Mullion and transom as flat bars just in front of the glass.
    const ahead = q.face === "+z" ? { z: q.z + 0.006 } : { x: q.x + 0.006 };
    if (q.w > 0.13) bars.push({ ...q, ...ahead, w: 0.016 });
    if (q.h > 0.24) bars.push({ ...q, ...ahead, y: q.y + q.h * 0.18, h: 0.014 });
  }
  for (const [list, color] of [[bars, colors.mullion], [lintels, pattern === "arched" ? colors.trim : colors.lintel]]) {
    if (list.length === 0) continue;
    const geo = quadsGeometry(list);
    col.addGeo(col.accent, geo, color, null);
    geo.dispose();
  }
}

/**
 * Ground storey: a shop front, a glass lobby or a works door on the two
 * front faces, a string course above it and a recessed door with a step.
 *
 * Returns
 * -------
 * glass
 *     Window quads drawn for the shop front or lobby.
 */
function addGroundFloor(col, familyKey, x, z, tw, td, y0, gh, colors, level) {
  const kind = ["glass", "stone", "pavilion"].includes(familyKey)
    ? "lobby"
    : ["industrial", "utility"].includes(familyKey)
      ? "works"
      : "shop";
  const glass = [];
  const faces = frontFaces(x, z, tw, td);
  const mull = level === "low" ? 0 : level === "medium" ? 0.5 : 0.3;
  for (const f of faces) {
    const isDoorSide = f.face === "+z";
    const usable = f.len - 0.16;
    if (usable < 0.4) continue;
    if (kind === "works") {
      if (isDoorSide) {
        const dw = Math.min(0.66, usable * 0.5);
        const dh = Math.min(0.58, gh * 0.72);
        const du = Math.min(usable / 2 - dw / 2, 0.42);
        faceBox(col, col.solid, f, du, y0 + dh / 2, 0.012, dw, dh, 0.03, colors.shutter);
        if (level !== "low") {
          for (let k = 1; k < 5; k += 1) faceBox(col, col.accent, f, du, y0 + (dh * k) / 5, 0.03, dw, 0.012, 0.012, colors.mullion);
        }
      }
      const sy = y0 + gh * 0.76;
      glass.push({ ...f.out(isDoorSide ? -usable * 0.22 : 0, sy, 0.02), w: usable * (isDoorSide ? 0.42 : 0.8), h: gh * 0.16, face: f.face });
      continue;
    }
    const top = kind === "lobby" ? y0 + gh - 0.08 : y0 + gh * 0.72;
    const bottom = kind === "lobby" ? y0 + 0.03 : y0 + 0.13;
    const doorHalf = isDoorSide ? 0.24 : 0;
    const spans = doorHalf > 0
      ? [[-usable / 2, -doorHalf], [doorHalf, usable / 2]]
      : [[-usable / 2, usable / 2]];
    for (const [a, b] of spans) {
      if (b - a < 0.14) continue;
      const mid = (a + b) / 2;
      const len = b - a;
      glass.push({ ...f.out(mid, (top + bottom) / 2, 0.02), w: len, h: top - bottom, face: f.face });
      if (level === "low") continue;
      // Dark frame behind the glass reads as depth.
      faceBox(col, col.solid, f, mid, (top + bottom) / 2, 0.006, len + 0.05, top - bottom + 0.05, 0.012, colors.reveal);
      if (kind === "shop") faceBox(col, col.solid, f, mid, y0 + 0.065, 0.025, len + 0.04, 0.13, 0.04, colors.plinth);
      if (mull > 0) {
        const n = Math.max(1, Math.round(len / mull));
        for (let k = 1; k < n; k += 1) faceBox(col, col.accent, f, a + (len * k) / n, (top + bottom) / 2, 0.03, 0.018, top - bottom, 0.014, colors.mullion);
        if (kind === "lobby") faceBox(col, col.accent, f, mid, bottom + (top - bottom) * 0.78, 0.03, len, 0.016, 0.014, colors.mullion);
      }
    }
    if (kind === "shop" && level !== "low") {
      // Fascia above the window, where a shop sign hangs, and an awning.
      faceBox(col, col.solid, f, 0, y0 + gh * 0.86, 0.02, f.len - 0.06, gh * 0.16, 0.035, colors.fascia);
      if (level === "full") {
        const aw = usable * (isDoorSide ? 0.36 : 0.8);
        for (const [a, b] of spans) {
          const mid = (a + b) / 2;
          const len = Math.min(aw, b - a);
          const at = f.out(mid, top + 0.03, 0.12);
          if (f.face === "+z") col.addBox(col.accent, len, 0.025, 0.24, at.x, at.y, at.z, colors.awning, 0.42, 0, 0);
          else col.addBox(col.accent, 0.24, 0.025, len, at.x, at.y, at.z, colors.awning, 0, 0, -0.42);
        }
      }
    }
  }
  // String course over the ground storey, all round.
  col.addBox(col.solid, tw + 0.05, 0.045, td + 0.05, x, y0 + gh, z, colors.trim);
  return { glass, kind };
}
/**
 * Add the roof on the top tier; returns the height of its highest point.
 */
function addRoof(col, kind, familyKey, x, topY, z, tw, td, colors, grey, archived) {
  const S = col.style;
  // Flat roofs: a gravel deck inside a parapet with a coping.
  const flatSlab = (color = "#8d8a84") => {
    if (colors.level === "low") {
      col.addBox(col.solid, tw * 0.94, 0.12, td * 0.94, x, topY + 0.06, z, shade(color, 0, grey, archived), 0, 0, 0, true);
      return topY + 0.12;
    }
    const pt = 0.05;
    const ph = 0.15;
    col.addBox(col.solid, tw - pt, 0.04, td - pt, x, topY + 0.02, z, shade(color, 0, grey, archived));
    for (const [sx, sz, lw, ld] of [[0, td / 2 - pt / 2, tw, pt], [0, -td / 2 + pt / 2, tw, pt], [tw / 2 - pt / 2, 0, pt, td - pt * 2], [-tw / 2 + pt / 2, 0, pt, td - pt * 2]]) {
      col.addBox(col.solid, lw, ph, ld, x + sx, topY + ph / 2, z + sz, colors.body);
      if (colors.level !== "low") col.addBox(col.solid, lw + 0.03, 0.025, ld + 0.03, x + sx, topY + ph + 0.012, z + sz, colors.trim);
    }
    return topY + 0.04;
  };
  const clutter = (deck, level) => addRoofClutter(col, rooftopPlan(colors.seed ?? 0, tw - 0.12, td - 0.12, familyKey, level), x, deck, z, colors);
  const chimney = (rh) => {
    if (!["brick", "boutique", "plain"].includes(familyKey) || hash3(colors.seed ?? 0, 9) < 0.35) return;
    const side = hash3(colors.seed ?? 0, 10) < 0.5 ? -1 : 1;
    const cx = x + side * tw * 0.27;
    const cz = z - td * 0.12;
    const ch = rh * 0.75 + 0.28;
    col.addBox(col.solid, 0.13, ch, 0.13, cx, topY + ch / 2, cz, shade("#8a4b3a", 0, grey, archived), 0, 0, 0, true);
    col.addBox(col.solid, 0.17, 0.035, 0.17, cx, topY + ch + 0.017, cz, shade("#5b4a42", 0, grey, archived));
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
      chimney(rh);
      return topY + rh;
    }
    case "hip": {
      const rh = Math.min(0.8, m * 0.42);
      const geo = new THREE.ConeGeometry(Math.SQRT1_2, rh, 4);
      const k = 1.04;
      col.addGeo(col.solid, geo, roofColor, compose(x, topY + rh / 2, z, Math.PI / 4, tw * k, 1, td * k));
      geo.dispose();
      chimney(rh);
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
      const top = flatSlab("#7c8a6a");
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
      clutter(top, colors.level ?? "full");
      return top + 0.34;
    }
  }
}

/**
 * Clutter on a flat roof from rooftopPlan(): stair housing, air units,
 * water tank and vent pipes.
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
      if (colors.level !== "low") col.addCylinder(col.accent, it.d * 0.34, it.d * 0.34, 0.012, 8, ix + it.w * 0.18, deckY + it.h + 0.006, iz, colors.mullion);
    } else if (it.kind === "tank") {
      const r = it.w / 2;
      for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        col.addBox(col.solid, 0.025, 0.2, 0.025, ix + lx * r * 0.6, deckY + 0.1, iz + lz * r * 0.6, S.roofDarkColor);
      }
      col.addCylinder(col.solid, r, r, it.h * 0.6, 8, ix, deckY + 0.2 + it.h * 0.3, iz, colors.tank);
      col.addCone(col.solid, r * 1.08, it.h * 0.24, 8, ix, deckY + 0.2 + it.h * 0.6 + it.h * 0.12, iz, colors.tankTop);
    } else if (it.kind === "vent") {
      col.addCylinder(col.accent, 0.025, 0.025, it.h, 6, ix, deckY + it.h / 2, iz, colors.metal);
      col.addCylinder(col.accent, 0.04, 0.04, 0.02, 6, ix, deckY + it.h, iz, colors.mullion);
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
 *     { family, variant, accent, lit, archived, detail } where accent is the
 *     language colour, lit marks a start-here landmark and detail is a
 *     detailLevel() value ("full" when left out).
 *
 * Returns
 * -------
 * shape
 *     { bodyTopY, peakY, topW, topD, roofFlat, frontWindows, doorY } used by
 *     the data signs; frontWindows are window quads on the +z and +x faces of
 *     the lowest tier.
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
  const colors = {
    body,
    bodyDark: shade(variant.body, variant.tint - 0.06, grey, archived),
    reveal: shade(variant.body, variant.tint - 0.3, grey * 0.6, archived),
    trim: shade(fam.trim, 0, grey * 0.7, archived),
    lintel: shade(fam.trim, -0.08, grey * 0.7, archived),
    plinth: shade(fam.plinth, 0, grey * 0.5, archived),
    fascia: shade(fam.plinth, -0.08, grey * 0.5, archived),
    accent: shade(look.accent ?? "#94a3b8", 0, grey, archived),
    awning: shade(look.accent ?? "#94a3b8", 0.06, grey, archived),
    mullion: shade("#3b4250", 0, grey * 0.4, archived),
    metal: shade("#b9c0c8", 0, grey * 0.4, archived),
    shutter: shade("#8a929c", 0, grey * 0.4, archived),
    door: shade("#3f3a36", 0, grey * 0.5, archived),
    tank: shade("#8b5e3c", 0, grey, archived),
    tankTop: shade("#5b4636", 0, grey, archived),
    glass: dormant ? col.style.windowDormantColor : look.lit ? col.style.landmarkWindow : fam.glass,
    windowTarget: dormant ? col.windowsDormant : col.windowsActive,
    slateRoof: Boolean(variant.slateRoof),
    level,
    seed,
  };
  const solidStart = col.solid.length;
  const accentStart = col.accent.length;
  const addGlass = (quads) => {
    if (quads.length === 0) return;
    const geo = quadsGeometry(quads);
    col.addGeo(colors.windowTarget, geo, colors.glass, null);
    geo.dispose();
    varyGlass(colors.windowTarget[colors.windowTarget.length - 1], seed);
  };

  col.addBox(col.solid, w + 0.2, PLINTH, d + 0.2, x, y + PLINTH / 2, z, colors.plinth, 0, 0, 0, true);

  const plan = tierPlan(h, variant.setbacks);
  const bodyH = Math.max(0.6, h - PLINTH);
  const gh = groundStorey(bodyH * plan[0].share, variant.floorStep);
  let base = y + PLINTH;
  let topW = w;
  let topD = d;
  const windows = [];
  let frontWindows = [];
  let ground = null;

  plan.forEach((tier, i) => {
    const th = bodyH * tier.share;
    const tw = w * tier.scale;
    const td = d * tier.scale;
    const y0 = base;
    const y1 = base + th;
    const startY = i === 0 ? y0 + gh : y0;
    if (fam.round) {
      const r = tw / 2;
      const geo = new THREE.CylinderGeometry(r, r, th, 12, Math.max(1, Math.min(12, Math.round(th / variant.floorStep))));
      col.addGeo(col.solid, geo, colors.body, compose(x, y0 + th / 2, z));
      col.addEdges(geo, MAT, 40);
      geo.dispose();
      const step = variant.floorStep;
      for (let fy = (i === 0 ? startY : y0) + step * 0.55; fy + 0.12 < y1; fy += step) {
        col.addCylinder(colors.windowTarget, r + 0.015, r + 0.015, 0.18, 12, x, fy, z, colors.glass);
        if (level === "full") col.addCylinder(col.accent, r + 0.04, r + 0.04, 0.025, 12, x, fy - 0.11, z, colors.trim);
      }
      if (i === 0) {
        col.addCylinder(colors.windowTarget, r + 0.012, r + 0.012, gh * 0.7, 12, x, y0 + gh * 0.42, z, colors.glass);
        col.addCylinder(col.solid, r + 0.05, r + 0.05, 0.05, 14, x, y0 + gh, z, colors.trim);
      }
    } else {
      // Body with a vertex row at every floor line: storeys drift in colour.
      const segs = level === "low" ? 1 : Math.max(1, Math.min(16, Math.round(th / variant.floorStep)));
      const geo = new THREE.BoxGeometry(tw, th, td, 1, segs, 1);
      col.addGeo(col.solid, geo, colors.body, compose(x, y0 + th / 2, z));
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
      if (i === 0) ground = addGroundFloor(col, look.family, x, z, tw, td, y0, gh, colors, level);
      if (variant.facade === "bands") {
        const step = variant.floorStep;
        for (let fy = startY + step * 0.55; fy + 0.12 < y1; fy += step) {
          col.addBox(colors.windowTarget, tw + 0.03, 0.2, td + 0.03, x, fy, z, colors.glass);
          if (level !== "low") {
            // Mullions on the two front faces, a spandrel ledge under the ribbon.
            col.addBox(col.accent, tw + 0.05, 0.025, td + 0.05, x, fy - 0.11, z, colors.trim);
            if (level === "full") {
              for (const f of frontFaces(x, z, tw, td)) {
                const n = Math.max(2, Math.round(f.len / 0.24));
                for (let k = 1; k < n; k += 1) faceBox(col, col.accent, f, -f.len / 2 + (f.len * k) / n, fy, 0.022, 0.016, 0.2, 0.012, colors.mullion);
              }
            }
          }
        }
      } else {
        const quads = tierWindows(variant.facade, x, z, tw, td, startY, y1, variant);
        windows.push(...quads);
        const front = quads.filter((q) => q.face === "+z" || q.face === "+x");
        if (i === 0) frontWindows = front;
        if (variant.facade === "strips") {
          if (level !== "low") {
            for (const f of frontFaces(x, z, tw, td)) {
              const cols = Math.max(2, Math.round(f.len * variant.columns * 1.3));
              for (let k = 1; k < cols; k += 1) {
                faceBox(col, col.accent, f, -f.len / 2 + (f.len * k) / cols, (startY + y1) / 2, 0.035, 0.03, y1 - startY - 0.1, 0.06, colors.mullion);
              }
            }
          }
        } else {
          addWindowDetail(col, front, variant.facade, colors, level);
        }
      }
      if (variant.balconies && i === 0 && (variant.facade === "grid" || variant.facade === "arched")) {
        const step = variant.floorStep;
        const posts = level === "full" ? 6 : 0;
        for (let fy = startY + step * 0.08; fy + step * 0.6 < y1; fy += step * 2) {
          for (const f of frontFaces(x, z, tw, td)) {
            const bl = f.len * 0.56;
            faceBox(col, col.solid, f, 0, fy, 0.1, bl, 0.05, 0.2, colors.trim);
            faceBox(col, col.accent, f, 0, fy + 0.17, 0.19, bl, 0.022, 0.022, colors.mullion);
            if (posts > 0) {
              for (let k = 0; k <= posts; k += 1) faceBox(col, col.accent, f, -bl / 2 + (bl * k) / posts, fy + 0.09, 0.19, 0.014, 0.14, 0.014, colors.mullion);
            } else {
              faceBox(col, col.accent, f, 0, fy + 0.1, 0.19, bl, 0.12, 0.012, colors.accent);
            }
          }
        }
      }
    }
    // Cornice: a trim ledge under a band in the language colour caps each tier.
    if (fam.round) {
      col.addCylinder(col.solid, tw / 2 + 0.08, tw / 2 + 0.08, 0.04, 14, x, y1 - 0.09, z, colors.trim);
      col.addCylinder(col.solid, tw / 2 + 0.04, tw / 2 + 0.04, 0.07, 14, x, y1 - 0.035, z, colors.accent);
    } else {
      if (level !== "low") col.addBox(col.solid, tw + 0.14, 0.045, td + 0.14, x, y1 - 0.092, z, colors.trim);
      col.addBox(col.solid, tw + 0.06, 0.07, td + 0.06, x, y1 - 0.035, z, colors.accent);
    }
    base = y1;
    topW = tw;
    topD = td;
  });

  addGlass(windows);
  if (ground?.glass.length) addGlass(ground.glass);

  // Recessed door with a frame, a step and a canopy on the +z side.
  const frontZ = z + (fam.round ? w / 2 : d / 2);
  const doorY = y + PLINTH + 0.25;
  const doorH = Math.min(0.5, gh * 0.72);
  if (level !== "low") col.addBox(col.solid, 0.36, doorH + 0.04, 0.03, x, y + PLINTH + (doorH + 0.04) / 2, frontZ + 0.012, colors.reveal);
  col.addBox(col.solid, 0.28, doorH, 0.03, x, y + PLINTH + doorH / 2, frontZ + 0.02, colors.door);
  if (level !== "low") col.addBox(col.solid, 0.44, 0.05, 0.16, x, y + PLINTH + 0.025, frontZ + 0.08, colors.plinth);
  col.addBox(col.accent, 0.46, 0.04, 0.22, x, y + PLINTH + doorH + 0.06, frontZ + 0.11, ground?.kind === "lobby" ? colors.trim : colors.accent);

  const bodyTopY = base;
  const roofKind = fam.round && !["dome", "flat", "spire"].includes(variant.roof) ? "dome" : variant.roof;
  const peakY = addRoof(col, roofKind, look.family, x, bodyTopY, z, topW, topD, colors, grey, archived);

  // Soft shade baked into the vertex colours: dirt near the ground, dark under ledges.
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
    roofFlat: !["gable", "hip", "mansard", "dome", "sawtooth"].includes(roofKind),
    frontWindows,
    round: fam.round,
    floorStep: variant.floorStep,
  };
}

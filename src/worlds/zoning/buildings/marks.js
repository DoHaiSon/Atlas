/**
 * Draw a building's data signs (data-signs.js) into its batch collector:
 * boarded windows, road cones and a work fence, a shop sign, a roof flag, a
 * lit billboard, a beacon and the bridge marker. Sign text goes on one
 * shared texture so every sign in the city is a single draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { tagGrowth } from "../growth-field.js";

const CELL_W = 256;
const CELL_H = 64;
const COLS = 4;
const MAX_SIGNS = 160;

const BOARD = "#a07a4f";
const CONE = "#f97316";
const LICENCE_FLAG = "#2563eb";
const BEACON = "#fde047";

/**
 * Colour and tag a geometry for an unlit glow batch.
 */
function bakeGlow(geo, hex, slot, baseY) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.deleteAttribute("uv");
  const c = new THREE.Color(hex);
  const n = g.getAttribute("position").count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return tagGrowth(g, slot, baseY);
}

/**
 * Give a geometry the attributes of a sign quad: uv pointing at the plain
 * white cell, and a white vertex colour when it has none.
 */
function asAtlasPart(geo, u, v) {
  const n = geo.getAttribute("position").count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 1) uv.set([u, v], i * 2);
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (!geo.getAttribute("color")) {
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  }
  return geo;
}

/**
 * Collect sign texts and their quads, then build one textured mesh that also
 * carries the city's unlit lights, so signs cost no extra draw call.
 *
 * Returns
 * -------
 * board
 *     { add(entry), build(glowGeos) -> THREE.Mesh | null, count() }.
 *     entry is { text, kind: "shop" | "billboard", bg, x, y, z, w, h, face,
 *     rotY, slot, baseY } with face "+z" or "+x"; rotY turns a "+z" quad.
 *     build() returns null without
 *     signs or without a 2D canvas; the caller then draws the lights alone.
 */
export function createSignBoard() {
  const entries = [];
  return {
    add(entry) {
      if (entries.length < MAX_SIGNS && entry?.text) entries.push(entry);
    },
    count: () => entries.length,
    build(glowGeos = []) {
      if (entries.length === 0 || typeof document === "undefined") return null;
      const cells = entries.length + 1;
      const rows = Math.ceil(cells / COLS);
      const canvas = document.createElement("canvas");
      canvas.width = CELL_W * COLS;
      canvas.height = CELL_H * rows;
      let ctx = null;
      try {
        ctx = canvas.getContext?.("2d") ?? null;
      } catch {
        ctx = null;
      }
      if (!ctx) return null;
      // Cell 0 stays plain white for the lights.
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, CELL_W, CELL_H);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const cellUv = (i) => {
        const u0 = (i % COLS) / COLS;
        const v1 = 1 - Math.floor(i / COLS) / rows;
        return { u0, u1: u0 + 1 / COLS, v0: v1 - 1 / rows, v1 };
      };
      const white = cellUv(0);
      const parts = [];
      entries.forEach((e, idx) => {
        const i = idx + 1;
        const cx = (i % COLS) * CELL_W;
        const cy = Math.floor(i / COLS) * CELL_H;
        ctx.fillStyle = e.bg;
        ctx.fillRect(cx, cy, CELL_W, CELL_H);
        ctx.strokeStyle = e.kind === "billboard" ? "#1f2937" : "rgba(255,255,255,0.7)";
        ctx.lineWidth = 4;
        ctx.strokeRect(cx + 3, cy + 3, CELL_W - 6, CELL_H - 6);
        ctx.fillStyle = e.kind === "billboard" ? "#111827" : "#ffffff";
        let size = 34;
        ctx.font = `700 ${size}px system-ui, sans-serif`;
        while (size > 16 && ctx.measureText(e.text).width > CELL_W - 22) {
          size -= 2;
          ctx.font = `700 ${size}px system-ui, sans-serif`;
        }
        ctx.fillText(e.text, cx + CELL_W / 2, cy + CELL_H / 2 + 1);

        const plane = new THREE.PlaneGeometry(e.w, e.h);
        const { u0, u1, v0, v1 } = cellUv(i);
        const uv = plane.getAttribute("uv");
        for (let k = 0; k < uv.count; k += 1) {
          uv.setXY(k, uv.getX(k) ? u1 : u0, uv.getY(k) ? v1 : v0);
        }
        if (e.face === "+x") plane.rotateY(Math.PI / 2);
        else if (e.rotY) plane.rotateY(e.rotY);
        plane.translate(e.x, e.y, e.z);
        const flat = plane.toNonIndexed();
        plane.dispose();
        flat.setAttribute("color", new THREE.BufferAttribute(new Float32Array(flat.getAttribute("position").count * 3).fill(1), 3));
        parts.push(tagGrowth(flat, e.slot ?? 0, e.baseY ?? 0));
      });
      const wu = (white.u0 + white.u1) / 2;
      const wv = (white.v0 + white.v1) / 2;
      for (const g of glowGeos) {
        const copy = g.clone();
        for (const name of Object.keys(copy.attributes)) {
          if (!["position", "normal", "color", "aGrow"].includes(name)) copy.deleteAttribute(name);
        }
        parts.push(asAtlasPart(copy, wu, wv));
      }
      const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
      if (parts.length > 1) for (const g of parts) g.dispose();
      if (!geo) return null;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      const mesh = new THREE.Mesh(
        geo,
        new THREE.MeshBasicMaterial({ map: texture, vertexColors: true, toneMapped: false }),
      );
      mesh.name = "zoning-sign-text";
      mesh.userData.signCount = entries.length;
      return mesh;
    },
  };
}

/**
 * Add one building's data signs.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector (style set), already on the building's growth slot.
 * p
 *     Placement { x, y, z, width, depth, growSlot, node }.
 * shape
 *     addStyledBuilding() result.
 * signs
 *     buildingSigns() result.
 * ctx
 *     { glow: geometry array for unlit lights, board: createSignBoard(),
 *       accent: language colour, shutterTop: height of shutters or 0,
 *       isBridge }.
 */
export function addDataSigns(col, p, shape, signs, ctx) {
  const { x, y, z, width: w, depth: d } = p;
  const slot = p.growSlot ?? 0;
  const front = shape.frontZ;

  if (signs.archived) {
    const boarded = shape.frontWindows.slice(0, 14);
    for (const q of boarded) {
      for (const tilt of [0.55, -0.55]) {
        if (q.face === "+z") {
          col.addBox(col.solid, q.w * 1.3, 0.035, 0.02, q.x, q.y, q.z + 0.012, BOARD, 0, 0, tilt);
        } else {
          col.addBox(col.solid, 0.02, 0.035, q.w * 1.3, q.x + 0.012, q.y, q.z, BOARD, tilt, 0, 0);
        }
      }
    }
    if (boarded.length === 0) {
      // Band or round facades: planks across the front.
      for (let i = 0; i < 3; i += 1) {
        const by = shape.doorY + 0.55 + i * 0.4;
        if (by > shape.bodyTopY - 0.15) break;
        col.addBox(col.solid, Math.min(w, 1.4) * 0.8, 0.05, 0.03, x, by, front + 0.04, BOARD, 0, 0, i % 2 ? 0.12 : -0.12);
      }
    }
  }

  if (signs.cones > 0) {
    const n = signs.cones;
    const spacing = 0.17;
    const cx = x + Math.min(w * 0.26, 0.5);
    const len = n * spacing + 0.12;
    const fz = front + 0.3;
    const cz = front + 0.48;
    // Work fence: two posts and a striped bar.
    for (const side of [-1, 1]) {
      col.addBox(col.solid, 0.03, 0.22, 0.03, cx + side * len * 0.5, y + 0.11, fz, "#475569");
    }
    const stripes = Math.min(5, Math.max(2, Math.round(len / 0.14)));
    for (let i = 0; i < stripes; i += 1) {
      const sx = cx - len / 2 + (len / stripes) * (i + 0.5);
      col.addBox(col.accent, len / stripes, 0.05, 0.025, sx, y + 0.17, fz, i % 2 ? "#f8fafc" : "#dc2626");
    }
    for (let i = 0; i < n; i += 1) {
      const kx = cx - ((n - 1) * spacing) / 2 + i * spacing;
      const kz = cz + (i % 2) * 0.06;
      col.addBox(col.solid, 0.12, 0.02, 0.12, kx, y + 0.01, kz, "#1f2937");
      col.addCone(col.accent, 0.055, 0.2, 5, kx, y + 0.12, kz, CONE);
    }
  }

  if (signs.shop) {
    const sw = Math.min(w * 0.96, 2.0);
    const sh = sw / 4;
    const sy = Math.max(shape.doorY + 0.36 + sh / 2, ctx.shutterTop ? ctx.shutterTop + 0.04 + sh / 2 : 0);
    col.addBox(col.solid, sw + 0.06, sh + 0.06, 0.04, x, sy, front + 0.03, "#1f2937");
    ctx.board.add({
      text: signs.shop,
      kind: "shop",
      bg: ctx.accent,
      x,
      y: sy,
      z: front + 0.052,
      w: sw,
      h: sh,
      face: "+z",
      slot,
      baseY: y,
    });
  }

  if (signs.billboard) {
    // The panel turns toward the default view so its text reads from afar.
    const rot = Math.PI / 4;
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    const nx = Math.sin(rot);
    const nz = Math.cos(rot);
    const bw = Math.min(1.15, Math.max(0.8, shape.topW * 0.9));
    const bh = bw / 4;
    const by = Math.max(shape.peakY, shape.bodyTopY + 0.3) + 0.22 + bh / 2;
    const bx = x - nx * shape.topD * 0.18;
    const bz = z - nz * shape.topD * 0.18;
    const postH = by - shape.bodyTopY;
    for (const side of [-1, 1]) {
      col.addBox(col.solid, 0.04, postH, 0.04, bx + ux * side * bw * 0.38 - nx * 0.03, shape.bodyTopY + postH / 2, bz + uz * side * bw * 0.38 - nz * 0.03, "#334155");
    }
    col.addBox(col.solid, bw + 0.08, bh + 0.08, 0.05, bx - nx * 0.035, by, bz - nz * 0.035, "#1f2937", 0, rot, 0);
    // Lamps under the panel.
    for (const side of [-1, 0, 1]) {
      const lamp = new THREE.BoxGeometry(0.06, 0.03, 0.06);
      lamp.translate(bx + ux * side * bw * 0.3 + nx * 0.07, by - bh / 2 - 0.08, bz + uz * side * bw * 0.3 + nz * 0.07);
      ctx.glow.push(bakeGlow(lamp, "#fef9c3", slot, y));
      lamp.dispose();
    }
    ctx.board.add({ text: signs.billboard, kind: "billboard", bg: "#fde047", x: bx, y: by, z: bz, w: bw, h: bh, face: "+z", rotY: rot, slot, baseY: y });
  }

  if (signs.flag) {
    const fx = x + shape.topW * 0.3;
    const fz = z - shape.topD * 0.3;
    const poleH = Math.max(0.55, shape.peakY - shape.bodyTopY + 0.45);
    col.addCylinder(col.solid, 0.018, 0.018, poleH, 5, fx, shape.bodyTopY + poleH / 2, fz, "#475569");
    col.addBox(col.accent, 0.02, 0.16, 0.28, fx, shape.bodyTopY + poleH - 0.09, fz + 0.14, LICENCE_FLAG);
    col.addBox(col.accent, 0.022, 0.04, 0.28, fx, shape.bodyTopY + poleH - 0.09, fz + 0.14, "#f8fafc");
  }

  if (ctx.isBridge) {
    const top = shape.peakY;
    col.addCylinder(col.solid, 0.12, 0.22, 0.42, 6, x, top + 0.21, z, "#475569");
    col.addCone(col.accent, 0.22, 0.48, 6, x, top + 0.65, z, col.style.bridgeColor);
    col.addBox(col.accent, 0.16, 0.16, 0.16, x, top + 0.95, z, "#fef08a");
  }

  if (signs.beacon) {
    const base = shape.peakY + (ctx.isBridge ? 1.05 : 0);
    const mast = 1.6;
    col.addCylinder(col.solid, 0.03, 0.07, mast, 6, x, base + mast / 2, z, "#334155");
    const light = new THREE.OctahedronGeometry(0.3, 0);
    light.translate(x, base + mast + 0.24, z);
    ctx.glow.push(bakeGlow(light, BEACON, slot, y));
    light.dispose();
    const ring = new THREE.TorusGeometry(0.42, 0.035, 4, 16);
    ring.rotateX(Math.PI / 2);
    ring.translate(x, base + mast + 0.24, z);
    ctx.glow.push(bakeGlow(ring, "#fff7cc", slot, y));
    ring.dispose();
  }
}

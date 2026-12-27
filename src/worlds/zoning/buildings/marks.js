/**
 * Draw a building's data signs (data-signs.js) into its batch collector:
 * boarded windows, safety barrier and cones, glass-mounted storefront sign,
 * sleek rooftop signboard, angled solar panel array with compact HVAC unit,
 * subtle architectural beacon mast and refined bridge spire. Sign text goes
 * on one shared texture so every sign in the city is a single draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { tagGrowth } from "../growth-field.js";

const CELL_W = 256;
const CELL_H = 64;
const COLS = 4;
const MAX_SIGNS = 160;

const BOARD = "#8f6d48";
const CONE = "#ea580c";
const SOLAR_CELL = "#1e3a5f";
const SOLAR_FRAME = "#cbd5e1";
const HVAC_BODY = "#8c96a2";
const BEACON = "#fde047";
const MAST_STEEL = "#334155";
const FRAME_DARK = "#1e293b";

/**
 * Colour and tag a geometry for an unlit glow batch.
 *
 * Parameters
 * ----------
 * geo
 *     Source BufferGeometry.
 * hex
 *     Hex colour string.
 * slot
 *     Growth animation slot index.
 * baseY
 *     Building base height in world space.
 *
 * Returns
 * -------
 * tagged
 *     Non-indexed geometry with vertex colours and aGrow attribute.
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
 *
 * Parameters
 * ----------
 * geo
 *     Geometry to adapt for the sign atlas mesh.
 * u, v
 *     UV coordinates pointing at the white atlas cell center.
 *
 * Returns
 * -------
 * geo
 *     The updated geometry.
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
 *     rotY, slot, baseY } with face "+z" or "+x". rotY turns a "+z" quad.
 *     build() returns null without signs or without a 2D canvas.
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
      // Cell 0 stays plain white for unlit lights.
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
        if (e.kind === "billboard") {
          ctx.fillStyle = "#18202c";
          ctx.fillRect(cx, cy, CELL_W, CELL_H);
          ctx.fillStyle = "#eab308";
          ctx.fillRect(cx, cy + CELL_H - 6, CELL_W, 6);
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 2;
          ctx.strokeRect(cx + 1, cy + 1, CELL_W - 2, CELL_H - 2);
          ctx.fillStyle = "#f8fafc";
        } else {
          // Crisp glass-mounted storefront plaque with subtle top sheen.
          ctx.fillStyle = "#16202b";
          ctx.fillRect(cx, cy, CELL_W, CELL_H);
          ctx.fillStyle = e.bg;
          ctx.globalAlpha = 0.85;
          ctx.fillRect(cx, cy, 10, CELL_H);
          ctx.globalAlpha = 0.16;
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(cx, cy, CELL_W, Math.round(CELL_H * 0.42));
          ctx.globalAlpha = 1;
          ctx.strokeStyle = "rgba(226, 232, 240, 0.45)";
          ctx.lineWidth = 2;
          ctx.strokeRect(cx + 2, cy + 2, CELL_W - 4, CELL_H - 4);
          ctx.fillStyle = "#f8fafc";
        }
        let size = 30;
        ctx.font = `600 ${size}px system-ui, sans-serif`;
        while (size > 15 && ctx.measureText(e.text).width > CELL_W - 28) {
          size -= 2;
          ctx.font = `600 ${size}px system-ui, sans-serif`;
        }
        ctx.fillText(e.text, cx + CELL_W / 2 + (e.kind === "shop" ? 4 : 0), cy + CELL_H / 2);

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
 * Add sleek angled rooftop solar panels and a compact HVAC condenser unit.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector.
 * x, z
 *     Building center in XZ.
 * deckY
 *     Top deck height for the equipment.
 * topW, topD
 *     Top tier width and depth.
 */
function addRooftopSolarAndHvac(col, x, z, deckY, topW, topD) {
  const sx = x + topW * 0.16;
  const sz = z - topD * 0.18;
  const panelW = Math.min(0.32, topW * 0.24);
  const panelD = Math.min(0.24, topD * 0.2);
  // Two angled photovoltaic panels on dark aluminum racks.
  for (let i = 0; i < 2; i += 1) {
    const px = sx + (i - 0.5) * (panelW + 0.06);
    col.addBox(col.solid, 0.02, 0.08, 0.02, px, deckY + 0.04, sz - panelD * 0.28, MAST_STEEL);
    col.addBox(col.accent, panelW + 0.025, 0.016, panelD + 0.025, px, deckY + 0.08, sz, SOLAR_FRAME, 0.38, 0, 0);
    col.addBox(col.accent, panelW, 0.02, panelD, px, deckY + 0.085, sz, SOLAR_CELL, 0.38, 0, 0);
  }
  // Adjacent compact HVAC chiller unit with top fan grille.
  const hx = x - topW * 0.22;
  const hz = z - topD * 0.16;
  const hw = Math.min(0.28, topW * 0.24);
  const hd = Math.min(0.22, topD * 0.2);
  col.addBox(col.solid, hw, 0.14, hd, hx, deckY + 0.07, hz, HVAC_BODY);
  col.addCylinder(col.accent, Math.min(hw, hd) * 0.34, Math.min(hw, hd) * 0.34, 0.014, 8, hx, deckY + 0.147, hz, MAST_STEEL);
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
 *     accent: language colour, shutterTop: height of shutters or 0,
 *     isBridge }.
 */
export function addDataSigns(col, p, shape, signs, ctx) {
  const { x, y, z, width: w } = p;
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
    for (const side of [-1, 1]) {
      col.addBox(col.solid, 0.026, 0.21, 0.026, cx + side * len * 0.5, y + 0.105, fz, "#475569");
    }
    const stripes = Math.min(5, Math.max(2, Math.round(len / 0.14)));
    for (let i = 0; i < stripes; i += 1) {
      const sx = cx - len / 2 + (len / stripes) * (i + 0.5);
      col.addBox(col.accent, len / stripes, 0.044, 0.022, sx, y + 0.165, fz, i % 2 ? "#f8fafc" : "#dc2626");
    }
    for (let i = 0; i < n; i += 1) {
      const kx = cx - ((n - 1) * spacing) / 2 + i * spacing;
      const kz = cz + (i % 2) * 0.06;
      col.addBox(col.solid, 0.11, 0.018, 0.11, kx, y + 0.009, kz, FRAME_DARK);
      col.addCone(col.accent, 0.05, 0.18, 5, kx, y + 0.108, kz, CONE);
    }
  }

  if (signs.shop) {
    const sw = Math.min(w * 0.9, 1.85);
    const sh = sw * 0.22;
    const sy = Math.max(shape.doorY + 0.36 + sh / 2, ctx.shutterTop ? ctx.shutterTop + 0.04 + sh / 2 : 0);
    // Thin anodized aluminum backing frame mounted flush on storefront glazing.
    col.addBox(col.solid, sw + 0.05, sh + 0.04, 0.026, x, sy, front + 0.026, FRAME_DARK);
    ctx.board.add({
      text: signs.shop,
      kind: "shop",
      bg: ctx.accent,
      x,
      y: sy,
      z: front + 0.042,
      w: sw,
      h: sh,
      face: "+z",
      slot,
      baseY: y,
    });
  }

  if (signs.billboard) {
    const rot = Math.PI / 4;
    const ux = Math.cos(rot);
    const uz = -Math.sin(rot);
    const nx = Math.sin(rot);
    const nz = Math.cos(rot);
    const bw = Math.min(1.12, Math.max(0.76, shape.topW * 0.86));
    const bh = bw / 4;
    const by = Math.max(shape.peakY, shape.bodyTopY + 0.28) + 0.2 + bh / 2;
    const bx = x - nx * shape.topD * 0.18;
    const bz = z - nz * shape.topD * 0.18;
    const postH = by - shape.bodyTopY;
    for (const side of [-1, 1]) {
      col.addBox(col.solid, 0.032, postH, 0.032, bx + ux * side * bw * 0.38 - nx * 0.03, shape.bodyTopY + postH / 2, bz + uz * side * bw * 0.38 - nz * 0.03, MAST_STEEL);
    }
    col.addBox(col.solid, bw + 0.06, bh + 0.06, 0.04, bx - nx * 0.03, by, bz - nz * 0.03, FRAME_DARK, 0, rot, 0);
    // Three subtle under-panel downlight fixtures.
    for (const side of [-1, 0, 1]) {
      const lamp = new THREE.BoxGeometry(0.05, 0.022, 0.05);
      lamp.translate(bx + ux * side * bw * 0.3 + nx * 0.06, by - bh / 2 - 0.065, bz + uz * side * bw * 0.3 + nz * 0.06);
      ctx.glow.push(bakeGlow(lamp, "#fef9c3", slot, y));
      lamp.dispose();
    }
    ctx.board.add({ text: signs.billboard, kind: "billboard", bg: "#18202c", x: bx, y: by, z: bz, w: bw, h: bh, face: "+z", rotY: rot, slot, baseY: y });
  }

  if (signs.flag) {
    // Replace giant stick flag with sleek solar panel array and HVAC unit.
    addRooftopSolarAndHvac(col, x, z, shape.bodyTopY + 0.04, shape.topW, shape.topD);
  }

  if (ctx.isBridge) {
    // Refined architectural telemetry spire with steel collar ring.
    const top = shape.peakY;
    col.addCylinder(col.solid, 0.075, 0.14, 0.34, 8, x, top + 0.17, z, MAST_STEEL);
    col.addCylinder(col.accent, 0.11, 0.11, 0.04, 8, x, top + 0.34, z, col.style.bridgeColor);
    col.addCone(col.solid, 0.068, 0.56, 8, x, top + 0.64, z, "#475569");
    col.addCylinder(col.accent, 0.032, 0.032, 0.08, 6, x, top + 0.94, z, "#fde68a");
  }

  if (signs.beacon) {
    // Subtle tapered architectural beacon mast with slim halo ring.
    const base = shape.peakY + (ctx.isBridge ? 0.98 : 0);
    const mast = 1.45;
    col.addCylinder(col.solid, 0.018, 0.055, mast, 8, x, base + mast / 2, z, MAST_STEEL);
    col.addCylinder(col.accent, 0.08, 0.08, 0.03, 8, x, base + mast * 0.62, z, "#94a3b8");
    const light = new THREE.OctahedronGeometry(0.18, 0);
    light.translate(x, base + mast + 0.16, z);
    ctx.glow.push(bakeGlow(light, BEACON, slot, y));
    light.dispose();
    const ring = new THREE.TorusGeometry(0.3, 0.022, 4, 18);
    ring.rotateX(Math.PI / 2);
    ring.translate(x, base + mast + 0.16, z);
    ctx.glow.push(bakeGlow(ring, "#fff7cc", slot, y));
    ring.dispose();
  }
}

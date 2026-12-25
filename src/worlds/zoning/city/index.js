/**
 * City-builder layer for Zoning: zone lots under each building, info views
 * that recolour buildings by data, services a district earns, and a small
 * panel on each district sign. Nothing here adds a draw call: lots and
 * services join the existing merged meshes, views are one texture lookup in
 * the building shaders, the panel is HTML.
 */
import * as THREE from "three";
import { t } from "../../../i18n/index.js";
import { districtServices, districtStats, mainZone, viewColor, viewContext, zoneOf, ZONE_COLORS, ZONE_IDS } from "./zones.js";

export { rushAt, rushCount, viewLegend, VIEW_IDS } from "./zones.js";

const ROW = 256;

/**
 * Soft coloured lot under a building, in its zone's colour.
 *
 * Parameters
 * ----------
 * col
 *     The building's batch collector (slot already set).
 * p
 *     Placement { node, x, y, z, width, depth }.
 */
export function addZoneLot(col, p) {
  const zone = zoneOf(p.node);
  const color = ZONE_COLORS[zone];
  if (!color) return;
  // Each zone sits a hair higher than the last, so touching lots never flicker.
  const top = p.y + 0.03 + ZONE_IDS.indexOf(zone) * 0.003;
  col.addBox(col.solid, p.width + 0.8, top - p.y - 0.01, p.depth + 0.8, p.x, (top + p.y + 0.01) * 0.5, p.z, color);
}

/**
 * Pad inlay colour of a district, leaning toward its main zone.
 *
 * Parameters
 * ----------
 * d
 *     District ({ buildings: [{ node }] }).
 * base
 *     The district theme's inlay colour.
 *
 * Returns
 * -------
 * color
 *     Hex string.
 */
export function districtGround(d, base) {
  const zone = mainZone((d?.buildings ?? []).map((b) => b.node));
  if (!zone) return base;
  return `#${new THREE.Color(base).lerp(new THREE.Color(ZONE_COLORS[zone]), 0.5).getHexString()}`;
}

/**
 * Per-slot colour texture behind the info views.
 *
 * Parameters
 * ----------
 * slotCount
 *     Growth slot count of the buildings (same slot numbers).
 *
 * Returns
 * -------
 * tint
 *     { patch(material), paint(entries), clear(), dispose() }.
 */
export function createViewTint(slotCount) {
  const rows = Math.max(1, Math.ceil(Math.max(1, slotCount) / ROW));
  const pixels = new Uint8Array(ROW * rows * 4);
  const texture = new THREE.DataTexture(pixels, ROW, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const uniform = { value: texture };
  const color = new THREE.Color();

  /**
   * Chain onto a material already patched for growth, so both run in one program.
   */
  const patch = (material) => {
    if (!material || material.userData.viewTint) return material;
    const prevCompile = material.onBeforeCompile;
    const prevKey = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      prevCompile?.call(material, shader, renderer);
      shader.uniforms.uViewTex = uniform;
      const growDeclared = shader.vertexShader.includes("attribute vec2 aGrow;");
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
${growDeclared ? "" : "attribute vec2 aGrow;"}
uniform highp sampler2D uViewTex;
varying vec4 vViewTint;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
int viewSlot = int(aGrow.x + 0.5);
vViewTint = texelFetch(uViewTex, ivec2(viewSlot % ${ROW}, viewSlot / ${ROW}), 0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec4 vViewTint;")
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
float viewShade = 0.7 + 0.45 * dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(diffuseColor.rgb, vViewTint.rgb * viewShade, vViewTint.a);`,
        );
    };
    material.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}-view1`;
    material.userData.viewTint = true;
    material.needsUpdate = true;
    return material;
  };

  /**
   * Colour slots: each entry { slots: [..], color: hex | null }; null clears.
   */
  const paint = (entries) => {
    pixels.fill(0);
    for (const e of entries) {
      if (!e.color) continue;
      color.set(e.color);
      for (const slot of e.slots) {
        if (!(slot > 0) || slot >= ROW * rows) continue;
        const o = slot * 4;
        pixels[o] = Math.round(color.r * 255);
        pixels[o + 1] = Math.round(color.g * 255);
        pixels[o + 2] = Math.round(color.b * 255);
        pixels[o + 3] = 230;
      }
    }
    texture.needsUpdate = true;
  };

  const clear = () => {
    pixels.fill(0);
    texture.needsUpdate = true;
  };

  return { patch, paint, clear, dispose: () => texture.dispose(), texture };
}

/**
 * Entries for createViewTint().paint for one view.
 *
 * Parameters
 * ----------
 * view
 *     View id.
 * placements
 *     Layout placements ({ node, growSlot, shutterSlot }).
 * languageColor
 *     ``(language) => hex``.
 *
 * Returns
 * -------
 * entries
 *     Array of { slots, color }.
 */
export function viewEntries(view, placements, languageColor) {
  const ctx = viewContext(placements.map((p) => p.node));
  return placements.map((p) => ({
    slots: [p.growSlot, p.shutterSlot].filter((s) => s > 0),
    color: viewColor(p.node, view, ctx, languageColor),
  }));
}

// ---------- Services ----------

const SERVICE_STEP = 3.1;
/** Most services in one city, so a metropolis costs no more to draw than a town. */
export const MAX_SERVICES = 12;

/**
 * Where a district's services stand: in a row just outside the pad, on the
 * first side with no road, bridge or other district in the way.
 *
 * Parameters
 * ----------
 * d
 *     District { x, z, padWidth, padDepth }.
 * count
 *     Number of services.
 * blocked
 *     ``(x, z) => boolean``.
 *
 * Returns
 * -------
 * spots
 *     Array of { x, z, yaw }, empty when no side is free.
 */
export function serviceSpots(d, count, blocked) {
  if (count <= 0) return [];
  const hx = d.padWidth * 0.5;
  const hz = d.padDepth * 0.5;
  const sides = [
    { nx: 0, nz: -1, along: [1, 0], half: hz, len: d.padWidth },
    { nx: -1, nz: 0, along: [0, 1], half: hx, len: d.padDepth },
    { nx: 1, nz: 0, along: [0, 1], half: hx, len: d.padDepth },
    { nx: 0, nz: 1, along: [1, 0], half: hz, len: d.padWidth },
  ];
  for (const s of sides) {
    const n = Math.min(count, Math.max(1, Math.floor(s.len / SERVICE_STEP)));
    const off = s.half + 2.05;
    const spots = [];
    for (let i = 0; i < n; i += 1) {
      const a = (i - (n - 1) / 2) * SERVICE_STEP;
      spots.push({ x: d.x + s.nx * off + s.along[0] * a, z: d.z + s.nz * off + s.along[1] * a, yaw: Math.atan2(-s.nx, -s.nz) });
    }
    const clear = spots.every((p) => !blocked(p.x, p.z));
    if (clear) return spots;
  }
  return [];
}

/**
 * Plan every district's services and where they stand.
 *
 * Parameters
 * ----------
 * districts
 *     Layout districts ({ id, buildings: [{ node }] }).
 * blocked
 *     ``(x, z) => boolean`` for roads, bridges and other districts.
 *
 * Returns
 * -------
 * items
 *     Array of { kind, x, z, yaw, district }.
 */
export function planServices(districts, blocked, max = MAX_SERVICES) {
  const items = [];
  const taken = [];
  const busy = (x, z) => blocked(x, z) || taken.some((p) => Math.hypot(p.x - x, p.z - z) < 2.8);
  for (const d of districts) {
    if (d.id < 0 || !Array.isArray(d.buildings)) continue;
    if (items.length >= max) break;
    const kinds = districtServices(d.buildings.map((b) => b.node)).slice(0, max - items.length);
    const spots = serviceSpots(d, kinds.length, busy);
    spots.forEach((s, i) => {
      items.push({ kind: kinds[i], ...s, district: d });
      taken.push(s);
    });
  }
  return items;
}

/**
 * Add the services' geometry to a batch collector (joins the city's merged meshes).
 *
 * Parameters
 * ----------
 * batch
 *     createBatchCollector() result.
 * items
 *     planServices() result.
 */
export function addServices(batch, items) {
  for (const it of items) {
    batch.setSlot?.(it.district.growSlot ?? 0, 0);
    const { x, z, yaw } = it;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // Local (u along the pad side, v away from it) to world.
    const at = (u, v) => [x + u * c + v * s, z - u * s + v * c];
    const box = (target, w, h, dd, u, y, v, color, edges = false) => {
      const [px, pz] = at(u, v);
      batch.addBox(target, w, h, dd, px, y, pz, color, 0, yaw, 0, edges);
    };
    const cyl = (r0, r1, h, seg, u, y, v, color) => {
      const [px, pz] = at(u, v);
      batch.addCylinder(batch.solid, r0, r1, h, seg, px, y, pz, color);
    };
    const cone = (r, h, seg, u, y, v, color) => {
      const [px, pz] = at(u, v);
      batch.addCone(batch.solid, r, h, seg, px, y, pz, color);
    };
    if (it.kind === "park") {
      box(batch.solid, 2.7, 0.06, 2.4, 0, 0.03, 0, "#7fbf6a");
      box(batch.accent, 2.7, 0.012, 0.32, 0, 0.066, 0, "#e9dfc6");
      box(batch.accent, 0.32, 0.012, 2.4, 0, 0.066, 0, "#e9dfc6");
      for (const [u, v, r] of [[-0.8, -0.7, 0.42], [0.85, 0.65, 0.5], [-0.75, 0.7, 0.36]]) {
        cyl(0.05, 0.07, 0.45, 4, u, 0.28, v, "#7a5537");
        cone(r, r * 2.1, 5, u, 0.5 + r, v, "#3f8f4a");
      }
      cyl(0.3, 0.34, 0.14, 6, 0, 0.12, 0, "#7cc4e6");
    } else if (it.kind === "school") {
      box(batch.solid, 2.6, 0.04, 2.2, 0, 0.02, 0, "#d9cfb8");
      box(batch.solid, 2.0, 1.05, 1.1, 0, 0.56, 0.35, "#c9785a", true);
      box(batch.solid, 2.1, 0.12, 1.2, 0, 1.12, 0.35, "#7b4a3a");
      box(batch.solid, 0.5, 0.5, 0.5, 0, 1.4, 0.35, "#e8ddc8", true);
      for (const u of [-0.6, 0, 0.6]) box(batch.accent, 0.32, 0.36, 0.02, u, 0.62, -0.21, "#cfe8f6");
      cyl(0.03, 0.03, 1.5, 4, 1.05, 0.75, -0.75, "#e2e8f0");
      box(batch.accent, 0.44, 0.26, 0.02, 1.27, 1.36, -0.75, "#2f6fb6");
    } else if (it.kind === "tower") {
      box(batch.solid, 1.6, 0.04, 1.6, 0, 0.02, 0, "#c9c3b6");
      for (const [u, v] of [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]]) cyl(0.045, 0.06, 2.0, 4, u, 1.0, v, "#5f6b78");
      cyl(0.72, 0.72, 0.85, 8, 0, 2.4, 0, "#a9c1d3");
      cone(0.78, 0.45, 8, 0, 3.05, 0, "#6f8698");
    } else if (it.kind === "depot") {
      box(batch.solid, 2.8, 0.04, 2.3, 0, 0.02, 0, "#a3a9b1");
      box(batch.solid, 2.4, 0.8, 1.3, 0, 0.42, 0.35, "#8d99a6", true);
      for (const u of [-0.8, 0, 0.8]) box(batch.solid, 0.78, 0.26, 1.3, u, 0.95, 0.35, "#b5bfca");
      box(batch.solid, 0.9, 0.5, 0.42, -0.5, 0.29, -0.7, "#f2b134", true);
      box(batch.solid, 0.4, 0.36, 0.42, 0.12, 0.22, -0.7, "#e2e8f0");
    }
  }
}

/**
 * Small numbers panel that opens when a district sign is tapped.
 *
 * Parameters
 * ----------
 * element
 *     The sign's HTML element.
 * nodes
 *     Atlas nodes of the district.
 * ctxNodes
 *     All nodes (for "this year").
 *
 * Returns
 * -------
 * subEl
 *     The sign's subtitle line, so its count can still be updated.
 */
export function attachDistrictPanel(element, nodes, ctxNodes) {
  if (!element) return null;
  const sub = element.lastElementChild;
  const doc = element.ownerDocument;
  let panel = null;
  element.style.pointerEvents = "auto";
  element.style.cursor = "pointer";
  element.setAttribute("role", "button");
  element.setAttribute("aria-expanded", "false");
  element.tabIndex = 0;
  const toggle = (ev) => {
    ev?.stopPropagation?.();
    if (panel) {
      panel.remove();
      panel = null;
      element.setAttribute("aria-expanded", "false");
      return;
    }
    const s = districtStats(nodes, viewContext(ctxNodes));
    panel = doc.createElement("div");
    panel.className = "district-panel";
    Object.assign(panel.style, { fontSize: "0.72em", fontWeight: "500", marginTop: "3px", opacity: "0.85", lineHeight: "1.35" });
    const lines = [t(s.issues === 1 ? "district.stats_one" : "district.stats", { stars: s.stars, issues: s.issues }), t("district.active", { n: s.active })];
    if (s.languages.length) lines.push(s.languages.join(", "));
    for (const text of lines) {
      const row = doc.createElement("div");
      row.textContent = text;
      panel.appendChild(row);
    }
    element.appendChild(panel);
    element.setAttribute("aria-expanded", "true");
  };
  element.addEventListener("click", toggle);
  element.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  element.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      toggle(ev);
    }
  });
  return sub;
}

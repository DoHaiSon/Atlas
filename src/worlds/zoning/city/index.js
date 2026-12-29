/**
 * City-builder layer for Zoning: zone lots under each building, info views
 * that recolour buildings by data, services a district earns, and a small
 * panel on each district sign. Nothing here adds a draw call: lots and
 * services join the existing merged meshes, views are one texture lookup in
 * the building shaders, the panel is HTML.
 */
import * as THREE from "three";
import { t } from "../../../i18n/index.js";
import { getZoningPbrTextures } from "../pbr-textures.js";
import { districtServices, districtStats, mainZone, viewColor, viewContext, zoneOf, ZONE_COLORS, ZONE_IDS } from "./zones.js";

export { rushAt, rushCount, viewLegend, VIEW_IDS } from "./zones.js";

const ROW = 256;

/**
 * Safely resolve optional PBR texture pairs for city surfaces.
 *
 * Returns
 * -------
 * maps
 *     Object with nullable map/normal pairs for paving, asphalt, grass,
 *     and concrete. Returns nulls cleanly under jsdom or Node.
 */
export function getCityPbrMaps() {
  let pbr = null;
  try {
    pbr = typeof getZoningPbrTextures === "function" ? getZoningPbrTextures() : null;
  } catch {
    pbr = null;
  }
  return {
    pavingMap: pbr?.pavingMap ?? null,
    pavingNormal: pbr?.pavingNormal ?? null,
    asphaltMap: pbr?.asphaltMap ?? null,
    asphaltNormal: pbr?.asphaltNormal ?? null,
    grassMap: pbr?.grassMap ?? null,
    grassNormal: pbr?.grassNormal ?? null,
    concreteMap: pbr?.concreteMap ?? null,
    concreteNormal: pbr?.concreteNormal ?? null,
  };
}

/**
 * Bind an optional photographed PBR map pair onto a Three.js material
 * without taking ownership of shared textures.
 *
 * Parameters
 * ----------
 * material
 *     Three.js material to update.
 * kind
 *     Surface key: "paving", "asphalt", "grass", or "concrete".
 *
 * Returns
 * -------
 * material
 *     The same material instance, updated only when maps exist.
 */
export function applyCityPbrMaps(material, kind) {
  if (!material) return material;
  const maps = getCityPbrMaps();
  const map = maps[`${kind}Map`] ?? null;
  const normalMap = maps[`${kind}Normal`] ?? null;
  let changed = false;
  if (map) {
    material.map = map;
    changed = true;
  }
  if (normalMap) {
    material.normalMap = normalMap;
    changed = true;
  }
  if (changed) {
    material.userData = { ...(material.userData ?? {}), usesSharedPbr: true };
    material.needsUpdate = true;
  }
  return material;
}

/**
 * Granite-curbed urban sidewalk apron under a building, with a subtle tint
 * nodding to its zone rather than a bright pastel square.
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
  // Each zone sits a hair higher than the last, so touching lots never flicker
  const top = p.y + 0.036 + ZONE_IDS.indexOf(zone) * 0.003;
  const apronW = p.width + 0.84;
  const apronD = p.depth + 0.84;
  const apronH = Math.max(0.018, top - p.y - 0.008);
  const apronY = p.y + 0.008 + apronH * 0.5;
  const sidewalkColor = `#${new THREE.Color("#c9ced4").lerp(new THREE.Color(color), 0.1).getHexString()}`;
  const curbColor = "#9aa2ab";
  const bollardColor = "#2d343d";
  col.addBox(col.solid, apronW, apronH, apronD, p.x, apronY, p.z, sidewalkColor);

  // Raised architectural granite curb strips around the sidewalk perimeter
  const curbH = apronH + 0.014;
  const curbY = p.y + 0.008 + curbH * 0.5;
  const curbT = 0.085;
  col.addBox(col.solid, apronW + curbT, curbH, curbT, p.x, curbY, p.z - apronD * 0.5, curbColor);
  col.addBox(col.solid, apronW + curbT, curbH, curbT, p.x, curbY, p.z + apronD * 0.5, curbColor);
  col.addBox(col.solid, curbT, curbH, apronD - curbT, p.x - apronW * 0.5, curbY, p.z, curbColor);
  col.addBox(col.solid, curbT, curbH, apronD - curbT, p.x + apronW * 0.5, curbY, p.z, curbColor);

  // Subtle dark steel corner bollards on larger lots to ground the street edge
  if (apronW >= 2.2 && apronD >= 2.2) {
    const bx = apronW * 0.5 - 0.14;
    const bz = apronD * 0.5 - 0.14;
    const bollardH = 0.16;
    const bollardY = top + bollardH * 0.5;
    for (const [ox, oz] of [[-bx, -bz], [bx, -bz], [-bx, bz], [bx, bz]]) {
      col.addBox(col.solid, 0.05, bollardH, 0.05, p.x + ox, bollardY, p.z + oz, bollardColor);
    }
  }
}

/**
 * Pad inlay colour of a district, leaning toward architectural granite with
 * a muted whisper of its main zone.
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
  const granite = new THREE.Color(base).lerp(new THREE.Color("#c1c6cc"), 0.58);
  if (!zone) return `#${granite.getHexString()}`;
  return `#${granite.lerp(new THREE.Color(ZONE_COLORS[zone]), 0.09).getHexString()}`;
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
      // Lush manicured lawn framed by weathered architectural granite curbing
      box(batch.solid, 2.74, 0.06, 2.44, 0, 0.03, 0, "#4f7d42");
      box(batch.solid, 2.86, 0.09, 0.12, 0, 0.045, -1.22, "#aeb5bd");
      box(batch.solid, 2.86, 0.09, 0.12, 0, 0.045, 1.22, "#aeb5bd");
      box(batch.solid, 0.12, 0.09, 2.32, -1.37, 0.045, 0, "#aeb5bd");
      box(batch.solid, 0.12, 0.09, 2.32, 1.37, 0.045, 0, "#aeb5bd");

      // Intersecting warm limestone gravel walkways meeting at the plaza ring
      box(batch.accent, 2.66, 0.016, 0.36, 0, 0.068, 0, "#d4cab7");
      box(batch.accent, 0.36, 0.016, 2.36, 0, 0.068, 0, "#d4cab7");
      cyl(0.62, 0.64, 0.02, 16, 0, 0.069, 0, "#cdc6b9");

      // Central circular granite fountain with deep slate-blue water basin
      cyl(0.46, 0.5, 0.16, 16, 0, 0.14, 0, "#bec5cc");
      cyl(0.39, 0.39, 0.09, 16, 0, 0.19, 0, "#3676a3");
      cyl(0.08, 0.12, 0.32, 10, 0, 0.28, 0, "#ced4da");
      cyl(0.18, 0.08, 0.08, 12, 0, 0.42, 0, "#c0c8d0");
      cone(0.11, 0.18, 10, 0, 0.52, 0, "#a8cfe3");

      // Trimmed boxwood hedge borders tucked along the four lawn quadrants
      for (const [hu, hv] of [[-0.86, -1.0], [0.86, -1.0], [-0.86, 1.0], [0.86, 1.0]]) {
        box(batch.solid, 0.72, 0.24, 0.18, hu, 0.18, hv, "#2f562b");
      }
      for (const [hu, hv] of [[-1.16, -0.68], [1.16, -0.68], [-1.16, 0.68], [1.16, 0.68]]) {
        box(batch.solid, 0.18, 0.24, 0.58, hu, 0.18, hv, "#386232");
      }

      // Warm oiled timber park benches with dark steel legs facing the fountain
      for (const [bu, bv] of [[0, -0.78], [0, 0.78]]) {
        box(batch.solid, 0.58, 0.045, 0.18, bu, 0.16, bv, "#7f5334");
        box(batch.solid, 0.58, 0.14, 0.04, bu, 0.25, bv + (bv < 0 ? -0.07 : 0.07), "#6e462b");
        for (const lu of [-0.22, 0.22]) {
          box(batch.solid, 0.04, 0.12, 0.16, bu + lu, 0.1, bv, "#323941");
        }
      }

      // Dark steel entrance bollards framing the park walkways
      for (const [bu, bv] of [[-1.26, -0.26], [-1.26, 0.26], [1.26, -0.26], [1.26, 0.26]]) {
        cyl(0.028, 0.032, 0.22, 6, bu, 0.18, bv, "#2c333b");
      }
    } else if (it.kind === "school") {
      // Campus granite court and stepped entrance plinth
      box(batch.solid, 2.7, 0.05, 2.34, 0, 0.025, 0, "#ccd1d7");
      box(batch.solid, 2.34, 0.08, 1.46, 0, 0.09, 0.26, "#b8bfc7");
      box(batch.solid, 1.56, 0.06, 0.42, 0, 0.1, -0.62, "#d2d7dd");
      box(batch.solid, 1.38, 0.05, 0.24, 0, 0.075, -0.78, "#c5cbd2");

      // Architectural brick pavilion massing and glazed wall bays
      box(batch.solid, 2.1, 0.96, 1.06, 0, 0.61, 0.36, "#bc7b62", true);
      box(batch.solid, 2.26, 0.1, 1.32, 0, 1.14, 0.26, "#dde1e6");
      for (const u of [-0.66, 0, 0.66]) {
        box(batch.accent, 0.36, 0.42, 0.03, u, 0.64, -0.17, "#93b9d4");
      }

      // Colonnade columns supporting the entrance portico
      for (const u of [-0.82, -0.41, 0.41, 0.82]) {
        cyl(0.06, 0.068, 0.94, 8, u, 0.6, -0.34, "#e0e4e9");
      }
      box(batch.solid, 0.28, 0.56, 0.04, 0, 0.41, -0.17, "#4f4036");

      // Stepped pitched slate roof crowned by a glazed skylight lantern
      box(batch.solid, 2.3, 0.1, 1.3, 0, 1.24, 0.26, "#4d5965");
      box(batch.solid, 2.18, 0.1, 0.96, 0, 1.34, 0.26, "#444f5a");
      box(batch.accent, 1.56, 0.14, 0.48, 0, 1.44, 0.26, "#aecfe6");
      box(batch.solid, 1.66, 0.05, 0.12, 0, 1.52, 0.26, "#39434d");

      // Warm timber courtyard bench with dark steel legs and flagpole
      box(batch.solid, 0.62, 0.045, 0.18, -0.82, 0.17, -0.82, "#7f5334");
      for (const lu of [-0.24, 0.24]) {
        box(batch.solid, 0.04, 0.12, 0.15, -0.82 + lu, 0.1, -0.82, "#323941");
      }
      cyl(0.025, 0.032, 1.62, 6, 1.08, 0.82, -0.82, "#d8dde3");
      box(batch.accent, 0.44, 0.24, 0.02, 1.3, 1.48, -0.82, "#355e8a");
    } else if (it.kind === "tower") {
      // Stepped honed granite plaza plinth
      box(batch.solid, 1.96, 0.06, 1.96, 0, 0.03, 0, "#c2c9d0");
      box(batch.solid, 1.54, 0.1, 1.54, 0, 0.11, 0, "#d1d6dc");

      // Double-height glass atrium base with dark steel corner piers
      cyl(0.54, 0.58, 0.58, 8, 0, 0.45, 0, "#94b9d1");
      for (const [u, v] of [[-0.44, -0.44], [0.44, -0.44], [-0.44, 0.44], [0.44, 0.44]]) {
        box(batch.solid, 0.08, 0.62, 0.08, u, 0.47, v, "#3b4550");
      }
      cyl(0.64, 0.64, 0.09, 8, 0, 0.78, 0, "#55616e");

      // Slender dark-steel-and-glass clock and observation shaft
      box(batch.solid, 0.5, 1.72, 0.5, 0, 1.68, 0, "#546270");
      box(batch.accent, 0.53, 1.56, 0.28, 0, 1.68, 0, "#9dc1d9");
      box(batch.accent, 0.28, 1.56, 0.53, 0, 1.68, 0, "#9dc1d9");
      for (const [u, v] of [[-0.26, -0.26], [0.26, -0.26], [-0.26, 0.26], [0.26, 0.26]]) {
        box(batch.solid, 0.06, 1.82, 0.06, u, 1.72, v, "#333d47");
      }

      // Observation collar and warm tungsten lantern crown
      cyl(0.54, 0.46, 0.14, 8, 0, 2.6, 0, "#4d5966");
      cyl(0.4, 0.4, 0.42, 8, 0, 2.88, 0, "#f2dca2");
      cyl(0.48, 0.48, 0.08, 8, 0, 3.12, 0, "#3f4a55");
      cone(0.32, 0.62, 8, 0, 3.46, 0, "#52606e");
      cyl(0.025, 0.04, 0.48, 6, 0, 3.92, 0, "#c5cdd6");
    } else if (it.kind === "depot") {
      // Weathered asphalt yard and raised concrete loading deck
      box(batch.solid, 2.84, 0.04, 2.34, 0, 0.02, 0, "#585f67");
      box(batch.solid, 2.46, 0.06, 1.38, 0, 0.05, 0.35, "#a6adb5");
      box(batch.solid, 2.4, 0.8, 1.3, 0, 0.48, 0.35, "#7b8793", true);
      for (const u of [-0.8, 0, 0.8]) box(batch.solid, 0.78, 0.26, 1.3, u, 1.01, 0.35, "#adb6c0");
      // Muted ochre transit bus and pearl-white utility van
      box(batch.solid, 0.9, 0.5, 0.42, -0.5, 0.29, -0.7, "#c68b2e", true);
      box(batch.solid, 0.4, 0.36, 0.42, 0.12, 0.22, -0.7, "#e2e5e8");
      // Dark steel safety bollards flanking the depot apron
      for (const bu of [-1.22, 1.22]) {
        cyl(0.03, 0.032, 0.24, 6, bu, 0.16, -0.96, "#2c333b");
      }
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
 * options
 *     Optional { onSelect, onHover } callbacks. When onSelect is provided,
 *     clicking or pressing Enter/Space calls onSelect instead of toggling
 *     the inline stats div.
 *
 * Returns
 * -------
 * subEl
 *     The sign's subtitle line, so its count can still be updated.
 */
export function attachDistrictPanel(element, nodes, ctxNodes, options = {}) {
  if (!element) return null;
  const sub = element.lastElementChild;
  const doc = element.ownerDocument;
  let panel = null;
  const useExternalSelect = typeof options?.onSelect === "function";
  element.style.pointerEvents = "auto";
  element.style.cursor = "pointer";
  element.setAttribute("role", "button");
  if (!useExternalSelect) {
    element.setAttribute("aria-expanded", "false");
  }
  element.tabIndex = 0;
  const handleSelect = (ev) => {
    ev?.stopPropagation?.();
    if (useExternalSelect) {
      options.onSelect();
      return;
    }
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
  element.addEventListener("click", handleSelect);
  element.addEventListener("pointerdown", (ev) => ev.stopPropagation());
  if (useExternalSelect) {
    element.addEventListener("pointerenter", () => options?.onHover?.(true));
    element.addEventListener("pointerleave", () => options?.onHover?.(false));
  }
  element.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      handleSelect(ev);
    }
  });
  return sub;
}

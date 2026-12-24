/**
 * Plain rules that make a building read as a real place: how much detail a
 * settlement tier draws, the ground storey, the per-floor colour drift, and
 * the soft shading baked into vertex colours (dirt near the ground, shade
 * under ledges). No three.js, so the rules are unit-tested without a GPU.
 */

/** Detail level per settlement tier: big cities draw less per building. */
const TIER_DETAIL = Object.freeze({
  hamlet: "full",
  village: "full",
  town: "full",
  city: "medium",
  metropolis: "low",
});

/**
 * Detail level for a settlement tier.
 *
 * Parameters
 * ----------
 * tierId
 *     Tier id from scale/tier.js, or anything else.
 *
 * Returns
 * -------
 * level
 *     "full" (frames, sills, mullions, rails, roof clutter), "medium"
 *     (frames and sills) or "low" (frames only).
 */
export function detailLevel(tierId) {
  return TIER_DETAIL[tierId] ?? "full";
}

/**
 * Height of the ground storey: taller than the floors above it, never more
 * than about half a small house.
 *
 * Parameters
 * ----------
 * bodyHeight
 *     Height of the building body above the plinth.
 * floorStep
 *     Storey height of the upper floors.
 *
 * Returns
 * -------
 * height
 *     Ground storey height.
 */
export function groundStorey(bodyHeight, floorStep) {
  const want = Math.min(1.05, Math.max(0.62, floorStep * 1.42));
  return +Math.min(want, Math.max(0.3, bodyHeight * 0.46)).toFixed(3);
}

/**
 * Small deterministic number in [0, 1) from integers.
 *
 * Parameters
 * ----------
 * a, b, c
 *     Integers.
 *
 * Returns
 * -------
 * value
 *     Number in [0, 1).
 */
export function hash3(a, b = 0, c = 0) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (b | 0) ^ (h >>> 13), 0xc2b2ae35);
  h = Math.imul(h ^ (c | 0) ^ (h >>> 16), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/**
 * Lightness factor of one floor line, so storeys drift a little in colour.
 *
 * Parameters
 * ----------
 * seed
 *     Building seed (unsigned integer).
 * row
 *     Floor line index from the bottom.
 *
 * Returns
 * -------
 * factor
 *     Multiplier in [0.955, 1.045].
 */
export function floorTint(seed, row) {
  return 0.955 + hash3(seed, row, 7) * 0.09;
}

const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Shade factor baked into one vertex colour.
 *
 * Parameters
 * ----------
 * height
 *     Vertex height above the ground under the building.
 * ny
 *     Y part of the vertex normal.
 * grain
 *     Number in [0, 1) that varies across the facade (weathering streaks).
 *
 * Returns
 * -------
 * factor
 *     Multiplier for the vertex colour, in about [0.55, 1.02].
 */
export function weatherShade(height, ny, grain = 0.5) {
  if (ny < -0.5) return 0.64; // under a ledge, balcony or cornice
  if (ny > 0.5) return 0.98 + grain * 0.04; // tops of slabs and roofs
  const contact = 0.72 + 0.28 * smooth(0, 0.42, height);
  const dirt = 1 - 0.08 * (1 - smooth(0.2, 1.6, height));
  const streak = 0.97 + grain * 0.05;
  return contact * dirt * streak;
}

/**
 * Bake weathering into a flat, non-indexed colour array in place.
 *
 * Parameters
 * ----------
 * positions
 *     Float array of xyz positions (world space).
 * normals
 *     Float array of xyz normals, same length.
 * colors
 *     Float array of rgb colours, same length, changed in place.
 * groundY
 *     Height of the ground under the building.
 * seed
 *     Building seed.
 */
export function bakeWeather(positions, normals, colors, groundY, seed = 0) {
  const n = Math.min(positions.length, colors.length) / 3;
  for (let i = 0; i < n; i += 1) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const grain = hash3(seed, Math.round(x * 3.1), Math.round(z * 3.1) + Math.round(y * 0.7) * 131);
    const k = weatherShade(y - groundY, normals ? normals[i * 3 + 1] : 0, grain);
    colors[i * 3] *= k;
    colors[i * 3 + 1] *= k;
    colors[i * 3 + 2] *= k;
  }
}

/**
 * Plan the clutter on a flat roof: a stair housing, air-conditioning units,
 * sometimes a water tank and vent pipes, placed so they do not overlap.
 *
 * Parameters
 * ----------
 * seed
 *     Building seed.
 * width, depth
 *     Roof size inside the parapet.
 * family
 *     Style family key.
 * level
 *     detailLevel() result.
 *
 * Returns
 * -------
 * items
 *     Array of { kind: "stair" | "ac" | "tank" | "vent", x, z, w, d, h } with
 *     x and z relative to the roof centre.
 */
export function rooftopPlan(seed, width, depth, family, level = "full") {
  const items = [];
  if (width < 0.7 || depth < 0.7) return items;
  const r = (k) => hash3(seed, k, 31);
  const used = [];
  const fits = (x, z, w, d) => {
    if (Math.abs(x) + w / 2 > width / 2 - 0.04 || Math.abs(z) + d / 2 > depth / 2 - 0.04) return false;
    return used.every((u) => Math.abs(u.x - x) > (u.w + w) / 2 + 0.04 || Math.abs(u.z - z) > (u.d + d) / 2 + 0.04);
  };
  const put = (item) => {
    if (!fits(item.x, item.z, item.w, item.d)) return false;
    used.push(item);
    items.push(item);
    return true;
  };
  // Stair housing in a back corner.
  const sw = Math.min(0.36, width * 0.32);
  const sd = Math.min(0.3, depth * 0.3);
  const sx = (r(1) < 0.5 ? -1 : 1) * (width / 2 - sw / 2 - 0.06);
  if (level === "low") {
    // One plant box is all a far-off metropolis roof needs.
    put({ kind: "ac", x: -width * 0.16, z: -depth * 0.14, w: width * 0.3, d: depth * 0.26, h: 0.2 });
    return items;
  }
  put({ kind: "stair", x: sx, z: -(depth / 2 - sd / 2 - 0.06), w: sw, d: sd, h: 0.3 });
  const wantTank = ["brick", "stone", "academic", "boutique", "plain"].includes(family) && r(2) < 0.45;
  if (wantTank) {
    const tr = Math.min(0.17, width * 0.13);
    put({ kind: "tank", x: -sx * 0.55, z: -depth * 0.12, w: tr * 2, d: tr * 2, h: 0.46 });
  }
  const acCount = 1 + Math.floor(r(3) * (level === "full" ? 3 : 2));
  for (let i = 0; i < acCount; i += 1) {
    for (let t = 0; t < 4; t += 1) {
      const x = (r(10 + i * 7 + t) - 0.5) * (width - 0.3);
      const z = (r(40 + i * 7 + t) - 0.2) * (depth - 0.3) * 0.7;
      if (put({ kind: "ac", x, z, w: 0.2, d: 0.15, h: 0.12 })) break;
    }
  }
  if (level === "full" && r(4) < 0.6) {
    put({ kind: "vent", x: (r(5) - 0.5) * width * 0.6, z: depth * 0.3, w: 0.06, d: 0.06, h: 0.16 });
  }
  return items;
}

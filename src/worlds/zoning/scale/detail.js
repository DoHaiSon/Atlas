/**
 * Extra detail per repo for small places (hamlet, village): a yard with a
 * fence, a garden that grows with stars, small copies of the house for forks,
 * and shop fronts named after the README's sections along the lane.
 * Everything goes into the building's batch collector, so it rises with the
 * house on the timeline and costs no extra draw call.
 */

const GRASS = "#86b86a";
const LANE = "#d9c7a3";
const FENCE = "#8b6b47";
const FLOWERS = ["#f472b6", "#facc15", "#f87171", "#a78bfa", "#fb923c", "#f9fafb"];
const BUSH = "#4d7c3a";
const SHOP_BG = ["#0f766e", "#7c3aed", "#b45309", "#be123c", "#1d4ed8", "#4d7c0f"];

/**
 * Small deterministic generator from a repo name.
 */
function nameRng(name) {
  let h = 2166136261;
  for (const ch of String(name)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * How many flowers a repo's garden holds, from its stars.
 *
 * Parameters
 * ----------
 * stars
 *     Stargazer count.
 *
 * Returns
 * -------
 * count
 *     0 to 16.
 */
export function gardenSize(stars) {
  const s = Math.max(0, Number(stars) || 0);
  if (s === 0) return 0;
  return Math.min(16, 2 + Math.round(Math.log2(1 + s) * 2.4));
}

/**
 * Small copies of the house, one per fork, at most three.
 */
export function forkCopies(forks) {
  return Math.min(3, Math.max(0, Math.floor(Number(forks) || 0)));
}

/**
 * Names for a repo's shop fronts: its README section headings, or its key
 * terms when the data has no headings.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node (readmeHeadings, topTerms).
 * max
 *     Most shops.
 *
 * Returns
 * -------
 * names
 *     Array of short strings.
 */
export function roomNames(node, max = 6) {
  if (max <= 0) return [];
  const headings = Array.isArray(node?.readmeHeadings) ? node.readmeHeadings.filter(Boolean) : [];
  if (headings.length > 0) return headings.slice(0, max);
  const terms = Array.isArray(node?.topTerms) ? node.topTerms.filter(Boolean) : [];
  return terms.slice(0, Math.min(3, max)).map((t) => String(t).charAt(0).toUpperCase() + String(t).slice(1));
}

/**
 * Where shop fronts stand in a repo's yard: up to three facing the front
 * lane (+z), the rest facing the side lane (+x).
 *
 * Parameters
 * ----------
 * count
 *     Number of shops.
 * cell
 *     { x, z, w, d }: centre and size of the yard.
 *
 * Returns
 * -------
 * spots
 *     Array of { x, z, face, w } with face "+z" or "+x" and shop width w.
 */
export function shopSpots(count, cell) {
  const n = Math.max(0, Math.min(6, Math.floor(count)));
  const front = Math.min(3, n);
  const side = n - front;
  const spots = [];
  const usableW = Math.max(1, cell.w - 0.9);
  const wFront = Math.min(2.1, usableW / Math.max(1, front));
  for (let i = 0; i < front; i += 1) {
    spots.push({
      x: cell.x - usableW / 2 + wFront * (i + 0.5),
      z: cell.z + cell.d / 2 - 0.62,
      face: "+z",
      w: wFront * 0.9,
    });
  }
  const usableD = Math.max(1, cell.d - 1.6);
  const wSide = Math.min(2.1, usableD / Math.max(1, side));
  for (let i = 0; i < side; i += 1) {
    spots.push({
      x: cell.x + cell.w / 2 - 0.62,
      z: cell.z + cell.d / 2 - 1.3 - wSide * (i + 0.5),
      face: "+x",
      w: wSide * 0.9,
    });
  }
  return spots;
}

/**
 * Add a repo's yard, lanes, garden, fork copies and shop fronts.
 *
 * Parameters
 * ----------
 * col
 *     Batch collector, already on the building's growth slot.
 * p
 *     Placement { x, y, z, width, depth, height, cellX, cellZ, growSlot, node }.
 * tier
 *     Settlement tier (tier.js).
 * ctx
 *     { board: shared sign board, accent: language colour }.
 *
 * Returns
 * -------
 * shops
 *     Number of shop fronts added.
 */
export function addRepoDetail(col, p, tier, ctx) {
  if (!tier || tier.yard <= 0 || !p.cellX || !p.cellZ) return 0;
  const { x, y, z } = p;
  const node = p.node ?? {};
  const rnd = nameRng(node.repoName);
  const w = p.cellX - 0.2;
  const d = p.cellZ - 0.2;
  const slot = p.growSlot ?? 0;

  // Lanes along the front and the +x side, the yard inside them.
  const laneW = 0.62;
  if (tier.lanes) {
    col.addBox(col.accent, w + 0.2, 0.025, laneW, x, y + 0.012, z + d / 2 - laneW / 2 + 0.1, LANE);
    col.addBox(col.accent, laneW, 0.025, d + 0.2 - laneW, x + w / 2 - laneW / 2 + 0.1, y + 0.012, z - laneW / 2 + 0.1, LANE);
  }
  const yw = w - laneW - 0.1;
  const yd = d - laneW - 0.1;
  const yx = x - (laneW + 0.1) / 2 + 0.05;
  const yz = z - (laneW + 0.1) / 2 + 0.05;
  col.addBox(col.accent, yw, 0.03, yd, yx, y + 0.015, yz, GRASS);

  // Fence on the back and the -x side, open toward the lanes.
  const fh = 0.2;
  col.addBox(col.solid, yw, 0.05, 0.04, yx, y + fh, yz - yd / 2, FENCE);
  col.addBox(col.solid, 0.04, 0.05, yd, yx - yw / 2, y + fh, yz, FENCE);
  const posts = Math.max(2, Math.round(yw / 0.7));
  for (let i = 0; i <= posts; i += 1) {
    col.addBox(col.solid, 0.06, fh + 0.06, 0.06, yx - yw / 2 + (yw / posts) * i, y + (fh + 0.06) / 2, yz - yd / 2, FENCE);
  }
  const sidePosts = Math.max(2, Math.round(yd / 0.7));
  for (let i = 1; i <= sidePosts; i += 1) {
    col.addBox(col.solid, 0.06, fh + 0.06, 0.06, yx - yw / 2, y + (fh + 0.06) / 2, yz - yd / 2 + (yd / sidePosts) * i, FENCE);
  }

  // Garden on the -x side of the house: one flower per few stars, bushes at the back.
  const gx0 = yx - yw / 2 + 0.3;
  const gx1 = x - p.width / 2 - 0.25;
  const flowers = gardenSize(node.stars);
  if (gx1 > gx0) {
    for (let i = 0; i < flowers; i += 1) {
      const fx = gx0 + rnd() * (gx1 - gx0);
      const fz = z - p.depth * 0.1 + rnd() * (yd * 0.45);
      const fy = y + 0.03;
      col.addBox(col.solid, 0.025, 0.16, 0.025, fx, fy + 0.08, fz, BUSH);
      col.addBox(col.accent, 0.11, 0.08, 0.11, fx, fy + 0.19, fz, FLOWERS[i % FLOWERS.length]);
    }
    const bushes = 1 + Math.floor(rnd() * 2);
    for (let i = 0; i < bushes; i += 1) {
      col.addCylinder(col.solid, 0.2, 0.26, 0.32, 6, gx0 + (gx1 - gx0) * (0.25 + 0.5 * i), y + 0.19, yz - yd / 2 + 0.4, BUSH);
    }
  }

  // Forks: small copies of the house at the back of the yard.
  const copies = forkCopies(node.forks);
  for (let i = 0; i < copies; i += 1) {
    const s = 0.42;
    const cx = yx + yw / 2 - 0.45 - i * 0.62;
    const cz = yz - yd / 2 + 0.45;
    if (cx - s / 2 < x + p.width / 2 + 0.1 && cz + s / 2 > z - p.depth / 2 - 0.1) continue;
    col.addBox(col.solid, s, s * 0.8, s, cx, y + s * 0.4, cz, ctx.accent, 0, 0, 0, true);
    col.addCone(col.accent, s * 0.78, s * 0.5, 4, cx, y + s * 0.8 + s * 0.25, cz, "#7f1d1d", Math.PI / 4);
  }

  // Shop fronts named after the README's sections.
  const names = roomNames(node, tier.rooms);
  const spots = shopSpots(names.length, { x, z, w, d });
  spots.forEach((s, i) => {
    const sw = s.w;
    const sh = 0.62;
    const sd = 0.5;
    const bg = SHOP_BG[(i + Math.floor(rnd() * SHOP_BG.length)) % SHOP_BG.length];
    if (s.face === "+z") {
      const bz = s.z - sd / 2;
      col.addBox(col.solid, sw, sh, sd, s.x, y + sh / 2, bz, "#f3ead8", 0, 0, 0, true);
      col.addBox(col.accent, sw + 0.06, 0.05, 0.3, s.x, y + sh + 0.02, s.z + 0.08, bg, 0.35, 0, 0);
      ctx.board?.add({ text: names[i], kind: "shop", bg, x: s.x, y: y + sh * 0.5, z: s.z + 0.006, w: sw * 0.92, h: sw * 0.23, face: "+z", slot, baseY: y });
    } else {
      const bx = s.x - sd / 2;
      col.addBox(col.solid, sd, sh, sw, bx, y + sh / 2, s.z, "#f3ead8", 0, 0, 0, true);
      col.addBox(col.accent, 0.3, 0.05, sw + 0.06, s.x + 0.08, y + sh + 0.02, s.z, bg, 0, 0, -0.35);
      ctx.board?.add({ text: names[i], kind: "shop", bg, x: s.x + 0.006, y: y + sh * 0.5, z: s.z, w: sw * 0.92, h: sw * 0.23, face: "+x", slot, baseY: y });
    }
  });
  return spots.length;
}

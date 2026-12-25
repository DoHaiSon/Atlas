/**
 * Thin lanes so every district can be reached. Decoration only: a lane
 * carries no link, no tooltip, no buses or cars.
 *
 * The fewest lanes that join the city (shortest first), skipping districts
 * already joined by linked roads or bridges (route.js).
 */
import { roadLegs } from "./route.js";

/** About half the narrowest linked road (links.js roadWidth). */
export const LANE_WIDTH = 0.9;

const DIRT = { base: "#c9ad82", edge: null };
const PAVED = { base: "#a7b0bc", edge: "#d5dbe3" };

/**
 * Lane look for a settlement tier: dirt paths in hamlets and villages,
 * small paved lanes from towns up.
 *
 * Parameters
 * ----------
 * tierId
 *     scale/tier.js id.
 *
 * Returns
 * -------
 * look
 *     { base, edge } colours; edge is null for dirt.
 */
export function laneLook(tierId) {
  return tierId === "hamlet" || tierId === "village" ? DIRT : PAVED;
}

function finder(ids) {
  const parent = new Map(ids.map((id) => [id, id]));
  const find = (x) => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r);
    while (parent.get(x) !== r) {
      const next = parent.get(x);
      parent.set(x, r);
      x = next;
    }
    return r;
  };
  const join = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return false;
    parent.set(ra, rb);
    return true;
  };
  return { find, join };
}

function gap(a, b) {
  const dx = Math.max(0, Math.abs(a.x - b.x) - (a.padWidth + b.padWidth) / 2);
  const dz = Math.max(0, Math.abs(a.z - b.z) - (a.padDepth + b.padDepth) / 2);
  return Math.hypot(dx, dz);
}

/**
 * District pairs that get a lane: a minimum spanning tree over pad gaps,
 * starting from the districts the linked roads already join.
 *
 * Parameters
 * ----------
 * districts
 *     [{ id, x, z, padWidth, padDepth }].
 * joined
 *     [[idA, idB]] pairs already joined by linked roads or bridges.
 * canJoin
 *     (da, db) -> legs or null; a pair with no clear path is skipped.
 *
 * Returns
 * -------
 * pairs
 *     [{ a, b, legs }] in the order chosen.
 */
export function lanePairs(districts, joined = [], canJoin = () => [[0, 0, 0, 0]]) {
  const ids = districts.map((d) => d.id);
  const known = new Set(ids);
  const { find, join } = finder(ids);
  for (const [a, b] of joined) if (known.has(a) && known.has(b)) join(a, b);

  const candidates = [];
  for (let i = 0; i < districts.length; i += 1) {
    for (let j = i + 1; j < districts.length; j += 1) {
      const da = districts[i];
      const db = districts[j];
      candidates.push({ da, db, gap: gap(da, db), dist: Math.hypot(da.x - db.x, da.z - db.z) });
    }
  }
  candidates.sort((x, y) => x.gap - y.gap || x.dist - y.dist || String(x.da.id).localeCompare(String(y.da.id)) || String(x.db.id).localeCompare(String(y.db.id)));

  const out = [];
  for (const c of candidates) {
    if (find(c.da.id) === find(c.db.id)) continue;
    const legs = canJoin(c.da, c.db);
    if (!legs) continue;
    join(c.da.id, c.db.id);
    out.push({ a: c.da.id, b: c.db.id, legs });
  }
  return out;
}

/**
 * Lane segments for a city.
 *
 * Parameters
 * ----------
 * districts
 *     District records { id, x, z, padWidth, padDepth, elevation, recency, isDormant }.
 * routes
 *     Linked roads and bridges [{ fromId, toId, stub }] from planRoutes().
 *
 * Returns
 * -------
 * lanes
 *     Segments shaped like planRoutes() roads, with lane: true, linkKey: null,
 *     width LANE_WIDTH.
 */
export function planLanes(districts, routes = []) {
  const joined = (routes ?? []).filter((r) => !r.stub && r.fromId !== r.toId).map((r) => [r.fromId, r.toId]);
  const byId = new Map(districts.map((d) => [d.id, d]));
  const pairs = lanePairs(districts, joined, (da, db) => roadLegs(da, db, districts));
  const lanes = [];
  for (const { a, b, legs } of pairs) {
    const from = byId.get(a);
    const to = byId.get(b);
    for (const [sx, sz, ex, ez] of legs) {
      const length = Math.max(0.5, Math.hypot(ex - sx, ez - sz));
      const dirX = (ex - sx) / length;
      const dirZ = (ez - sz) / length;
      lanes.push({
        fromId: a,
        toId: b,
        startX: sx,
        startZ: sz,
        endX: ex,
        endZ: ez,
        startY: from.elevation ?? 0,
        endY: to.elevation ?? 0,
        length,
        dirX,
        dirZ,
        nx: -dirZ,
        nz: dirX,
        activity: 0,
        isDormantRoute: true,
        lane: true,
        linkKey: null,
        width: LANE_WIDTH,
        lift: (lanes.length % 4) * 0.003,
      });
    }
  }
  return lanes;
}

/**
 * Add lanes to the shared road batch: one flat strip each (plus a pale edge
 * when paved), under the linked roads so crossings show the road on top.
 *
 * Parameters
 * ----------
 * lanes
 *     planLanes() result with growSlot set.
 * batch
 *     Shared geometry batch collector (addBox, setSlot, solid).
 * look
 *     laneLook() result.
 */
export function addLaneGeometry(lanes, batch, look) {
  for (const seg of lanes) {
    batch.setSlot?.(seg.growSlot ?? 0, 0);
    const mx = (seg.startX + seg.endX) * 0.5;
    const mz = (seg.startZ + seg.endZ) * 0.5;
    const yaw = Math.atan2(seg.dirX, seg.dirZ);
    const len = seg.length + seg.width;
    const lift = seg.lift ?? 0;
    if (look.edge) batch.addBox(batch.solid, seg.width + 0.24, 0.026, len + 0.12, mx, 0.011 + lift, mz, look.edge, 0, yaw, 0);
    batch.addBox(batch.solid, seg.width, 0.03, len, mx, 0.016 + lift, mz, look.base, 0, yaw, 0);
  }
}

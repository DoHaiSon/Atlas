/**
 * Lay out roads and bridges for linked district pairs (links.js).
 *
 * A link becomes one straight road, or two legs around a district in the way.
 * A link that carries a bridge repo becomes a raised bridge when the straight
 * line is clear. A district with no link keeps its own streets, plus a short
 * road out to the ring road when the tier has one.
 */
import { roadWidth } from "./links.js";

const BRIDGE_DECK = 2.1;

/**
 * Point on a district pad's edge facing a target, with the outward normal.
 *
 * Parameters
 * ----------
 * d
 *     { x, z, padWidth, padDepth }.
 * tx, tz
 *     Target point.
 * inset
 *     Distance inside the edge.
 *
 * Returns
 * -------
 * anchor
 *     { x, z, nx, nz }.
 */
export function padEdge(d, tx, tz, inset = 0.15) {
  const dx = tx - d.x;
  const dz = tz - d.z;
  const hx = Math.max(0.5, d.padWidth * 0.5 - inset);
  const hz = Math.max(0.5, d.padDepth * 0.5 - inset);
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return { x: d.x + hx, z: d.z, nx: 1, nz: 0 };
  const sx = Math.abs(dx) > 1e-4 ? hx / Math.abs(dx) : Infinity;
  const sz = Math.abs(dz) > 1e-4 ? hz / Math.abs(dz) : Infinity;
  const s = Math.min(sx, sz);
  return { x: d.x + dx * s, z: d.z + dz * s, nx: sx < sz ? Math.sign(dx) : 0, nz: sx < sz ? 0 : Math.sign(dz) };
}

/**
 * True when the segment passes over a district pad other than the ignored ones.
 *
 * Parameters
 * ----------
 * ax, az, bx, bz
 *     Segment ends.
 * districts
 *     [{ id, x, z, padWidth, padDepth }].
 * ignore
 *     Set of district ids the segment may touch.
 * margin
 *     Extra clearance around each pad.
 *
 * Returns
 * -------
 * blocked
 *     Boolean.
 */
export function crossesDistrict(ax, az, bx, bz, districts, ignore, margin = 0.6) {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(12, Math.ceil(len / 0.5));
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const px = ax + (bx - ax) * t;
    const pz = az + (bz - az) * t;
    for (const d of districts) {
      if (ignore.has(d.id)) continue;
      if (Math.abs(px - d.x) < d.padWidth * 0.5 + margin && Math.abs(pz - d.z) < d.padDepth * 0.5 + margin) return true;
    }
  }
  return false;
}

function segment(from, to, sx, sz, ex, ez, extra) {
  const length = Math.max(0.5, Math.hypot(ex - sx, ez - sz));
  const dirX = (ex - sx) / length;
  const dirZ = (ez - sz) / length;
  return {
    fromId: from.id,
    toId: to.id,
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
    activity: Math.max(from.recency ?? 0, to.recency ?? 0),
    isDormantRoute: Boolean(from.isDormant && to.isDormant),
    ...extra,
  };
}

/**
 * Legs of a road between two districts: straight, or an L around a district in the way.
 *
 * Parameters
 * ----------
 * da, db
 *     District records.
 * districts
 *     All districts.
 *
 * Returns
 * -------
 * legs
 *     [[sx, sz, ex, ez]] (one or two legs), or null when no clear path.
 */
export function roadLegs(da, db, districts) {
  const s = padEdge(da, db.x, db.z);
  const e = padEdge(db, da.x, da.z);
  if (!crossesDistrict(s.x, s.z, e.x, e.z, districts, new Set([da.id, db.id]))) return [[s.x, s.z, e.x, e.z]];

  let best = null;
  for (const [px, pz] of [[db.x, da.z], [da.x, db.z]]) {
    const inPad = districts.some((d) => Math.abs(px - d.x) < d.padWidth * 0.5 + 0.8 && Math.abs(pz - d.z) < d.padDepth * 0.5 + 0.8);
    if (inPad) continue;
    const a = padEdge(da, px, pz);
    const b = padEdge(db, px, pz);
    const l1 = Math.hypot(px - a.x, pz - a.z);
    const l2 = Math.hypot(b.x - px, b.z - pz);
    if (l1 < 1 || l2 < 1) continue;
    if (crossesDistrict(a.x, a.z, px, pz, districts, new Set([da.id]))) continue;
    if (crossesDistrict(px, pz, b.x, b.z, districts, new Set([db.id]))) continue;
    if (!best || l1 + l2 < best.len) best = { len: l1 + l2, legs: [[a.x, a.z, px, pz], [px, pz, b.x, b.z]] };
  }
  return best ? best.legs : gridLegs(da, db, districts);
}

/**
 * Road around districts in the way on a 1-unit grid: leaves each pad at the
 * side facing the other, then runs in straight streets with few turns.
 *
 * Parameters
 * ----------
 * da, db
 *     District records.
 * districts
 *     All districts.
 *
 * Returns
 * -------
 * legs
 *     [[sx, sz, ex, ez]] axis-aligned legs, or null.
 */
function sideExit(d, to) {
  const dx = to.x - d.x;
  const dz = to.z - d.z;
  const hx = d.padWidth * 0.5 - 0.15;
  const hz = d.padDepth * 0.5 - 0.15;
  const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  if (Math.abs(dx) / Math.max(0.5, hx) >= Math.abs(dz) / Math.max(0.5, hz)) {
    const sx = Math.sign(dx) || 1;
    return { x: d.x + sx * hx, z: clampTo(to.z, d.z - hz + 0.8, d.z + hz - 0.8), nx: sx, nz: 0 };
  }
  const sz = Math.sign(dz) || 1;
  return { x: clampTo(to.x, d.x - hx + 0.8, d.x + hx - 0.8), z: d.z + sz * hz, nx: 0, nz: sz };
}

export function gridLegs(da, db, districts) {
  const s0 = sideExit(da, db);
  const e0 = sideExit(db, da);
  const out = 1.4;
  const s1 = { x: s0.x + s0.nx * out, z: s0.z + s0.nz * out };
  const e1 = { x: e0.x + e0.nx * out, z: e0.z + e0.nz * out };
  let x0 = Math.min(s1.x, e1.x);
  let x1 = Math.max(s1.x, e1.x);
  let z0 = Math.min(s1.z, e1.z);
  let z1 = Math.max(s1.z, e1.z);
  for (const d of districts) {
    x0 = Math.min(x0, d.x - d.padWidth / 2);
    x1 = Math.max(x1, d.x + d.padWidth / 2);
    z0 = Math.min(z0, d.z - d.padDepth / 2);
    z1 = Math.max(z1, d.z + d.padDepth / 2);
  }
  // Grid lines pass through s1, so the first street leaves the pad straight.
  const ox = s1.x - Math.ceil(s1.x - x0 + 4);
  const oz = s1.z - Math.ceil(s1.z - z0 + 4);
  const nx = Math.ceil(x1 + 4 - ox) + 1;
  const nz = Math.ceil(z1 + 4 - oz) + 1;
  if (nx * nz > 90000) return null;
  const free = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      const x = ox + i;
      const z = oz + j;
      free[j * nx + i] = districts.some((d) => Math.abs(x - d.x) < d.padWidth / 2 + 1.3 && Math.abs(z - d.z) < d.padDepth / 2 + 1.3) ? 0 : 1;
    }
  }
  const si = Math.round(s1.x - ox);
  const sj = Math.round(s1.z - oz);
  const ei = Math.round(e1.x - ox);
  const ej = Math.round(e1.z - oz);
  const inside = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz;
  if (!inside(si, sj) || !inside(ei, ej)) return null;
  free[sj * nx + si] = 1;
  free[ej * nx + ei] = 1;

  // A* over (cell, heading) with a turn penalty.
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const n = nx * nz * 4;
  const cost = new Float64Array(n).fill(Infinity);
  const prev = new Int32Array(n).fill(-1);
  const open = [];
  const push = (state, f) => {
    open.push([f, state]);
    let k = open.length - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (open[up][0] <= open[k][0]) break;
      [open[up], open[k]] = [open[k], open[up]];
      k = up;
    }
  };
  const pop = () => {
    const top = open[0];
    const last = open.pop();
    if (open.length) {
      open[0] = last;
      let k = 0;
      for (;;) {
        const l = k * 2 + 1;
        const r = l + 1;
        let m = k;
        if (l < open.length && open[l][0] < open[m][0]) m = l;
        if (r < open.length && open[r][0] < open[m][0]) m = r;
        if (m === k) break;
        [open[m], open[k]] = [open[k], open[m]];
        k = m;
      }
    }
    return top;
  };
  const h = (i, j) => Math.abs(i - ei) + Math.abs(j - ej);
  const startDir = Math.abs(s0.nx) > 0 ? (s0.nx > 0 ? 0 : 1) : s0.nz > 0 ? 2 : 3;
  const startState = (sj * nx + si) * 4 + startDir;
  cost[startState] = 0;
  push(startState, h(si, sj));
  let goal = -1;
  while (open.length) {
    const [, state] = pop();
    const cell = state >> 2;
    const dir = state & 3;
    const i = cell % nx;
    const j = (cell - i) / nx;
    if (i === ei && j === ej) {
      goal = state;
      break;
    }
    const c = cost[state];
    for (let d = 0; d < 4; d += 1) {
      const ni = i + DIRS[d][0];
      const nj = j + DIRS[d][1];
      if (!inside(ni, nj) || !free[nj * nx + ni]) continue;
      const next = (nj * nx + ni) * 4 + d;
      const nc = c + 1 + (d === dir ? 0 : 4);
      if (nc < cost[next]) {
        cost[next] = nc;
        prev[next] = state;
        push(next, nc + h(ni, nj));
      }
    }
  }
  if (goal < 0) return null;

  // Keep only the corners.
  const cells = [];
  for (let st = goal; st >= 0; st = prev[st]) cells.push(st);
  cells.reverse();
  const pts = [{ x: s1.x, z: s1.z }];
  for (let k = 1; k + 1 < cells.length; k += 1) {
    if ((cells[k] & 3) !== (cells[k + 1] & 3)) {
      const cell = cells[k] >> 2;
      const i = cell % nx;
      pts.push({ x: ox + i, z: oz + (cell - i) / nx });
    }
  }
  // Line the last corner up with the exit point so the last streets stay straight.
  const last = pts[pts.length - 1];
  if (pts.length > 1) {
    const before = pts[pts.length - 2];
    if (Math.abs(before.z - last.z) < 1e-6) last.x = e1.x;
    else last.z = e1.z;
  }
  pts.push({ x: e1.x, z: e1.z });
  const legs = [[s0.x, s0.z, s1.x, s1.z]];
  for (let k = 0; k + 1 < pts.length; k += 1) {
    const a = pts[k];
    const b = pts[k + 1];
    if (Math.hypot(b.x - a.x, b.z - a.z) > 0.05) legs.push([a.x, a.z, b.x, b.z]);
  }
  legs.push([e1.x, e1.z, e0.x, e0.z]);
  for (const [sx, sz, ex, ez] of legs.slice(1, -1)) {
    if (crossesDistrict(sx, sz, ex, ez, districts, new Set(), 0.5)) return null;
  }
  // Join legs that carry on in the same direction.
  const merged = [legs[0]];
  for (const leg of legs.slice(1)) {
    const p = merged[merged.length - 1];
    const sameX = Math.abs(p[0] - p[2]) < 1e-6 && Math.abs(leg[0] - leg[2]) < 1e-6 && Math.abs(p[0] - leg[0]) < 1e-6;
    const sameZ = Math.abs(p[1] - p[3]) < 1e-6 && Math.abs(leg[1] - leg[3]) < 1e-6 && Math.abs(p[1] - leg[1]) < 1e-6;
    if (sameX || sameZ) merged[merged.length - 1] = [p[0], p[1], leg[2], leg[3]];
    else merged.push(leg);
  }
  return merged;
}

/**
 * A short road from a district with no link out to the ring road.
 *
 * Parameters
 * ----------
 * d
 *     District record.
 * districts
 *     All districts.
 * ringHalf
 *     Half side of the square ring road.
 *
 * Returns
 * -------
 * leg
 *     [sx, sz, ex, ez] or null.
 */
export function ringStub(d, districts, ringHalf) {
  const tries = Math.abs(d.x) >= Math.abs(d.z)
    ? [[Math.sign(d.x) || 1, 0], [0, Math.sign(d.z) || 1]]
    : [[0, Math.sign(d.z) || 1], [Math.sign(d.x) || 1, 0]];
  for (const [ux, uz] of tries) {
    const sx = d.x + ux * (d.padWidth * 0.5 - 0.15);
    const sz = d.z + uz * (d.padDepth * 0.5 - 0.15);
    const ex = ux ? ux * ringHalf : sx;
    const ez = uz ? uz * ringHalf : sz;
    if ((ex - sx) * ux + (ez - sz) * uz < 1) continue;
    if (crossesDistrict(sx, sz, ex, ez, districts, new Set([d.id]))) continue;
    return [sx, sz, ex, ez];
  }
  return null;
}

/**
 * Bridge deck height along a span, ends at pad level, highest in the middle.
 *
 * Parameters
 * ----------
 * br
 *     Bridge span { startY, endY, archPeak }.
 * t
 *     Position along the span, 0 to 1.
 *
 * Returns
 * -------
 * y
 *     Height of the deck's top surface.
 */
export function bridgeDeckY(br, t) {
  const u = Math.max(0, Math.min(1, t));
  return br.startY + (br.endY - br.startY) * u + 4 * u * (1 - u) * br.archPeak + 0.05;
}

/**
 * Roads and bridges for every linked pair.
 *
 * Parameters
 * ----------
 * districts
 *     District records { id, x, z, padWidth, padDepth, elevation, recency, isDormant }.
 * links
 *     districtLinks() result.
 * options
 *     { ringHalf: half side of the ring road or null, maxBridges }.
 *
 * Returns
 * -------
 * network
 *     { roadSegments, bridgeSpans, unrouted: [link keys with no clear path] }.
 *     Every segment carries linkKey (null for a ring stub) and width.
 */
export function planRoutes(districts, links, { ringHalf = null, maxBridges = 8 } = {}) {
  const byId = new Map(districts.map((d) => [d.id, d]));
  const roadSegments = [];
  const bridgeSpans = [];
  const unrouted = [];
  const linked = new Set();

  for (const link of links ?? []) {
    const da = byId.get(link.a);
    const db = byId.get(link.b);
    if (!da || !db) continue;

    if (link.bridges?.length && bridgeSpans.length < maxBridges) {
      const s = padEdge(da, db.x, db.z);
      const e = padEdge(db, da.x, da.z);
      const length = Math.hypot(e.x - s.x, e.z - s.z);
      if (length >= 2.2 && !crossesDistrict(s.x, s.z, e.x, e.z, districts, new Set([da.id, db.id]), 0.8)) {
        const span = segment(da, db, s.x, s.z, e.x, e.z, {
          key: link.key,
          linkKey: link.key,
          repoName: link.bridges[0],
          deckWidth: BRIDGE_DECK,
          archPeak: Math.max(0.55, Math.min(1.5, length * 0.11)),
        });
        bridgeSpans.push(span);
        linked.add(da.id).add(db.id);
        continue;
      }
    }

    const legs = roadLegs(da, db, districts);
    if (!legs) {
      unrouted.push(link.key);
      continue;
    }
    for (const [sx, sz, ex, ez] of legs) {
      roadSegments.push(segment(da, db, sx, sz, ex, ez, { linkKey: link.key, width: roadWidth(link.strength) }));
    }
    linked.add(da.id).add(db.id);
  }

  if (ringHalf) {
    for (const d of districts) {
      if (linked.has(d.id)) continue;
      const leg = ringStub(d, districts, ringHalf);
      if (!leg) continue;
      const [sx, sz, ex, ez] = leg;
      roadSegments.push(segment(d, d, sx, sz, ex, ez, { linkKey: null, stub: true, width: 1.7, endY: 0 }));
    }
  }

  // Lift each road a few millimetres over the last so crossings never flicker.
  roadSegments.forEach((r, i) => {
    r.lift = (i % 5) * 0.004;
  });
  return { roadSegments, bridgeSpans, unrouted };
}

/**
 * Thin lanes so every district can be reached. Decoration only: a lane
 * carries no link, no tooltip, no buses or cars.
 *
 * The fewest lanes that join the city (shortest first), skipping districts
 * already joined by linked roads or bridges (route.js).
 */
import * as THREE from "three";
import { roadLegs } from "./route.js";

/** About half the narrowest linked road (links.js roadWidth). */
export const LANE_WIDTH = 0.9;

const DIRT = { base: "#c9ad82", edge: null };
const PAVED = {
  base: "#262b33",
  edge: "#d2d6dc",
  curb: "#a8b0ba",
  stripe: "#eef2f6",
  lampPole: "#252b34",
  lampGlow: "#ffe2a8",
};

const SCRATCH_EULER = new THREE.Euler();
const SCRATCH_QUAT = new THREE.Quaternion();
const SCRATCH_POS = new THREE.Vector3();
const SCRATCH_SCALE = new THREE.Vector3(1, 1, 1);
const SCRATCH_MAT4 = new THREE.Matrix4();

/**
 * Push a transformed box through batch.addGeo.
 *
 * Parameters
 * ----------
 * batch
 *     Shared geometry batch collector with addGeo.
 * target
 *     Target batch array such as batch.solid or batch.accent.
 * width, height, depth
 *     Box dimensions along local X, Y, and Z.
 * x, y, z
 *     World-space center position.
 * color
 *     Hex color string.
 * yaw
 *     Rotation around Y axis in radians.
 */
function pushGeoBox(batch, target, width, height, depth, x, y, z, color, yaw = 0) {
  const geo = new THREE.BoxGeometry(width, height, depth);
  SCRATCH_EULER.set(0, yaw, 0);
  SCRATCH_QUAT.setFromEuler(SCRATCH_EULER);
  SCRATCH_POS.set(x, y, z);
  SCRATCH_MAT4.compose(SCRATCH_POS, SCRATCH_QUAT, SCRATCH_SCALE);
  batch.addGeo(target, geo, color, SCRATCH_MAT4);
  geo.dispose();
}

/**
 * Push a transformed cylinder through batch.addGeo.
 *
 * Parameters
 * ----------
 * batch
 *     Shared geometry batch collector with addGeo.
 * target
 *     Target batch array such as batch.solid or batch.accent.
 * rTop, rBottom, height, segments
 *     Cylinder radii, height, and radial segment count.
 * x, y, z
 *     World-space center position.
 * color
 *     Hex color string.
 */
function pushGeoCyl(batch, target, rTop, rBottom, height, segments, x, y, z, color) {
  const geo = new THREE.CylinderGeometry(rTop, rBottom, height, segments);
  SCRATCH_QUAT.identity();
  SCRATCH_POS.set(x, y, z);
  SCRATCH_MAT4.compose(SCRATCH_POS, SCRATCH_QUAT, SCRATCH_SCALE);
  batch.addGeo(target, geo, color, SCRATCH_MAT4);
  geo.dispose();
}

/**
 * Lane look for a settlement tier: dirt paths in hamlets and villages,
 * dark charcoal avenues from towns up.
 *
 * Parameters
 * ----------
 * tierId
 *     scale/tier.js id.
 *
 * Returns
 * -------
 * look
 *     { base, edge } colours, edge is null for dirt.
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
 *     (da, db) -> legs or null, a pair with no clear path is skipped.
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
 * Add lanes to the shared road batch. Dirt tiers emit one flat strip under
 * linked roads. Paved tiers emit dark charcoal asphalt framed by raised
 * light-concrete sidewalks, granite curbs, white dashed lane dividers, zebra
 * crosswalk bars near junctions, and slender dark-iron streetlamps along the
 * curb when the full batch collector supports addGeo.
 *
 * Parameters
 * ----------
 * lanes
 *     planLanes() result with growSlot set.
 * batch
 *     Shared geometry batch collector (addBox, setSlot, solid, optional addGeo and accent).
 * look
 *     laneLook() result.
 */
export function addLaneGeometry(lanes, batch, look) {
  const hasGeo = typeof batch.addGeo === "function";
  const stripeColor = look.stripe ?? "#eef2f6";
  const curbColor = look.curb ?? "#a8b0ba";
  const poleColor = look.lampPole ?? "#252b34";
  const glowColor = look.lampGlow ?? "#ffe2a8";

  for (const seg of lanes) {
    batch.setSlot?.(seg.growSlot ?? 0, 0);
    const mx = (seg.startX + seg.endX) * 0.5;
    const mz = (seg.startZ + seg.endZ) * 0.5;
    const yaw = Math.atan2(seg.dirX, seg.dirZ);
    const len = seg.length + seg.width;
    const lift = seg.lift ?? 0;
    const hw = seg.width * 0.5;

    if (look.edge) {
      batch.addBox(batch.solid, seg.width + 0.34, 0.026, len + 0.14, mx, 0.011 + lift, mz, look.edge, 0, yaw, 0);
    }
    batch.addBox(batch.solid, seg.width, 0.03, len, mx, 0.016 + lift, mz, look.base, 0, yaw, 0);

    if (!look.edge || !hasGeo) continue;

    // Raised light-concrete sidewalks and granite curb edges on both sides.
    const sidewalkW = 0.24;
    const sidewalkH = 0.044;
    const sidewalkY = sidewalkH * 0.5 + lift;
    const curbW = 0.045;
    const curbH = 0.046;
    const curbY = curbH * 0.5 + lift;
    for (const s of [-1, 1]) {
      const swOff = s * (hw + sidewalkW * 0.5);
      pushGeoBox(
        batch,
        batch.solid,
        sidewalkW,
        sidewalkH,
        len + 0.12,
        mx + seg.nx * swOff,
        sidewalkY,
        mz + seg.nz * swOff,
        look.edge,
        yaw,
      );
      const curbOff = s * (hw + curbW * 0.45);
      pushGeoBox(
        batch,
        batch.solid,
        curbW,
        curbH,
        len + 0.1,
        mx + seg.nx * curbOff,
        curbY,
        mz + seg.nz * curbOff,
        curbColor,
        yaw,
      );
    }

    const markTarget = batch.accent ?? batch.solid;
    const markY = 0.034 + lift;

    // Crisp white dashed lane dividers along the centerline.
    if (seg.length >= 2.0) {
      const dashCount = Math.max(1, Math.floor(seg.length / 1.5));
      for (let i = 0; i < dashCount; i += 1) {
        const t = (i + 0.5) / dashCount;
        if (t < 0.15 || t > 0.85) continue;
        const dx = seg.startX + (seg.endX - seg.startX) * t;
        const dz = seg.startZ + (seg.endZ - seg.startZ) * t;
        pushGeoBox(batch, markTarget, 0.065, 0.008, 0.58, dx, markY, dz, stripeColor, yaw);
      }
    }

    // Zebra crosswalk bars near district junctions.
    if (seg.length >= 2.2) {
      for (const endT of [0.08, 0.92]) {
        const cx = seg.startX + (seg.endX - seg.startX) * endT;
        const cz = seg.startZ + (seg.endZ - seg.startZ) * endT;
        for (let bar = -1; bar <= 1; bar += 1) {
          const barOff = bar * 0.24;
          pushGeoBox(
            batch,
            markTarget,
            0.1,
            0.009,
            0.34,
            cx + seg.nx * barOff,
            markY + 0.001,
            cz + seg.nz * barOff,
            stripeColor,
            yaw,
          );
        }
      }
    }

    // Rhythmic slender dark-iron streetlamps along the curb.
    if (seg.length >= 3.2) {
      const lampCount = Math.max(1, Math.floor(seg.length / 4.5));
      const poleH = 1.02;
      const baseY = sidewalkH + lift;
      for (let i = 0; i < lampCount; i += 1) {
        const t = (i + 0.5) / lampCount;
        const s = i % 2 === 0 ? 1 : -1;
        const off = s * (hw + 0.12);
        const lx = seg.startX + (seg.endX - seg.startX) * t + seg.nx * off;
        const lz = seg.startZ + (seg.endZ - seg.startZ) * t + seg.nz * off;
        pushGeoCyl(batch, batch.solid, 0.055, 0.068, 0.09, 6, lx, baseY + 0.045, lz, poleColor);
        pushGeoCyl(batch, batch.solid, 0.022, 0.032, poleH, 6, lx, baseY + poleH * 0.5, lz, poleColor);
        const armX = lx - seg.nx * s * 0.12;
        const armZ = lz - seg.nz * s * 0.12;
        pushGeoBox(batch, batch.solid, 0.26, 0.024, 0.032, armX, baseY + poleH - 0.02, armZ, poleColor, yaw);
        const headX = lx - seg.nx * s * 0.22;
        const headZ = lz - seg.nz * s * 0.22;
        pushGeoBox(batch, markTarget, 0.095, 0.055, 0.075, headX, baseY + poleH - 0.06, headZ, glowColor, yaw);
      }
    }
  }
}

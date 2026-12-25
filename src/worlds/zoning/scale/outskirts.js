/**
 * The land right around the city, by tier: fields and a stream round a
 * hamlet or village, a ring road with roads out to the suburbs round a city
 * or metropolis. One vertex-coloured mesh, one draw call.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createGrowthField, tagGrowth } from "../growth-field.js";
import { farmThreshold } from "../land/grow.js";
import { hash2 } from "../land/field.js";

const WATER = "#5aa9d6";
const BANK = "#b7a77d";
const ROAD = "#4b5563";
const KERB = "#cbd5e1";
const STRIPE = "#f8fafc";
const CROPS = [
  ["#c9b458", "#b39b3e"],
  ["#7fae52", "#6a9a43"],
  ["#d8a657", "#c08f45"],
  ["#9bbf6a", "#86aa58"],
];
const HOUSE_WALLS = ["#f1e4cf", "#e2d6c4", "#f5efe6", "#d9cbb6", "#ece0d2"];
const HOUSE_ROOFS = ["#9a3b2e", "#7c4a32", "#5b6472", "#8c5a3c"];

/**
 * Seeded generator (mulberry32).
 */
function rngFrom(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plan of the outskirts: plain numbers, no geometry.
 *
 * Parameters
 * ----------
 * tier
 *     Settlement tier (tier.js).
 * bounds
 *     { half }: half side of the square holding every district pad.
 * cityHalf
 *     Half side of the city slab.
 * seed
 *     Profile seed.
 *
 * Returns
 * -------
 * plan
 *     { stream: { side, offset, points } | null, fields: [{x, z, w, d, rot, crop}],
 *       ring: { half } | null, spokes: [{ angle }], suburbs: [{ x, z, s, rot, wall, roof }] }.
 *     Suburb houses carry no height: the caller drops them on the land.
 */
export function planOutskirts(tier, bounds, cityHalf, seed = 1) {
  const rnd = rngFrom(seed ^ 0x2545f491);
  const half = Math.max(4, Number(bounds?.half) || 4);
  const plan = { stream: null, fields: [], ring: null, spokes: [], suburbs: [] };

  const side = Math.floor(rnd() * 2); // 0: along x behind the city, 1: along z
  if (tier?.stream) {
    const offset = -(half + Math.min(4, (cityHalf - half) * 0.45));
    const reach = cityHalf + 30;
    const points = [];
    const phase = rnd() * Math.PI * 2;
    for (let t = -reach; t <= reach + 0.01; t += 1.5) {
      const wobble = Math.sin(t / 7 + phase) * 1.1 + Math.sin(t / 3.1 + phase * 2) * 0.35;
      points.push(side === 0 ? { x: t, z: offset + wobble } : { x: offset + wobble, z: t });
    }
    plan.stream = { side, offset, points };
  }

  if (tier?.fields) {
    const n = 10 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i += 1) {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.3;
      const r = cityHalf + 3 + rnd() * 16;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Keep the stream's side free.
      const across = side === 0 ? z : x;
      if (plan.stream && across < plan.stream.offset + 3) continue;
      plan.fields.push({ x, z, w: 6 + rnd() * 5, d: 4 + rnd() * 4, rot: a + (rnd() - 0.5) * 0.4, crop: Math.floor(rnd() * CROPS.length) });
    }
  }

  if (tier?.ringRoad) {
    plan.ring = { half: Math.min(cityHalf - 1.6, half + 3.2) };
    const spokes = 4;
    const turn = rnd() * 0.6;
    for (let i = 0; i < spokes; i += 1) plan.spokes.push({ angle: turn + (i / spokes) * Math.PI * 2 });
  }

  const count = Math.max(0, Math.floor(tier?.suburbs ?? 0));
  for (let i = 0, tries = 0; plan.suburbs.length < count && tries < count * 6; tries += 1) {
    const a = rnd() * Math.PI * 2;
    const r = cityHalf + 3 + Math.pow(rnd(), 0.8) * 26;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // Leave the spoke roads clear.
    const nearSpoke = plan.spokes.some((s) => {
      const dx = Math.cos(s.angle);
      const dz = Math.sin(s.angle);
      return x * dx + z * dz > 0 && Math.abs(-x * dz + z * dx) < 2.2;
    });
    if (nearSpoke) continue;
    plan.suburbs.push({
      x,
      z,
      s: 0.9 + rnd() * 0.7,
      rot: Math.round(a / (Math.PI / 2)) * (Math.PI / 2) + (rnd() - 0.5) * 0.2,
      wall: HOUSE_WALLS[Math.floor(rnd() * HOUSE_WALLS.length)],
      roof: HOUSE_ROOFS[Math.floor(rnd() * HOUSE_ROOFS.length)],
    });
    i += 1;
  }
  return plan;
}

/**
 * When each part of the outskirts is built, as the city grows (growth/infra.js).
 * The stream is there from the start; everything stands in the latest year.
 *
 * Parameters
 * ----------
 * plan
 *     planOutskirts() result.
 * cityHalf
 *     Half side of the city slab.
 * seed
 *     Profile seed.
 *
 * Returns
 * -------
 * times
 *     { bridge, fields: [t], ring, ringDistricts, spokes: [t], suburbs: [t] }: t is the city
 *     growth (0..1) the part waits for; the ring road also waits for ringDistricts districts.
 */
export function outskirtsTimes(plan, cityHalf, seed = 1) {
  const clampT = (t) => Math.max(0.04, Math.min(0.95, t));
  return {
    bridge: plan.stream ? 0.15 : null,
    // Fields near the city are ploughed first, like the farms beyond them.
    fields: plan.fields.map((f, i) => farmThreshold(f.x, f.z, cityHalf, { pu: i, pv: f.crop }, seed) ?? 0.5),
    ring: 0.2,
    ringDistricts: 2,
    spokes: plan.spokes.map((_, i) => clampT(0.4 + 0.12 * i)),
    // Houses nearer the city first.
    suburbs: plan.suburbs.map((h) => {
      const r = Math.hypot(h.x, h.z);
      const jitter = (hash2(Math.round(h.x * 7), Math.round(h.z * 7), seed ^ 0x5b) - 0.5) * 0.12;
      return clampT(0.22 + 0.68 * Math.min(1, Math.max(0, (r - cityHalf - 3) / 26)) + jitter);
    }),
  };
}

/**
 * Which outskirts parts stand in one year.
 *
 * Parameters
 * ----------
 * times
 *     outskirtsTimes() result.
 * infra
 *     infraForYear() result ({ growth, districts }), or null for today.
 *
 * Returns
 * -------
 * shown
 *     { bridge, fields: [bool], ring, spokes: [bool], suburbs: [bool] }.
 */
export function outskirtsShown(times, infra) {
  const g = infra?.growth ?? 1;
  let standing = 0;
  for (const d of infra?.districts?.values?.() ?? []) if (d.exists) standing += 1;
  const total = infra?.districts?.size ?? 0;
  const built = (t) => t === null || g >= t;
  return {
    bridge: built(times.bridge),
    fields: times.fields.map(built),
    ring: !infra || g >= 1 || (g >= times.ring && standing >= Math.min(times.ringDistricts, Math.max(1, total))),
    spokes: times.spokes.map(built),
    suburbs: times.suburbs.map(built),
  };
}

/**
 * Where the wild wood must make way for the outskirts, and when.
 *
 * Parameters
 * ----------
 * plan
 *     planOutskirts() result.
 * times
 *     outskirtsTimes() result.
 *
 * Returns
 * -------
 * clearAt
 *     (x, z) => growth at which a wild tree there is cut (0: never grows there), or null.
 */
export function outskirtsClearAt(plan, times) {
  return (x, z) => {
    if (plan.stream) {
      const across = plan.stream.side === 0 ? z : x;
      if (Math.abs(across - plan.stream.offset) < 1.8) return 0;
    }
    if (plan.ring) {
      const h = plan.ring.half;
      if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - h) < 1.9) return times.ring;
      for (let i = 0; i < plan.spokes.length; i += 1) {
        const dx = Math.cos(plan.spokes[i].angle);
        const dz = Math.sin(plan.spokes[i].angle);
        if (x * dx + z * dz > h - 1 && Math.abs(-x * dz + z * dx) < 1.7) return times.spokes[i];
      }
    }
    for (let i = 0; i < plan.fields.length; i += 1) {
      const f = plan.fields[i];
      const ox = x - f.x;
      const oz = z - f.z;
      const u = ox * Math.cos(f.rot) - oz * Math.sin(f.rot);
      const v = ox * Math.sin(f.rot) + oz * Math.cos(f.rot);
      if (Math.abs(u) < f.w / 2 + 0.6 && Math.abs(v) < f.d / 2 + 0.6) return times.fields[i];
    }
    for (let i = 0; i < plan.suburbs.length; i += 1) {
      const h = plan.suburbs[i];
      if (Math.hypot(x - h.x, z - h.z) < 1.3 * h.s) return times.suburbs[i];
    }
    return null;
  };
}

/**
 * Box geometry, vertex-coloured, transformed, without uvs.
 */
function part(geo, color, x, y, z, rotY = 0, rotX = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute("uv");
  if (rotX) g.rotateX(rotX);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  const c = new THREE.Color(color);
  const n = g.getAttribute("position").count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) data.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return g;
}

/**
 * A straight road from (ax, az) to (bx, bz) at height y: kerb, road, dashes.
 */
function roadParts(out, ax, az, bx, bz, groundAt, width = 1.7) {
  const len = Math.hypot(bx - ax, bz - az);
  if (len < 0.5) return;
  const yaw = Math.atan2(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / 6));
  for (let i = 0; i < steps; i += 1) {
    const t0 = i / steps;
    const t1 = (i + 1) / steps;
    const mx = ax + (bx - ax) * (t0 + t1) * 0.5;
    const mz = az + (bz - az) * (t0 + t1) * 0.5;
    const seg = len / steps;
    const y = groundAt(mx, mz);
    out.push(part(new THREE.BoxGeometry(width + 0.6, 0.06, seg + 0.3), KERB, mx, y + 0.03, mz, yaw));
    out.push(part(new THREE.BoxGeometry(width, 0.05, seg + 0.32), ROAD, mx, y + 0.07, mz, yaw));
    out.push(part(new THREE.BoxGeometry(0.12, 0.012, Math.min(0.9, seg * 0.4)), STRIPE, mx, y + 0.1, mz, yaw));
  }
}

/**
 * Build the outskirts mesh from a plan.
 *
 * Parameters
 * ----------
 * plan
 *     planOutskirts() result.
 * groundAt
 *     (x, z) => ground height; the city slab is near 0.
 * cityHalf
 *     Half side of the city slab (inside it the ground is flat).
 * seed
 *     Profile seed (when each part is built).
 *
 * Returns
 * -------
 * group
 *     THREE.Group named "zoning-outskirts" (empty when the plan is empty).
 *     group.userData.timeline is { applyInfra(infra, { snap }), update(dt), dispose() }:
 *     each field, house, ring road and spoke follows its own growth slot.
 */
export function buildOutskirts(plan, groundAt, cityHalf, seed = 1) {
  const group = new THREE.Group();
  group.name = "zoning-outskirts";
  const ground = (x, z) => (Math.max(Math.abs(x), Math.abs(z)) <= cityHalf ? 0 : groundAt(x, z));
  const out = [];
  const times = outskirtsTimes(plan, cityHalf, seed);
  // Growth slots: bridge, fields, ring, spokes, houses (slot 0: the stream, always there).
  let slotCount = 1;
  const slots = {
    bridge: slotCount++,
    fields: plan.fields.map(() => slotCount++),
    ring: slotCount++,
    spokes: plan.spokes.map(() => slotCount++),
    suburbs: plan.suburbs.map(() => slotCount++),
  };
  // Slots built rather than scaled in (growth-field.js setShape).
  const shapes = [];
  // Tag what is pushed from `from` on with a slot, growing up from baseY.
  const tagFrom = (from, slot, baseY) => {
    for (let i = from; i < out.length; i += 1) tagGrowth(out[i], slot, baseY);
  };

  if (plan.stream) {
    const pts = plan.stream.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i];
      const b = pts[i + 1];
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const len = Math.hypot(b.x - a.x, b.z - a.z) + 0.25;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const y = ground(mx, mz);
      if (y < -0.6) continue; // the land's own water takes over
      const from = out.length;
      out.push(part(new THREE.BoxGeometry(2.0, 0.04, len), BANK, mx, y + 0.02, mz, yaw));
      out.push(part(new THREE.BoxGeometry(1.25, 0.05, len), WATER, mx, y + 0.045, mz, yaw));
      tagFrom(from, 0, y);
    }
    // A footbridge where the stream passes the city.
    const mid = pts[Math.floor(pts.length / 2)];
    const along = plan.stream.side === 0 ? 0 : Math.PI / 2;
    out.push(part(new THREE.BoxGeometry(2.6, 0.1, 0.9), "#8b6b47", mid.x, 0.16, mid.z, along + Math.PI / 2));
    tagFrom(out.length - 1, slots.bridge, 0.1);
  }

  plan.fields.forEach((f, fi) => {
    const y = ground(f.x, f.z);
    if (y < -0.5) return;
    const from = out.length;
    const [a, b] = CROPS[f.crop % CROPS.length];
    const rows = Math.max(3, Math.round(f.d / 0.7));
    for (let r = 0; r < rows; r += 1) {
      const off = -f.d / 2 + (f.d / rows) * (r + 0.5);
      const ox = Math.sin(f.rot) * off;
      const oz = Math.cos(f.rot) * off;
      out.push(part(new THREE.BoxGeometry(f.w, r % 2 ? 0.07 : 0.12, (f.d / rows) * 0.92), r % 2 ? b : a, f.x + ox, y + 0.05, f.z + oz, f.rot));
    }
    tagFrom(from, slots.fields[fi], y);
  });

  if (plan.ring) {
    const h = plan.ring.half;
    const c = [
      [-h, -h],
      [h, -h],
      [h, h],
      [-h, h],
    ];
    let from = out.length;
    for (let i = 0; i < 4; i += 1) {
      const [ax, az] = c[i];
      const [bx, bz] = c[(i + 1) % 4];
      roadParts(out, ax, az, bx, bz, ground, 1.8);
    }
    tagFrom(from, slots.ring, 0);
    plan.spokes.forEach((s, si) => {
      from = out.length;
      const dx = Math.cos(s.angle);
      const dz = Math.sin(s.angle);
      // From the ring out through the suburbs.
      const k = h / Math.max(Math.abs(dx), Math.abs(dz));
      roadParts(out, dx * k, dz * k, dx * (cityHalf + 32), dz * (cityHalf + 32), ground, 1.5);
      tagFrom(from, slots.spokes[si], ground(dx * (cityHalf + 16), dz * (cityHalf + 16)));
      // Laid from the ring outward.
      shapes.push([slots.spokes[si], { extend: { x: dx * k, z: dz * k, dirX: dx, dirZ: dz, length: cityHalf + 32 - k + 0.5 } }]);
    });
  }

  plan.suburbs.forEach((s, hi) => {
    const y = ground(s.x, s.z);
    if (y < -0.4 || y > 4) return;
    const from = out.length;
    const w = 0.9 * s.s;
    const hgt = 0.7 * s.s;
    out.push(part(new THREE.BoxGeometry(w, hgt, w * 0.8), s.wall, s.x, y + hgt / 2, s.z, s.rot));
    out.push(part(new THREE.ConeGeometry(w * 0.72, hgt * 0.6, 4), s.roof, s.x, y + hgt + hgt * 0.3, s.z, s.rot + Math.PI / 4));
    tagFrom(from, slots.suburbs[hi], y);
    shapes.push([slots.suburbs[hi], { rise: hgt * 1.6, floor: hgt * 0.5 }]);
  });

  if (out.length === 0) return group;
  const geo = mergeGeometries(out, false);
  for (const g of out) g.dispose();
  if (!geo) return group;
  geo.computeVertexNormals();
  const field = createGrowthField(slotCount);
  for (const [slot, shape] of shapes) field.setShape(slot, shape);
  // Patched like the city roads, so it shares their shader.
  const material = field.patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.02, flatShading: true }));
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.name = "zoning-outskirts-mesh";
  group.add(mesh);
  let lastShown = null;
  group.userData.timeline = {
    applyInfra(infra, { snap = false, settle = false } = {}) {
      if (settle) field.settle();
      const shown = outskirtsShown(times, infra);
      lastShown = shown;
      field.setTarget(slots.bridge, 1, 1, shown.bridge);
      field.setTarget(slots.ring, 1, 1, shown.ring);
      slots.fields.forEach((slot, i) => field.setTarget(slot, 1, 1, shown.fields[i]));
      slots.spokes.forEach((slot, i) => field.setTarget(slot, 1, 1, shown.spokes[i]));
      slots.suburbs.forEach((slot, i) => field.setTarget(slot, 1, 1, shown.suburbs[i]));
      if (snap) field.snap();
    },
    update: (dt) => field.step(dt > 0 ? dt : 0, 3.2),
    shown: () => lastShown,
    clearAt: outskirtsClearAt(plan, times),
    dispose: () => field.dispose(),
  };
  return group;
}

/**
 * Predicate: true where trees and props should leave room for the plan's
 * stream, ring road and spoke roads.
 *
 * Parameters
 * ----------
 * plan
 *     planOutskirts() result.
 *
 * Returns
 * -------
 * blocked
 *     (x, z) => boolean.
 */
export function outskirtsClearance(plan) {
  return (x, z) => {
    if (plan.stream) {
      const across = plan.stream.side === 0 ? z : x;
      if (Math.abs(across - plan.stream.offset) < 2.4) return true;
    }
    if (plan.ring) {
      if (Math.abs(Math.max(Math.abs(x), Math.abs(z)) - plan.ring.half) < 1.9) return true;
      for (const s of plan.spokes) {
        const dx = Math.cos(s.angle);
        const dz = Math.sin(s.angle);
        if (x * dx + z * dz > plan.ring.half - 1 && Math.abs(-x * dz + z * dx) < 1.8) return true;
      }
    }
    return false;
  };
}

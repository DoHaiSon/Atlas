/**
 * Arched bridges for bridge repos: one smooth deck from pad to pad, low walls
 * on the deck's edges, two stone arch ribs underneath with posts up to the
 * deck, and piers down to the ground. The deck, walls and ribs are swept along
 * the span as single pieces, so there are no gaps or overlapping faces.
 */
import * as THREE from "three";
import { bridgeDeckY } from "./route.js";

const UP = { x: 0, y: 1, z: 0 };

/**
 * Push one quad as two triangles facing the outward direction.
 */
function quad(out, a, b, c, d, outward) {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const uz = b.z - a.z;
  const vx = c.x - a.x;
  const vy = c.y - a.y;
  const vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const flip = nx * outward.x + ny * outward.y + nz * outward.z < 0;
  const tri = flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d];
  for (const p of tri) out.push(p.x, p.y, p.z);
}

/**
 * Sweep a rectangular beam along a path.
 *
 * Parameters
 * ----------
 * path
 *     [{ x, y, z }] points along the beam's top centre line.
 * side
 *     Unit vector across the beam { x, z }.
 * halfWidth
 *     Half the beam width.
 * height
 *     Beam depth below the path.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry with flat normals.
 */
export function sweepBeam(path, side, halfWidth, height) {
  const pos = [];
  const pts = path.map((p) => ({
    lt: { x: p.x + side.x * halfWidth, y: p.y, z: p.z + side.z * halfWidth },
    rt: { x: p.x - side.x * halfWidth, y: p.y, z: p.z - side.z * halfWidth },
    lb: { x: p.x + side.x * halfWidth, y: p.y - height, z: p.z + side.z * halfWidth },
    rb: { x: p.x - side.x * halfWidth, y: p.y - height, z: p.z - side.z * halfWidth },
  }));
  const left = { x: side.x, y: 0, z: side.z };
  const right = { x: -side.x, y: 0, z: -side.z };
  const down = { x: 0, y: -1, z: 0 };
  for (let i = 0; i + 1 < pts.length; i += 1) {
    const p = pts[i];
    const q = pts[i + 1];
    quad(pos, p.lt, p.rt, q.rt, q.lt, UP);
    quad(pos, p.lb, q.lb, q.rb, p.rb, down);
    quad(pos, p.lt, q.lt, q.lb, p.lb, left);
    quad(pos, p.rt, p.rb, q.rb, q.rt, right);
  }
  if (pts.length >= 2) {
    const a = path[0];
    const b = path[path.length - 1];
    const back = { x: a.x - path[1].x, y: 0, z: a.z - path[1].z };
    const front = { x: b.x - path[path.length - 2].x, y: 0, z: b.z - path[path.length - 2].z };
    const s = pts[0];
    const e = pts[pts.length - 1];
    quad(pos, s.lt, s.lb, s.rb, s.rt, back);
    quad(pos, e.lt, e.rt, e.rb, e.lb, front);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Points along a bridge at a sideways offset, following the deck.
 *
 * Parameters
 * ----------
 * br
 *     Bridge span.
 * steps
 *     Number of intervals.
 * offset
 *     Sideways offset from the centre line.
 * lift
 *     Height above the deck top.
 * t0, t1
 *     Part of the span to cover.
 *
 * Returns
 * -------
 * path
 *     [{ x, y, z, t }].
 */
export function deckPath(br, steps, offset = 0, lift = 0, t0 = 0, t1 = 1) {
  const out = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = t0 + ((t1 - t0) * i) / steps;
    out.push({
      t,
      x: br.startX + (br.endX - br.startX) * t + br.nx * offset,
      y: bridgeDeckY(br, t) + lift,
      z: br.startZ + (br.endZ - br.startZ) * t + br.nz * offset,
    });
  }
  return out;
}

/**
 * Height of the arch rib under the deck, from the ground near each end to
 * just below the deck in the middle.
 */
export function archRibY(br, t, deckThickness = 0.24) {
  const a = 0.08;
  const u = Math.max(0, Math.min(1, (t - a) / (1 - 2 * a)));
  const crown = bridgeDeckY(br, 0.5) - deckThickness - 0.04;
  return crown * Math.sin(Math.PI * u);
}

/**
 * Add bridge geometry to a batch collector.
 *
 * Parameters
 * ----------
 * spans
 *     Bridge spans from planRoutes().
 * batch
 *     Batch collector with solid, accent, addBox, addGeo, addEdges, setSlot.
 * style
 *     Colours { bridgeDeckColor, bridgeColor, bridgeStoneColor, roadColor, stripeColor, beaconAmber }.
 */
export function populateBridges(spans, batch, style) {
  for (const br of spans ?? []) {
    batch.setSlot?.(br.growSlot ?? 0, 0);
    const steps = Math.max(12, Math.ceil(br.length * 2));
    const side = { x: br.nx, z: br.nz };
    const yaw = Math.atan2(br.dirX, br.dirZ);
    const hw = br.deckWidth * 0.5;
    const deckH = 0.24;

    // Deck slab and asphalt, one swept piece each.
    const deck = sweepBeam(deckPath(br, steps), side, hw, deckH);
    batch.addGeo(batch.solid, deck, style.bridgeDeckColor);
    batch.addEdges?.(deck, null, 40);
    deck.dispose();
    const road = sweepBeam(deckPath(br, steps, 0, 0.014), side, hw - 0.22, 0.03);
    batch.addGeo(batch.solid, road, style.roadColor);
    road.dispose();

    // Dashed centre line.
    for (let i = 1; i + 1 < steps; i += 2) {
      const dash = sweepBeam(deckPath(br, 1, 0, 0.026, i / steps, (i + 0.6) / steps), side, 0.05, 0.012);
      batch.addGeo(batch.accent, dash, style.stripeColor);
      dash.dispose();
    }

    // Low walls on both edges, resting on the deck.
    for (const s of [-1, 1]) {
      const wall = sweepBeam(deckPath(br, steps, s * (hw - 0.06), 0.3), side, 0.08, 0.32);
      batch.addGeo(batch.solid, wall, style.bridgeColor);
      batch.addEdges?.(wall, null, 40);
      wall.dispose();
    }

    // Arch ribs under the deck, with posts up to it.
    const ribSteps = Math.max(10, Math.ceil(br.length * 1.6));
    for (const s of [-1, 1]) {
      const off = s * (hw - 0.22);
      const rib = [];
      for (let i = 0; i <= ribSteps; i += 1) {
        const t = 0.08 + (0.84 * i) / ribSteps;
        rib.push({
          x: br.startX + (br.endX - br.startX) * t + br.nx * off,
          y: archRibY(br, t, deckH),
          z: br.startZ + (br.endZ - br.startZ) * t + br.nz * off,
        });
      }
      const ribGeo = sweepBeam(rib, side, 0.13, 0.22);
      batch.addGeo(batch.solid, ribGeo, style.bridgeStoneColor);
      ribGeo.dispose();

      const posts = Math.max(2, Math.floor(br.length / 1.4));
      for (let k = 1; k < posts; k += 1) {
        const t = 0.08 + (0.84 * k) / posts;
        const bottom = archRibY(br, t, deckH) - 0.04;
        const top = bridgeDeckY(br, t) - deckH + 0.02;
        const h = top - bottom;
        if (h < 0.12) continue;
        const px = br.startX + (br.endX - br.startX) * t + br.nx * off;
        const pz = br.startZ + (br.endZ - br.startZ) * t + br.nz * off;
        batch.addBox(batch.solid, 0.12, h, 0.12, px, bottom + h * 0.5, pz, style.bridgeStoneColor, 0, yaw, 0);
      }
    }

    // Abutments at the pad edges and lamp posts at the four corners.
    for (const t of [0, 1]) {
      const ex = br.startX + (br.endX - br.startX) * t;
      const ez = br.startZ + (br.endZ - br.startZ) * t;
      const top = bridgeDeckY(br, t) - deckH + 0.01;
      const inward = t === 0 ? 0.25 : -0.25;
      batch.addBox(batch.solid, br.deckWidth + 0.1, Math.max(0.1, top), 0.5, ex + br.dirX * inward, Math.max(0.1, top) * 0.5, ez + br.dirZ * inward, style.bridgeStoneColor, 0, yaw, 0, true);
      for (const s of [-1, 1]) {
        const px = ex + br.nx * s * (hw - 0.08) + br.dirX * inward * 0.8;
        const pz = ez + br.nz * s * (hw - 0.08) + br.dirZ * inward * 0.8;
        const y0 = bridgeDeckY(br, t);
        batch.addBox(batch.solid, 0.22, 0.62, 0.22, px, y0 + 0.31, pz, style.bridgeStoneColor, 0, yaw, 0, true);
        batch.addBox(batch.accent, 0.14, 0.14, 0.14, px, y0 + 0.69, pz, style.beaconAmber, 0, yaw, 0);
      }
    }
  }
}

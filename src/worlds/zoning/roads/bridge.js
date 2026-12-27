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

const CYL_UP = new THREE.Vector3(0, 1, 0);
const CYL_DIR = new THREE.Vector3();
const CYL_MID = new THREE.Vector3();
const CYL_QUAT = new THREE.Quaternion();
const CYL_SCALE = new THREE.Vector3(1, 1, 1);
const CYL_MAT4 = new THREE.Matrix4();

/**
 * Add a straight cylindrical member between two 3D points, used for stay
 * cables and slender steel bracing.
 *
 * Parameters
 * ----------
 * batch
 *     Batch collector exposing addGeo.
 * target
 *     Target batch geometry array.
 * a, b
 *     Endpoint coordinates { x, y, z }.
 * radius
 *     Cylinder radius.
 * color
 *     Hex color string.
 * radialSegments
 *     Number of faceted sides around the member.
 */
function addSegmentBeam(batch, target, a, b, radius, color, radialSegments = 5) {
  CYL_DIR.set(b.x - a.x, b.y - a.y, b.z - a.z);
  const len = CYL_DIR.length();
  if (len < 0.05) return;
  CYL_DIR.multiplyScalar(1 / len);
  CYL_MID.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, (a.z + b.z) * 0.5);
  CYL_QUAT.setFromUnitVectors(CYL_UP, CYL_DIR);
  CYL_MAT4.compose(CYL_MID, CYL_QUAT, CYL_SCALE);
  const geo = new THREE.CylinderGeometry(radius, radius, len, radialSegments);
  batch.addGeo(target, geo, color, CYL_MAT4);
  geo.dispose();
}

/**
 * Add bridge geometry to a batch collector. Includes concrete/steel arch ribs
 * with cross-bracing and spandrel posts beneath the deck, stepped stone
 * abutment piers at both ends, dark charcoal asphalt roadway with center and
 * edge striping, raised pedestrian sidewalks, sleek side guardrails, and
 * cable-stayed pylons on longer spans.
 *
 * Parameters
 * ----------
 * spans
 *     Bridge spans from planRoutes().
 * batch
 *     Batch collector with solid, accent, addBox, addGeo, addEdges, setSlot.
 * style
 *     Colours { bridgeDeckColor, bridgeColor, bridgeStoneColor, roadColor, sidewalkColor, stripeColor, beaconAmber }.
 */
export function populateBridges(spans, batch, style) {
  const sidewalkColor = style.sidewalkColor ?? style.bridgeDeckColor;
  const railColor = style.roofDarkColor ?? "#3c4450";
  const steelColor = style.bridgeDeckColor ?? "#4a5361";
  const cableColor = "#d2dae4";

  for (const br of spans ?? []) {
    batch.setSlot?.(br.growSlot ?? 0, 0);
    const steps = Math.max(12, Math.ceil(br.length * 2));
    const side = { x: br.nx, z: br.nz };
    const yaw = Math.atan2(br.dirX, br.dirZ);
    const hw = br.deckWidth * 0.5;
    const deckH = 0.24;
    const sidewalkW = Math.min(0.32, Math.max(0.22, hw * 0.26));
    const roadHw = Math.max(0.36, hw - sidewalkW - 0.08);

    // Structural deck slab and dark asphalt roadway.
    const deck = sweepBeam(deckPath(br, steps), side, hw, deckH);
    batch.addGeo(batch.solid, deck, steelColor);
    batch.addEdges?.(deck, null, 40);
    deck.dispose();

    const road = sweepBeam(deckPath(br, steps, 0, 0.014), side, roadHw, 0.03);
    batch.addGeo(batch.solid, road, style.roadColor);
    road.dispose();

    // Raised pedestrian sidewalks and crisp edge stripes on both sides.
    for (const s of [-1, 1]) {
      const swOff = s * (roadHw + sidewalkW * 0.5);
      const sw = sweepBeam(deckPath(br, steps, swOff, 0.052), side, sidewalkW * 0.5, 0.068);
      batch.addGeo(batch.solid, sw, sidewalkColor);
      sw.dispose();

      const edgeLine = sweepBeam(deckPath(br, steps, s * (roadHw - 0.04), 0.022), side, 0.024, 0.009);
      batch.addGeo(batch.accent, edgeLine, style.stripeColor);
      edgeLine.dispose();
    }

    // Crisp dashed center line along the asphalt.
    for (let i = 1; i + 1 < steps; i += 2) {
      const dash = sweepBeam(deckPath(br, 1, 0, 0.024, i / steps, (i + 0.6) / steps), side, 0.048, 0.011);
      batch.addGeo(batch.accent, dash, style.stripeColor);
      dash.dispose();
    }

    // Sleek side guardrails: low concrete curb, mid steel rail, top handrail, and stanchions.
    const stanchionCount = Math.max(4, Math.floor(br.length / 1.2));
    for (const s of [-1, 1]) {
      const railOff = s * (hw - 0.06);
      const curb = sweepBeam(deckPath(br, steps, railOff, 0.1), side, 0.072, 0.11);
      batch.addGeo(batch.solid, curb, style.bridgeStoneColor);
      curb.dispose();

      const midRail = sweepBeam(deckPath(br, steps, railOff, 0.24), side, 0.026, 0.024);
      batch.addGeo(batch.solid, midRail, railColor);
      midRail.dispose();

      const topRail = sweepBeam(deckPath(br, steps, railOff, 0.38), side, 0.042, 0.038);
      batch.addGeo(batch.solid, topRail, style.bridgeColor);
      batch.addEdges?.(topRail, null, 40);
      topRail.dispose();

      for (let i = 0; i <= stanchionCount; i += 1) {
        const t = i / stanchionCount;
        const px = br.startX + (br.endX - br.startX) * t + br.nx * railOff;
        const pz = br.startZ + (br.endZ - br.startZ) * t + br.nz * railOff;
        const y0 = bridgeDeckY(br, t) + 0.08;
        batch.addBox(batch.solid, 0.055, 0.3, 0.055, px, y0 + 0.15, pz, railColor, 0, yaw, 0);
      }
    }

    // Arch ribs beneath the deck, spandrel posts, and horizontal cross-bracing.
    const ribSteps = Math.max(10, Math.ceil(br.length * 1.6));
    const ribOff = hw - 0.22;
    for (const s of [-1, 1]) {
      const off = s * ribOff;
      const rib = [];
      for (let i = 0; i <= ribSteps; i += 1) {
        const t = 0.08 + (0.84 * i) / ribSteps;
        rib.push({
          x: br.startX + (br.endX - br.startX) * t + br.nx * off,
          y: archRibY(br, t, deckH),
          z: br.startZ + (br.endZ - br.startZ) * t + br.nz * off,
        });
      }
      const ribGeo = sweepBeam(rib, side, 0.14, 0.24);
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
        batch.addBox(batch.solid, 0.12, h, 0.12, px, bottom + h * 0.5, pz, steelColor, 0, yaw, 0);
      }
    }

    // Cross-bracing tie beams connecting the two arch ribs underneath.
    const braceCount = Math.max(2, Math.floor(br.length / 2.8));
    for (let k = 1; k < braceCount; k += 1) {
      const t = 0.12 + (0.76 * k) / braceCount;
      const by = archRibY(br, t, deckH) - 0.1;
      if (by < 0.15) continue;
      const bx = br.startX + (br.endX - br.startX) * t;
      const bz = br.startZ + (br.endZ - br.startZ) * t;
      batch.addBox(batch.solid, ribOff * 2, 0.1, 0.1, bx, by, bz, steelColor, 0, yaw, 0);
    }

    // Architectural cable-stayed pylons on longer spans.
    if (br.length >= 9) {
      const pylonTs = br.length >= 16 ? [0.28, 0.72] : [0.5];
      const pylonH = Math.min(4.6, Math.max(2.6, br.length * 0.26));
      const stayOffsets = br.length >= 16 ? [0.06, 0.12, 0.18, 0.24] : [0.1, 0.2, 0.3, 0.4];

      for (const pt of pylonTs) {
        const cx = br.startX + (br.endX - br.startX) * pt;
        const cz = br.startZ + (br.endZ - br.startZ) * pt;
        const deckY = bridgeDeckY(br, pt);
        const legOff = hw + 0.08;

        for (const s of [-1, 1]) {
          const px = cx + br.nx * s * legOff;
          const pz = cz + br.nz * s * legOff;
          // Grounded pier leg from below deck up to the pylon saddle.
          batch.addBox(batch.solid, 0.24, Math.max(0.2, deckY + 0.1), 0.38, px, Math.max(0.2, deckY + 0.1) * 0.5, pz, style.bridgeStoneColor, 0, yaw, 0);
          batch.addBox(batch.solid, 0.22, pylonH * 0.58, 0.3, px, deckY + pylonH * 0.29, pz, style.bridgeStoneColor, 0, yaw, 0, true);
          batch.addBox(batch.solid, 0.16, pylonH * 0.46, 0.22, px, deckY + pylonH * 0.79, pz, steelColor, 0, yaw, 0, true);
          batch.addBox(batch.accent, 0.12, 0.12, 0.12, px, deckY + pylonH + 0.08, pz, style.beaconAmber, 0, yaw, 0);

          // Stay cables fanning down from upper saddles to deck anchor blocks.
          for (const sideDir of [-1, 1]) {
            stayOffsets.forEach((spanDelta, idx) => {
              const at = Math.max(0.05, Math.min(0.95, pt + sideDir * spanDelta));
              if (Math.abs(at - pt) < 0.04) return;
              const anchorX = br.startX + (br.endX - br.startX) * at + br.nx * s * (hw - 0.06);
              const anchorZ = br.startZ + (br.endZ - br.startZ) * at + br.nz * s * (hw - 0.06);
              const anchorY = bridgeDeckY(br, at) + 0.14;
              const saddleY = deckY + pylonH * (0.64 + (idx / Math.max(1, stayOffsets.length - 1)) * 0.3);
              addSegmentBeam(
                batch,
                batch.solid,
                { x: px, y: saddleY, z: pz },
                { x: anchorX, y: anchorY, z: anchorZ },
                0.022,
                cableColor,
                4,
              );
            });
          }
        }

        // Overhead steel portal crossbeams linking the twin pylon legs.
        batch.addBox(batch.solid, legOff * 2 + 0.12, 0.22, 0.24, cx, deckY + pylonH * 0.74, cz, steelColor, 0, yaw, 0);
        batch.addBox(batch.solid, legOff * 2 + 0.08, 0.16, 0.18, cx, deckY + pylonH * 0.96, cz, style.bridgeColor, 0, yaw, 0);
      }
    }

    // Stepped stone abutment piers and corner lamp posts at both pad edges.
    for (const t of [0, 1]) {
      const ex = br.startX + (br.endX - br.startX) * t;
      const ez = br.startZ + (br.endZ - br.startZ) * t;
      const top = Math.max(0.14, bridgeDeckY(br, t) - deckH + 0.02);
      const inward = t === 0 ? 0.28 : -0.28;
      const ax = ex + br.dirX * inward;
      const az = ez + br.dirZ * inward;
      batch.addBox(batch.solid, br.deckWidth + 0.32, Math.max(0.1, top * 0.55), 0.78, ax, Math.max(0.1, top * 0.55) * 0.5, az, style.bridgeStoneColor, 0, yaw, 0, true);
      batch.addBox(batch.solid, br.deckWidth + 0.16, top, 0.56, ax, top * 0.5, az, style.bridgeStoneColor, 0, yaw, 0, true);

      for (const s of [-1, 1]) {
        const px = ex + br.nx * s * (hw - 0.07) + br.dirX * inward * 0.75;
        const pz = ez + br.nz * s * (hw - 0.07) + br.dirZ * inward * 0.75;
        const y0 = bridgeDeckY(br, t);
        batch.addBox(batch.solid, 0.26, 0.44, 0.26, px, y0 + 0.22, pz, style.bridgeStoneColor, 0, yaw, 0, true);
        batch.addBox(batch.solid, 0.08, 0.42, 0.08, px, y0 + 0.65, pz, railColor, 0, yaw, 0);
        batch.addBox(batch.accent, 0.15, 0.15, 0.15, px, y0 + 0.9, pz, style.beaconAmber, 0, yaw, 0);
      }
    }
  }
}

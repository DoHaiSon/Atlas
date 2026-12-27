/**
 * Cable-stayed sea bridges and luminous cross-island relation arcs for the
 * zoning metropolis harbor.
 *
 * Bridges connect islands via a minimum spanning tree plus one or two scenic
 * cross-bay chord spans when three or more islands exist. All static geometry
 * is merged into three meshes for minimal draw calls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const DECK_BASE_Y = 0.56;
const WATER_FLOOR_Y = -1.8;
const INLAND_ANCHOR = 0.85;
const DECK_HALF_WIDTH = 1.15;
const ROAD_HALF_WIDTH = 0.78;
const WALKWAY_WIDTH = 0.37;
const DECK_THICKNESS = 0.32;
const ARC_SEGMENTS = 28;
const MAX_CHORD_BRIDGES = 2;

const COLOR_ASPHALT = 0x2b313a;
const COLOR_SOFFIT = 0x525d6c;
const COLOR_WALKWAY = 0xd6dbe1;
const COLOR_STRIPE = 0xf1f5f9;
const COLOR_STONE = 0xb9b4a8;
const COLOR_STONE_DARK = 0x949087;
const COLOR_PYLON = 0xf0f3f7;
const COLOR_STEEL = 0x94a3b8;
const COLOR_CABLE = 0xdce4ee;
const COLOR_LAMP_GLOBE = 0xfff3d6;
const COLOR_LAMP_EMISSIVE = 0xffb347;

/**
 * Clamp a numeric value into an inclusive range.
 *
 * Parameters
 * ----------
 * value
 *     Input number.
 * min
 *     Lower bound.
 * max
 *     Upper bound.
 *
 * Returns
 * -------
 * clamped
 *     Value bounded to [min, max].
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Extract normalized island descriptors from a metropolis layout object.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout containing an islands array.
 *
 * Returns
 * -------
 * islands
 *     Array of objects with id, x, z and radius properties.
 */
function readIslands(layout) {
  const raw = Array.isArray(layout?.islands) ? layout.islands : [];
  const out = [];
  for (let i = 0; i < raw.length; i += 1) {
    const isl = raw[i];
    if (!isl) continue;
    const x = Number.isFinite(isl.cx) ? isl.cx : Number.isFinite(isl.x) ? isl.x : 0;
    const z = Number.isFinite(isl.cz) ? isl.cz : Number.isFinite(isl.z) ? isl.z : 0;
    const radius = Number.isFinite(isl.radius)
      ? isl.radius
      : Number.isFinite(isl.r)
        ? isl.r
        : 6;
    out.push({ id: isl.id ?? i, x, z, radius: Math.max(1.5, radius) });
  }
  return out;
}

/**
 * Convert a geometry to non-indexed form with matching position, normal and
 * vertex color attributes so it can be merged safely.
 *
 * Parameters
 * ----------
 * source
 *     Input BufferGeometry.
 * hexColor
 *     Hex color integer applied uniformly to all vertices.
 *
 * Returns
 * -------
 * geometry
 *     Normalized non-indexed BufferGeometry ready for mergeGeometries.
 */
function paintAndNormalize(source, hexColor) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  for (const key of Object.keys(geo.attributes)) {
    if (key !== "position" && key !== "normal") geo.deleteAttribute(key);
  }
  const count = geo.getAttribute("position").count;
  const color = new THREE.Color(hexColor);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geo;
}

/**
 * Create a colored box geometry transformed in world space.
 *
 * Parameters
 * ----------
 * width
 *     Box size along local X.
 * height
 *     Box size along local Y.
 * depth
 *     Box size along local Z.
 * hexColor
 *     Hex color integer.
 * position
 *     Optional center Vector3.
 * rotation
 *     Optional Euler rotation.
 *
 * Returns
 * -------
 * geometry
 *     Normalized vertex-colored BoxGeometry.
 */
function makeBox(width, height, depth, hexColor, position, rotation) {
  const box = new THREE.BoxGeometry(width, height, depth);
  if (rotation) {
    const q = new THREE.Quaternion().setFromEuler(rotation);
    const m = new THREE.Matrix4().compose(position ?? new THREE.Vector3(), q, new THREE.Vector3(1, 1, 1));
    box.applyMatrix4(m);
  } else if (position) {
    box.translate(position.x, position.y, position.z);
  }
  return paintAndNormalize(box, hexColor);
}

/**
 * Create a tapered cylinder or rod connecting two 3D endpoints.
 *
 * Parameters
 * ----------
 * start
 *     First endpoint Vector3.
 * end
 *     Second endpoint Vector3.
 * radiusStart
 *     Radius at start endpoint.
 * radiusEnd
 *     Radius at end endpoint.
 * radialSegments
 *     Number of radial facets.
 * hexColor
 *     Hex color integer.
 *
 * Returns
 * -------
 * geometry
 *     Normalized vertex-colored cylinder geometry between start and end.
 */
function makeRod(start, end, radiusStart, radiusEnd, radialSegments, hexColor) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const length = dir.length();
  if (length < 1e-4) return null;
  const cyl = new THREE.CylinderGeometry(radiusEnd, radiusStart, length, radialSegments, 1);
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  cyl.applyMatrix4(mat);
  return paintAndNormalize(cyl, hexColor);
}

/**
 * Push a single quad facing roughly outward into a flat vertex array.
 *
 * Parameters
 * ----------
 * out
 *     Target coordinate array.
 * a
 *     First corner point.
 * b
 *     Second corner point.
 * c
 *     Third corner point.
 * d
 *     Fourth corner point.
 * outward
 *     Reference outward normal vector.
 *
 * Returns
 * -------
 * void
 */
function pushQuad(out, a, b, c, d, outward) {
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
 * Sweep a rectangular strip along a sampled centerline path.
 *
 * Parameters
 * ----------
 * points
 *     Array of Vector3 centerline points.
 * side
 *     Unit horizontal vector perpendicular to bridge axis.
 * offset
 *     Signed lateral offset from centerline.
 * halfWidth
 *     Half width of the strip.
 * yOffset
 *     Vertical offset added to each point's top surface.
 * thickness
 *     Depth below the top surface.
 * hexColor
 *     Hex color integer.
 *
 * Returns
 * -------
 * geometry
 *     Normalized vertex-colored swept strip geometry.
 */
function sweepStrip(points, side, offset, halfWidth, yOffset, thickness, hexColor) {
  const pos = [];
  const up = { x: 0, y: 1, z: 0 };
  const down = { x: 0, y: -1, z: 0 };
  const left = { x: side.x, y: 0, z: side.z };
  const right = { x: -side.x, y: 0, z: -side.z };
  const rings = points.map((p) => {
    const cx = p.x + side.x * offset;
    const cz = p.z + side.z * offset;
    const ty = p.y + yOffset;
    const by = ty - thickness;
    return {
      lt: { x: cx + side.x * halfWidth, y: ty, z: cz + side.z * halfWidth },
      rt: { x: cx - side.x * halfWidth, y: ty, z: cz - side.z * halfWidth },
      lb: { x: cx + side.x * halfWidth, y: by, z: cz + side.z * halfWidth },
      rb: { x: cx - side.x * halfWidth, y: by, z: cz - side.z * halfWidth },
    };
  });
  for (let i = 0; i + 1 < rings.length; i += 1) {
    const a = rings[i];
    const b = rings[i + 1];
    pushQuad(pos, a.lt, a.rt, b.rt, b.lt, up);
    pushQuad(pos, a.lb, b.lb, b.rb, a.rb, down);
    pushQuad(pos, a.lt, b.lt, b.lb, a.lb, left);
    pushQuad(pos, a.rt, a.rb, b.rb, b.rt, right);
  }
  if (rings.length >= 2) {
    const f = rings[0];
    const l = rings[rings.length - 1];
    const back = { x: points[0].x - points[1].x, y: 0, z: points[0].z - points[1].z };
    const front = {
      x: points[points.length - 1].x - points[points.length - 2].x,
      y: 0,
      z: points[points.length - 1].z - points[points.length - 2].z,
    };
    pushQuad(pos, f.lt, f.lb, f.rb, f.rt, back);
    pushQuad(pos, l.lt, l.rt, l.rb, l.lb, front);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return paintAndNormalize(geo, hexColor);
}

/**
 * Compute horizontal shoreline gap between two islands.
 *
 * Parameters
 * ----------
 * a
 *     First island descriptor.
 * b
 *     Second island descriptor.
 *
 * Returns
 * -------
 * gap
 *     Distance between shorelines in world units.
 */
function shorelineGap(a, b) {
  return Math.hypot(b.x - a.x, b.z - a.z) - a.radius - b.radius;
}

/**
 * Check whether the straight water span between two islands stays clear of
 * every other island's interior.
 *
 * Parameters
 * ----------
 * a
 *     First island descriptor.
 * b
 *     Second island descriptor.
 * islands
 *     All island descriptors.
 *
 * Returns
 * -------
 * clear
 *     True if the span does not cut through a third island.
 */
function isSpanClear(a, b, islands) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-4) return false;
  for (const other of islands) {
    if (other.id === a.id || other.id === b.id) continue;
    const t = clamp(((other.x - a.x) * dx + (other.z - a.z) * dz) / lenSq, 0, 1);
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const dist = Math.hypot(other.x - px, other.z - pz);
    if (dist < other.radius + 1.2) return false;
  }
  return true;
}

/**
 * Select bridge pairs using a minimum spanning tree plus one or two scenic
 * cross-bay chord bridges when three or more islands exist.
 *
 * Parameters
 * ----------
 * islands
 *     Normalized island descriptors.
 *
 * Returns
 * -------
 * pairs
 *     Array of [islandA, islandB] pairs.
 */
function selectBridgePairs(islands) {
  const n = islands.length;
  if (n < 2) return [];

  const inTree = new Set([0]);
  const usedKeys = new Set();
  const pairs = [];

  const edgeKey = (i, j) => (i < j ? `${i}:${j}` : `${j}:${i}`);

  while (inTree.size < n) {
    let bestI = -1;
    let bestJ = -1;
    let bestCost = Infinity;
    for (const i of inTree) {
      for (let j = 0; j < n; j += 1) {
        if (inTree.has(j)) continue;
        const gap = shorelineGap(islands[i], islands[j]);
        const penalty = isSpanClear(islands[i], islands[j], islands) ? 0 : 120;
        const cost = Math.max(0.1, gap) + penalty;
        if (cost < bestCost) {
          bestCost = cost;
          bestI = i;
          bestJ = j;
        }
      }
    }
    if (bestI < 0 || bestJ < 0) break;
    inTree.add(bestJ);
    usedKeys.add(edgeKey(bestI, bestJ));
    pairs.push([islands[bestI], islands[bestJ]]);
  }

  if (n >= 3) {
    const candidates = [];
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const key = edgeKey(i, j);
        if (usedKeys.has(key)) continue;
        if (!isSpanClear(islands[i], islands[j], islands)) continue;
        const gap = shorelineGap(islands[i], islands[j]);
        if (gap < 1.0) continue;
        candidates.push({ i, j, gap });
      }
    }
    candidates.sort((a, b) => a.gap - b.gap);
    const maxChords = n >= 4 ? MAX_CHORD_BRIDGES : 1;
    for (let k = 0; k < Math.min(maxChords, candidates.length); k += 1) {
      const c = candidates[k];
      pairs.push([islands[c.i], islands[c.j]]);
    }
  }

  return pairs;
}

/**
 * Append one complete cable-stayed bridge span into the shared geometry buckets.
 *
 * Parameters
 * ----------
 * islandA
 *     Starting island descriptor.
 * islandB
 *     Ending island descriptor.
 * buckets
 *     Object with concrete, steel and lamps arrays of BufferGeometry.
 *
 * Returns
 * -------
 * entry
 *     Bridge path entry containing curve and length, or null if degenerate.
 */
function buildBridgeSpan(islandA, islandB, buckets) {
  const axis = new THREE.Vector3(islandB.x - islandA.x, 0, islandB.z - islandA.z);
  const centerDist = axis.length();
  if (centerDist < 1e-3) return null;
  axis.divideScalar(centerDist);
  const side = new THREE.Vector3(-axis.z, 0, axis.x);
  const yaw = Math.atan2(axis.x, axis.z);

  const fromR = Math.max(0.5, islandA.radius - INLAND_ANCHOR);
  const toR = Math.max(0.5, islandB.radius - INLAND_ANCHOR);
  const fromEdge = new THREE.Vector3(islandA.x + axis.x * fromR, DECK_BASE_Y, islandA.z + axis.z * fromR);
  const toEdge = new THREE.Vector3(islandB.x - axis.x * toR, DECK_BASE_Y, islandB.z - axis.z * toR);

  const span = Math.hypot(toEdge.x - fromEdge.x, toEdge.z - fromEdge.z);
  if (span < 2.0) return null;

  const archHeight = clamp(span * 0.14, 1.8, 4.4);
  const points = [];
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const t = i / ARC_SEGMENTS;
    const x = fromEdge.x + (toEdge.x - fromEdge.x) * t;
    const z = fromEdge.z + (toEdge.z - fromEdge.z) * t;
    const y = DECK_BASE_Y + 4 * archHeight * t * (1 - t);
    points.push(new THREE.Vector3(x, y, z));
  }

  const curve = new THREE.CatmullRomCurve3(points);
  const length = curve.getLength();

  // Structural soffit girder, asphalt roadway, raised walkways
  buckets.concrete.push(sweepStrip(points, side, 0, DECK_HALF_WIDTH, -0.02, DECK_THICKNESS, COLOR_SOFFIT));
  buckets.concrete.push(sweepStrip(points, side, 0, ROAD_HALF_WIDTH, 0.04, 0.06, COLOR_ASPHALT));
  const walkOffset = ROAD_HALF_WIDTH + WALKWAY_WIDTH * 0.5;
  buckets.concrete.push(sweepStrip(points, side, walkOffset, WALKWAY_WIDTH * 0.5, 0.14, 0.16, COLOR_WALKWAY));
  buckets.concrete.push(sweepStrip(points, side, -walkOffset, WALKWAY_WIDTH * 0.5, 0.14, 0.16, COLOR_WALKWAY));

  // White dashed centerline markings following the deck slope
  const dashCount = Math.max(4, Math.floor(span / 1.45));
  for (let i = 0; i < dashCount; i += 1) {
    const t0 = (i + 0.18) / dashCount;
    const t1 = (i + 0.72) / dashCount;
    const p0 = curve.getPointAt(t0);
    const p1 = curve.getPointAt(t1);
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    mid.y += 0.055;
    const segDir = new THREE.Vector3().subVectors(p1, p0);
    const segLen = segDir.length();
    const pitch = -Math.asin(clamp(segDir.y / Math.max(1e-4, segLen), -0.95, 0.95));
    buckets.concrete.push(
      makeBox(0.09, 0.025, segLen, COLOR_STRIPE, mid, new THREE.Euler(pitch, yaw, 0, "YXZ"))
    );
  }

  // Sleek side guardrails and vertical railing posts
  const railOffset = DECK_HALF_WIDTH - 0.05;
  buckets.steel.push(sweepStrip(points, side, railOffset, 0.032, 0.42, 0.05, COLOR_STEEL));
  buckets.steel.push(sweepStrip(points, side, -railOffset, 0.032, 0.42, 0.05, COLOR_STEEL));
  const postStep = Math.max(1, Math.round(ARC_SEGMENTS / clamp(Math.round(span / 2.2), 6, 16)));
  for (let i = 0; i <= ARC_SEGMENTS; i += postStep) {
    const p = points[i];
    for (const sign of [-1, 1]) {
      const px = p.x + side.x * railOffset * sign;
      const pz = p.z + side.z * railOffset * sign;
      buckets.steel.push(
        makeBox(0.045, 0.3, 0.045, COLOR_STEEL, new THREE.Vector3(px, p.y + 0.27, pz), new THREE.Euler(0, yaw, 0))
      );
    }
  }

  // Stone shore abutment piers anchoring both ends into the quay walls
  for (const edge of [fromEdge, toEdge]) {
    const pierHeight = DECK_BASE_Y - WATER_FLOOR_Y + 0.1;
    const pierPos = new THREE.Vector3(edge.x, WATER_FLOOR_Y + pierHeight * 0.5, edge.z);
    buckets.concrete.push(
      makeBox(DECK_HALF_WIDTH * 2.42, pierHeight, 1.35, COLOR_STONE, pierPos, new THREE.Euler(0, yaw, 0))
    );
    const capPos = new THREE.Vector3(edge.x, DECK_BASE_Y + 0.04, edge.z);
    buckets.concrete.push(
      makeBox(DECK_HALF_WIDTH * 2.6, 0.22, 1.56, COLOR_STONE_DARK, capPos, new THREE.Euler(0, yaw, 0))
    );
  }

  // Twin tapered white-concrete A-frame pylons (or single central pylon on short spans)
  const pylonTs = span >= 10.5 ? [0.28, 0.72] : [0.5];
  const pylonHeight = clamp(span * 0.34, 4.6, 9.2);
  const footSpread = DECK_HALF_WIDTH + 0.42;
  const cableSpanHalf = span >= 10.5 ? 0.22 : 0.4;
  const cablesPerSide = span >= 10.5 ? 4 : 5;

  for (const pt of pylonTs) {
    const deckPt = curve.getPointAt(pt);
    const apexY = deckPt.y + pylonHeight;
    const apex = new THREE.Vector3(deckPt.x, apexY, deckPt.z);

    // Concrete foundation plinth rising from harbor floor to support legs
    const plinthH = Math.max(1.2, deckPt.y - WATER_FLOOR_Y - 0.18);
    buckets.concrete.push(
      makeBox(
        DECK_HALF_WIDTH * 2.9,
        plinthH,
        0.96,
        COLOR_STONE,
        new THREE.Vector3(deckPt.x, WATER_FLOOR_Y + plinthH * 0.5, deckPt.z),
        new THREE.Euler(0, yaw, 0)
      )
    );

    // Crossbeam beneath the deck linking pylon legs
    buckets.concrete.push(
      makeBox(
        footSpread * 2.25,
        0.34,
        0.52,
        COLOR_PYLON,
        new THREE.Vector3(deckPt.x, deckPt.y - 0.24, deckPt.z),
        new THREE.Euler(0, yaw, 0)
      )
    );

    // Tapered A-frame legs
    for (const sign of [-1, 1]) {
      const foot = new THREE.Vector3(
        deckPt.x + side.x * footSpread * sign,
        WATER_FLOOR_Y + 0.2,
        deckPt.z + side.z * footSpread * sign
      );
      const top = new THREE.Vector3(
        deckPt.x + side.x * 0.14 * sign,
        apexY,
        deckPt.z + side.z * 0.14 * sign
      );
      const leg = makeRod(foot, top, 0.28, 0.15, 6, COLOR_PYLON);
      if (leg) buckets.concrete.push(leg);
    }

    // Upper portal crossbeam and apex saddle cap
    const portalY = deckPt.y + pylonHeight * 0.62;
    const portalHalf = THREE.MathUtils.lerp(footSpread, 0.14, 0.62) + 0.1;
    buckets.concrete.push(
      makeBox(portalHalf * 2.0, 0.26, 0.3, COLOR_PYLON, new THREE.Vector3(deckPt.x, portalY, deckPt.z), new THREE.Euler(0, yaw, 0))
    );
    buckets.concrete.push(
      makeBox(0.56, 0.34, 0.48, COLOR_PYLON, apex, new THREE.Euler(0, yaw, 0))
    );

    // Fanning steel stay cables connecting pylon upper zone to deck edges
    for (const dirSign of [-1, 1]) {
      for (let c = 1; c <= cablesPerSide; c += 1) {
        const frac = c / cablesPerSide;
        const anchorT = clamp(pt + dirSign * cableSpanHalf * frac, 0.05, 0.95);
        const anchorPt = curve.getPointAt(anchorT);
        const pylonAnchorY = THREE.MathUtils.lerp(deckPt.y + pylonHeight * 0.72, apexY - 0.18, 1 - frac * 0.55);
        for (const sideSign of [-1, 1]) {
          const upper = new THREE.Vector3(
            deckPt.x + side.x * 0.18 * sideSign,
            pylonAnchorY,
            deckPt.z + side.z * 0.18 * sideSign
          );
          const lower = new THREE.Vector3(
            anchorPt.x + side.x * railOffset * sideSign,
            anchorPt.y + 0.16,
            anchorPt.z + side.z * railOffset * sideSign
          );
          const cable = makeRod(upper, lower, 0.026, 0.026, 4, COLOR_CABLE);
          if (cable) buckets.steel.push(cable);
        }
      }
    }
  }

  // Warm deck lamp globes on slim posts along both walkway edges
  const lampCount = clamp(Math.floor(span / 4.2), 3, 8);
  for (let i = 1; i < lampCount; i += 1) {
    const t = i / lampCount;
    const p = curve.getPointAt(t);
    for (const sign of [-1, 1]) {
      const lx = p.x + side.x * railOffset * sign;
      const lz = p.z + side.z * railOffset * sign;
      const base = new THREE.Vector3(lx, p.y + 0.36, lz);
      const top = new THREE.Vector3(lx, p.y + 1.05, lz);
      const stem = makeRod(base, top, 0.024, 0.02, 5, COLOR_STEEL);
      if (stem) buckets.steel.push(stem);
      const globe = new THREE.SphereGeometry(0.11, 8, 6);
      globe.translate(lx, p.y + 1.12, lz);
      buckets.lamps.push(paintAndNormalize(globe, COLOR_LAMP_GLOBE));
    }
  }

  return { curve, length };
}

/**
 * Look up a lot record by repository name from a Map or plain object.
 *
 * Parameters
 * ----------
 * lotByName
 *     Map or object mapping repo name to lot record.
 * name
 *     Repository name to look up.
 *
 * Returns
 * -------
 * lot
 *     Matching lot record, or null if not found.
 */
function lookupLot(lotByName, name) {
  if (!lotByName || !name) return null;
  if (lotByName instanceof Map) return lotByName.get(name) ?? null;
  return lotByName[name] ?? null;
}

/**
 * Compute the 3D anchor point above a lot's building footprint.
 *
 * Parameters
 * ----------
 * lot
 *     Lot record with coordinate and optional height properties.
 *
 * Returns
 * -------
 * point
 *     Vector3 positioned slightly above the lot roof or center.
 */
function lotAnchor(lot) {
  const pos = lot.position ?? lot;
  const x = Number.isFinite(pos.x) ? pos.x : Number.isFinite(lot.cx) ? lot.cx : 0;
  const z = Number.isFinite(pos.z) ? pos.z : Number.isFinite(lot.cz) ? lot.cz : 0;
  const baseY = Number.isFinite(lot.topY)
    ? lot.topY
    : (Number.isFinite(pos.y) ? pos.y : DECK_BASE_Y) + (Number.isFinite(lot.height) ? lot.height : Number.isFinite(lot.h) ? lot.h : 1.6);
  return new THREE.Vector3(x, baseY + 0.55, z);
}

/**
 * Clear all child meshes from a Three.js Group and dispose their GPU resources.
 *
 * Parameters
 * ----------
 * targetGroup
 *     Group whose children will be removed and disposed.
 *
 * Returns
 * -------
 * void
 */
function clearGroup(targetGroup) {
  while (targetGroup.children.length > 0) {
    const child = targetGroup.children.pop();
    targetGroup.remove(child);
    if (child.geometry) child.geometry.dispose();
    if (Array.isArray(child.material)) {
      for (const m of child.material) m.dispose();
    } else if (child.material) {
      child.material.dispose();
    }
  }
}

/**
 * Create cable-stayed sea bridges connecting metropolis islands and a helper
 * for rendering luminous cross-island relation arcs between repository lots.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout object containing an islands array.
 *
 * Returns
 * -------
 * api
 *     Object with group, linksGroup, bridgePaths, showRelationLinks, setNight
 *     and dispose.
 */
export function createSeaBridges(layout) {
  const group = new THREE.Group();
  group.name = "zoning-sea-bridges";

  const linksGroup = new THREE.Group();
  linksGroup.name = "zoning-relation-links";

  const islands = readIslands(layout);
  const pairs = selectBridgePairs(islands);
  const buckets = { concrete: [], steel: [], lamps: [] };
  const bridgePaths = [];

  for (const [islandA, islandB] of pairs) {
    const entry = buildBridgeSpan(islandA, islandB, buckets);
    if (entry) bridgePaths.push(entry);
  }

  const concreteMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.08,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.34,
    metalness: 0.76,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: COLOR_LAMP_GLOBE,
    emissive: COLOR_LAMP_EMISSIVE,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.1,
  });

  if (buckets.concrete.length > 0) {
    const geo = mergeGeometries(buckets.concrete, false);
    for (const part of buckets.concrete) part.dispose();
    const mesh = new THREE.Mesh(geo, concreteMat);
    mesh.name = "sea-bridges-concrete";
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  if (buckets.steel.length > 0) {
    const geo = mergeGeometries(buckets.steel, false);
    for (const part of buckets.steel) part.dispose();
    const mesh = new THREE.Mesh(geo, steelMat);
    mesh.name = "sea-bridges-steel";
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }

  if (buckets.lamps.length > 0) {
    const geo = mergeGeometries(buckets.lamps, false);
    for (const part of buckets.lamps) part.dispose();
    const mesh = new THREE.Mesh(geo, lampMat);
    mesh.name = "sea-bridges-lamps";
    group.add(mesh);
  }

  /**
   * Clear previous relation arcs and render luminous parabolic curves from a
   * source repository lot to each related repository lot.
   *
   * Parameters
   * ----------
   * sourceName
   *     Name of the selected source repository.
   * relatedNames
   *     Iterable of related repository names.
   * lotByName
   *     Map or plain object from repository name to lot record.
   *
   * Returns
   * -------
   * void
   */
  function showRelationLinks(sourceName, relatedNames, lotByName) {
    clearGroup(linksGroup);
    const sourceLot = lookupLot(lotByName, sourceName);
    if (!sourceLot || !relatedNames) return;

    const start = lotAnchor(sourceLot);
    const markerGeo = new THREE.RingGeometry(0.45, 0.72, 20);
    markerGeo.rotateX(-Math.PI * 0.5);
    const sourceMarkerMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sourceMarker = new THREE.Mesh(markerGeo, sourceMarkerMat);
    sourceMarker.position.copy(start);
    linksGroup.add(sourceMarker);

    let index = 0;
    for (const relName of relatedNames) {
      if (!relName || relName === sourceName) continue;
      const targetLot = lookupLot(lotByName, relName);
      if (!targetLot) continue;
      const end = lotAnchor(targetLot);
      const dist = start.distanceTo(end);
      if (dist < 0.2) continue;

      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
      const archLift = clamp(dist * 0.28 + 3.0, 4.2, 16.5);
      mid.y = Math.max(start.y, end.y) + archLift;

      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const segments = clamp(Math.round(dist * 1.4), 20, 48);
      const tubeGeo = new THREE.TubeGeometry(curve, segments, 0.11, 6, false);
      const tint = index % 2 === 0 ? 0x38bdf8 : 0xfbbf24;
      const tubeMat = new THREE.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
      });
      const arcMesh = new THREE.Mesh(tubeGeo, tubeMat);
      arcMesh.name = `relation-arc-${index}`;
      linksGroup.add(arcMesh);

      const targetRingGeo = new THREE.RingGeometry(0.32, 0.54, 16);
      targetRingGeo.rotateX(-Math.PI * 0.5);
      const targetRingMat = new THREE.MeshBasicMaterial({
        color: tint,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const targetMarker = new THREE.Mesh(targetRingGeo, targetRingMat);
      targetMarker.position.copy(end);
      linksGroup.add(targetMarker);
      index += 1;
    }
  }

  /**
   * Adjust bridge lighting for day or dusk/night mode.
   *
   * Parameters
   * ----------
   * night
   *     True when night lighting is active.
   *
   * Returns
   * -------
   * void
   */
  function setNight(night) {
    lampMat.emissiveIntensity = night ? 2.4 : 0.45;
    steelMat.roughness = night ? 0.28 : 0.34;
    steelMat.metalness = night ? 0.84 : 0.76;
  }

  /**
   * Dispose all geometries and materials created for bridges and relation arcs.
   *
   * Returns
   * -------
   * void
   */
  function dispose() {
    clearGroup(linksGroup);
    clearGroup(group);
    concreteMat.dispose();
    steelMat.dispose();
    lampMat.dispose();
  }

  return {
    group,
    linksGroup,
    bridgePaths,
    showRelationLinks,
    setNight,
    dispose,
  };
}

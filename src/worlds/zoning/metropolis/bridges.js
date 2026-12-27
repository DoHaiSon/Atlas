/**
 * Low-profile architectural concrete box-girder sea bridges and luminous
 * cross-island relation arcs for the zoning metropolis harbor.
 *
 * Bridges connect harbor quays via a minimum spanning tree plus one or two
 * scenic cross-bay chord spans when three or more quays exist. Static bridge
 * geometry is merged by material into minimal draw calls using shared PBR
 * textures with world-space UV scaling.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { getArchvizTextures } from "./assets.js";

const DECK_BASE_Y = 0.60;
const ROAD_SURFACE_OFFSET = 0.04;
const WATER_FLOOR_Y = -1.6;
const INLAND_ANCHOR = 0.9;
const DECK_HALF_WIDTH = 1.22;
const SOFFIT_BOT_HALF_WIDTH = 0.86;
const ROAD_HALF_WIDTH = 0.82;
const WALKWAY_WIDTH = 0.40;
const GIRDER_DEPTH = 0.42;
const ARC_SEGMENTS = 30;
const MAX_CHORD_BRIDGES = 2;

const COLOR_ASPHALT = 0x5d6269;
const COLOR_CONCRETE_GIRDER = 0xaba79f;
const COLOR_CONCRETE_CURB = 0xc9c5bd;
const COLOR_STRIPE = 0xd9dde3;
const COLOR_STEEL = 0x2b3038;
const COLOR_GLASS = 0x9cb4c4;
const COLOR_LED_DAY = 0xdce6f0;
const COLOR_LED_EMISSIVE = 0xffd296;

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
 * Assign world-space box-projected UV coordinates to a geometry so repeating
 * asphalt and concrete textures keep uniform texel density.
 *
 * Parameters
 * ----------
 * geometry
 *     BufferGeometry positioned in world space.
 * scale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Input geometry updated with a world-scaled uv attribute.
 */
function applyWorldBoxUVs(geometry, scale) {
  const pos = geometry.getAttribute("position");
  let norm = geometry.getAttribute("normal");
  if (!norm) {
    geometry.computeVertexNormals();
    norm = geometry.getAttribute("normal");
  }
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const px = pos.getX(i);
    const py = pos.getY(i);
    const pz = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    const az = Math.abs(norm.getZ(i));
    if (ay >= ax && ay >= az) {
      uvs[i * 2] = px * scale;
      uvs[i * 2 + 1] = pz * scale;
    } else if (ax >= az) {
      uvs[i * 2] = pz * scale;
      uvs[i * 2 + 1] = py * scale;
    } else {
      uvs[i * 2] = px * scale;
      uvs[i * 2 + 1] = py * scale;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/**
 * Convert a geometry to non-indexed form with matching position, normal and
 * world-space UV attributes for safe merging.
 *
 * Parameters
 * ----------
 * source
 *     Input BufferGeometry in world space.
 * uvScale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Normalized non-indexed BufferGeometry ready for mergeGeometries.
 */
function normalizeGeometry(source, uvScale = 0.28) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  source.dispose();
  for (const key of Object.keys(geo.attributes)) {
    if (key !== "position" && key !== "normal") geo.deleteAttribute(key);
  }
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  applyWorldBoxUVs(geo, uvScale);
  return geo;
}

/**
 * Create a normalized box geometry transformed in world space.
 *
 * Parameters
 * ----------
 * width
 *     Box size along local X.
 * height
 *     Box size along local Y.
 * depth
 *     Box size along local Z.
 * position
 *     Optional center Vector3.
 * rotation
 *     Optional Euler rotation.
 * uvScale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Normalized BoxGeometry ready for merging.
 */
function makeBox(width, height, depth, position, rotation, uvScale = 0.3) {
  const box = new THREE.BoxGeometry(width, height, depth);
  if (rotation) {
    const q = new THREE.Quaternion().setFromEuler(rotation);
    const m = new THREE.Matrix4().compose(position ?? new THREE.Vector3(), q, new THREE.Vector3(1, 1, 1));
    box.applyMatrix4(m);
  } else if (position) {
    box.translate(position.x, position.y, position.z);
  }
  return normalizeGeometry(box, uvScale);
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
 * uvScale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Normalized cylinder geometry between start and end, or null if degenerate.
 */
function makeRod(start, end, radiusStart, radiusEnd, radialSegments, uvScale = 0.4) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const length = dir.length();
  if (length < 1e-4) return null;
  const cyl = new THREE.CylinderGeometry(radiusEnd, radiusStart, length, radialSegments, 1);
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  const up = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromUnitVectors(up, dir.normalize());
  const mat = new THREE.Matrix4().compose(mid, quat, new THREE.Vector3(1, 1, 1));
  cyl.applyMatrix4(mat);
  return normalizeGeometry(cyl, uvScale);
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
 *     No return value.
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
 * Sweep a rectangular or trapezoidal cross-section along a sampled centerline.
 *
 * Parameters
 * ----------
 * points
 *     Array of Vector3 centerline points.
 * side
 *     Unit horizontal vector perpendicular to bridge axis.
 * offset
 *     Signed lateral offset from centerline.
 * topHalfWidth
 *     Half width at the top face.
 * botHalfWidth
 *     Half width at the bottom face.
 * yOffset
 *     Vertical offset added to each point's top surface.
 * thickness
 *     Depth below the top surface.
 * uvScale
 *     Texture repeats per world unit.
 *
 * Returns
 * -------
 * geometry
 *     Normalized swept strip geometry ready for merging.
 */
function sweepSection(points, side, offset, topHalfWidth, botHalfWidth, yOffset, thickness, uvScale = 0.28) {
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
      lt: { x: cx + side.x * topHalfWidth, y: ty, z: cz + side.z * topHalfWidth },
      rt: { x: cx - side.x * topHalfWidth, y: ty, z: cz - side.z * topHalfWidth },
      lb: { x: cx + side.x * botHalfWidth, y: by, z: cz + side.z * botHalfWidth },
      rb: { x: cx - side.x * botHalfWidth, y: by, z: cz - side.z * botHalfWidth },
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
  return normalizeGeometry(geo, uvScale);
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
 * Append one low-profile architectural concrete box-girder bridge span into
 * the shared geometry buckets.
 *
 * Parameters
 * ----------
 * islandA
 *     Starting island descriptor.
 * islandB
 *     Ending island descriptor.
 * buckets
 *     Object containing geometry arrays keyed by material role.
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

  const archHeight = clamp(span * 0.08, 1.35, 1.85);
  const points = [];
  const roadPoints = [];
  for (let i = 0; i <= ARC_SEGMENTS; i += 1) {
    const t = i / ARC_SEGMENTS;
    const x = fromEdge.x + (toEdge.x - fromEdge.x) * t;
    const z = fromEdge.z + (toEdge.z - fromEdge.z) * t;
    const y = DECK_BASE_Y + 4 * archHeight * t * (1 - t);
    points.push(new THREE.Vector3(x, y, z));
    roadPoints.push(new THREE.Vector3(x, y + ROAD_SURFACE_OFFSET, z));
  }

  const curve = new THREE.CatmullRomCurve3(roadPoints);
  const deckCurve = new THREE.CatmullRomCurve3(points);
  const length = curve.getLength();

  // Tapered concrete box-girder soffit beneath deck
  buckets.girder.push(
    sweepSection(points, side, 0, DECK_HALF_WIDTH, SOFFIT_BOT_HALF_WIDTH, -0.02, GIRDER_DEPTH, 0.24),
  );

  // Asphalt roadway surface
  buckets.asphalt.push(
    sweepSection(points, side, 0, ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, ROAD_SURFACE_OFFSET, 0.08, 0.3),
  );

  // Raised concrete sidewalk curbs flanking the carriageway
  const walkOffset = ROAD_HALF_WIDTH + WALKWAY_WIDTH * 0.5;
  buckets.curb.push(
    sweepSection(points, side, walkOffset, WALKWAY_WIDTH * 0.5, WALKWAY_WIDTH * 0.5, 0.14, 0.16, 0.32),
  );
  buckets.curb.push(
    sweepSection(points, side, -walkOffset, WALKWAY_WIDTH * 0.5, WALKWAY_WIDTH * 0.5, 0.14, 0.16, 0.32),
  );

  // Subtle dashed centerline road markings following the deck slope
  const dashCount = Math.max(4, Math.floor(span / 1.55));
  for (let i = 0; i < dashCount; i += 1) {
    const t0 = (i + 0.2) / dashCount;
    const t1 = (i + 0.7) / dashCount;
    const p0 = curve.getPointAt(t0);
    const p1 = curve.getPointAt(t1);
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    mid.y += 0.014;
    const segDir = new THREE.Vector3().subVectors(p1, p0);
    const segLen = segDir.length();
    const pitch = -Math.asin(clamp(segDir.y / Math.max(1e-4, segLen), -0.95, 0.95));
    buckets.stripe.push(
      makeBox(0.08, 0.018, segLen, mid, new THREE.Euler(pitch, yaw, 0, "YXZ"), 0.5),
    );
  }

  // Dark charcoal steel side railings and slim horizontal tension cables
  const railOffset = DECK_HALF_WIDTH - 0.05;
  buckets.steel.push(
    sweepSection(points, side, railOffset, 0.032, 0.032, 0.52, 0.045, 0.8),
  );
  buckets.steel.push(
    sweepSection(points, side, -railOffset, 0.032, 0.032, 0.52, 0.045, 0.8),
  );
  // Secondary slim tension cables
  for (const cableY of [0.28, 0.39]) {
    buckets.steel.push(
      sweepSection(points, side, railOffset, 0.012, 0.012, cableY, 0.018, 0.8),
    );
    buckets.steel.push(
      sweepSection(points, side, -railOffset, 0.012, 0.012, cableY, 0.018, 0.8),
    );
  }

  // Subtle tempered glass parapet infill panels along both edges
  buckets.glass.push(
    sweepSection(points, side, railOffset, 0.014, 0.014, 0.48, 0.34, 0.5),
  );
  buckets.glass.push(
    sweepSection(points, side, -railOffset, 0.014, 0.014, 0.48, 0.34, 0.5),
  );

  // Vertical steel stanchion posts and slim recessed low-glare LED strips
  const postStep = Math.max(1, Math.round(ARC_SEGMENTS / clamp(Math.round(span / 1.9), 7, 18)));
  for (let i = 0; i <= ARC_SEGMENTS; i += postStep) {
    const p = points[i];
    for (const sign of [-1, 1]) {
      const px = p.x + side.x * railOffset * sign;
      const pz = p.z + side.z * railOffset * sign;
      buckets.steel.push(
        makeBox(0.042, 0.38, 0.042, new THREE.Vector3(px, p.y + 0.32, pz), new THREE.Euler(0, yaw, 0), 1.0),
      );
      if (i > 0 && i < ARC_SEGMENTS && i % (postStep * 2) === 0) {
        const lx = p.x + side.x * (railOffset - 0.04) * sign;
        const lz = p.z + side.z * (railOffset - 0.04) * sign;
        buckets.lamps.push(
          makeBox(0.025, 0.035, 0.16, new THREE.Vector3(lx, p.y + 0.49, lz), new THREE.Euler(0, yaw, 0), 1.0),
        );
      }
    }
  }

  // Concrete shore abutment piers anchoring both bridge ends into quay walls
  for (const edge of [fromEdge, toEdge]) {
    const pierHeight = DECK_BASE_Y - WATER_FLOOR_Y + 0.04;
    const pierPos = new THREE.Vector3(edge.x, WATER_FLOOR_Y + pierHeight * 0.5, edge.z);
    buckets.girder.push(
      makeBox(DECK_HALF_WIDTH * 2.18, pierHeight, 1.12, pierPos, new THREE.Euler(0, yaw, 0), 0.24),
    );
    const capPos = new THREE.Vector3(edge.x, DECK_BASE_Y + 0.04, edge.z);
    buckets.curb.push(
      makeBox(DECK_HALF_WIDTH * 2.34, 0.18, 1.32, capPos, new THREE.Euler(0, yaw, 0), 0.3),
    );
  }

  // Slender sculptural tapered concrete piers descending cleanly to y = -1.6
  const pierTs = span >= 10.5 ? [0.3, 0.7] : [0.5];
  const legSpread = 0.62;
  for (const pt of pierTs) {
    const deckPt = deckCurve.getPointAt(pt);
    const soffitY = deckPt.y - GIRDER_DEPTH + 0.02;

    // Crosshead cap hugging the underside of the box girder
    buckets.girder.push(
      makeBox(
        SOFFIT_BOT_HALF_WIDTH * 2.12,
        0.22,
        0.58,
        new THREE.Vector3(deckPt.x, soffitY - 0.08, deckPt.z),
        new THREE.Euler(0, yaw, 0),
        0.26,
      ),
    );

    // Pair of slender tapered concrete columns per bent
    for (const sign of [-1, 1]) {
      const foot = new THREE.Vector3(
        deckPt.x + side.x * (legSpread + 0.08) * sign,
        WATER_FLOOR_Y,
        deckPt.z + side.z * (legSpread + 0.08) * sign,
      );
      const top = new THREE.Vector3(
        deckPt.x + side.x * (legSpread - 0.06) * sign,
        soffitY - 0.06,
        deckPt.z + side.z * (legSpread - 0.06) * sign,
      );
      const column = makeRod(foot, top, 0.22, 0.15, 8, 0.3);
      if (column) buckets.girder.push(column);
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
 *     No return value.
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
 * Safely attach optional PBR texture maps to a material descriptor without
 * failing when maps are null in headless environments.
 *
 * Parameters
 * ----------
 * params
 *     Base MeshStandardMaterial parameter object.
 * texSet
 *     Texture bundle containing optional map, normalMap, and roughnessMap.
 * includeRoughnessMap
 *     Whether to bind texSet.roughnessMap when present.
 *
 * Returns
 * -------
 * material
 *     Constructed THREE.MeshStandardMaterial instance.
 */
function createSafeStandardMaterial(params, texSet, includeRoughnessMap = true) {
  const options = { ...params };
  if (texSet?.map) options.map = texSet.map;
  if (texSet?.normalMap) options.normalMap = texSet.normalMap;
  if (includeRoughnessMap && texSet?.roughnessMap) options.roughnessMap = texSet.roughnessMap;
  return new THREE.MeshStandardMaterial(options);
}

/**
 * Create low-profile architectural concrete box-girder bridges connecting
 * metropolis harbor quays and helpers for rendering cross-island relation arcs.
 *
 * Parameters
 * ----------
 * layout
 *     Metropolis layout object containing an islands array.
 *
 * Returns
 * -------
 * api
 *     Object with group, linksGroup, bridgePaths, showRelationLinks,
 *     clearRelationLinks, setNight, and dispose.
 */
export function createSeaBridges(layout) {
  const group = new THREE.Group();
  group.name = "zoning-sea-bridges";

  const linksGroup = new THREE.Group();
  linksGroup.name = "zoning-relation-links";

  const tex = getArchvizTextures() ?? {};
  const islands = readIslands(layout);
  const pairs = selectBridgePairs(islands);
  const buckets = {
    girder: [],
    curb: [],
    asphalt: [],
    stripe: [],
    steel: [],
    glass: [],
    lamps: [],
  };
  const bridgePaths = [];

  for (const [islandA, islandB] of pairs) {
    const entry = buildBridgeSpan(islandA, islandB, buckets);
    if (entry) bridgePaths.push(entry);
  }

  const girderMat = createSafeStandardMaterial(
    { color: COLOR_CONCRETE_GIRDER, roughness: 0.86, metalness: 0.04 },
    tex.concrete,
    true,
  );
  const curbMat = createSafeStandardMaterial(
    { color: COLOR_CONCRETE_CURB, roughness: 0.84, metalness: 0.04 },
    tex.concrete,
    true,
  );
  const asphaltMat = createSafeStandardMaterial(
    { color: COLOR_ASPHALT, roughness: 0.88, metalness: 0.02 },
    tex.asphalt,
    true,
  );
  const stripeMat = new THREE.MeshStandardMaterial({
    color: COLOR_STRIPE,
    roughness: 0.82,
    metalness: 0.02,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: COLOR_STEEL,
    roughness: 0.35,
    metalness: 0.7,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: COLOR_GLASS,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: COLOR_LED_DAY,
    emissive: COLOR_LED_EMISSIVE,
    emissiveIntensity: 0.22,
    roughness: 0.25,
    metalness: 0.1,
  });

  const addBucket = (name, parts, material, castShadow, receiveShadow) => {
    if (parts.length === 0) return;
    const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
    if (parts.length > 1) {
      for (const part of parts) part.dispose();
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    group.add(mesh);
  };

  addBucket("sea-bridges-girder", buckets.girder, girderMat, true, true);
  addBucket("sea-bridges-curbs", buckets.curb, curbMat, true, true);
  addBucket("sea-bridges-asphalt", buckets.asphalt, asphaltMat, false, true);
  addBucket("sea-bridges-stripes", buckets.stripe, stripeMat, false, true);
  addBucket("sea-bridges-steel", buckets.steel, steelMat, true, true);
  addBucket("sea-bridges-glass", buckets.glass, glassMat, false, false);
  addBucket("sea-bridges-lamps", buckets.lamps, lampMat, false, false);

  /**
   * Remove all rendered cross-island relation arcs and dispose their resources.
   *
   * Returns
   * -------
   * void
   *     No return value.
   */
  function clearRelationLinks() {
    clearGroup(linksGroup);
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
   *     No return value.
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
   *     No return value.
   */
  function setNight(night) {
    lampMat.emissiveIntensity = night ? 2.1 : 0.22;
    steelMat.roughness = night ? 0.28 : 0.35;
    steelMat.metalness = night ? 0.78 : 0.7;
  }

  /**
   * Dispose all geometries and materials created for bridges and relation arcs
   * while leaving shared archviz textures intact.
   *
   * Returns
   * -------
   * void
   *     No return value.
   */
  function dispose() {
    clearGroup(linksGroup);
    clearGroup(group);
    girderMat.dispose();
    curbMat.dispose();
    asphaltMat.dispose();
    stripeMat.dispose();
    steelMat.dispose();
    glassMat.dispose();
    lampMat.dispose();
  }

  return {
    group,
    linksGroup,
    bridgePaths,
    showRelationLinks,
    clearRelationLinks,
    setNight,
    dispose,
  };
}

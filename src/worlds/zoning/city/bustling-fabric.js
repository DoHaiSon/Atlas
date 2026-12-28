/**
 * Procedural bustling modern city infill fabric, boulevard network,
 * central civic fountain plaza, and architectural streetlamp array.
 * Designed to integrate around hero district footprints and grow smoothly
 * outward from pure forest (growth = 0) to a dense metropolis (growth = 1).
 */
import * as THREE from "three";
import { getZoningPbrTextures } from "../pbr-textures.js";

const TWO_PI = Math.PI * 2;
const UP_AXIS = new THREE.Vector3(0, 1, 0);

/**
 * Create a deterministic Mulberry32 pseudorandom number generator.
 *
 * Parameters
 * ----------
 * seed
 *     Integer seed value
 *
 * Returns
 * -------
 * rng
 *     Function returning repeatable floats in [0, 1)
 */
function createRng(seed) {
  let state = (seed | 0) >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Clamp a scalar value to the inclusive range [min, max].
 *
 * Parameters
 * ----------
 * value
 *     Input scalar
 * min
 *     Lower bound
 * max
 *     Upper bound
 *
 * Returns
 * -------
 * clamped
 *     Value bounded within [min, max]
 */
function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute a smooth Hermite ramp from edge0 to edge1.
 *
 * Parameters
 * ----------
 * edge0
 *     Start threshold where output is 0
 * edge1
 *     End threshold where output is 1
 * x
 *     Input progress value
 *
 * Returns
 * -------
 * ramp
 *     Smoothly eased value in [0, 1]
 */
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Accumulator that merges transformed BufferGeometry chunks into a single
 * low-draw-call non-indexed BufferGeometry with optional vertex colors.
 */
class GeometryBatch {
  /**
   * Initialize an empty geometry accumulator.
   *
   * Parameters
   * ----------
   * useColor
   *     When true, allocate and merge RGB vertex color buffers
   */
  constructor(useColor = true) {
    this.useColor = useColor;
    this.positions = [];
    this.normals = [];
    this.uvs = [];
    this.colors = [];
    this._tempVec = new THREE.Vector3();
    this._tempNorm = new THREE.Vector3();
    this._normalMat = new THREE.Matrix3();
  }

  /**
   * Return whether at least one vertex has been pushed to the batch.
   *
   * Returns
   * -------
   * empty
   *     True if no triangles are stored
   */
  isEmpty() {
    return this.positions.length === 0;
  }

  /**
   * Append a BufferGeometry transformed by a 4x4 matrix and tinted by color.
   *
   * Parameters
   * ----------
   * source
   *     Input Three.js BufferGeometry
   * matrix
   *     World or local transform matrix applied to vertices and normals
   * colorHex
   *     Optional THREE.Color or hex number for vertex color multiplication
   * uvScaleX
   *     Horizontal UV scaling multiplier
   * uvScaleY
   *     Vertical UV scaling multiplier
   */
  add(source, matrix, colorHex = 0xffffff, uvScaleX = 1, uvScaleY = 1) {
    const geom = source.index ? source.toNonIndexed() : source;
    const posAttr = geom.getAttribute("position");
    if (!posAttr) {
      if (geom !== source) geom.dispose();
      return;
    }

    const normAttr = geom.getAttribute("normal");
    const uvAttr = geom.getAttribute("uv");
    const count = posAttr.count;
    this._normalMat.getNormalMatrix(matrix);

    const color = colorHex instanceof THREE.Color ? colorHex : new THREE.Color(colorHex);
    const cr = color.r;
    const cg = color.g;
    const cb = color.b;
    const v = this._tempVec;
    const n = this._tempNorm;

    for (let i = 0; i < count; i += 1) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(matrix);
      this.positions.push(v.x, v.y, v.z);

      if (normAttr) {
        n.fromBufferAttribute(normAttr, i).applyMatrix3(this._normalMat).normalize();
      } else {
        n.set(0, 1, 0);
      }
      this.normals.push(n.x, n.y, n.z);

      if (uvAttr) {
        this.uvs.push(uvAttr.getX(i) * uvScaleX, uvAttr.getY(i) * uvScaleY);
      } else {
        this.uvs.push(0, 0);
      }

      if (this.useColor) {
        this.colors.push(cr, cg, cb);
      }
    }

    if (geom !== source) geom.dispose();
  }

  /**
   * Append an axis-aligned or Y-rotated box centered on x, z with base at y0.
   *
   * Parameters
   * ----------
   * x
   *     Center X coordinate
   * y0
   *     Bottom Y coordinate of the box
   * z
   *     Center Z coordinate
   * width
   *     Box extent along local X
   * height
   *     Box extent along Y
   * depth
   *     Box extent along local Z
   * rotY
   *     Yaw rotation in radians around the Y axis
   * colorHex
   *     Vertex color tint
   * uvRepeat
   *     World-unit factor controlling UV tiling density
   */
  addBox(x, y0, z, width, height, depth, rotY = 0, colorHex = 0xffffff, uvRepeat = 0.25) {
    const geom = new THREE.BoxGeometry(width, height, depth);
    const posAttr = geom.getAttribute("position");
    const normAttr = geom.getAttribute("normal");
    const uvAttr = geom.getAttribute("uv");

    if (uvAttr && uvRepeat > 0) {
      for (let i = 0; i < posAttr.count; i += 1) {
        const nx = Math.abs(normAttr.getX(i));
        const ny = Math.abs(normAttr.getY(i));
        const px = posAttr.getX(i);
        const py = posAttr.getY(i);
        const pz = posAttr.getZ(i);
        if (ny > 0.5) {
          uvAttr.setXY(i, (px + width * 0.5) * uvRepeat, (pz + depth * 0.5) * uvRepeat);
        } else if (nx > 0.5) {
          uvAttr.setXY(i, (pz + depth * 0.5) * uvRepeat, (py + height * 0.5) * uvRepeat);
        } else {
          uvAttr.setXY(i, (px + width * 0.5) * uvRepeat, (py + height * 0.5) * uvRepeat);
        }
      }
    }

    const mat = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y0 + height * 0.5, z),
      new THREE.Quaternion().setFromAxisAngle(UP_AXIS, rotY),
      new THREE.Vector3(1, 1, 1),
    );
    this.add(geom, mat, colorHex, 1, 1);
    geom.dispose();
  }

  /**
   * Append a vertical cylinder with its base resting at y0.
   *
   * Parameters
   * ----------
   * x
   *     Center X coordinate
   * y0
   *     Bottom Y coordinate
   * z
   *     Center Z coordinate
   * radiusTop
   *     Top radius
   * radiusBottom
   *     Bottom radius
   * height
   *     Cylinder height
   * segments
   *     Radial segment count
   * colorHex
   *     Vertex color tint
   */
  addCylinder(x, y0, z, radiusTop, radiusBottom, height, segments = 12, colorHex = 0xffffff) {
    const geom = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
    const mat = new THREE.Matrix4().makeTranslation(x, y0 + height * 0.5, z);
    this.add(geom, mat, colorHex, 1, 1);
    geom.dispose();
  }

  /**
   * Append a horizontal strip quad connecting (x1, y1, z1) to (x2, y2, z2).
   *
   * Parameters
   * ----------
   * x1
   *     Start X coordinate
   * y1
   *     Start Y coordinate
   * z1
   *     Start Z coordinate
   * x2
   *     End X coordinate
   * y2
   *     End Y coordinate
   * z2
   *     End Z coordinate
   * halfWidth
   *     Half width perpendicular to segment direction
   * u0
   *     UV v-coordinate at start edge
   * u1
   *     UV v-coordinate at end edge
   * colorHex
   *     Vertex color tint
   */
  addStripQuad(x1, y1, z1, x2, y2, z2, halfWidth, u0 = 0, u1 = 1, colorHex = 0xffffff, vWidth = 1) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;

    const a = [x1 + px, y1, z1 + pz];
    const b = [x1 - px, y1, z1 - pz];
    const c = [x2 + px, y2, z2 + pz];
    const d = [x2 - px, y2, z2 - pz];

    const color = colorHex instanceof THREE.Color ? colorHex : new THREE.Color(colorHex);
    const pushVert = (p, u, v) => {
      this.positions.push(p[0], p[1], p[2]);
      this.normals.push(0, 1, 0);
      this.uvs.push(u, v);
      if (this.useColor) this.colors.push(color.r, color.g, color.b);
    };

    pushVert(a, 0, u0);
    pushVert(c, 0, u1);
    pushVert(b, vWidth, u0);

    pushVert(b, vWidth, u0);
    pushVert(c, 0, u1);
    pushVert(d, vWidth, u1);
  }

  /**
   * Append a thick raised sidewalk curb ribbon along a segment.
   *
   * Parameters
   * ----------
   * x1
   *     Start X coordinate
   * y1
   *     Top Y at start
   * z1
   *     Start Z coordinate
   * x2
   *     End X coordinate
   * y2
   *     Top Y at end
   * z2
   *     End Z coordinate
   * innerOffset
   *     Offset from centerline to inner edge (signed)
   * width
   *     Sidewalk width outward from innerOffset
   * depth
   *     Skirt thickness descending below top Y
   * u0
   *     UV length coordinate at start
   * u1
   *     UV length coordinate at end
   * colorHex
   *     Vertex color tint
   */
  addSidewalkSegment(x1, y1, z1, x2, y2, z2, innerOffset, width, depth, u0, u1, colorHex = 0xffffff) {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return;
    const nx = -dz / len;
    const nz = dx / len;
    const sign = innerOffset >= 0 ? 1 : -1;
    const oA = innerOffset;
    const oB = innerOffset + sign * width;

    const p1A = [x1 + nx * oA, y1, z1 + nz * oA];
    const p1B = [x1 + nx * oB, y1, z1 + nz * oB];
    const p2A = [x2 + nx * oA, y2, z2 + nz * oA];
    const p2B = [x2 + nx * oB, y2, z2 + nz * oB];

    const b1A = [p1A[0], y1 - depth, p1A[2]];
    const b2A = [p2A[0], y2 - depth, p2A[2]];
    const b1B = [p1B[0], y1 - depth, p1B[2]];
    const b2B = [p2B[0], y2 - depth, p2B[2]];

    const color = colorHex instanceof THREE.Color ? colorHex : new THREE.Color(colorHex);
    const pushTri = (a, b, c, normX, normY, normZ, uva, uvb, uvc) => {
      this.positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      this.normals.push(normX, normY, normZ, normX, normY, normZ, normX, normY, normZ);
      this.uvs.push(uva[0], uva[1], uvb[0], uvb[1], uvc[0], uvc[1]);
      if (this.useColor) {
        this.colors.push(
          color.r, color.g, color.b,
          color.r, color.g, color.b,
          color.r, color.g, color.b,
        );
      }
    };

    const uvW = width * 0.45;
    if (sign > 0) {
      pushTri(p1A, p2A, p1B, 0, 1, 0, [0, u0], [0, u1], [uvW, u0]);
      pushTri(p1B, p2A, p2B, 0, 1, 0, [uvW, u0], [0, u1], [uvW, u1]);
      pushTri(p1A, b1A, p2A, -nx, 0, -nz, [0, u0], [0.2, u0], [0, u1]);
      pushTri(p2A, b1A, b2A, -nx, 0, -nz, [0, u1], [0.2, u0], [0.2, u1]);
      pushTri(p2B, b2B, p1B, nx, 0, nz, [0, u1], [0.2, u1], [0, u0]);
      pushTri(p1B, b2B, b1B, nx, 0, nz, [0, u0], [0.2, u1], [0.2, u0]);
    } else {
      pushTri(p1B, p2B, p1A, 0, 1, 0, [0, u0], [0, u1], [uvW, u0]);
      pushTri(p1A, p2B, p2A, 0, 1, 0, [uvW, u0], [0, u1], [uvW, u1]);
      pushTri(p2A, b2A, p1A, nx, 0, nz, [0, u1], [0.2, u1], [0, u0]);
      pushTri(p1A, b2A, b1A, nx, 0, nz, [0, u0], [0.2, u1], [0.2, u0]);
      pushTri(p1B, b1B, p2B, -nx, 0, -nz, [0, u0], [0.2, u0], [0, u1]);
      pushTri(p2B, b1B, b2B, -nx, 0, -nz, [0, u1], [0.2, u0], [0.2, u1]);
    }
  }

  /**
   * Finalize accumulated vertex arrays into a BufferGeometry.
   *
   * Returns
   * -------
   * geometry
   *     Merged Three.js BufferGeometry or null when empty
   */
  build() {
    if (this.positions.length === 0) return null;
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geom.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geom.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    if (this.useColor) {
      geom.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    }
    geom.computeBoundingSphere();
    return geom;
  }
}

/**
 * Safely compute minimum distance from a point to a 2D line segment.
 *
 * Parameters
 * ----------
 * px
 *     Point X coordinate
 * pz
 *     Point Z coordinate
 * ax
 *     Segment start X
 * az
 *     Segment start Z
 * bx
 *     Segment end X
 * bz
 *     Segment end Z
 *
 * Returns
 * -------
 * distance
 *     Euclidean distance in the XZ plane
 */
function distPointToSegment2D(px, pz, ax, az, bx, bz) {
  const vx = bx - ax;
  const vz = bz - az;
  const wx = px - ax;
  const wz = pz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-8) return Math.hypot(wx, wz);
  const t = clamp((wx * vx + wz * vz) / lenSq, 0, 1);
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

/**
 * Compute minimum distance from a point to any polyline in a road list.
 *
 * Parameters
 * ----------
 * px
 *     Point X coordinate
 * pz
 *     Point Z coordinate
 * roadPolylines
 *     Array of road descriptors with points and halfWidth
 * extraClearance
 *     Additional clearance added to each road halfWidth
 *
 * Returns
 * -------
 * blocked
 *     True when the point lies inside a road corridor plus clearance
 */
function isPointOnRoad(px, pz, roadPolylines, extraClearance = 0) {
  for (let i = 0; i < roadPolylines.length; i += 1) {
    const road = roadPolylines[i];
    const pts = road.points;
    const minDist = road.halfWidth + extraClearance;
    for (let j = 0; j < pts.length - 1; j += 1) {
      if (distPointToSegment2D(px, pz, pts[j].x, pts[j].z, pts[j + 1].x, pts[j + 1].z) < minDist) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Test whether a circle overlaps any obstacle footprint descriptor.
 *
 * Parameters
 * ----------
 * x
 *     Circle center X
 * z
 *     Circle center Z
 * radius
 *     Circle radius
 * obstacles
 *     Array of circular ({ x, z, r }) or rectangular ({ minX, maxX, minZ, maxZ }) obstacles
 * padding
 *     Extra margin applied around obstacles
 *
 * Returns
 * -------
 * overlaps
 *     True when the circle intersects any obstacle footprint
 */
function overlapsObstacle(x, z, radius, obstacles, padding = 0) {
  const effR = radius + padding;
  for (let i = 0; i < obstacles.length; i += 1) {
    const ob = obstacles[i];
    if (!ob) continue;
    if (
      typeof ob.minX === "number" &&
      typeof ob.maxX === "number" &&
      typeof ob.minZ === "number" &&
      typeof ob.maxZ === "number"
    ) {
      const cx = clamp(x, ob.minX, ob.maxX);
      const cz = clamp(z, ob.minZ, ob.maxZ);
      if (Math.hypot(x - cx, z - cz) < effR) return true;
    } else if (typeof ob.x === "number" && typeof ob.z === "number") {
      const r = typeof ob.r === "number" ? ob.r : 3;
      if (Math.hypot(x - ob.x, z - ob.z) < r + effR) return true;
    }
  }
  return false;
}

/**
 * Choose the clearest open coordinate near the city center for the civic plaza.
 *
 * Parameters
 * ----------
 * obstacles
 *     Normalized hero obstacle footprints
 * desiredRadius
 *     Target unobstructed plaza radius
 * maxSearch
 *     Maximum radial distance from origin to search
 *
 * Returns
 * -------
 * center
 *     Best plaza center { x, z }
 */
function findPlazaCenter(obstacles, desiredRadius, maxSearch = 14) {
  if (!overlapsObstacle(0, 0, desiredRadius, obstacles, 0.8)) {
    return { x: 0, z: 0 };
  }

  let best = { x: 0, z: 0 };
  let bestScore = Infinity;
  const rings = [3, 6, 9, 12, maxSearch];
  for (let ri = 0; ri < rings.length; ri += 1) {
    const r = rings[ri];
    const samples = 16;
    for (let si = 0; si < samples; si += 1) {
      const angle = (si / samples) * TWO_PI;
      const cx = Math.cos(angle) * r;
      const cz = Math.sin(angle) * r;
      if (!overlapsObstacle(cx, cz, desiredRadius, obstacles, 0.6)) {
        return { x: cx, z: cz };
      }
      if (!overlapsObstacle(cx, cz, desiredRadius * 0.72, obstacles, 0.2)) {
        const score = r;
        if (score < bestScore) {
          bestScore = score;
          best = { x: cx, z: cz };
        }
      }
    }
  }
  return best;
}

/**
 * Append a realistic mid-rise office tower into the tiered geometry batches.
 *
 * Parameters
 * ----------
 * batches
 *     Object with concrete, brick, glass, trim, and glow GeometryBatch entries
 * x
 *     Center X coordinate
 * y0
 *     Ground Y coordinate at building base
 * z
 *     Center Z coordinate
 * w
 *     Building footprint width
 * d
 *     Building footprint depth
 * h
 *     Total tower height
 * rotY
 *     Yaw rotation in radians
 * rng
 *     Deterministic PRNG function
 */
function addOfficeBuilding(batches, x, y0, z, w, d, h, rotY, rng) {
  const floors = clamp(Math.round(h / 2.35), 4, 9);
  const actualH = floors * 2.25;
  const groundH = 2.65;
  const concretePalette = [0xd6d3cb, 0xc9c6be, 0xdedbd4, 0xbec0c2, 0xe4dfd5];
  const glassPalette = [0x2a4152, 0x263949, 0x314a5c, 0x223341];
  const concreteColor = concretePalette[Math.floor(rng() * concretePalette.length)];
  const glassColor = glassPalette[Math.floor(rng() * glassPalette.length)];

  // Recessed glowing ground-floor retail lobby
  batches.glow.addBox(x, y0 + 0.15, z, w * 0.9, groundH - 0.35, d * 0.9, rotY, 0xffe0a8, 0);
  // Concrete corner piers & lobby slab
  batches.concrete.addBox(x, y0, z, w * 1.02, 0.35, d * 1.02, rotY, concreteColor, 0.3);
  batches.concrete.addBox(x, y0 + groundH - 0.25, z, w * 1.03, 0.42, d * 1.03, rotY, concreteColor, 0.3);

  // Dark glass curtain core
  const upperH = actualH - groundH;
  batches.glass.addBox(x, y0 + groundH + 0.1, z, w * 0.94, upperH - 0.1, d * 0.94, rotY, glassColor, 0.2);

  // Horizontal floor-plate slabs & subtle warm lit office window bands
  for (let f = 1; f < floors; f += 1) {
    const sy = y0 + groundH + (f / floors) * upperH;
    batches.concrete.addBox(x, sy - 0.14, z, w * 1.0, 0.28, d * 1.0, rotY, concreteColor, 0.32);
    if (rng() > 0.35) {
      const bandH = Math.max(0.45, (upperH / floors) * 0.36);
      batches.glow.addBox(x, sy - bandH - 0.25, z, w * 0.955, bandH, d * 0.955, rotY, 0xffd58a, 0);
    }
  }

  // Vertical concrete corner fins / mullions
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const finW = Math.max(0.28, w * 0.08);
  const finD = Math.max(0.28, d * 0.08);
  const corners = [
    [-w * 0.47, -d * 0.47],
    [w * 0.47, -d * 0.47],
    [-w * 0.47, d * 0.47],
    [w * 0.47, d * 0.47],
  ];
  for (let i = 0; i < corners.length; i += 1) {
    const lx = corners[i][0];
    const lz = corners[i][1];
    const wx = x + lx * cos + lz * sin;
    const wz = z - lx * sin + lz * cos;
    batches.concrete.addBox(wx, y0 + 0.15, wz, finW, actualH - 0.15, finD, rotY, concreteColor, 0.3);
  }

  // Parapet wall & rooftop mechanical penthouse
  batches.concrete.addBox(x, y0 + actualH, z, w * 1.02, 0.55, d * 1.02, rotY, concreteColor, 0.3);
  const pentW = w * (0.42 + rng() * 0.18);
  const pentD = d * (0.4 + rng() * 0.18);
  const pentH = 1.15 + rng() * 0.85;
  batches.trim.addBox(x, y0 + actualH + 0.35, z, pentW, pentH, pentD, rotY, 0x3b4147, 0.3);
}

/**
 * Append a brick mixed-use apartment or townhome into the tiered batches.
 *
 * Parameters
 * ----------
 * batches
 *     Object with concrete, brick, glass, trim, and glow GeometryBatch entries
 * x
 *     Center X coordinate
 * y0
 *     Ground Y coordinate at building base
 * z
 *     Center Z coordinate
 * w
 *     Building footprint width
 * d
 *     Building footprint depth
 * h
 *     Total apartment height
 * rotY
 *     Yaw rotation in radians
 * rng
 *     Deterministic PRNG function
 */
function addBrickApartment(batches, x, y0, z, w, d, h, rotY, rng) {
  const floors = clamp(Math.round(h / 2.4), 2, 5);
  const actualH = floors * 2.35;
  const brickPalette = [0xa8644d, 0x995843, 0xb57458, 0x8d5746, 0xae6e52];
  const brickColor = brickPalette[Math.floor(rng() * brickPalette.length)];
  const stoneColor = 0xd9d2c5;

  // Stone plinth & ground-floor shopfront band
  batches.concrete.addBox(x, y0, z, w * 1.02, 0.45, d * 1.02, rotY, stoneColor, 0.35);
  if (rng() > 0.25) {
    batches.glow.addBox(x, y0 + 0.4, z, w * 0.92, 1.55, d * 0.92, rotY, 0xffd796, 0);
    batches.trim.addBox(x, y0 + 1.98, z, w * 1.03, 0.16, d * 1.03, rotY, 0x343a40, 0.4);
  }

  // Main brick body
  batches.brick.addBox(x, y0 + 0.35, z, w, actualH - 0.35, d, rotY, brickColor, 0.34);

  // Recessed warm window strips per upper floor
  for (let f = 1; f < floors; f += 1) {
    const wy = y0 + f * 2.32 + 0.52;
    batches.glow.addBox(x, wy, z, w * 1.015, 0.72, d * 0.82, rotY, 0xffd89c, 0);
    batches.glow.addBox(x, wy, z, w * 0.82, 0.72, d * 1.015, rotY, 0xffd89c, 0);
    batches.trim.addBox(x, wy + 0.72, z, w * 1.025, 0.12, d * 0.84, rotY, 0x30353a, 0.4);
    batches.trim.addBox(x, wy + 0.72, z, w * 0.84, 0.12, d * 1.025, rotY, 0x30353a, 0.4);
  }

  // Crisp stone cornice cap & small rooftop HVAC box
  batches.concrete.addBox(x, y0 + actualH, z, w * 1.06, 0.42, d * 1.06, rotY, stoneColor, 0.35);
  if (rng() > 0.45) {
    batches.trim.addBox(x, y0 + actualH + 0.42, z, w * 0.34, 0.72, d * 0.34, rotY, 0x555b61, 0.4);
  }
}

/**
 * Append a contemporary civic pavilion or corner cafe into the tiered batches.
 *
 * Parameters
 * ----------
 * batches
 *     Object with concrete, brick, glass, trim, and glow GeometryBatch entries
 * x
 *     Center X coordinate
 * y0
 *     Ground Y coordinate at building base
 * z
 *     Center Z coordinate
 * w
 *     Building footprint width
 * d
 *     Building footprint depth
 * h
 *     Pavilion height
 * rotY
 *     Yaw rotation in radians
 * rng
 *     Deterministic PRNG function
 */
function addPavilionCafe(batches, x, y0, z, w, d, h, rotY, rng) {
  const actualH = clamp(h, 3.6, 7.6);
  const frameColor = 0xe5dfd2;
  const awningPalette = [0xb9543e, 0x2f5e4e, 0x3b5873, 0x8f6b43];
  const awningColor = awningPalette[Math.floor(rng() * awningPalette.length)];

  // Base platform
  batches.concrete.addBox(x, y0, z, w * 1.08, 0.28, d * 1.08, rotY, 0xcac6bc, 0.32);
  // Wide warm glowing glass frontage
  batches.glow.addBox(x, y0 + 0.26, z, w * 0.88, actualH - 0.82, d * 0.88, rotY, 0xffe2ad, 0);
  // Dark storefront mullions around perimeter
  batches.trim.addBox(x, y0 + 0.26, z, w * 0.9, 0.14, d * 0.9, rotY, 0x2b3036, 0.4);
  // Overhanging flat roof canopy & awning band
  batches.concrete.addBox(x, y0 + actualH - 0.56, z, w * 1.16, 0.54, d * 1.16, rotY, frameColor, 0.32);
  batches.brick.addBox(x, y0 + Math.min(2.65, actualH * 0.62), z, w * 1.12, 0.24, d * 1.12, rotY, awningColor, 0.5);
}

/**
 * Add an architectural streetlamp post into the lamp batch and record its globe position.
 *
 * Parameters
 * ----------
 * lampBatch
 *     GeometryBatch for matte-dark charcoal steel poles and housings
 * lampPositions
 *     Output array receiving world-space luminaire globe coordinates
 * x
 *     Pole base X coordinate
 * y0
 *     Ground or sidewalk top Y coordinate
 * z
 *     Pole base Z coordinate
 * inwardAngle
 *     Yaw direction toward roadway centerline
 */
function addStreetlamp(lampBatch, lampPositions, x, y0, z, inwardAngle) {
  const poleH = 4.6;
  const armLen = 0.85;
  lampBatch.addCylinder(x, y0, z, 0.08, 0.13, poleH, 8, 0x2a2f35);
  const cos = Math.cos(inwardAngle);
  const sin = Math.sin(inwardAngle);
  const armX = x + cos * (armLen * 0.5);
  const armZ = z + sin * (armLen * 0.5);
  lampBatch.addBox(armX, y0 + poleH - 0.14, armZ, armLen, 0.09, 0.12, -inwardAngle, 0x2a2f35, 0.5);
  const headX = x + cos * armLen;
  const headZ = z + sin * armLen;
  lampBatch.addBox(headX, y0 + poleH - 0.22, headZ, 0.36, 0.12, 0.22, -inwardAngle, 0x1f2429, 0.5);
  lampPositions.push({ x: headX, y: y0 + poleH - 0.28, z: headZ });
}

/**
 * Create a MeshStandardMaterial wired with guarded optional PBR textures.
 *
 * Parameters
 * ----------
 * options
 *     Base material options plus optional texture references
 *
 * Returns
 * -------
 * material
 *     Configured MeshStandardMaterial safe for both browser and Node/jsdom
 */
function createGuardedStandardMaterial(options) {
  const { map, normalMap, roughnessMap, ...rest } = options;
  const params = { ...rest };
  if (map) params.map = map;
  if (normalMap) params.normalMap = normalMap;
  if (roughnessMap) params.roughnessMap = roughnessMap;
  return new THREE.MeshStandardMaterial(params);
}

/**
 * Build the bustling modern city fabric with continuous boulevard rings,
 * radial cross-avenues, central civic fountain plaza, streetlamps, and
 * 140 to 180+ growth-tiered infill buildings.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing districts, districtPositions,
 *     buildingFootprints, cityRadius, heightAt, and seed
 *
 * Returns
 * -------
 * fabric
 *     Object containing group, trafficLoops, sidewalkPaths, fountainPos,
 *     lampPositions, roadPolylines, setGrowth, setNight, stats, and dispose
 */
export function createBustlingCityFabric(options = {}) {
  const {
    districts = [],
    districtPositions = [],
    buildingFootprints = [],
    cityRadius = 42,
    heightAt = () => 0,
    seed = 42,
  } = options;

  const rng = createRng(seed);
  const tex = getZoningPbrTextures();
  const group = new THREE.Group();
  group.name = "bustling_city_fabric";

  const ownedGeometries = [];
  const ownedMaterials = [];

  const registerMesh = (batch, material, name, castShadow = true, receiveShadow = true) => {
    const geom = batch.build();
    if (!geom) return null;
    ownedGeometries.push(geom);
    const mesh = new THREE.Mesh(geom, material);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  };

  // Normalize obstacle footprints from hero buildings and district pads
  const obstacles = [];
  for (let i = 0; i < buildingFootprints.length; i += 1) {
    obstacles.push(buildingFootprints[i]);
  }
  for (let i = 0; i < districtPositions.length; i += 1) {
    const dp = districtPositions[i];
    if (dp && typeof dp.x === "number" && typeof dp.z === "number") {
      obstacles.push({ x: dp.x, z: dp.z, r: typeof dp.r === "number" ? dp.r : 5.5 });
    }
  }
  void districts;

  const sampleY = (x, z) => {
    const h = Number(heightAt(x, z));
    return Number.isFinite(h) ? h : 0;
  };

  // Shared PBR materials (never dispose shared textures from pbr-textures.js)
  const asphaltMat = createGuardedStandardMaterial({
    color: 0x3b4046,
    roughness: 0.92,
    metalness: 0.04,
    map: tex.asphaltMap,
    normalMap: tex.asphaltNormal,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const pavingMat = createGuardedStandardMaterial({
    color: 0xd0ccc2,
    roughness: 0.86,
    metalness: 0.04,
    map: tex.pavingMap,
    normalMap: tex.pavingNormal,
    vertexColors: true,
  });
  const markingMat = createGuardedStandardMaterial({
    color: 0xf0eee8,
    roughness: 0.72,
    metalness: 0.0,
    vertexColors: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const concreteMat = createGuardedStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.05,
    map: tex.concreteMap ?? tex.facadeMap,
    normalMap: tex.concreteNormal ?? tex.facadeNormal,
    roughnessMap: tex.concreteRoughness ?? tex.facadeRoughness,
    vertexColors: true,
  });
  const brickMat = createGuardedStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    map: tex.brickMap ?? tex.facadeMap,
    normalMap: tex.brickNormal ?? tex.facadeNormal,
    roughnessMap: tex.brickRoughness ?? tex.facadeRoughness,
    vertexColors: true,
  });
  const glassMat = createGuardedStandardMaterial({
    color: 0xffffff,
    roughness: 0.14,
    metalness: 0.82,
    vertexColors: true,
  });
  const trimMat = createGuardedStandardMaterial({
    color: 0xffffff,
    roughness: 0.56,
    metalness: 0.45,
    vertexColors: true,
  });
  const glowMat = createGuardedStandardMaterial({
    color: 0x364a60,
    emissive: new THREE.Color(0xffc470),
    emissiveIntensity: 0.0,
    roughness: 0.14,
    metalness: 0.45,
    vertexColors: false,
  });
  const waterMat = createGuardedStandardMaterial({
    color: 0x4b97b8,
    roughness: 0.12,
    metalness: 0.25,
    transparent: true,
    opacity: 0.86,
  });

  ownedMaterials.push(
    asphaltMat,
    pavingMat,
    markingMat,
    concreteMat,
    brickMat,
    glassMat,
    trimMat,
    glowMat,
    waterMat,
  );

  // Boulevard geometry parameters
  const outerRadius = cityRadius + 13;
  const outerWidth = 6.0;
  const innerRadius = Math.max(17, Math.round(cityRadius * 0.47));
  const innerWidth = 4.8;
  const avenueWidth = 4.4;
  const sidewalkWidth = 1.4;
  const plazaRadius = 6.2;

  const roadPolylines = [];
  const trafficLoops = [];
  const sidewalkPaths = [];
  const lampPositions = [];

  const innerRoadBatch = new GeometryBatch(true);
  const innerSidewalkBatch = new GeometryBatch(true);
  const innerMarkBatch = new GeometryBatch(true);
  const outerRoadBatch = new GeometryBatch(true);
  const outerSidewalkBatch = new GeometryBatch(true);
  const outerMarkBatch = new GeometryBatch(true);
  const lampBatch = new GeometryBatch(true);

  let roadSegments = 0;

  // Helper to build a circular boulevard ring with sidewalks, lane dashes, and streetlamps
  const buildRingRoad = (radius, width, segCount, targetRoad, targetWalk, targetMark, lampEvery, addLamps) => {
    const hw = width * 0.5;
    const centerPts = [];
    const polylinePts = [];
    const outerWalkPts = [];
    const innerWalkPts = [];
    let accumLen = 0;

    for (let i = 0; i <= segCount; i += 1) {
      const a0 = (i / segCount) * TWO_PI;
      const x = Math.cos(a0) * radius;
      const z = Math.sin(a0) * radius;
      const y = sampleY(x, z);
      centerPts.push({ x, y: y + 0.08, z });
      polylinePts.push({ x, z });

      const owR = radius + hw + sidewalkWidth * 0.5;
      const iwR = radius - hw - sidewalkWidth * 0.5;
      outerWalkPts.push({ x: Math.cos(a0) * owR, y: sampleY(Math.cos(a0) * owR, Math.sin(a0) * owR) + 0.16, z: Math.sin(a0) * owR });
      innerWalkPts.push({ x: Math.cos(a0) * iwR, y: sampleY(Math.cos(a0) * iwR, Math.sin(a0) * iwR) + 0.16, z: Math.sin(a0) * iwR });
    }

    for (let i = 0; i < segCount; i += 1) {
      const p1 = centerPts[i];
      const p2 = centerPts[i + 1];
      const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const u0 = accumLen * 0.16;
      const u1 = (accumLen + segLen) * 0.16;
      const y1 = p1.y - 0.02;
      const y2 = p2.y - 0.02;

      targetRoad.addStripQuad(p1.x, y1, p1.z, p2.x, y2, p2.z, hw, u0, u1, 0xffffff, width * 0.25);
      // Raised flanking granite sidewalks on both sides
      targetWalk.addSidewalkSegment(p1.x, y1 + 0.08, p1.z, p2.x, y2 + 0.08, p2.z, hw, sidewalkWidth, 0.28, u0, u1, 0xe8e4dc);
      targetWalk.addSidewalkSegment(p1.x, y1 + 0.08, p1.z, p2.x, y2 + 0.08, p2.z, -hw, sidewalkWidth, 0.28, u0, u1, 0xe8e4dc);

      // Dashed white center divider
      if (i % 2 === 0) {
        targetMark.addStripQuad(
          p1.x, y1 + 0.022, p1.z,
          p1.x + (p2.x - p1.x) * 0.62, y1 + (y2 - y1) * 0.62 + 0.022, p1.z + (p2.z - p1.z) * 0.62,
          0.09, 0, 1, 0xf2f0ea, 1,
        );
      }

      if (addLamps && i % lampEvery === 0) {
        const angle = (i / segCount) * TWO_PI;
        const lr = radius + hw + sidewalkWidth * 0.55;
        const lx = Math.cos(angle) * lr;
        const lz = Math.sin(angle) * lr;
        const ly = sampleY(lx, lz) + 0.14;
        addStreetlamp(lampBatch, lampPositions, lx, ly, lz, angle + Math.PI);
      }

      accumLen += segLen;
      roadSegments += 1;
    }

    trafficLoops.push({ points: centerPts, width, twoWay: true });
    roadPolylines.push({ points: polylinePts, halfWidth: hw + sidewalkWidth + 0.35 });
    sidewalkPaths.push({ points: outerWalkPts });
    sidewalkPaths.push({ points: innerWalkPts });
  };

  buildRingRoad(innerRadius, innerWidth, 48, innerRoadBatch, innerSidewalkBatch, innerMarkBatch, 4, true);
  buildRingRoad(outerRadius, outerWidth, 64, outerRoadBatch, outerSidewalkBatch, outerMarkBatch, 3, true);

  // Central civic plaza location chosen near center avoiding hero footprints
  const plazaCenter = findPlazaCenter(obstacles, plazaRadius, 12);
  const plazaY = sampleY(plazaCenter.x, plazaCenter.z);
  const fountainPos = { x: plazaCenter.x, y: plazaY + 0.16, z: plazaCenter.z };

  // 4 radial cross-avenues linking the plaza rim through the inner ring to the outer boulevard
  const avenueAngles = [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5];
  for (let ai = 0; ai < avenueAngles.length; ai += 1) {
    const angle = avenueAngles[ai];
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const startR = Math.max(plazaRadius + 1.2, Math.hypot(plazaCenter.x, plazaCenter.z) + plazaRadius * 0.45);
    const endR = outerRadius + 3.0;
    const hw = avenueWidth * 0.5;
    const steps = 14;
    const pts = [];
    const polyPts = [];
    const walkLeft = [];
    const walkRight = [];
    let accum = 0;

    for (let s = 0; s <= steps; s += 1) {
      const r = startR + ((endR - startR) * s) / steps;
      const x = cos * r;
      const z = sin * r;
      const y = sampleY(x, z);
      pts.push({ x, y: y + 0.08, z });
      polyPts.push({ x, z });
      const nx = -sin;
      const nz = cos;
      const wOff = hw + sidewalkWidth * 0.5;
      walkLeft.push({ x: x + nx * wOff, y: sampleY(x + nx * wOff, z + nz * wOff) + 0.16, z: z + nz * wOff });
      walkRight.push({ x: x - nx * wOff, y: sampleY(x - nx * wOff, z - nz * wOff) + 0.16, z: z - nz * wOff });
    }

    for (let s = 0; s < steps; s += 1) {
      const p1 = pts[s];
      const p2 = pts[s + 1];
      const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const u0 = accum * 0.16;
      const u1 = (accum + segLen) * 0.16;
      const y1 = p1.y - 0.015;
      const y2 = p2.y - 0.015;

      outerRoadBatch.addStripQuad(p1.x, y1, p1.z, p2.x, y2, p2.z, hw, u0, u1, 0xffffff, avenueWidth * 0.25);
      outerSidewalkBatch.addSidewalkSegment(p1.x, y1 + 0.08, p1.z, p2.x, y2 + 0.08, p2.z, hw, sidewalkWidth, 0.28, u0, u1, 0xe8e4dc);
      outerSidewalkBatch.addSidewalkSegment(p1.x, y1 + 0.08, p1.z, p2.x, y2 + 0.08, p2.z, -hw, sidewalkWidth, 0.28, u0, u1, 0xe8e4dc);

      // Dashed white center divider
      if (s % 2 === 0) {
        outerMarkBatch.addStripQuad(
          p1.x, y1 + 0.025, p1.z,
          p1.x + (p2.x - p1.x) * 0.58, y1 + (y2 - y1) * 0.58 + 0.025, p1.z + (p2.z - p1.z) * 0.58,
          0.08, 0, 1, 0xf2f0ea, 1,
        );
      }
      accum += segLen;
      roadSegments += 1;
    }

    // Zebra crosswalk stripes near inner and outer ring intersections
    const crosswalkRadii = [innerRadius + innerWidth * 0.5 + 1.0, outerRadius - outerWidth * 0.5 - 1.0];
    for (let ci = 0; ci < crosswalkRadii.length; ci += 1) {
      const cr = crosswalkRadii[ci];
      const cx = cos * cr;
      const cz = sin * cr;
      const cy = sampleY(cx, cz) + 0.095;
      const nx = -sin;
      const nz = cos;
      for (let st = -3; st <= 3; st += 1) {
        const off = st * 0.56;
        outerMarkBatch.addBox(cx + nx * off, cy, cz + nz * off, 0.28, 0.02, 1.35, -angle, 0xf4f2ec, 1);
      }
    }

    // Lamps flanking radial avenues
    for (let lr = innerRadius + 6.5; lr < outerRadius - 5.5; lr += 11.5) {
      const lx = cos * lr - sin * (hw + sidewalkWidth * 0.55);
      const lz = sin * lr + cos * (hw + sidewalkWidth * 0.55);
      addStreetlamp(lampBatch, lampPositions, lx, sampleY(lx, lz) + 0.14, lz, angle - Math.PI * 0.5);
    }

    trafficLoops.push({ points: pts, width: avenueWidth, twoWay: true });
    roadPolylines.push({ points: polyPts, halfWidth: hw + sidewalkWidth + 0.35 });
    sidewalkPaths.push({ points: walkLeft });
    sidewalkPaths.push({ points: walkRight });
  }

  // Central Civic Plaza & Sculpted Fountain
  const plazaGroup = new THREE.Group();
  plazaGroup.name = "civic_fountain_plaza";
  const plazaPavingBatch = new GeometryBatch(true);
  const plazaTrimBatch = new GeometryBatch(true);
  const plazaWaterBatch = new GeometryBatch(false);
  const plazaBrickBatch = new GeometryBatch(true);

  plazaPavingBatch.addCylinder(plazaCenter.x, plazaY - 0.16, plazaCenter.z, plazaRadius + 0.35, plazaRadius + 0.45, 0.28, 32, 0xd8d3c8);
  plazaPavingBatch.addCylinder(plazaCenter.x, plazaY + 0.04, plazaCenter.z, plazaRadius - 0.15, plazaRadius - 0.1, 0.12, 32, 0xe4dfd4);

  // Sculpted stone fountain basin & central pedestal
  plazaPavingBatch.addCylinder(plazaCenter.x, plazaY + 0.12, plazaCenter.z, 2.35, 2.5, 0.58, 24, 0xd0cbc0);
  plazaWaterBatch.addCylinder(plazaCenter.x, plazaY + 0.48, plazaCenter.z, 2.02, 2.02, 0.14, 24, 0x4b97b8);
  plazaPavingBatch.addCylinder(plazaCenter.x, plazaY + 0.16, plazaCenter.z, 0.48, 0.72, 1.25, 16, 0xded9cf);
  plazaPavingBatch.addCylinder(plazaCenter.x, plazaY + 1.28, plazaCenter.z, 0.92, 0.5, 0.28, 16, 0xe4e0d6);
  plazaWaterBatch.addCylinder(plazaCenter.x, plazaY + 1.48, plazaCenter.z, 0.06, 0.26, 0.85, 12, 0x8cd0e8);

  // Perimeter bollards
  const bollardCount = 12;
  const plazaWalkPts = [];
  for (let i = 0; i < bollardCount; i += 1) {
    const a = (i / bollardCount) * TWO_PI;
    const bx = plazaCenter.x + Math.cos(a) * (plazaRadius - 0.3);
    const bz = plazaCenter.z + Math.sin(a) * (plazaRadius - 0.3);
    plazaTrimBatch.addCylinder(bx, plazaY + 0.16, bz, 0.09, 0.11, 0.82, 8, 0x2b3036);
  }
  for (let i = 0; i <= 24; i += 1) {
    const a = (i / 24) * TWO_PI;
    const wx = plazaCenter.x + Math.cos(a) * (plazaRadius - 1.15);
    const wz = plazaCenter.z + Math.sin(a) * (plazaRadius - 1.15);
    plazaWalkPts.push({ x: wx, y: plazaY + 0.18, z: wz });
  }
  sidewalkPaths.push({ points: plazaWalkPts });

  // Warm timber benches facing the fountain
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * TWO_PI + 0.26;
    const bx = plazaCenter.x + Math.cos(a) * 3.75;
    const bz = plazaCenter.z + Math.sin(a) * 3.75;
    plazaBrickBatch.addBox(bx, plazaY + 0.44, bz, 1.5, 0.14, 0.52, -a + Math.PI * 0.5, 0x9b6b43, 0.4);
    plazaTrimBatch.addBox(bx, plazaY + 0.16, bz, 1.25, 0.28, 0.38, -a + Math.PI * 0.5, 0x2e3338, 0.4);
  }

  // Cafe umbrellas & bistro tables
  const umbrellaPalette = [0xb94f3b, 0xefe7d6, 0x2f604e, 0x3b5873];
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * TWO_PI + Math.PI * 0.25;
    const ux = plazaCenter.x + Math.cos(a) * 4.55;
    const uz = plazaCenter.z + Math.sin(a) * 4.55;
    plazaTrimBatch.addCylinder(ux, plazaY + 0.16, uz, 0.05, 0.06, 2.25, 8, 0x2f343a);
    plazaPavingBatch.addCylinder(ux, plazaY + 0.86, uz, 0.56, 0.56, 0.06, 12, 0xe8e2d6);
    plazaBrickBatch.addCylinder(ux, plazaY + 2.08, uz, 0.08, 1.28, 0.48, 8, umbrellaPalette[i % umbrellaPalette.length]);
  }

  const plazaPavingMesh = registerMesh(plazaPavingBatch, pavingMat, "plaza_paving", true, true);
  const plazaTrimMesh = registerMesh(plazaTrimBatch, trimMat, "plaza_trim", true, true);
  const plazaBrickMesh = registerMesh(plazaBrickBatch, brickMat, "plaza_furniture", true, true);
  const plazaWaterMesh = registerMesh(plazaWaterBatch, waterMat, "plaza_water", false, true);
  if (plazaPavingMesh) plazaGroup.add(plazaPavingMesh);
  if (plazaTrimMesh) plazaGroup.add(plazaTrimMesh);
  if (plazaBrickMesh) plazaGroup.add(plazaBrickMesh);
  if (plazaWaterMesh) plazaGroup.add(plazaWaterMesh);
  group.add(plazaGroup);

  // Road network growth groups
  const innerRoadGroup = new THREE.Group();
  innerRoadGroup.name = "inner_avenue_network";
  const irMesh = registerMesh(innerRoadBatch, asphaltMat, "inner_road_asphalt", false, true);
  const isMesh = registerMesh(innerSidewalkBatch, pavingMat, "inner_road_sidewalks", false, true);
  const imMesh = registerMesh(innerMarkBatch, markingMat, "inner_road_markings", false, true);
  if (irMesh) innerRoadGroup.add(irMesh);
  if (isMesh) innerRoadGroup.add(isMesh);
  if (imMesh) innerRoadGroup.add(imMesh);
  group.add(innerRoadGroup);

  const outerRoadGroup = new THREE.Group();
  outerRoadGroup.name = "outer_boulevard_network";
  const orMesh = registerMesh(outerRoadBatch, asphaltMat, "outer_road_asphalt", false, true);
  const osMesh = registerMesh(outerSidewalkBatch, pavingMat, "outer_road_sidewalks", false, true);
  const omMesh = registerMesh(outerMarkBatch, markingMat, "outer_road_markings", false, true);
  if (orMesh) outerRoadGroup.add(orMesh);
  if (osMesh) outerRoadGroup.add(osMesh);
  if (omMesh) outerRoadGroup.add(omMesh);
  group.add(outerRoadGroup);

  const lampGroup = new THREE.Group();
  lampGroup.name = "streetlamp_posts";
  const lampMesh = registerMesh(lampBatch, trimMat, "streetlamp_mesh", true, false);
  if (lampMesh) lampGroup.add(lampMesh);
  group.add(lampGroup);

  // 4 Growth Tiers for outward city expansion from growth = 0 to 1
  const createTierBatches = () => ({
    concrete: new GeometryBatch(true),
    brick: new GeometryBatch(true),
    glass: new GeometryBatch(true),
    trim: new GeometryBatch(true),
    glow: new GeometryBatch(true),
  });
  const tiers = [createTierBatches(), createTierBatches(), createTierBatches(), createTierBatches()];
  const tierGroups = tiers.map((_, idx) => {
    const tg = new THREE.Group();
    tg.name = `infill_tier_${idx}`;
    return tg;
  });

  // Track placed building circles to prevent overlapping infill structures
  const placedCircles = [];
  const maxInfillCount = 195;
  let infillBuildings = 0;

  const tryPlaceBuilding = (x, z, w, d, h, rotY, typeHint) => {
    if (infillBuildings >= maxInfillCount) return false;
    const rad = Math.hypot(w, d) * 0.44;
    if (Math.hypot(x - plazaCenter.x, z - plazaCenter.z) < plazaRadius + rad + 0.5) return false;
    if (overlapsObstacle(x, z, rad, obstacles, 0.45)) return false;
    if (isPointOnRoad(x, z, roadPolylines, rad * 0.65)) return false;

    for (let i = 0; i < placedCircles.length; i += 1) {
      const pc = placedCircles[i];
      if (Math.hypot(x - pc.x, z - pc.z) < pc.r + rad + 0.28) return false;
    }

    const distFromCenter = Math.hypot(x, z);
    const normR = clamp(distFromCenter / (outerRadius + 10), 0, 1);
    const growThreshold = clamp(0.08 + normR * 0.78 + (rng() - 0.5) * 0.14, 0.08, 0.96);

    let tierIndex = 3;
    if (growThreshold < 0.3) tierIndex = 0;
    else if (growThreshold < 0.55) tierIndex = 1;
    else if (growThreshold < 0.78) tierIndex = 2;

    const batches = tiers[tierIndex];
    const y0 = sampleY(x, z);
    if (typeHint === 0) {
      addOfficeBuilding(batches, x, y0, z, w, d, h, rotY, rng);
    } else if (typeHint === 1) {
      addBrickApartment(batches, x, y0, z, w, d, h, rotY, rng);
    } else {
      addPavilionCafe(batches, x, y0, z, w, d, h, rotY, rng);
    }

    placedCircles.push({ x, z, r: rad });
    infillBuildings += 1;
    return true;
  };

  // Ring 1: Dense inner core blocks between plaza and inner avenue ring
  const coreRadii = [plazaRadius + 3.6, innerRadius - 4.8];
  for (let ri = 0; ri < coreRadii.length; ri += 1) {
    const r = coreRadii[ri];
    if (r < plazaRadius + 2.2 || r > innerRadius - 3.2) continue;
    const count = Math.max(12, Math.floor((TWO_PI * r) / 4.4));
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * TWO_PI + ri * 0.16;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const w = 3.1 + rng() * 1.6;
      const d = 2.8 + rng() * 1.5;
      const roll = rng();
      const type = roll < 0.35 ? 0 : roll < 0.78 ? 1 : 2;
      const h = type === 0 ? 5.5 + rng() * 3.0 : type === 1 ? 4.0 + rng() * 2.5 : 2.8 + rng() * 1.7;
      tryPlaceBuilding(x, z, w, d, h, -a + Math.PI * 0.5, type);
    }
  }

  // Ring 2: Mid-city urban fabric between inner ring and outer boulevard
  const midStart = innerRadius + 6.2;
  const midEnd = outerRadius - 6.6;
  const midBands = 4;
  for (let bi = 0; bi < midBands; bi += 1) {
    const r = midStart + ((midEnd - midStart) * bi) / Math.max(1, midBands - 1);
    const count = Math.max(22, Math.floor((TWO_PI * r) / 4.6));
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * TWO_PI + bi * 0.08 + (rng() - 0.5) * 0.025;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const w = 3.2 + rng() * 1.9;
      const d = 3.0 + rng() * 1.6;
      const roll = rng();
      const type = roll < 0.42 ? 0 : roll < 0.84 ? 1 : 2;
      const h = type === 0 ? 5.2 + rng() * 3.0 : type === 1 ? 3.8 + rng() * 2.4 : 2.6 + rng() * 1.6;
      tryPlaceBuilding(x, z, w, d, h, -a + Math.PI * 0.5, type);
    }
  }

  // Ring 3: Outer boulevard frontage framing the ring road
  const outerFrontRadii = [outerRadius + 6.8, outerRadius + 11.8, outerRadius + 16.8];
  for (let ri = 0; ri < outerFrontRadii.length; ri += 1) {
    const r = outerFrontRadii[ri];
    const count = Math.max(28, Math.floor((TWO_PI * r) / 5.2));
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * TWO_PI + ri * 0.06 + (rng() - 0.5) * 0.02;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const w = 3.4 + rng() * 2.0;
      const d = 3.0 + rng() * 1.7;
      const roll = rng();
      const type = ri === 0 ? (roll < 0.36 ? 0 : roll < 0.82 ? 1 : 2) : roll < 0.22 ? 0 : roll < 0.86 ? 1 : 2;
      const h = type === 0 ? 4.2 + rng() * 2.2 : type === 1 ? 3.0 + rng() * 2.0 : 2.4 + rng() * 1.2;
      tryPlaceBuilding(x, z, w, d, h, -a + Math.PI * 0.5, type);
    }
  }

  // Build merged PBR meshes for each growth tier
  for (let i = 0; i < tiers.length; i += 1) {
    const tb = tiers[i];
    const tg = tierGroups[i];
    const mConcrete = registerMesh(tb.concrete, concreteMat, `infill_tier_${i}_concrete`, true, true);
    const mBrick = registerMesh(tb.brick, brickMat, `infill_tier_${i}_brick`, true, true);
    const mGlass = registerMesh(tb.glass, glassMat, `infill_tier_${i}_glass`, true, true);
    const mTrim = registerMesh(tb.trim, trimMat, `infill_tier_${i}_trim`, true, true);
    const mGlow = registerMesh(tb.glow, glowMat, `infill_tier_${i}_glow`, false, false);
    if (mConcrete) tg.add(mConcrete);
    if (mBrick) tg.add(mBrick);
    if (mGlass) tg.add(mGlass);
    if (mTrim) tg.add(mTrim);
    if (mGlow) tg.add(mGlow);
    group.add(tg);
  }

  const tierRanges = [
    [0.08, 0.32],
    [0.28, 0.56],
    [0.52, 0.78],
    [0.74, 0.96],
  ];

  /**
   * Drive outward urban growth animation from pure forest (0) to dense city (1).
   *
   * Parameters
   * ----------
   * t
   *     Normalized growth progress in [0, 1]
   */
  function setGrowth(t) {
    const g = clamp(Number.isFinite(t) ? t : 0, 0, 1);
    group.visible = g > 0.005;

    const plazaScale = smoothstep(0.02, 0.22, g);
    plazaGroup.visible = plazaScale > 0.005;
    plazaGroup.scale.set(1, Math.max(0.01, plazaScale), 1);

    const innerRoadScale = smoothstep(0.05, 0.28, g);
    innerRoadGroup.visible = innerRoadScale > 0.005;
    innerRoadGroup.scale.set(1, Math.max(0.01, innerRoadScale), 1);

    const outerRoadScale = smoothstep(0.18, 0.48, g);
    outerRoadGroup.visible = outerRoadScale > 0.005;
    outerRoadGroup.scale.set(1, Math.max(0.01, outerRoadScale), 1);

    const lampScale = smoothstep(0.22, 0.52, g);
    lampGroup.visible = lampScale > 0.005;
    lampGroup.scale.set(1, Math.max(0.01, lampScale), 1);

    for (let i = 0; i < tierGroups.length; i += 1) {
      const [e0, e1] = tierRanges[i];
      const s = smoothstep(e0, e1, g);
      tierGroups[i].visible = s > 0.005;
      tierGroups[i].scale.set(1, Math.max(0.01, s), 1);
    }
  }

  /**
   * Toggle warm glowing shopfronts and office windows between day and night.
   *
   * Parameters
   * ----------
   * isNight
   *     True for dusk/night illumination, false for daylight
   */
  function setNight(isNight) {
    glowMat.emissiveIntensity = isNight ? 1.35 : 0.0;
  }

  /**
   * Return summary metrics for tests, diagnostics, and scene telemetry.
   *
   * Returns
   * -------
   * summary
   *     Object containing infillBuildings, roadSegments, lamps, and plazaRadius
   */
  function stats() {
    return {
      infillBuildings,
      roadSegments,
      lamps: lampPositions.length,
      plazaRadius,
    };
  }

  /**
   * Dispose only geometries and materials created by this module, leaving
   * shared PBR textures intact.
   */
  function dispose() {
    for (let i = 0; i < ownedGeometries.length; i += 1) {
      ownedGeometries[i].dispose();
    }
    ownedGeometries.length = 0;
    for (let i = 0; i < ownedMaterials.length; i += 1) {
      ownedMaterials[i].dispose();
    }
    ownedMaterials.length = 0;
  }

  setGrowth(1.0);

  return {
    group,
    trafficLoops,
    sidewalkPaths,
    fountainPos,
    lampPositions,
    roadPolylines,
    setGrowth,
    setNight,
    stats,
    dispose,
  };
}

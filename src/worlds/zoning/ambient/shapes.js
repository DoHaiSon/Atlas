/**
 * Low-poly shapes for ambient life, each one merged geometry with vertex
 * colours (position, normal, color, non-indexed) so they can share one
 * BatchedMesh. Forward is +z, up is +y; flyers are centred on their body.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const C = new THREE.Color();

function paint(g, color) {
  const geo = g.index ? g.toNonIndexed() : g;
  if (geo !== g) g.dispose();
  geo.deleteAttribute("uv");
  geo.deleteAttribute("normal");
  C.set(color);
  const n = geo.getAttribute("position").count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) data.set([C.r, C.g, C.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return geo;
}

function box(w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return paint(g, color);
}

function tris(points, color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(points.flat()), 3));
  return paint(g, color);
}

function done(parts) {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function bird(body, wing, tip) {
  const span = 0.62;
  const parts = [
    box(0.1, 0.08, 0.42, 0, 0, 0.02, body),
    box(0.08, 0.08, 0.1, 0, 0.02, 0.26, body),
    tris([[0, 0, 0.12], [-span * 0.7, 0.14, -0.06], [0, 0, -0.1]], wing),
    tris([[0, 0, 0.12], [0, 0, -0.1], [span * 0.7, 0.14, -0.06]], wing),
    tris([[0, 0, -0.16], [-0.12, 0, -0.32], [0.12, 0, -0.32]], body),
  ];
  if (tip) {
    parts.push(tris([[-span * 0.7, 0.14, -0.06], [-span, 0.2, -0.1], [-span * 0.62, 0.13, -0.12]], tip));
    parts.push(tris([[span * 0.7, 0.14, -0.06], [span * 0.62, 0.13, -0.12], [span, 0.2, -0.1]], tip));
  } else {
    parts.push(tris([[-span * 0.7, 0.14, -0.06], [-span, 0.18, -0.12], [-span * 0.55, 0.12, -0.1]], wing));
    parts.push(tris([[span * 0.7, 0.14, -0.06], [span * 0.55, 0.12, -0.1], [span, 0.18, -0.12]], wing));
  }
  return done(parts);
}

function balloon(a, b) {
  const env = new THREE.SphereGeometry(1.5, 10, 7).toNonIndexed();
  env.deleteAttribute("uv");
  env.deleteAttribute("normal");
  env.scale(1, 1.18, 1);
  const pos = env.getAttribute("position");
  const colors = new Float32Array(pos.count * 3);
  const ca = new THREE.Color(a);
  const cb = new THREE.Color(b);
  for (let i = 0; i < pos.count; i += 3) {
    const x = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const z = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const stripe = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 10) % 2;
    const c = stripe ? ca : cb;
    for (let k = 0; k < 3; k += 1) colors.set([c.r, c.g, c.b], (i + k) * 3);
  }
  env.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const neck = paint(new THREE.CylinderGeometry(0.55, 0.3, 0.6, 8, 1, true).translate(0, -1.85, 0), b);
  const ropes = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.03, 0.75, 0.03, sx * 0.2, -2.45, sz * 0.2, "#57534e")));
  return done([env, neck, ...ropes, box(0.42, 0.34, 0.42, 0, -2.95, 0, "#92400e"), box(0.46, 0.06, 0.46, 0, -2.78, 0, "#78350f")]);
}

function plane() {
  return done([
    box(0.42, 0.42, 3, 0, 0, 0, "#f8fafc"),
    box(0.3, 0.3, 0.4, 0, -0.02, 1.65, "#e2e8f0"),
    box(0.44, 0.1, 2.6, 0, 0.06, 0, "#2563eb"),
    box(4, 0.07, 0.62, 0, -0.08, 0.1, "#f1f5f9"),
    box(1.4, 0.06, 0.36, 0, 0.12, -1.35, "#f1f5f9"),
    box(0.06, 0.62, 0.48, 0, 0.42, -1.3, "#dc2626"),
    box(0.2, 0.2, 0.5, -1, -0.22, 0.25, "#94a3b8"),
    box(0.2, 0.2, 0.5, 1, -0.22, 0.25, "#94a3b8"),
  ]);
}

function glider() {
  return done([
    box(0.22, 0.24, 1.8, 0, 0, 0.1, "#f8fafc"),
    box(0.16, 0.14, 0.3, 0, 0.1, 0.55, "#7dd3fc"),
    box(4.6, 0.04, 0.3, 0, 0.08, 0.2, "#f8fafc"),
    box(0.8, 0.04, 0.2, 0, 0.12, -0.75, "#f8fafc"),
    box(0.04, 0.38, 0.26, 0, 0.26, -0.72, "#f97316"),
  ]);
}

function kite(a, b) {
  return done([
    tris([[0, 0.7, 0], [-0.45, 0.12, 0], [0, 0.12, 0]], a),
    tris([[0, 0.7, 0], [0, 0.12, 0], [0.45, 0.12, 0]], b),
    tris([[-0.45, 0.12, 0], [0, -0.6, 0], [0, 0.12, 0]], b),
    tris([[0, 0.12, 0], [0, -0.6, 0], [0.45, 0.12, 0]], a),
    box(0.12, 0.06, 0.02, 0, -0.85, 0, a),
    box(0.12, 0.06, 0.02, 0.05, -1.1, 0, b),
    box(0.12, 0.06, 0.02, -0.02, -1.35, 0, a),
  ]);
}

function butterfly(wing, spot) {
  return done([
    box(0.025, 0.025, 0.12, 0, 0, 0, "#1c1917"),
    tris([[0, 0, 0.05], [-0.15, 0, 0.1], [-0.13, 0, -0.03]], wing),
    tris([[0, 0, 0.05], [-0.13, 0, -0.03], [0, 0, -0.04]], spot),
    tris([[0, 0, 0.05], [0.13, 0, -0.03], [0.15, 0, 0.1]], wing),
    tris([[0, 0, 0.05], [0, 0, -0.04], [0.13, 0, -0.03]], spot),
  ]);
}

function sheep() {
  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.09, 0.32, 0.09, sx * 0.18, 0.16, sz * 0.27, "#292524")));
  return done([
    box(0.52, 0.4, 0.78, 0, 0.5, 0, "#f5f5f4"),
    box(0.44, 0.12, 0.66, 0, 0.74, 0, "#fafaf9"),
    box(0.22, 0.24, 0.28, 0, 0.6, 0.48, "#292524"),
    box(0.26, 0.06, 0.08, 0, 0.66, 0.42, "#292524"),
    ...legs,
  ]);
}

function deer() {
  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.07, 0.55, 0.07, sx * 0.13, 0.27, sz * 0.32, "#57351f")));
  return done([
    box(0.36, 0.34, 0.9, 0, 0.72, 0, "#a16207"),
    box(0.16, 0.42, 0.16, 0, 1.02, 0.42, "#a16207", -0.35),
    box(0.17, 0.17, 0.3, 0, 1.24, 0.56, "#854d0e"),
    box(0.04, 0.26, 0.04, -0.07, 1.42, 0.5, "#e7e5e4", 0, 0, 0.35),
    box(0.04, 0.26, 0.04, 0.07, 1.42, 0.5, "#e7e5e4", 0, 0, -0.35),
    box(0.12, 0.1, 0.06, 0, 0.82, -0.46, "#fafaf9"),
    ...legs,
  ]);
}

function duck() {
  return done([
    box(0.28, 0.16, 0.44, 0, 0.06, 0, "#78716c"),
    box(0.22, 0.08, 0.3, 0, 0.16, -0.02, "#a8a29e"),
    box(0.14, 0.15, 0.15, 0, 0.24, 0.2, "#166534"),
    box(0.08, 0.04, 0.1, 0, 0.21, 0.31, "#f59e0b"),
    box(0.12, 0.06, 0.08, 0, 0.12, -0.25, "#57534e"),
  ]);
}

function heron() {
  return done([
    box(0.18, 0.22, 0.42, 0, 1.0, -0.02, "#94a3b8", -0.4),
    box(0.15, 0.05, 0.28, 0, 1.06, -0.26, "#64748b", -0.6),
    box(0.06, 0.46, 0.06, 0, 1.36, 0.22, "#e2e8f0", 0.35),
    box(0.1, 0.1, 0.16, 0, 1.6, 0.32, "#f1f5f9"),
    box(0.03, 0.03, 0.26, 0, 1.59, 0.5, "#facc15"),
    box(0.04, 0.85, 0.04, -0.06, 0.43, 0, "#475569"),
    box(0.04, 0.85, 0.04, 0.06, 0.43, 0.03, "#475569"),
  ]);
}

function fish() {
  return done([
    box(0.12, 0.16, 0.42, 0, 0, 0, "#cbd5e1"),
    box(0.1, 0.06, 0.3, 0, 0.07, 0, "#64748b"),
    tris([[0, 0, -0.2], [0, 0.14, -0.36], [0, -0.14, -0.36]], "#94a3b8"),
  ]);
}

/**
 * Every ambient shape by name.
 *
 * Returns
 * -------
 * shapes
 *     { name: BufferGeometry } for bird, gull, duck, heron, balloonA, balloonB, plane, glider,
 *     kiteA, kiteB, string, butterflyA/B/C, sheep, deer, fish. The caller disposes them.
 */
export function buildAmbientShapes() {
  return {
    bird: bird("#334155", "#475569"),
    gull: bird("#f8fafc", "#f1f5f9", "#475569"),
    duck: duck(),
    heron: heron(),
    balloonA: balloon("#ef4444", "#fde047"),
    balloonB: balloon("#2563eb", "#f8fafc"),
    plane: plane(),
    glider: glider(),
    kiteA: kite("#ef4444", "#facc15"),
    kiteB: kite("#7c3aed", "#22d3ee"),
    // A unit string from y 0 to 1; stretched between hand and kite.
    string: done([box(0.025, 1, 0.025, 0, 0.5, 0, "#f5f5f4")]),
    butterflyA: butterfly("#facc15", "#fb923c"),
    butterflyB: butterfly("#f8fafc", "#cbd5e1"),
    butterflyC: butterfly("#f97316", "#1c1917"),
    sheep: sheep(),
    deer: deer(),
    fish: fish(),
  };
}

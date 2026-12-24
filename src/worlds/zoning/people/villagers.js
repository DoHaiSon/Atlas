/**
 * People strolling round village squares in the land around the city: the
 * same human figure as the residents, one instanced mesh with the same
 * shader, filled in by the life layer as villages come into view.
 */
import * as THREE from "three";
import { BOTTOMS, HAIRS, RESIDENT_HEIGHT, SKINS, TOPS } from "./crowd.js";
import { createFigureMesh, figureGeometry, patchFigureMaterial, walkAngles } from "./figure.js";

/**
 * Heading of someone walking round a circle.
 *
 * Parameters
 * ----------
 * angle
 *     Position on the circle in radians (x = cos, z = sin).
 * clockwise
 *     True when the angle decreases as they walk.
 *
 * Returns
 * -------
 * yaw
 *     Rotation around y, 0 facing +z.
 */
export function circleHeading(angle, clockwise) {
  const dx = -Math.sin(angle) * (clockwise ? -1 : 1);
  const dz = Math.cos(angle) * (clockwise ? -1 : 1);
  return Math.atan2(dx, dz);
}

/**
 * Build the village walkers.
 *
 * Parameters
 * ----------
 * max
 *     Most people at once.
 *
 * Returns
 * -------
 * villagers
 *     { mesh, use(n), paint(k, rand), place(k, x, y, z, yaw, stride), hide(k),
 *     commit() } where rand returns numbers in [0, 1) and picks the clothes;
 *     use(n) draws only the first n people (none: no draw call).
 */
export function createVillagers(max) {
  const material = patchFigureMaterial(new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0 }));
  const mesh = createFigureMesh(figureGeometry(), Math.max(1, max), material);
  mesh.name = "zoning-life-villagers";
  const { attrs } = mesh.userData;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const c = new THREE.Color();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let k = 0; k < mesh.count; k += 1) mesh.setMatrixAt(k, zero);
  const pick = (list, rand) => list[Math.floor(rand() * list.length) % list.length];
  const max0 = mesh.count;
  const use = (n) => {
    mesh.count = Math.max(0, Math.min(max0, n));
    mesh.visible = mesh.count > 0;
  };
  use(0);
  return {
    mesh,
    use,
    paint(k, rand) {
      for (const [key, list] of [["skin", SKINS], ["hair", HAIRS], ["top", TOPS], ["bottom", BOTTOMS]]) {
        c.set(pick(list, rand));
        attrs[key].setXYZ(k, c.r, c.g, c.b);
        attrs[key].needsUpdate = true;
      }
    },
    place(k, x, y, z, yaw, stride) {
      e.set(0, yaw, 0);
      q.setFromEuler(e);
      p.set(x, y + Math.abs(Math.cos(stride)) * 0.012, z);
      s.setScalar(RESIDENT_HEIGHT);
      mesh.setMatrixAt(k, m.compose(p, q, s));
      const a = walkAngles(stride, 1);
      attrs.limbs.setXYZW(k, a[0], a[1], a[2], a[3]);
    },
    hide(k) {
      mesh.setMatrixAt(k, zero);
    },
    commit() {
      mesh.instanceMatrix.needsUpdate = true;
      attrs.limbs.needsUpdate = true;
    },
  };
}

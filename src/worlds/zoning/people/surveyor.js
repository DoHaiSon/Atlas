/**
 * The city planner you walk with: the same human figure as the residents,
 * in a hi-vis vest and hard hat with a clipboard. Limb pivots stay plain
 * Object3Ds in userData.parts, so the shared character controller animates
 * them as before; sync() copies their angles into the figure each frame.
 */
import * as THREE from "three";
import { buildFigureGeometry, createFigureMesh, patchFigureMaterial } from "./figure.js";

/** Same height as the kit avatar, so the camera and scooter still fit. */
export const SURVEYOR_HEIGHT = 1.7;

/**
 * Build the planner.
 *
 * Returns
 * -------
 * group
 *     THREE.Group facing +z, grounded at y = 0, with userData { builder,
 *     costume, parts: { leftLeg, rightLeg, leftArm, rightArm, head },
 *     sync(), dispose() }.
 */
export function buildSurveyor() {
  const group = new THREE.Group();
  group.name = "character-planner";
  const geometry = buildFigureGeometry({ hardHat: true, clipboard: true, vest: true });
  const material = patchFigureMaterial(new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 }));
  const mesh = createFigureMesh(geometry, 1, material);
  geometry.dispose();
  mesh.name = "planner-figure";
  mesh.setMatrixAt(0, new THREE.Matrix4().makeScale(SURVEYOR_HEIGHT, SURVEYOR_HEIGHT, SURVEYOR_HEIGHT));
  const { attrs } = mesh.userData;
  const c = new THREE.Color();
  for (const [key, hex] of [["skin", "#e3b08a"], ["hair", "#facc15"], ["top", "#f97316"], ["bottom", "#334155"]]) {
    c.set(hex);
    attrs[key].setXYZ(0, c.r, c.g, c.b);
  }
  mesh.castShadow = true;
  const depth = patchFigureMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false);
  mesh.customDepthMaterial = depth;
  group.add(mesh);

  const parts = {};
  for (const key of ["leftLeg", "rightLeg", "leftArm", "rightArm", "head"]) {
    parts[key] = new THREE.Object3D();
    parts[key].name = `planner-${key}`;
    group.add(parts[key]);
  }
  group.userData = {
    builder: "character",
    costume: "planner",
    parts,
    sync() {
      attrs.limbs.setXYZW(0, parts.leftLeg.rotation.x, parts.rightLeg.rotation.x, parts.leftArm.rotation.x, parts.rightArm.rotation.x);
      attrs.limbs.needsUpdate = true;
    },
    dispose() {
      depth.dispose();
    },
  };
  return group;
}

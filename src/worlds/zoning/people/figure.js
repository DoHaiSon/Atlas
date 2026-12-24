/**
 * One low-poly human figure, 1 unit tall, facing +z: shoes, legs, hips,
 * torso, neck, head with hair, arms and hands. Every vertex says which limb
 * it belongs to (aPart) and which colour it takes (aSlot), so one instanced
 * mesh draws a whole crowd, each person with their own clothes, and a small
 * vertex shader swings the limbs for the walk.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/** Limb ids carried in aPart. */
export const PART = Object.freeze({ body: 0, leftLeg: 1, rightLeg: 2, leftArm: 3, rightArm: 4 });
/** Colour slots carried in aSlot. */
export const SLOT = Object.freeze({ skin: 0, hair: 1, top: 2, bottom: 3, shoes: 4, light: 5 });
/** Pivot heights of the hips and shoulders (figure is 1 unit tall). */
export const HIP_Y = 0.5;
export const SHOULDER_Y = 0.8;

/**
 * Tag a part geometry with its limb and colour slot.
 */
function tagged(geo, part, slot, matrix) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (matrix) g.applyMatrix4(matrix);
  g.deleteAttribute("uv");
  const n = g.getAttribute("position").count;
  g.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setAttribute("aSlot", new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
  return g;
}

const M = new THREE.Matrix4();
const at = (x, y, z, sx = 1, sy = 1, sz = 1, rx = 0) =>
  M.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));

/**
 * Build the figure geometry.
 *
 * Parameters
 * ----------
 * options
 *     { hardHat, clipboard, vest, dress } adds a hard hat with a brim, a
 *     clipboard in the right hand, reflective vest bands, or a skirt.
 *
 * Returns
 * -------
 * geometry
 *     Non-indexed BufferGeometry with position, normal, aPart and aSlot.
 */
export function buildFigureGeometry(options = {}) {
  const parts = [];
  const add = (geo, part, slot, matrix) => {
    parts.push(tagged(geo, part, slot, matrix ? matrix.clone() : null));
    geo.dispose?.();
  };
  for (const [side, part] of [[-1, PART.leftLeg], [1, PART.rightLeg]]) {
    const x = side * 0.052;
    // Shoe, lower leg, upper leg.
    add(new THREE.BoxGeometry(0.068, 0.04, 0.115), part, SLOT.shoes, at(x, 0.02, 0.018));
    add(new THREE.CylinderGeometry(0.036, 0.029, 0.24, 6, 1, true), part, options.dress ? SLOT.skin : SLOT.bottom, at(x, 0.16, 0));
    add(new THREE.CylinderGeometry(0.05, 0.038, 0.24, 6, 1, true), part, SLOT.bottom, at(x, 0.38, 0));
  }
  if (options.dress) {
    add(new THREE.CylinderGeometry(0.1, 0.135, 0.22, 8), PART.body, SLOT.bottom, at(0, 0.41, 0, 1, 1, 0.8));
  }
  // Hips, torso (wider at the shoulders, flatter front to back), neck, head, hair.
  add(new THREE.CylinderGeometry(0.095, 0.1, 0.1, 8), PART.body, SLOT.bottom, at(0, 0.5, 0, 1, 1, 0.7));
  add(new THREE.CylinderGeometry(0.118, 0.092, 0.27, 8), PART.body, SLOT.top, at(0, 0.685, 0, 1, 1, 0.62));
  add(new THREE.SphereGeometry(0.118, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), PART.body, SLOT.top, at(0, 0.815, 0, 1, 0.32, 0.62));
  add(new THREE.CylinderGeometry(0.028, 0.032, 0.06, 6, 1, true), PART.body, SLOT.skin, at(0, 0.855, 0));
  add(new THREE.SphereGeometry(0.068, 8, 6), PART.body, SLOT.skin, at(0, 0.925, 0.004, 0.92, 1.12, 1));
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 4), PART.body, SLOT.skin, at(0, 0.915, 0.068, 1, 1, 1, Math.PI / 2));
  if (options.hardHat) {
    add(new THREE.SphereGeometry(0.076, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), PART.body, SLOT.hair, at(0, 0.945, 0, 1, 0.9, 1));
    add(new THREE.CylinderGeometry(0.095, 0.095, 0.012, 10), PART.body, SLOT.hair, at(0, 0.948, 0.012));
  } else {
    add(new THREE.SphereGeometry(0.073, 8, 4, 0, Math.PI * 2, 0, Math.PI / 1.85), PART.body, SLOT.hair, at(0, 0.935, -0.008, 0.96, 1.08, 1.02));
  }
  for (const [side, part] of [[-1, PART.leftArm], [1, PART.rightArm]]) {
    const x = side * 0.132;
    add(new THREE.CylinderGeometry(0.032, 0.027, 0.15, 6, 1, true), part, SLOT.top, at(x, 0.73, 0));
    add(new THREE.CylinderGeometry(0.026, 0.022, 0.14, 6, 1, true), part, SLOT.skin, at(x, 0.59, 0.004));
    add(new THREE.SphereGeometry(0.026, 6, 4), part, SLOT.skin, at(x, 0.51, 0.006, 0.8, 1.2, 1));
  }
  if (options.vest) {
    // Reflective bands round a hi-vis vest.
    for (const y of [0.62, 0.7]) add(new THREE.CylinderGeometry(0.108, 0.1, 0.018, 8), PART.body, SLOT.light, at(0, y, 0, 1, 1, 0.64));
  }
  if (options.clipboard) {
    add(new THREE.BoxGeometry(0.012, 0.13, 0.095), PART.rightArm, SLOT.shoes, at(0.155, 0.53, 0.05));
    add(new THREE.BoxGeometry(0.004, 0.11, 0.08), PART.rightArm, SLOT.light, at(0.162, 0.53, 0.05));
  }
  const merged = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

const geometryCache = new Map();
let depthMaterial = null;

/**
 * The figure geometry for a set of options, built once per page and shared
 * by every mount (meshes wrap its attributes, see createFigureMesh).
 *
 * Parameters
 * ----------
 * options
 *     As buildFigureGeometry().
 *
 * Returns
 * -------
 * geometry
 *     Shared BufferGeometry; never dispose it.
 */
export function figureGeometry(options = {}) {
  const key = ["hardHat", "clipboard", "vest", "dress"].map((k) => (options[k] ? 1 : 0)).join("");
  if (!geometryCache.has(key)) geometryCache.set(key, buildFigureGeometry(options));
  return geometryCache.get(key);
}

/**
 * Shadow material for figures, one per page. Scene clean-up does not reach a
 * customDepthMaterial, so it is kept rather than disposed on every remount,
 * which would compile its shader again.
 *
 * Returns
 * -------
 * material
 *     Patched MeshDepthMaterial; never dispose it.
 */
export function figureDepthMaterial() {
  if (!depthMaterial) {
    depthMaterial = patchFigureMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), false);
  }
  return depthMaterial;
}

/**
 * Limb angles of a walk at one phase of the stride.
 *
 * Parameters
 * ----------
 * phase
 *     Stride phase in radians.
 * amount
 *     0 standing, 1 full stride.
 *
 * Returns
 * -------
 * angles
 *     [leftLeg, rightLeg, leftArm, rightArm] in radians around x.
 */
export function walkAngles(phase, amount = 1) {
  const s = Math.sin(phase) * 0.55 * amount;
  return [s, -s, -s * 0.75, s * 0.75];
}

/**
 * Patch a MeshStandardMaterial so it bends limbs by the per-instance
 * attribute aLimbs (vec4 of angles) and colours each person from the
 * per-instance attributes iSkin, iHair, iTop and iBottom.
 *
 * Parameters
 * ----------
 * material
 *     MeshStandardMaterial (or MeshDepthMaterial for shadows).
 * withColour
 *     False for a depth material.
 *
 * Returns
 * -------
 * material
 *     The same material.
 */
export function patchFigureMaterial(material, withColour = true) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute float aPart;
attribute float aSlot;
attribute vec4 aLimbs;
${withColour ? "attribute vec3 iSkin;\nattribute vec3 iHair;\nattribute vec3 iTop;\nattribute vec3 iBottom;\nvarying vec3 vFigure;" : ""}
mat3 figureRot() {
  float a = 0.0;
  if (aPart > 0.5 && aPart < 1.5) a = aLimbs.x;
  else if (aPart > 1.5 && aPart < 2.5) a = aLimbs.y;
  else if (aPart > 2.5 && aPart < 3.5) a = aLimbs.z;
  else if (aPart > 3.5) a = aLimbs.w;
  float c = cos(a);
  float s = sin(a);
  return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c);
}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
{
  float pivot = aPart > 2.5 ? ${SHOULDER_Y.toFixed(3)} : ${HIP_Y.toFixed(3)};
  if (aPart > 0.5) {
    vec3 rel = transformed - vec3(0.0, pivot, 0.0);
    transformed = figureRot() * rel + vec3(0.0, pivot, 0.0);
  }
}
${
  withColour
    ? `vFigure = aSlot < 0.5 ? iSkin : aSlot < 1.5 ? iHair : aSlot < 2.5 ? iTop : aSlot < 3.5 ? iBottom : aSlot < 4.5 ? vec3(0.09, 0.08, 0.08) : vec3(0.93);`
    : ""
}`,
      );
    if (shader.vertexShader.includes("#include <beginnormal_vertex>")) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        "#include <beginnormal_vertex>\nif (aPart > 0.5) objectNormal = figureRot() * objectNormal;",
      );
    }
    if (withColour) {
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vFigure;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vFigure;");
    }
  };
  material.customProgramCacheKey = () => `atlas-figure-${withColour ? 1 : 0}`;
  material.needsUpdate = true;
  return material;
}

/**
 * Instanced figures with their per-instance attributes.
 *
 * Parameters
 * ----------
 * geometry
 *     figureGeometry() result (shared, not owned).
 * count
 *     Instances.
 * material
 *     Patched material.
 *
 * Returns
 * -------
 * mesh
 *     THREE.InstancedMesh; userData.attrs holds { limbs, skin, hair, top,
 *     bottom } InstancedBufferAttributes.
 */
export function createFigureMesh(geometry, count, material) {
  // A light wrapper over the shared attributes: nothing to copy per mount.
  const geo = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) geo.setAttribute(name, attr);
  geo.boundingSphere = geometry.boundingSphere?.clone() ?? null;
  const attrs = {
    limbs: new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4),
    skin: new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(0.8), 3),
    hair: new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(0.2), 3),
    top: new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(0.5), 3),
    bottom: new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(0.3), 3),
  };
  attrs.limbs.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("aLimbs", attrs.limbs);
  geo.setAttribute("iSkin", attrs.skin);
  geo.setAttribute("iHair", attrs.hair);
  geo.setAttribute("iTop", attrs.top);
  geo.setAttribute("iBottom", attrs.bottom);
  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.frustumCulled = false;
  mesh.userData.attrs = attrs;
  return mesh;
}

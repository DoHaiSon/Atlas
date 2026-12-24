/**
 * GPU side of the growing city. Every merged mesh keeps one draw call: each
 * vertex carries aGrow = (slot, baseY) and a small texture holds, per slot,
 * the height share, the window light and whether it stands at all. Changing
 * the year only rewrites that texture.
 */
import * as THREE from "three";

const ROW = 256;

/**
 * Tag a geometry so it follows one growth slot.
 *
 * Parameters
 * ----------
 * geo
 *     BufferGeometry (positions already in world space).
 * slot
 *     Slot index; 0 always stands at full height.
 * baseY
 *     Height the part grows up from.
 *
 * Returns
 * -------
 * geo
 *     The same geometry.
 */
export function tagGrowth(geo, slot = 0, baseY = 0) {
  const count = geo.getAttribute("position")?.count ?? 0;
  const data = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    data[i * 2] = slot;
    data[i * 2 + 1] = baseY;
  }
  geo.setAttribute("aGrow", new THREE.BufferAttribute(data, 2));
  return geo;
}

/**
 * Create the slot texture and the eased values behind it.
 *
 * Parameters
 * ----------
 * slotCount
 *     Number of slots including slot 0.
 *
 * Returns
 * -------
 * field
 *     { texture, setTarget(slot, scale, lit, visible), current(slot), step(dt, rate) -> changed,
 *       snap(), patch(material, { lit }), depthMaterial(), dispose() }.
 */
export function createGrowthField(slotCount) {
  const count = Math.max(1, slotCount);
  const rows = Math.ceil(count / ROW);
  const pixels = new Uint8Array(ROW * rows * 4);
  const texture = new THREE.DataTexture(pixels, ROW, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;

  // scale, lit, visible for each slot; start as today, everything standing.
  const cur = new Float32Array(count * 3).fill(1);
  const tgt = new Float32Array(count * 3).fill(1);
  const uniforms = { uGrowTex: { value: texture } };
  const owned = [];

  const write = () => {
    for (let i = 0; i < count; i += 1) {
      const o = i * 4;
      const visible = cur[i * 3 + 2] > 0.5;
      pixels[o] = Math.round(Math.max(0, Math.min(1, cur[i * 3])) * 255);
      pixels[o + 1] = Math.round(Math.max(0, Math.min(1, cur[i * 3 + 1])) * 255);
      pixels[o + 2] = visible ? 255 : 0;
      pixels[o + 3] = 255;
    }
    texture.needsUpdate = true;
  };
  write();

  const setTarget = (slot, scale, lit, visible) => {
    if (slot <= 0 || slot >= count) return;
    const o = slot * 3;
    tgt[o] = visible ? scale : 0;
    tgt[o + 1] = lit;
    tgt[o + 2] = visible ? 1 : 0;
  };

  /**
   * Ease current values toward the targets.
   *
   * Parameters
   * ----------
   * dt
   *     Seconds since the last frame; 0 snaps (no motion).
   * rate
   *     Easing speed, higher is faster.
   *
   * Returns
   * -------
   * changed
   *     True when the texture changed.
   */
  const step = (dt, rate = 4) => {
    let changed = false;
    const k = dt > 0 ? 1 - Math.exp(-dt * rate) : 1;
    for (let i = 1; i < count; i += 1) {
      const o = i * 3;
      const wantVisible = tgt[o + 2] > 0.5;
      // Appear from the ground; disappear after shrinking away.
      if (wantVisible && cur[o + 2] < 0.5) {
        cur[o + 2] = 1;
        cur[o] = Math.min(cur[o], 0.02);
        changed = true;
      }
      for (const c of [0, 1]) {
        const d = tgt[o + c] - cur[o + c];
        if (Math.abs(d) > 0.002) {
          cur[o + c] += d * k;
          changed = true;
        } else if (d !== 0) {
          cur[o + c] = tgt[o + c];
          changed = true;
        }
      }
      if (!wantVisible && cur[o + 2] > 0.5 && cur[o] <= 0.03) {
        cur[o + 2] = 0;
        changed = true;
      }
    }
    if (changed) write();
    return changed;
  };

  const snap = () => {
    cur.set(tgt);
    write();
  };

  const current = (slot) => ({ scale: cur[slot * 3], lit: cur[slot * 3 + 1], visible: cur[slot * 3 + 2] > 0.5 });

  /**
   * Make a material follow the slots.
   *
   * Parameters
   * ----------
   * material
   *     three.js material whose vertex shader has begin_vertex and project_vertex.
   * options
   *     { lit } multiplies emissive light by the slot's light value.
   *
   * Returns
   * -------
   * material
   *     The same material.
   */
  const patch = (material, { lit = false } = {}) => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uGrowTex = uniforms.uGrowTex;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
attribute vec2 aGrow;
uniform sampler2D uGrowTex;
varying float vGrowLit;
float growHidden;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
int growSlot = int(aGrow.x + 0.5);
vec4 growV = texelFetch(uGrowTex, ivec2(growSlot % ${ROW}, growSlot / ${ROW}), 0);
transformed.y = aGrow.y + (transformed.y - aGrow.y) * growV.r;
vGrowLit = growV.g;
growHidden = growV.b < 0.5 ? 1.0 : 0.0;`,
        )
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
if (growHidden > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
        );
      if (lit) {
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying float vGrowLit;")
          .replace(
            "#include <emissivemap_fragment>",
            "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vGrowLit;\ndiffuseColor.rgb *= 0.6 + 0.4 * vGrowLit;",
          );
      }
    };
    material.customProgramCacheKey = () => `atlas-grow-${lit ? 1 : 0}`;
    material.needsUpdate = true;
    return material;
  };

  /**
   * Shadow material that follows the slots, for meshes that cast shadows.
   *
   * Returns
   * -------
   * material
   *     Patched MeshDepthMaterial.
   */
  const depthMaterial = () => {
    const mat = patch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    owned.push(mat);
    return mat;
  };

  const dispose = () => {
    texture.dispose();
    for (const mat of owned) mat.dispose();
    owned.length = 0;
  };

  return { texture, setTarget, current, step, snap, patch, depthMaterial, dispose, count };
}

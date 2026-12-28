/**
 * GPU side of the growing city. Every merged mesh keeps one draw call: each
 * vertex carries aGrow = (slot, baseY) and a small float texture holds, per slot,
 * the height share, the window light, whether it stands at all and how far
 * it is built. Changing the month only rewrites that texture.
 *
 * A slot can also have a shape (setShape): "rise" builds it floor by floor
 * from its foundation, "extend" lays it from one end, like a road. Shaped
 * slots animate their build share over about RISE_SECONDS when they appear
 * and run it back when they go, so nothing pops in.
 */
import * as THREE from "three";

const ROW = 256;

/** Seconds a shaped slot takes to be built (or taken down) at normal speed. */
export const RISE_SECONDS = 1.5;
/** Seconds everything takes to settle after a jump on the timeline. */
export const SETTLE_SECONDS = 0.35;

/**
 * Height a building shows while it is built: whole floors, each one rising
 * quickly once the one below is done.
 *
 * Parameters
 * ----------
 * build
 *     Build share 0..1.
 * height
 *     Full height of the part.
 * floor
 *     Floor height.
 *
 * Returns
 * -------
 * shown
 *     Height that stands, at least a foundation slab.
 */
export function builtHeight(build, height, floor = 0.72) {
  if (build >= 0.996) return height;
  const fl = Math.max(0.01, floor);
  const c = Math.max(0, build) * height;
  const k = Math.floor(c / fl);
  const f = c / fl - k;
  const s = f <= 0.55 ? 0 : f >= 1 ? 1 : ((f - 0.55) / 0.45) ** 2 * (3 - 2 * ((f - 0.55) / 0.45));
  return Math.max(0.04, Math.min(height, (k + s) * fl));
}

/**
 * Move a build share toward its target at a steady speed.
 *
 * Parameters
 * ----------
 * current
 *     Build share now.
 * want
 *     1 to build, 0 to take down.
 * dt
 *     Seconds since the last frame.
 * seconds
 *     Time a whole build takes; taking down is a little faster.
 *
 * Returns
 * -------
 * value
 *     New build share.
 */
export function stepBuild(current, want, dt, seconds = RISE_SECONDS) {
  if (!(dt > 0)) return want;
  const speed = dt / Math.max(0.05, seconds);
  if (want > current) return Math.min(want, current + speed);
  return Math.max(want, current - speed * 1.6);
}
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
 *     { texture, setTarget(slot, scale, lit, visible), setShape(slot, shape), current(slot),
 *       step(dt, rate) -> changed, settle(seconds), snap(), patch(material, { lit }),
 *       depthMaterial(), dispose() }.
 */
export function createGrowthField(slotCount) {
  const count = Math.max(1, slotCount);
  const rows = Math.ceil(count / ROW);
  // One float texture, two halves: per slot (scale, lit, visible, build) at x < ROW, and its
  // shape at x + ROW: rise (height, floor, 0, -1) or extend (x, z, angle, length); zero is none.
  const W = ROW * 2;
  const pixels = new Float32Array(W * rows * 4);
  const texture = new THREE.DataTexture(pixels, W, rows, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const texelOf = (slot, half = 0) => ((Math.floor(slot / ROW) * W) + half * ROW + (slot % ROW)) * 4;
  const shaped = new Uint8Array(count);

  // scale, lit, visible for each slot; start as today, everything standing.
  const cur = new Float32Array(count * 3).fill(1);
  const tgt = new Float32Array(count * 3).fill(1);
  // Build share of shaped slots (1 for the rest).
  const build = new Float32Array(count).fill(1);
  const uniforms = { uGrowTex: { value: texture } };
  const owned = [];
  let settleLeft = 0;

  const write = () => {
    for (let i = 0; i < count; i += 1) {
      const o = texelOf(i);
      pixels[o] = Math.max(0, Math.min(1, cur[i * 3]));
      pixels[o + 1] = Math.max(0, Math.min(1, cur[i * 3 + 1]));
      pixels[o + 2] = cur[i * 3 + 2] > 0.5 ? 1 : 0;
      pixels[o + 3] = Math.max(0, Math.min(1, build[i]));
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
   * Give a slot a shape, so it is built rather than scaled in.
   *
   * Parameters
   * ----------
   * slot
   *     Slot index (not 0).
   * shape
   *     { rise: height, floor } builds floor by floor up from the slot's base;
   *     { extend: { x, z, dirX, dirZ, length } } lays it from (x, z) along the direction.
   */
  const setShape = (slot, shape) => {
    if (slot <= 0 || slot >= count || !shape) return;
    const o = texelOf(slot, 1);
    if (Number(shape.rise) > 0) {
      pixels.set([Number(shape.rise), Math.max(0.05, Number(shape.floor) || 0.72), 0, -1], o);
    } else if (shape.extend && Number(shape.extend.length) > 0) {
      const e = shape.extend;
      pixels.set([Number(e.x) || 0, Number(e.z) || 0, Math.atan2(Number(e.dirZ) || 0, Number(e.dirX) || 0), Number(e.length)], o);
    } else {
      return;
    }
    shaped[slot] = 1;
    texture.needsUpdate = true;
  };

  /**
   * Make the next moves fast, after a jump on the timeline.
   *
   * Parameters
   * ----------
   * seconds
   *     How long moves stay fast.
   */
  const settle = (seconds = SETTLE_SECONDS) => {
    settleLeft = Math.max(settleLeft, seconds);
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
    const fast = settleLeft > 0;
    if (dt > 0) settleLeft = Math.max(0, settleLeft - dt);
    const k = dt > 0 ? 1 - Math.exp(-dt * rate * (fast ? 4 : 1)) : 1;
    const seconds = fast ? SETTLE_SECONDS * 0.8 : RISE_SECONDS;
    for (let i = 1; i < count; i += 1) {
      const o = i * 3;
      const wantVisible = tgt[o + 2] > 0.5;
      if (shaped[i]) {
        // Built from a foundation, taken down the same way.
        if (wantVisible && cur[o + 2] < 0.5) {
          cur[o + 2] = 1;
          cur[o] = tgt[o];
          build[i] = 0;
          changed = true;
        }
        if (cur[o + 2] > 0.5) {
          const next = stepBuild(build[i], wantVisible ? 1 : 0, dt, seconds);
          if (next !== build[i]) {
            build[i] = next;
            changed = true;
          }
          if (!wantVisible && build[i] <= 0) {
            cur[o + 2] = 0;
            changed = true;
          }
        }
        for (const c of [0, 1]) {
          const want = c === 0 && !wantVisible ? cur[o] : tgt[o + c];
          const d = want - cur[o + c];
          if (Math.abs(d) > 0.002) {
            cur[o + c] += d * k;
            changed = true;
          } else if (d !== 0) {
            cur[o + c] = want;
            changed = true;
          }
        }
        continue;
      }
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
    for (let i = 1; i < count; i += 1) if (shaped[i]) build[i] = tgt[i * 3 + 2] > 0.5 ? 1 : 0;
    settleLeft = 0;
    write();
  };

  const current = (slot) => ({ scale: cur[slot * 3], lit: cur[slot * 3 + 1], visible: cur[slot * 3 + 2] > 0.5, build: build[slot] ?? 1 });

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
uniform highp sampler2D uGrowTex;
varying float vGrowLit;
float growHidden;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
int growSlot = int(aGrow.x + 0.5);
ivec2 growAt = ivec2(growSlot % ${ROW}, growSlot / ${ROW});
ivec2 growShapeAt = ivec2(growAt.x + ${ROW}, growAt.y);
vec4 growV = texelFetch(uGrowTex, growAt, 0);
growHidden = (growV.b < 0.5 || growV.r <= 0.001) ? 1.0 : 0.0;
if (growHidden > 0.5) {
  transformed = vec3(0.0, -50.0, 0.0);
} else {
  transformed.y = aGrow.y + (transformed.y - aGrow.y) * growV.r;
  if (growV.a < 0.996) {
    vec4 growS = texelFetch(uGrowTex, growShapeAt, 0);
    if (growS.a < 0.0) {
      // Rise: whole floors stand, the next one comes up once the last is done.
      float growH = growS.r * growV.r;
      float growF = max(growS.g * growV.r, 0.01);
      float growC = growV.a * growH / growF;
      float growK = floor(growC);
      float growTop = (growK + smoothstep(0.55, 1.0, growC - growK)) * growF;
      transformed.y = min(transformed.y, aGrow.y + clamp(growTop, 0.04, growH));
    } else if (growS.a > 0.0) {
      // Extend: what lies past the front waits at the front.
      vec2 growDir = vec2(cos(growS.b), sin(growS.b));
      float growAlong = dot(transformed.xz - growS.rg, growDir);
      float growFront = growV.a * growS.a;
      if (growAlong > growFront) transformed.xz -= growDir * (growAlong - growFront);
    }
  }
}
vGrowLit = growV.g;`,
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
    material.customProgramCacheKey = () => `atlas-grow2-${lit ? 1 : 0}`;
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

  const dispose = (release = (m) => m.dispose()) => {
    texture.dispose();
    for (const mat of owned) release(mat);
    owned.length = 0;
  };

  return { texture, setTarget, setShape, current, step, settle, settling: () => settleLeft > 0, snap, patch, depthMaterial, dispose, count };
}

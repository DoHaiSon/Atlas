/**
 * Window glass that catches the sky: a little of the current sky colour
 * (the same top and horizon colours the sky dome uses) is mixed into each
 * pane, more at grazing angles. No environment texture to download or
 * prefilter; lit windows at night keep their glow.
 */
import * as THREE from "three";

/**
 * Make the window materials of a building group reflect the sky.
 * Call after the growth patch, which it keeps.
 *
 * Parameters
 * ----------
 * group
 *     Building group; meshes with userData.growLit are the windows.
 * amount
 *     Strength of the reflection, 0 to 1.
 *
 * Returns
 * -------
 * glass
 *     { update(scene) } copying the sky colours from scene.background and
 *     scene.fog each frame.
 */
export function applySkyGlass(group, amount = 0.5) {
  const uniforms = {
    uGlassTop: { value: new THREE.Color("#9ccfff") },
    uGlassHorizon: { value: new THREE.Color("#dceeff") },
    uGlassAmount: { value: amount },
  };
  const done = new Set();
  group.traverse((o) => {
    if (!o.isMesh || !o.userData.growLit || !o.material || done.has(o.material)) return;
    const mat = o.material;
    done.add(mat);
    mat.roughness = 0.08;
    mat.metalness = 0.3;
    mat.envMapIntensity = 1.55;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prev === "function") prev(shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform vec3 uGlassTop;\nuniform vec3 uGlassHorizon;\nuniform float uGlassAmount;",
        )
        .replace(
          "#include <opaque_fragment>",
          `{
  vec3 gEye = normalize(vViewPosition);
  vec3 gN = normalize(normal);
  float gFres = pow(1.0 - clamp(dot(gN, gEye), 0.0, 1.0), 3.0);
  vec3 gWorld = inverseTransformDirection(reflect(-gEye, gN), viewMatrix);
  vec3 gSky = mix(uGlassHorizon, uGlassTop, smoothstep(-0.05, 0.6, gWorld.y));
  float gGlow = clamp(dot(totalEmissiveRadiance, vec3(0.333)) * 2.0, 0.0, 1.0);
  float gK = (0.16 + 0.55 * gFres) * uGlassAmount * (1.0 - 0.75 * gGlow);
  outgoingLight = mix(outgoingLight, gSky, gK);
}
#include <opaque_fragment>`,
        );
    };
    const prevKey = mat.customProgramCacheKey?.bind(mat);
    mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}-skyglass`;
    mat.needsUpdate = true;
  });
  return {
    update(scene) {
      if (scene?.background?.isColor) uniforms.uGlassTop.value.copy(scene.background);
      if (scene?.fog?.color) uniforms.uGlassHorizon.value.copy(scene.fog.color);
    },
  };
}

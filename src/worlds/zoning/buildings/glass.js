/**
 * Window glass that catches the sky: a little of the current sky colour
 * (the same top and horizon colours the sky dome uses) is mixed into each
 * pane with Fresnel reflection, subtle curtain-wall mullion sheen, and warm
 * interior office floor glow when the sky turns dark. No environment texture
 * to download or prefilter.
 */
import * as THREE from "three";

/**
 * Make the window materials of a building group reflect the sky, catch subtle
 * vertical curtain-wall mullion sheen, and radiate warm interior floor glow
 * at night. Call after the growth patch, which it keeps.
 *
 * Parameters
 * ----------
 * group
 *     Building group. Meshes with userData.growLit are the windows.
 * amount
 *     Strength of the reflection, 0 to 1.
 *
 * Returns
 * -------
 * glass
 *     Object with update(scene) copying the sky colours from scene.background
 *     and scene.fog each frame.
 */
export function applySkyGlass(group, amount = 0.5) {
  const uniforms = {
    uGlassTop: { value: new THREE.Color("#7eb8eb") },
    uGlassHorizon: { value: new THREE.Color("#c8dff5") },
    uGlassAmount: { value: amount },
  };
  const done = new Set();
  group.traverse((o) => {
    if (!o.isMesh || !o.userData.growLit || !o.material || done.has(o.material)) return;
    const mat = o.material;
    done.add(mat);
    mat.roughness = 0.08;
    mat.metalness = 0.34;
    mat.envMapIntensity = 1.65;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prev === "function") prev(shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vGlassLocal;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvGlassLocal = transformed;",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform vec3 uGlassTop;\nuniform vec3 uGlassHorizon;\nuniform float uGlassAmount;\nvarying vec3 vGlassLocal;",
        )
        .replace(
          "#include <opaque_fragment>",
          `{
  vec3 gEye = normalize(vViewPosition);
  vec3 gN = normalize(normal);
  float gNoV = clamp(dot(gN, gEye), 0.0, 1.0);
  float gFres = 0.06 + 0.94 * pow(1.0 - gNoV, 3.0);
  vec3 gWorld = inverseTransformDirection(reflect(-gEye, gN), viewMatrix);
  vec3 gSky = mix(uGlassHorizon, uGlassTop, smoothstep(-0.08, 0.55, gWorld.y));
  float gHorizSpec = smoothstep(0.06, 0.0, abs(gWorld.y - 0.04)) * 0.22;
  gSky += uGlassHorizon * gHorizSpec;

  float gMullionX = abs(fract((vGlassLocal.x + vGlassLocal.z) * 2.2) - 0.5);
  float gMullionSheen = smoothstep(0.42, 0.49, gMullionX);

  float gSkyLum = dot(uGlassHorizon, vec3(0.299, 0.587, 0.114));
  float gNight = 1.0 - smoothstep(0.18, 0.52, gSkyLum);
  float gFloorBand = smoothstep(0.2, 0.65, abs(fract(vGlassLocal.y * 1.45) - 0.5) * 2.0);
  float gRoomHash = fract(sin(floor(vGlassLocal.y * 1.45) * 19.7 + floor((vGlassLocal.x + vGlassLocal.z) * 2.2) * 37.3) * 43758.5453);
  float gRoomLit = step(0.32, gRoomHash) * (0.55 + 0.45 * gRoomHash);
  vec3 gWarmGlow = mix(vec3(1.0, 0.72, 0.38), vec3(1.0, 0.88, 0.66), gRoomHash);
  float gGlow = clamp(dot(totalEmissiveRadiance, vec3(0.333)) * 2.0, 0.0, 1.0);

  float gK = (0.14 + 0.62 * gFres + 0.06 * gMullionSheen) * uGlassAmount * (1.0 - 0.68 * gGlow);
  outgoingLight = mix(outgoingLight, gSky, clamp(gK, 0.0, 0.88));
  outgoingLight += gSky * gMullionSheen * (0.04 + 0.08 * gFres) * uGlassAmount;
  outgoingLight += gWarmGlow * gNight * (1.0 - gFloorBand * 0.55) * gRoomLit * (0.28 + 0.42 * gGlow);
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

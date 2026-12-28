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
    mat.roughness = 0.06;
    mat.metalness = 0.42;
    mat.envMapIntensity = 1.95;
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
  float gFres = 0.08 + 0.92 * pow(1.0 - gNoV, 3.2);
  vec3 gWorld = inverseTransformDirection(reflect(-gEye, gN), viewMatrix);
  vec3 gSky = mix(uGlassHorizon, uGlassTop, smoothstep(-0.06, 0.52, gWorld.y));
  float gHorizSpec = smoothstep(0.055, 0.0, abs(gWorld.y - 0.03)) * 0.28;
  float gZenithCatch = smoothstep(0.28, 0.85, gWorld.y) * 0.14;
  float gCloudVar = 0.94 + 0.06 * sin(gWorld.x * 5.0 + gWorld.z * 3.7);
  gSky = gSky * gCloudVar + uGlassHorizon * gHorizSpec + uGlassTop * gZenithCatch;

  float gMullionX = abs(fract((vGlassLocal.x + vGlassLocal.z) * 2.2) - 0.5);
  float gMullionSheen = smoothstep(0.43, 0.495, gMullionX);
  float gSpandrelY = abs(fract(vGlassLocal.y * 1.45) - 0.5);
  float gSpandrelLine = smoothstep(0.44, 0.5, gSpandrelY);

  float gSkyLum = dot(uGlassHorizon, vec3(0.299, 0.587, 0.114));
  float gDusk = 1.0 - smoothstep(0.22, 0.62, gSkyLum);
  float gNight = 1.0 - smoothstep(0.16, 0.46, gSkyLum);
  float gFloorBand = smoothstep(0.18, 0.62, gSpandrelY * 2.0);
  float gRoomHash = fract(sin(floor(vGlassLocal.y * 1.45) * 19.7 + floor((vGlassLocal.x + vGlassLocal.z) * 2.2) * 37.3) * 43758.5453);
  float gRoomLit = step(0.30, gRoomHash) * (0.52 + 0.48 * gRoomHash);
  vec3 gWarmGlow = mix(vec3(1.0, 0.70, 0.36), vec3(0.98, 0.89, 0.72), gRoomHash);
  float gGlow = clamp(dot(totalEmissiveRadiance, vec3(0.333)) * 2.0, 0.0, 1.0);

  float gK = (0.18 + 0.72 * gFres + 0.08 * gMullionSheen) * uGlassAmount * (1.0 - 0.64 * gGlow);
  outgoingLight = mix(outgoingLight, gSky, clamp(gK, 0.0, 0.92));
  outgoingLight += gSky * gMullionSheen * (0.05 + 0.10 * gFres) * uGlassAmount;
  outgoingLight *= 1.0 - gSpandrelLine * 0.12 * uGlassAmount;
  float gInteriorGain = mix(0.16 * gDusk, 0.34, gNight) + 0.40 * gGlow * gDusk;
  outgoingLight += gWarmGlow * (1.0 - gFloorBand * 0.52) * gRoomLit * gInteriorGain;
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

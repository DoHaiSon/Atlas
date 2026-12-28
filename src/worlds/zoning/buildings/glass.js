/**
 * Window glass that catches the sky with Schlick Fresnel reflection, subtle
 * HDRI cloud streaks, sun-glint sheen, interior depth variation, and discrete
 * per-apartment nighttime room lighting with slow live switching over time.
 * No environment texture to download or prefilter.
 */
import * as THREE from "three";

/**
 * Make the window materials of a building group reflect the sky, catch subtle
 * curtain-wall mullion sheen and sun glint during the day, and radiate
 * randomized per-apartment interior light at night. Call after the growth
 * patch, which it keeps.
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
 *     Object with update(scene, elapsed) copying the sky colours from
 *     scene.background and scene.fog and advancing optional uTime each frame.
 */
export function applySkyGlass(group, amount = 0.5) {
  const uniforms = {
    uGlassTop: { value: new THREE.Color("#7eb8eb") },
    uGlassHorizon: { value: new THREE.Color("#c8dff5") },
    uGlassAmount: { value: amount },
    uTime: { value: 0 },
  };
  const done = new Set();
  group.traverse((o) => {
    if (!o.isMesh || !o.userData.growLit || !o.material || done.has(o.material)) return;
    const mat = o.material;
    done.add(mat);
    mat.roughness = 0.05;
    mat.metalness = 0.36;
    mat.envMapIntensity = 2.15;
    const prev = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      if (typeof prev === "function") prev(shader, renderer);
      if (shader.uniforms.uTime && uniforms.uTime === shader.uniforms.uTime) {
        Object.assign(shader.uniforms, uniforms);
      } else {
        shader.uniforms.uGlassTop = uniforms.uGlassTop;
        shader.uniforms.uGlassHorizon = uniforms.uGlassHorizon;
        shader.uniforms.uGlassAmount = uniforms.uGlassAmount;
        if (!shader.uniforms.uTime) {
          shader.uniforms.uTime = uniforms.uTime;
        }
      }
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vGlassLocal;\nvarying vec3 vGlassWorld;",
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
vGlassLocal = transformed;
vec4 gWorldPos = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  gWorldPos = instanceMatrix * gWorldPos;
#endif
gWorldPos = modelMatrix * gWorldPos;
vGlassWorld = gWorldPos.xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
uniform vec3 uGlassTop;
uniform vec3 uGlassHorizon;
uniform float uGlassAmount;
#ifndef ATLAS_UTIME_DECLARED
#define ATLAS_UTIME_DECLARED
uniform float uTime;
#endif
varying vec3 vGlassLocal;
varying vec3 vGlassWorld;`,
        )
        .replace(
          "#include <opaque_fragment>",
          `{
  vec3 gEye = normalize(vViewPosition);
  vec3 gN = normalize(normal);
  float gNoV = clamp(dot(gN, gEye), 0.0, 1.0);
  float gF0 = 0.06;
  float gFres = gF0 + (1.0 - gF0) * pow(1.0 - gNoV, 4.5);
  vec3 gWorld = inverseTransformDirection(reflect(-gEye, gN), viewMatrix);

  // HDRI-style multi-band sky and soft cloud reflection
  vec3 gSky = mix(uGlassHorizon, uGlassTop, smoothstep(-0.08, 0.56, gWorld.y));
  float gHorizSpec = smoothstep(0.065, 0.0, abs(gWorld.y - 0.03)) * 0.34;
  float gZenithCatch = smoothstep(0.24, 0.88, gWorld.y) * 0.16;
  float gCloudA = sin(gWorld.x * 5.2 + gWorld.z * 3.4) * cos(gWorld.z * 4.1 - gWorld.x * 2.1);
  float gCloudB = sin(gWorld.x * 11.7 - gWorld.z * 8.3 + 1.4);
  float gCloudMask = smoothstep(0.18, 0.72, gCloudA * 0.65 + gCloudB * 0.35) * smoothstep(0.02, 0.32, gWorld.y);
  gSky = gSky * (0.94 + 0.06 * gCloudA) + uGlassHorizon * gHorizSpec + uGlassTop * gZenithCatch;
  gSky = mix(gSky, mix(uGlassHorizon, vec3(0.95, 0.97, 1.0), 0.65), gCloudMask * 0.24);

  // Clean sun-glint sheen on reflective panes
  vec3 gSunDir = normalize(vec3(0.55, 0.68, 0.48));
  float gSunDot = max(dot(normalize(gWorld), gSunDir), 0.0);
  float gSunGlint = pow(gSunDot, 28.0) * 0.42 + pow(gSunDot, 96.0) * 0.65;

  // Fine skyscraper curtain-wall mullion and spandrel cues with narrow crisp panes
  float gPaneU = fract((vGlassWorld.x + vGlassWorld.z) * 2.4);
  float gPaneV = fract(vGlassWorld.y * 1.45);
  float gMaskU = smoothstep(0.08, 0.13, gPaneU) * (1.0 - smoothstep(0.87, 0.92, gPaneU));
  float gMaskV = smoothstep(0.14, 0.19, gPaneV) * (1.0 - smoothstep(0.83, 0.88, gPaneV));
  float gPaneMask = gMaskU * gMaskV;
  float gFrameMask = 1.0 - gPaneMask;

  // Fine mullion sheen along dark vertical frames
  float gMullionX = abs(fract((vGlassLocal.x + vGlassLocal.z) * 2.4) - 0.5);
  float gMullionSheen = smoothstep(0.44, 0.495, gMullionX);
  float gSpandrelY = abs(fract(vGlassLocal.y * 1.45) - 0.5);
  float gSpandrelLine = smoothstep(0.42, 0.5, gSpandrelY);

  // Discrete world-space skyscraper bay hashing
  vec3 gCell = floor(vec3(vGlassWorld.x * 2.4, vGlassWorld.y * 1.45, vGlassWorld.z * 2.4));
  float gCellHash = fract(sin(dot(gCell, vec3(127.1, 311.7, 74.7))) * 43758.5453123);
  float gCellHash2 = fract(sin(dot(gCell + vec3(17.3, 5.9, 29.1), vec3(269.5, 183.3, 41.9))) * 43758.5453123);

  // Subtle daytime interior room depth tint so glass is never a flat slab
  float gRoomDepth = 0.65 + 0.35 * gCellHash2;
  vec3 gInteriorTint = mix(vec3(0.06, 0.09, 0.14), vec3(0.15, 0.19, 0.25), gCellHash) * gRoomDepth;

  // Sky luminance drives dusk and night transition
  float gSkyLum = dot(uGlassHorizon, vec3(0.299, 0.587, 0.114));
  float gDusk = 1.0 - smoothstep(0.22, 0.62, gSkyLum);
  float gNight = 1.0 - smoothstep(0.16, 0.46, gSkyLum);

  // Selective per-room night palette:
  // ~72% deep dark twilight reflective glass, ~28% lit rooms
  // (~12% warm gold, ~8% crisp white, ~5% warm amber, ~3% rare magenta/cyan accent)
  vec3 gWarmGold = vec3(1.0, 0.824, 0.502);
  vec3 gCoolWhite = vec3(0.894, 0.937, 1.0);
  vec3 gAmber = vec3(1.0, 0.612, 0.259);
  vec3 gAccentMag = vec3(0.95, 0.45, 0.88);
  vec3 gAccentCyan = vec3(0.361, 0.910, 1.0);
  vec3 gRoomCol = vec3(0.0);
  float gIsLit = 0.0;
  if (gCellHash >= 0.97) {
    gRoomCol = mix(gAccentCyan, gAccentMag, step(0.5, gCellHash2));
    gIsLit = 1.0;
  } else if (gCellHash >= 0.92) {
    gRoomCol = gAmber;
    gIsLit = 1.0;
  } else if (gCellHash >= 0.84) {
    gRoomCol = gCoolWhite;
    gIsLit = 1.0;
  } else if (gCellHash >= 0.72) {
    gRoomCol = gWarmGold;
    gIsLit = 1.0;
  }

  // Slow living room switching over uTime for a subtle subset of rooms
  float gSwitchRate = 0.06 + 0.10 * gCellHash2;
  float gSwitchWave = sin(uTime * gSwitchRate + gCellHash2 * 62.8318);
  float gDynamicRoom = step(0.82, gCellHash2);
  float gLiveSwitch = mix(1.0, smoothstep(-0.3, 0.3, gSwitchWave), gDynamicRoom);

  // Subtle vertical blind gradient inside each lit window pane
  float gBlind = mix(0.64, 1.0, smoothstep(0.16, 0.82, gPaneV));
  float gHdrLevel = mix(1.75, 2.55, gCellHash2);
  float gRoomGain = gHdrLevel * gBlind * gLiveSwitch;

  float gReflMix = clamp((0.20 + 0.78 * gFres + 0.08 * gMullionSheen) * uGlassAmount, 0.0, 0.94);
  vec3 gBasePane = mix(outgoingLight, gInteriorTint, 0.38 * (1.0 - gNight));
  outgoingLight = mix(gBasePane, gSky, gReflMix);
  outgoingLight += gSky * gMullionSheen * (0.06 + 0.11 * gFres) * uGlassAmount;
  outgoingLight += mix(uGlassHorizon, vec3(1.0, 0.97, 0.90), 0.6) * gSunGlint * (0.35 + 0.65 * gFres) * (1.0 - gNight * 0.85);
  // Darken floor spandrels and thin mullions between crisp panes
  outgoingLight *= 1.0 - gSpandrelLine * 0.22 * uGlassAmount;
  outgoingLight *= mix(1.0, 0.20, gFrameMask * mix(0.55, 0.88, gNight));

  float gNightGain = mix(0.32 * gDusk, 1.0, gNight);
  outgoingLight += gRoomCol * gIsLit * gPaneMask * gRoomGain * gNightGain;
}
#include <opaque_fragment>`,
        );
    };
    const prevKey = mat.customProgramCacheKey?.bind(mat);
    mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}-skyglass`;
    mat.needsUpdate = true;
  });
  return {
    update(scene, elapsed) {
      if (scene?.background?.isColor) uniforms.uGlassTop.value.copy(scene.background);
      if (scene?.fog?.color) uniforms.uGlassHorizon.value.copy(scene.fog.color);
      if (Number.isFinite(elapsed)) uniforms.uTime.value = elapsed;
    },
  };
}

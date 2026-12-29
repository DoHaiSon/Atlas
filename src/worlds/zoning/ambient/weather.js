/**
 * Deterministic procedural weather system for the zoning metropolis.
 * Supports clear (normal), sunny, sunrise, sunset, wind, rain, snow, and storm
 * modes with instanced rain streaks, falling snowflakes, tiny raindrop splash
 * ripples, drifting wind streaks and leaves, sun glow halos, and lightning.
 */
import * as THREE from "three";

const VALID_MODES = Object.freeze(
  new Set(["clear", "sunny", "sunrise", "sunset", "wind", "rain", "storm", "snow"]),
);

const WIND_STRENGTH_BY_MODE = Object.freeze({
  clear: 0.15,
  sunny: 0.12,
  sunrise: 0.18,
  sunset: 0.2,
  wind: 0.75,
  rain: 0.65,
  storm: 1.0,
  snow: 0.35,
});

const WETNESS_BY_MODE = Object.freeze({
  clear: 0,
  sunny: 0,
  sunrise: 0,
  sunset: 0,
  wind: 0,
  rain: 0.85,
  storm: 1.0,
  snow: 0,
});

const ATMOSPHERE_BY_MODE = Object.freeze({
  sunny: Object.freeze({
    id: "sunny",
    sunColor: 0xfff3c4,
    sunIntensityDay: 1.45,
    sunIntensityNight: 1.0,
    sunPos: Object.freeze([38, 66, 28]),
    hemiSky: 0x9cd2ff,
    hemiGround: 0x6f7f64,
    fogColorDay: 0xcbe4fa,
    fogColorNight: 0x1a263e,
    discColor: 0xfff5c0,
    haloColor: 0xffdd78,
    discPos: Object.freeze([62, 68, 46]),
    discRadius: 5.5,
    haloRadius: 18,
  }),
  sunrise: Object.freeze({
    id: "sunrise",
    sunColor: 0xffb88c,
    sunIntensityDay: 1.25,
    sunIntensityNight: 0.92,
    sunPos: Object.freeze([76, 18, 22]),
    hemiSky: 0xffc8a8,
    hemiGround: 0x5c4a48,
    fogColorDay: 0xf4cfb8,
    fogColorNight: 0x3b2a3e,
    discColor: 0xffdec2,
    haloColor: 0xff8c66,
    discPos: Object.freeze([88, 17, 26]),
    discRadius: 7.5,
    haloRadius: 28,
  }),
  sunset: Object.freeze({
    id: "sunset",
    sunColor: 0xff9458,
    sunIntensityDay: 1.22,
    sunIntensityNight: 0.95,
    sunPos: Object.freeze([-78, 16, -22]),
    hemiSky: 0xf29f85,
    hemiGround: 0x4c3740,
    fogColorDay: 0xe6ae92,
    fogColorNight: 0x362238,
    discColor: 0xffcf99,
    haloColor: 0xff6e40,
    discPos: Object.freeze([-90, 15, -26]),
    discRadius: 8.5,
    haloRadius: 32,
  }),
});

const RAIN_COUNT = 1200;
const SNOW_COUNT = 1400;
const SNOWDRIFT_COUNT = 72;
const SPLASH_COUNT = 240;
const PUDDLE_COUNT = 64;
const WIND_COUNT = 140;

const RAIN_TOP_Y = 48;
const RAIN_BOTTOM_Y = 0.15;
const SNOW_TOP_Y = 46;
const SNOW_BOTTOM_Y = 0.2;
const SNOWDRIFT_GROUND_Y = 0.165;
const SPLASH_GROUND_Y = 0.168;
const PUDDLE_GROUND_Y = 0.166;
const LIGHTNING_TOP_Y = 65;
const LIGHTNING_FLASH_DURATION = 0.22;
const LIGHTNING_MAIN_SEGMENTS = 14;
const LIGHTNING_BRANCH_COUNT = 3;
const LIGHTNING_BRANCH_SEGMENTS = 3;
const LIGHTNING_TOTAL_SEGMENTS =
  LIGHTNING_MAIN_SEGMENTS + LIGHTNING_BRANCH_COUNT * LIGHTNING_BRANCH_SEGMENTS;

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const REUSABLE_MAT4 = new THREE.Matrix4();
const REUSABLE_POS = new THREE.Vector3();
const REUSABLE_QUAT = new THREE.Quaternion();
const REUSABLE_SCALE = new THREE.Vector3();
const REUSABLE_EULER = new THREE.Euler();
const REUSABLE_DIR = new THREE.Vector3();
const REUSABLE_COLOR = new THREE.Color();

/**
 * Create a deterministic Mulberry32 pseudorandom number generator.
 *
 * Parameters
 * ----------
 * seed
 *     Integer seed value
 *
 * Returns
 * -------
 * rng
 *     Function returning repeatable floats in [0, 1)
 */
function createRng(seed) {
  let state = (seed | 0) >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Select the weather mode deterministically from a seed or valid override.
 * Distribution favors normal clear weather (40 percent clear, 10 percent
 * sunny, 10 percent sunrise, 10 percent sunset, 6 percent wind, 9 percent
 * rain, 8 percent snow, and 7 percent storm).
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic pseudorandom generator
 * modeOverride
 *     Optional explicit mode name overriding the seeded selection
 *
 * Returns
 * -------
 * mode
 *     One of "clear", "sunny", "sunrise", "sunset", "wind", "rain", "storm", or "snow"
 */
function pickWeatherMode(rng, modeOverride) {
  if (typeof modeOverride === "string" && VALID_MODES.has(modeOverride)) {
    return modeOverride;
  }
  const roll = rng();
  if (roll < 0.4) return "clear";
  if (roll < 0.5) return "sunny";
  if (roll < 0.6) return "sunrise";
  if (roll < 0.7) return "sunset";
  if (roll < 0.76) return "wind";
  if (roll < 0.85) return "rain";
  if (roll < 0.93) return "snow";
  return "storm";
}

/**
 * Compute a multi-pulse lightning flash intensity envelope in [0, 1].
 *
 * Parameters
 * ----------
 * progress
 *     Normalized elapsed fraction inside the flash duration [0, 1]
 *
 * Returns
 * -------
 * intensity
 *     Envelope multiplier for bolt opacity and directional flash light
 */
function lightningEnvelope(progress) {
  if (progress <= 0 || progress >= 1) return 0;
  if (progress < 0.18) {
    return 1 - (progress / 0.18) * 0.25;
  }
  if (progress < 0.34) {
    return 0.18;
  }
  if (progress < 0.56) {
    return 0.92 * (1 - (progress - 0.34) / 0.45);
  }
  const tail = (progress - 0.56) / 0.44;
  return Math.max(0, 0.32 * (1 - tail) * (1 - tail));
}

/**
 * Create a crossed-plane tapered rain-streak geometry with UVs where v=0 is
 * the leading bottom tip and v=1 is the trailing top tail.
 *
 * Parameters
 * ----------
 * length
 *     Total streak length along the local Y axis
 * halfWidth
 *     Half width of the streak near its refractive leading head
 *
 * Returns
 * -------
 * geometry
 *     BufferGeometry containing two perpendicular tapered ribbon planes
 */
function createRainStreakGeometry(length, halfWidth = 0.032) {
  const halfH = length * 0.5;
  const tipW = halfWidth * 0.58;
  const tailW = halfWidth * 0.14;

  // Two crossed quads along XY and ZY planes so streaks read from all azimuths
  const positions = new Float32Array([
    // Plane 1 (XY)
    -tipW, -halfH, 0,
     tipW, -halfH, 0,
     tailW, halfH, 0,
    -tipW, -halfH, 0,
     tailW, halfH, 0,
    -tailW, halfH, 0,
    // Plane 2 (ZY)
    0, -halfH, -tipW,
    0, -halfH,  tipW,
    0,  halfH,  tailW,
    0, -halfH, -tipW,
    0,  halfH,  tailW,
    0,  halfH, -tailW,
  ]);

  const uvs = new Float32Array([
    // Plane 1
    0, 0,
    1, 0,
    1, 1,
    0, 0,
    1, 1,
    0, 1,
    // Plane 2
    0, 0,
    1, 0,
    1, 1,
    0, 0,
    1, 1,
    0, 1,
  ]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Create a custom ShaderMaterial for translucent tapered rain streaks that
 * brighten at the leading tip and catch warm streetlight tones near ground.
 *
 * Parameters
 * ----------
 * mode
 *     Active weather mode ("rain" or "storm")
 * isNight
 *     True for twilight or night palette, false for daylight palette
 *
 * Returns
 * -------
 * material
 *     Configured additive ShaderMaterial
 */
function createRainStreakMaterial(mode, isNight) {
  const isStorm = mode === "storm";
  const baseOpacity = isStorm ? (isNight ? 0.62 : 0.52) : isNight ? 0.48 : 0.4;
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: baseOpacity },
      uColorTip: {
        value: new THREE.Color(isNight ? 0xcfe8ff : 0xeef6ff),
      },
      uColorTail: {
        value: new THREE.Color(isNight ? 0x6288b8 : 0x9ab4cf),
      },
      uWarmTint: {
        value: new THREE.Color(isNight ? 0xffc882 : 0xdde9f5),
      },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vWorldY;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldY = worldPos.y;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColorTip;
      uniform vec3 uColorTail;
      uniform vec3 uWarmTint;

      varying vec2 vUv;
      varying float vWorldY;

      void main() {
        float across = 1.0 - abs(vUv.x * 2.0 - 1.0);
        float core = pow(max(0.0, across), 1.45);
        float head = smoothstep(0.0, 0.08, vUv.y);
        float tail = pow(max(0.0, 1.0 - vUv.y), 1.9);
        float tipGlow = smoothstep(0.26, 0.02, vUv.y);

        vec3 baseCol = mix(uColorTail, uColorTip, tipGlow * 0.85 + 0.15);
        float warmFactor = smoothstep(14.0, 1.5, vWorldY) * 0.35;
        vec3 finalCol = mix(baseCol, uWarmTint, warmFactor);

        float alpha = core * head * tail * uOpacity;
        if (alpha < 0.008) discard;
        gl_FragColor = vec4(finalCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Create a custom ShaderMaterial for animated concentric rain ripple rings.
 *
 * Parameters
 * ----------
 * mode
 *     Active weather mode ("rain" or "storm")
 * isNight
 *     True for twilight or night palette, false for daylight palette
 *
 * Returns
 * -------
 * material
 *     Configured additive ShaderMaterial driven by per-instance aPhase
 */
function createSplashRippleMaterial(mode, isNight) {
  const isStorm = mode === "storm";
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: isStorm ? (isNight ? 0.42 : 0.34) : isNight ? 0.34 : 0.28 },
      uColor: { value: new THREE.Color(isNight ? 0x9ac6f0 : 0xc8dcf0) },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        vUv = uv;
        vPhase = aPhase;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying float vPhase;

      void main() {
        float dist = length(vUv - 0.5) * 2.0;
        float r1 = vPhase;
        float r2 = max(0.0, vPhase - 0.32);

        float ring1 = smoothstep(0.06, 0.0, abs(dist - r1));
        float ring2 = smoothstep(0.05, 0.0, abs(dist - r2)) * step(0.32, vPhase) * 0.55;

        float fade1 = (1.0 - vPhase) * (1.0 - vPhase);
        float fade2 = max(0.0, 1.0 - r2);
        float intensity = ring1 * fade1 + ring2 * fade2 * 0.6;

        float alpha = intensity * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(uColor * (0.85 + 0.3 * ring1), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
}

/**
 * Create a custom ShaderMaterial simulating ray-traced Fresnel reflections
 * and animated rain ripples across wet street puddles.
 *
 * Parameters
 * ----------
 * isNight
 *     True for twilight or night palette, false for daylight palette
 * wetness
 *     Surface wetness factor in [0, 1]
 *
 * Returns
 * -------
 * material
 *     Configured transparent ShaderMaterial for instanced puddle pools
 */
function createPuddleMaterial(isNight, wetness) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNight: { value: isNight ? 1.0 : 0.0 },
      uWetness: { value: wetness },
      uSkyTop: { value: new THREE.Color(isNight ? 0x1a284c : 0x7e9ab8) },
      uSkyHorizon: { value: new THREE.Color(isNight ? 0x5c6d96 : 0xcad8e6) },
      uLightWarm: { value: new THREE.Color(0xffb45c) },
      uLightCyan: { value: new THREE.Color(0x5ae0ff) },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      varying vec2 vUv;
      varying float vSeed;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform float uWetness;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uLightWarm;
      uniform vec3 uLightCyan;

      varying vec2 vUv;
      varying float vSeed;
      varying vec3 vWorldPos;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float angle = atan(p.y, p.x);
        float warp = 0.78
          + 0.14 * sin(angle * 3.0 + vSeed * 6.2831)
          + 0.09 * cos(angle * 5.0 - vSeed * 11.4);
        float d = length(p) / warp;
        float edge = 1.0 - smoothstep(0.62, 1.0, d);
        if (edge < 0.01) discard;

        // Animated multi-center rain ripples distorting surface normal
        vec2 c1 = vec2(sin(vSeed * 19.3) * 0.28, cos(vSeed * 27.1) * 0.28);
        vec2 c2 = vec2(cos(vSeed * 13.7) * 0.34, sin(vSeed * 31.9) * 0.24);
        float d1 = length(p - c1);
        float d2 = length(p - c2);
        float w1 = sin(d1 * 28.0 - uTime * 5.2 + vSeed * 9.0) * exp(-d1 * 2.4);
        float w2 = sin(d2 * 24.0 - uTime * 4.4 + vSeed * 15.0) * exp(-d2 * 2.2);
        float ripple = (w1 + w2) * 0.055;

        vec3 N = normalize(vec3(
          ripple * (p.x - c1.x) * 4.0 + w2 * 0.035,
          1.0,
          ripple * (p.y - c1.y) * 4.0 + w1 * 0.035
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.24 + 0.76 * pow(1.0 - ndotv, 3.0);

        // Sky gradient reflection mirrored on the wet pool
        vec3 R = reflect(-V, N);
        float skyT = clamp(R.y * 1.45, 0.0, 1.0);
        vec3 skyRef = mix(uSkyHorizon, uSkyTop, skyT);

        // Stretched warm amber and cyan streetlight reflections on wet asphalt
        float streakCoord = p.x * 2.2 + R.x * 1.8 + sin(vSeed * 7.3) * 0.4;
        float streakBreak = 0.65 + 0.35 * sin(p.y * 18.0 + uTime * 3.1 + w1 * 6.0);
        float warmStreak = exp(-streakCoord * streakCoord * 9.0) * streakBreak;
        float cyanCoord = p.x * 2.0 - R.x * 1.5 - cos(vSeed * 11.7) * 0.5;
        float cyanStreak = exp(-cyanCoord * cyanCoord * 11.0) * (0.6 + 0.4 * cos(p.y * 16.0 - uTime * 2.6 + w2 * 5.0));

        float warmMix = step(0.32, fract(vSeed * 4.37));
        vec3 streetRef = mix(uLightCyan * cyanStreak, uLightWarm * warmStreak, warmMix);
        streetRef += (uLightCyan * cyanStreak * 0.38) * warmMix;
        streetRef *= mix(0.28, 1.05, uNight);

        vec3 baseDark = mix(vec3(0.14, 0.17, 0.22), vec3(0.03, 0.05, 0.09), uNight);
        vec3 col = mix(baseDark, skyRef, fresnel * 0.85) + streetRef * (0.35 + 0.65 * fresnel);

        float rippleSpec = pow(max(0.0, abs(w1 + w2)), 1.6) * mix(0.22, 0.42, uNight);
        col += vec3(0.75, 0.88, 1.0) * rippleSpec;

        float alpha = edge * fresnel * uWetness * mix(0.34, 0.52, uNight);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.56));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Create a custom ShaderMaterial for soft circular camera-facing snowflakes
 * tinted crisp snow-white and subtle ice-blue.
 *
 * Parameters
 * ----------
 * isNight
 *     True for twilight or night palette, false for daylight palette
 *
 * Returns
 * -------
 * material
 *     Configured transparent ShaderMaterial for instanced snowflakes
 */
function createSnowflakeMaterial(isNight) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: isNight ? 0.9 : 0.85 },
      uColorCore: { value: new THREE.Color(isNight ? 0xf2f8ff : 0xffffff) },
      uColorEdge: { value: new THREE.Color(isNight ? 0xaad4ff : 0xdcecff) },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aTint;
      varying vec2 vUv;
      varying float vTint;

      void main() {
        vUv = uv;
        vTint = aTint;
        vec3 center = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 worldPos = center + (right * position.x + up * position.y) * aSize;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColorCore;
      uniform vec3 uColorEdge;
      varying vec2 vUv;
      varying float vTint;

      void main() {
        float dist = length(vUv - 0.5) * 2.0;
        if (dist > 1.0) discard;
        float soft = 1.0 - smoothstep(0.18, 1.0, dist);
        float core = 1.0 - smoothstep(0.0, 0.55, dist);
        vec3 col = mix(uColorEdge, uColorCore, core * 0.8 + (1.0 - vTint) * 0.2);
        float alpha = soft * soft * uOpacity;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Create a custom ShaderMaterial for subtle ground snowdrifts and frost
 * patches during snow weather mode.
 *
 * Parameters
 * ----------
 * isNight
 *     True for twilight or night palette, false for daylight palette
 *
 * Returns
 * -------
 * material
 *     Configured transparent ShaderMaterial for instanced snowdrifts
 */
function createSnowdriftMaterial(isNight) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: { value: isNight ? 0.34 : 0.46 },
      uColorCenter: { value: new THREE.Color(isNight ? 0xcadcf2 : 0xf4f9ff) },
      uColorRim: { value: new THREE.Color(isNight ? 0x7a9cc2 : 0xcde0f5) },
    },
    vertexShader: /* glsl */ `
      attribute float aSeed;
      varying vec2 vUv;
      varying float vSeed;

      void main() {
        vUv = uv;
        vSeed = aSeed;
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      uniform vec3 uColorCenter;
      uniform vec3 uColorRim;
      varying vec2 vUv;
      varying float vSeed;

      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float angle = atan(p.y, p.x);
        float warp = 0.8
          + 0.12 * sin(angle * 3.0 + vSeed * 6.2831)
          + 0.08 * cos(angle * 5.0 - vSeed * 9.7);
        float d = length(p) / warp;
        float mask = 1.0 - smoothstep(0.35, 1.0, d);
        if (mask < 0.01) discard;
        vec3 col = mix(uColorRim, uColorCenter, mask);
        gl_FragColor = vec4(col, mask * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
    blending: THREE.NormalBlending,
  });
}

/**
 * Create a glowing sun disc and soft horizon halo for sunny, sunrise, and sunset modes.
 *
 * Parameters
 * ----------
 * atmosphere
 *     Atmosphere preset from ATMOSPHERE_BY_MODE.
 * isNight
 *     True when dark theme is active.
 * ownedGeometries
 *     Array collecting geometries for disposal.
 * ownedMaterials
 *     Array collecting materials for disposal.
 *
 * Returns
 * -------
 * sunGlow
 *     Object with group, discMat, and haloMat.
 */
function createSunGlow(atmosphere, isNight, ownedGeometries, ownedMaterials) {
  const glowGroup = new THREE.Group();
  glowGroup.name = `weather_sun_glow_${atmosphere.id}`;
  glowGroup.position.set(atmosphere.discPos[0], atmosphere.discPos[1], atmosphere.discPos[2]);

  const discGeo = new THREE.SphereGeometry(atmosphere.discRadius, 20, 14);
  ownedGeometries.push(discGeo);
  const discMat = new THREE.MeshBasicMaterial({
    color: atmosphere.discColor,
    transparent: true,
    opacity: isNight ? 0.8 : 0.92,
    fog: false,
    depthWrite: false,
  });
  ownedMaterials.push(discMat);
  const discMesh = new THREE.Mesh(discGeo, discMat);
  discMesh.name = "weather_sun_disc";
  glowGroup.add(discMesh);

  const haloGeo = new THREE.PlaneGeometry(atmosphere.haloRadius * 2, atmosphere.haloRadius * 2);
  ownedGeometries.push(haloGeo);
  const haloMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(atmosphere.haloColor) },
      uOpacity: { value: isNight ? 0.42 : 0.55 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec2 scale = vec2(
          length(modelMatrix[0].xyz),
          length(modelMatrix[1].xyz)
        );
        mvPos.xy += position.xy * scale;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float d = length(vUv - 0.5) * 2.0;
        float glow = exp(-d * d * 4.2) * (1.0 - smoothstep(0.6, 1.0, d));
        if (glow < 0.008) discard;
        gl_FragColor = vec4(uColor, glow * uOpacity);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  ownedMaterials.push(haloMat);
  const haloMesh = new THREE.Mesh(haloGeo, haloMat);
  haloMesh.name = "weather_sun_halo";
  haloMesh.frustumCulled = false;
  glowGroup.add(haloMesh);

  return { group: glowGroup, discMat, haloMat };
}

/**
 * Build a deterministic ambient weather system with rain, falling snow,
 * puddle splashes, drifting wind streaks or leaves, sun glow halos, and
 * periodic storm lightning.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing seed, radius, isNight, reducedMotion,
 *     and optional modeOverride
 *
 * Returns
 * -------
 * weather
 *     Weather controller exposing group, mode, wetness, windStrength,
 *     atmosphere, setNight, update, stats, and dispose
 */
export function createWeatherSystem({
  seed = 42,
  radius = 72,
  isNight = true,
  reducedMotion = false,
  modeOverride = null,
} = {}) {
  const rng = createRng((Number(seed) | 0) ^ 0x51a7b3d);
  const mode = pickWeatherMode(rng, modeOverride);
  const windStrength = WIND_STRENGTH_BY_MODE[mode];
  const wetness = WETNESS_BY_MODE[mode];
  const atmosphere = ATMOSPHERE_BY_MODE[mode] ?? null;

  const hasRain = mode === "rain" || mode === "storm";
  const hasSnow = mode === "snow";
  const hasWind = mode === "wind" || mode === "rain" || mode === "storm";
  const hasLightning = mode === "storm";

  const group = new THREE.Group();
  group.name = "zoning_weather_system";

  const ownedGeometries = [];
  const ownedMaterials = [];

  let nightState = Boolean(isNight);
  let lastReduced = Boolean(reducedMotion);
  let internalClock = 0;

  const sunGlow = atmosphere
    ? createSunGlow(atmosphere, nightState, ownedGeometries, ownedMaterials)
    : null;
  if (sunGlow) {
    group.add(sunGlow.group);
  }

  // Deterministic horizontal wind direction normalized in XZ
  const windAngle = rng() * Math.PI * 2;
  const windDirX = Math.cos(windAngle);
  const windDirZ = Math.sin(windAngle);

  const rainSpeedY = mode === "storm" ? 56 : 42;
  const rainDriftSpeed = (mode === "storm" ? 18 : 9.5) * windStrength;

  // Rain streaks (1 draw call via InstancedMesh)
  let rainMesh = null;
  let rainMat = null;
  let rainState = null;

  if (hasRain) {
    const rainGeo = createRainStreakGeometry(mode === "storm" ? 2.45 : 1.95, mode === "storm" ? 0.036 : 0.03);
    ownedGeometries.push(rainGeo);

    rainMat = createRainStreakMaterial(mode, nightState);
    ownedMaterials.push(rainMat);

    rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, RAIN_COUNT);
    rainMesh.name = "weather_rain_streaks";
    rainMesh.frustumCulled = false;

    const px = new Float32Array(RAIN_COUNT);
    const py = new Float32Array(RAIN_COUNT);
    const pz = new Float32Array(RAIN_COUNT);
    const speedScale = new Float32Array(RAIN_COUNT);
    const lengthScale = new Float32Array(RAIN_COUNT);

    REUSABLE_DIR.set(-windDirX * rainDriftSpeed, rainSpeedY, -windDirZ * rainDriftSpeed).normalize();
    REUSABLE_QUAT.setFromUnitVectors(UP_AXIS, REUSABLE_DIR);

    for (let i = 0; i < RAIN_COUNT; i += 1) {
      const r = Math.sqrt(rng()) * radius;
      const theta = rng() * Math.PI * 2;
      px[i] = Math.cos(theta) * r;
      py[i] = RAIN_BOTTOM_Y + rng() * (RAIN_TOP_Y - RAIN_BOTTOM_Y);
      pz[i] = Math.sin(theta) * r;
      speedScale[i] = 0.8 + rng() * 0.45;
      lengthScale[i] = 0.78 + rng() * 0.55;

      REUSABLE_POS.set(px[i], py[i], pz[i]);
      REUSABLE_SCALE.set(1, lengthScale[i], 1);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      rainMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    rainMesh.instanceMatrix.needsUpdate = true;
    rainState = { px, py, pz, speedScale, lengthScale };
    group.add(rainMesh);
  }

  // Falling snowflakes (1 draw call via InstancedMesh)
  let snowMesh = null;
  let snowMat = null;
  let snowState = null;

  if (hasSnow) {
    const snowGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    const flakeSizes = new Float32Array(SNOW_COUNT);
    const flakeTints = new Float32Array(SNOW_COUNT);

    snowMat = createSnowflakeMaterial(nightState);
    ownedMaterials.push(snowMat);

    const px = new Float32Array(SNOW_COUNT);
    const py = new Float32Array(SNOW_COUNT);
    const pz = new Float32Array(SNOW_COUNT);
    const fallSpeed = new Float32Array(SNOW_COUNT);
    const flutterPhase = new Float32Array(SNOW_COUNT);
    const flutterFreq = new Float32Array(SNOW_COUNT);
    const flutterAmp = new Float32Array(SNOW_COUNT);

    REUSABLE_QUAT.identity();
    REUSABLE_SCALE.set(1, 1, 1);

    for (let i = 0; i < SNOW_COUNT; i += 1) {
      const r = Math.sqrt(rng()) * radius;
      const theta = rng() * Math.PI * 2;
      px[i] = Math.cos(theta) * r;
      py[i] = SNOW_BOTTOM_Y + rng() * (SNOW_TOP_Y - SNOW_BOTTOM_Y);
      pz[i] = Math.sin(theta) * r;
      fallSpeed[i] = 4.5 + rng() * 4.0;
      flutterPhase[i] = rng() * Math.PI * 2;
      flutterFreq[i] = 0.7 + rng() * 1.4;
      flutterAmp[i] = 0.7 + rng() * 1.4;
      flakeSizes[i] = 0.16 + rng() * 0.24;
      flakeTints[i] = rng();
    }

    snowGeo.setAttribute("aSize", new THREE.InstancedBufferAttribute(flakeSizes, 1));
    snowGeo.setAttribute("aTint", new THREE.InstancedBufferAttribute(flakeTints, 1));
    ownedGeometries.push(snowGeo);

    snowMesh = new THREE.InstancedMesh(snowGeo, snowMat, SNOW_COUNT);
    snowMesh.name = "weather_snowflakes";
    snowMesh.frustumCulled = false;

    for (let i = 0; i < SNOW_COUNT; i += 1) {
      REUSABLE_POS.set(px[i], py[i], pz[i]);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      snowMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    snowMesh.instanceMatrix.needsUpdate = true;
    snowState = { px, py, pz, fallSpeed, flutterPhase, flutterFreq, flutterAmp };
    group.add(snowMesh);
  }

  // Subtle ground snowdrifts and frost accents (1 draw call via InstancedMesh)
  let snowdriftMesh = null;
  let snowdriftMat = null;

  if (hasSnow) {
    const driftGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    driftGeo.rotateX(-Math.PI * 0.5);
    const driftSeeds = new Float32Array(SNOWDRIFT_COUNT);
    for (let i = 0; i < SNOWDRIFT_COUNT; i += 1) {
      driftSeeds[i] = rng();
    }
    driftGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(driftSeeds, 1));
    ownedGeometries.push(driftGeo);

    snowdriftMat = createSnowdriftMaterial(nightState);
    ownedMaterials.push(snowdriftMat);

    snowdriftMesh = new THREE.InstancedMesh(driftGeo, snowdriftMat, SNOWDRIFT_COUNT);
    snowdriftMesh.name = "weather_snowdrifts";
    snowdriftMesh.frustumCulled = false;

    for (let i = 0; i < SNOWDRIFT_COUNT; i += 1) {
      const r = (0.08 + Math.sqrt(rng()) * 0.8) * radius;
      const theta = rng() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const sx = 2.6 + rng() * 5.4;
      const sz = 2.0 + rng() * 4.6;
      REUSABLE_POS.set(x, SNOWDRIFT_GROUND_Y + (i % 5) * 0.0002, z);
      REUSABLE_EULER.set(0, rng() * Math.PI * 2, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.set(sx, 1, sz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      snowdriftMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    snowdriftMesh.instanceMatrix.needsUpdate = true;
    group.add(snowdriftMesh);
  }

  // Wet-street specular reflection puddles (1 draw call via InstancedMesh)
  let puddleMesh = null;
  let puddleMat = null;
  let puddleTime = 0;

  if (hasRain) {
    const puddleGeo = new THREE.PlaneGeometry(1, 1, 1, 1);
    puddleGeo.rotateX(-Math.PI * 0.5);
    const puddleSeeds = new Float32Array(PUDDLE_COUNT);
    for (let i = 0; i < PUDDLE_COUNT; i += 1) {
      puddleSeeds[i] = rng();
    }
    puddleGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(puddleSeeds, 1));
    ownedGeometries.push(puddleGeo);

    puddleMat = createPuddleMaterial(nightState, wetness);
    ownedMaterials.push(puddleMat);

    puddleMesh = new THREE.InstancedMesh(puddleGeo, puddleMat, PUDDLE_COUNT);
    puddleMesh.name = "weather_wet_puddles";
    puddleMesh.frustumCulled = false;

    for (let i = 0; i < PUDDLE_COUNT; i += 1) {
      const r = (0.12 + Math.sqrt(rng()) * 0.74) * radius;
      const theta = rng() * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const sx = 1.6 + rng() * 2.2;
      const sz = 1.6 + rng() * 2.2;
      REUSABLE_POS.set(x, PUDDLE_GROUND_Y + (i % 5) * 0.0002, z);
      REUSABLE_EULER.set(0, rng() * Math.PI * 2, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.set(sx, 1, sz);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      puddleMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    puddleMesh.instanceMatrix.needsUpdate = true;
    group.add(puddleMesh);
  }

  // Ground puddle concentric ripple rings (1 draw call via InstancedMesh)
  let splashMesh = null;
  let splashMat = null;
  let splashState = null;

  if (hasRain) {
    const splashGeo = new THREE.PlaneGeometry(0.24, 0.24, 1, 1);
    splashGeo.rotateX(-Math.PI * 0.5);
    const phaseArray = new Float32Array(SPLASH_COUNT);
    const phaseAttr = new THREE.InstancedBufferAttribute(phaseArray, 1);
    splashGeo.setAttribute("aPhase", phaseAttr);
    ownedGeometries.push(splashGeo);

    splashMat = createSplashRippleMaterial(mode, nightState);
    ownedMaterials.push(splashMat);

    splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_COUNT);
    splashMesh.name = "weather_rain_splashes";
    splashMesh.frustumCulled = false;

    const sx = new Float32Array(SPLASH_COUNT);
    const sz = new Float32Array(SPLASH_COUNT);
    const rate = new Float32Array(SPLASH_COUNT);
    const maxScale = new Float32Array(SPLASH_COUNT);

    REUSABLE_QUAT.identity();
    for (let i = 0; i < SPLASH_COUNT; i += 1) {
      const r = Math.sqrt(rng()) * radius * 0.88;
      const theta = rng() * Math.PI * 2;
      sx[i] = Math.cos(theta) * r;
      sz[i] = Math.sin(theta) * r;
      phaseArray[i] = rng();
      rate[i] = 2.2 + rng() * 1.6;
      maxScale[i] = 0.4 + rng() * 0.6;

      const s = 0.55 + maxScale[i] * 0.35;
      REUSABLE_POS.set(sx[i], SPLASH_GROUND_Y, sz[i]);
      REUSABLE_SCALE.set(s, 1, s);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      splashMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    splashMesh.instanceMatrix.needsUpdate = true;
    phaseAttr.needsUpdate = true;
    splashState = { sx, sz, phase: phaseArray, phaseAttr, rate, maxScale };
    group.add(splashMesh);
  }

  // Wind streaks and swirling leaves (1 draw call via InstancedMesh)
  let windMesh = null;
  let windMat = null;
  let windState = null;

  if (hasWind) {
    const windGeo = new THREE.BoxGeometry(0.18, 0.03, 0.55);
    ownedGeometries.push(windGeo);

    windMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: mode === "wind" ? 0.5 : 0.36,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    ownedMaterials.push(windMat);

    windMesh = new THREE.InstancedMesh(windGeo, windMat, WIND_COUNT);
    windMesh.name = "weather_wind_streaks";
    windMesh.frustumCulled = false;

    const wx = new Float32Array(WIND_COUNT);
    const wy = new Float32Array(WIND_COUNT);
    const wz = new Float32Array(WIND_COUNT);
    const wSpeed = new Float32Array(WIND_COUNT);
    const wPhase = new Float32Array(WIND_COUNT);
    const wSwirl = new Float32Array(WIND_COUNT);
    const wIsLeaf = new Uint8Array(WIND_COUNT);

    const leafPaletteDay = [0x6f9e4c, 0xb88f44, 0xc76d3c, 0x8ea852];
    const leafPaletteNight = [0x3b5c42, 0x6b5638, 0x734430, 0x4b6340];

    for (let i = 0; i < WIND_COUNT; i += 1) {
      const r = Math.sqrt(rng()) * radius;
      const theta = rng() * Math.PI * 2;
      wx[i] = Math.cos(theta) * r;
      wy[i] = 1.2 + rng() * 26;
      wz[i] = Math.sin(theta) * r;
      wSpeed[i] = (8 + rng() * 14) * windStrength;
      wPhase[i] = rng() * Math.PI * 2;
      wSwirl[i] = 0.6 + rng() * 1.4;
      wIsLeaf[i] = mode === "wind" ? (rng() < 0.55 ? 1 : 0) : rng() < 0.25 ? 1 : 0;

      if (wIsLeaf[i]) {
        const pal = nightState ? leafPaletteNight : leafPaletteDay;
        REUSABLE_COLOR.setHex(pal[i % pal.length]);
      } else {
        REUSABLE_COLOR.setHex(nightState ? 0x9ab4cc : 0xe4eef7);
      }
      windMesh.setColorAt(i, REUSABLE_COLOR);

      REUSABLE_POS.set(wx[i], wy[i], wz[i]);
      REUSABLE_EULER.set(0, windAngle, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      if (wIsLeaf[i]) {
        REUSABLE_SCALE.set(1.3, 1.1, 0.58);
      } else {
        REUSABLE_SCALE.set(0.32, 0.85, 2.4 + rng() * 2.2);
      }
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      windMesh.setMatrixAt(i, REUSABLE_MAT4);
    }
    windMesh.instanceMatrix.needsUpdate = true;
    if (windMesh.instanceColor) windMesh.instanceColor.needsUpdate = true;
    windState = {
      wx,
      wy,
      wz,
      wSpeed,
      wPhase,
      wSwirl,
      wIsLeaf,
      leafPaletteDay,
      leafPaletteNight,
    };
    group.add(windMesh);
  }

  // Storm lightning bolt (1 draw call via LineSegments) and flash light
  let boltLine = null;
  let boltGeo = null;
  let boltMat = null;
  let boltPositions = null;
  let flashLight = null;
  let nextStrikeTimer = 4.5 + rng() * 4.5;
  let flashAge = -1;
  let strikeCount = 0;

  if (hasLightning) {
    boltPositions = new Float32Array(LIGHTNING_TOTAL_SEGMENTS * 2 * 3);
    boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute("position", new THREE.BufferAttribute(boltPositions, 3));
    ownedGeometries.push(boltGeo);

    boltMat = new THREE.LineBasicMaterial({
      color: 0xe6f4ff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    ownedMaterials.push(boltMat);

    boltLine = new THREE.LineSegments(boltGeo, boltMat);
    boltLine.name = "weather_lightning_bolt";
    boltLine.visible = false;
    boltLine.frustumCulled = false;
    group.add(boltLine);

    flashLight = new THREE.DirectionalLight(0xcfe8ff, 0);
    flashLight.name = "weather_lightning_flash";
    flashLight.position.set(0, LIGHTNING_TOP_Y, 0);
    flashLight.castShadow = false;
    group.add(flashLight);
  }

  /**
   * Regenerate the procedural jagged lightning bolt geometry in-place.
   */
  function rebuildLightningBolt() {
    if (!boltPositions || !boltGeo) return;
    const angle = rng() * Math.PI * 2;
    const dist = radius * (0.28 + rng() * 0.56);
    const startX = Math.cos(angle) * dist;
    const startZ = Math.sin(angle) * dist;
    const endX = startX + (rng() - 0.5) * 14;
    const endZ = startZ + (rng() - 0.5) * 14;
    const endY = 1 + rng() * 7;

    let writeIdx = 0;
    const pushSegment = (x0, y0, z0, x1, y1, z1) => {
      boltPositions[writeIdx] = x0;
      boltPositions[writeIdx + 1] = y0;
      boltPositions[writeIdx + 2] = z0;
      boltPositions[writeIdx + 3] = x1;
      boltPositions[writeIdx + 4] = y1;
      boltPositions[writeIdx + 5] = z1;
      writeIdx += 6;
    };

    const trunkX = new Float32Array(LIGHTNING_MAIN_SEGMENTS + 1);
    const trunkY = new Float32Array(LIGHTNING_MAIN_SEGMENTS + 1);
    const trunkZ = new Float32Array(LIGHTNING_MAIN_SEGMENTS + 1);

    for (let i = 0; i <= LIGHTNING_MAIN_SEGMENTS; i += 1) {
      const t = i / LIGHTNING_MAIN_SEGMENTS;
      const jitter = i === 0 || i === LIGHTNING_MAIN_SEGMENTS ? 0 : 3.2;
      trunkX[i] = startX + (endX - startX) * t + (rng() - 0.5) * jitter;
      trunkY[i] = LIGHTNING_TOP_Y + (endY - LIGHTNING_TOP_Y) * t;
      trunkZ[i] = startZ + (endZ - startZ) * t + (rng() - 0.5) * jitter;
    }

    for (let i = 0; i < LIGHTNING_MAIN_SEGMENTS; i += 1) {
      pushSegment(
        trunkX[i],
        trunkY[i],
        trunkZ[i],
        trunkX[i + 1],
        trunkY[i + 1],
        trunkZ[i + 1],
      );
    }

    for (let b = 0; b < LIGHTNING_BRANCH_COUNT; b += 1) {
      const forkIdx = 2 + Math.floor(rng() * (LIGHTNING_MAIN_SEGMENTS - 5));
      let bx = trunkX[forkIdx];
      let by = trunkY[forkIdx];
      let bz = trunkZ[forkIdx];
      const bdx = (rng() - 0.5) * 6.5;
      const bdz = (rng() - 0.5) * 6.5;
      for (let s = 0; s < LIGHTNING_BRANCH_SEGMENTS; s += 1) {
        const nx = bx + bdx * 0.55 + (rng() - 0.5) * 2.2;
        const ny = by - (3.5 + rng() * 3.8);
        const nz = bz + bdz * 0.55 + (rng() - 0.5) * 2.2;
        pushSegment(bx, by, bz, nx, ny, nz);
        bx = nx;
        by = ny;
        bz = nz;
      }
    }

    boltGeo.attributes.position.needsUpdate = true;
    if (flashLight) {
      flashLight.position.set(startX, LIGHTNING_TOP_Y, startZ);
    }
  }

  /**
   * Synchronize weather tint and brightness with day or night mode.
   *
   * Parameters
   * ----------
   * isNightMode
   *     True for night palette, false for daylight palette
   */
  function setNight(isNightMode) {
    nightState = Boolean(isNightMode);
    if (sunGlow) {
      sunGlow.discMat.opacity = nightState ? 0.8 : 0.92;
      sunGlow.haloMat.uniforms.uOpacity.value = nightState ? 0.42 : 0.55;
    }
    if (rainMat?.uniforms) {
      const isStorm = mode === "storm";
      rainMat.uniforms.uOpacity.value = isStorm
        ? nightState
          ? 0.62
          : 0.52
        : nightState
          ? 0.48
          : 0.4;
      rainMat.uniforms.uColorTip.value.setHex(nightState ? 0xcfe8ff : 0xeef6ff);
      rainMat.uniforms.uColorTail.value.setHex(nightState ? 0x6288b8 : 0x9ab4cf);
      rainMat.uniforms.uWarmTint.value.setHex(nightState ? 0xffc882 : 0xdde9f5);
    }
    if (snowMat?.uniforms) {
      snowMat.uniforms.uOpacity.value = nightState ? 0.9 : 0.85;
      snowMat.uniforms.uColorCore.value.setHex(nightState ? 0xf2f8ff : 0xffffff);
      snowMat.uniforms.uColorEdge.value.setHex(nightState ? 0xaad4ff : 0xdcecff);
    }
    if (snowdriftMat?.uniforms) {
      snowdriftMat.uniforms.uOpacity.value = nightState ? 0.34 : 0.46;
      snowdriftMat.uniforms.uColorCenter.value.setHex(nightState ? 0xcadcf2 : 0xf4f9ff);
      snowdriftMat.uniforms.uColorRim.value.setHex(nightState ? 0x7a9cc2 : 0xcde0f5);
    }
    if (splashMat?.uniforms) {
      const isStorm = mode === "storm";
      splashMat.uniforms.uOpacity.value = isStorm
        ? nightState
          ? 0.42
          : 0.34
        : nightState
          ? 0.34
          : 0.28;
      splashMat.uniforms.uColor.value.setHex(nightState ? 0x9ac6f0 : 0xc8dcf0);
    }
    if (puddleMat?.uniforms) {
      puddleMat.uniforms.uNight.value = nightState ? 1.0 : 0.0;
      puddleMat.uniforms.uSkyTop.value.setHex(nightState ? 0x1a284c : 0x7e9ab8);
      puddleMat.uniforms.uSkyHorizon.value.setHex(nightState ? 0x5c6d96 : 0xcad8e6);
    }
    if (windMesh && windState) {
      for (let i = 0; i < WIND_COUNT; i += 1) {
        if (windState.wIsLeaf[i]) {
          const pal = nightState ? windState.leafPaletteNight : windState.leafPaletteDay;
          REUSABLE_COLOR.setHex(pal[i % pal.length]);
        } else {
          REUSABLE_COLOR.setHex(nightState ? 0x9ab4cc : 0xe4eef7);
        }
        windMesh.setColorAt(i, REUSABLE_COLOR);
      }
      if (windMesh.instanceColor) windMesh.instanceColor.needsUpdate = true;
    }
  }

  /**
   * Advance rain streaks, puddle splash rings, drifting wind particles, and
   * periodic storm lightning.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds
   * elapsed
   *     Total elapsed simulation time in seconds
   * reducedMotionOverride
   *     Optional flag overriding the reduced motion preference
   */
  function update(dt, elapsed, reducedMotionOverride) {
    const step = Number.isFinite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;
    const isReduced =
      typeof reducedMotionOverride === "boolean" ? reducedMotionOverride : lastReduced;
    lastReduced = isReduced;

    if (Number.isFinite(elapsed)) {
      internalClock = elapsed;
    } else {
      internalClock += step;
    }

    // Lightning is disabled completely under reduced motion
    if (boltLine && flashLight) {
      if (isReduced) {
        flashAge = -1;
        boltLine.visible = false;
        boltMat.opacity = 0;
        flashLight.intensity = 0;
      } else if (step > 0) {
        if (flashAge >= 0) {
          flashAge += step;
          if (flashAge >= LIGHTNING_FLASH_DURATION) {
            flashAge = -1;
            boltLine.visible = false;
            boltMat.opacity = 0;
            flashLight.intensity = 0;
            nextStrikeTimer = 4.5 + rng() * 4.5;
          } else {
            const env = lightningEnvelope(flashAge / LIGHTNING_FLASH_DURATION);
            boltLine.visible = env > 0.02;
            boltMat.opacity = env;
            flashLight.intensity = (nightState ? 3.8 : 2.2) * env;
          }
        } else {
          nextStrikeTimer -= step;
          if (nextStrikeTimer <= 0) {
            rebuildLightningBolt();
            flashAge = 0;
            strikeCount += 1;
            boltLine.visible = true;
            boltMat.opacity = 1;
            flashLight.intensity = nightState ? 3.8 : 2.2;
          }
        }
      }
    }

    if (step === 0) return;

    const motionScale = isReduced ? 0.25 : 1.0;
    const effStep = step * motionScale;
    const span = radius * 2;

    if (puddleMat?.uniforms) {
      puddleTime += effStep;
      puddleMat.uniforms.uTime.value = puddleTime;
    }

    if (rainMesh && rainState) {
      const { px, py, pz, speedScale, lengthScale } = rainState;
      REUSABLE_DIR.set(-windDirX * rainDriftSpeed, rainSpeedY, -windDirZ * rainDriftSpeed).normalize();
      REUSABLE_QUAT.setFromUnitVectors(UP_AXIS, REUSABLE_DIR);

      for (let i = 0; i < RAIN_COUNT; i += 1) {
        const mult = speedScale[i];
        px[i] += windDirX * rainDriftSpeed * mult * effStep;
        py[i] -= rainSpeedY * mult * effStep;
        pz[i] += windDirZ * rainDriftSpeed * mult * effStep;

        if (py[i] < RAIN_BOTTOM_Y) {
          py[i] = RAIN_TOP_Y + (rng() * 6);
          const r = Math.sqrt(rng()) * radius;
          const theta = rng() * Math.PI * 2;
          px[i] = Math.cos(theta) * r;
          pz[i] = Math.sin(theta) * r;
        } else {
          if (px[i] > radius) px[i] -= span;
          else if (px[i] < -radius) px[i] += span;
          if (pz[i] > radius) pz[i] -= span;
          else if (pz[i] < -radius) pz[i] += span;
        }

        REUSABLE_POS.set(px[i], py[i], pz[i]);
        REUSABLE_SCALE.set(1, lengthScale[i], 1);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        rainMesh.setMatrixAt(i, REUSABLE_MAT4);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }

    if (snowMesh && snowState) {
      const { px, py, pz, fallSpeed, flutterPhase, flutterFreq, flutterAmp } = snowState;
      const snowClock = internalClock * motionScale;
      const driftBase = 3.2 * windStrength;
      const perpX = -windDirZ;
      const perpZ = windDirX;
      REUSABLE_QUAT.identity();
      REUSABLE_SCALE.set(1, 1, 1);

      for (let i = 0; i < SNOW_COUNT; i += 1) {
        const ph = flutterPhase[i];
        const fq = flutterFreq[i];
        const amp = flutterAmp[i];
        const swayA = Math.sin(snowClock * fq + ph);
        const swayB = Math.cos(snowClock * fq * 0.78 + ph * 1.3);

        px[i] += (windDirX * driftBase + perpX * swayA * amp + swayB * 0.45) * effStep;
        py[i] -= (fallSpeed[i] - swayA * 0.4) * effStep;
        pz[i] += (windDirZ * driftBase + perpZ * swayB * amp + swayA * 0.45) * effStep;

        if (py[i] < SNOW_BOTTOM_Y) {
          py[i] = SNOW_TOP_Y + rng() * 5;
          const r = Math.sqrt(rng()) * radius;
          const theta = rng() * Math.PI * 2;
          px[i] = Math.cos(theta) * r;
          pz[i] = Math.sin(theta) * r;
        } else {
          if (px[i] > radius) px[i] -= span;
          else if (px[i] < -radius) px[i] += span;
          if (pz[i] > radius) pz[i] -= span;
          else if (pz[i] < -radius) pz[i] += span;
        }

        REUSABLE_POS.set(px[i], py[i], pz[i]);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        snowMesh.setMatrixAt(i, REUSABLE_MAT4);
      }
      snowMesh.instanceMatrix.needsUpdate = true;
    }

    if (splashMesh && splashState) {
      const { sx, sz, phase, phaseAttr, rate, maxScale } = splashState;
      REUSABLE_QUAT.identity();
      let movedAny = false;

      for (let i = 0; i < SPLASH_COUNT; i += 1) {
        phase[i] += rate[i] * effStep;
        if (phase[i] >= 1) {
          phase[i] -= Math.floor(phase[i]);
          const r = Math.sqrt(rng()) * radius * 0.88;
          const theta = rng() * Math.PI * 2;
          sx[i] = Math.cos(theta) * r;
          sz[i] = Math.sin(theta) * r;

          const s = 0.55 + maxScale[i] * 0.35;
          REUSABLE_POS.set(sx[i], SPLASH_GROUND_Y, sz[i]);
          REUSABLE_SCALE.set(s, 1, s);
          REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
          splashMesh.setMatrixAt(i, REUSABLE_MAT4);
          movedAny = true;
        }
      }
      phaseAttr.needsUpdate = true;
      if (movedAny) splashMesh.instanceMatrix.needsUpdate = true;
    }

    if (windMesh && windState) {
      const { wx, wy, wz, wSpeed, wPhase, wSwirl, wIsLeaf } = windState;
      const perpX = -windDirZ;
      const perpZ = windDirX;
      const windClock = internalClock * motionScale;

      for (let i = 0; i < WIND_COUNT; i += 1) {
        const sp = wSpeed[i];
        const sw = Math.sin(windClock * wSwirl[i] + wPhase[i]);
        const cw = Math.cos(windClock * wSwirl[i] * 0.85 + wPhase[i]);

        wx[i] += (windDirX * sp + perpX * sw * 1.8) * effStep;
        wz[i] += (windDirZ * sp + perpZ * sw * 1.8) * effStep;
        wy[i] += cw * (wIsLeaf[i] ? 1.15 : 0.35) * effStep;

        if (wx[i] > radius) wx[i] -= span;
        else if (wx[i] < -radius) wx[i] += span;
        if (wz[i] > radius) wz[i] -= span;
        else if (wz[i] < -radius) wz[i] += span;
        if (wy[i] < 0.8) wy[i] = 26;
        else if (wy[i] > 28) wy[i] = 1.2;

        REUSABLE_POS.set(wx[i], wy[i], wz[i]);
        if (wIsLeaf[i]) {
          REUSABLE_EULER.set(
            windClock * 2.4 + wPhase[i],
            windAngle + sw * 0.9,
            cw * 1.2,
          );
          REUSABLE_SCALE.set(1.3, 1.1, 0.58);
        } else {
          REUSABLE_EULER.set(0, Math.atan2(windDirX, windDirZ), 0);
          REUSABLE_SCALE.set(0.32, 0.85, 2.8 + (i % 4) * 0.65);
        }
        REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        windMesh.setMatrixAt(i, REUSABLE_MAT4);
      }
      windMesh.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * Return summary diagnostics for tests and scene telemetry.
   *
   * Returns
   * -------
   * summary
   *     Object describing mode, particle counts, windStrength, wetness, and
   *     lightning strike count
   */
  function stats() {
    return {
      mode,
      atmosphere: atmosphere?.id ?? null,
      windStrength,
      wetness,
      rainCount: rainMesh ? RAIN_COUNT : 0,
      snowCount: snowMesh ? SNOW_COUNT : 0,
      isSnow: hasSnow,
      snowdriftCount: snowdriftMesh ? SNOWDRIFT_COUNT : 0,
      splashCount: splashMesh ? SPLASH_COUNT : 0,
      puddleCount: puddleMesh ? PUDDLE_COUNT : 0,
      windCount: windMesh ? WIND_COUNT : 0,
      lightningEnabled: hasLightning && !lastReduced,
      lightningStrikes: strikeCount,
    };
  }

  /**
   * Dispose all geometries and materials owned by the weather system.
   */
  function dispose() {
    for (let i = 0; i < ownedGeometries.length; i += 1) {
      ownedGeometries[i].dispose();
    }
    ownedGeometries.length = 0;
    for (let i = 0; i < ownedMaterials.length; i += 1) {
      ownedMaterials[i].dispose();
    }
    ownedMaterials.length = 0;
  }

  return {
    group,
    mode,
    atmosphere,
    wetness,
    windStrength,
    setNight,
    update,
    stats,
    dispose,
  };
}

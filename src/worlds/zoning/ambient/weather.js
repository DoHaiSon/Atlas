/**
 * Deterministic procedural weather system for the zoning metropolis.
 * Supports clear, wind, rain, and storm modes with instanced rain streaks,
 * ground splash rings, drifting wind streaks and leaves, and storm lightning.
 */
import * as THREE from "three";

const VALID_MODES = Object.freeze(new Set(["clear", "wind", "rain", "storm"]));

const WIND_STRENGTH_BY_MODE = Object.freeze({
  clear: 0.15,
  wind: 0.75,
  rain: 0.65,
  storm: 1.0,
});

const WETNESS_BY_MODE = Object.freeze({
  clear: 0,
  wind: 0,
  rain: 0.85,
  storm: 1.0,
});

const RAIN_COUNT = 1200;
const SPLASH_COUNT = 120;
const WIND_COUNT = 140;

const RAIN_TOP_Y = 48;
const RAIN_BOTTOM_Y = 0.15;
const SPLASH_GROUND_Y = 0.17;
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
 * Distribution is 20 percent clear, 20 percent wind, 30 percent rain, and
 * 30 percent storm.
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
 *     One of "clear", "wind", "rain", or "storm"
 */
function pickWeatherMode(rng, modeOverride) {
  if (typeof modeOverride === "string" && VALID_MODES.has(modeOverride)) {
    return modeOverride;
  }
  const roll = rng();
  if (roll < 0.2) return "clear";
  if (roll < 0.4) return "wind";
  if (roll < 0.7) return "rain";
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
 * Build a deterministic ambient weather system with rain, puddle splashes,
 * drifting wind streaks or leaves, and periodic storm lightning.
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
 *     setNight, update, stats, and dispose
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

  const hasRain = mode === "rain" || mode === "storm";
  const hasWind = mode === "wind" || mode === "rain" || mode === "storm";
  const hasLightning = mode === "storm";

  const group = new THREE.Group();
  group.name = "zoning_weather_system";

  const ownedGeometries = [];
  const ownedMaterials = [];

  let nightState = Boolean(isNight);
  let lastReduced = Boolean(reducedMotion);
  let internalClock = 0;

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
    const rainGeo = new THREE.BoxGeometry(0.028, mode === "storm" ? 2.15 : 1.75, 0.028);
    ownedGeometries.push(rainGeo);

    rainMat = new THREE.MeshBasicMaterial({
      color: nightState ? 0x9ec5e8 : 0xd4e2f0,
      transparent: true,
      opacity: mode === "storm" ? (nightState ? 0.5 : 0.44) : nightState ? 0.36 : 0.32,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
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

  // Ground puddle splash rings (1 draw call via InstancedMesh)
  let splashMesh = null;
  let splashMat = null;
  let splashState = null;

  if (hasRain) {
    const splashGeo = new THREE.RingGeometry(0.14, 0.24, 12);
    splashGeo.rotateX(-Math.PI * 0.5);
    ownedGeometries.push(splashGeo);

    splashMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: mode === "storm" ? 0.55 : 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    ownedMaterials.push(splashMat);

    splashMesh = new THREE.InstancedMesh(splashGeo, splashMat, SPLASH_COUNT);
    splashMesh.name = "weather_rain_splashes";
    splashMesh.frustumCulled = false;

    const sx = new Float32Array(SPLASH_COUNT);
    const sz = new Float32Array(SPLASH_COUNT);
    const phase = new Float32Array(SPLASH_COUNT);
    const rate = new Float32Array(SPLASH_COUNT);
    const maxScale = new Float32Array(SPLASH_COUNT);

    REUSABLE_QUAT.identity();
    for (let i = 0; i < SPLASH_COUNT; i += 1) {
      const r = Math.sqrt(rng()) * radius * 0.88;
      const theta = rng() * Math.PI * 2;
      sx[i] = Math.cos(theta) * r;
      sz[i] = Math.sin(theta) * r;
      phase[i] = rng();
      rate[i] = 1.45 + rng() * 1.1;
      maxScale[i] = 0.85 + rng() * 1.15;

      const s = 0.2 + phase[i] * maxScale[i];
      REUSABLE_POS.set(sx[i], SPLASH_GROUND_Y, sz[i]);
      REUSABLE_SCALE.set(s, 1, s);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      splashMesh.setMatrixAt(i, REUSABLE_MAT4);

      const fade = (1 - phase[i]) * (1 - phase[i]);
      if (nightState) {
        REUSABLE_COLOR.setRGB(0.42 * fade, 0.58 * fade, 0.78 * fade);
      } else {
        REUSABLE_COLOR.setRGB(0.62 * fade, 0.72 * fade, 0.82 * fade);
      }
      splashMesh.setColorAt(i, REUSABLE_COLOR);
    }
    splashMesh.instanceMatrix.needsUpdate = true;
    if (splashMesh.instanceColor) splashMesh.instanceColor.needsUpdate = true;
    splashState = { sx, sz, phase, rate, maxScale };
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
    if (rainMat) {
      rainMat.color.setHex(nightState ? 0x9ec5e8 : 0xd4e2f0);
      rainMat.opacity =
        mode === "storm"
          ? nightState
            ? 0.5
            : 0.44
          : nightState
            ? 0.36
            : 0.32;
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

    if (isReduced || step === 0) return;

    const span = radius * 2;

    if (rainMesh && rainState) {
      const { px, py, pz, speedScale, lengthScale } = rainState;
      REUSABLE_DIR.set(-windDirX * rainDriftSpeed, rainSpeedY, -windDirZ * rainDriftSpeed).normalize();
      REUSABLE_QUAT.setFromUnitVectors(UP_AXIS, REUSABLE_DIR);

      for (let i = 0; i < RAIN_COUNT; i += 1) {
        const mult = speedScale[i];
        px[i] += windDirX * rainDriftSpeed * mult * step;
        py[i] -= rainSpeedY * mult * step;
        pz[i] += windDirZ * rainDriftSpeed * mult * step;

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

    if (splashMesh && splashState) {
      const { sx, sz, phase, rate, maxScale } = splashState;
      REUSABLE_QUAT.identity();

      for (let i = 0; i < SPLASH_COUNT; i += 1) {
        phase[i] += rate[i] * step;
        if (phase[i] >= 1) {
          phase[i] -= Math.floor(phase[i]);
          const r = Math.sqrt(rng()) * radius * 0.88;
          const theta = rng() * Math.PI * 2;
          sx[i] = Math.cos(theta) * r;
          sz[i] = Math.sin(theta) * r;
        }

        const p = phase[i];
        const s = 0.2 + p * maxScale[i];
        REUSABLE_POS.set(sx[i], SPLASH_GROUND_Y, sz[i]);
        REUSABLE_SCALE.set(s, 1, s);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        splashMesh.setMatrixAt(i, REUSABLE_MAT4);

        const fade = (1 - p) * (1 - p);
        if (nightState) {
          REUSABLE_COLOR.setRGB(0.42 * fade, 0.58 * fade, 0.78 * fade);
        } else {
          REUSABLE_COLOR.setRGB(0.62 * fade, 0.72 * fade, 0.82 * fade);
        }
        splashMesh.setColorAt(i, REUSABLE_COLOR);
      }
      splashMesh.instanceMatrix.needsUpdate = true;
      if (splashMesh.instanceColor) splashMesh.instanceColor.needsUpdate = true;
    }

    if (windMesh && windState) {
      const { wx, wy, wz, wSpeed, wPhase, wSwirl, wIsLeaf } = windState;
      const perpX = -windDirZ;
      const perpZ = windDirX;

      for (let i = 0; i < WIND_COUNT; i += 1) {
        const sp = wSpeed[i];
        const sw = Math.sin(internalClock * wSwirl[i] + wPhase[i]);
        const cw = Math.cos(internalClock * wSwirl[i] * 0.85 + wPhase[i]);

        wx[i] += (windDirX * sp + perpX * sw * 1.8) * step;
        wz[i] += (windDirZ * sp + perpZ * sw * 1.8) * step;
        wy[i] += cw * (wIsLeaf[i] ? 1.15 : 0.35) * step;

        if (wx[i] > radius) wx[i] -= span;
        else if (wx[i] < -radius) wx[i] += span;
        if (wz[i] > radius) wz[i] -= span;
        else if (wz[i] < -radius) wz[i] += span;
        if (wy[i] < 0.8) wy[i] = 26;
        else if (wy[i] > 28) wy[i] = 1.2;

        REUSABLE_POS.set(wx[i], wy[i], wz[i]);
        if (wIsLeaf[i]) {
          REUSABLE_EULER.set(
            internalClock * 2.4 + wPhase[i],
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
      windStrength,
      wetness,
      rainCount: rainMesh ? RAIN_COUNT : 0,
      splashCount: splashMesh ? SPLASH_COUNT : 0,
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
    wetness,
    windStrength,
    setNight,
    update,
    stats,
    dispose,
  };
}

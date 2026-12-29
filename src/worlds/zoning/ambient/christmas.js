/**
 * Low-draw-call instanced Christmas decorations for snow weather mode in the
 * zoning metropolis. Adds decorated pine trees with snow-dusted tiers, star
 * toppers, twinkling ornaments, overhead avenue string-light garlands, and
 * streetlamp wreaths with red bows.
 */
import * as THREE from "three";

const MAX_DISTRICT_TREES = 5;
const MAX_GARLANDS = 60;
const BULBS_PER_GARLAND = 7;
const MAX_WREATHS = 96;
const MIN_GARLAND_DIST = 3.5;
const MAX_GARLAND_DIST = 18.0;
const ORNAMENTS_PER_TREE = 14;

const BULB_PALETTE_HEX = Object.freeze([0xffd166, 0xff4d6d, 0x45e082, 0x72d6ff]);
const ORNAMENT_PALETTE_HEX = Object.freeze([
  0xff3b5c,
  0xffcf56,
  0x48e58b,
  0x6cd4ff,
  0xf56bff,
]);

const REUSABLE_MAT4 = new THREE.Matrix4();
const REUSABLE_POS = new THREE.Vector3();
const REUSABLE_QUAT = new THREE.Quaternion();
const REUSABLE_SCALE = new THREE.Vector3();
const REUSABLE_EULER = new THREE.Euler();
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
 * Create a twinkling instanced ShaderMaterial driven by per-instance color
 * and phase attributes so bulb glow animates on the GPU with zero CPU loop
 * cost per frame.
 *
 * Parameters
 * ----------
 * isNight
 *     True for night palette, false for daylight palette
 * baseBoost
 *     Brightness multiplier applied to emissive color
 *
 * Returns
 * -------
 * material
 *     Configured ShaderMaterial supporting twinkling instanced meshes
 */
function createTwinkleMaterial(isNight, baseBoost = 1.0) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNight: { value: isNight ? 1.0 : 0.0 },
      uBoost: { value: baseBoost },
    },
    vertexShader: /* glsl */ `
      attribute float aPhase;
      varying vec3 vColor;
      varying float vPhase;

      void main() {
        vPhase = aPhase;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0, 0.85, 0.45);
        #endif
        vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uNight;
      uniform float uBoost;
      varying vec3 vColor;
      varying float vPhase;

      void main() {
        float wave = 0.5 + 0.5 * sin(uTime * 3.1 + vPhase * 6.2831);
        float twinkle = 0.65 + 0.55 * wave * wave;
        float themeScale = mix(0.75, 1.25, uNight);
        vec3 col = vColor * twinkle * themeScale * uBoost;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    transparent: false,
    depthWrite: true,
    toneMapped: false,
  });
}

/**
 * Select Christmas tree placement spots near the central fountain plaza and
 * up to five major district plazas.
 *
 * Parameters
 * ----------
 * fountainPos
 *     Optional fountain center position vector
 * districts
 *     Optional list of district layout objects
 * rng
 *     Deterministic pseudorandom generator
 *
 * Returns
 * -------
 * spots
 *     Array of placement descriptors with x, y, z, and scale
 */
function collectTreeSpots(fountainPos, districts, rng) {
  const spots = [];

  if (
    fountainPos &&
    Number.isFinite(fountainPos.x) &&
    Number.isFinite(fountainPos.z)
  ) {
    const fy = Number.isFinite(fountainPos.y) ? fountainPos.y : 0.25;
    spots.push({
      x: fountainPos.x + 3.4,
      y: Math.max(0.16, fy - 0.1),
      z: fountainPos.z + 2.8,
      scale: 1.28,
    });
  }

  if (Array.isArray(districts) && districts.length > 0) {
    const sorted = [...districts]
      .filter((d) => d && Number.isFinite(d.x) && Number.isFinite(d.z))
      .sort((a, b) => {
        const ra = Number(a.repoCount) || 0;
        const rb = Number(b.repoCount) || 0;
        if (rb !== ra) return rb - ra;
        const areaA = (Number(a.padWidth) || 0) * (Number(a.padDepth) || 0);
        const areaB = (Number(b.padWidth) || 0) * (Number(b.padDepth) || 0);
        return areaB - areaA;
      });

    for (let i = 0; i < sorted.length && spots.length < MAX_DISTRICT_TREES + 1; i += 1) {
      const d = sorted[i];
      const hx = (Number(d.padWidth) || 8) * 0.5;
      const hz = (Number(d.padDepth) || 8) * 0.5;
      const sx = i % 2 === 0 ? 1 : -1;
      const sz = i % 3 === 0 ? 1 : -1;
      const tx = d.x + sx * (hx + 1.45);
      const tz = d.z + sz * (hz + 1.45);
      const tooClose = spots.some((s) => Math.hypot(s.x - tx, s.z - tz) < 6.0);
      if (tooClose) continue;
      const ty = Number.isFinite(d.elevation) ? d.elevation : 0.18;
      spots.push({
        x: tx,
        y: Math.max(0.16, ty),
        z: tz,
        scale: 0.85 + rng() * 0.25,
      });
    }
  }

  return spots;
}

/**
 * Greedily pair nearby streetlamps to hang festive overhead garlands along
 * avenues without excessive clutter or draw calls.
 *
 * Parameters
 * ----------
 * lampPositions
 *     Array of lamp top position objects with x, y, and z coordinates
 *
 * Returns
 * -------
 * pairs
 *     Array of { a, b, dist } garland span descriptors
 */
function collectGarlandPairs(lampPositions) {
  if (!Array.isArray(lampPositions) || lampPositions.length < 2) return [];
  const valid = lampPositions.filter(
    (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
  );
  if (valid.length < 2) return [];

  const candidates = [];
  for (let i = 0; i < valid.length; i += 1) {
    for (let j = i + 1; j < valid.length; j += 1) {
      const a = valid[i];
      const b = valid[j];
      const dist = Math.hypot(b.x - a.x, b.z - a.z);
      if (dist >= MIN_GARLAND_DIST && dist <= MAX_GARLAND_DIST) {
        candidates.push({ i, j, a, b, dist });
      }
    }
  }
  candidates.sort((p, q) => p.dist - q.dist);

  const degree = new Uint8Array(valid.length);
  const pairs = [];
  for (let k = 0; k < candidates.length && pairs.length < MAX_GARLANDS; k += 1) {
    const c = candidates[k];
    if (degree[c.i] >= 2 || degree[c.j] >= 2) continue;
    degree[c.i] += 1;
    degree[c.j] += 1;
    pairs.push({ a: c.a, b: c.b, dist: c.dist });
  }
  return pairs;
}

/**
 * Build deterministic instanced Christmas decorations including decorated
 * trees, overhead string-light garlands, and streetlamp wreaths with red bows.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing lampPositions, fountainPos, districts,
 *     seed, isNight, and reducedMotion
 *
 * Returns
 * -------
 * controller
 *     Decoration controller exposing group, setGrowth, setNight, update,
 *     stats, and dispose
 */
export function createChristmasDecorations({
  lampPositions = [],
  fountainPos = null,
  districts = [],
  seed = 42,
  isNight = true,
  reducedMotion = false,
} = {}) {
  const rng = createRng((Number(seed) | 0) ^ 0x2c9b7f1);
  const group = new THREE.Group();
  group.name = "zoning_christmas_decorations";

  const ownedGeometries = [];
  const ownedMaterials = [];
  const twinkleMaterials = [];

  let nightState = Boolean(isNight);
  let lastReduced = Boolean(reducedMotion);
  let twinkleClock = 0;

  const treeSpots = collectTreeSpots(fountainPos, districts, rng);
  const garlandPairs = collectGarlandPairs(lampPositions);
  const validLamps = Array.isArray(lampPositions)
    ? lampPositions.filter(
        (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z),
      )
    : [];
  const wreathCount = Math.min(validLamps.length, MAX_WREATHS);

  // Materials synced with theme changes
  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x5c3a21,
    roughness: 0.92,
    metalness: 0.02,
  });
  const pineMat = new THREE.MeshStandardMaterial({
    color: nightState ? 0x1e5c3a : 0x247046,
    roughness: 0.82,
    metalness: 0.04,
  });
  const snowCapMat = new THREE.MeshStandardMaterial({
    color: nightState ? 0xd8e9fc : 0xf4f9ff,
    roughness: 0.72,
    metalness: 0.05,
  });
  const bowMat = new THREE.MeshStandardMaterial({
    color: 0xd62839,
    roughness: 0.55,
    metalness: 0.08,
  });
  const cableMat = new THREE.LineBasicMaterial({
    color: nightState ? 0x2f3b4a : 0x3f4a56,
    transparent: true,
    opacity: 0.72,
  });
  ownedMaterials.push(trunkMat, pineMat, snowCapMat, bowMat, cableMat);

  // Decorated Christmas trees
  const treeCount = treeSpots.length;
  if (treeCount > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.25, 0.95, 7);
    const tierGeo = new THREE.ConeGeometry(1.0, 1.0, 9);
    const capGeo = new THREE.ConeGeometry(0.84, 0.26, 9);
    const starGeo = new THREE.OctahedronGeometry(0.32, 0);
    const ornamentGeo = new THREE.SphereGeometry(0.11, 6, 5);

    const starMat = createTwinkleMaterial(nightState, 1.2);
    const ornamentMat = createTwinkleMaterial(nightState, 1.08);
    ownedGeometries.push(trunkGeo, tierGeo, capGeo, starGeo, ornamentGeo);
    ownedMaterials.push(starMat, ornamentMat);
    twinkleMaterials.push(starMat, ornamentMat);

    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const pineMesh = new THREE.InstancedMesh(tierGeo, pineMat, treeCount * 3);
    const capMesh = new THREE.InstancedMesh(capGeo, snowCapMat, treeCount * 3);
    const starMesh = new THREE.InstancedMesh(starGeo, starMat, treeCount);
    const ornamentMesh = new THREE.InstancedMesh(
      ornamentGeo,
      ornamentMat,
      treeCount * ORNAMENTS_PER_TREE,
    );

    trunkMesh.name = "christmas_tree_trunks";
    pineMesh.name = "christmas_tree_tiers";
    capMesh.name = "christmas_tree_snow_caps";
    starMesh.name = "christmas_tree_stars";
    ornamentMesh.name = "christmas_tree_ornaments";

    const starPhases = new Float32Array(treeCount);
    const ornamentPhases = new Float32Array(treeCount * ORNAMENTS_PER_TREE);

    const tiers = [
      { yOff: 1.55, r: 1.45, h: 1.75 },
      { yOff: 2.65, r: 1.12, h: 1.5 },
      { yOff: 3.6, r: 0.78, h: 1.25 },
    ];

    let tierIdx = 0;
    let ornamentIdx = 0;
    for (let i = 0; i < treeCount; i += 1) {
      const spot = treeSpots[i];
      const s = spot.scale;
      const rotY = rng() * Math.PI * 2;

      REUSABLE_POS.set(spot.x, spot.y + 0.45 * s, spot.z);
      REUSABLE_EULER.set(0, rotY, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.set(s, s, s);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      trunkMesh.setMatrixAt(i, REUSABLE_MAT4);

      for (let t = 0; t < tiers.length; t += 1) {
        const spec = tiers[t];
        REUSABLE_POS.set(spot.x, spot.y + spec.yOff * s, spot.z);
        REUSABLE_EULER.set(0, rotY + t * 0.45, 0);
        REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
        REUSABLE_SCALE.set(spec.r * s, spec.h * s, spec.r * s);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        pineMesh.setMatrixAt(tierIdx, REUSABLE_MAT4);

        REUSABLE_POS.set(spot.x, spot.y + (spec.yOff + spec.h * 0.34) * s, spot.z);
        REUSABLE_SCALE.set(spec.r * 0.62 * s, 0.9 * s, spec.r * 0.62 * s);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        capMesh.setMatrixAt(tierIdx, REUSABLE_MAT4);
        tierIdx += 1;
      }

      REUSABLE_POS.set(spot.x, spot.y + 4.38 * s, spot.z);
      REUSABLE_EULER.set(0, rotY, Math.PI * 0.25);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.set(s, s * 1.15, s);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      starMesh.setMatrixAt(i, REUSABLE_MAT4);
      REUSABLE_COLOR.setHex(0xffe066);
      starMesh.setColorAt(i, REUSABLE_COLOR);
      starPhases[i] = rng();

      for (let o = 0; o < ORNAMENTS_PER_TREE; o += 1) {
        const tierChoice = o % 3;
        const spec = tiers[tierChoice];
        const frac = 0.25 + rng() * 0.55;
        const radiusAtH = spec.r * (1 - frac * 0.68) * s + 0.04;
        const angle = (o / ORNAMENTS_PER_TREE) * Math.PI * 2 + rng() * 0.4;
        const oy = spot.y + (spec.yOff - spec.h * 0.45 + frac * spec.h) * s;
        REUSABLE_POS.set(
          spot.x + Math.cos(angle) * radiusAtH,
          oy,
          spot.z + Math.sin(angle) * radiusAtH,
        );
        REUSABLE_QUAT.identity();
        REUSABLE_SCALE.setScalar(s * (0.85 + rng() * 0.35));
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        ornamentMesh.setMatrixAt(ornamentIdx, REUSABLE_MAT4);
        REUSABLE_COLOR.setHex(
          ORNAMENT_PALETTE_HEX[(o + i) % ORNAMENT_PALETTE_HEX.length],
        );
        ornamentMesh.setColorAt(ornamentIdx, REUSABLE_COLOR);
        ornamentPhases[ornamentIdx] = rng();
        ornamentIdx += 1;
      }
    }

    starGeo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(starPhases, 1));
    ornamentGeo.setAttribute(
      "aPhase",
      new THREE.InstancedBufferAttribute(ornamentPhases, 1),
    );

    trunkMesh.instanceMatrix.needsUpdate = true;
    pineMesh.instanceMatrix.needsUpdate = true;
    capMesh.instanceMatrix.needsUpdate = true;
    starMesh.instanceMatrix.needsUpdate = true;
    ornamentMesh.instanceMatrix.needsUpdate = true;
    if (starMesh.instanceColor) starMesh.instanceColor.needsUpdate = true;
    if (ornamentMesh.instanceColor) ornamentMesh.instanceColor.needsUpdate = true;

    group.add(trunkMesh, pineMesh, capMesh, starMesh, ornamentMesh);
  }

  // Overhead festive string lights and garlands between nearby streetlamps
  const garlandCount = garlandPairs.length;
  const bulbCount = garlandCount * BULBS_PER_GARLAND;
  if (garlandCount > 0) {
    const cableSegmentsPerGarland = BULBS_PER_GARLAND + 1;
    const cablePositions = new Float32Array(
      garlandCount * cableSegmentsPerGarland * 2 * 3,
    );
    const bulbGeo = new THREE.SphereGeometry(0.11, 6, 5);
    const bulbMat = createTwinkleMaterial(nightState, 1.15);
    const bulbPhases = new Float32Array(bulbCount);

    ownedGeometries.push(bulbGeo);
    ownedMaterials.push(bulbMat);
    twinkleMaterials.push(bulbMat);

    const bulbMesh = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbCount);
    bulbMesh.name = "christmas_garland_bulbs";

    let writeSeg = 0;
    let bulbIdx = 0;
    REUSABLE_QUAT.identity();
    REUSABLE_SCALE.set(1, 1, 1);

    for (let g = 0; g < garlandCount; g += 1) {
      const { a, b, dist } = garlandPairs[g];
      const sag = Math.min(1.4, dist * 0.11);

      const samplePoint = (t) => ({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t),
        z: a.z + (b.z - a.z) * t,
      });

      for (let s = 0; s < cableSegmentsPerGarland; s += 1) {
        const p0 = samplePoint(s / cableSegmentsPerGarland);
        const p1 = samplePoint((s + 1) / cableSegmentsPerGarland);
        cablePositions[writeSeg] = p0.x;
        cablePositions[writeSeg + 1] = p0.y;
        cablePositions[writeSeg + 2] = p0.z;
        cablePositions[writeSeg + 3] = p1.x;
        cablePositions[writeSeg + 4] = p1.y;
        cablePositions[writeSeg + 5] = p1.z;
        writeSeg += 6;
      }

      for (let k = 1; k <= BULBS_PER_GARLAND; k += 1) {
        const t = k / (BULBS_PER_GARLAND + 1);
        const pt = samplePoint(t);
        REUSABLE_POS.set(pt.x, pt.y - 0.08, pt.z);
        REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
        bulbMesh.setMatrixAt(bulbIdx, REUSABLE_MAT4);
        REUSABLE_COLOR.setHex(
          BULB_PALETTE_HEX[(bulbIdx + g) % BULB_PALETTE_HEX.length],
        );
        bulbMesh.setColorAt(bulbIdx, REUSABLE_COLOR);
        bulbPhases[bulbIdx] = rng();
        bulbIdx += 1;
      }
    }

    const cableGeo = new THREE.BufferGeometry();
    cableGeo.setAttribute("position", new THREE.BufferAttribute(cablePositions, 3));
    ownedGeometries.push(cableGeo);

    const cableLines = new THREE.LineSegments(cableGeo, cableMat);
    cableLines.name = "christmas_garland_cables";

    bulbGeo.setAttribute("aPhase", new THREE.InstancedBufferAttribute(bulbPhases, 1));
    bulbMesh.instanceMatrix.needsUpdate = true;
    if (bulbMesh.instanceColor) bulbMesh.instanceColor.needsUpdate = true;

    group.add(cableLines, bulbMesh);
  }

  // Festive wreaths with red bows on streetlamp posts
  if (wreathCount > 0) {
    const wreathGeo = new THREE.TorusGeometry(0.24, 0.075, 6, 12);
    const bowGeo = new THREE.BoxGeometry(0.22, 0.14, 0.09);
    ownedGeometries.push(wreathGeo, bowGeo);

    const wreathMesh = new THREE.InstancedMesh(wreathGeo, pineMat, wreathCount);
    const bowMesh = new THREE.InstancedMesh(bowGeo, bowMat, wreathCount);
    wreathMesh.name = "christmas_lamp_wreaths";
    bowMesh.name = "christmas_lamp_bows";

    const step = validLamps.length / wreathCount;
    for (let i = 0; i < wreathCount; i += 1) {
      const lamp = validLamps[Math.floor(i * step)];
      const angle = (i * 1.1) % (Math.PI * 2);
      const wy = Math.max(0.8, lamp.y - 0.85);
      REUSABLE_POS.set(lamp.x, wy, lamp.z);
      REUSABLE_EULER.set(0, angle, 0);
      REUSABLE_QUAT.setFromEuler(REUSABLE_EULER);
      REUSABLE_SCALE.set(1, 1, 1);
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      wreathMesh.setMatrixAt(i, REUSABLE_MAT4);

      REUSABLE_POS.set(
        lamp.x + Math.sin(angle) * 0.08,
        wy + 0.22,
        lamp.z + Math.cos(angle) * 0.08,
      );
      REUSABLE_MAT4.compose(REUSABLE_POS, REUSABLE_QUAT, REUSABLE_SCALE);
      bowMesh.setMatrixAt(i, REUSABLE_MAT4);
    }

    wreathMesh.instanceMatrix.needsUpdate = true;
    bowMesh.instanceMatrix.needsUpdate = true;
    group.add(wreathMesh, bowMesh);
  }

  /**
   * Show or hide decorations smoothly according to city growth factor.
   *
   * Parameters
   * ----------
   * growth
   *     Normalized city growth value in [0, 1]
   */
  function setGrowth(growth) {
    const g = Number.isFinite(growth) ? Math.max(0, Math.min(1, growth)) : 1;
    group.visible = g > 0.05;
  }

  /**
   * Synchronize decoration brightness and foliage tint with theme changes.
   *
   * Parameters
   * ----------
   * dark
   *     True for night palette, false for daylight palette
   */
  function setNight(dark) {
    nightState = Boolean(dark);
    pineMat.color.setHex(nightState ? 0x1e5c3a : 0x247046);
    snowCapMat.color.setHex(nightState ? 0xd8e9fc : 0xf4f9ff);
    cableMat.color.setHex(nightState ? 0x2f3b4a : 0x3f4a56);
    for (let i = 0; i < twinkleMaterials.length; i += 1) {
      twinkleMaterials[i].uniforms.uNight.value = nightState ? 1.0 : 0.0;
    }
  }

  /**
   * Advance the smooth twinkling clock for stars, ornaments, and garland bulbs.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds
   * elapsed
   *     Optional total elapsed simulation time in seconds
   * reducedMotionOverride
   *     Optional boolean overriding reduced motion state
   */
  function update(dt, elapsed, reducedMotionOverride) {
    const isReduced =
      typeof reducedMotionOverride === "boolean" ? reducedMotionOverride : lastReduced;
    lastReduced = isReduced;
    const step = Number.isFinite(dt) ? Math.min(0.05, Math.max(0, dt)) : 0;
    if (isReduced) {
      twinkleClock += step * 0.15;
    } else if (Number.isFinite(elapsed)) {
      twinkleClock = elapsed;
    } else {
      twinkleClock += step;
    }
    for (let i = 0; i < twinkleMaterials.length; i += 1) {
      twinkleMaterials[i].uniforms.uTime.value = twinkleClock;
    }
  }

  /**
   * Return summary diagnostics for tests and scene telemetry.
   *
   * Returns
   * -------
   * summary
   *     Object describing treeCount, garlandCount, bulbCount, wreathCount, and isNight
   */
  function stats() {
    return {
      treeCount,
      garlandCount,
      bulbCount,
      wreathCount,
      isNight: nightState,
    };
  }

  /**
   * Dispose all geometries and materials owned by the decorations group.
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
    group.clear();
  }

  return {
    group,
    setGrowth,
    setNight,
    update,
    stats,
    dispose,
  };
}

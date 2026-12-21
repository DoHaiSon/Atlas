import * as THREE from "three";
import { OBSERVATORY_STYLE } from "./style.js";
import { disposeObject3D } from "../kit/renderer.js";

let state = null;

/**
 * Clamp a numeric value to an inclusive minimum and maximum interval.
 *
 * Parameters
 * ----------
 * value
 *     Input number to clamp.
 * min
 *     Inclusive lower bound.
 * max
 *     Inclusive upper bound.
 *
 * Returns
 * -------
 * clamped
 *     Value bounded within [min, max].
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Convert a numeric or hexadecimal seed value into an unsigned 32-bit integer.
 *
 * Parameters
 * ----------
 * seed
 *     Seed supplied as a hex string or number.
 *
 * Returns
 * -------
 * seedInt
 *     Unsigned 32-bit seed integer.
 */
function parseSeedInt(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  if (typeof seed === "string") {
    const parsed = parseInt(seed.trim(), 16);
    if (Number.isFinite(parsed)) {
      return parsed >>> 0;
    }
  }
  return 42;
}

/**
 * Create a deterministic mulberry32 pseudo-random generator function.
 *
 * Parameters
 * ----------
 * seedInt
 *     Unsigned 32-bit integer seed.
 *
 * Returns
 * -------
 * random
 *     Callable returning floats uniformly distributed in [0, 1).
 */
function createRng(seedInt) {
  let a = seedInt >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * Clamp a horizontal deck coordinate inside the circular stone parapet radius.
 *
 * Parameters
 * ----------
 * x
 *     World X coordinate.
 * z
 *     World Z coordinate.
 * maxRadius
 *     Maximum allowed radial distance from the deck center.
 *
 * Returns
 * -------
 * point
 *     Object containing clamped x and z coordinates.
 */
function clampToRadius(x, z, maxRadius) {
  const dist = Math.hypot(x, z);
  if (dist <= maxRadius || dist < 1e-6) {
    return { x, z };
  }
  const ratio = maxRadius / dist;
  return { x: x * ratio, z: z * ratio };
}

/**
 * Paint a procedural engraved stone-and-brass texture for the observatory deck.
 *
 * Returns null in headless Node environments lacking a DOM document.
 *
 * Returns
 * -------
 * texture
 *     CanvasTexture mapped onto the circular deck floor, or null if unavailable.
 */
function createDeckTexture() {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const size = 1024;
  const half = size / 2;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const baseGrad = ctx.createRadialGradient(half, half, 20, half, half, half);
  baseGrad.addColorStop(0, OBSERVATORY_STYLE.deckStoneLight);
  baseGrad.addColorStop(0.55, OBSERVATORY_STYLE.deckColor);
  baseGrad.addColorStop(1, OBSERVATORY_STYLE.deckStoneDark);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  const ringRadii = [78, 152, 232, 312, 396, 468, 502];
  ctx.strokeStyle = "rgba(6, 12, 24, 0.58)";
  ctx.lineWidth = 3;
  for (const r of ringRadii) {
    ctx.beginPath();
    ctx.arc(half, half, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  for (let b = 0; b < ringRadii.length - 1; b += 1) {
    const r0 = ringRadii[b];
    const r1 = ringRadii[b + 1];
    const segments = 12 + b * 6;
    const offset = b * 0.19;
    ctx.strokeStyle = "rgba(7, 13, 26, 0.45)";
    ctx.lineWidth = 2;
    for (let s = 0; s < segments; s += 1) {
      const angle = offset + (s / segments) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(half + Math.cos(angle) * r0, half + Math.sin(angle) * r0);
      ctx.lineTo(half + Math.cos(angle) * r1, half + Math.sin(angle) * r1);
      ctx.stroke();
    }
  }

  ctx.strokeStyle = "rgba(130, 168, 224, 0.08)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 48; i += 1) {
    const angle = (i / 48) * Math.PI * 2;
    const rInner = i % 4 === 0 ? 44 : 154;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(angle) * rInner, half + Math.sin(angle) * rInner);
    ctx.lineTo(half + Math.cos(angle) * 468, half + Math.sin(angle) * 468);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(216, 167, 84, 0.14)";
  ctx.lineWidth = 1.25;
  for (let i = 0; i < 96; i += 1) {
    const angle = (i / 96) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(half, half, 354, angle, angle + 0.025);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(216, 167, 84, 0.32)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 72; i += 1) {
    const angle = (i / 72) * Math.PI * 2;
    const inner = i % 9 === 0 ? 418 : i % 3 === 0 ? 430 : 440;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(angle) * inner, half + Math.sin(angle) * inner);
    ctx.lineTo(half + Math.cos(angle) * 456, half + Math.sin(angle) * 456);
    ctx.stroke();
  }

  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const tipR = i % 2 === 0 ? 140 : 94;
    const wingR = 24;
    ctx.beginPath();
    ctx.moveTo(half + Math.cos(angle) * tipR, half + Math.sin(angle) * tipR);
    ctx.lineTo(half + Math.cos(angle + 0.36) * wingR, half + Math.sin(angle + 0.36) * wingR);
    ctx.lineTo(half, half);
    ctx.closePath();
    ctx.fillStyle = "rgba(216, 167, 84, 0.24)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(half + Math.cos(angle) * tipR, half + Math.sin(angle) * tipR);
    ctx.lineTo(half + Math.cos(angle - 0.36) * wingR, half + Math.sin(angle - 0.36) * wingR);
    ctx.lineTo(half, half);
    ctx.closePath();
    ctx.fillStyle = "rgba(120, 90, 42, 0.16)";
    ctx.fill();
  }

  const rng = createRng(9127);
  for (let i = 0; i < 1800; i += 1) {
    const rad = Math.sqrt(rng()) * half;
    const theta = rng() * Math.PI * 2;
    const x = half + Math.cos(theta) * rad;
    const y = half + Math.sin(theta) * rad;
    const alpha = 0.02 + rng() * 0.04;
    ctx.fillStyle = rng() > 0.45 ? `rgba(180, 205, 245, ${alpha})` : `rgba(4, 8, 16, ${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Create a cache of shared geometries matching canonical builder star shapes.
 *
 * Returns
 * -------
 * cache
 *     Object mapping shape keys, halo, and uncertainRing to BufferGeometries.
 */
function createSharedStarGeometries() {
  return {
    square: new THREE.BoxGeometry(0.72, 0.72, 0.72),
    diamond: new THREE.OctahedronGeometry(0.56, 0),
    ring: new THREE.TorusGeometry(0.42, 0.14, 12, 24),
    triangle: new THREE.ConeGeometry(0.5, 0.88, 3),
    circle: new THREE.SphereGeometry(0.45, 18, 14),
    halo: new THREE.SphereGeometry(0.76, 14, 12),
    uncertainRing: new THREE.TorusGeometry(0.84, 0.04, 6, 16),
  };
}

/**
 * Build a crisp 3D wireframe question-mark contour geometry for uncertain nodes.
 *
 * Returns
 * -------
 * geometry
 *     LineSegments BufferGeometry centered at the local origin.
 */
function createQuestionMarkerGeometry() {
  const vertices = [];
  const addSeg = (ax, ay, bx, by) => {
    vertices.push(ax, ay, 0, bx, by, 0);
  };

  const arcSteps = 10;
  const cx = 0;
  const cy = 0.16;
  const r = 0.16;
  const startA = Math.PI * 0.92;
  const endA = -Math.PI * 0.35;
  for (let i = 0; i < arcSteps; i += 1) {
    const a0 = startA + ((endA - startA) * i) / arcSteps;
    const a1 = startA + ((endA - startA) * (i + 1)) / arcSteps;
    addSeg(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r);
  }
  const tailX = cx + Math.cos(endA) * r;
  const tailY = cy + Math.sin(endA) * r;
  addSeg(tailX, tailY, 0.02, -0.02);
  addSeg(0.02, -0.02, 0, -0.14);

  const d = 0.048;
  const dy = -0.27;
  addSeg(0, dy + d, d, dy);
  addSeg(d, dy, 0, dy - d);
  addSeg(0, dy - d, -d, dy);
  addSeg(-d, dy, 0, dy + d);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

/**
 * Build the engraved night-blue celestial dome with procedural GLSL hatching,
 * coordinate meridians, ecliptic ticks, and a tilted Milky Way band.
 *
 * Returns
 * -------
 * dome
 *     Three.js Mesh wrapping the entire observatory horizon.
 */
function buildCelestialDome() {
  const geometry = new THREE.SphereGeometry(96, 48, 28);
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uZenith: { value: new THREE.Color(OBSERVATORY_STYLE.skyZenith) },
      uHorizon: { value: new THREE.Color(OBSERVATORY_STYLE.skyHorizon) },
      uAbyss: { value: new THREE.Color(OBSERVATORY_STYLE.skyAbyss) },
      uGridColor: { value: new THREE.Color(OBSERVATORY_STYLE.domeGridColor) },
      uHatchColor: { value: new THREE.Color(OBSERVATORY_STYLE.domeHatchColor) },
      uMilkyCore: { value: new THREE.Color(OBSERVATORY_STYLE.milkyWayCore) },
      uMilkyTint: { value: new THREE.Color(OBSERVATORY_STYLE.milkyWayTint) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uAbyss;
      uniform vec3 uGridColor;
      uniform vec3 uHatchColor;
      uniform vec3 uMilkyCore;
      uniform vec3 uMilkyTint;
      varying vec3 vDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float val = 0.0;
        float amp = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 4; i++) {
          val += amp * noise2(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          amp *= 0.5;
        }
        return val;
      }

      void main() {
        vec3 d = normalize(vDir);
        float elev = d.y;
        float upT = clamp(pow(max(elev, 0.0001), 0.72), 0.0, 1.0);
        vec3 col = mix(uHorizon, uZenith, upT);
        float downT = 1.0 - smoothstep(-0.32, 0.0, elev);
        col = mix(col, uAbyss, downT);

        float hz = (elev - 0.02) * 7.5;
        float horizonGlow = exp(-(hz * hz));
        col += vec3(0.025, 0.045, 0.085) * horizonGlow;

        float pi = 3.14159265;
        float az = atan(d.z, d.x);
        float lat = asin(clamp(elev, -1.0, 1.0));

        float azNorm = (az + pi) / (2.0 * pi);
        float latNorm = (lat + pi * 0.5) / pi;

        float skyFade = smoothstep(-0.08, 0.14, elev);
        float poleFade = 1.0 - smoothstep(0.78, 0.97, abs(elev));

        float meridianDist = abs(fract(azNorm * 12.0 + 0.5) - 0.5);
        float meridianLine = (1.0 - smoothstep(0.002, 0.012, meridianDist)) * poleFade;

        float parallelDist = abs(fract(latNorm * 12.0 + 0.5) - 0.5);
        float parallelLine = 1.0 - smoothstep(0.002, 0.011, parallelDist);

        float minorAz = abs(fract(azNorm * 36.0 + 0.5) - 0.5);
        float minorLine = (1.0 - smoothstep(0.004, 0.016, minorAz)) * poleFade * 0.28;

        vec3 eclipticN = normalize(vec3(0.0, 0.917, 0.398));
        float eclDist = abs(dot(d, eclipticN));
        float eclRing = 1.0 - smoothstep(0.0009, 0.0045, eclDist);
        float eclTickMask = step(0.5, fract(azNorm * 72.0));
        float eclTicks = (1.0 - smoothstep(0.006, 0.024, eclDist)) * eclTickMask * 0.45;

        float gridMask = (meridianLine * 0.52 + parallelLine * 0.46 + minorLine + eclRing * 0.75 + eclTicks) * skyFade;
        col += uGridColor * gridMask * 0.34;

        float hatchBand = (1.0 - smoothstep(0.05, 0.62, elev)) * smoothstep(-0.22, 0.04, elev);
        float h1 = sin((azNorm * 180.0 + latNorm * 95.0) * 6.28318);
        float h2 = sin((azNorm * 180.0 - latNorm * 95.0) * 6.28318);
        float hatchLine = smoothstep(0.92, 0.995, h1) * 0.55 + smoothstep(0.94, 0.995, h2) * 0.35;
        col += uHatchColor * hatchLine * hatchBand * 0.22;

        vec3 galNormal = normalize(vec3(0.46, 0.71, -0.53));
        float galDist = dot(d, galNormal);
        float gdBroad = galDist * 4.6;
        float gdCore = galDist * 11.0;
        float band = exp(-(gdBroad * gdBroad)) * smoothstep(-0.08, 0.22, elev);
        float bandCore = exp(-(gdCore * gdCore)) * smoothstep(-0.04, 0.24, elev);

        vec2 galUv = vec2(atan(d.z + d.y * 0.4, d.x) * 3.0, galDist * 6.5);
        float cloud = fbm(galUv + vec2(0.0, uTime * 0.002));
        float dust = smoothstep(0.32, 0.72, fbm(galUv * 2.1 + vec2(4.2, -1.3)));
        float milky = band * (0.28 + cloud * 0.72) * (1.0 - dust * 0.42);
        col += mix(uMilkyCore, uMilkyTint, cloud * 0.55) * milky * 0.28;
        col += uMilkyTint * bandCore * (0.2 + cloud * 0.5) * 0.1;

        vec2 starGrid = vec2(azNorm * 220.0, latNorm * 110.0);
        vec2 cell = floor(starGrid);
        vec2 local = fract(starGrid) - 0.5;
        float rnd = hash21(cell);
        float bandBoost = 0.04 + band * 0.1;
        if (rnd > 1.0 - bandBoost) {
          float phase = rnd * 91.7;
          vec2 jitter = (vec2(hash21(cell + 1.3), hash21(cell + 7.1)) - 0.5) * 0.55;
          float dist = length(local - jitter);
          float spark = 1.0 - smoothstep(0.02, 0.18, dist);
          float twinkle = 0.68 + 0.32 * sin(uTime * 1.4 + phase);
          vec3 sCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.94, 0.82), fract(rnd * 27.3));
          col += sCol * spark * twinkle * skyFade * (0.35 + band * 0.55);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(geometry, material);
  dome.name = "observatory-celestial-dome";
  dome.renderOrder = -10;
  return dome;
}

/**
 * Create a distant hemispherical starfield with twinkling shader sprites.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * points
 *     Three.js Points cloud surrounding the observatory deck.
 */
function buildStarfield(rng) {
  const count = 680;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const phases = new Float32Array(count);

  const palette = [
    new THREE.Color(OBSERVATORY_STYLE.starfieldColor),
    new THREE.Color("#b4d2ff"),
    new THREE.Color("#f8f3dc"),
    new THREE.Color("#cde4ff"),
  ];
  const galNormal = new THREE.Vector3(0.46, 0.71, -0.53).normalize();
  const galTangentA = new THREE.Vector3().crossVectors(galNormal, new THREE.Vector3(0, 1, 0)).normalize();
  const galTangentB = new THREE.Vector3().crossVectors(galNormal, galTangentA).normalize();
  const dir = new THREE.Vector3();

  for (let i = 0; i < count; i += 1) {
    const inBand = i < count * 0.34;
    if (inBand) {
      const angle = rng() * Math.PI * 2;
      const spread = (rng() - 0.5) * 0.34;
      dir
        .set(0, 0, 0)
        .addScaledVector(galTangentA, Math.cos(angle))
        .addScaledVector(galTangentB, Math.sin(angle))
        .addScaledVector(galNormal, spread)
        .normalize();
      if (dir.y < 0.04) dir.y = Math.abs(dir.y) + 0.08;
      dir.normalize();
    } else {
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(0.05 + rng() * 0.95);
      dir.set(Math.sin(phi) * Math.cos(theta), Math.cos(phi), Math.sin(phi) * Math.sin(theta));
    }

    const radius = 52 + rng() * 34;
    positions[i * 3] = dir.x * radius;
    positions[i * 3 + 1] = dir.y * radius + 1.5;
    positions[i * 3 + 2] = dir.z * radius;

    const c = palette[Math.floor(rng() * palette.length)];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;

    const isBright = rng() > 0.92;
    sizes[i] = isBright ? 4.4 + rng() * 2.8 : 1.7 + rng() * 2.1;
    phases[i] = rng() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: typeof globalThis.devicePixelRatio === "number" ? Math.min(2, globalThis.devicePixelRatio) : 1 },
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aPhase;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vColor = aColor;
        vTwinkle = 0.58 + 0.42 * sin(uTime * (0.9 + fract(aPhase) * 1.15) + aPhase);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (108.0 / max(12.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 uv = gl_PointCoord - vec2(0.5);
        float d = length(uv);
        if (d > 0.5) discard;
        float core = 1.0 - smoothstep(0.0, 0.18, d);
        float halo = (1.0 - smoothstep(0.04, 0.5, d)) * 0.42;
        float alpha = (core + halo) * vTwinkle;
        gl_FragColor = vec4(vColor * (0.8 + core * 0.35), alpha);
      }
    `,
  });

  const points = new THREE.Points(geometry, material);
  points.name = "observatory-starfield";
  return points;
}

/**
 * Build the sculpted granite mountain peak beneath the deck plus distant spires.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator for ridge facets and surrounding crags.
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing the flat-shaded summit mass and instanced spires.
 */
function buildMountainPeak(rng) {
  const group = new THREE.Group();
  group.name = "observatory-mountain";

  const radialSegs = 28;
  const heightSegs = 6;
  const rawPeak = new THREE.CylinderGeometry(18.6, 39.5, 19.5, radialSegs, heightSegs, true);
  const posAttr = rawPeak.attributes.position;
  for (let i = 0; i < posAttr.count; i += 1) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const normY = (y + 9.75) / 19.5;
    const angle = Math.atan2(z, x);
    const ridgeWave =
      Math.sin(angle * 5 + 0.6) * 1.45 +
      Math.cos(angle * 9 - 1.2) * 0.95 +
      Math.sin(angle * 13 + normY * 3.1) * 0.65;
    const flare = (1 - normY) * (2.6 + ridgeWave);
    const rad = Math.hypot(x, z);
    if (rad > 0.01) {
      const targetRad = Math.max(17.9, rad + flare * (normY > 0.92 ? 0.15 : 1.0));
      const scale = targetRad / rad;
      posAttr.setX(i, x * scale);
      posAttr.setZ(i, z * scale);
    }
  }
  const peakGeo = rawPeak.toNonIndexed();
  rawPeak.dispose();
  peakGeo.computeVertexNormals();

  const peakMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.cliffColor,
    roughness: 0.92,
    metalness: 0.06,
    flatShading: true,
  });
  const peakMesh = new THREE.Mesh(peakGeo, peakMat);
  peakMesh.position.y = -10.75;
  peakMesh.receiveShadow = true;
  group.add(peakMesh);

  const spireGeo = new THREE.ConeGeometry(4.2, 13, 6);
  const spireMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.cliffRidgeColor,
    roughness: 0.94,
    metalness: 0.05,
    flatShading: true,
  });
  const spireCount = 16;
  const spires = new THREE.InstancedMesh(spireGeo, spireMat, spireCount);
  const dummy = new THREE.Object3D();
  const cDark = new THREE.Color("#0c1424");
  const cLight = new THREE.Color("#1f2e4c");
  const tempColor = new THREE.Color();

  for (let i = 0; i < spireCount; i += 1) {
    const angle = (i / spireCount) * Math.PI * 2 + (rng() - 0.5) * 0.25;
    const dist = 28 + rng() * 30;
    const sx = 0.8 + rng() * 1.45;
    const sy = 0.65 + rng() * 1.35;
    const sz = 0.8 + rng() * 1.45;
    dummy.position.set(Math.cos(angle) * dist, -10.5 - rng() * 3.5 + sy * 1.2, Math.sin(angle) * dist);
    dummy.rotation.set((rng() - 0.5) * 0.16, rng() * Math.PI * 2, (rng() - 0.5) * 0.16);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    spires.setMatrixAt(i, dummy.matrix);
    tempColor.copy(cDark).lerp(cLight, 0.25 + rng() * 0.65);
    spires.setColorAt(i, tempColor);
  }
  spires.instanceMatrix.needsUpdate = true;
  if (spires.instanceColor) spires.instanceColor.needsUpdate = true;
  group.add(spires);

  return group;
}

/**
 * Build the stone-and-brass mountain-peak astrolabe deck, parapet balustrade,
 * central pier, and engraved brass meridian arches.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator for subtle decorative variation.
 * deckTexture
 *     Optional procedural CanvasTexture applied to the stone deck floor.
 *
 * Returns
 * -------
 * deckGroup
 *     Three.js Group containing all static and rotatable observatory architecture.
 */
function buildAstrolabeDeck(rng, deckTexture) {
  const deckGroup = new THREE.Group();
  deckGroup.name = "observatory-deck";

  const floorGeo = new THREE.CylinderGeometry(
    OBSERVATORY_STYLE.deckRadius,
    OBSERVATORY_STYLE.deckRadius + 0.55,
    0.44,
    64,
  );
  const floorMat = new THREE.MeshStandardMaterial({
    color: deckTexture ? "#e2e8f0" : OBSERVATORY_STYLE.deckColor,
    map: deckTexture,
    roughness: 0.78,
    metalness: 0.22,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.22;
  floor.receiveShadow = true;
  floor.name = "walk-floor";
  deckGroup.add(floor);

  const plinthMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.deckStoneDark,
    roughness: 0.88,
    metalness: 0.14,
  });
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(19.1, 18.4, 0.78, 48),
    plinthMat,
  );
  plinth.position.y = -0.82;
  plinth.receiveShadow = true;
  deckGroup.add(plinth);

  const brassMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.ringColor,
    emissive: OBSERVATORY_STYLE.ringColor,
    emissiveIntensity: 0.16,
    roughness: 0.32,
    metalness: 0.82,
  });
  const slateRingMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.ringSecondary,
    roughness: 0.52,
    metalness: 0.52,
  });
  const stoneTrimMat = new THREE.MeshStandardMaterial({
    color: "#243452",
    roughness: 0.82,
    metalness: 0.16,
  });

  for (const spec of [
    { r: 5.4, tube: 0.055, y: 0.035, mat: slateRingMat },
    { r: 10.4, tube: 0.072, y: 0.04, mat: brassMat },
    { r: 15.1, tube: 0.088, y: 0.045, mat: brassMat },
    { r: 17.55, tube: 0.13, y: 0.06, mat: brassMat },
    { r: 18.18, tube: 0.09, y: -0.04, mat: slateRingMat },
  ]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(spec.r, spec.tube, 10, 96),
      spec.mat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = spec.y;
    deckGroup.add(ring);
  }

  const tickCount = 72;
  const tickGeo = new THREE.BoxGeometry(0.11, 0.04, 0.72);
  const tickMat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: 0.42,
    metalness: 0.65,
  });
  const ticks = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
  const dummy = new THREE.Object3D();
  const brassCol = new THREE.Color(OBSERVATORY_STYLE.ringColor);
  const slateCol = new THREE.Color(OBSERVATORY_STYLE.ringSecondary);
  const highlightCol = new THREE.Color(OBSERVATORY_STYLE.ringHighlight);

  for (let i = 0; i < tickCount; i += 1) {
    const angle = (i / tickCount) * Math.PI * 2;
    const isCardinal = i % 18 === 0;
    const isMajor = i % 6 === 0;
    dummy.position.set(Math.sin(angle) * 15.1, 0.032, Math.cos(angle) * 15.1);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(
      isCardinal ? 1.9 : isMajor ? 1.3 : 0.72,
      1,
      isCardinal ? 1.95 : isMajor ? 1.15 : 0.62 + rng() * 0.15,
    );
    dummy.updateMatrix();
    ticks.setMatrixAt(i, dummy.matrix);
    ticks.setColorAt(i, isCardinal ? highlightCol : isMajor ? brassCol : slateCol);
  }
  ticks.instanceMatrix.needsUpdate = true;
  if (ticks.instanceColor) ticks.instanceColor.needsUpdate = true;
  deckGroup.add(ticks);

  const dialRing = new THREE.Mesh(
    new THREE.TorusGeometry(16.55, 0.055, 8, 96),
    brassMat,
  );
  dialRing.rotation.x = Math.PI / 2;
  dialRing.position.y = 0.24;
  dialRing.name = "observatory-outer-ring";
  deckGroup.add(dialRing);

  const handrail = new THREE.Mesh(
    new THREE.TorusGeometry(17.65, 0.068, 8, 96),
    brassMat,
  );
  handrail.rotation.x = Math.PI / 2;
  handrail.position.y = 1.06;
  deckGroup.add(handrail);

  const bollardCount = 16;
  const bollards = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.17, 0.24, 1.06, 8),
    stoneTrimMat,
    bollardCount,
  );
  const lanterns = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.105, 8, 8),
    new THREE.MeshStandardMaterial({
      color: OBSERVATORY_STYLE.ringHighlight,
      emissive: OBSERVATORY_STYLE.brassLantern,
      emissiveIntensity: 0.92,
      roughness: 0.2,
    }),
    bollardCount,
  );
  for (let i = 0; i < bollardCount; i += 1) {
    const angle = (i / bollardCount) * Math.PI * 2 + Math.PI / bollardCount;
    const x = Math.cos(angle) * 17.65;
    const z = Math.sin(angle) * 17.65;
    dummy.position.set(x, 0.53, z);
    dummy.rotation.set(0, -angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollards.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 1.24, z);
    dummy.updateMatrix();
    lanterns.setMatrixAt(i, dummy.matrix);
  }
  bollards.instanceMatrix.needsUpdate = true;
  lanterns.instanceMatrix.needsUpdate = true;
  deckGroup.add(bollards);
  deckGroup.add(lanterns);

  const cardinalBases = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.32, 0.44, 1.55, 8),
    stoneTrimMat,
    4,
  );
  const cardinalSpires = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.24, 0.95, 6),
    brassMat,
    4,
  );
  for (let i = 0; i < 4; i += 1) {
    const angle = (i / 4) * Math.PI * 2;
    const x = Math.cos(angle) * 17.65;
    const z = Math.sin(angle) * 17.65;
    dummy.position.set(x, 0.78, z);
    dummy.rotation.set(0, -angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cardinalBases.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 2.02, z);
    dummy.updateMatrix();
    cardinalSpires.setMatrixAt(i, dummy.matrix);
  }
  cardinalBases.instanceMatrix.needsUpdate = true;
  cardinalSpires.instanceMatrix.needsUpdate = true;
  deckGroup.add(cardinalBases);
  deckGroup.add(cardinalSpires);

  const archGeo = new THREE.TorusGeometry(18.05, 0.1, 8, 72, Math.PI);
  for (const yaw of [-0.52, 0.52]) {
    const arch = new THREE.Mesh(archGeo, brassMat);
    arch.position.y = 0.0;
    arch.rotation.y = yaw;
    arch.scale.set(1, 0.86, 1);
    deckGroup.add(arch);
  }

  const armillary = new THREE.Mesh(
    new THREE.TorusGeometry(10.4, 0.058, 8, 96),
    brassMat,
  );
  armillary.position.y = 11.8;
  armillary.rotation.x = Math.PI * 0.5 + 0.08;
  armillary.rotation.z = 0.06;
  armillary.name = "observatory-armillary-ring";
  deckGroup.add(armillary);

  const pierBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.88, 0.72, 12),
    stoneTrimMat,
  );
  pierBase.position.y = 0.36;
  pierBase.castShadow = true;
  pierBase.receiveShadow = true;
  deckGroup.add(pierBase);

  const pierCrown = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.62, 0.16, 16),
    brassMat,
  );
  pierCrown.position.y = 0.78;
  deckGroup.add(pierCrown);

  const pierRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.032, 8, 32),
    brassMat,
  );
  pierRing.position.y = 1.28;
  pierRing.rotation.x = Math.PI * 0.22;
  pierRing.name = "observatory-pier-ring";
  deckGroup.add(pierRing);

  return deckGroup;
}

/**
 * Build a drifting sea of stylized low cloud puffs below the mountain summit.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator for cloud placement and proportions.
 *
 * Returns
 * -------
 * cloudSystem
 *     Object with instanced mesh and per-puff orbital metadata.
 */
function buildCloudSea(rng) {
  const count = 38;
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    emissive: "#0d1b36",
    emissiveIntensity: 0.28,
    roughness: 0.96,
    metalness: 0.02,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = "observatory-clouds";

  const puffs = [];
  const dummy = new THREE.Object3D();
  const cDeep = new THREE.Color(OBSERVATORY_STYLE.cloudColor);
  const cLit = new THREE.Color(OBSERVATORY_STYLE.cloudHighlight);
  const tempColor = new THREE.Color();

  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.3;
    const isOuter = i >= 18;
    const radius = isOuter ? 31 + rng() * 26 : 19 + rng() * 14;
    const baseY = isOuter ? -6.2 - rng() * 5.2 : -4.4 - rng() * 3.8;
    const sx = isOuter ? 6.2 + rng() * 4.4 : 4.2 + rng() * 3.1;
    const sy = 1.05 + rng() * 1.15;
    const sz = isOuter ? 4.8 + rng() * 3.8 : 3.6 + rng() * 2.6;
    const speed = (isOuter ? 0.012 : 0.02) + rng() * 0.014;
    const bobPhase = rng() * Math.PI * 2;
    const rotY = rng() * Math.PI * 2;

    puffs.push({ angle, radius, baseY, sx, sy, sz, speed, bobPhase, rotY });

    dummy.position.set(Math.cos(angle) * radius, baseY, Math.sin(angle) * radius);
    dummy.rotation.set(0, rotY, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);

    tempColor.copy(cDeep).lerp(cLit, isOuter ? 0.18 + rng() * 0.45 : 0.35 + rng() * 0.45);
    mesh.setColorAt(i, tempColor);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  return { mesh, puffs, dummy };
}

/**
 * Create a reusable shooting star streak that occasionally crosses the upper dome.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator for spawn schedules and trajectories.
 *
 * Returns
 * -------
 * streak
 *     Object managing the line mesh, schedule timer, and active flight vector.
 */
function buildShootingStar(rng) {
  const segments = 18;
  const positions = new Float32Array(segments * 3);
  const colors = new Float32Array(segments * 3);
  const headCol = new THREE.Color(OBSERVATORY_STYLE.shootingStarHead).multiplyScalar(1.85);
  const tailCol = new THREE.Color(OBSERVATORY_STYLE.shootingStarTail);

  for (let i = 0; i < segments; i += 1) {
    const t = i / (segments - 1);
    const fade = Math.pow(1 - t, 1.8);
    colors[i * 3] = THREE.MathUtils.lerp(headCol.r, tailCol.r, t) * fade;
    colors[i * 3 + 1] = THREE.MathUtils.lerp(headCol.g, tailCol.g, t) * fade;
    colors[i * 3 + 2] = THREE.MathUtils.lerp(headCol.b, tailCol.b, t) * fade;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.name = "observatory-shooting-star";
  line.visible = false;
  line.frustumCulled = false;

  return {
    line,
    segments,
    active: false,
    progress: 0,
    duration: 1.15,
    cooldown: 5.5 + rng() * 3.5,
    start: new THREE.Vector3(),
    end: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    cur: new THREE.Vector3(),
  };
}

/**
 * Compute world coordinates for a repository node inside the observatory.
 *
 * Horizontal coordinates map from semantic layout positions with gentle
 * deterministic jitter, while altitude reflects recency brightness.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node object containing x, y, and brightness fields.
 * rng
 *     Deterministic random generator seeded from the world seed.
 *
 * Returns
 * -------
 * pos
 *     Three.js Vector3 position suspended above the stone deck.
 */
function computeStarPosition(node, rng) {
  const rawX = Number(node.x ?? 0) * 12.2 + (rng() - 0.5) * 0.65;
  const rawZ = Number(node.y ?? 0) * 12.2 + (rng() - 0.5) * 0.65;
  let { x, z } = clampToRadius(rawX, rawZ, 14.5);

  const distFromCenter = Math.hypot(x, z);
  if (distFromCenter < OBSERVATORY_STYLE.innerPierRadius) {
    const angle = distFromCenter > 0.01 ? Math.atan2(z, x) : rng() * Math.PI * 2;
    x = Math.cos(angle) * OBSERVATORY_STYLE.innerPierRadius;
    z = Math.sin(angle) * OBSERVATORY_STYLE.innerPierRadius;
  }

  const recency = clamp(Number(node.brightness ?? 0.5), 0, 1);
  const baseHeight = 2.05 + recency * 5.65;
  const jitterY = (rng() - 0.5) * 0.48;
  return new THREE.Vector3(x, clamp(baseHeight + jitterY, 1.85, 8.2), z);
}

/**
 * Compute star scale combining repository size metric with stars and forks prominence.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node object with size, stars, and forks fields.
 *
 * Returns
 * -------
 * scale
 *     Clamped uniform scale factor for buildStar.
 */
function computeStarScale(node) {
  const sizeNorm = clamp((Number(node.size ?? 6) - 2) / 12, 0, 1);
  const stars = Math.max(0, Number(node.stars ?? 0));
  const forks = Math.max(0, Number(node.forks ?? 0));
  const prominence = clamp(Math.log1p(stars + forks * 2) / 11.8, 0, 1);
  return clamp(0.58 + sizeNorm * 0.56 + prominence * 0.46, 0.55, 1.62);
}

/**
 * Apply language tint, recency luminance, or dim wireframe styling to a star group.
 *
 * Parameters
 * ----------
 * starGroup
 *     Three.js Group returned by buildStar.
 * colorHex
 *     Primary language color string.
 * brightness
 *     Normalized recency score in [0, 1].
 * isUncertain
 *     True when the node lacks strong placement evidence.
 */
function tintStarGroup(starGroup, colorHex, brightness, isUncertain) {
  const recency = clamp(Number(brightness ?? 0.5), 0, 1);
  const tint = new THREE.Color(isUncertain ? OBSERVATORY_STYLE.uncertainColor : colorHex);
  const core = starGroup.getObjectByName("star-core");
  const halo = starGroup.getObjectByName("star-halo");
  const uncertainRing = starGroup.getObjectByName("star-uncertain-ring");
  const intensity = isUncertain ? 0.16 : 0.52 + recency * 1.18;

  if (core?.material) {
    core.material.color.copy(tint).lerp(new THREE.Color("#ffffff"), isUncertain ? 0.08 : 0.12 + recency * 0.18);
    core.material.emissive.copy(tint);
    core.material.emissiveIntensity = intensity;
    core.material.wireframe = isUncertain;
    core.material.transparent = isUncertain;
    core.material.opacity = isUncertain ? 0.46 : 1.0;
    core.userData.baseIntensity = intensity;
  }
  if (halo?.material) {
    halo.material.color.copy(tint);
    halo.material.opacity = isUncertain ? 0.05 : 0.1 + recency * 0.22;
    halo.userData.baseOpacity = halo.material.opacity;
  }
  if (uncertainRing?.material) {
    uncertainRing.material.color.set(OBSERVATORY_STYLE.uncertainColor);
    uncertainRing.material.opacity = 0.42;
  }
}

/**
 * Swap builder-allocated geometries on a star group to shared geometry instances.
 *
 * Parameters
 * ----------
 * starGroup
 *     Three.js Group created by kit.builders.buildStar.
 * shape
 *     Canonical star shape identifier.
 * sharedGeos
 *     Cache returned by createSharedStarGeometries.
 */
function shareStarGeometries(starGroup, shape, sharedGeos) {
  const shapeKey = sharedGeos[shape] ? shape : "circle";
  const core = starGroup.getObjectByName("star-core");
  if (core && core.geometry !== sharedGeos[shapeKey]) {
    core.geometry?.dispose?.();
    core.geometry = sharedGeos[shapeKey];
  }
  const halo = starGroup.getObjectByName("star-halo");
  if (halo && halo.geometry !== sharedGeos.halo) {
    halo.geometry?.dispose?.();
    halo.geometry = sharedGeos.halo;
  }
  const ring = starGroup.getObjectByName("star-uncertain-ring");
  if (ring && ring.geometry !== sharedGeos.uncertainRing) {
    ring.geometry?.dispose?.();
    ring.geometry = sharedGeos.uncertainRing;
  }
}

/**
 * Build shimmering curved constellation arcs connecting members of each cluster
 * using a clean Minimum Spanning Tree layout.
 *
 * Parameters
 * ----------
 * clusters
 *     Array of cluster descriptors from the active atlas.
 * clusterMembers
 *     Map from cluster id to arrays of member node records.
 *
 * Returns
 * -------
 * arcs
 *     Three.js LineSegments object with a custom shimmer shader, or null if empty.
 */
function buildConstellationArcs(clusters, clusterMembers) {
  const positions = [];
  const progresses = [];
  const seeds = [];
  const arcSegments = 12;
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  );
  const mid = new THREE.Vector3();
  let arcIndex = 0;

  const pushArc = (a, b) => {
    const dist = a.distanceTo(b);
    mid.addVectors(a, b).multiplyScalar(0.5);
    mid.y += 0.36 + dist * 0.085;
    curve.v0.copy(a);
    curve.v1.copy(mid);
    curve.v2.copy(b);
    const seedVal = arcIndex * 1.73;
    arcIndex += 1;

    for (let s = 0; s < arcSegments; s += 1) {
      const t0 = s / arcSegments;
      const t1 = (s + 1) / arcSegments;
      const p0 = curve.getPoint(t0);
      const p1 = curve.getPoint(t1);
      positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      progresses.push(t0, t1);
      seeds.push(seedVal, seedVal);
    }
  };

  for (const cluster of clusters ?? []) {
    if (cluster.isUncertain || cluster.id === -1) continue;
    const members = clusterMembers.get(cluster.id) ?? [];
    if (members.length < 2) continue;

    const pts = members.map((rec) => rec.basePos);
    const visited = new Array(pts.length).fill(false);
    visited[0] = true;
    const edgeDistances = [];
    const edgeSet = new Set();

    for (let step = 1; step < pts.length; step += 1) {
      let bestU = -1;
      let bestV = -1;
      let bestDist = Infinity;
      for (let u = 0; u < pts.length; u += 1) {
        if (!visited[u]) continue;
        for (let v = 0; v < pts.length; v += 1) {
          if (visited[v]) continue;
          const d = pts[u].distanceTo(pts[v]);
          if (d < bestDist) {
            bestDist = d;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestU !== -1 && bestV !== -1) {
        visited[bestV] = true;
        const key = bestU < bestV ? `${bestU}:${bestV}` : `${bestV}:${bestU}`;
        edgeSet.add(key);
        edgeDistances.push(bestDist);
        pushArc(pts[bestU], pts[bestV]);
      }
    }

    if (pts.length >= 4 && edgeDistances.length > 0) {
      const sorted = [...edgeDistances].sort((a, b) => a - b);
      const threshold = sorted[Math.floor(sorted.length / 2)] * 1.2;
      let bestA = -1;
      let bestB = -1;
      let bestD = Infinity;
      for (let i = 0; i < pts.length; i += 1) {
        for (let j = i + 1; j < pts.length; j += 1) {
          const key = `${i}:${j}`;
          if (edgeSet.has(key)) continue;
          const d = pts[i].distanceTo(pts[j]);
          if (d <= threshold && d < bestD) {
            bestD = d;
            bestA = i;
            bestB = j;
          }
        }
      }
      if (bestA !== -1) {
        pushArc(pts[bestA], pts[bestB]);
      }
    }
  }

  if (positions.length === 0) {
    return null;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("aProgress", new THREE.Float32BufferAttribute(progresses, 1));
  geometry.setAttribute("aSeed", new THREE.Float32BufferAttribute(seeds, 1));

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uBaseColor: { value: new THREE.Color(OBSERVATORY_STYLE.constellationLine) },
      uGlowColor: { value: new THREE.Color(OBSERVATORY_STYLE.constellationGlow) },
      uOpacity: { value: 0.44 },
    },
    vertexShader: `
      attribute float aProgress;
      attribute float aSeed;
      varying float vProgress;
      varying float vSeed;
      void main() {
        vProgress = aProgress;
        vSeed = aSeed;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uBaseColor;
      uniform vec3 uGlowColor;
      uniform float uOpacity;
      varying float vProgress;
      varying float vSeed;
      void main() {
        float wave = max(0.0, 0.5 + 0.5 * sin((vProgress * 6.28318) - uTime * 1.15 + vSeed));
        float shimmer = pow(wave, 5.0);
        vec3 col = mix(uBaseColor, uGlowColor, shimmer * 0.72);
        float endFade = smoothstep(0.0, 0.14, vProgress) * (1.0 - smoothstep(0.86, 1.0, vProgress));
        float alpha = uOpacity * (0.48 + shimmer * 0.78) * (0.35 + endFade * 0.65);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.name = "observatory-constellations";
  return lines;
}

/**
 * Build merged curved dependency threads curving gracefully below the star chords.
 *
 * All edges share one LineSegments draw call and store vertex ranges so follow
 * path highlighting can tint matching edges gold without rebuilding geometry.
 *
 * Parameters
 * ----------
 * dependencyEdges
 *     Array of shared-dependency edge objects from the atlas.
 * nodeRecords
 *     Map from repository name to star record metadata.
 *
 * Returns
 * -------
 * result
 *     Object containing the LineSegments mesh and edgeMeta range records.
 */
function buildDependencyThreads(dependencyEdges, nodeRecords) {
  const positions = [];
  const colors = [];
  const edgeMeta = [];
  const baseCol = new THREE.Color(OBSERVATORY_STYLE.dependencyLine);
  const segs = 10;
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(),
    new THREE.Vector3(),
    new THREE.Vector3(),
  );
  const mid = new THREE.Vector3();

  for (const edge of dependencyEdges ?? []) {
    const src = nodeRecords.get(edge?.source);
    const tgt = nodeRecords.get(edge?.target);
    if (!src || !tgt || src === tgt) continue;

    const a = src.basePos;
    const b = tgt.basePos;
    const dist = a.distanceTo(b);
    mid.addVectors(a, b).multiplyScalar(0.5);
    mid.y = Math.max(0.45, mid.y - (0.42 + dist * 0.08));

    curve.v0.copy(a);
    curve.v1.copy(mid);
    curve.v2.copy(b);

    const startVertex = positions.length / 3;
    for (let s = 0; s < segs; s += 1) {
      const p0 = curve.getPoint(s / segs);
      const p1 = curve.getPoint((s + 1) / segs);
      positions.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      colors.push(baseCol.r, baseCol.g, baseCol.b, baseCol.r, baseCol.g, baseCol.b);
    }
    edgeMeta.push({
      source: edge.source,
      target: edge.target,
      startVertex,
      vertexCount: segs * 2,
      jaccard: Number(edge.jaccard ?? 0),
    });
  }

  if (positions.length === 0) {
    return { lines: null, edgeMeta: [] };
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  const material = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });

  const lines = new THREE.LineSegments(geometry, material);
  lines.name = "observatory-dependency-threads";
  return { lines, edgeMeta };
}

/**
 * Build instanced golden satellite rings and orbiting dots for nodes with agent contributors.
 *
 * Parameters
 * ----------
 * agentRecords
 *     Array of star records where agentContributors exceeds zero.
 *
 * Returns
 * -------
 * satellites
 *     Object with ringsMesh, dotsMesh, ringMeta, and dotMeta, or null if empty.
 */
function buildAgentSatellites(agentRecords) {
  if (!agentRecords || agentRecords.length === 0) {
    return null;
  }

  const ringGeo = new THREE.TorusGeometry(1.0, 0.036, 6, 32);
  const ringMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.satelliteColor,
    emissive: OBSERVATORY_STYLE.satelliteColor,
    emissiveIntensity: 0.85,
    roughness: 0.25,
    metalness: 0.85,
    transparent: true,
    opacity: 0.82,
  });
  const ringsMesh = new THREE.InstancedMesh(ringGeo, ringMat, agentRecords.length);
  ringsMesh.name = "observatory-agent-rings";

  const dotMeta = [];
  const ringMeta = [];
  for (let i = 0; i < agentRecords.length; i += 1) {
    const rec = agentRecords[i];
    const tiltX = Math.PI * (0.32 + (i % 3) * 0.09);
    const tiltZ = ((i % 5) - 2) * 0.22;
    const radius = rec.scale * 1.08;
    const count = Math.min(3, Math.max(1, Math.floor(Number(rec.node.agentContributors ?? 1))));
    ringMeta.push({ rec, radius, tiltX, tiltZ, spinSpeed: 0.25 + (i % 4) * 0.08 });

    for (let d = 0; d < count; d += 1) {
      dotMeta.push({
        ringIndex: i,
        rec,
        radius,
        tiltX,
        tiltZ,
        angleOffset: (d / count) * Math.PI * 2 + rec.phase,
        orbitSpeed: 0.95 + (i % 3) * 0.24,
      });
    }
  }

  const dotGeo = new THREE.SphereGeometry(0.11, 8, 8);
  const dotMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.satelliteCore,
    emissive: OBSERVATORY_STYLE.satelliteColor,
    emissiveIntensity: 1.45,
    roughness: 0.15,
  });
  const dotsMesh = new THREE.InstancedMesh(dotGeo, dotMat, dotMeta.length);
  dotsMesh.name = "observatory-agent-dots";

  const dummy = new THREE.Object3D();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const localPos = new THREE.Vector3();

  /**
   * Update instanced matrices for all golden rings and orbiting agent dots.
   *
   * Parameters
   * ----------
   * elapsed
   *     Animation elapsed time in seconds.
   */
  const update = (elapsed) => {
    for (let i = 0; i < ringMeta.length; i += 1) {
      const m = ringMeta[i];
      const scaleFactor = m.rec.filteredOut ? m.radius * 0.65 : m.radius;
      dummy.position.copy(m.rec.group.position);
      dummy.rotation.set(m.tiltX, elapsed * m.spinSpeed * 0.35 + m.rec.phase, m.tiltZ);
      dummy.scale.setScalar(scaleFactor);
      dummy.updateMatrix();
      ringsMesh.setMatrixAt(i, dummy.matrix);
    }
    ringsMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < dotMeta.length; i += 1) {
      const dm = dotMeta[i];
      const angle = elapsed * dm.orbitSpeed + dm.angleOffset;
      const r = dm.rec.filteredOut ? dm.radius * 0.65 : dm.radius;
      euler.set(dm.tiltX, elapsed * ringMeta[dm.ringIndex].spinSpeed * 0.35 + dm.rec.phase, dm.tiltZ);
      quat.setFromEuler(euler);
      localPos.set(Math.cos(angle) * r, Math.sin(angle) * r, 0).applyQuaternion(quat);
      dummy.position.copy(dm.rec.group.position).add(localPos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(dm.rec.filteredOut ? 0.45 : Math.max(0.7, dm.rec.scale * 0.82));
      dummy.updateMatrix();
      dotsMesh.setMatrixAt(i, dummy.matrix);
    }
    dotsMesh.instanceMatrix.needsUpdate = true;
  };

  update(0);
  return { ringsMesh, dotsMesh, update };
}

/**
 * Update star mesh opacity and emissive emphasis for an active search query.
 *
 * Parameters
 * ----------
 * query
 *     Plain text search query matched against name, description, language, and terms.
 */
export function setSearchFilter(query) {
  if (!state) return;
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  for (const record of state.nodes.values()) {
    const { node, group } = record;
    const haystack = [
      node.repoName,
      node.description,
      node.language,
      ...(node.topTerms ?? []),
    ]
      .join(" ")
      .toLowerCase();
    const matched = q.length === 0 || haystack.includes(q);
    record.filteredOut = !matched;

    const core = group.getObjectByName("star-core");
    const halo = group.getObjectByName("star-halo");
    const question = group.getObjectByName("star-uncertain-question");
    if (core?.material) {
      core.material.transparent = !matched || Boolean(node.isUncertain);
      core.material.opacity = matched ? (node.isUncertain ? 0.46 : 1.0) : 0.16;
      core.material.emissiveIntensity = matched
        ? (core.userData.baseIntensity ?? 1.0) * (q.length > 0 ? 1.38 : 1.0)
        : 0.06;
    }
    if (halo?.material) {
      halo.material.opacity = matched
        ? (halo.userData.baseOpacity ?? 0.22) * (q.length > 0 ? 1.35 : 1.0)
        : 0.02;
    }
    if (question?.material) {
      question.material.opacity = matched ? 0.78 : 0.16;
    }
  }
  state.searchActive = q.length > 0;
  if (state.constellations?.material?.uniforms?.uOpacity) {
    state.constellations.material.uniforms.uOpacity.value = state.searchActive ? 0.16 : 0.44;
  }
  if (state.pinLines?.material) {
    state.pinLines.material.opacity = state.searchActive ? 0.12 : 0.28;
  }
  if (state.dependencyLines?.material && !state.followActive) {
    state.dependencyLines.material.opacity = state.searchActive ? 0.14 : 0.42;
  }
  if (state.satellites) {
    state.satellites.update(state.lastElapsed);
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Highlight dependency threads and draw glowing gold constellation ribbons
 * connecting an ordered sequence of repositories.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered array of repository names to connect and emphasize.
 */
export function highlightFollowPath(repoNames = []) {
  if (!state) return;
  const { followGroup, dependencyLines, dependencyEdgesMeta } = state;
  while (followGroup.children.length > 0) {
    const child = followGroup.children[0];
    followGroup.remove(child);
    disposeObject3D(child);
  }

  const rawList = Array.isArray(repoNames)
    ? repoNames
    : typeof repoNames === "string" && repoNames.length > 0
      ? [repoNames, ...(Array.isArray(arguments[1]) ? arguments[1] : [])]
      : [];
  const names = [];
  const seen = new Set();
  for (const item of rawList) {
    const name = typeof item === "string" ? item : item?.repoName;
    if (typeof name === "string" && state.nodes.has(name) && !seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }

  const active = seen.size >= 2;
  state.followActive = active;
  if (dependencyLines) {
    const colorAttr = dependencyLines.geometry.getAttribute("color");
    const baseCol = new THREE.Color(
      active ? OBSERVATORY_STYLE.dependencyDim : OBSERVATORY_STYLE.dependencyLine,
    );
    const goldCol = new THREE.Color(OBSERVATORY_STYLE.followLine);

    for (const meta of dependencyEdgesMeta) {
      const hit =
        active &&
        (seen.has(meta.source) && seen.has(meta.target));
      const c = hit ? goldCol : baseCol;
      for (let v = meta.startVertex; v < meta.startVertex + meta.vertexCount; v += 1) {
        colorAttr.setXYZ(v, c.r, c.g, c.b);
      }
    }
    colorAttr.needsUpdate = true;
    dependencyLines.material.opacity = active ? 0.94 : state.searchActive ? 0.14 : 0.42;
  }

  if (names.length >= 2) {
    const points = names.map((name) => state.nodes.get(name).basePos.clone());
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(16, points.length * 12), 0.068, 8, false);
    const tubeMat = new THREE.MeshStandardMaterial({
      color: OBSERVATORY_STYLE.followLine,
      emissive: OBSERVATORY_STYLE.followLine,
      emissiveIntensity: 1.35,
      roughness: 0.2,
      transparent: true,
      opacity: 0.92,
    });
    followGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }

  state.kit.renderer.needsRender = true;
}

/**
 * Smoothly focus the camera and astronomer near a target repository star.
 *
 * Snaps camera immediately when reduced motion is enabled.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name in the active atlas.
 */
export function focusRepo(repoName) {
  if (!state) return;
  const record = state.nodes.get(repoName);
  if (!record) return;
  const pos = record.basePos;
  const target = pos.clone();
  const cameraGoal = new THREE.Vector3(pos.x + 4.4, pos.y + 3.0, pos.z + 6.4);
  const clampedWalk = clampToRadius(pos.x * 0.72, pos.z * 0.72, OBSERVATORY_STYLE.walkRadius);
  let walkX = clampedWalk.x;
  let walkZ = clampedWalk.z;
  const walkDist = Math.hypot(walkX, walkZ);
  if (walkDist < OBSERVATORY_STYLE.innerPierRadius + 0.35) {
    const angle = walkDist > 0.01 ? Math.atan2(walkZ, walkX) : 0;
    walkX = Math.cos(angle) * (OBSERVATORY_STYLE.innerPierRadius + 0.45);
    walkZ = Math.sin(angle) * (OBSERVATORY_STYLE.innerPierRadius + 0.45);
  }
  state.controller.walkTo(walkX, walkZ);
  state.selectedRepo = repoName;

  if (state.kit.renderer.reducedMotion && state.kit.renderer.controls) {
    state.kit.renderer.controls.target.copy(target);
    state.kit.renderer.camera.position.copy(cameraGoal);
    state.kit.renderer.controls.update();
    state.focusGoal = null;
  } else {
    state.focusGoal = { target, camera: cameraGoal };
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Update renderer quality tier for the observatory scene.
 *
 * Parameters
 * ----------
 * tier
 *     Quality tier string ("low", "medium", or "high").
 */
export function updateQuality(tier) {
  if (!state) return;
  state.kit.renderer.setQualityTier(tier);
}

/**
 * Return renderer metrics and observatory scene entity counts.
 *
 * Returns
 * -------
 * stats
 *     Object with drawCalls, triangles, geometries, textures, tier, world, repoCount, and clusterCount.
 */
export function getStats() {
  if (!state) {
    return {
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      tier: "low",
      world: OBSERVATORY_STYLE.id,
      repoCount: 0,
      clusterCount: 0,
    };
  }
  return {
    ...state.kit.renderer.getStats(),
    world: OBSERVATORY_STYLE.id,
    repoCount: state.nodes.size,
    clusterCount: state.clusterCount,
  };
}

/**
 * Tear down observatory listeners, controller, controls overrides, and scene objects.
 */
export function dispose() {
  if (!state) return;
  const canvas = state.kit.renderer.renderer?.domElement;
  if (canvas) {
    canvas.removeEventListener("pointerdown", state.onPointerDown);
    canvas.removeEventListener("pointermove", state.onPointerMove);
    canvas.removeEventListener("pointerup", state.onPointerUp);
  }
  if (state.kit.renderer.controls && state.prevControlLimits) {
    state.kit.renderer.controls.maxDistance = state.prevControlLimits.maxDistance;
    state.kit.renderer.controls.maxPolarAngle = state.prevControlLimits.maxPolarAngle;
  }
  state.controller.dispose();
  state.kit.renderer.setRenderCallback(null);
  state.kit.renderer.clearScene();
  state = null;
}

/**
 * Mount the engraved mountain-peak Observatory world for an atlas and seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, clusters, and dependencyEdges.
 * seed
 *     Hex string or numeric seed for deterministic layout perturbation.
 * kit
 *     Shared WorldKit instance providing renderer, builders, and callbacks.
 */
export function init(atlas, seed, kit) {
  dispose();

  const renderer = kit.renderer;
  renderer.clearScene();
  renderer.scene.background = new THREE.Color(OBSERVATORY_STYLE.background);
  renderer.scene.fog = new THREE.FogExp2(
    OBSERVATORY_STYLE.fogColor,
    OBSERVATORY_STYLE.fogDensity,
  );
  renderer.setBloomOptions(OBSERVATORY_STYLE.bloom);

  const prevControlLimits = renderer.controls
    ? {
        maxDistance: renderer.controls.maxDistance,
        maxPolarAngle: renderer.controls.maxPolarAngle,
      }
    : null;
  renderer.camera.position.set(...OBSERVATORY_STYLE.cameraPosition);
  if (renderer.controls) {
    renderer.controls.target.set(...OBSERVATORY_STYLE.cameraTarget);
    renderer.controls.maxDistance = 68;
    renderer.controls.maxPolarAngle = Math.PI * 0.53;
    renderer.controls.update();
  }

  const rng = createRng(parseSeedInt(seed));

  const hemiLight = new THREE.HemisphereLight(
    OBSERVATORY_STYLE.hemiSkyColor,
    OBSERVATORY_STYLE.hemiGroundColor,
    OBSERVATORY_STYLE.hemiIntensity,
  );
  renderer.scene.add(hemiLight);

  const ambient = new THREE.AmbientLight(
    OBSERVATORY_STYLE.ambientColor,
    OBSERVATORY_STYLE.ambientIntensity,
  );
  renderer.scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(
    OBSERVATORY_STYLE.keyLightColor,
    OBSERVATORY_STYLE.keyLightIntensity,
  );
  keyLight.position.set(16, 28, 18);
  renderer.registerShadowLight(keyLight);
  renderer.scene.add(keyLight);

  const warmLight = new THREE.PointLight(
    OBSERVATORY_STYLE.accentLightColor,
    OBSERVATORY_STYLE.accentLightIntensity,
    46,
  );
  warmLight.position.set(-10, 6.5, 9);
  renderer.scene.add(warmLight);

  const rimLight = new THREE.PointLight(
    OBSERVATORY_STYLE.rimLightColor,
    OBSERVATORY_STYLE.rimLightIntensity,
    58,
  );
  rimLight.position.set(-14, 12, -16);
  renderer.scene.add(rimLight);

  const dome = buildCelestialDome();
  const starfield = buildStarfield(rng);
  renderer.scene.add(dome);
  renderer.scene.add(starfield);

  const mountain = buildMountainPeak(rng);
  renderer.scene.add(mountain);

  const deckTexture = createDeckTexture();
  const deck = buildAstrolabeDeck(rng, deckTexture);
  const floorMesh = deck.getObjectByName("walk-floor");
  const outerRing = deck.getObjectByName("observatory-outer-ring");
  const armillaryRing = deck.getObjectByName("observatory-armillary-ring");
  const pierRing = deck.getObjectByName("observatory-pier-ring");
  renderer.scene.add(deck);

  const cloudSystem = buildCloudSea(rng);
  renderer.scene.add(cloudSystem.mesh);

  const walkRipple = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.42, 24),
    new THREE.MeshBasicMaterial({
      color: OBSERVATORY_STYLE.ringHighlight,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  walkRipple.rotation.x = -Math.PI / 2;
  walkRipple.position.y = 0.06;
  walkRipple.visible = false;
  renderer.scene.add(walkRipple);

  const sharedStarGeos = createSharedStarGeometries();
  const questionGeo = createQuestionMarkerGeometry();
  const questionMat = new THREE.LineBasicMaterial({
    color: OBSERVATORY_STYLE.uncertainColor,
    transparent: true,
    opacity: 0.78,
  });

  const nodeRecords = new Map();
  const agentRecords = [];
  const questionMarkers = [];
  const pickables = [];
  const clusterMembers = new Map();
  const pinPositions = [];
  const pinColors = [];
  const deckPinCol = new THREE.Color(OBSERVATORY_STYLE.gridLine);
  const tempPinCol = new THREE.Color();

  let hasRecentRepos = false;
  const nodes = atlas?.nodes ?? [];
  const newestPushMs = Math.max(
    ...nodes.map((n) => new Date(n.pushedAt || 0).getTime()),
    0,
  );

  for (const node of nodes) {
    const pos = computeStarPosition(node, rng);
    const scale = computeStarScale(node);
    const isUncertain = Boolean(node.isUncertain);
    const langHex = kit.builders.getLanguageColor(node.language);
    const starGroup = kit.builders.buildStar(node.shape, isUncertain, scale);
    shareStarGeometries(starGroup, node.shape, sharedStarGeos);
    starGroup.position.copy(pos);
    tintStarGroup(starGroup, langHex, node.brightness ?? 0.5, isUncertain);

    if (isUncertain) {
      const qMarker = new THREE.LineSegments(questionGeo, questionMat);
      qMarker.name = "star-uncertain-question";
      qMarker.position.set(0, 0, 0);
      qMarker.scale.setScalar(1.35);
      starGroup.add(qMarker);
      questionMarkers.push(qMarker);
    }

    starGroup.userData.repoName = node.repoName;
    starGroup.traverse((child) => {
      if (child.isMesh) {
        child.userData.repoName = node.repoName;
        pickables.push(child);
      }
    });
    renderer.scene.add(starGroup);

    const pinTop = Math.max(0.15, pos.y - scale * 0.42);
    pinPositions.push(pos.x, 0.05, pos.z, pos.x, pinTop, pos.z);
    tempPinCol.copy(deckPinCol).lerp(new THREE.Color(langHex), isUncertain ? 0.08 : 0.25);
    pinColors.push(
      deckPinCol.r,
      deckPinCol.g,
      deckPinCol.b,
      tempPinCol.r,
      tempPinCol.g,
      tempPinCol.b,
    );

    const rec = {
      node,
      group: starGroup,
      basePos: pos.clone(),
      scale,
      phase: rng() * Math.PI * 2,
      twinkleSpeed: 0.9 + rng() * 0.9,
      filteredOut: false,
      hovered: false,
    };
    nodeRecords.set(node.repoName, rec);

    if (Number(node.agentContributors ?? 0) > 0) {
      agentRecords.push(rec);
    }

    if (Number(node.brightness ?? 0) >= 0.72) {
      hasRecentRepos = true;
    } else if (newestPushMs > 0 && node.pushedAt) {
      const daysAgo = (newestPushMs - new Date(node.pushedAt).getTime()) / 86400000;
      if (daysAgo <= OBSERVATORY_STYLE.recentThresholdDays && Number(node.brightness ?? 0) >= 0.65) {
        hasRecentRepos = true;
      }
    }

    const bucket = clusterMembers.get(node.clusterId) ?? [];
    bucket.push(rec);
    clusterMembers.set(node.clusterId, bucket);
  }

  let pinLines = null;
  if (pinPositions.length > 0) {
    const pinGeo = new THREE.BufferGeometry();
    pinGeo.setAttribute("position", new THREE.Float32BufferAttribute(pinPositions, 3));
    pinGeo.setAttribute("color", new THREE.Float32BufferAttribute(pinColors, 3));
    const pinMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    pinLines = new THREE.LineSegments(pinGeo, pinMat);
    pinLines.name = "observatory-star-pins";
    renderer.scene.add(pinLines);
  }

  const constellations = buildConstellationArcs(atlas?.clusters ?? [], clusterMembers);
  if (constellations) {
    renderer.scene.add(constellations);
  }

  const { lines: dependencyLines, edgeMeta: dependencyEdgesMeta } = buildDependencyThreads(
    atlas?.dependencyEdges ?? [],
    nodeRecords,
  );
  if (dependencyLines) {
    renderer.scene.add(dependencyLines);
  }

  const satellites = buildAgentSatellites(agentRecords);
  if (satellites) {
    renderer.scene.add(satellites.ringsMesh);
    renderer.scene.add(satellites.dotsMesh);
  }

  for (const cluster of atlas?.clusters ?? []) {
    const members = clusterMembers.get(cluster.id) ?? [];
    if (members.length === 0) continue;

    const avg = members
      .reduce((acc, rec) => acc.add(rec.basePos), new THREE.Vector3())
      .divideScalar(members.length);
    const maxY = Math.max(...members.map((rec) => rec.basePos.y));
    const keywordTitle =
      Array.isArray(cluster.keywords) && cluster.keywords.length > 0
        ? cluster.keywords.slice(0, 2).join(" · ")
        : "";
    const rawTitle = cluster.isUncertain
      ? "Uncertain"
      : cluster.label || keywordTitle || "Cluster";
    const title = rawTitle.length > 20 ? `${rawTitle.slice(0, 19).trimEnd()}…` : rawTitle;
    const confPct = Math.round(clamp(Number(cluster.confidence ?? 0), 0, 1) * 100);
    const repoCount = Array.isArray(cluster.repoNames) ? cluster.repoNames.length : members.length;
    const subtitle = `${confPct}% confidence · ${repoCount} repos`;

    const label = kit.builders.createLabelSprite(title, subtitle, {
      bg: OBSERVATORY_STYLE.labelBg,
      border: OBSERVATORY_STYLE.labelBorder,
      titleColor: OBSERVATORY_STYLE.labelTitle,
      subtitleColor: OBSERVATORY_STYLE.labelSubtitle,
      scale: 0.88,
    });
    label.position.set(avg.x, avg.y * 0.6 + maxY * 0.4 + 1.85, avg.z);
    renderer.scene.add(label);
  }

  const shootingStar = hasRecentRepos ? buildShootingStar(rng) : null;
  if (shootingStar) {
    renderer.scene.add(shootingStar.line);
  }

  const followGroup = new THREE.Group();
  followGroup.name = "observatory-follow-path";
  renderer.scene.add(followGroup);

  const character = kit.builders.buildCharacter("astronomer");
  character.position.set(0, 0, 7.6);
  character.rotation.y = Math.PI;
  renderer.scene.add(character);

  const controller = kit.createCharacterController(character, {
    mode: "orbit",
    bounds: {
      minX: -OBSERVATORY_STYLE.walkRadius,
      maxX: OBSERVATORY_STYLE.walkRadius,
      minZ: -OBSERVATORY_STYLE.walkRadius,
      maxZ: OBSERVATORY_STYLE.walkRadius,
    },
    speed: 6.5,
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let hoveredRepo = null;
  let rippleAge = -1;

  /**
   * Convert a pointer event into normalized device coordinates on the canvas.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointer event on the renderer canvas.
   *
   * Returns
   * -------
   * valid
   *     True when canvas bounds allowed coordinate conversion.
   */
  const updatePointer = (event) => {
    const canvas = renderer.renderer?.domElement;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  };

  /**
   * Store initial pointer coordinates to distinguish clicks from orbit drags.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerdown event.
   */
  const onPointerDown = (event) => {
    pointerDownPos = { x: event.clientX, y: event.clientY };
    if (state) state.focusGoal = null;
  };

  /**
   * Report hovered repository names as the pointer sweeps across stars.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointermove event.
   */
  const onPointerMove = (event) => {
    if (!updatePointer(event)) return;
    raycaster.setFromCamera(pointer, renderer.camera);
    const hits = raycaster.intersectObjects(pickables, false);
    const nextRepo = hits.length > 0 ? hits[0].object.userData.repoName : null;
    if (nextRepo !== hoveredRepo) {
      if (hoveredRepo && nodeRecords.has(hoveredRepo)) {
        nodeRecords.get(hoveredRepo).hovered = false;
      }
      hoveredRepo = nextRepo;
      if (hoveredRepo && nodeRecords.has(hoveredRepo)) {
        nodeRecords.get(hoveredRepo).hovered = true;
      }
      kit.hoverRepo(nextRepo, nextRepo ? nodeRecords.get(nextRepo)?.node ?? null : null);
      const canvas = renderer.renderer?.domElement;
      if (canvas) {
        canvas.style.cursor = nextRepo ? "pointer" : "grab";
      }
      renderer.needsRender = true;
    }
  };

  /**
   * Select a clicked star or walk the astronomer to a clicked deck point.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerup event.
   */
  const onPointerUp = (event) => {
    const moved = Math.hypot(
      event.clientX - pointerDownPos.x,
      event.clientY - pointerDownPos.y,
    );
    if (moved > 6 || !updatePointer(event)) return;
    raycaster.setFromCamera(pointer, renderer.camera);
    const repoHits = raycaster.intersectObjects(pickables, false);
    if (repoHits.length > 0) {
      const repoName = repoHits[0].object.userData.repoName;
      kit.selectRepo(repoName, nodeRecords.get(repoName)?.node ?? null);
      kit.notifyHintUsed("select-node", { world: OBSERVATORY_STYLE.id });
      return;
    }
    if (floorMesh) {
      const floorHits = raycaster.intersectObject(floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        const clamped = clampToRadius(pt.x, pt.z, OBSERVATORY_STYLE.walkRadius);
        controller.walkTo(clamped.x, clamped.z);
        if (!renderer.reducedMotion) {
          walkRipple.position.set(clamped.x, 0.06, clamped.z);
          walkRipple.scale.setScalar(1);
          walkRipple.material.opacity = 0.85;
          walkRipple.visible = true;
          rippleAge = 0;
        }
        kit.notifyHintUsed("walk-click", { world: OBSERVATORY_STYLE.id });
      }
    }
  };

  const canvas = renderer.renderer?.domElement;
  if (canvas) {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
  }

  state = {
    kit,
    controller,
    nodes: nodeRecords,
    clusterCount: (atlas?.clusters ?? []).length,
    followGroup,
    constellations,
    pinLines,
    dependencyLines,
    dependencyEdgesMeta,
    satellites,
    prevControlLimits,
    focusGoal: null,
    selectedRepo: null,
    searchActive: false,
    followActive: false,
    lastElapsed: 0,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };

  const cloudDummy = cloudSystem.dummy;

  renderer.setRenderCallback((dt, elapsed) => {
    const reduced = Boolean(renderer.reducedMotion);
    const animTime = reduced ? 0 : elapsed;
    if (state) state.lastElapsed = animTime;

    if (dome.material.uniforms?.uTime) {
      dome.material.uniforms.uTime.value = animTime;
    }
    if (starfield.material.uniforms?.uTime) {
      starfield.material.uniforms.uTime.value = animTime;
    }
    if (constellations?.material?.uniforms?.uTime) {
      constellations.material.uniforms.uTime.value = animTime;
    }

    if (!reduced) {
      if (outerRing) outerRing.rotation.z = animTime * 0.032;
      if (armillaryRing) armillaryRing.rotation.y = animTime * 0.025;
      if (pierRing) pierRing.rotation.y = animTime * 0.22;

      for (let i = 0; i < cloudSystem.puffs.length; i += 1) {
        const p = cloudSystem.puffs[i];
        const angle = p.angle + animTime * p.speed;
        const bob = Math.sin(animTime * 0.35 + p.bobPhase) * 0.38;
        cloudDummy.position.set(Math.cos(angle) * p.radius, p.baseY + bob, Math.sin(angle) * p.radius);
        cloudDummy.rotation.set(0, p.rotY + animTime * 0.02, 0);
        cloudDummy.scale.set(p.sx, p.sy, p.sz);
        cloudDummy.updateMatrix();
        cloudSystem.mesh.setMatrixAt(i, cloudDummy.matrix);
      }
      cloudSystem.mesh.instanceMatrix.needsUpdate = true;

      if (shootingStar && dt > 0) {
        if (!shootingStar.active) {
          shootingStar.cooldown -= dt;
          if (shootingStar.cooldown <= 0) {
            const az = rng() * Math.PI * 2;
            const span = 0.65 + rng() * 0.55;
            const r = 68 + rng() * 10;
            const y0 = 28 + rng() * 16;
            const y1 = 14 + rng() * 12;
            shootingStar.start.set(Math.cos(az) * r, y0, Math.sin(az) * r);
            shootingStar.end.set(Math.cos(az + span) * r, y1, Math.sin(az + span) * r);
            shootingStar.dir.subVectors(shootingStar.end, shootingStar.start).normalize();
            shootingStar.progress = 0;
            shootingStar.active = true;
            shootingStar.line.visible = true;
          }
        } else {
          shootingStar.progress += dt / shootingStar.duration;
          if (shootingStar.progress >= 1) {
            shootingStar.active = false;
            shootingStar.line.visible = false;
            shootingStar.cooldown = 9.5 + rng() * 8.5;
          } else {
            const posArr = shootingStar.line.geometry.attributes.position.array;
            const t = shootingStar.progress;
            const trailLen = 11.5;
            for (let s = 0; s < shootingStar.segments; s += 1) {
              const frac = s / (shootingStar.segments - 1);
              shootingStar.cur
                .copy(shootingStar.start)
                .lerp(shootingStar.end, t)
                .addScaledVector(shootingStar.dir, -frac * trailLen);
              posArr[s * 3] = shootingStar.cur.x;
              posArr[s * 3 + 1] = shootingStar.cur.y;
              posArr[s * 3 + 2] = shootingStar.cur.z;
            }
            shootingStar.line.geometry.attributes.position.needsUpdate = true;
          }
        }
      }

      if (rippleAge >= 0 && dt > 0) {
        rippleAge += dt;
        if (rippleAge >= 0.65) {
          walkRipple.visible = false;
          rippleAge = -1;
        } else {
          const p = rippleAge / 0.65;
          walkRipple.scale.setScalar(1 + p * 2.2);
          walkRipple.material.opacity = (1 - p) * 0.72;
        }
      }
    } else if (shootingStar && shootingStar.line.visible) {
      shootingStar.line.visible = false;
      shootingStar.active = false;
    }

    const searchBoost = state?.searchActive ? 1.35 : 1.0;
    for (const record of nodeRecords.values()) {
      const core = record.group.getObjectByName("star-core");
      const halo = record.group.getObjectByName("star-halo");
      if (!reduced) {
        record.group.rotation.y = animTime * 0.14 + record.phase;
      }
      if (core?.material && !record.filteredOut) {
        const baseInt = core.userData.baseIntensity ?? 1.0;
        const twinkle = reduced ? 1.0 : 0.88 + 0.12 * Math.sin(animTime * record.twinkleSpeed + record.phase);
        const hoverBoost = record.hovered ? 0.35 : 0;
        core.material.emissiveIntensity = baseInt * searchBoost * twinkle + hoverBoost;
      }
      if (halo?.material && !record.filteredOut) {
        const baseOp = halo.userData.baseOpacity ?? 0.2;
        const pulse = reduced ? 1.0 : 0.84 + 0.16 * Math.sin(animTime * record.twinkleSpeed + record.phase + 0.6);
        halo.material.opacity = baseOp * searchBoost * pulse + (record.hovered ? 0.1 : 0);
      }
    }

    for (const qMarker of questionMarkers) {
      qMarker.lookAt(renderer.camera.position);
    }

    if (satellites) {
      satellites.update(animTime);
    }

    controller.update(dt, renderer.camera, renderer.controls);
    const charPos = controller.getPosition();
    const clampedChar = clampToRadius(charPos.x, charPos.z, OBSERVATORY_STYLE.walkRadius);
    if (clampedChar.x !== charPos.x || clampedChar.z !== charPos.z) {
      character.position.x = clampedChar.x;
      character.position.z = clampedChar.z;
    }

    if (state?.focusGoal && renderer.controls && dt > 0 && !reduced) {
      const k = Math.min(1, dt * 4);
      renderer.controls.target.lerp(state.focusGoal.target, k);
      renderer.camera.position.lerp(state.focusGoal.camera, k);
      if (renderer.camera.position.distanceTo(state.focusGoal.camera) < 0.25) {
        state.focusGoal = null;
      }
    }
  });

  renderer.start();
}

export default {
  init,
  dispose,
  focusRepo,
  setSearchFilter,
  highlightFollowPath,
  updateQuality,
  getStats,
};

import * as THREE from "three"

const MAX_ISLANDS = 16
const OCEAN_SIZE = 900
const OCEAN_SEGMENTS = 80
const SKY_RADIUS = 420
const SKY_WIDTH_SEGMENTS = 32
const SKY_HEIGHT_SEGMENTS = 16

const DAY_THEME = Object.freeze({
  background: "#8fc4e8",
  fogColor: "#cbe0ee",
  fogNear: 70,
  fogFar: 280,
  sunColor: "#ffe7c2",
  sunIntensity: 3.1,
  hemiSky: "#b8dcff",
  hemiGround: "#2c4a5e",
  hemiIntensity: 0.55,
  rimColor: "#7dd3fc",
  rimIntensity: 0.35,
  envIntensity: 0.72,
  skyZenith: "#1c5d99",
  skyMid: "#5b9fd1",
  skyHorizon: "#f2c191",
  sunDiscColor: "#fff4d6",
  sunHaloColor: "#ffb86c",
  cloudColor: "#fff6eb",
  cloudShadow: "#a9bdd1",
  oceanDeep: "#0e4369",
  oceanCoastal: "#1d7ca1",
  oceanShallow: "#48b8c8",
  oceanFoam: "#e8f8fb",
  oceanSkyTop: "#2b6ea8",
  oceanSkyHorizon: "#efc396",
  oceanSunColor: "#ffe3ad",
  mountainDark: "#3e4f4b",
  mountainMid: "#56685d",
  mountainHigh: "#7c8d84",
  darkFactor: 0.0,
})

const NIGHT_THEME = Object.freeze({
  background: "#131830",
  fogColor: "#24223d",
  fogNear: 64,
  fogFar: 255,
  sunColor: "#ffb97a",
  sunIntensity: 1.35,
  hemiSky: "#4d5e94",
  hemiGround: "#162030",
  hemiIntensity: 0.36,
  rimColor: "#38bdf8",
  rimIntensity: 0.28,
  envIntensity: 0.38,
  skyZenith: "#0c1026",
  skyMid: "#24234a",
  skyHorizon: "#c46d46",
  sunDiscColor: "#ffd099",
  sunHaloColor: "#d96c3f",
  cloudColor: "#634c5e",
  cloudShadow: "#1b1d36",
  oceanDeep: "#071d33",
  oceanCoastal: "#0d3852",
  oceanShallow: "#1c6375",
  oceanFoam: "#7ca8bd",
  oceanSkyTop: "#131c3d",
  oceanSkyHorizon: "#9e5940",
  oceanSunColor: "#ffb370",
  mountainDark: "#1c2233",
  mountainMid: "#2a2f42",
  mountainHigh: "#474154",
  darkFactor: 1.0,
})

const SUN_DIRECTION = new THREE.Vector3(0.62, 0.34, -0.71).normalize()

const OCEAN_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uIslandPos[${MAX_ISLANDS}];
uniform int uIslandCount;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveHeight;

float computeWave(vec2 p, float t) {
  float w1 = sin(p.x * 0.095 + t * 0.85) * cos(p.y * 0.072 - t * 0.62) * 0.055;
  float w2 = sin(p.x * 0.19 - p.y * 0.15 + t * 1.25) * 0.028;
  float w3 = cos(p.x * 0.043 + p.y * 0.058 + t * 0.45) * 0.032;
  return w1 + w2 + w3;
}

float islandMask(vec2 xz) {
  float mask = 1.0;
  for (int i = 0; i < ${MAX_ISLANDS}; i++) {
    if (i >= uIslandCount) break;
    float d = length(xz - uIslandPos[i].xy) - uIslandPos[i].z;
    float flatten = smoothstep(-2.0, 6.0, d);
    mask = min(mask, flatten);
  }
  return mask;
}

void main() {
  vUv = uv;
  vec4 world = modelMatrix * vec4(position, 1.0);
  float mask = islandMask(world.xz);
  float wave = computeWave(world.xz, uTime) * mask;
  world.y += wave;
  vWorldPos = world.xyz;
  vWaveHeight = wave;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`

const OCEAN_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uDeepColor;
uniform vec3 uCoastalColor;
uniform vec3 uShallowColor;
uniform vec3 uFoamColor;
uniform vec3 uSkyTopColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSunColor;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uDark;
uniform vec3 uIslandPos[${MAX_ISLANDS}];
uniform int uIslandCount;

varying vec3 vWorldPos;
varying vec2 vUv;
varying float vWaveHeight;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float waveHeightOctaves(vec2 p, float t) {
  vec2 p1 = p * 0.14 + vec2(t * 0.22, -t * 0.16);
  vec2 p2 = p * 0.31 + vec2(-t * 0.29, t * 0.24);
  float n1 = noise2(p1);
  float n2 = noise2(p2);
  return n1 * 0.65 + n2 * 0.35;
}

vec3 computeNormal(vec2 p, float t) {
  float e = 0.45;
  float hC = waveHeightOctaves(p, t);
  float hX = waveHeightOctaves(p + vec2(e, 0.0), t);
  float hZ = waveHeightOctaves(p + vec2(0.0, e), t);
  float strength = mix(0.95, 0.72, uDark);
  return normalize(vec3((hC - hX) * strength, 1.0, (hC - hZ) * strength));
}

void main() {
  vec2 xz = vWorldPos.xz;
  vec3 normal = computeNormal(xz, uTime);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec3 sunDir = normalize(uSunDir);

  float minEdgeDist = 1000.0;
  for (int i = 0; i < ${MAX_ISLANDS}; i++) {
    if (i >= uIslandCount) break;
    float d = length(xz - uIslandPos[i].xy) - uIslandPos[i].z;
    minEdgeDist = min(minEdgeDist, d);
  }

  float radialDist = length(xz);
  float shallowFactor = uIslandCount > 0
    ? 1.0 - smoothstep(-1.5, 16.0, minEdgeDist)
    : 0.0;
  float coastalFactor = uIslandCount > 0
    ? 1.0 - smoothstep(4.0, 52.0, minEdgeDist)
    : 1.0 - smoothstep(10.0, 95.0, radialDist);

  vec3 waterColor = mix(uDeepColor, uCoastalColor, clamp(coastalFactor, 0.0, 1.0));
  waterColor = mix(waterColor, uShallowColor, clamp(shallowFactor, 0.0, 1.0));

  float crest = smoothstep(-0.03, 0.09, vWaveHeight);
  waterColor = mix(waterColor, waterColor * 1.14, crest * 0.35);

  float ndotv = clamp(dot(normal, viewDir), 0.0, 1.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);
  vec3 reflDir = reflect(-viewDir, normal);
  float skyGrad = clamp(reflDir.y * 1.8, 0.0, 1.0);
  vec3 skyRefl = mix(uSkyHorizonColor, uSkyTopColor, skyGrad);

  vec3 halfVec = normalize(sunDir + viewDir);
  float ndoth = max(dot(normal, halfVec), 0.0);
  float specBroad = pow(ndoth, 48.0) * 0.55;
  float specSharp = pow(ndoth, 280.0) * 2.2;
  float sparkleNoise = noise2(xz * 1.15 + vec2(uTime * 1.1, -uTime * 0.85));
  float sparkle = smoothstep(0.68, 0.94, sparkleNoise) * pow(ndoth, 18.0) * 1.4;
  vec3 specular = uSunColor * (specBroad + specSharp + sparkle) * mix(1.0, 0.7, uDark);

  vec3 color = mix(waterColor, skyRefl, fresnel * 0.62) + specular;

  if (uIslandCount > 0) {
    float rippleNoise = noise2(xz * 0.55 + vec2(uTime * 0.25, uTime * 0.18));
    float ring1 = 1.0 - smoothstep(0.0, 1.1, abs(minEdgeDist - (0.7 + sin(uTime * 1.3 + rippleNoise * 4.0) * 0.35)));
    float ring2 = 1.0 - smoothstep(0.0, 0.95, abs(minEdgeDist - (2.6 + sin(uTime * 1.1 + 1.8 + rippleNoise * 3.5) * 0.5)));
    float ring3 = 1.0 - smoothstep(0.0, 1.4, abs(minEdgeDist - (5.1 + cos(uTime * 0.9 + rippleNoise * 3.0) * 0.6)));
    float shoreHug = 1.0 - smoothstep(-0.8, 1.8, minEdgeDist);
    float foam = max(shoreHug * 0.85, max(ring1 * 0.8, max(ring2 * 0.48, ring3 * 0.24)));
    foam *= smoothstep(-2.5, -0.3, minEdgeDist);
    foam *= smoothstep(0.18, 0.72, rippleNoise + shoreHug * 0.5);
    color = mix(color, uFoamColor, clamp(foam, 0.0, 0.9));
  }

  float dist = length(cameraPosition - vWorldPos);
  float fogFactor = smoothstep(uFogNear, uFogFar, dist);
  color = mix(color, uFogColor, clamp(fogFactor, 0.0, 1.0));

  gl_FragColor = vec4(color, 1.0);
}
`

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vLocalDir;

void main() {
  vLocalDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunDiscColor;
uniform vec3 uSunHaloColor;
uniform vec3 uCloudColor;
uniform vec3 uCloudShadow;
uniform float uDark;

varying vec3 vLocalDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    value += noise2(p) * amp;
    p = p * 2.03 + vec2(13.1, 7.7);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec3 dir = normalize(vLocalDir);
  vec3 sunDir = normalize(uSunDir);

  float up = clamp(dir.y, 0.0, 1.0);
  float rayleighBand = pow(1.0 - up, 2.3);
  vec3 sky = mix(uZenithColor, uMidColor, pow(1.0 - up, 1.15));
  sky = mix(sky, uHorizonColor, rayleighBand);

  if (dir.y < 0.0) {
    sky = mix(uHorizonColor, uZenithColor * 0.45, clamp(-dir.y * 3.0, 0.0, 1.0));
  }

  float sunCos = max(dot(dir, sunDir), 0.0);
  float mieGlow = pow(sunCos, 5.0) * mix(0.42, 0.55, uDark);
  float sunHalo = pow(sunCos, 32.0) * 0.65;
  float sunDisc = smoothstep(0.9968, 0.9992, sunCos) * mix(1.45, 0.85, uDark);

  sky += uSunHaloColor * (mieGlow + sunHalo) * smoothstep(-0.18, 0.08, dir.y);
  sky += uSunDiscColor * sunDisc * smoothstep(-0.08, 0.02, dir.y);

  float duskBand = exp(-abs(dir.y - 0.04) * 11.0) * (0.45 + 0.55 * pow(sunCos, 2.0));
  sky = mix(sky, uSunHaloColor * 0.95, duskBand * mix(0.28, 0.42, uDark));

  if (dir.y > 0.02) {
    vec2 cloudUv = dir.xz / (dir.y + 0.22) * 1.45;
    cloudUv += vec2(uTime * 0.012, uTime * 0.005);
    float c1 = fbm(cloudUv);
    float c2 = fbm(cloudUv * 1.8 - vec2(uTime * 0.008, -uTime * 0.006));
    float cloudDensity = smoothstep(0.49, 0.78, c1 * 0.75 + c2 * 0.25);
    float horizonFade = smoothstep(0.02, 0.26, dir.y);
    float lit = clamp(0.45 + 0.55 * pow(sunCos, 2.0) + (c1 - c2) * 0.6, 0.0, 1.0);
    vec3 cloudShade = mix(uCloudShadow, uCloudColor, lit);
    sky = mix(sky, cloudShade, cloudDensity * horizonFade * mix(0.68, 0.42, uDark));
  }

  gl_FragColor = vec4(sky, 1.0);
}
`

/**
 * Normalize island entries into a fixed-length array of Vector3 values.
 *
 * Parameters
 * ----------
 * islands : Array<object>
 *     Island descriptors containing horizontal coordinates and radius.
 *
 * Returns
 * -------
 * object
 *     Normalized uniform array of length MAX_ISLANDS and valid count.
 */
function normalizeIslandUniforms(islands) {
  const list = Array.isArray(islands) ? islands : []
  const count = Math.min(list.length, MAX_ISLANDS)
  const positions = Array.from({ length: MAX_ISLANDS }, () => new THREE.Vector3(0, 0, 0))

  for (let i = 0; i < count; i++) {
    const island = list[i] || {}
    const x = Number.isFinite(island.x) ? island.x : 0
    const z = Number.isFinite(island.z) ? island.z : 0
    const r = Number.isFinite(island.r)
      ? island.r
      : Number.isFinite(island.radius)
        ? island.radius
        : 8
    positions[i].set(x, z, r)
  }

  return { positions, count }
}

/**
 * Evaluate deterministic ridge elevation for the distant coastal mountain ring.
 *
 * Parameters
 * ----------
 * angle : number
 *     Azimuth angle around the bay center in radians.
 * ringT : number
 *     Normalized radial position across a ridge band from 0 to 1.
 * seed : number
 *     Phase offset separating stacked mountain ranges.
 * baseHeight : number
 *     Peak height multiplier for the ridge band.
 *
 * Returns
 * -------
 * number
 *     Vertical elevation in world units.
 */
function mountainElevation(angle, ringT, seed, baseHeight) {
  const ridgeProfile = Math.sin(Math.PI * ringT)
  const harmonic =
    0.55 +
    0.26 * Math.sin(angle * 3.0 + seed * 1.3) +
    0.18 * Math.sin(angle * 7.0 - seed * 2.1) +
    0.12 * Math.cos(angle * 11.0 + seed * 0.7) +
    0.08 * Math.sin(angle * 19.0 + seed * 3.4)
  const peakFactor = Math.max(0.08, harmonic)
  const valleyBreak = 0.72 + 0.28 * Math.cos(angle * 2.0 - seed * 0.8)
  return Math.max(0, ridgeProfile * peakFactor * valleyBreak * baseHeight)
}

/**
 * Build a smooth annular coastal mountain ridge mesh.
 *
 * Parameters
 * ----------
 * options : object
 *     Ridge dimensions, segmentation, phase seed, and theme palette.
 *
 * Returns
 * -------
 * THREE.Mesh
 *     Mountain ridge mesh with vertex colors and smooth normals.
 */
function createMountainRidge({
  innerRadius,
  outerRadius,
  radialSegments,
  angularSegments,
  baseHeight,
  seed,
  theme,
}) {
  const positions = []
  const colors = []
  const indices = []

  const darkColor = new THREE.Color(theme.mountainDark)
  const midColor = new THREE.Color(theme.mountainMid)
  const highColor = new THREE.Color(theme.mountainHigh)
  const tmpColor = new THREE.Color()

  for (let r = 0; r <= radialSegments; r++) {
    const ringT = r / radialSegments
    const radius = innerRadius + (outerRadius - innerRadius) * ringT

    for (let a = 0; a <= angularSegments; a++) {
      const angle = (a / angularSegments) * Math.PI * 2
      const wobble =
        Math.sin(angle * 5.0 + seed) * 4.5 + Math.cos(angle * 9.0 - seed * 1.4) * 2.2
      const rad = radius + wobble * (0.35 + 0.65 * Math.sin(Math.PI * ringT))
      const x = Math.cos(angle) * rad
      const z = Math.sin(angle) * rad
      const rawY = mountainElevation(angle, ringT, seed, baseHeight)
      const y = r === 0 || r === radialSegments ? -1.5 : rawY - 0.6

      positions.push(x, y, z)

      const heightNorm = THREE.MathUtils.clamp(y / Math.max(1, baseHeight * 0.85), 0, 1)
      if (heightNorm < 0.5) {
        tmpColor.copy(darkColor).lerp(midColor, heightNorm * 2)
      } else {
        tmpColor.copy(midColor).lerp(highColor, (heightNorm - 0.5) * 2)
      }
      colors.push(tmpColor.r, tmpColor.g, tmpColor.b)
    }
  }

  const rowStride = angularSegments + 1
  for (let r = 0; r < radialSegments; r++) {
    for (let a = 0; a < angularSegments; a++) {
      const i0 = r * rowStride + a
      const i1 = i0 + 1
      const i2 = i0 + rowStride
      const i3 = i2 + 1
      indices.push(i0, i2, i1)
      indices.push(i1, i2, i3)
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.03,
    fog: true,
    side: THREE.FrontSide,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.receiveShadow = false
  mesh.castShadow = false
  return mesh
}

/**
 * Recolor a mountain ridge mesh geometry to match the active lighting theme.
 *
 * Parameters
 * ----------
 * mesh : THREE.Mesh
 *     Mountain ridge mesh whose vertex color attribute will be updated.
 * baseHeight : number
 *     Peak height multiplier used when normalizing elevation.
 * theme : object
 *     Active day or night theme color palette.
 */
function recolorMountainRidge(mesh, baseHeight, theme) {
  const pos = mesh.geometry.getAttribute("position")
  const col = mesh.geometry.getAttribute("color")
  if (!pos || !col) return

  const darkColor = new THREE.Color(theme.mountainDark)
  const midColor = new THREE.Color(theme.mountainMid)
  const highColor = new THREE.Color(theme.mountainHigh)
  const tmpColor = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i)
    const heightNorm = THREE.MathUtils.clamp(y / Math.max(1, baseHeight * 0.85), 0, 1)
    if (heightNorm < 0.5) {
      tmpColor.copy(darkColor).lerp(midColor, heightNorm * 2)
    } else {
      tmpColor.copy(midColor).lerp(highColor, (heightNorm - 0.5) * 2)
    }
    col.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b)
  }

  col.needsUpdate = true
}

/**
 * Create the animated ocean plane, atmospheric sky dome, distant coastal
 * mountains, and lighting rig for the metropolis zoning world.
 *
 * Parameters
 * ----------
 * options : object, optional
 *     Configuration containing island footprints, scene radius, and motion
 *     preference.
 *
 * Returns
 * -------
 * object
 *     Scene groups, lights rig, theme setter, update loop, and dispose hook.
 */
export function createOceanAndSky({ islands = [], radius = 40, reducedMotion = false } = {}) {
  const group = new THREE.Group()
  group.name = "zoning-ocean-sky"

  const outskirtsGroup = new THREE.Group()
  outskirtsGroup.name = "zoning-outskirts"

  const { positions: islandPositions, count: islandCount } = normalizeIslandUniforms(islands)
  const initialTheme = DAY_THEME
  const sunDir = SUN_DIRECTION.clone()

  const oceanGeometry = new THREE.PlaneGeometry(
    OCEAN_SIZE,
    OCEAN_SIZE,
    OCEAN_SEGMENTS,
    OCEAN_SEGMENTS,
  )
  oceanGeometry.rotateX(-Math.PI / 2)

  const oceanMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uDeepColor: { value: new THREE.Color(initialTheme.oceanDeep) },
      uCoastalColor: { value: new THREE.Color(initialTheme.oceanCoastal) },
      uShallowColor: { value: new THREE.Color(initialTheme.oceanShallow) },
      uFoamColor: { value: new THREE.Color(initialTheme.oceanFoam) },
      uSkyTopColor: { value: new THREE.Color(initialTheme.oceanSkyTop) },
      uSkyHorizonColor: { value: new THREE.Color(initialTheme.oceanSkyHorizon) },
      uSunColor: { value: new THREE.Color(initialTheme.oceanSunColor) },
      uFogColor: { value: new THREE.Color(initialTheme.fogColor) },
      uFogNear: { value: initialTheme.fogNear },
      uFogFar: { value: initialTheme.fogFar },
      uDark: { value: initialTheme.darkFactor },
      uIslandPos: { value: islandPositions },
      uIslandCount: { value: islandCount },
    },
    vertexShader: OCEAN_VERTEX_SHADER,
    fragmentShader: OCEAN_FRAGMENT_SHADER,
    fog: false,
  })

  const oceanMesh = new THREE.Mesh(oceanGeometry, oceanMaterial)
  oceanMesh.name = "zoning-ocean"
  oceanMesh.position.y = 0
  oceanMesh.receiveShadow = false
  oceanMesh.castShadow = false
  group.add(oceanMesh)

  const skyGeometry = new THREE.SphereGeometry(
    SKY_RADIUS,
    SKY_WIDTH_SEGMENTS,
    SKY_HEIGHT_SEGMENTS,
  )

  const skyMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: sunDir.clone() },
      uZenithColor: { value: new THREE.Color(initialTheme.skyZenith) },
      uMidColor: { value: new THREE.Color(initialTheme.skyMid) },
      uHorizonColor: { value: new THREE.Color(initialTheme.skyHorizon) },
      uSunDiscColor: { value: new THREE.Color(initialTheme.sunDiscColor) },
      uSunHaloColor: { value: new THREE.Color(initialTheme.sunHaloColor) },
      uCloudColor: { value: new THREE.Color(initialTheme.cloudColor) },
      uCloudShadow: { value: new THREE.Color(initialTheme.cloudShadow) },
      uDark: { value: initialTheme.darkFactor },
    },
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  })

  const skyDome = new THREE.Mesh(skyGeometry, skyMaterial)
  skyDome.name = "zoning-sky-dome"
  skyDome.renderOrder = -10
  group.add(skyDome)

  const ridgeConfigs = [
    {
      innerRadius: 135,
      outerRadius: 185,
      radialSegments: 10,
      angularSegments: 96,
      baseHeight: 19,
      seed: 0.4,
    },
    {
      innerRadius: 175,
      outerRadius: 235,
      radialSegments: 10,
      angularSegments: 96,
      baseHeight: 31,
      seed: 2.1,
    },
  ]

  const mountainMeshes = ridgeConfigs.map((cfg) => {
    const mesh = createMountainRidge({ ...cfg, theme: initialTheme })
    outskirtsGroup.add(mesh)
    return { mesh, baseHeight: cfg.baseHeight }
  })

  const shadowExtent = Math.max(28, radius + 12)
  const sun = new THREE.DirectionalLight(initialTheme.sunColor, initialTheme.sunIntensity)
  sun.name = "zoning-sun-light"
  sun.position.copy(sunDir).multiplyScalar(Math.max(90, radius * 2.4))
  sun.castShadow = true
  sun.shadow.mapSize.width = 2048
  sun.shadow.mapSize.height = 2048
  sun.shadow.camera.near = 10
  sun.shadow.camera.far = Math.max(220, radius * 5)
  sun.shadow.camera.left = -shadowExtent
  sun.shadow.camera.right = shadowExtent
  sun.shadow.camera.top = shadowExtent
  sun.shadow.camera.bottom = -shadowExtent
  sun.shadow.bias = -0.0004
  sun.shadow.normalBias = 0.04

  const hemi = new THREE.HemisphereLight(
    initialTheme.hemiSky,
    initialTheme.hemiGround,
    initialTheme.hemiIntensity,
  )
  hemi.name = "zoning-hemi-light"

  const rim = new THREE.DirectionalLight(initialTheme.rimColor, initialTheme.rimIntensity)
  rim.name = "zoning-rim-light"
  rim.position.set(-sunDir.x * 65, 18, -sunDir.z * 65)
  rim.castShadow = false

  const lights = { sun, hemi, rim }

  let elapsedTime = 0
  let disposed = false

  /**
   * Apply day or night atmospheric theme colors, fog, lighting, and shaders.
   *
   * Parameters
   * ----------
   * dark : boolean
   *     True for twilight/night mode, false for golden-hour day mode.
   * scene : THREE.Scene, optional
   *     Scene whose background and fog are updated.
   * renderer : THREE.WebGLRenderer, optional
   *     Renderer whose environment intensity is adjusted when supported.
   */
  function setTheme(dark, scene, renderer) {
    if (disposed) return
    const theme = dark ? NIGHT_THEME : DAY_THEME

    if (scene) {
      scene.background = new THREE.Color(theme.background)
      scene.fog = new THREE.Fog(theme.fogColor, theme.fogNear, theme.fogFar)
    }

    sun.color.set(theme.sunColor)
    sun.intensity = theme.sunIntensity
    hemi.color.set(theme.hemiSky)
    hemi.groundColor.set(theme.hemiGround)
    hemi.intensity = theme.hemiIntensity
    rim.color.set(theme.rimColor)
    rim.intensity = theme.rimIntensity

    oceanMaterial.uniforms.uDeepColor.value.set(theme.oceanDeep)
    oceanMaterial.uniforms.uCoastalColor.value.set(theme.oceanCoastal)
    oceanMaterial.uniforms.uShallowColor.value.set(theme.oceanShallow)
    oceanMaterial.uniforms.uFoamColor.value.set(theme.oceanFoam)
    oceanMaterial.uniforms.uSkyTopColor.value.set(theme.oceanSkyTop)
    oceanMaterial.uniforms.uSkyHorizonColor.value.set(theme.oceanSkyHorizon)
    oceanMaterial.uniforms.uSunColor.value.set(theme.oceanSunColor)
    oceanMaterial.uniforms.uFogColor.value.set(theme.fogColor)
    oceanMaterial.uniforms.uFogNear.value = theme.fogNear
    oceanMaterial.uniforms.uFogFar.value = theme.fogFar
    oceanMaterial.uniforms.uDark.value = theme.darkFactor

    skyMaterial.uniforms.uZenithColor.value.set(theme.skyZenith)
    skyMaterial.uniforms.uMidColor.value.set(theme.skyMid)
    skyMaterial.uniforms.uHorizonColor.value.set(theme.skyHorizon)
    skyMaterial.uniforms.uSunDiscColor.value.set(theme.sunDiscColor)
    skyMaterial.uniforms.uSunHaloColor.value.set(theme.sunHaloColor)
    skyMaterial.uniforms.uCloudColor.value.set(theme.cloudColor)
    skyMaterial.uniforms.uCloudShadow.value.set(theme.cloudShadow)
    skyMaterial.uniforms.uDark.value = theme.darkFactor

    for (const entry of mountainMeshes) {
      recolorMountainRidge(entry.mesh, entry.baseHeight, theme)
    }

    renderer?.setEnvironmentIntensity?.(theme.envIntensity)
  }

  /**
   * Advance shader animations and keep the sky dome centered on the camera.
   *
   * Parameters
   * ----------
   * dt : number
   *     Frame delta time in seconds.
   * camera : THREE.Camera, optional
   *     Active camera used to recenter the sky dome.
   */
  function update(dt, camera) {
    if (disposed) return
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0
    const motionScale = reducedMotion ? 0.2 : 1.0
    elapsedTime += safeDt * motionScale

    oceanMaterial.uniforms.uTime.value = elapsedTime
    skyMaterial.uniforms.uTime.value = elapsedTime

    if (camera && camera.position) {
      skyDome.position.copy(camera.position)
    }
  }

  /**
   * Dispose all geometries and materials created for the ocean, sky, and outskirts.
   */
  function dispose() {
    if (disposed) return
    disposed = true

    oceanGeometry.dispose()
    oceanMaterial.dispose()
    skyGeometry.dispose()
    skyMaterial.dispose()

    for (const entry of mountainMeshes) {
      entry.mesh.geometry.dispose()
      entry.mesh.material.dispose()
    }
    mountainMeshes.length = 0

    group.clear()
    outskirtsGroup.clear()
  }

  return { group, outskirtsGroup, lights, setTheme, update, dispose }
}

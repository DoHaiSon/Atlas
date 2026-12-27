import * as THREE from "three"
import { Water } from "three/addons/objects/Water.js"
import { getArchvizTextures, loadArchvizHdri } from "./assets.js"

const WATER_SIZE = 1400
const WATER_TEXTURE_SIZE = 384
const WATER_DISTORTION_SCALE = 1.6
const WATER_UNIFORM_SIZE = 2.6
const WATER_TIME_RATE = 0.25

const HEADLAND_INNER_RADIUS = 280
const HEADLAND_OUTER_RADIUS = 340
const HEADLAND_RADIAL_SEGMENTS = 8
const HEADLAND_ANGULAR_SEGMENTS = 128
const HEADLAND_MAX_HEIGHT = 18

const SUN_DIRECTION = new THREE.Vector3(0.62, 0.34, -0.71).normalize()

const DAY_THEME = Object.freeze({
  background: 0xc6d6e6,
  fogColor: 0xcad9e6,
  fogDensity: 0.0022,
  envBackgroundIntensity: 1.0,
  envIntensity: 1.05,
  sunColor: 0xfff2dc,
  sunIntensity: 2.6,
  hemiSky: 0x9ec6f0,
  hemiGround: 0x5b584e,
  hemiIntensity: 0.9,
  rimColor: 0xb5d3f5,
  rimIntensity: 0.45,
  waterSunColor: 0xfff5e4,
  waterColor: 0x0c2e42,
  headlandColor: 0x9fb0c2,
  headlandOpacity: 0.48,
})

const DUSK_THEME = Object.freeze({
  background: 0x1a2232,
  fogColor: 0x1c2434,
  fogDensity: 0.0028,
  envBackgroundIntensity: 0.78,
  envIntensity: 0.65,
  sunColor: 0xff9f5a,
  sunIntensity: 1.4,
  hemiSky: 0x2b3b5c,
  hemiGround: 0x1c1a24,
  hemiIntensity: 0.45,
  rimColor: 0x4d6b99,
  rimIntensity: 0.35,
  waterSunColor: 0xffb470,
  waterColor: 0x081524,
  headlandColor: 0x1d2536,
  headlandOpacity: 0.56,
})

/**
 * Determine whether the runtime is a headless test environment without WebGL.
 *
 * Returns
 * -------
 * boolean
 *     True in Node or jsdom environments.
 */
function isHeadlessRuntime() {
  if (typeof window === "undefined") return true
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : ""
  if (typeof userAgent === "string" && userAgent.includes("jsdom")) return true
  return false
}

/**
 * Normalize positional or single-object arguments passed to createOceanAndSky.
 *
 * Parameters
 * ----------
 * first : THREE.Scene | object, optional
 *     Target scene in the new signature, or options object in the legacy call.
 * second : object, optional
 *     Layout object containing radius or cityRadius.
 * third : object, optional
 *     Options object with renderer, dark, reducedMotion, and onReady.
 *
 * Returns
 * -------
 * object
 *     Normalized scene, radius, and option flags.
 */
function normalizeArgs(first, second, third) {
  const looksLikeLegacyOptions =
    first &&
    typeof first === "object" &&
    !first.isScene &&
    second === undefined &&
    third === undefined

  if (looksLikeLegacyOptions) {
    const opts = first
    return {
      scene: opts.scene || null,
      layout: opts.layout || opts,
      options: opts,
    }
  }

  return {
    scene: first && first.isScene ? first : null,
    layout: second || {},
    options: third || {},
  }
}

/**
 * Resolve the horizontal world radius used to fit the directional shadow camera.
 *
 * Parameters
 * ----------
 * layout : object
 *     Layout metadata with optional radius, cityRadius, or islands array.
 *
 * Returns
 * -------
 * number
 *     Positive world radius in scene units.
 */
function resolveLayoutRadius(layout) {
  const explicit = Number(layout?.cityRadius ?? layout?.radius ?? 0)
  if (Number.isFinite(explicit) && explicit > 0) {
    return explicit
  }

  const islands = Array.isArray(layout?.islands) ? layout.islands : []
  let maxRadius = 40
  for (const island of islands) {
    if (!island) continue
    const dist = Math.hypot(Number(island.x ?? 0), Number(island.z ?? 0))
    const r = Number(island.radius ?? island.r ?? 8)
    maxRadius = Math.max(maxRadius, dist + r * 1.4)
  }
  return maxRadius
}

/**
 * Evaluate smooth, low-profile coastal headland elevation for the far horizon.
 *
 * Parameters
 * ----------
 * angle : number
 *     Azimuth angle around the harbor center in radians.
 * ringT : number
 *     Normalized radial position across the headland band from 0 to 1.
 *
 * Returns
 * -------
 * number
 *     Elevation in world units, gently capped to keep the horizon open.
 */
function headlandElevation(angle, ringT) {
  const crossSection = Math.sin(Math.PI * ringT)
  const sweep =
    0.52 +
    0.26 * Math.sin(angle * 2.0 + 0.4) +
    0.16 * Math.cos(angle * 3.0 - 1.1) +
    0.09 * Math.sin(angle * 5.0 + 2.2) +
    0.05 * Math.cos(angle * 7.0 - 0.6)
  const breakMask = THREE.MathUtils.smoothstep(
    Math.sin(angle * 1.0 - 0.7),
    -0.55,
    0.25,
  )
  const heightScale = 0.25 + 0.75 * breakMask
  return Math.max(0, crossSection * Math.max(0.08, sweep) * heightScale * HEADLAND_MAX_HEIGHT)
}

/**
 * Create a subtle, atmospheric distant coastal headland silhouette ring.
 *
 * Parameters
 * ----------
 * theme : object
 *     Initial day or dusk palette containing headland color and opacity.
 *
 * Returns
 * -------
 * THREE.Mesh
 *     Smooth low-profile headland mesh positioned along the far horizon.
 */
function createDistantHeadland(theme) {
  const positions = []
  const indices = []

  for (let r = 0; r <= HEADLAND_RADIAL_SEGMENTS; r++) {
    const ringT = r / HEADLAND_RADIAL_SEGMENTS
    const radius = HEADLAND_INNER_RADIUS + (HEADLAND_OUTER_RADIUS - HEADLAND_INNER_RADIUS) * ringT

    for (let a = 0; a <= HEADLAND_ANGULAR_SEGMENTS; a++) {
      const angle = (a / HEADLAND_ANGULAR_SEGMENTS) * Math.PI * 2
      const wobble = Math.sin(angle * 4.0 + 0.9) * 8.0 + Math.cos(angle * 6.0 - 0.5) * 4.0
      const rad = radius + wobble * Math.sin(Math.PI * ringT)
      const x = Math.cos(angle) * rad
      const z = Math.sin(angle) * rad
      const y = r === 0 || r === HEADLAND_RADIAL_SEGMENTS ? -1.8 : headlandElevation(angle, ringT) - 0.6
      positions.push(x, y, z)
    }
  }

  const rowStride = HEADLAND_ANGULAR_SEGMENTS + 1
  for (let r = 0; r < HEADLAND_RADIAL_SEGMENTS; r++) {
    for (let a = 0; a < HEADLAND_ANGULAR_SEGMENTS; a++) {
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
  geometry.setIndex(indices)
  geometry.computeVertexNormals()

  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(theme.headlandColor),
    roughness: 0.96,
    metalness: 0.02,
    transparent: true,
    opacity: theme.headlandOpacity,
    fog: true,
    depthWrite: false,
    side: THREE.FrontSide,
  })

  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = "zoning-distant-headland"
  mesh.castShadow = false
  mesh.receiveShadow = false
  return mesh
}

/**
 * Create the planar reflective Water mesh with a safe headless fallback.
 *
 * Parameters
 * ----------
 * theme : object
 *     Active day or dusk theme colors.
 * sunDir : THREE.Vector3
 *     Normalized direction toward the sun light.
 *
 * Returns
 * -------
 * THREE.Mesh
 *     Reflective Water instance or MeshStandardMaterial fallback plane.
 */
function createWaterSurface(theme, sunDir) {
  const geometry = new THREE.PlaneGeometry(WATER_SIZE, WATER_SIZE)
  const textures = getArchvizTextures()

  if (!isHeadlessRuntime()) {
    try {
      const water = new Water(geometry, {
        textureWidth: WATER_TEXTURE_SIZE,
        textureHeight: WATER_TEXTURE_SIZE,
        waterNormals: textures.waternormals,
        sunDirection: sunDir.clone(),
        sunColor: theme.waterSunColor,
        waterColor: theme.waterColor,
        distortionScale: WATER_DISTORTION_SCALE,
        fog: true,
      })
      water.rotation.x = -Math.PI / 2
      water.position.y = 0
      water.name = "zoning-ocean"
      water.receiveShadow = false
      water.castShadow = false
      if (water.material?.uniforms?.size) {
        water.material.uniforms.size.value = WATER_UNIFORM_SIZE
      }
      return water
    } catch {
      // Fall through to standard material plane when WebGL targets cannot be created
    }
  }

  const fallbackMaterial = new THREE.MeshStandardMaterial({
    color: new THREE.Color(theme.waterColor),
    roughness: 0.22,
    metalness: 0.35,
    fog: true,
  })
  const fallbackMesh = new THREE.Mesh(geometry, fallbackMaterial)
  fallbackMesh.rotation.x = -Math.PI / 2
  fallbackMesh.position.y = 0
  fallbackMesh.name = "zoning-ocean"
  fallbackMesh.receiveShadow = false
  fallbackMesh.castShadow = false
  return fallbackMesh
}

/**
 * Create the harborfront HDRI sky, planar reflective water, subtle coastal
 * headland silhouette, and physically tuned lighting rig.
 *
 * Supports both createOceanAndSky(scene, layout, options) and the legacy
 * createOceanAndSky({ islands, radius, reducedMotion, renderer, dark }) call.
 *
 * Parameters
 * ----------
 * sceneOrOptions : THREE.Scene | object, optional
 *     Target scene or legacy options object.
 * layout : object, optional
 *     World layout metadata used to fit shadow camera bounds.
 * options : object, optional
 *     Additional flags including renderer, dark, reducedMotion, and onReady.
 *
 * Returns
 * -------
 * object
 *     Scene groups, water and sky references, lights, theme hooks, update,
 *     and dispose callbacks.
 */
export function createOceanAndSky(sceneOrOptions, layout, options) {
  const normalized = normalizeArgs(sceneOrOptions, layout, options)
  const initialScene = normalized.scene
  const resolvedRadius = resolveLayoutRadius(normalized.layout)
  const opts = normalized.options
  const reducedMotion = Boolean(opts.reducedMotion)
  const onReady = typeof opts.onReady === "function" ? opts.onReady : null

  let currentScene = initialScene
  let currentRenderer = opts.renderer || null
  let isNightState = Boolean(opts.dark)
  let disposed = false
  let hdriRequestVersion = 0

  const initialTheme = isNightState ? DUSK_THEME : DAY_THEME
  const sunDir = SUN_DIRECTION.clone()

  const group = new THREE.Group()
  group.name = "zoning-ocean-sky"

  const outskirtsGroup = new THREE.Group()
  outskirtsGroup.name = "zoning-outskirts"

  const waterMesh = createWaterSurface(initialTheme, sunDir)
  group.add(waterMesh)

  const skyMesh = null

  const headlandMesh = createDistantHeadland(initialTheme)
  outskirtsGroup.add(headlandMesh)

  const shadowExtent = Math.max(36, resolvedRadius + 20)
  const sun = new THREE.DirectionalLight(initialTheme.sunColor, initialTheme.sunIntensity)
  sun.name = "zoning-sun-light"
  sun.position.copy(sunDir).multiplyScalar(Math.max(100, resolvedRadius * 2.5))
  sun.castShadow = true
  sun.shadow.mapSize.width = 2048
  sun.shadow.mapSize.height = 2048
  sun.shadow.camera.near = 10
  sun.shadow.camera.far = Math.max(240, resolvedRadius * 5.2)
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
  rim.position.set(-sunDir.x * 70, 20, -sunDir.z * 70)
  rim.castShadow = false

  const lights = { sun, hemi, rim }

  /**
   * Apply day or dusk lighting, fog, water colors, and asynchronous HDRI IBL.
   *
   * Parameters
   * ----------
   * nextIsNight : boolean
   *     True for dusk atmosphere, false for clear coastal daylight.
   * sceneOverride : THREE.Scene, optional
   *     Scene to update when provided by callers such as setTheme.
   * rendererOverride : THREE.WebGLRenderer, optional
   *     Renderer used to compile PMREM HDRI maps when provided.
   */
  function applyEnvironment(nextIsNight, sceneOverride, rendererOverride) {
    if (disposed) return

    isNightState = Boolean(nextIsNight)
    if (sceneOverride) currentScene = sceneOverride
    if (rendererOverride) currentRenderer = rendererOverride

    const theme = isNightState ? DUSK_THEME : DAY_THEME
    const requestToken = ++hdriRequestVersion

    if (currentScene) {
      currentScene.background = new THREE.Color(theme.background)
      currentScene.fog = new THREE.FogExp2(theme.fogColor, theme.fogDensity)
    }

    sun.color.setHex(theme.sunColor)
    sun.intensity = theme.sunIntensity
    hemi.color.setHex(theme.hemiSky)
    hemi.groundColor.setHex(theme.hemiGround)
    hemi.intensity = theme.hemiIntensity
    rim.color.setHex(theme.rimColor)
    rim.intensity = theme.rimIntensity

    const uniforms = waterMesh.material?.uniforms
    if (uniforms) {
      uniforms.sunColor?.value?.setHex?.(theme.waterSunColor)
      uniforms.waterColor?.value?.setHex?.(theme.waterColor)
    } else if (waterMesh.material?.color) {
      waterMesh.material.color.setHex(theme.waterColor)
    }

    if (headlandMesh.material) {
      headlandMesh.material.color.setHex(theme.headlandColor)
      headlandMesh.material.opacity = theme.headlandOpacity
    }

    if (currentRenderer && currentScene && !isHeadlessRuntime()) {
      const mode = isNightState ? "dusk" : "day"
      loadArchvizHdri(currentRenderer, mode).then((res) => {
        if (disposed || requestToken !== hdriRequestVersion || !res || !currentScene) {
          return
        }
        currentScene.background = res.envMap
        currentScene.backgroundBlurriness = 0.012
        currentScene.backgroundIntensity = theme.envBackgroundIntensity
        currentScene.environment = res.envMap
        currentScene.environmentIntensity = theme.envIntensity
        onReady?.()
      })
    }
  }

  /**
   * Toggle between daylight and dusk atmospheres.
   *
   * Parameters
   * ----------
   * isNight : boolean
   *     True for dusk mode, false for day mode.
   */
  function setNight(isNight) {
    applyEnvironment(isNight, currentScene, currentRenderer)
  }

  /**
   * Apply theme state while accepting explicit scene and renderer overrides.
   *
   * Parameters
   * ----------
   * dark : boolean
   *     True for dusk mode, false for day mode.
   * sceneArg : THREE.Scene, optional
   *     Scene whose background, fog, and environment are updated.
   * rendererArg : THREE.WebGLRenderer, optional
   *     Renderer used to compile the HDRI environment map.
   */
  function setTheme(dark, sceneArg, rendererArg) {
    applyEnvironment(dark, sceneArg, rendererArg)
  }

  /**
   * Advance the reflective water surface wave animation gently each frame.
   *
   * Parameters
   * ----------
   * dt : number
   *     Frame delta time in seconds.
   * elapsed : number | THREE.Camera, optional
   *     Total elapsed time or active camera (unused for sky-as-background).
   */
  function update(dt, elapsed) {
    if (disposed) return
    const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0
    const motionScale = reducedMotion ? 0.2 : 1.0
    const timeUniform = waterMesh.material?.uniforms?.time
    if (timeUniform) {
      timeUniform.value += safeDt * WATER_TIME_RATE * motionScale
    }
    void elapsed
  }

  /**
   * Dispose water, distant headland, and light resources created by this module.
   */
  function dispose() {
    if (disposed) return
    disposed = true
    hdriRequestVersion += 1

    waterMesh.geometry?.dispose?.()
    waterMesh.material?.uniforms?.mirrorSampler?.value?.dispose?.()
    waterMesh.material?.dispose?.()

    headlandMesh.geometry?.dispose?.()
    headlandMesh.material?.dispose?.()

    sun.dispose?.()
    hemi.dispose?.()
    rim.dispose?.()

    group.clear()
    outskirtsGroup.clear()
  }

  applyEnvironment(isNightState, currentScene, currentRenderer)

  return {
    group,
    waterMesh,
    skyMesh,
    outskirtsGroup,
    lights,
    sun,
    hemi,
    rim,
    setNight,
    setTheme,
    update,
    dispose,
  }
}

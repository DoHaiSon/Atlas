import * as THREE from "three"
import { RGBELoader } from "three/addons/loaders/RGBELoader.js"

const ASSET_BASE_URL = "./assets/archviz/"

const HDRI_FILES = Object.freeze({
  day: "sky-day.hdr",
  dusk: "sky-dusk.hdr",
})

let cachedTextures = null
const cachedHdriTargets = new Map()
const pendingHdriLoads = new Map()

/**
 * Determine whether the current runtime can load images and HDR textures.
 *
 * Returns
 * -------
 * boolean
 *     True in a real browser environment, false in Node or jsdom.
 */
function canLoadBrowserAssets() {
  if (typeof window === "undefined") return false
  if (typeof Image === "undefined") return false
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : ""
  if (typeof userAgent === "string" && userAgent.includes("jsdom")) return false
  return true
}

/**
 * Build an empty texture bundle whose fields are all null.
 *
 * Returns
 * -------
 * object
 *     Archviz texture bundle with null slots for headless environments.
 */
function createNullTextureBundle() {
  return {
    asphalt: { map: null, normalMap: null, roughnessMap: null },
    concrete: { map: null, normalMap: null, roughnessMap: null },
    brick: { map: null, normalMap: null, roughnessMap: null },
    paving: { map: null, normalMap: null, armMap: null },
    grass: { map: null, normalMap: null, roughnessMap: null },
    bark: { map: null, normalMap: null },
    leaves: { map: null, normalMap: null },
    waternormals: null,
  }
}

/**
 * Load a single archviz texture with consistent color space and wrapping.
 *
 * Parameters
 * ----------
 * loader : THREE.TextureLoader
 *     Shared texture loader instance.
 * filename : string
 *     Asset filename relative to the archviz asset directory.
 * options : object, optional
 *     Color space and wrapping overrides.
 *
 * Returns
 * -------
 * THREE.Texture | null
 *     Configured shared texture, or null if loading throws synchronously.
 */
function loadSharedTexture(loader, filename, { isColor = false, clamp = false } = {}) {
  try {
    const texture = loader.load(`${ASSET_BASE_URL}${filename}`)
    texture.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace
    const wrapMode = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping
    texture.wrapS = wrapMode
    texture.wrapT = wrapMode
    texture.anisotropy = 16
    texture.minFilter = THREE.LinearMipmapLinearFilter
    texture.magFilter = THREE.LinearFilter
    texture.userData = { shared: true }
    texture.needsUpdate = true
    return texture
  } catch {
    return null
  }
}

/**
 * Return the cached bundle of archviz PBR textures and water normal map.
 *
 * In Node or jsdom environments all slots safely resolve to null without
 * attempting network or filesystem requests.
 *
 * Returns
 * -------
 * object
 *     Cached texture sets for asphalt, concrete, brick, paving, grass,
 *     bark, leaves, and waternormals.
 */
export function getArchvizTextures() {
  if (cachedTextures) return cachedTextures

  if (!canLoadBrowserAssets()) {
    cachedTextures = createNullTextureBundle()
    return cachedTextures
  }

  const loader = new THREE.TextureLoader()

  cachedTextures = {
    asphalt: {
      map: loadSharedTexture(loader, "asphalt_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "asphalt_nor.jpg"),
      roughnessMap: loadSharedTexture(loader, "asphalt_rough.jpg"),
    },
    concrete: {
      map: loadSharedTexture(loader, "concrete_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "concrete_nor.jpg"),
      roughnessMap: loadSharedTexture(loader, "concrete_rough.jpg"),
    },
    brick: {
      map: loadSharedTexture(loader, "brick_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "brick_nor.jpg"),
      roughnessMap: loadSharedTexture(loader, "brick_rough.jpg"),
    },
    paving: {
      map: loadSharedTexture(loader, "paving_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "paving_nor.jpg"),
      armMap: loadSharedTexture(loader, "paving_arm.jpg"),
    },
    grass: {
      map: loadSharedTexture(loader, "grass_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "grass_nor.jpg"),
      roughnessMap: loadSharedTexture(loader, "grass_rough.jpg"),
    },
    bark: {
      map: loadSharedTexture(loader, "bark_diff.jpg", { isColor: true }),
      normalMap: loadSharedTexture(loader, "bark_nor.jpg"),
    },
    leaves: {
      map: loadSharedTexture(loader, "leaves_diff.png", { isColor: true, clamp: true }),
      normalMap: loadSharedTexture(loader, "leaves_nor.jpg"),
    },
    waternormals: loadSharedTexture(loader, "waternormals.jpg"),
  }

  return cachedTextures
}

/**
 * Load and prefilter an archviz equirectangular HDR environment map.
 *
 * Results are cached per mode ("day" or "dusk") and shared across rebuilds.
 * Resolves to null when no renderer is available, in Node or jsdom, or if
 * fetching or compiling the HDR texture fails.
 *
 * Parameters
 * ----------
 * renderer : THREE.WebGLRenderer
 *     Active renderer used to build the PMREM environment texture.
 * mode : string, optional
 *     Lighting mode, either "day" or "dusk".
 *
 * Returns
 * -------
 * Promise<object | null>
 *     Object with envMap and background textures, or null on fallback.
 */
export function loadArchvizHdri(renderer, mode = "day") {
  const normalizedMode = mode === "dusk" ? "dusk" : "day"

  if (!renderer || !canLoadBrowserAssets()) {
    return Promise.resolve(null)
  }

  const cached = cachedHdriTargets.get(normalizedMode)
  if (cached) {
    return Promise.resolve({
      envMap: cached.envMap,
      background: cached.envMap,
    })
  }

  const pending = pendingHdriLoads.get(normalizedMode)
  if (pending) {
    return pending
  }

  const file = HDRI_FILES[normalizedMode]
  const url = `${ASSET_BASE_URL}${file}`

  const loadPromise = new Promise((resolve) => {
    let pmremGenerator = null
    try {
      const rgbeLoader = new RGBELoader()
      pmremGenerator = new THREE.PMREMGenerator(renderer)
      pmremGenerator.compileEquirectangularShader()

      rgbeLoader.load(
        url,
        (equirectTexture) => {
          try {
            const renderTarget = pmremGenerator.fromEquirectangular(equirectTexture)
            const envMap = renderTarget.texture
            envMap.userData = { shared: true }

            equirectTexture.dispose()
            pmremGenerator.dispose()

            cachedHdriTargets.set(normalizedMode, { renderTarget, envMap })
            pendingHdriLoads.delete(normalizedMode)
            resolve({ envMap, background: envMap })
          } catch {
            equirectTexture?.dispose?.()
            pmremGenerator?.dispose?.()
            pendingHdriLoads.delete(normalizedMode)
            resolve(null)
          }
        },
        undefined,
        () => {
          pmremGenerator?.dispose?.()
          pendingHdriLoads.delete(normalizedMode)
          resolve(null)
        },
      )
    } catch {
      pmremGenerator?.dispose?.()
      pendingHdriLoads.delete(normalizedMode)
      resolve(null)
    }
  })

  pendingHdriLoads.set(normalizedMode, loadPromise)
  return loadPromise
}

/**
 * Dispose all cached archviz textures and prefiltered HDRI render targets.
 */
export function disposeArchvizAssets() {
  if (cachedTextures) {
    const groups = [
      cachedTextures.asphalt,
      cachedTextures.concrete,
      cachedTextures.brick,
      cachedTextures.paving,
      cachedTextures.grass,
      cachedTextures.bark,
      cachedTextures.leaves,
    ]
    for (const set of groups) {
      if (!set) continue
      for (const tex of Object.values(set)) {
        tex?.dispose?.()
      }
    }
    cachedTextures.waternormals?.dispose?.()
    cachedTextures = null
  }

  for (const entry of cachedHdriTargets.values()) {
    entry.renderTarget?.dispose?.()
    entry.envMap?.dispose?.()
  }
  cachedHdriTargets.clear()
  pendingHdriLoads.clear()
}

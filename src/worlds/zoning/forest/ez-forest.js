import * as THREE from "three"

const SPECIES_DEFS = [
  {
    key: "oak",
    preset: "Oak Small",
    maxLeaves: 28,
    maxLevels: 3,
    minHeight: 7.2,
    maxHeight: 11.4,
    weight: 0.34,
  },
  {
    key: "pine",
    preset: "Pine Small",
    maxLeaves: 26,
    maxLevels: 3,
    minHeight: 8.6,
    maxHeight: 14.2,
    weight: 0.32,
  },
  {
    key: "aspen",
    preset: "Aspen Small",
    maxLeaves: 26,
    maxLevels: 3,
    minHeight: 6.8,
    maxHeight: 10.6,
    weight: 0.2,
  },
  {
    key: "bush",
    preset: "Bush 1",
    maxLeaves: 18,
    maxLevels: 2,
    minHeight: 1.5,
    maxHeight: 2.9,
    weight: 0.14,
  },
]

const URBAN_SPECIES_KEYS = ["aspen", "oak", "aspen", "oak", "bush"]

const DEFAULT_TARGET_CLEARING = 230
const DEFAULT_TARGET_WILD = 340
const DEFAULT_TARGET_URBAN = 80
const DEFAULT_CITY_RADIUS = 48
const MAX_VALLEY_RADIUS = 145
const WATER_CLEARANCE = 0.35
const ROAD_CLEARANCE = 3.2
const FOOTPRINT_CLEARANCE = 2.4
const CLEAR_LEAD = 0.035
const CLEAR_LAG = 0.0
const FALL_PHASE_END = 0.72
const MAX_FALL_ANGLE = Math.PI * 0.48
const URBAN_GROW_DELAY = 0.14
const URBAN_GROW_SPAN = 0.12

const SPECIES_CACHE = new Map()
let ezTreeModulePromise = null

/**
 * Determine whether the current runtime is a real browser capable of texture loading.
 *
 * Returns
 * -------
 * boolean
 *     True when window, document, and Image exist outside jsdom.
 */
function isRealBrowser() {
  return (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    typeof Image !== "undefined" &&
    !navigator.userAgent?.includes("jsdom")
  )
}

/**
 * Create a deterministic pseudo-random generator using the Mulberry32 algorithm.
 *
 * Parameters
 * ----------
 * seed
 *     Numeric seed used to initialize the generator state.
 *
 * Returns
 * -------
 * Function
 *     Zero-argument function producing deterministic floats in [0, 1).
 */
function createRng(seed) {
  let state = (seed >>> 0) || 1
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Clamp a numeric value to the inclusive range [min, max].
 *
 * Parameters
 * ----------
 * value
 *     Input number to clamp.
 * min
 *     Lower inclusive bound.
 * max
 *     Upper inclusive bound.
 *
 * Returns
 * -------
 * number
 *     Clamped value.
 */
function clamp(value, min, max) {
  if (value < min) return min
  if (value > max) return max
  return value
}

/**
 * Evaluate cubic smoothstep interpolation between two edges.
 *
 * Parameters
 * ----------
 * edge0
 *     Lower transition edge.
 * edge1
 *     Upper transition edge.
 * x
 *     Input scalar value.
 *
 * Returns
 * -------
 * number
 *     Smoothly interpolated value in [0, 1].
 */
function smoothstep(edge0, edge1, x) {
  const span = edge1 - edge0
  if (span <= 0) return x >= edge1 ? 1 : 0
  const t = clamp((x - edge0) / span, 0, 1)
  return t * t * (3 - 2 * t)
}

/**
 * Extract a normalized 2D point from common polyline vertex representations.
 *
 * Parameters
 * ----------
 * point
 *     Vertex object or coordinate tuple.
 *
 * Returns
 * -------
 * Object or null
 *     Normalized point with x and z fields, or null when invalid.
 */
function normalizePoint2D(point) {
  if (!point) return null
  if (Array.isArray(point)) {
    if (point.length >= 3 && Number.isFinite(point[0]) && Number.isFinite(point[2])) {
      return { x: point[0], z: point[2] }
    }
    if (point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      return { x: point[0], z: point[1] }
    }
    return null
  }
  if (Number.isFinite(point.x) && Number.isFinite(point.z)) {
    return { x: point.x, z: point.z }
  }
  if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
    return { x: point.x, z: point.y }
  }
  return null
}

/**
 * Flatten road polyline input entries into arrays of 2D segments.
 *
 * Parameters
 * ----------
 * roadPolylines
 *     Collection of polylines representing city roads.
 *
 * Returns
 * -------
 * Array
 *     List of normalized polyline point arrays.
 */
function normalizeRoadPolylines(roadPolylines) {
  if (!Array.isArray(roadPolylines)) return []
  const result = []
  for (const rawLine of roadPolylines) {
    const rawPoints = Array.isArray(rawLine) ? rawLine : rawLine?.points
    if (!Array.isArray(rawPoints) || rawPoints.length < 2) continue
    const pts = []
    for (const rawPt of rawPoints) {
      const pt = normalizePoint2D(rawPt)
      if (pt) pts.push(pt)
    }
    if (pts.length >= 2) result.push(pts)
  }
  return result
}

/**
 * Build fast bounding-circle descriptors for building footprint exclusion checks.
 *
 * Parameters
 * ----------
 * buildingFootprints
 *     Collection of building footprint objects in various shapes.
 *
 * Returns
 * -------
 * Array
 *     List of circle bounds with x, z, and r properties.
 */
function normalizeFootprints(buildingFootprints) {
  if (!Array.isArray(buildingFootprints)) return []
  const circles = []
  for (const fp of buildingFootprints) {
    if (!fp) continue
    if (Number.isFinite(fp.minX) && Number.isFinite(fp.maxX) && Number.isFinite(fp.minZ) && Number.isFinite(fp.maxZ)) {
      const cx = (fp.minX + fp.maxX) * 0.5
      const cz = (fp.minZ + fp.maxZ) * 0.5
      const rx = (fp.maxX - fp.minX) * 0.5
      const rz = (fp.maxZ - fp.minZ) * 0.5
      circles.push({ x: cx, z: cz, r: Math.hypot(rx, rz) })
      continue
    }
    const center = fp.center ? normalizePoint2D(fp.center) : normalizePoint2D({ x: fp.x ?? fp.cx, z: fp.z ?? fp.cz })
    if (!center) continue
    if (Number.isFinite(fp.radius) || Number.isFinite(fp.r)) {
      circles.push({ x: center.x, z: center.z, r: Math.max(0, fp.radius ?? fp.r) })
      continue
    }
    const w = fp.width ?? fp.w ?? 0
    const d = fp.depth ?? fp.d ?? w
    if (w > 0 || d > 0) {
      circles.push({ x: center.x, z: center.z, r: Math.hypot(w * 0.5, d * 0.5) })
    }
  }
  return circles
}

/**
 * Compute squared distance from a 2D point to a line segment.
 *
 * Parameters
 * ----------
 * px
 *     Point x coordinate.
 * pz
 *     Point z coordinate.
 * ax
 *     Segment start x coordinate.
 * az
 *     Segment start z coordinate.
 * bx
 *     Segment end x coordinate.
 * bz
 *     Segment end z coordinate.
 *
 * Returns
 * -------
 * number
 *     Minimum squared Euclidean distance from point to segment.
 */
function distToSegmentSq(px, pz, ax, az, bx, bz) {
  const dx = bx - ax
  const dz = bz - az
  const lenSq = dx * dx + dz * dz
  if (lenSq <= 1e-8) {
    const ex = px - ax
    const ez = pz - az
    return ex * ex + ez * ez
  }
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / lenSq, 0, 1)
  const cx = ax + dx * t - px
  const cz = az + dz * t - pz
  return cx * cx + cz * cz
}

/**
 * Test whether a candidate coordinate lies too close to any road segment.
 *
 * Parameters
 * ----------
 * x
 *     Candidate x coordinate.
 * z
 *     Candidate z coordinate.
 * polylines
 *     Normalized road polylines.
 * clearance
 *     Minimum allowed distance from any road centerline.
 *
 * Returns
 * -------
 * boolean
 *     True when the point is within the clearance distance of a road.
 */
function isNearRoad(x, z, polylines, clearance) {
  const clearanceSq = clearance * clearance
  for (let i = 0; i < polylines.length; i++) {
    const line = polylines[i]
    for (let j = 0; j < line.length - 1; j++) {
      const a = line[j]
      const b = line[j + 1]
      if (distToSegmentSq(x, z, a.x, a.z, b.x, b.z) < clearanceSq) {
        return true
      }
    }
  }
  return false
}

/**
 * Test whether a candidate coordinate overlaps any building footprint circle.
 *
 * Parameters
 * ----------
 * x
 *     Candidate x coordinate.
 * z
 *     Candidate z coordinate.
 * footprints
 *     Normalized building footprint circles.
 * padding
 *     Extra radial clearance around each building footprint.
 *
 * Returns
 * -------
 * boolean
 *     True when the point falls inside a padded footprint.
 */
function isInsideFootprint(x, z, footprints, padding) {
  for (let i = 0; i < footprints.length; i++) {
    const fp = footprints[i]
    const dx = x - fp.x
    const dz = z - fp.z
    const limit = fp.r + padding
    if (dx * dx + dz * dz < limit * limit) {
      return true
    }
  }
  return false
}

/**
 * Choose a wild forest species key using cumulative probability weights.
 *
 * Parameters
 * ----------
 * rand
 *     Random float in [0, 1).
 *
 * Returns
 * -------
 * Object
 *     Selected species definition object from SPECIES_DEFS.
 */
function pickWildSpecies(rand) {
  let acc = 0
  for (let i = 0; i < SPECIES_DEFS.length; i++) {
    acc += SPECIES_DEFS[i].weight
    if (rand <= acc) return SPECIES_DEFS[i]
  }
  return SPECIES_DEFS[0]
}

/**
 * Find a species definition by its short key.
 *
 * Parameters
 * ----------
 * key
 *     Species identifier such as oak, pine, aspen, or bush.
 *
 * Returns
 * -------
 * Object
 *     Matching species definition object.
 */
function getSpeciesDef(key) {
  for (let i = 0; i < SPECIES_DEFS.length; i++) {
    if (SPECIES_DEFS[i].key === key) return SPECIES_DEFS[i]
  }
  return SPECIES_DEFS[0]
}

/**
 * Tag a material and all texture maps referenced by it as shared resources.
 *
 * Parameters
 * ----------
 * material
 *     Three.js material instance to mark.
 */
function markMaterialShared(material) {
  if (!material) return
  if (Array.isArray(material)) {
    for (const m of material) markMaterialShared(m)
    return
  }
  material.userData = { ...(material.userData || {}), shared: true }
  const textureKeys = [
    "map",
    "normalMap",
    "roughnessMap",
    "metalnessMap",
    "alphaMap",
    "bumpMap",
    "aoMap",
    "emissiveMap",
  ]
  for (const key of textureKeys) {
    const tex = material[key]
    if (tex) {
      tex.userData = { ...(tex.userData || {}), shared: true }
    }
  }
}

/**
 * Dynamically import ez-tree strictly inside real browser environments.
 *
 * Returns
 * -------
 * Promise
 *     Resolves to the ez-tree module namespace, or null when unavailable.
 */
async function loadEzTreeModule() {
  if (!isRealBrowser()) return null
  if (!ezTreeModulePromise) {
    ezTreeModulePromise = import("@dgreenheck/ez-tree").catch(() => null)
  }
  return ezTreeModulePromise
}

/**
 * Generate and cache a normalized geometry and material bundle for one species.
 *
 * Parameters
 * ----------
 * def
 *     Species definition containing preset name and optimization limits.
 * ezModule
 *     Dynamically imported ez-tree module namespace.
 *
 * Returns
 * -------
 * Object or null
 *     Cached species asset bundle containing normalized branch and leaf assets.
 */
function buildOrGetSpeciesAsset(def, ezModule) {
  if (SPECIES_CACHE.has(def.key)) {
    return SPECIES_CACHE.get(def.key)
  }
  const TreeCtor = ezModule?.Tree
  if (typeof TreeCtor !== "function") return null

  const tree = new TreeCtor()
  tree.loadPreset(def.preset)
  if (tree.options?.leaves) {
    tree.options.leaves.count = Math.min(tree.options.leaves.count ?? 36, def.maxLeaves)
    if (typeof tree.options.leaves.size === "number") {
      tree.options.leaves.size *= 1.32
    }
  }
  if (tree.options?.branch) {
    tree.options.branch.levels = Math.min(tree.options.branch.levels ?? 3, def.maxLevels)
    const segs = tree.options.branch.segments
    if (segs && typeof segs === "object") {
      for (const k of Object.keys(segs)) {
        if (typeof segs[k] === "number") segs[k] = Math.min(segs[k], 4)
      }
    }
    const secs = tree.options.branch.sections
    if (secs && typeof secs === "object") {
      for (const k of Object.keys(secs)) {
        if (typeof secs[k] === "number") secs[k] = Math.min(secs[k], 5)
      }
    }
  }
  tree.generate()

  const branchGeometry = tree.branchesMesh?.geometry
  const branchMaterial = tree.branchesMesh?.material
  const leafGeometry = tree.leavesMesh?.geometry
  const rawLeafMat = tree.leavesMesh?.material

  if (!branchGeometry || !branchMaterial || !leafGeometry || !rawLeafMat) {
    return null
  }

  // Replace ez-tree's custom wind shader (which omits USE_INSTANCING) so instanced leaves
  // stay attached to each tree's own canopy instead of collapsing to (0, 0, 0).
  const leafMaterial = new THREE.MeshStandardMaterial({
    map: rawLeafMat.map ?? null,
    color: rawLeafMat.color?.clone?.() ?? new THREE.Color(0xffffff),
    alphaTest: rawLeafMat.alphaTest > 0 ? rawLeafMat.alphaTest : 0.35,
    side: THREE.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
    dithering: true,
  })
  rawLeafMat.dispose?.()

  branchGeometry.computeBoundingBox()
  leafGeometry.computeBoundingBox()

  const bounds = new THREE.Box3()
  if (branchGeometry.boundingBox) bounds.union(branchGeometry.boundingBox)
  if (leafGeometry.boundingBox) bounds.union(leafGeometry.boundingBox)

  const height = Math.max(bounds.max.y - bounds.min.y, 0.001)
  const scaleFactor = 1 / height
  const offsetY = -bounds.min.y

  branchGeometry.translate(0, offsetY, 0)
  branchGeometry.scale(scaleFactor, scaleFactor, scaleFactor)
  branchGeometry.computeBoundingBox()
  branchGeometry.computeBoundingSphere()

  leafGeometry.translate(0, offsetY, 0)
  leafGeometry.scale(scaleFactor, scaleFactor, scaleFactor)
  leafGeometry.computeBoundingBox()
  leafGeometry.computeBoundingSphere()

  branchGeometry.userData = { ...(branchGeometry.userData || {}), shared: true }
  leafGeometry.userData = { ...(leafGeometry.userData || {}), shared: true }
  markMaterialShared(branchMaterial)
  markMaterialShared(leafMaterial)

  const asset = {
    key: def.key,
    preset: def.preset,
    branchGeometry,
    branchMaterial,
    leafGeometry,
    leafMaterial,
  }
  SPECIES_CACHE.set(def.key, asset)
  return asset
}

/**
 * Load all configured forest species assets once in the browser.
 *
 * Returns
 * -------
 * Promise
 *     Resolves to a map keyed by species name with cached asset bundles.
 */
async function loadSpecies() {
  const loaded = new Map()
  const ezModule = await loadEzTreeModule()
  if (!ezModule) return loaded

  for (let i = 0; i < SPECIES_DEFS.length; i++) {
    const def = SPECIES_DEFS[i]
    try {
      const asset = buildOrGetSpeciesAsset(def, ezModule)
      if (asset) loaded.set(def.key, asset)
    } catch {
      // Skip individual species failures so remaining presets still render
    }
  }
  return loaded
}

/**
 * Evaluate the clearing growth threshold at a world coordinate with a radial fallback.
 *
 * Parameters
 * ----------
 * clearAtFn
 *     Callback mapping (x, z) world coordinates to a clearing threshold in [0, 1].
 * x
 *     World x coordinate.
 * z
 *     World z coordinate.
 * cityRadius
 *     Reference city radius used for the fallback radial formula.
 *
 * Returns
 * -------
 * number
 *     Clamped clearing threshold in [0, 1].
 */
function evalClearThreshold(clearAtFn, x, z, cityRadius) {
  if (typeof clearAtFn === "function") {
    const raw = clearAtFn(x, z)
    if (Number.isFinite(raw)) {
      return clamp(raw, 0, 1)
    }
  }
  const dist = Math.hypot(x, z)
  return 0.04 + 0.54 * clamp(dist / Math.max(cityRadius, 1), 0, 1)
}

/**
 * Check whether a candidate point satisfies the minimum spacing against existing points.
 *
 * Parameters
 * ----------
 * x
 *     Candidate x coordinate.
 * z
 *     Candidate z coordinate.
 * placed
 *     Array of already accepted slot objects with x and z coordinates.
 * minSpacingSq
 *     Squared minimum Euclidean distance required between points.
 *
 * Returns
 * -------
 * boolean
 *     True when the point is far enough from all existing points.
 */
function hasMinSpacing(x, z, placed, minSpacingSq) {
  for (let i = 0; i < placed.length; i++) {
    const dx = x - placed[i].x
    const dz = z - placed[i].z
    if (dx * dx + dz * dz < minSpacingSq) {
      return false
    }
  }
  return true
}

/**
 * Generate deterministic placement slots for clearing groves, outer wild valley, and urban avenues.
 *
 * Parameters
 * ----------
 * config
 *     Placement configuration including terrain callback, clearAt callback, roads, and footprints.
 *
 * Returns
 * -------
 * Array
 *     List of slot descriptors with position, rotation, scale, species, and thresholds.
 */
function buildPlacementSlots(config) {
  const {
    districts,
    cityRadius,
    roadPolylines,
    buildingFootprints,
    heightAt,
    clearAt,
    waterLevel,
    seed,
  } = config

  const rng = createRng(seed)
  const slots = []
  const minLandY = waterLevel + WATER_CLEARANCE
  const citySiteRadius = cityRadius * 1.15
  const citySiteRadiusSq = citySiteRadius * citySiteRadius
  const innerValleyRadius = cityRadius * 1.02

  const clearingTarget = DEFAULT_TARGET_CLEARING
  const wildTarget = DEFAULT_TARGET_WILD
  const maxWildAttempts = 4200
  let clearingCount = 0
  let wildCount = 0

  // Stratified jittered grid sampling across the full city footprint so trees never clump
  const clearingPlaced = []
  const gridSide = Math.max(12, Math.ceil(Math.sqrt(clearingTarget * 1.55)))
  const cellSize = (citySiteRadius * 2) / gridSide
  const minSpacing = Math.max(2.6, cellSize * 0.52)
  const minSpacingSq = minSpacing * minSpacing
  const gridCells = []
  for (let gx = 0; gx < gridSide; gx++) {
    for (let gz = 0; gz < gridSide; gz++) {
      gridCells.push({ gx, gz })
    }
  }
  // Fisher-Yates shuffle keeps cell visitation order deterministic and unbiased
  for (let i = gridCells.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = gridCells[i]
    gridCells[i] = gridCells[j]
    gridCells[j] = tmp
  }

  for (let i = 0; i < gridCells.length && clearingCount < clearingTarget; i++) {
    const { gx, gz } = gridCells[i]
    const x = -citySiteRadius + (gx + 0.08 + rng() * 0.84) * cellSize
    const z = -citySiteRadius + (gz + 0.08 + rng() * 0.84) * cellSize
    if (x * x + z * z > citySiteRadiusSq) continue

    const y = heightAt(x, z)
    if (!Number.isFinite(y) || y < minLandY) continue
    if (!hasMinSpacing(x, z, clearingPlaced, minSpacingSq)) continue

    const clearThreshold = evalClearThreshold(clearAt, x, z, cityRadius)
    const def = pickWildSpecies(rng())
    const scale = def.minHeight + rng() * (def.maxHeight - def.minHeight)

    const slot = {
      species: def.key,
      kind: "clearing",
      x,
      y: y - 0.06,
      z,
      rotY: rng() * Math.PI * 2,
      fallYaw: rng() * Math.PI * 2,
      scale,
      clearThreshold,
      growThreshold: null,
      phase: rng() * Math.PI * 2,
    }
    clearingPlaced.push(slot)
    slots.push(slot)
    clearingCount++
  }

  // Fallback jittered disk pass for maps where water covers a large fraction of grid cells
  const fallbackSpacing = minSpacing * 0.78
  const fallbackSpacingSq = fallbackSpacing * fallbackSpacing
  const maxFallbackAttempts = 2200
  for (let attempt = 0; attempt < maxFallbackAttempts && clearingCount < clearingTarget; attempt++) {
    const angle = rng() * Math.PI * 2
    const r = Math.sqrt(rng()) * citySiteRadius
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r

    const y = heightAt(x, z)
    if (!Number.isFinite(y) || y < minLandY) continue
    if (!hasMinSpacing(x, z, clearingPlaced, fallbackSpacingSq)) continue

    const clearThreshold = evalClearThreshold(clearAt, x, z, cityRadius)
    const def = pickWildSpecies(rng())
    const scale = def.minHeight + rng() * (def.maxHeight - def.minHeight)

    const slot = {
      species: def.key,
      kind: "clearing",
      x,
      y: y - 0.06,
      z,
      rotY: rng() * Math.PI * 2,
      fallYaw: rng() * Math.PI * 2,
      scale,
      clearThreshold,
      growThreshold: null,
      phase: rng() * Math.PI * 2,
    }
    clearingPlaced.push(slot)
    slots.push(slot)
    clearingCount++
  }

  // Permanent surrounding wild valley forest outside the city core out to MAX_VALLEY_RADIUS
  for (let attempt = 0; attempt < maxWildAttempts && wildCount < wildTarget; attempt++) {
    const angle = rng() * Math.PI * 2
    const bias = Math.pow(rng(), 0.72)
    const r = innerValleyRadius + bias * (MAX_VALLEY_RADIUS - innerValleyRadius)
    const x = Math.cos(angle) * r
    const z = Math.sin(angle) * r

    // Natural clustering noise so groves feel organic rather than uniform
    const cluster = Math.sin(x * 0.055 + seed * 0.13) * Math.cos(z * 0.055 - seed * 0.09)
    if (cluster < -0.58 && rng() < 0.78) continue

    const y = heightAt(x, z)
    if (!Number.isFinite(y) || y < minLandY) continue
    if (isNearRoad(x, z, roadPolylines, ROAD_CLEARANCE)) continue
    if (isInsideFootprint(x, z, buildingFootprints, FOOTPRINT_CLEARANCE)) continue

    const def = pickWildSpecies(rng())
    const distanceBoost = r > cityRadius * 1.4 ? 1.0 + rng() * 0.22 : 1.0
    const scale = (def.minHeight + rng() * (def.maxHeight - def.minHeight)) * distanceBoost

    slots.push({
      species: def.key,
      kind: "wild",
      x,
      y: y - 0.06,
      z,
      rotY: rng() * Math.PI * 2,
      scale,
      clearThreshold: null,
      growThreshold: null,
      phase: rng() * Math.PI * 2,
    })
    wildCount++
  }

  // Curated urban avenue trees aligned along road polyline edges
  let urbanCount = 0
  const urbanTarget = DEFAULT_TARGET_URBAN
  const roadCount = roadPolylines.length

  if (roadCount > 0) {
    for (let i = 0; i < roadCount && urbanCount < urbanTarget - 16; i++) {
      const line = roadPolylines[i]
      for (let j = 0; j < line.length - 1 && urbanCount < urbanTarget - 16; j++) {
        const a = line[j]
        const b = line[j + 1]
        const dx = b.x - a.x
        const dz = b.z - a.z
        const segLen = Math.hypot(dx, dz)
        if (segLen < 6) continue

        const nx = -dz / segLen
        const nz = dx / segLen
        const stepCount = Math.max(1, Math.min(3, Math.floor(segLen / 14)))

        for (let s = 0; s < stepCount && urbanCount < urbanTarget - 16; s++) {
          const frac = (s + 0.5) / stepCount
          const side = (urbanCount % 2 === 0 ? 1 : -1)
          const offset = 3.6 + rng() * 1.15
          const x = a.x + dx * frac + nx * side * offset
          const z = a.z + dz * frac + nz * side * offset

          const y = heightAt(x, z)
          if (!Number.isFinite(y) || y < minLandY) continue
          if (isInsideFootprint(x, z, buildingFootprints, 1.35)) continue

          const speciesKey = URBAN_SPECIES_KEYS[urbanCount % URBAN_SPECIES_KEYS.length]
          const def = getSpeciesDef(speciesKey)
          const scale = (def.minHeight + rng() * (def.maxHeight - def.minHeight)) * 0.78
          const clearThreshold = evalClearThreshold(clearAt, x, z, cityRadius)
          const minGrow = clearThreshold + URBAN_GROW_DELAY
          const growThreshold = minGrow + rng() * Math.max(0.02, 0.86 - minGrow)

          slots.push({
            species: speciesKey,
            kind: "urban",
            x,
            y: y - 0.04,
            z,
            rotY: rng() * Math.PI * 2,
            scale,
            clearThreshold,
            growThreshold,
            phase: rng() * Math.PI * 2,
          })
          urbanCount++
        }
      }
    }
  }

  // Park and plaza trees placed around district centers to reach the urban target
  const districtList = Array.isArray(districts) ? districts : []
  for (let attempt = 0; attempt < 900 && urbanCount < urbanTarget; attempt++) {
    let cx = 0
    let cz = 0
    if (districtList.length > 0) {
      const dist = districtList[attempt % districtList.length]
      const pt = normalizePoint2D(dist?.center ?? dist?.position ?? dist)
      if (pt) {
        cx = pt.x
        cz = pt.z
      }
    }
    const angle = rng() * Math.PI * 2
    const radius = districtList.length > 0 ? 3.5 + rng() * 11 : 4 + rng() * cityRadius * 0.85
    const x = cx + Math.cos(angle) * radius
    const z = cz + Math.sin(angle) * radius

    const y = heightAt(x, z)
    if (!Number.isFinite(y) || y < minLandY) continue
    if (isNearRoad(x, z, roadPolylines, 2.3)) continue
    if (isInsideFootprint(x, z, buildingFootprints, 1.4)) continue

    const speciesKey = URBAN_SPECIES_KEYS[urbanCount % URBAN_SPECIES_KEYS.length]
    const def = getSpeciesDef(speciesKey)
    const scale = (def.minHeight + rng() * (def.maxHeight - def.minHeight)) * 0.82
    const clearThreshold = evalClearThreshold(clearAt, x, z, cityRadius)
    const minGrow = clearThreshold + URBAN_GROW_DELAY
    const growThreshold = minGrow + rng() * Math.max(0.02, 0.86 - minGrow)

    slots.push({
      species: speciesKey,
      kind: "urban",
      x,
      y: y - 0.04,
      z,
      rotY: rng() * Math.PI * 2,
      scale,
      clearThreshold,
      growThreshold,
      phase: rng() * Math.PI * 2,
    })
    urbanCount++
  }

  return slots
}

/**
 * Compute the growth visibility factor in [0, 1] for one tree slot.
 *
 * Parameters
 * ----------
 * slot
 *     Tree placement slot containing optional clear or grow thresholds.
 * growth
 *     Normalized timeline growth value in [0, 1].
 *
 * Returns
 * -------
 * number
 *     Scale multiplier in [0, 1].
 */
function computeSlotFactor(slot, growth) {
  if (slot.kind === "clearing") {
    const th = slot.clearThreshold ?? 0.5
    const start = th - CLEAR_LEAD
    const end = th + CLEAR_LAG
    if (growth < start) return 1
    if (growth >= end) return 0
    const span = Math.max(end - start, 1e-6)
    const p = clamp((growth - start) / span, 0, 1)
    if (p <= FALL_PHASE_END) return 1
    return 1 - smoothstep(FALL_PHASE_END, 1.0, p)
  }
  if (slot.kind === "urban") {
    const minGrowth = (slot.clearThreshold ?? 0) + URBAN_GROW_DELAY
    if (growth <= minGrowth) return 0
    const start = Math.max(minGrowth, slot.growThreshold ?? minGrowth)
    return smoothstep(start, start + URBAN_GROW_SPAN, growth)
  }
  return 1
}

/**
 * Compute the falling tilt angle in radians for a clearing tree slot.
 *
 * Parameters
 * ----------
 * slot
 *     Tree placement slot containing kind and clearThreshold.
 * growth
 *     Normalized timeline growth value in [0, 1].
 *
 * Returns
 * -------
 * number
 *     Tilt angle in radians in [0, MAX_FALL_ANGLE].
 */
function computeSlotTilt(slot, growth) {
  if (slot.kind !== "clearing") return 0
  const th = slot.clearThreshold ?? 0.5
  const start = th - CLEAR_LEAD
  const end = th + CLEAR_LAG
  if (growth < start) return 0
  if (growth >= end) return MAX_FALL_ANGLE
  const span = Math.max(end - start, 1e-6)
  const p = clamp((growth - start) / span, 0, 1)
  if (p >= FALL_PHASE_END) return MAX_FALL_ANGLE
  const u = p / FALL_PHASE_END
  return (u * u) * MAX_FALL_ANGLE
}

/**
 * Create a realistic instanced forest powered by @dgreenheck/ez-tree.
 *
 * Parameters
 * ----------
 * options
 *     Configuration object containing districts, cityRadius, roadPolylines,
 *     buildingFootprints, heightAt, clearAt, waterLevel, seed, reducedMotion, and onReady.
 *
 * Returns
 * -------
 * Object
 *     Forest controller exposing group, ready, setGrowth, update, stats, and dispose.
 */
export function createEzForest(options = {}) {
  const {
    districts = [],
    cityRadius = DEFAULT_CITY_RADIUS,
    roadPolylines = [],
    buildingFootprints = [],
    heightAt = () => 0,
    clearAt = null,
    waterLevel = -0.35,
    seed = 42,
    reducedMotion = false,
    onReady = null,
  } = options

  const group = new THREE.Group()
  group.name = "zoning-ez-forest"

  const normalizedRoads = normalizeRoadPolylines(roadPolylines)
  const normalizedFootprints = normalizeFootprints(buildingFootprints)
  const safeCityRadius = Math.max(cityRadius, 1)
  const resolveClearAt =
    typeof clearAt === "function"
      ? clearAt
      : (x, z) => 0.04 + 0.54 * clamp(Math.hypot(x, z) / safeCityRadius, 0, 1)

  const slots = buildPlacementSlots({
    districts,
    cityRadius,
    roadPolylines: normalizedRoads,
    buildingFootprints: normalizedFootprints,
    heightAt,
    clearAt: resolveClearAt,
    waterLevel,
    seed,
  })

  let clearingSlots = 0
  for (let i = 0; i < slots.length; i++) {
    if (slots[i].kind === "clearing") {
      clearingSlots++
    }
  }

  const slotsBySpecies = new Map()
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]
    let bucket = slotsBySpecies.get(slot.species)
    if (!bucket) {
      bucket = []
      slotsBySpecies.set(slot.species, bucket)
    }
    bucket.push(slot)
  }

  let disposed = false
  let isReady = false
  let speciesLoaded = 0
  let visibleTrees = 0
  let currentGrowth = 0
  let defaultReducedMotion = Boolean(reducedMotion)

  const speciesEntries = []
  const dummy = new THREE.Object3D()
  const upAxis = new THREE.Vector3(0, 1, 0)
  const fallAxis = new THREE.Vector3()
  const yawQuat = new THREE.Quaternion()
  const tiltQuat = new THREE.Quaternion()

  /**
   * Apply current growth state to every attached instanced mesh pair.
   */
  function applyGrowthToMeshes() {
    let visible = 0
    for (let i = 0; i < slots.length; i++) {
      if (computeSlotFactor(slots[i], currentGrowth) > 0.01) {
        visible++
      }
    }
    visibleTrees = visible

    for (let e = 0; e < speciesEntries.length; e++) {
      const entry = speciesEntries[e]
      const list = entry.slots
      const branchMesh = entry.branchMesh
      const leafMesh = entry.leafMesh

      for (let i = 0; i < list.length; i++) {
        const slot = list[i]
        const factor = computeSlotFactor(slot, currentGrowth)
        const s = factor > 0.01 ? slot.scale * factor : 0
        const tilt = s > 0 ? computeSlotTilt(slot, currentGrowth) : 0

        dummy.position.set(slot.x, slot.y, slot.z)
        if (tilt > 0) {
          const fallYaw = slot.fallYaw ?? 0
          // Axis perpendicular to (cos(fallYaw), 0, sin(fallYaw)) tips +Y toward fallYaw
          fallAxis.set(Math.sin(fallYaw), 0, -Math.cos(fallYaw))
          yawQuat.setFromAxisAngle(upAxis, slot.rotY)
          tiltQuat.setFromAxisAngle(fallAxis, tilt)
          dummy.quaternion.copy(tiltQuat).multiply(yawQuat)
        } else {
          dummy.rotation.set(0, slot.rotY, 0)
        }
        dummy.scale.set(s, s, s)
        dummy.updateMatrix()

        branchMesh.setMatrixAt(i, dummy.matrix)
        leafMesh.setMatrixAt(i, dummy.matrix)
      }

      branchMesh.instanceMatrix.needsUpdate = true
      leafMesh.instanceMatrix.needsUpdate = true
    }
  }

  /**
   * Update tree visibility and scale smoothly along the city timeline.
   *
   * Parameters
   * ----------
   * t
   *     Normalized growth value in [0, 1].
   */
  function setGrowth(t) {
    const clamped = clamp(Number.isFinite(t) ? t : 0, 0, 1)
    currentGrowth = clamped
    applyGrowthToMeshes()
  }

  /**
   * Animate subtle continuous wind sway across the canopy foliage.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * elapsed
   *     Elapsed animation time in seconds.
   * reducedMotionOverride
   *     Optional flag overriding the initial reduced-motion setting.
   * windStrength
   *     Optional normalized wind intensity in [0, 1] amplifying canopy sway.
   */
  function update(dt, elapsed, reducedMotionOverride, windStrength = 0) {
    if (disposed || speciesEntries.length === 0) return
    const isReduced = reducedMotionOverride !== undefined
      ? Boolean(reducedMotionOverride)
      : defaultReducedMotion
    const time = Number.isFinite(elapsed) ? elapsed : 0
    const wind = clamp(Number.isFinite(windStrength) ? windStrength : 0, 0, 1)
    const windAmp = 1.0 + wind * 2.8
    const windFreq = 1.0 + wind * 1.15
    const swayScale = (isReduced ? 0.15 : 1.0) * windAmp
    const shaderTime = (isReduced ? time * 0.2 : time) * (1.0 + wind * 0.9)

    for (let i = 0; i < speciesEntries.length; i++) {
      const entry = speciesEntries[i]
      const leafMat = entry.leafMaterial
      const shader = leafMat?.userData?.shader
      if (shader?.uniforms?.uTime) {
        shader.uniforms.uTime.value = shaderTime
      }

      // Gentle canopy sway complements the shader wind and scales up during stormy weather
      const phase = entry.swayPhase
      const swayX = Math.sin(time * 0.65 * windFreq + phase) * 0.045 * swayScale
      const swayZ = Math.cos(time * 0.48 * windFreq + phase * 1.3) * 0.0022 * swayScale
      entry.leafMesh.position.x = swayX
      entry.leafMesh.rotation.z = swayZ
    }
  }

  /**
   * Return current forest readiness and population metrics.
   *
   * Returns
   * -------
   * Object
   *     Snapshot containing totalSlots, visibleTrees, clearingSlots, ready, and speciesLoaded.
   */
  function stats() {
    return {
      totalSlots: slots.length,
      visibleTrees,
      clearingSlots,
      ready: isReady,
      speciesLoaded,
    }
  }

  /**
   * Detach instanced meshes from the scene graph without disposing shared assets.
   */
  function dispose() {
    if (disposed) return
    disposed = true
    for (let i = 0; i < speciesEntries.length; i++) {
      const entry = speciesEntries[i]
      group.remove(entry.branchMesh)
      group.remove(entry.leafMesh)
    }
    speciesEntries.length = 0
  }

  // Initialize visible count for the starting growth value immediately
  applyGrowthToMeshes()

  const ready = loadSpecies().then((loadedAssets) => {
    if (disposed) return false

    let attached = 0
    let entryIndex = 0
    for (const [speciesKey, asset] of loadedAssets.entries()) {
      const bucket = slotsBySpecies.get(speciesKey)
      if (!bucket || bucket.length === 0) continue

      const branchMesh = new THREE.InstancedMesh(
        asset.branchGeometry,
        asset.branchMaterial,
        bucket.length,
      )
      branchMesh.name = `zoning-ez-forest-${speciesKey}-branches`
      branchMesh.castShadow = false
      branchMesh.receiveShadow = true
      branchMesh.frustumCulled = false

      const leafMesh = new THREE.InstancedMesh(
        asset.leafGeometry,
        asset.leafMaterial,
        bucket.length,
      )
      leafMesh.name = `zoning-ez-forest-${speciesKey}-leaves`
      leafMesh.castShadow = false
      leafMesh.receiveShadow = true
      leafMesh.frustumCulled = false

      group.add(branchMesh)
      group.add(leafMesh)

      speciesEntries.push({
        key: speciesKey,
        slots: bucket,
        branchMesh,
        leafMesh,
        leafMaterial: asset.leafMaterial,
        swayPhase: entryIndex * 1.7,
      })
      attached++
      entryIndex++
    }

    speciesLoaded = attached
    isReady = true
    applyGrowthToMeshes()

    if (typeof onReady === "function") {
      onReady()
    }
    return attached > 0
  })

  return {
    group,
    ready,
    setGrowth,
    update,
    stats,
    dispose,
  }
}

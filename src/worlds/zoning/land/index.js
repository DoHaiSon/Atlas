import * as THREE from "three";
import { CHUNK_SIZE, WATER_LEVEL, chunksAround, createLandField, diffChunks } from "./field.js";
import { CHUNK_VERTEX_BUDGET, buildChunk } from "./chunk.js";
import { MAX_GROW_DISTRICTS, cityClearings } from "./grow.js";
import { LAND_STYLE } from "./palette.js";

/** Chunks nearer than this get full detail. */
export const NEAR_RADIUS = 70;
/** Farthest land ever kept, in metres from the view centre. */
export const MAX_LOAD_RADIUS = 270;

/**
 * Fog and load range for a camera at a distance from what it looks at.
 *
 * Parameters
 * ----------
 * camDist
 *     Camera distance to the orbit target.
 * minNear, minFar
 *     Fog floor from the world style.
 *
 * Returns
 * -------
 * range
 *     { near, far, load } in world units.
 */
export function viewRange(camDist, minNear = 60, minFar = 148) {
  const far = Math.min(MAX_LOAD_RADIUS - 12, Math.max(minFar + 40, camDist + 165));
  // A long fade, so the land thins into haze instead of ending at a line.
  const near = Math.max(Math.min(minNear, far - 90), Math.min(camDist + 10, far - 90));
  return { near, far, load: Math.min(MAX_LOAD_RADIUS, far + 12) };
}

/**
 * Sky dome: horizon in the fog colour, top in the background colour.
 */
function buildSky() {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      top: { value: new THREE.Color("#9ccfff") },
      horizon: { value: new THREE.Color("#dceeff") },
      sunDir: { value: new THREE.Vector3(0.55, 0.42, 0.72).normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        float t = pow(h, 0.55);
        vec3 sky = mix(horizon, top, t);
        float sunAmt = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
        float halo = pow(sunAmt, 12.0) * 0.22 + pow(sunAmt, 180.0) * 0.65;
        vec3 warm = vec3(1.0, 0.96, 0.88);
        sky += warm * halo * smoothstep(-0.08, 0.12, vDir.y);
        gl_FragColor = vec4(sky, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(380, 24, 12), mat);
  sky.name = "zoning-sky";
  // Drawn after the land with a depth test, so it only fills the pixels left open.
  sky.renderOrder = 10;
  sky.frustumCulled = false;
  return sky;
}

/**
 * Ground material: smooth-shaded organic terrain with procedural grain and
 * Fresnel sky-reflecting water ripples where y is the water level.
 */
function buildMaterial(timeUniform, growUniforms) {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: false,
    // Stay behind the city slab and roads where they overlap.
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLandTime = timeUniform;
    Object.assign(shader.uniforms, growUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uLandTime;
        uniform float uLandGrow;
        uniform float uDistrictGrow[${MAX_GROW_DISTRICTS}];
        attribute vec3 aLandGrow;
        varying float vLandWater;
        varying float vLandWild;
        varying vec2 vLandXZ;
        float landHidden;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        // Growth with the city (grow.js): 1 appears, 2 is cleared, 3 is farmland.
        landHidden = 0.0;
        vLandWild = 0.0;
        int landMode = int(aLandGrow.x * 3.0 + 0.5);
        if (landMode == 1) {
          landHidden = uLandGrow < aLandGrow.z ? 1.0 : 0.0;
        } else if (landMode == 2) {
          int landRef = int(aLandGrow.y * 255.0 + 0.5);
          float landShare = landRef > 0 ? uDistrictGrow[landRef - 1] : uLandGrow;
          landHidden = landShare >= aLandGrow.z ? 1.0 : 0.0;
        } else if (landMode == 3) {
          vLandWild = 1.0 - smoothstep(aLandGrow.z - 0.06, aLandGrow.z, uLandGrow);
        }
        vLandWater = 0.0;
        vLandXZ = transformed.xz;
        if (abs(transformed.y - (${WATER_LEVEL.toFixed(2)})) < 0.002) {
          vLandWater = 1.0;
          transformed.y += 0.07 * sin(transformed.x * 0.35 + uLandTime * 1.3)
            + 0.05 * sin(transformed.z * 0.42 - uLandTime * 1.1);
        }`,
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        if (landHidden > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uLandTime;
        uniform vec3 uLandWildColor;
        varying float vLandWater;
        varying float vLandWild;
        varying vec2 vLandXZ;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uLandWildColor, vLandWild);
        if (vLandWater > 0.5) {
          float waveA = sin(vLandXZ.x * 0.9 + uLandTime * 1.7) * sin(vLandXZ.y * 0.8 - uLandTime * 1.3);
          float waveB = sin(vLandXZ.x * 2.1 - uLandTime * 2.3 + vLandXZ.y * 1.4);
          float glint = smoothstep(0.45, 1.0, waveA * 0.65 + waveB * 0.35);
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.94, vec3(0.86, 0.95, 1.0), glint * 0.28);
        } else {
          float gA = sin(vLandXZ.x * 0.42) * cos(vLandXZ.y * 0.38);
          float gB = sin(vLandXZ.x * 1.73 + vLandXZ.y * 1.29);
          diffuseColor.rgb *= 0.95 + 0.05 * gA + 0.025 * gB;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "zoning-land-v3";
  return mat;
}

/** Far chunks a usual view loads; more come with room made when needed. */
export const USUAL_FAR_CHUNKS = 96;

/**
 * Vertex room the land batch starts with.
 *
 * Parameters
 * ----------
 * nearSlots, farSlots
 *     Chunk slots of each detail level.
 *
 * Returns
 * -------
 * vertices
 *     Room for every near slot and a usual far ring.
 */
export function landStartCapacity(nearSlots, farSlots) {
  return nearSlots * CHUNK_VERTEX_BUDGET[0] + Math.min(farSlots, USUAL_FAR_CHUNKS) * CHUNK_VERTEX_BUDGET[1];
}

/**
 * Endless land streamed in chunks around the view: one draw call for all of it.
 *
 * Parameters
 * ----------
 * options
 *     { seed, cityHalf, districts, routes }: profile seed, half side of the city slab,
 *     the city districts and the roads between them; the wild wood there is
 *     cleared as the city grows.
 *
 * Returns
 * -------
 * land
 *     { group, field, mesh, update(center, camera, fog, dt), groundAt(x, z), fill(center, radius),
 *       applyInfra(infra, { snap }), growth(), stats(), dispose() }.
 */
export function createEndlessLand({ seed, cityHalf, districts = [], routes = [] }) {
  const field = createLandField({ seed, cityHalf });
  const group = new THREE.Group();
  group.name = "zoning-land";

  const nearSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, NEAR_RADIUS + CHUNK_SIZE, 0).length + 4;
  const farSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, MAX_LOAD_RADIUS + CHUNK_SIZE, 0).length + 6;
  const maxVerts = nearSlots * CHUNK_VERTEX_BUDGET[0] + farSlots * CHUNK_VERTEX_BUDGET[1];
  const time = { value: 0 };
  // Growth of the city and of each district, eased toward the year shown; 1 is today.
  const districtSpots = districts.map((d) => ({ id: d.id }));
  const clearings = cityClearings(districts, routes);
  const growUniforms = {
    uLandGrow: { value: 1 },
    uDistrictGrow: { value: new Array(MAX_GROW_DISTRICTS).fill(1) },
    uLandWildColor: { value: new THREE.Color(LAND_STYLE.meadow) },
  };
  const growTarget = { city: 1, districts: new Array(MAX_GROW_DISTRICTS).fill(1) };
  const material = buildMaterial(time, growUniforms);
  // Start with room for the near ring and a usual far ring; grow when the view
  // reaches further, so building a city uploads far less empty room.
  let capacity = Math.min(maxVerts, landStartCapacity(nearSlots, farSlots));
  const mesh = new THREE.BatchedMesh(nearSlots + farSlots, capacity, 0, material);
  mesh.name = "zoning-land-chunks";
  // City shadows fall on the slab; the land needs none.
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.sortObjects = false;
  group.add(mesh);

  const sky = buildSky();
  group.add(sky);

  // Horizon skirt fills distant corners smoothly while outer terrain chunks stream in.
  const skirtMat = new THREE.MeshBasicMaterial({
    color: LAND_STYLE.meadow,
    depthWrite: false,
  });
  const skirt = new THREE.Mesh(new THREE.CircleGeometry(360, 24), skirtMat);
  skirt.rotation.x = -Math.PI / 2;
  skirt.position.y = WATER_LEVEL - 0.18;
  skirt.name = "zoning-land-skirt";
  skirt.renderOrder = -2;
  group.add(skirt);

  // Slots are geometry ids with room for a near or a far chunk, made when first needed.
  const free = [[], []];
  const made = [0, 0];
  let reserved = 0;
  const caps = [nearSlots, farSlots];
  const loaded = new Map(); // key -> { geometryId, instanceId, lod }
  let lastCenter = null;
  let wanted = [];

  const place = (c) => {
    const pool = free[c.lod];
    if (pool.length === 0 && made[c.lod] >= caps[c.lod]) return false;
    const built = buildChunk(field, c.cx, c.cz, c.lod, clearings);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(built.position, 3));
    g.setAttribute("color", new THREE.BufferAttribute(built.color, 3, true));
    g.setAttribute("aLandGrow", new THREE.BufferAttribute(built.grow, 3, true));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    let geometryId;
    if (pool.length > 0) {
      geometryId = pool.pop();
      mesh.setGeometryAt(geometryId, g);
    } else {
      const need = reserved + CHUNK_VERTEX_BUDGET[c.lod];
      if (need > capacity) {
        capacity = Math.min(maxVerts, Math.max(need, Math.ceil(capacity * 1.5)));
        mesh.setGeometrySize(capacity, 0);
      }
      geometryId = mesh.addGeometry(g, CHUNK_VERTEX_BUDGET[c.lod]);
      reserved = need;
      made[c.lod] += 1;
    }
    g.dispose();
    const instanceId = mesh.addInstance(geometryId);
    loaded.set(c.key, { geometryId, instanceId, lod: c.lod, trees: built.trees, houses: built.houses });
    return true;
  };

  const drop = (key) => {
    const rec = loaded.get(key);
    if (!rec) return;
    mesh.deleteInstance(rec.instanceId);
    free[rec.lod].push(rec.geometryId);
    loaded.delete(key);
  };

  /**
   * Bring the chunk set up to date around a centre.
   *
   * Parameters
   * ----------
   * x, z
   *     View centre.
   * radius
   *     Load radius.
   * budgetMs
   *     Time to spend building; Infinity builds all.
   */
  const stream = (x, z, radius, budgetMs) => {
    const cx = Math.round(x / 8);
    const cz = Math.round(z / 8);
    const r = Math.round(radius / 8);
    const key = `${cx},${cz},${r}`;
    if (key !== lastCenter) {
      lastCenter = key;
      wanted = chunksAround(x, z, radius, NEAR_RADIUS);
    }
    const { load, unload } = diffChunks(loaded.keys(), wanted);
    for (const k of unload) drop(k);
    const start = globalThis.performance?.now?.() ?? Date.now();
    for (const c of load) {
      if (!place(c)) continue;
      const now = globalThis.performance?.now?.() ?? Date.now();
      if (now - start > budgetMs) break;
    }
    return load.length;
  };

  let pending = 0;
  return {
    group,
    field,
    mesh,
    waterLevel: WATER_LEVEL,

    /** Build chunks around a point, optionally bounded by a millisecond budget. */
    fill(x, z, radius, budgetMs = Infinity) {
      pending = stream(x, z, Math.min(radius, MAX_LOAD_RADIUS), budgetMs);
    },

    /**
     * Per frame: stream chunks, fit the fog to the camera, move the sky, ripple the water.
     *
     * Parameters
     * ----------
     * center
     *     Vector3 the camera looks at.
     * camera
     *     Active camera.
     * fog
     *     THREE.Fog to fit, or null.
     * dt
     *     Seconds since last frame (already slowed for reduced motion).
     * background
     *     Sky top colour.
     */
    update(center, camera, fog, dt, background) {
      const camDist = camera.position.distanceTo(center);
      const range = viewRange(camDist);
      if (fog) {
        fog.near = range.near;
        fog.far = range.far;
        sky.material.uniforms.horizon.value.copy(fog.color);
      }
      if (background?.isColor) sky.material.uniforms.top.value.copy(background);
      sky.position.copy(camera.position);
      time.value += dt;
      const ease = (a, b) => (dt > 0 ? (Math.abs(b - a) < 0.002 ? b : a + (b - a) * (1 - Math.exp(-dt * 3.2))) : b);
      growUniforms.uLandGrow.value = ease(growUniforms.uLandGrow.value, growTarget.city);
      const shares = growUniforms.uDistrictGrow.value;
      for (let i = 0; i < shares.length; i += 1) shares[i] = ease(shares[i], growTarget.districts[i]);
      pending = stream(center.x, center.z, range.load, 4);
    },

    /**
     * Follow the year: farms, villages and the cleared edge grow with the city.
     *
     * Parameters
     * ----------
     * infra
     *     infraForYear() result.
     * options
     *     { snap }: jump straight there.
     */
    applyInfra(infra, { snap = false } = {}) {
      if (!infra) return;
      growTarget.city = infra.growth ?? 1;
      districtSpots.forEach((d, i) => {
        if (i >= MAX_GROW_DISTRICTS) return;
        const info = infra.districts?.get(d.id);
        growTarget.districts[i] = info ? (info.exists ? info.share : 0) : 1;
      });
      if (snap) {
        growUniforms.uLandGrow.value = growTarget.city;
        growUniforms.uDistrictGrow.value.splice(0, MAX_GROW_DISTRICTS, ...growTarget.districts);
      }
    },

    /**
     * Let the wild wood make way for more of the city (the outskirts). Call before fill().
     *
     * Parameters
     * ----------
     * fn
     *     (x, z) => growth at which a wild tree there is cut, or null.
     */
    setClearAt(fn) {
      clearings.extra = typeof fn === "function" ? fn : null;
    },

    /** Eased growth of the land, 0 (wild) to 1 (today). */
    growth: () => growUniforms.uLandGrow.value,

    /** Height where a walker stands. */
    groundAt(x, z) {
      return Math.max(field.heightAt(x, z), WATER_LEVEL) + 0.04;
    },

    stats() {
      let trees = 0;
      let houses = 0;
      let near = 0;
      for (const r of loaded.values()) {
        trees += r.trees;
        houses += r.houses;
        if (r.lod === 0) near += 1;
      }
      return { chunks: loaded.size, near, trees, houses, pending };
    },

    dispose(release = (m) => m.dispose()) {
      loaded.clear();
      mesh.dispose();
      release(material);
      skirt.geometry.dispose();
      skirtMat.dispose();
      sky.geometry.dispose();
      release(sky.material);
      group.removeFromParent();
    },
  };
}

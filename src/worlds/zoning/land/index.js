import * as THREE from "three";
import { CHUNK_SIZE, WATER_LEVEL, chunksAround, createLandField, diffChunks } from "./field.js";
import { CHUNK_VERTEX_BUDGET, buildChunk } from "./chunk.js";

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
      varying vec3 vDir;
      void main() {
        float t = smoothstep(0.0, 0.55, vDir.y);
        gl_FragColor = vec4(mix(horizon, top, t), 1.0);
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
 * Ground material: flat low-poly colours, water rippling where y is the water level.
 */
function buildMaterial(timeUniform) {
  // Lambert: matte like the city ground, and cheaper per pixel over a whole screen of land.
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    // Stay behind the city slab and roads where they overlap.
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uLandTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uLandTime;
        varying float vLandWater;
        varying vec2 vLandXZ;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vLandWater = 0.0;
        vLandXZ = transformed.xz;
        if (abs(transformed.y - (${WATER_LEVEL.toFixed(2)})) < 0.002) {
          vLandWater = 1.0;
          transformed.y += 0.07 * sin(transformed.x * 0.35 + uLandTime * 1.3)
            + 0.05 * sin(transformed.z * 0.42 - uLandTime * 1.1);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uLandTime;
        varying float vLandWater;
        varying vec2 vLandXZ;`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        if (vLandWater > 0.5) {
          float glint = sin(vLandXZ.x * 0.9 + uLandTime * 1.7) * sin(vLandXZ.y * 0.8 - uLandTime * 1.3);
          diffuseColor.rgb *= 0.97 + 0.1 * smoothstep(0.55, 1.0, glint);
        }`,
      );
  };
  mat.customProgramCacheKey = () => "zoning-land-v1";
  return mat;
}

/**
 * Endless land streamed in chunks around the view: one draw call for all of it.
 *
 * Parameters
 * ----------
 * options
 *     { seed, cityHalf }: profile seed and half side of the city slab.
 *
 * Returns
 * -------
 * land
 *     { group, field, mesh, update(center, camera, fog, dt), groundAt(x, z), fill(center, radius), stats(), dispose() }.
 */
export function createEndlessLand({ seed, cityHalf }) {
  const field = createLandField({ seed, cityHalf });
  const group = new THREE.Group();
  group.name = "zoning-land";

  const nearSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, NEAR_RADIUS + CHUNK_SIZE, 0).length + 4;
  const farSlots = chunksAround(CHUNK_SIZE * 0.5, CHUNK_SIZE * 0.5, MAX_LOAD_RADIUS + CHUNK_SIZE, 0).length + 6;
  const maxVerts = nearSlots * CHUNK_VERTEX_BUDGET[0] + farSlots * CHUNK_VERTEX_BUDGET[1];
  const time = { value: 0 };
  const material = buildMaterial(time);
  const mesh = new THREE.BatchedMesh(nearSlots + farSlots, maxVerts, 0, material);
  mesh.name = "zoning-land-chunks";
  // City shadows fall on the slab; the land needs none.
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  mesh.sortObjects = false;
  group.add(mesh);

  const sky = buildSky();
  group.add(sky);

  // Slots are geometry ids with room for a near or a far chunk, made when first needed.
  const free = [[], []];
  const made = [0, 0];
  const caps = [nearSlots, farSlots];
  const loaded = new Map(); // key -> { geometryId, instanceId, lod }
  let lastCenter = null;
  let wanted = [];

  const place = (c) => {
    const pool = free[c.lod];
    if (pool.length === 0 && made[c.lod] >= caps[c.lod]) return false;
    const built = buildChunk(field, c.cx, c.cz, c.lod);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(built.position, 3));
    g.setAttribute("color", new THREE.BufferAttribute(built.color, 3, true));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    let geometryId;
    if (pool.length > 0) {
      geometryId = pool.pop();
      mesh.setGeometryAt(geometryId, g);
    } else {
      geometryId = mesh.addGeometry(g, CHUNK_VERTEX_BUDGET[c.lod]);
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

    /** Build every chunk around a point now (first frame). */
    fill(x, z, radius) {
      pending = stream(x, z, Math.min(radius, MAX_LOAD_RADIUS), Infinity);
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
      pending = stream(center.x, center.z, range.load, 5);
    },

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

    dispose() {
      loaded.clear();
      mesh.dispose();
      material.dispose();
      sky.geometry.dispose();
      sky.material.dispose();
      group.removeFromParent();
    },
  };
}

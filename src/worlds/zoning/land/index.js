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

const LAND_SUN_DIR = new THREE.Vector3(0.55, 0.42, 0.72).normalize();

/**
 * Sky dome with Rayleigh/Mie atmospheric scattering, golden sun disc, and
 * soft procedural fBM cumulus cloud wisps rendered in a single pass.
 *
 * Parameters
 * ----------
 * timeUniform
 *     Shared THREE uniform object holding elapsed seconds for cloud drift.
 * horizonUniform
 *     Shared THREE uniform holding the active horizon fog color.
 * topUniform
 *     Shared THREE uniform holding the active zenith sky color.
 *
 * Returns
 * -------
 * sky
 *     THREE.Mesh sky dome drawn behind the land chunks.
 */
function buildSky(timeUniform, horizonUniform, topUniform) {
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      top: topUniform,
      horizon: horizonUniform,
      sunDir: { value: LAND_SUN_DIR.clone() },
      uSkyTime: timeUniform,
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
      uniform float uSkyTime;
      varying vec3 vDir;

      float skyHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float skyNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = skyHash(i);
        float b = skyHash(i + vec2(1.0, 0.0));
        float c = skyHash(i + vec2(0.0, 1.0));
        float d = skyHash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float skyFbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        for (int i = 0; i < 4; i++) {
          v += a * skyNoise(p);
          p = rot * p * 2.03 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 sun = normalize(sunDir);
        float h = clamp(dir.y, 0.0, 1.0);
        float mu = max(dot(dir, sun), 0.0);

        // Detect dusk or night palette from top sky luminance
        float topLuma = dot(top, vec3(0.2126, 0.7152, 0.0722));
        float twilight = 1.0 - smoothstep(0.06, 0.28, topLuma);

        // Rayleigh vertical scatter from horizon haze to deep zenith
        float rayleighT = pow(h, 0.48);
        vec3 zenithTint = mix(top, vec3(0.18, 0.39, 0.68), 0.35);
        vec3 daySky = mix(horizon, zenithTint, rayleighT);

        // Warm horizon atmospheric band intensified toward the sun azimuth
        float hazeBand = exp(-h * 5.2) * smoothstep(-0.12, 0.08, dir.y);
        vec3 hazeColor = mix(horizon, vec3(0.96, 0.86, 0.72), 0.35 + 0.45 * pow(mu, 3.0));
        daySky = mix(daySky, hazeColor, hazeBand * 0.52);

        // Twilight sunset ramp from indigo-violet zenith through magenta mid-sky to peach-coral horizon
        vec3 duskZenith = vec3(0.0103, 0.0080, 0.0395);
        vec3 duskMid = vec3(0.156, 0.045, 0.188);
        vec3 duskHorizon = vec3(0.745, 0.188, 0.102);
        vec3 duskLow = mix(duskHorizon, duskMid, smoothstep(0.0, 0.34, h));
        vec3 duskSky = mix(duskLow, duskZenith, smoothstep(0.22, 0.88, h));
        float duskBand = exp(-h * 4.2) * smoothstep(-0.10, 0.06, dir.y);
        duskSky += vec3(0.92, 0.36, 0.20) * duskBand * (0.28 + 0.42 * pow(mu, 2.0)) * 0.45;
        vec3 sky = mix(daySky, duskSky, twilight);

        // Mie forward scattering aureole and soft solar disc
        float miePhase = (1.0 - 0.76 * 0.76) / pow(max(1.0 + 0.76 * 0.76 - 1.52 * mu, 0.04), 1.5);
        float sunGlow = clamp(miePhase * 0.032, 0.0, 0.65) + pow(mu, 18.0) * 0.16;
        float sunDisc = smoothstep(0.9986, 0.9996, mu);
        vec3 sunColor = mix(vec3(1.0, 0.95, 0.84), vec3(1.0, 0.56, 0.34), twilight);
        float aboveHorizon = smoothstep(-0.06, 0.08, dir.y);
        sky += sunColor * (sunGlow * mix(0.55, 0.42, twilight) + sunDisc * mix(1.35, 0.65, twilight)) * aboveHorizon;

        // Soft procedural fBM cumulus cloud wisps projected onto the sky dome
        if (dir.y > 0.025) {
          vec2 cloudUv = dir.xz / (dir.y + 0.18) * 1.55;
          vec2 drift = vec2(uSkyTime * 0.009, uSkyTime * 0.004);
          float base = skyFbm(cloudUv + drift);
          float detail = skyFbm(cloudUv * 2.1 - drift * 0.6);
          float density = smoothstep(0.50, 0.82, base * 0.78 + detail * 0.22);
          float horizonFade = smoothstep(0.025, 0.24, dir.y);
          float cloudAlpha = density * horizonFade * 0.48;
          vec3 dayCloudShadow = mix(horizon * 0.92, vec3(0.68, 0.74, 0.82), 0.4);
          vec3 duskCloudShadow = vec3(0.09, 0.04, 0.14);
          vec3 cloudShadow = mix(dayCloudShadow, duskCloudShadow, twilight);
          vec3 dayCloudLit = vec3(0.99, 0.97, 0.93) + sunColor * pow(mu, 6.0) * 0.22;
          vec3 duskCloudLit = vec3(0.86, 0.34, 0.26) + sunColor * pow(mu, 4.0) * 0.25;
          vec3 cloudLit = mix(dayCloudLit, duskCloudLit, twilight);
          float litFactor = clamp(0.45 + 0.55 * detail + 0.25 * mu, 0.0, 1.0);
          vec3 cloudColor = mix(cloudShadow, cloudLit, litFactor);
          sky = mix(sky, cloudColor, cloudAlpha);
        }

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
 * Ground material with multi-octave procedural grass/soil micro-detail on land
 * and dual-wave normal perturbation, Fresnel sky reflection, and sunlit sparkle
 * on water vertices.
 *
 * Parameters
 * ----------
 * timeUniform
 *     Shared THREE uniform object holding elapsed seconds.
 * growUniforms
 *     Uniform bundle driving city growth clearing and farmland transitions.
 * skyHorizonUniform
 *     Shared THREE uniform holding the active horizon fog color for water reflection.
 * skyTopUniform
 *     Shared THREE uniform holding the active zenith sky color for water reflection.
 *
 * Returns
 * -------
 * material
 *     THREE.MeshLambertMaterial patched with custom world-space shaders.
 */
function buildMaterial(timeUniform, growUniforms, skyHorizonUniform, skyTopUniform) {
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
    shader.uniforms.uLandSunDir = { value: LAND_SUN_DIR.clone() };
    shader.uniforms.uLandSkyHorizon = skyHorizonUniform;
    shader.uniforms.uLandSkyTop = skyTopUniform;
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
        varying vec3 vLandWorldPos;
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
          transformed.y += 0.065 * sin(transformed.x * 0.34 + uLandTime * 1.25)
            + 0.045 * sin(transformed.z * 0.44 - uLandTime * 1.05);
        }
        vLandWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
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
        uniform vec3 uLandSunDir;
        uniform vec3 uLandSkyHorizon;
        uniform vec3 uLandSkyTop;
        uniform vec3 uLandWildColor;
        varying float vLandWater;
        varying float vLandWild;
        varying vec2 vLandXZ;
        varying vec3 vLandWorldPos;

        float landHash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        float landNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(landHash(i), landHash(i + vec2(1.0, 0.0)), u.x),
            mix(landHash(i + vec2(0.0, 1.0)), landHash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }

        float landFbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 3; i++) {
            v += a * landNoise(p);
            p = rot * p * 2.07 + vec2(3.1, 5.7);
            a *= 0.5;
          }
          return v;
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uLandWildColor, vLandWild);
        if (vLandWater > 0.5) {
          vec2 p = vLandXZ;
          float t = uLandTime;
          // Detect shallow shoreline water from the smooth depth-encoded vertex color
          float shallow = clamp((diffuseColor.g - diffuseColor.b * 0.72) * 3.8, 0.0, 1.0);
          float dayLuma = smoothstep(0.06, 0.36, dot(uLandSkyHorizon, vec3(0.2126, 0.7152, 0.0722)));
          // Dual scrolling wave trains plus fine flowing capillary ripple for normal perturbation
          vec2 flow = p + vec2(t * 0.22, -t * 0.14);
          float w1 = sin(p.x * 0.85 + p.y * 0.42 + t * 1.45);
          float w2 = sin(p.x * 1.65 - p.y * 1.15 - t * 1.90);
          float w3 = sin(flow.x * 3.6 + flow.y * 2.4 + t * 2.15);
          float dHx = 0.24 * cos(p.x * 0.85 + p.y * 0.42 + t * 1.45) * 0.85
            + 0.15 * cos(p.x * 1.65 - p.y * 1.15 - t * 1.90) * 1.65
            + 0.06 * cos(flow.x * 3.6 + flow.y * 2.4 + t * 2.15) * 3.6;
          float dHz = 0.24 * cos(p.x * 0.85 + p.y * 0.42 + t * 1.45) * 0.42
            - 0.15 * cos(p.x * 1.65 - p.y * 1.15 - t * 1.90) * 1.15
            + 0.06 * cos(flow.x * 3.6 + flow.y * 2.4 + t * 2.15) * 2.4;
          vec3 wn = normalize(vec3(-dHx * 0.26, 1.0, -dHz * 0.26));
          vec3 viewDir = normalize(cameraPosition - vLandWorldPos);
          vec3 sun = normalize(uLandSunDir);

          float ndv = clamp(dot(wn, viewDir), 0.0, 1.0);
          float fresnel = 0.06 + 0.94 * pow(1.0 - ndv, 3.6);
          vec3 reflDir = reflect(-viewDir, wn);
          vec3 reflSky = mix(uLandSkyHorizon, uLandSkyTop, smoothstep(0.0, 0.72, max(reflDir.y, 0.0)));

          vec3 halfVec = normalize(sun + viewDir);
          float ndh = max(dot(wn, halfVec), 0.0);
          float sheen = pow(ndh, 28.0) * (0.08 + 0.20 * dayLuma);
          float glint = pow(ndh, 210.0) * (0.18 + 1.05 * dayLuma);

          float waveCrest = smoothstep(0.52, 1.0, w1 * 0.42 + w2 * 0.38 + w3 * 0.20);
          float caustic = landNoise(p * 0.62 + vec2(t * 0.30, -t * 0.20));
          vec3 shallowTint = mix(vec3(0.09, 0.24, 0.29), vec3(0.16, 0.44, 0.49), dayLuma);
          vec3 baseWater = mix(diffuseColor.rgb, shallowTint, shallow * (0.26 + 0.20 * caustic));
          baseWater *= (0.88 + 0.16 * waveCrest);
          vec3 waterCol = mix(baseWater, reflSky, clamp(fresnel * 0.72, 0.0, 0.80));
          float shoreRipple = smoothstep(0.72, 1.0, shallow) * smoothstep(0.58, 0.92, caustic) * (0.06 + 0.10 * dayLuma);
          waterCol += mix(uLandSkyHorizon, vec3(1.0, 0.96, 0.88), dayLuma) * (sheen + glint + shoreRipple);
          diffuseColor.rgb = waterCol;
        } else {
          // World-space multi-octave organic micro-detail for grass and earth grain
          vec2 wp = vLandWorldPos.xz;
          float camDist = length(cameraPosition - vLandWorldPos);
          float nearFade = 1.0 - smoothstep(45.0, 175.0, camDist);
          vec2 warp = vec2(landNoise(wp * 0.045), landNoise(wp * 0.045 + vec2(17.3, 9.1))) - 0.5;
          vec2 wwp = wp + warp * 3.8;
          float macro = landFbm(wwp * 0.085);
          float med = landFbm(wwp * 0.36);
          float fine = landNoise(wp * 1.85);
          float micro = landNoise(wp * 5.20);
          float grain = ((fine - 0.5) * 0.055 + (micro - 0.5) * 0.04) * nearFade;
          float shade = 0.90 + 0.11 * macro + 0.06 * med + grain;
          vec3 warmShift = mix(vec3(0.96, 0.98, 0.95), vec3(1.03, 1.01, 0.95), macro);
          vec3 microTint = mix(vec3(0.97, 0.96, 0.94), vec3(1.02, 1.03, 0.99), med);
          diffuseColor.rgb *= shade * warmShift * microTint;
        }`,
      );
  };
  mat.customProgramCacheKey = () => "zoning-land-v7";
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
  const skyHorizon = { value: new THREE.Color(LAND_STYLE.fogDay) };
  const skyTop = { value: new THREE.Color("#4e84c4") };
  const material = buildMaterial(time, growUniforms, skyHorizon, skyTop);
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

  const sky = buildSky(time, skyHorizon, skyTop);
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
    sky,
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

/**
 * Life in the Zoning world: day and night, lit windows and street lights,
 * buses, trains between related districts, boats, birds, chimney smoke,
 * people on village squares, and fireworks for repos started in a year.
 *
 * A handful of draw calls in all: one static mesh (rails, posts, stations)
 * and instanced meshes for moving things, lights, birds, smoke and sparks.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { VILLAGE_CELL, WATER_LEVEL, hash2, pickBiome, seededRandom } from "../land/field.js";
import { villageHouses } from "../land/chunk.js";
import { builtBy, houseThreshold, villageStart } from "../land/grow.js";
import { createGrowthField, tagGrowth } from "../growth-field.js";
import { easeToward, layOrder, railSegmentsOpen } from "../growth/infra.js";
import { circleHeading, createVillagers } from "../people/index.js";
import {
  DAY_SECONDS,
  busRoutes,
  lifeBudget,
  duskAt,
  newReposIn,
  nightAt,
  railLines,
  ringAt,
  ringRail,
  shouldCelebrate,
  startPhase,
  sunDirection,
  trainAt,
  windowGlow,
} from "./plan.js";

const RAIL_Y = 3.1;
/** Pieces of ring track laid per second while the timeline moves. */
const RING_PIECES_PER_SECOND = 30;
const CAR_LEN = 1.5;
const CAR_GAP = 0.12;
const MAX_BOATS = 10;
const MAX_FLOCKS = 4;
const BIRDS_PER_FLOCK = 7;
const MAX_WINDOWS = 260;
const MAX_CHIMNEYS = 14;
const PUFFS = 5;
const MAX_VILLAGE_WALKERS = 24;
const MAX_SPARKS = 8 * 26;
const FAR = 230;
const SCAN_RADIUS = 210;
const SCAN_STEP = 7;

const M = new THREE.Matrix4();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();
const S = new THREE.Vector3();
const E = new THREE.Euler();
const C = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Baked box with a vertex colour, rotated about y and moved into place.
 */
function bakedBox(w, h, d, x, y, z, yaw, color) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.deleteAttribute("uv");
  g.rotateY(yaw);
  g.translate(x, y, z);
  C.set(color);
  const n = g.getAttribute("position").count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) data.set([C.r, C.g, C.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return g;
}

/**
 * Instanced mesh helper: fixed capacity, everything hidden until placed.
 */
function instanced(geometry, material, count, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, count));
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  for (let i = 0; i < mesh.count; i += 1) mesh.setMatrixAt(i, ZERO);
  mesh.setColorAt(0, C.set("#ffffff"));
  return mesh;
}

function put(mesh, i, x, y, z, sx, sy, sz, yaw = 0, pitch = 0) {
  E.set(pitch, yaw, 0, "YXZ");
  Q.setFromEuler(E);
  P.set(x, y, z);
  S.set(sx, sy, sz);
  mesh.setMatrixAt(i, M.compose(P, Q, S));
}

const hide = (mesh, i) => mesh.setMatrixAt(i, ZERO);

/**
 * Build the living layer of a mounted Zoning city.
 *
 * Parameters
 * ----------
 * options
 *     { scene, renderer, field, layout, network, relations, timeline, lights: { hemi, sun, rim },
 *       dayLook, nightLook, buildingGroup, seed, reducedMotion: () => boolean }.
 *     field is the endless land field (sample, heightAt, villagesInCell).
 *
 * Returns
 * -------
 * life
 *     { group, setTheme(dark), update(dt, center), onYear(prev, next), railLines(),
 *       applyInfra(infra, { snap }), night(), stats(), dispose() }.
 */
export function createCityLife(options) {
  const { scene, field, layout, network, relations, timeline, lights, dayLook, nightLook, buildingGroup } = options;
  const seed = (options.seed ?? 1) >>> 0;
  const reducedMotion = options.reducedMotion ?? (() => false);
  const rnd = seededRandom((seed ^ 0x1f5e) >>> 0);
  const districts = layout.districts ?? [];
  const placements = layout.nodePlacements ?? [];
  const roads = network.roadSegments ?? [];
  const terrainHalf = layout.terrainHalf ?? 30;
  // Movers grow with the city: a hamlet gets few, a big city many.
  const budget = lifeBudget(placements.length);

  const group = new THREE.Group();
  group.name = "zoning-life";
  scene.add(group);

  // ---------- Day and night ----------
  const col = (v) => new THREE.Color(v);
  const look = {
    bg: [col(dayLook.background), col(nightLook.background)],
    fog: [col(dayLook.fogColor), col(nightLook.fogColor)],
    hemi: [col(dayLook.hemiColor), col(nightLook.hemiColor)],
    ground: [col(dayLook.hemiGround), col(nightLook.hemiGround)],
    sun: [col(dayLook.sunColor), col(nightLook.sunColor)],
    rim: [col(dayLook.rimColor), col(nightLook.rimColor)],
  };
  const duskSky = col("#f4b98a");
  const duskSun = col("#ffb26b");
  const lerpNum = (a, b, t) => a + (b - a) * t;
  let dark = false;
  let phase = 0;
  let night = 0;
  let clock = 0;

  // Windows of buildings: every material whose glow follows the timeline.
  const windowMats = [];
  buildingGroup?.traverse((o) => {
    if (o.userData?.growLit && o.material?.emissive) {
      windowMats.push({ mat: o.material, day: o.material.emissive.clone() });
    }
  });
  const warmWindow = col("#ffcf80");

  const applySky = () => {
    night = nightAt(phase, dark);
    const dusk = duskAt(phase) * (1 - Math.abs(night - 0.5) * 1.4);
    const k = Math.max(0, dusk) * 0.35;
    if (scene.background?.isColor) scene.background.copy(look.bg[0]).lerp(look.bg[1], night).lerp(duskSky, k * 0.6);
    if (scene.fog) scene.fog.color.copy(look.fog[0]).lerp(look.fog[1], night).lerp(duskSky, k);
    const { hemi, sun, rim } = lights;
    if (hemi) {
      hemi.color.copy(look.hemi[0]).lerp(look.hemi[1], night);
      hemi.groundColor.copy(look.ground[0]).lerp(look.ground[1], night);
      hemi.intensity = lerpNum(dayLook.hemiIntensity, nightLook.hemiIntensity, night);
    }
    if (sun) {
      sun.color.copy(look.sun[0]).lerp(look.sun[1], night).lerp(duskSun, k * 1.4);
      sun.intensity = lerpNum(dayLook.sunIntensity, nightLook.sunIntensity, night);
      const d = sunDirection(phase);
      const r = terrainHalf * 1.9;
      sun.position.set(d.x * r, d.y * r, d.z * r);
    }
    if (rim) {
      rim.color.copy(look.rim[0]).lerp(look.rim[1], night);
      rim.intensity = lerpNum(dayLook.rimIntensity, nightLook.rimIntensity, night);
    }
    const glow = windowGlow(night);
    const warm = Math.min(1, Math.max(0, (night - 0.25) / 0.5));
    for (const w of windowMats) {
      w.mat.emissiveIntensity = glow;
      w.mat.emissive.copy(w.day).lerp(warmWindow, warm);
    }
  };

  // ---------- Static: rails, stations, lamp posts ----------
  // Each piece follows a growth slot, so it rises when its road, district or line opens.
  const ringSegments = 72;
  const slots = { road: [], district: new Map(), ring: [], station: new Map() };
  let slotCount = 1;
  roads.forEach(() => slots.road.push(slotCount++));
  for (const d of districts) slots.district.set(d.id, slotCount++);
  for (let i = 0; i < ringSegments; i += 1) slots.ring.push(slotCount++);
  for (const d of districts) slots.station.set(d.id, slotCount++);
  const grow = createGrowthField(slotCount);
  const staticParts = [];
  const lampSpots = [];
  let partSlot = 0;
  let partBase = 0;
  const part = (geo) => staticParts.push(tagGrowth(geo, partSlot, partBase));
  roads.forEach((r, ri) => {
    if (r.length < 3) return;
    partSlot = slots.road[ri];
    const yaw = Math.atan2(r.dirX, r.dirZ);
    const n = Math.max(1, Math.floor(r.length / 5.5));
    for (let i = 0; i < n; i += 1) {
      const t = (i + 0.5) / n;
      const side = i % 2 === 0 ? 1 : -1;
      const off = (r.width ?? 2.3) * 0.5 + 0.42;
      const x = r.startX + (r.endX - r.startX) * t + r.nx * off * side;
      const z = r.startZ + (r.endZ - r.startZ) * t + r.nz * off * side;
      const y = lerpNum(r.startY ?? 0, r.endY ?? 0, t);
      partBase = y;
      part(bakedBox(0.08, 1.15, 0.08, x, y + 0.58, z, yaw, "#475569"));
      part(bakedBox(0.34, 0.06, 0.1, x - r.nx * 0.13 * side, y + 1.16, z - r.nz * 0.13 * side, yaw + Math.PI / 2, "#334155"));
      // Lamps light one by one from the road's start, as the road is laid.
      lampSpots.push({ x: x - r.nx * 0.26 * side, y: y + 1.1, z: z - r.nz * 0.26 * side, slot: partSlot, at: 0.35 + 0.6 * t });
    }
  });

  // Lamps along the edge of every district square.
  for (const d of districts) {
    const hw = d.padWidth * 0.5 - 0.3;
    const hd = d.padDepth * 0.5 - 0.3;
    const y = d.elevation ?? 0.08;
    partSlot = slots.district.get(d.id);
    partBase = y;
    const per = 2 * (hw + hd);
    const n = Math.max(4, Math.round(per * 2 / 6.5));
    for (let i = 0; i < n; i += 1) {
      let u = ((i + 0.5) / n) * per * 2;
      let x;
      let z;
      if (u < 2 * hw) [x, z] = [d.x - hw + u, d.z + hd];
      else if ((u -= 2 * hw) < 2 * hd) [x, z] = [d.x + hw, d.z + hd - u];
      else if ((u -= 2 * hd) < 2 * hw) [x, z] = [d.x + hw - u, d.z - hd];
      else [x, z] = [d.x - hw, d.z - hd + (u - 2 * hw)];
      part(bakedBox(0.08, 1.15, 0.08, x, y + 0.58, z, 0, "#475569"));
      lampSpots.push({ x, y: y + 1.17, z, slot: partSlot, at: 0.35 + 0.6 * (i / n) });
    }
  }

  // Elevated railway around the city; trains run between related districts.
  const districtOf = new Map(placements.map((p) => [p.node.repoName, p.districtId]));
  let edges = [];
  try {
    edges = relations ? relations.edges(3) : [];
  } catch {
    edges = [];
  }
  const ring = ringRail(districts, 4.5, ringSegments);
  const lines = railLines(ring, districts, edges, districtOf, budget.trains);
  if (ring && lines.length) {
    for (let i = 0; i < ring.points.length - 1; i += 1) {
      const a = ring.points[i];
      const b = ring.points[i + 1];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const mx = (a.x + b.x) / 2;
      const mz = (a.z + b.z) / 2;
      const nx = Math.cos(yaw);
      const nz = -Math.sin(yaw);
      // Deck and rails drop into place; pillars grow up from the ground.
      partSlot = slots.ring[i];
      partBase = RAIL_Y - 0.6;
      part(bakedBox(0.95, 0.22, len + 0.12, mx, RAIL_Y - 0.11, mz, yaw, "#94a3b8"));
      for (const off of [-0.26, 0.26]) {
        part(bakedBox(0.06, 0.06, len + 0.12, mx + nx * off, RAIL_Y + 0.03, mz + nz * off, yaw, "#475569"));
      }
      partBase = 0;
      if (i % 2 === 0) part(bakedBox(0.24, RAIL_Y - 0.2, 0.24, a.x, (RAIL_Y - 0.2) / 2, a.z, yaw, "#cbd5e1"));
    }
    // A station where each district meets the line.
    const stops = new Map();
    for (const line of lines) {
      stops.set(line.fromId, line.start);
      stops.set(line.toId, line.end);
    }
    for (const [stopId, s0] of stops) {
      const at = ringAt(ring, s0);
      partSlot = slots.station.get(stopId) ?? 0;
      partBase = 0;
      const ox = at.x - ring.cx;
      const oz = at.z - ring.cz;
      const ol = Math.hypot(ox, oz) || 1;
      const x = at.x + (ox / ol) * 0.95;
      const z = at.z + (oz / ol) * 0.95;
      part(bakedBox(1.1, 0.16, 2.6, x, RAIL_Y - 0.08, z, at.yaw, "#e2e8f0"));
      part(bakedBox(1.3, 0.08, 2.4, x, RAIL_Y + 1.05, z, at.yaw, "#ef4444"));
      part(bakedBox(0.08, 1.0, 0.08, x + (ox / ol) * 0.45, RAIL_Y + 0.5, z + (oz / ol) * 0.45, at.yaw, "#64748b"));
      part(bakedBox(0.3, RAIL_Y - 0.2, 0.3, x, (RAIL_Y - 0.2) / 2, z, at.yaw, "#cbd5e1"));
      lampSpots.push({ x, y: RAIL_Y + 0.97, z, slot: partSlot });
    }
  }
  const staticGeo = staticParts.length ? mergeGeometries(staticParts) : null;
  for (const g of staticParts) g.dispose();
  // Follows growth slots like the city's roads, so it shares their shader.
  const staticMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1, flatShading: true });
  grow.patch(staticMat);
  let staticMesh = null;
  if (staticGeo) {
    staticMesh = new THREE.Mesh(staticGeo, staticMat);
    staticMesh.name = "zoning-rails-lamps";
    group.add(staticMesh);
  }

  // ---------- Moving things share one box mesh ----------
  const trainCars = lines.map(() => 3);
  const busIdx = busRoutes(roads, budget.buses);
  const boxCount =
    trainCars.reduce((a, b) => a + b, 0) + busIdx.length + MAX_BOATS * 2;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  // Every instanced mesh here uses the same shader as the cars (instanced, per-instance colour).
  const boxMat = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.12 });
  const boxes = instanced(boxGeo, boxMat, boxCount, "zoning-life-movers");
  group.add(boxes);

  // Lights: lamp heads, station lamps, train and bus window bands, village windows, boat lamps.
  const lightCount = lampSpots.length + trainCars.reduce((a, b) => a + b, 0) + busIdx.length + MAX_WINDOWS + MAX_BOATS;
  const lightMat = new THREE.MeshStandardMaterial({ color: "#ffffff", emissive: "#ffd48a", emissiveIntensity: 0, roughness: 0.5 });
  const lightMesh = instanced(boxGeo, lightMat, lightCount, "zoning-life-lights");
  group.add(lightMesh);

  let bi = 0;
  let li = 0;
  const lampStart = li;
  let litLamps = 0;
  // A lamp lights once its post has grown most of the way.
  const placeLamps = () => {
    litLamps = 0;
    lampSpots.forEach((s, k) => {
      const g = s.slot ? grow.current(s.slot) : { visible: true, scale: 1 };
      if (!g.visible || g.scale < (s.at ?? 0.6)) {
        hide(lightMesh, lampStart + k);
        return;
      }
      litLamps += 1;
      put(lightMesh, lampStart + k, s.x, s.y, s.z, 0.17, 0.09, 0.17);
    });
  };
  lampSpots.forEach((s, k) => lightMesh.setColorAt(lampStart + k, C.set("#ffd98a")));
  placeLamps();
  li += lampSpots.length;

  const trains = lines.map((line, k) => {
    const cars = [];
    const bands = [];
    for (let c = 0; c < trainCars[k]; c += 1) {
      cars.push(bi);
      boxes.setColorAt(bi, C.set(c === 0 ? "#dc2626" : "#f1f5f9"));
      bi += 1;
      bands.push(li);
      lightMesh.setColorAt(li, C.set("#fff1c2"));
      li += 1;
    }
    return { line, cars, bands, offset: hash2(k, 7, seed) * 40, passes: 0, lastMoving: false, open: true, shown: cars.length };
  });

  const buses = busIdx.map((ri, k) => {
    const id = bi;
    boxes.setColorAt(bi, C.set(k % 2 ? "#f59e0b" : "#0ea5e9"));
    bi += 1;
    const band = li;
    lightMesh.setColorAt(li, C.set("#fff1c2"));
    li += 1;
    return { road: roads[ri], roadIndex: ri, id, band, t: rnd(), dir: rnd() < 0.5 ? 1 : -1, wait: 0, shown: true };
  });

  const boatStart = bi;
  bi += MAX_BOATS * 2;
  const boatLightStart = li;
  li += MAX_BOATS;
  // People on village squares are human figures (people/), not boxes.
  const villagers = createVillagers(MAX_VILLAGE_WALKERS);
  group.add(villagers.mesh);
  const windowStart = li;
  li += MAX_WINDOWS;
  for (let i = 0; i < MAX_WINDOWS; i += 1) lightMesh.setColorAt(windowStart + i, C.set(i % 5 === 0 ? "#ffe9b0" : "#ffc96b"));
  for (let i = 0; i < MAX_BOATS; i += 1) lightMesh.setColorAt(boatLightStart + i, C.set("#fff4d6"));

  // ---------- Birds ----------
  const birdGeo = new THREE.BufferGeometry();
  birdGeo.setAttribute(
    "position",
    // Both faces of each wing, so the shared one-sided shader shows them from below too.
    new THREE.BufferAttribute(
      new Float32Array([
        0, 0, 0.18, -0.5, 0.2, -0.12, 0, 0, -0.1,
        0, 0, 0.18, 0, 0, -0.1, 0.5, 0.2, -0.12,
        0, 0, 0.18, 0, 0, -0.1, -0.5, 0.2, -0.12,
        0, 0, 0.18, 0.5, 0.2, -0.12, 0, 0, -0.1,
      ]),
      3,
    ),
  );
  birdGeo.computeVertexNormals();
  const birdMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const birds = instanced(birdGeo, birdMat, MAX_FLOCKS * BIRDS_PER_FLOCK, "zoning-life-birds");
  for (let i = 0; i < birds.count; i += 1) birds.setColorAt(i, C.set("#334155"));
  group.add(birds);

  // ---------- Smoke ----------
  const puffGeo = new THREE.IcosahedronGeometry(1, 0);
  const smokeMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const smoke = instanced(puffGeo, smokeMat, MAX_CHIMNEYS * PUFFS, "zoning-life-smoke");
  for (let i = 0; i < smoke.count; i += 1) smoke.setColorAt(i, C.set(i % 3 ? "#e5e7eb" : "#f3f4f6"));
  group.add(smoke);

  // ---------- Fireworks ----------
  const sparkMat = new THREE.MeshStandardMaterial({ emissive: "#ffffff", emissiveIntensity: 0.55, roughness: 0.4 });
  const sparks = instanced(boxGeo, sparkMat, MAX_SPARKS, "zoning-life-fireworks");
  sparks.visible = false;
  group.add(sparks);
  const SPARK_COLORS = ["#f43f5e", "#f59e0b", "#22d3ee", "#a3e635", "#e879f9", "#fde047"];
  let bursts = [];
  const colorSparks = () => {
    let i = 0;
    for (const b of bursts) {
      C.set(b.color);
      for (let k = 0; k < b.n && i < MAX_SPARKS; k += 1, i += 1) sparks.setColorAt(i, C);
    }
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
  };
  const placementOf = new Map(placements.map((p) => [p.node.repoName, p]));

  // ---------- Land survey (spread over frames): water for boats, forest for birds ----------
  const scan = { i: 0, cells: [], water: [], forest: [], done: false };
  {
    const n = Math.floor(SCAN_RADIUS / SCAN_STEP);
    for (let gx = -n; gx <= n; gx += 1) {
      for (let gz = -n; gz <= n; gz += 1) {
        const x = gx * SCAN_STEP;
        const z = gz * SCAN_STEP;
        const r = Math.hypot(x, z);
        if (r < terrainHalf + 12 || r > SCAN_RADIUS) continue;
        scan.cells.push([x, z]);
      }
    }
  }
  const boats = [];
  const flocks = [];
  const finishScan = () => {
    scan.done = true;
    const pick = (list, count, minGap, key) => {
      const ranked = list
        .map((p) => ({ ...p, h: hash2(Math.round(p.x), Math.round(p.z), seed ^ key) }))
        .sort((a, b) => a.h - b.h);
      const out = [];
      for (const p of ranked) {
        if (out.length >= count) break;
        if (out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < minGap)) continue;
        out.push(p);
      }
      return out;
    };
    // Nearer water first so boats are seen from the city.
    const nearWater = scan.water.filter((w) => Math.hypot(w.x, w.z) < 150);
    for (const w of pick(nearWater.length >= 4 ? nearWater : scan.water, budget.boats, 18, 0xb0a7)) {
      const kind = w.river ? "barge" : w.sea ? "ship" : "sail";
      boats.push({ x: w.x, z: w.z, heading: hash2(Math.round(w.x), 3, seed) * Math.PI * 2, kind, check: 0, speed: kind === "ship" ? 1.6 : kind === "barge" ? 1.1 : 0.9 });
    }
    boats.forEach((b, k) => {
      boxes.setColorAt(boatStart + k * 2, C.set(b.kind === "barge" ? "#7c4a2d" : b.kind === "ship" ? "#1e3a8a" : "#f8fafc"));
      boxes.setColorAt(boatStart + k * 2 + 1, C.set(b.kind === "sail" ? "#fefce8" : "#e2e8f0"));
    });
    for (const f of pick(scan.forest, budget.flocks, 45, 0xb12d)) {
      flocks.push({ x: f.x, z: f.z, y: field.heightAt(f.x, f.z) + 9 + hash2(Math.round(f.x), 5, seed) * 5, r: 6 + hash2(Math.round(f.z), 9, seed) * 6, a: hash2(Math.round(f.x), Math.round(f.z), seed) * 6.28, speed: 0.22 + hash2(2, Math.round(f.x), seed) * 0.15 });
    }
    if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;
  };
  const scanStep = (budget) => {
    const end = Math.min(scan.cells.length, scan.i + budget);
    for (; scan.i < end; scan.i += 1) {
      const [x, z] = scan.cells[scan.i];
      const s = field.sample(x, z);
      if (s.height < WATER_LEVEL - 0.6) scan.water.push({ x, z, river: s.river > 0.6, sea: s.coast > 0 });
      else if (pickBiome(s) === "forest" && Math.hypot(x, z) > terrainHalf + 30) scan.forest.push({ x, z });
    }
    if (scan.i >= scan.cells.length) finishScan();
  };

  const deepWater = (x, z) => field.sample(x, z).height < WATER_LEVEL - 0.35;

  // ---------- Villages near the view: window lights, chimneys, people on the square ----------
  let villageKey = null;
  let villageLights = [];
  let chimneys = [];
  let squareWalkers = [];
  const refreshVillages = (cx, cz) => {
    const key = `${Math.round(cx / 60)},${Math.round(cz / 60)}`;
    if (key === villageKey) return;
    villageKey = key;
    villageLights = [];
    chimneys = [];
    squareWalkers = [];
    const vr = Math.ceil(FAR / VILLAGE_CELL) + 1;
    const vcx = Math.floor(cx / VILLAGE_CELL);
    const vcz = Math.floor(cz / VILLAGE_CELL);
    const found = [];
    for (let vx = vcx - vr; vx <= vcx + vr; vx += 1) {
      for (let vz = vcz - vr; vz <= vcz + vr; vz += 1) {
        const v = field.villagesInCell(vx, vz);
        if (v && Math.hypot(v.x - cx, v.z - cz) < FAR) found.push(v);
      }
    }
    found.sort((a, b) => Math.hypot(a.x - cx, a.z - cz) - Math.hypot(b.x - cx, b.z - cz));
    const cityHalf = field.cityHalf ?? terrainHalf;
    for (const v of found) {
      const houses = villageHouses(field, v);
      const start = villageStart(v, cityHalf);
      const r2 = seededRandom(v.seed ^ 0x5eed);
      for (const h of houses) {
        const t = houseThreshold(v, h, cityHalf);
        const y = field.heightAt(h.x, h.z) - 0.25;
        const cos = Math.cos(h.yaw);
        const sin = Math.sin(h.yaw);
        const local = (lx, lz) => ({ x: h.x + lx * cos + lz * sin, z: h.z - lx * sin + lz * cos });
        const wins = h.church ? [[0, h.d * 0.5 + 0.03, 0.5]] : [[h.w * 0.2, h.d * 0.5 + 0.03, 0.55], [-h.w * 0.22, -h.d * 0.5 - 0.03, 0.5], [h.w * 0.5 + 0.03, 0, 0.6]];
        for (const [lx, lz, f] of wins) {
          if (villageLights.length >= MAX_WINDOWS) break;
          if (r2() < 0.22) continue;
          const p = local(lx, lz);
          villageLights.push({ x: p.x, y: y + (h.h + 0.25) * f, z: p.z, yaw: h.yaw, t });
        }
        if (!h.church && chimneys.length < MAX_CHIMNEYS && r2() < 0.45) {
          const p = local(h.w * 0.28, 0);
          chimneys.push({ x: p.x, y: y + h.h + 0.25 + h.roofH * 0.8, z: p.z, phase: r2(), drift: 0.6 + r2() * 0.6, t });
        }
      }
      const people = 2 + Math.floor(r2() * 3);
      for (let k = 0; k < people && squareWalkers.length < MAX_VILLAGE_WALKERS; k += 1) {
        squareWalkers.push({ x: v.x, z: v.z, r: 3.2 + r2() * 4, a: r2() * 6.28, speed: (0.12 + r2() * 0.12) * (r2() < 0.5 ? 1 : -1), stride: r2() * 6.28, t: start });
        villagers.paint(squareWalkers.length - 1, r2);
      }
    }
    villagers.use(squareWalkers.length);
    windowsShown = null;
  };
  let windowsShown = null;

  // What the year shown has built (applyInfra); today everything.
  const shown = { boats: MAX_BOATS, flocks: MAX_FLOCKS, smoke: MAX_CHIMNEYS };
  let landGrowth = 1;
  let landTarget = 1;
  let lampsDirty = false;
  // Ring track pieces open in order; ringStep counts pieces owed this frame.
  const ringOpen = slots.ring.map(() => true);
  let ringQueue = [];
  let ringStep = 0;

  // ---------- Per frame ----------
  const placeTrains = () => {
    for (const tr of trains) {
      const { line } = tr;
      if (!tr.open) {
        tr.cars.forEach((id) => hide(boxes, id));
        tr.bands.forEach((id) => hide(lightMesh, id));
        continue;
      }
      const at = trainAt(line, clock + tr.offset);
      if (!at.moving && tr.lastMoving) tr.passes += 1;
      tr.lastMoving = at.moving;
      // Longer trains as the link between the two districts grows.
      const n = Math.max(1, Math.min(tr.cars.length, tr.shown));
      for (let c = n; c < tr.cars.length; c += 1) {
        hide(boxes, tr.cars[c]);
        hide(lightMesh, tr.bands[c]);
      }
      // The middle car stops at the station; the others trail behind on the oval.
      const mid = line.start + line.dir * at.u * line.length;
      for (let c = 0; c < n; c += 1) {
        const s0 = mid - (c - (n - 1) / 2) * (CAR_LEN + CAR_GAP) * line.dir * at.dir;
        const p = ringAt(ring, s0);
        put(boxes, tr.cars[c], p.x, RAIL_Y + 0.33, p.z, 0.66, 0.5, CAR_LEN, p.yaw);
        put(lightMesh, tr.bands[c], p.x, RAIL_Y + 0.42, p.z, 0.68, 0.12, CAR_LEN * 0.82, p.yaw);
      }
    }
  };

  const placeBuses = (dt) => {
    for (const b of buses) {
      const r = b.road;
      if (!b.shown) {
        hide(boxes, b.id);
        hide(lightMesh, b.band);
        continue;
      }
      if (b.wait > 0) b.wait -= dt;
      else {
        b.t += (b.dir * 1.3 * dt) / Math.max(2, r.length);
        if (b.t > 0.94 || b.t < 0.06) {
          b.t = Math.min(0.94, Math.max(0.06, b.t));
          b.dir *= -1;
          b.wait = 2.5;
        }
      }
      const lane = b.dir * 0.5;
      const x = r.startX + (r.endX - r.startX) * b.t + r.nx * lane;
      const z = r.startZ + (r.endZ - r.startZ) * b.t + r.nz * lane;
      const y = lerpNum(r.startY ?? 0, r.endY ?? 0, b.t) + 0.075;
      const yaw = Math.atan2(r.dirX * b.dir, r.dirZ * b.dir);
      put(boxes, b.id, x, y + 0.38, z, 0.62, 0.56, 1.7, yaw);
      put(lightMesh, b.band, x, y + 0.5, z, 0.64, 0.14, 1.45, yaw);
    }
  };

  const placeBoats = (dt, cx, cz) => {
    for (let k = 0; k < MAX_BOATS; k += 1) {
      const b = k < shown.boats ? boats[k] : null;
      if (!b || Math.hypot(b.x - cx, b.z - cz) > FAR) {
        hide(boxes, boatStart + k * 2);
        hide(boxes, boatStart + k * 2 + 1);
        hide(lightMesh, boatLightStart + k);
        continue;
      }
      if (dt > 0) {
        b.check -= dt;
        if (b.check <= 0) {
          b.check = 0.6;
          const ahead = 4;
          if (!deepWater(b.x + Math.sin(b.heading) * ahead, b.z + Math.cos(b.heading) * ahead)) {
            let turned = false;
            for (const d of [0.6, -0.6, 1.2, -1.2, 2.0, -2.0]) {
              const h = b.heading + d;
              if (deepWater(b.x + Math.sin(h) * ahead, b.z + Math.cos(h) * ahead)) {
                b.heading = h;
                turned = true;
                break;
              }
            }
            if (!turned) b.heading += Math.PI;
          }
        }
        b.x += Math.sin(b.heading) * b.speed * dt;
        b.z += Math.cos(b.heading) * b.speed * dt;
      }
      const bob = Math.sin(clock * 1.6 + k) * 0.04;
      const y = WATER_LEVEL + 0.12 + bob;
      const len = b.kind === "ship" ? 3.4 : b.kind === "barge" ? 2.8 : 1.6;
      const wide = b.kind === "ship" ? 1.1 : b.kind === "barge" ? 0.95 : 0.6;
      put(boxes, boatStart + k * 2, b.x, y + 0.14, b.z, wide, 0.3, len, b.heading, Math.sin(clock * 1.1 + k) * 0.03);
      if (b.kind === "sail") {
        put(boxes, boatStart + k * 2 + 1, b.x, y + 0.95, b.z, 0.05, 1.4, 0.9, b.heading);
      } else {
        const back = -len * 0.22;
        put(boxes, boatStart + k * 2 + 1, b.x + Math.sin(b.heading) * back, y + 0.48, b.z + Math.cos(b.heading) * back, wide * 0.7, 0.42, len * 0.3, b.heading);
      }
      put(lightMesh, boatLightStart + k, b.x, y + (b.kind === "sail" ? 1.7 : 0.78), b.z, 0.12, 0.12, 0.12);
    }
  };

  const placeBirds = (cx, cz) => {
    let i = 0;
    for (let f = 0; f < MAX_FLOCKS; f += 1) {
      const fl = f < shown.flocks ? flocks[f] : null;
      for (let k = 0; k < BIRDS_PER_FLOCK; k += 1, i += 1) {
        if (!fl || Math.hypot(fl.x - cx, fl.z - cz) > FAR) {
          hide(birds, i);
          continue;
        }
        const a = fl.a + clock * fl.speed + k * 0.16;
        const rr = fl.r + Math.sin(k * 1.7) * 1.4;
        const x = fl.x + Math.cos(a) * rr;
        const z = fl.z + Math.sin(a) * rr;
        const y = fl.y + Math.sin(clock * 0.7 + k) * 0.6 + (k % 3) * 0.4;
        const flap = Math.sin(clock * 9 + k * 1.3);
        put(birds, i, x, y, z, 1.7, flap * 1.7, 1.7, a + Math.PI);
      }
    }
  };

  const placeSmoke = (cx, cz) => {
    let i = 0;
    for (let c = 0; c < MAX_CHIMNEYS; c += 1) {
      const ch = c < shown.smoke && builtBy(chimneys[c]?.t, landGrowth) ? chimneys[c] : null;
      for (let p = 0; p < PUFFS; p += 1, i += 1) {
        if (!ch || Math.hypot(ch.x - cx, ch.z - cz) > FAR) {
          hide(smoke, i);
          continue;
        }
        const age = (clock * 0.22 + ch.phase + p / PUFFS) % 1;
        const fade = age > 0.7 ? 1 - (age - 0.7) / 0.3 : 1;
        const s = (0.28 + age * 0.85) * fade;
        put(smoke, i, ch.x + age * ch.drift * 2.2, ch.y + age * 4.2, ch.z + age * ch.drift * 0.6, s, s * 0.85, s, age * 2);
      }
    }
  };

  const placeVillageLights = () => {
    const show = night > 0.3;
    if (show === windowsShown) return;
    windowsShown = show;
    for (let k = 0; k < MAX_WINDOWS; k += 1) {
      const w = villageLights[k];
      if (!w || !show || !builtBy(w.t, landGrowth)) hide(lightMesh, windowStart + k);
      else put(lightMesh, windowStart + k, w.x, w.y, w.z, 0.46, 0.38, 0.46, w.yaw);
    }
  };

  const placeWalkers = (dt) => {
    for (let k = 0; k < MAX_VILLAGE_WALKERS; k += 1) {
      const w = squareWalkers[k];
      if (!w || !builtBy(w.t, landGrowth)) {
        villagers.hide(k);
        continue;
      }
      // A person's pace (about 0.3 to 0.6 units a second) and steps to match.
      const pace = Math.abs(w.speed) * 2.4;
      if (dt > 0) {
        w.a += (Math.sign(w.speed) * pace * dt) / w.r;
        w.stride += (pace / 0.2) * Math.PI * dt;
      }
      const x = w.x + Math.cos(w.a) * w.r;
      const z = w.z + Math.sin(w.a) * w.r;
      villagers.place(k, x, field.heightAt(x, z), z, circleHeading(w.a, w.speed < 0), w.stride);
    }
    villagers.commit();
  };

  const placeSparks = (dt) => {
    if (!bursts.length) {
      sparks.visible = false;
      return;
    }
    sparks.visible = true;
    let i = 0;
    const next = [];
    for (const b of bursts) {
      b.t += dt;
      const t = b.t - b.delay;
      if (t > 2.6) continue;
      next.push(b);
      for (let k = 0; k < b.n; k += 1, i += 1) {
        if (i >= MAX_SPARKS) break;
        if (t < 0) {
          hide(sparks, i);
          continue;
        }
        if (t < 0.8) {
          // Rocket rising from the roof.
          const k0 = k === 0 ? 1 : 0;
          const y = b.y0 + (b.y1 - b.y0) * (t / 0.8);
          if (k0) put(sparks, i, b.x, y, b.z, 0.16, 0.42, 0.16);
          else hide(sparks, i);
          continue;
        }
        const u = t - 0.8;
        const dir = b.dirs[k];
        const sp = 3.2 * (1 - Math.exp(-u * 2.4));
        const s = 0.24 * Math.max(0, 1 - u / 1.8);
        put(sparks, i, b.x + dir.x * sp, b.y1 + dir.y * sp - u * u * 0.7, b.z + dir.z * sp, s, s, s);
      }
    }
    for (; i < MAX_SPARKS; i += 1) hide(sparks, i);
    const changed = next.length !== bursts.length;
    bursts = next;
    if (changed) colorSparks();
    sparks.instanceMatrix.needsUpdate = true;
  };

  let started = false;
  const update = (dt, center) => {
    const cx = center?.x ?? 0;
    const cz = center?.z ?? 0;
    if (dt > 0) {
      clock += dt;
      phase += dt / DAY_SECONDS;
    }
    if (ringQueue.length) {
      ringStep = ringStep === Infinity || !(dt > 0) ? Infinity : ringStep + dt * RING_PIECES_PER_SECOND;
      while (ringQueue.length && ringStep >= 1) {
        const i = ringQueue.shift();
        ringOpen[i] = true;
        grow.setTarget(slots.ring[i], 1, 1, true);
        ringStep -= 1;
      }
      if (!ringQueue.length) ringStep = 0;
    }
    if (grow.step(dt > 0 ? dt : 0, 3.2)) lampsDirty = true;
    if (lampsDirty) {
      lampsDirty = false;
      placeLamps();
    }
    const nextGrowth = easeToward(landGrowth, landTarget, dt);
    if (Math.abs(nextGrowth - landGrowth) > 0 && Math.floor(nextGrowth * 100) !== Math.floor(landGrowth * 100)) windowsShown = null;
    landGrowth = nextGrowth;
    applySky();
    if (!scan.done) scanStep(started ? 900 : 0);
    started = true;
    refreshVillages(cx, cz);
    placeTrains();
    placeBuses(dt > 0 ? dt : 0);
    placeBoats(dt, cx, cz);
    placeWalkers(dt);
    placeVillageLights();
    placeBirds(cx, cz);
    placeSmoke(cx, cz);
    placeSparks(dt > 0 ? dt : 0);
    // Lamps glow at night, look like plain fittings by day.
    const g = Math.min(1, Math.max(0, (night - 0.18) / 0.5));
    lightMat.emissiveIntensity = 1.35 * g;
    boxes.instanceMatrix.needsUpdate = true;
    lightMesh.instanceMatrix.needsUpdate = true;
    birds.instanceMatrix.needsUpdate = true;
    smoke.instanceMatrix.needsUpdate = true;
    if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
  };

  /**
   * Fireworks over the buildings of repos started in the year Play reached.
   */
  const onYear = (prev, next) => {
    if (!shouldCelebrate(prev, next, reducedMotion())) return [];
    const names = newReposIn(timeline, next, 8, prev).filter((n) => placementOf.has(n));
    names.forEach((name, k) => {
      const p = placementOf.get(name);
      const r = seededRandom((hash2(Math.round(next * 12), k, seed) * 4294967296) >>> 0);
      const n = 24 + Math.floor(r() * 3);
      const dirs = [];
      for (let j = 0; j < n; j += 1) {
        const a = r() * Math.PI * 2;
        const y = r() * 2 - 1;
        const s = Math.sqrt(1 - y * y);
        dirs.push({ x: Math.cos(a) * s, y, z: Math.sin(a) * s });
      }
      const color = SPARK_COLORS[Math.floor(r() * SPARK_COLORS.length)];
      const top = p.y + p.height;
      bursts.push({ x: p.x, z: p.z, y0: top, y1: top + 3 + r() * 1.5, n, dirs, t: 0, delay: k * 0.28, color });
    });
    // Keep only the newest bursts when years go by quickly.
    const cap = Math.floor(MAX_SPARKS / 26);
    if (bursts.length > cap) bursts = bursts.slice(bursts.length - cap);
    colorSparks();
    return names;
  };

  /**
   * Follow the year: rails, stations, lamps, trains, buses, boats, birds and
   * village smoke appear as the city that needs them is built.
   *
   * Parameters
   * ----------
   * infra
   *     infraForYear() result.
   * options
   *     { snap }: jump straight there (first frame, scrubbing back).
   */
  const applyInfra = (infra, { snap = false, settle = false } = {}) => {
    if (!infra) return;
    if (settle) grow.settle?.();
    roads.forEach((_, i) => grow.setTarget(slots.road[i], 1, 1, infra.routes?.[i] ?? true));
    for (const d of districts) grow.setTarget(slots.district.get(d.id), 1, 1, infra.districts?.get(d.id)?.exists ?? true);
    const open = railSegmentsOpen(ring, lines, infra.lines ?? []);
    // New track is laid piece by piece from the end of what stands; closing goes at once.
    ringQueue = ringQueue.filter((i) => open[i]);
    const fresh = [];
    slots.ring.forEach((slot, i) => {
      if (!open[i]) {
        ringOpen[i] = false;
        grow.setTarget(slot, 1, 1, false);
      } else if (!ringOpen[i] && !ringQueue.includes(i)) fresh.push(i);
    });
    if (snap) {
      for (const i of [...ringQueue, ...fresh]) {
        ringOpen[i] = true;
        grow.setTarget(slots.ring[i], 1, 1, true);
      }
      ringQueue = [];
    } else {
      ringQueue.push(...layOrder(fresh, slots.ring.length));
      if (settle) ringStep = Infinity;
    }
    for (const d of districts) grow.setTarget(slots.station.get(d.id), 1, 1, Boolean(infra.stations?.has(d.id)));
    trains.forEach((tr, k) => {
      tr.open = Boolean(infra.lines?.[k]?.open);
      tr.shown = infra.lines?.[k]?.cars ?? tr.cars.length;
    });
    buses.forEach((b, k) => {
      b.shown = k < (infra.buses ?? buses.length) && (infra.routes?.[b.roadIndex] ?? true);
    });
    shown.boats = infra.boats ?? MAX_BOATS;
    shown.flocks = infra.flocks ?? MAX_FLOCKS;
    shown.smoke = infra.smoke ?? MAX_CHIMNEYS;
    landTarget = infra.growth ?? 1;
    if (snap) {
      grow.snap();
      landGrowth = landTarget;
    }
    lampsDirty = true;
    windowsShown = null;
  };

  const setTheme = (isDark) => {
    dark = Boolean(isDark);
    phase = startPhase(dark);
    applySky();
    windowsShown = null;
  };

  if (lightMesh.instanceColor) lightMesh.instanceColor.needsUpdate = true;
  if (boxes.instanceColor) boxes.instanceColor.needsUpdate = true;

  return {
    group,
    setTheme,
    update,
    onYear,
    applyInfra,
    railLines: () => lines.map((l) => ({ fromId: l.fromId, toId: l.toId })),
    night: () => night,
    phase: () => phase,
    stats: () => ({
      railLines: lines.length,
      trains: trains.length,
      trainPasses: trains.reduce((a, t) => a + t.passes, 0),
      buses: buses.length,
      boats: boats.length,
      flocks: flocks.length,
      chimneys: chimneys.length,
      villageWindows: villageLights.length,
      lamps: lampSpots.length,
      litLamps,
      trainsRunning: trains.filter((t) => t.open).length,
      busesRunning: buses.filter((b) => b.shown).length,
      boatsShown: Math.min(boats.length, shown.boats),
      railSegments: slots.ring.filter((slot) => grow.current(slot).visible).length,
      landGrowth: +landGrowth.toFixed(3),
      fireworks: bursts.length,
      night: +night.toFixed(3),
    }),
    dispose: (release = (m) => m.dispose()) => {
      scene.remove(group);
      staticGeo?.dispose();
      release(staticMat);
      grow.dispose(release);
      boxGeo.dispose();
      release(boxMat);
      release(lightMat);
      birdGeo.dispose();
      release(birdMat);
      puffGeo.dispose();
      release(smokeMat);
      release(sparkMat);
      for (const m of [boxes, lightMesh, birds, smoke, sparks]) m.dispose();
      // The figure material is left for the next mount so its shader is reused.
      villagers.mesh.geometry.dispose();
      villagers.mesh.dispose();
      for (const w of windowMats) {
        w.mat.emissive.copy(w.day);
      }
    },
  };
}

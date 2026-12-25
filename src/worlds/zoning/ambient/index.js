/**
 * Ambient life around the Zoning city: flocks sweeping across the view, gulls
 * over the river and coast, ducks and a heron on the water, hot-air balloons,
 * a plane or glider now and then, kites over fields, butterflies by day and
 * fireflies by night near the districts, sheep and deer far out, and fish
 * leaping in the river.
 *
 * Two draw calls at most: one BatchedMesh for every creature (vertex colours,
 * one shared material) and the fireflies, which reuse the fireworks' shader.
 */
import * as THREE from "three";
import { WATER_LEVEL, hash2, pickBiome } from "../land/field.js";
import { tierForCount } from "../scale/tier.js";
import { buildAmbientShapes } from "./shapes.js";
import {
  activityShare,
  ambientBudget,
  awakeAt,
  fireflyGlow,
  fishJump,
  flockMember,
  flockPass,
  pickSpots,
  planePass,
  shareByWeight,
} from "./plan.js";

const FAR = 170;
const SCAN_RADIUS = 165;
const SCAN_STEP = 7;
const SCAN_PER_FRAME = 320;
const RESCAN_DISTANCE = 140;
const FLOCK_REACH = 78;
const PLANE_REACH = 140;

const M = new THREE.Matrix4();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();
const S = new THREE.Vector3();
const E = new THREE.Euler();
const V = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * Build the ambient layer of a mounted Zoning city.
 *
 * Parameters
 * ----------
 * options
 *     { scene, field, layout, seed, night: () => 0..1, reducedMotion: () => boolean }.
 *
 * Returns
 * -------
 * ambient
 *     { group, update(dt, center), stats(), dispose() }.
 */
export function createAmbient(options) {
  const { scene, field, layout } = options;
  const seed = (options.seed ?? 1) >>> 0;
  const nightOf = options.night ?? (() => 0);
  const reducedMotion = options.reducedMotion ?? (() => false);
  const placements = layout.nodePlacements ?? [];
  const districts = layout.districts ?? [];
  const terrainHalf = layout.terrainHalf ?? 30;
  const budget = ambientBudget(placements.length, activityShare(placements.map((p) => p.node)));
  const small = ["hamlet", "village"].includes(tierForCount(placements.length).id);

  const group = new THREE.Group();
  group.name = "zoning-ambient";
  scene.add(group);

  // ---------- One batch for every creature ----------
  const shapes = buildAmbientShapes();
  const count = {
    bird: budget.flocks * budget.birdsPerFlock,
    gull: budget.gulls,
    duck: budget.ducks,
    heron: budget.herons,
    balloon: budget.balloons,
    plane: budget.planes,
    kite: budget.kites,
    butterfly: budget.butterflies,
    sheep: budget.sheep,
    deer: budget.deer,
    fish: budget.fish,
  };
  const maxInstances = Object.values(count).reduce((a, b) => a + b, 0) + count.kite;
  const maxVerts = Object.values(shapes).reduce((a, g) => a + g.getAttribute("position").count, 0);
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  const batch = new THREE.BatchedMesh(maxInstances, maxVerts, 0, material);
  batch.name = "zoning-ambient";
  batch.castShadow = false;
  batch.receiveShadow = false;
  batch.sortObjects = false;
  // Instances move every frame: cull each one, never the batch as a whole.
  batch.frustumCulled = false;
  group.add(batch);
  const geo = {};
  for (const [name, g] of Object.entries(shapes)) {
    geo[name] = batch.addGeometry(g);
    g.dispose();
  }
  const add = (name) => {
    const id = batch.addInstance(geo[name]);
    batch.setMatrixAt(id, ZERO);
    batch.setVisibleAt(id, false);
    return id;
  };
  const many = (n, name) => Array.from({ length: n }, (_, i) => add(typeof name === "function" ? name(i) : name));

  const ids = {
    bird: many(count.bird, "bird"),
    gull: many(count.gull, "gull"),
    duck: many(count.duck, "duck"),
    heron: many(count.heron, "heron"),
    balloon: many(count.balloon, (i) => (i % 2 ? "balloonB" : "balloonA")),
    plane: many(count.plane, small ? "glider" : "plane"),
    kite: many(count.kite, (i) => (i % 2 ? "kiteB" : "kiteA")),
    string: many(count.kite, "string"),
    butterfly: many(count.butterfly, (i) => ["butterflyA", "butterflyB", "butterflyC"][i % 3]),
    sheep: many(count.sheep, "sheep"),
    deer: many(count.deer, "deer"),
    fish: many(count.fish, "fish"),
  };
  const shownNow = {};

  const put = (id, x, y, z, sx, sy, sz, yaw = 0, pitch = 0, roll = 0) => {
    E.set(pitch, yaw, roll, "YXZ");
    Q.setFromEuler(E);
    batch.setMatrixAt(id, M.compose(P.set(x, y, z), Q, S.set(sx, sy, sz)));
    batch.setVisibleAt(id, true);
  };
  const hide = (id) => batch.setVisibleAt(id, false);

  // ---------- Fireflies: the fireworks' instanced shader, glowing yellow-green ----------
  const fireGeo = new THREE.OctahedronGeometry(0.1, 0);
  const fireMat = new THREE.MeshStandardMaterial({ color: "#a3e635", emissive: "#bef264", emissiveIntensity: 0, roughness: 0.4 });
  const fireflies = new THREE.InstancedMesh(fireGeo, fireMat, Math.max(1, budget.fireflies));
  fireflies.name = "zoning-ambient-fireflies";
  fireflies.frustumCulled = false;
  fireflies.castShadow = false;
  fireflies.receiveShadow = false;
  for (let i = 0; i < fireflies.count; i += 1) {
    fireflies.setMatrixAt(i, ZERO);
    fireflies.setColorAt(i, new THREE.Color("#d9f99d"));
  }
  fireflies.visible = false;
  group.add(fireflies);

  // ---------- Spots near the districts: butterflies and fireflies ----------
  const gardenSpots = (n, key) => {
    const weights = districts.map((d) => (d.repoCount ?? 1) * (d.isDormant ? 0.45 : 1));
    const shares = shareByWeight(weights, n);
    const out = [];
    districts.forEach((d, di) => {
      for (let k = 0; k < shares[di]; k += 1) {
        const h = (j) => hash2(di * 61 + k, j * 7 + key * 101, seed);
        const side = Math.floor(h(1) * 4);
        const t = h(2) - 0.5;
        const out1 = 1.6 + h(3) * 3;
        const hx = d.padWidth / 2 + out1;
        const hz = d.padDepth / 2 + out1;
        const x = d.x + (side < 2 ? (side ? hx : -hx) : t * d.padWidth);
        const z = d.z + (side < 2 ? t * d.padDepth : side === 2 ? hz : -hz);
        out.push({ x, z, y: field.heightAt(x, z), phase: h(4) });
      }
    });
    return out;
  };
  const butterflies = gardenSpots(budget.butterflies, 1);
  const fireSpots = gardenSpots(budget.fireflies, 2);

  // ---------- Balloons, flocks and the plane need no survey ----------
  const balloons = ids.balloon.map((id, k) => ({ id, r: terrainHalf + 8 + k * 14, speed: (Math.PI * 2) / (700 + k * 160), a: k * 2.6 + (seed % 100) * 0.06, y: 11 + k * 4 }));

  // ---------- Land survey around a centre, spread over frames ----------
  const spots = { gull: [], duck: [], heron: [], kite: [], sheep: [], deer: [], fish: [] };
  const scan = { cx: 0, cz: 0, i: 0, cells: [], found: null, done: false };
  const startScan = (cx, cz) => {
    scan.cx = Math.round(cx / SCAN_STEP) * SCAN_STEP;
    scan.cz = Math.round(cz / SCAN_STEP) * SCAN_STEP;
    scan.i = 0;
    scan.cells = [];
    scan.found = { river: [], sea: [], lake: [], shore: [], field: [], forest: [] };
    scan.done = false;
    const n = Math.floor(SCAN_RADIUS / SCAN_STEP);
    for (let gx = -n; gx <= n; gx += 1) {
      for (let gz = -n; gz <= n; gz += 1) {
        const x = scan.cx + gx * SCAN_STEP;
        const z = scan.cz + gz * SCAN_STEP;
        if (Math.hypot(gx, gz) * SCAN_STEP > SCAN_RADIUS) continue;
        if (Math.max(Math.abs(x), Math.abs(z)) < terrainHalf + 6) continue;
        scan.cells.push([x, z]);
      }
    }
  };
  const finishScan = () => {
    scan.done = true;
    const f = scan.found;
    const r = (p) => Math.hypot(p.x, p.z);
    const water = [...f.river, ...f.sea];
    spots.gull = pickSpots(water.length ? water : f.lake, budget.gulls, 12, seed ^ 0x6011);
    const calm = f.lake.length >= 2 ? f.lake : f.river;
    const ponds = pickSpots(calm, Math.ceil(budget.ducks / 3), 14, seed ^ 0xd0c);
    spots.duck = ids.duck.map((_, k) => (ponds.length ? { ...ponds[k % ponds.length], k } : null)).filter(Boolean);
    spots.heron = pickSpots(f.shore, budget.herons, 25, seed ^ 0x4e2);
    spots.kite = pickSpots(f.field.filter((p) => r(p) < terrainHalf + 60), budget.kites, 9, seed ^ 0x1c17e);
    const pasture = pickSpots(f.field.filter((p) => r(p) > terrainHalf + 30), Math.ceil(budget.sheep / 4), 22, seed ^ 0x5eef);
    spots.sheep = ids.sheep.map((_, k) => (pasture.length ? { ...pasture[k % pasture.length], k } : null)).filter(Boolean);
    const glades = pickSpots(f.forest, Math.ceil(budget.deer / 2), 26, seed ^ 0xdee4);
    spots.deer = ids.deer.map((_, k) => (glades.length ? { ...glades[k % glades.length], k } : null)).filter(Boolean);
    spots.fish = pickSpots([...f.river, ...f.lake], budget.fish, 10, seed ^ 0xf15);
    // Ground under grazers, once.
    for (const s of [...spots.sheep, ...spots.deer, ...spots.kite, ...spots.heron]) s.ground = field.heightAt(s.x, s.z);
  };
  const scanStep = (n) => {
    const end = Math.min(scan.cells.length, scan.i + n);
    for (; scan.i < end; scan.i += 1) {
      const [x, z] = scan.cells[scan.i];
      const s = field.sample(x, z);
      const f = scan.found;
      if (s.height < WATER_LEVEL - 0.6) {
        if (s.river > 0.6) f.river.push({ x, z });
        else if (s.coast > 0) f.sea.push({ x, z });
        else if (s.lake > 0.5) f.lake.push({ x, z });
        continue;
      }
      const biome = pickBiome(s);
      if (biome === "beach" && s.height > WATER_LEVEL + 0.05) f.shore.push({ x, z });
      else if (biome === "farm" || biome === "meadow") f.field.push({ x, z });
      else if (biome === "forest") f.forest.push({ x, z });
    }
    if (scan.i >= scan.cells.length) finishScan();
  };
  startScan(0, 0);

  // ---------- Per frame ----------
  let clock = 0;
  const ground = (x, z) => Math.max(WATER_LEVEL, field.heightAt(x, z));

  const placeFlocks = (cx, cz, awake) => {
    let n = 0;
    for (let f = 0; f < budget.flocks; f += 1) {
      const pass = awake ? flockPass(clock, f, seed, FLOCK_REACH) : { active: false };
      const base = pass.active ? Math.max(1.5, ground(cx + pass.x, cz + pass.z)) : 0;
      const h = pass.heading ?? 0;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      for (let k = 0; k < budget.birdsPerFlock; k += 1) {
        const id = ids.bird[f * budget.birdsPerFlock + k];
        if (!pass.active) {
          hide(id);
          continue;
        }
        const o = flockMember(k, clock, seed);
        const x = cx + pass.x + fz * o.right - fx * o.back;
        const z = cz + pass.z - fx * o.right - fz * o.back;
        const flap = Math.sin(clock * 9 + k * 1.3 + f);
        put(id, x, base + pass.y + o.up, z, 0.85, flap, 0.85, h, 0, Math.sin(clock * 0.8 + k) * 0.15);
        n += 1;
      }
    }
    shownNow.birds = n;
  };

  const placeGulls = (cx, cz, awake) => {
    let n = 0;
    ids.gull.forEach((id, k) => {
      const s = spots.gull[k];
      if (!awake || !s || Math.hypot(s.x - cx, s.z - cz) > FAR) return hide(id);
      const ph = k * 1.7;
      const a = clock * (0.22 + (k % 3) * 0.05) + ph;
      const rr = 6 + (k % 4) * 1.5;
      const x = s.x + Math.cos(a) * rr;
      const z = s.z + Math.sin(a * 2) * rr * 0.55;
      const vx = -Math.sin(a) * rr;
      const vz = Math.cos(a * 2) * 2 * rr * 0.55;
      const gliding = Math.sin(clock * 0.35 + ph) < 0.5;
      const flap = gliding ? 0.55 : Math.sin(clock * 7 + ph);
      put(id, x, WATER_LEVEL + 4.5 + Math.sin(a * 1.3) * 0.9, z, 1.2, flap, 1.2, Math.atan2(vx, vz), 0, gliding ? Math.sin(a) * 0.3 : 0);
      n += 1;
    });
    shownNow.gulls = n;
  };

  const placeWaterBirds = (cx, cz) => {
    let n = 0;
    ids.duck.forEach((id, k) => {
      const s = spots.duck[k];
      if (!s || Math.hypot(s.x - cx, s.z - cz) > FAR) return hide(id);
      // Little groups paddle round the pond, each a bit behind the one ahead.
      const a = clock * 0.12 + Math.floor(k / 3) * 2.1 - (k % 3) * 0.32;
      const rr = 1.8 + Math.floor(k / 3) * 0.4;
      const x = s.x + Math.cos(a) * rr;
      const z = s.z + Math.sin(a) * rr;
      put(id, x, WATER_LEVEL - 0.02 + Math.sin(clock * 2 + k) * 0.02, z, 1, 1, 1, Math.atan2(-Math.sin(a), Math.cos(a)));
      n += 1;
    });
    ids.heron.forEach((id, k) => {
      const s = spots.heron[k];
      if (!s || Math.hypot(s.x - cx, s.z - cz) > FAR) return hide(id);
      // Stands still, now and then dips to look into the water.
      const dip = Math.max(0, Math.sin(clock * 0.4 + k * 2)) ** 6 * 0.25;
      put(id, s.x, s.ground - 0.05, s.z, 1, 1, 1, ((seed + k * 97) % 628) / 100, dip);
      n += 1;
    });
    shownNow.waterBirds = n;
  };

  const placeSky = (cx, cz, awake) => {
    let n = 0;
    for (const b of balloons) {
      if (!awake) {
        hide(b.id);
        continue;
      }
      const a = b.a + clock * b.speed;
      const x = Math.cos(a) * b.r;
      const z = Math.sin(a) * b.r;
      put(b.id, x, b.y + Math.sin(clock * 0.21 + b.r) * 1.2, z, 1, 1, 1, clock * 0.05);
      n += 1;
    }
    shownNow.balloons = n;
    const speed = small ? 6 : 11;
    const pass = awake ? planePass(clock, seed, PLANE_REACH, speed) : { active: false };
    ids.plane.forEach((id) => {
      if (!pass.active) return hide(id);
      const y = (small ? 22 : 30) + Math.sin(pass.k * Math.PI) * 2;
      put(id, cx + pass.x, y, cz + pass.z, 1, 1, 1, pass.heading, 0, Math.sin(pass.k * Math.PI * 2) * 0.12);
    });
    shownNow.plane = pass.active ? 1 : 0;
  };

  const placeKites = (cx, cz, awake) => {
    let n = 0;
    const wind = 0.6 + Math.sin(seed % 7);
    ids.kite.forEach((id, k) => {
      const s = spots.kite[k];
      const sid = ids.string[k];
      if (!awake || !s || Math.hypot(s.x - cx, s.z - cz) > FAR) {
        hide(id);
        hide(sid);
        return;
      }
      const sway = Math.sin(clock * 0.9 + k * 2.3);
      const hx = s.x;
      const hy = s.ground + 0.9;
      const hz = s.z;
      const kx = hx + Math.cos(wind) * 5 + sway * 1.2;
      const kz = hz + Math.sin(wind) * 5 + Math.cos(clock * 0.7 + k) * 0.8;
      const ky = hy + 7 + Math.sin(clock * 0.5 + k) * 0.8;
      put(id, kx, ky, kz, 1.1, 1.1, 1.1, wind + Math.PI / 2, -0.35, sway * 0.4);
      V.set(kx - hx, ky - 0.7 - hy, kz - hz);
      const len = V.length();
      Q.setFromUnitVectors(UP, V.multiplyScalar(1 / len));
      batch.setMatrixAt(sid, M.compose(P.set(hx, hy, hz), Q, S.set(1, len, 1)));
      batch.setVisibleAt(sid, true);
      n += 1;
    });
    shownNow.kites = n;
  };

  const placeButterflies = (cx, cz, awake) => {
    let n = 0;
    ids.butterfly.forEach((id, k) => {
      const s = butterflies[k];
      if (!awake || !s || Math.hypot(s.x - cx, s.z - cz) > FAR * 0.6) return hide(id);
      const ph = s.phase * 6.28;
      const x = s.x + Math.sin(clock * 0.5 + ph) * 1.3 + Math.sin(clock * 1.7 + ph) * 0.35;
      const z = s.z + Math.cos(clock * 0.42 + ph) * 1.3 + Math.cos(clock * 2.1 + ph) * 0.3;
      const vx = Math.cos(clock * 0.5 + ph) * 0.65 + Math.cos(clock * 1.7 + ph) * 0.6;
      const vz = -Math.sin(clock * 0.42 + ph) * 0.55 - Math.sin(clock * 2.1 + ph) * 0.63;
      const flap = 0.2 + 0.8 * Math.abs(Math.sin(clock * 13 + ph));
      put(id, x, s.y + 0.55 + Math.sin(clock * 1.3 + ph) ** 2 * 0.5, z, flap * 1.25, 1.25, 1.25, Math.atan2(vx, vz));
      n += 1;
    });
    shownNow.butterflies = n;
  };

  const placeFireflies = (cx, cz, night, awake) => {
    const g = Math.min(1, Math.max(0, (night - 0.5) / 0.3));
    fireflies.visible = awake && g > 0;
    fireMat.emissiveIntensity = 1.7 * g;
    let n = 0;
    if (!fireflies.visible) {
      shownNow.fireflies = 0;
      return;
    }
    for (let k = 0; k < fireflies.count; k += 1) {
      const s = fireSpots[k];
      if (!s || Math.hypot(s.x - cx, s.z - cz) > FAR * 0.6) {
        fireflies.setMatrixAt(k, ZERO);
        continue;
      }
      const glow = fireflyGlow(clock, s.phase);
      if (glow < 0.05) {
        fireflies.setMatrixAt(k, ZERO);
        continue;
      }
      const ph = s.phase * 6.28;
      const sc = 0.6 + 1.2 * glow;
      P.set(s.x + Math.sin(clock * 0.3 + ph) * 1.6, s.y + 0.5 + Math.sin(clock * 0.45 + ph * 2) * 0.4, s.z + Math.cos(clock * 0.27 + ph) * 1.6);
      fireflies.setMatrixAt(k, M.compose(P, Q.identity(), S.set(sc, sc, sc)));
      n += 1;
    }
    fireflies.instanceMatrix.needsUpdate = true;
    shownNow.fireflies = n;
  };

  const placeGrazers = (cx, cz) => {
    let n = 0;
    const graze = (list, spotList, spread, speed) => {
      list.forEach((id, k) => {
        const s = spotList[k];
        if (!s || Math.hypot(s.x - cx, s.z - cz) > FAR) return hide(id);
        const ph = k * 2.4 + s.x * 0.01;
        // A slow wander round the herd's spot; heads go down to graze when they stop.
        const t = clock * speed;
        const x = s.x + Math.sin(t + ph) * spread + Math.sin(t * 2.3 + ph * 1.7) * spread * 0.3 + (k % 4) * 0.9;
        const z = s.z + Math.cos(t * 0.8 + ph) * spread + Math.cos(t * 1.9 + ph) * spread * 0.25 + Math.floor(k / 4) * 0.7;
        const vx = Math.cos(t + ph) + Math.cos(t * 2.3 + ph * 1.7) * 0.69;
        const vz = -Math.sin(t * 0.8 + ph) * 0.8 - Math.sin(t * 1.9 + ph) * 0.475;
        const moving = Math.hypot(vx, vz) > 0.9;
        put(id, x, s.ground - 0.02, z, 1, 1, 1, Math.atan2(vx, vz), moving ? 0 : 0.12);
        n += 1;
      });
    };
    graze(ids.sheep, spots.sheep, 2.4, 0.05);
    graze(ids.deer, spots.deer, 3.2, 0.035);
    shownNow.grazers = n;
  };

  const placeFish = (cx, cz) => {
    let n = 0;
    ids.fish.forEach((id, k) => {
      const s = spots.fish[k];
      if (!s || Math.hypot(s.x - cx, s.z - cz) > FAR * 0.8) return hide(id);
      const ph = (k * 0.37 + (seed % 97) / 97) % 1;
      const j = fishJump(clock, ph);
      if (!j.active) return hide(id);
      const h = ph * 6.28;
      put(id, s.x + Math.sin(h) * j.along, WATER_LEVEL - 0.05 + j.up, s.z + Math.cos(h) * j.along, 1.3, 1.3, 1.3, h, -j.pitch);
      n += 1;
    });
    shownNow.fish = n;
  };

  const update = (dt, center) => {
    const cx = center?.x ?? 0;
    const cz = center?.z ?? 0;
    if (dt > 0) clock += dt * (reducedMotion() ? 0.3 : 1);
    if (!scan.done) scanStep(SCAN_PER_FRAME);
    else if (Math.hypot(cx - scan.cx, cz - scan.cz) > RESCAN_DISTANCE) startScan(cx, cz);
    const night = nightOf();
    const awake = awakeAt(night);
    placeFlocks(cx, cz, awake.day);
    placeGulls(cx, cz, awake.day);
    placeWaterBirds(cx, cz);
    placeSky(cx, cz, awake.day);
    placeKites(cx, cz, awake.day && night < 0.35);
    placeButterflies(cx, cz, awake.butterflies);
    placeFireflies(cx, cz, night, awake.fireflies);
    placeGrazers(cx, cz);
    placeFish(cx, cz);
  };

  return {
    group,
    update,
    stats: () => ({
      flocks: budget.flocks,
      birds: shownNow.birds ?? 0,
      gulls: shownNow.gulls ?? 0,
      waterBirds: shownNow.waterBirds ?? 0,
      balloons: shownNow.balloons ?? 0,
      plane: shownNow.plane ?? 0,
      kites: shownNow.kites ?? 0,
      butterflies: shownNow.butterflies ?? 0,
      fireflies: shownNow.fireflies ?? 0,
      grazers: shownNow.grazers ?? 0,
      fish: shownNow.fish ?? 0,
      surveyed: scan.done,
    }),
    dispose: (release = (m) => m.dispose()) => {
      scene.remove(group);
      batch.dispose();
      release(material);
      fireGeo.dispose();
      release(fireMat);
      fireflies.dispose();
    },
  };
}

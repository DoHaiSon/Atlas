/**
 * Residents walking round the pavements of each district, more where repos
 * were pushed lately, drawn as one instanced mesh of human figures with a
 * walk cycle. A district shows people only in the years it stands.
 */
import * as THREE from "three";
import { createFigureMesh, figureGeometry, patchFigureMaterial, walkAngles } from "./figure.js";

/** Most residents in the city, whatever its size. */
export const MAX_RESIDENTS = 36;
/** Height of a resident next to a door about 0.5 tall. */
export const RESIDENT_HEIGHT = 0.52;

export const SKINS = ["#f1c7a4", "#e3b08a", "#c98e66", "#a46b4a", "#7b4b33", "#f6d8c2"];
export const HAIRS = ["#1d1815", "#3a281d", "#6a462b", "#a77a4c", "#d9c08c", "#8e8b86"];
export const TOPS = [
  "#6e2c36", // burgundy
  "#2b3e54", // deep navy
  "#e7e1d5", // warm cream
  "#4e5c42", // olive
  "#343a40", // charcoal
  "#b89872", // camel oat
  "#4f667a", // slate blue
  "#9c4e38", // terracotta rust
  "#314d3d", // forest green
  "#5b4252", // muted plum
  "#7d8186", // heather grey
  "#9a8f82", // stone taupe
];
export const BOTTOMS = [
  "#3b516e", // classic denim
  "#283342", // dark indigo
  "#2f3338", // charcoal wool
  "#4e3e33", // espresso brown
  "#626870", // slate grey
  "#a8977e", // warm chino
  "#485140", // olive twill
];

/**
 * Plan the residents of each district.
 *
 * Parameters
 * ----------
 * districts
 *     Layout districts { id, x, z, elevation, padWidth, padDepth, recency, isDormant }.
 * rng
 *     Deterministic random generator returning [0, 1).
 *
 * Returns
 * -------
 * walkers
 *     Array of { districtId, rank, cx, cz, y, halfW, halfD, phase, speed,
 *     stride, skin, hair, top, bottom, dress } (colours as hex), at most
 *     MAX_RESIDENTS.
 */
export function planResidents(districts, rng) {
  const walkers = [];
  const pick = (list) => list[Math.floor(rng() * list.length) % list.length];
  for (const d of districts ?? []) {
    const count = d.isDormant ? (rng() < 0.55 ? 1 : 0) : Math.max(1, Math.round(1 + (d.recency ?? 0) * 3.8));
    for (let i = 0; i < count; i += 1) {
      if (walkers.length >= MAX_RESIDENTS) break;
      const edge = i % 4;
      const halfW = Math.max(1.2, d.padWidth * 0.5 - 0.52);
      const halfD = Math.max(1.2, d.padDepth * 0.5 - 0.52);
      walkers.push({
        districtId: d.id,
        rank: i,
        cx: d.x,
        cz: d.z,
        y: d.elevation,
        halfW,
        halfD,
        phase: (edge * 0.25 + rng() * 0.22) % 1,
        // Walking pace in units per second (a person is 0.52 tall), as a share of the round.
        speed: ((0.32 + (d.recency ?? 0) * 0.14 + rng() * 0.12) / (4 * (halfW + halfD))) * (rng() > 0.5 ? 1 : -1),
        stride: rng() * Math.PI * 2,
        skin: pick(SKINS),
        hair: pick(HAIRS),
        top: pick(TOPS),
        bottom: pick(BOTTOMS),
        dress: rng() < 0.35,
      });
    }
  }
  return walkers;
}

/**
 * Position and heading on a walker's rectangular round.
 *
 * Parameters
 * ----------
 * w
 *     Walker from planResidents().
 *
 * Returns
 * -------
 * place
 *     { x, z, yaw } with yaw the heading around y (0 faces +z).
 */
export function residentPlace(w) {
  const u = ((w.phase % 1) + 1) % 1;
  const back = w.speed < 0;
  if (u < 0.25) {
    const k = u / 0.25;
    return { x: w.cx - w.halfW + k * w.halfW * 2, z: w.cz + w.halfD, yaw: back ? -Math.PI / 2 : Math.PI / 2 };
  }
  if (u < 0.5) {
    const k = (u - 0.25) / 0.25;
    return { x: w.cx + w.halfW, z: w.cz + w.halfD - k * w.halfD * 2, yaw: back ? 0 : Math.PI };
  }
  if (u < 0.75) {
    const k = (u - 0.5) / 0.25;
    return { x: w.cx + w.halfW - k * w.halfW * 2, z: w.cz - w.halfD, yaw: back ? Math.PI / 2 : -Math.PI / 2 };
  }
  const k = (u - 0.75) / 0.25;
  return { x: w.cx - w.halfW, z: w.cz - w.halfD + k * w.halfD * 2, yaw: back ? Math.PI : 0 };
}

/**
 * Build the residents.
 *
 * Parameters
 * ----------
 * districts
 *     Layout districts.
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * crowd
 *     { group, update(dt), setDistricts(states), dispose() }; update(0)
 *     moves nothing.
 */
export function createResidents(districts, rng) {
  const walkers = planResidents(districts, rng);
  const group = new THREE.Group();
  group.name = "zoning-pedestrians";
  if (walkers.length === 0) return { group, update: () => {}, setDistricts: () => {}, dispose: () => {} };

  // Two meshes: trousers and skirts, each one draw call.
  const material = patchFigureMaterial(new THREE.MeshStandardMaterial({ roughness: 0.84, metalness: 0 }));
  const c = new THREE.Color();
  const meshes = [false, true].map((dress) => {
    const list = walkers.filter((w) => w.dress === dress);
    if (list.length === 0) return null;
    const mesh = createFigureMesh(figureGeometry({ dress }), list.length, material);
    list.forEach((w, i) => {
      w.mesh = mesh;
      w.slot = i;
      for (const key of ["skin", "hair", "top", "bottom"]) {
        c.set(w[key]);
        mesh.userData.attrs[key].setXYZ(i, c.r, c.g, c.b);
      }
    });
    group.add(mesh);
    return mesh;
  }).filter(Boolean);

  let districtStates = null;
  const shown = (w) => {
    const info = districtStates?.get(w.districtId);
    if (!info) return true;
    return info.exists && (w.rank === 0 || w.rank < 1 + info.activeRepos * 2);
  };
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const sync = () => {
    walkers.forEach((w) => {
      const { mesh, slot: i } = w;
      const { attrs } = mesh.userData;
      const place = residentPlace(w);
      e.set(0, place.yaw, 0);
      q.setFromEuler(e);
      const bob = Math.abs(Math.cos(w.stride)) * 0.012;
      p.set(place.x, w.y + bob, place.z);
      s.setScalar(shown(w) ? RESIDENT_HEIGHT : 0);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      const a = walkAngles(w.stride, 1);
      attrs.limbs.setXYZW(i, a[0], a[1], a[2], a[3]);
    });
    for (const mesh of meshes) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.userData.attrs.limbs.needsUpdate = true;
    }
  };
  sync();

  return {
    group,
    update(dt) {
      if (dt <= 0) return;
      for (const w of walkers) {
        w.phase += w.speed * dt;
        // Steps follow the ground covered: about 0.2 per step for a 0.52 tall person.
        const perimeter = 4 * (w.halfW + w.halfD);
        w.stride += ((Math.abs(w.speed) * perimeter) / 0.2) * Math.PI * dt;
      }
      sync();
    },
    setDistricts(states) {
      districtStates = states ?? null;
      sync();
    },
    // Scene clean-up disposes the meshes and retires the material for reuse.
    dispose() {},
  };
}

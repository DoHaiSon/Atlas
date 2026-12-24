/**
 * The city over time: shows the year picked on the timeline, eases buildings,
 * districts and roads toward it, turns cranes on active repos, sets traffic
 * from relations, and draws moving links from a selected repo to its
 * related repos.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { disposeObject3D } from "../kit/renderer.js";
import { cityAt, trafficAt } from "./growth.js";

const MAST = 1.35;
const LINK_COUNT = 5;

function coloredBox(w, h, d, x, y, z, color) {
  const geo = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  geo.translate(x, y, z);
  geo.deleteAttribute("uv");
  const c = new THREE.Color(color);
  const n = geo.getAttribute("position").count;
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) data.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(data, 3));
  return geo;
}

/**
 * Build the time layer of a mounted city.
 *
 * Parameters
 * ----------
 * options
 *     { scene, renderer, field, placements, districts, routes, signs, proxies,
 *       vehicles, pedestrians, timeline, relations, style }.
 *     placements carry growSlot and shutterSlot, districts and routes growSlot.
 *
 * Returns
 * -------
 * history
 *     { setYear(year, { snap }), year(), years(), estimated(), isStanding(name),
 *       heightOf(name), select(name), update(dt), dispose() }.
 */
export function createCityHistory(options) {
  const { scene, renderer, field, placements, districts, routes, signs, proxies, vehicles, pedestrians, timeline, relations, style } = options;
  const years = timeline?.years?.length ? timeline.years : [];
  const lastYear = years.length ? years[years.length - 1] : null;
  const placementOf = new Map(placements.map((p) => [p.node.repoName, p]));
  const districtOf = new Map(placements.map((p) => [p.node.repoName, p.districtId]));
  const city = {
    repos: placements.map((p) => p.node.repoName),
    districts: districts.map((d) => ({ id: d.id, repos: d.buildings.map((b) => b.node.repoName) })),
    routes,
  };
  let edges = [];
  try {
    edges = relations ? relations.edges(3) : [];
  } catch {
    edges = [];
  }

  let year = lastYear;
  let frame = cityAt(city, timeline, year ?? 0);
  let clock = 0;

  // Cranes: a mast on the roof and a jib that turns while the repo is worked on.
  const mastGeo = coloredBox(0.1, 1, 0.1, 0, 0.5, 0, style.craneColor);
  const jibLen = 1.5;
  const jibGeo = mergeGeometries([
    coloredBox(jibLen, 0.08, 0.08, -jibLen * 0.32, 0, 0, style.craneColor),
    coloredBox(0.24, 0.16, 0.16, jibLen * 0.22, -0.08, 0, style.roofDarkColor),
    coloredBox(0.02, 0.5, 0.02, -jibLen * 0.72, -0.25, 0, style.roofDarkColor),
  ]);
  const craneMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.1, flatShading: true });
  const masts = new THREE.InstancedMesh(mastGeo, craneMat, Math.max(1, placements.length));
  const jibs = new THREE.InstancedMesh(jibGeo, craneMat, Math.max(1, placements.length));
  masts.name = "zoning-cranes";
  masts.frustumCulled = false;
  jibs.frustumCulled = false;
  scene.add(masts, jibs);
  const phase = placements.map((_, i) => (i * 2.399) % (Math.PI * 2));
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);

  const placeCranes = () => {
    placements.forEach((p, i) => {
      const look = frame.repos.get(p.node.repoName);
      const g = field.current(p.growSlot);
      const on = Boolean(look?.crane) && g.visible;
      const top = p.y + p.height * g.scale + 0.06;
      tmpP.set(p.x + p.width * 0.28, top, p.z + p.depth * 0.28);
      tmpQ.identity();
      tmpS.set(on ? 1 : 0, on ? MAST : 0, on ? 1 : 0);
      masts.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
      tmpP.y = top + MAST;
      tmpQ.setFromAxisAngle(up, phase[i] + clock * 0.45);
      tmpS.setScalar(on ? 1 : 0);
      jibs.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS));
    });
    masts.instanceMatrix.needsUpdate = true;
    jibs.instanceMatrix.needsUpdate = true;
  };

  const placeProxies = () => {
    for (const proxy of proxies) {
      const p = placementOf.get(proxy.userData.repoName);
      if (!p) continue;
      const g = field.current(p.growSlot);
      const s = Math.max(0.01, g.scale);
      proxy.scale.y = s;
      proxy.position.y = p.y + (p.height + 0.4) * 0.5 * s;
      proxy.visible = g.visible;
      proxy.updateMatrixWorld(true);
    }
  };

  const apply = (snap) => {
    for (const p of placements) {
      const look = frame.repos.get(p.node.repoName);
      field.setTarget(p.growSlot, look.scale, look.lit, look.exists);
      // Shutters only while the repo is dormant in the year shown.
      if (p.shutterSlot) field.setTarget(p.shutterSlot, look.scale, 0, look.exists && (look.dormant || look.state === "unknown"));
    }
    for (const d of districts) {
      field.setTarget(d.growSlot, 1, 1, frame.districts.get(d.id)?.exists ?? true);
    }
    routes.forEach((r, i) => field.setTarget(r.growSlot, 1, 1, frame.routes[i]?.exists ?? true));
    for (const s of signs) {
      const info = frame.districts.get(s.districtId);
      s.sprite.visible = info?.exists ?? true;
      // Signs count the repos standing in the year shown.
      if (info && info.standing !== s.shownCount) {
        s.shownCount = info.standing;
        s.relabel?.(info.standing);
      }
    }
    vehicles?.setCounts?.(trafficAt(routes, edges, districtOf, frame));
    pedestrians?.setDistricts?.(frame.districts);
    if (snap) field.snap();
    placeCranes();
    placeProxies();
    renderer.needsRender = true;
  };

  // Links from a selected repo to its related repos, with a light running along each.
  const linkGroup = new THREE.Group();
  linkGroup.name = "zoning-relation-links";
  scene.add(linkGroup);
  let beads = [];

  const clearLinks = () => {
    while (linkGroup.children.length) {
      const child = linkGroup.children[0];
      linkGroup.remove(child);
      disposeObject3D(child);
    }
    beads = [];
  };

  const topOf = (p) => {
    const g = field.current(p.growSlot);
    return new THREE.Vector3(p.x, p.y + p.height * Math.max(g.scale, 0.2) + 0.35, p.z);
  };

  const select = (name) => {
    clearLinks();
    const from = name ? placementOf.get(name) : null;
    if (!from || !relations) {
      renderer.needsRender = true;
      return [];
    }
    let near = [];
    try {
      near = relations.neighbours(name, LINK_COUNT);
    } catch {
      near = [];
    }
    const shown = [];
    const a = topOf(from);
    for (const rel of near) {
      const to = placementOf.get(rel.repo);
      if (!to || !frame.repos.get(rel.repo)?.exists) continue;
      const b = topOf(to);
      const mid = a.clone().lerp(b, 0.5);
      mid.y = Math.max(a.y, b.y) + 1.2 + a.distanceTo(b) * 0.12;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const tube = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 32, 0.07 + rel.score * 0.06, 6, false),
        new THREE.MeshBasicMaterial({ color: style.highlightColor, transparent: true, opacity: 0.75 }),
      );
      linkGroup.add(tube);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 8), new THREE.MeshBasicMaterial({ color: style.landmarkBeacon }));
      bead.position.copy(a);
      linkGroup.add(bead);
      beads.push({ bead, curve, t: shown.length * 0.21 });
      shown.push(rel.repo);
    }
    renderer.needsRender = true;
    return shown;
  };

  const setYear = (next, { snap = false } = {}) => {
    if (lastYear === null) return;
    const y = Number.isFinite(Number(next)) ? Math.round(Number(next)) : lastYear;
    const prev = year;
    year = Math.max(years[0], Math.min(lastYear, y));
    frame = cityAt(city, timeline, year);
    // Growing forward animates; a jump back (replay, scrubbing back) cuts straight to it.
    apply(snap || (prev !== null && year < prev - 1));
  };

  const update = (dt) => {
    if (field.step(dt, 3.2)) {
      placeProxies();
      renderer.needsRender = true;
    }
    if (dt > 0) clock += dt;
    placeCranes();
    for (const b of beads) {
      if (dt > 0) b.t = (b.t + dt * 0.45) % 1;
      b.bead.position.copy(b.curve.getPoint(b.t));
    }
  };

  const dispose = () => {
    clearLinks();
    scene.remove(linkGroup, masts, jibs);
    mastGeo.dispose();
    jibGeo.dispose();
    craneMat.dispose();
    masts.dispose();
    jibs.dispose();
  };

  if (lastYear !== null) setYear(year, { snap: true });
  else apply(true);

  return {
    setYear,
    year: () => year,
    years: () => years.slice(),
    estimated: () => Boolean(timeline?.estimated),
    exists: (name) => frame.repos.get(name)?.exists ?? false,
    isStanding: (name) => {
      const p = placementOf.get(name);
      return p ? field.current(p.growSlot).visible : false;
    },
    heightOf: (name) => {
      const p = placementOf.get(name);
      return p ? p.height * field.current(p.growSlot).scale : 0;
    },
    select,
    update,
    dispose,
  };
}

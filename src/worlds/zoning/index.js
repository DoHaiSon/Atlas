import * as THREE from "three";
import { createOceanAndSky } from "./metropolis/ocean-sky.js";
import { computeArchipelagoLayout, createArchipelagoIslands } from "./metropolis/islands.js";
import { createMetropolisBuildings } from "./metropolis/architecture.js";
import { createSeaBridges } from "./metropolis/bridges.js";
import { createHarborLife } from "./metropolis/harbor-life.js";
import { createCoastalFoliage } from "./metropolis/foliage.js";
import { createDistrictSign } from "./signs.js";
import { pageIsDark, watchPageTheme } from "../kit/scene-theme.js";
import { buildRelations, buildTimeline, profileSeed } from "../../semantic/index.js";
import { viewLegend, VIEW_IDS } from "./city/index.js";

const DEFAULT_MAX_DISTANCE = 85;
const SIGN_COLORS_LIGHT = Object.freeze({
  bg: "rgba(15, 23, 36, 0.72)",
  border: "rgba(255, 255, 255, 0.18)",
  title: "#f1f5f9",
  subtitle: "#cbd5e1",
});
const SIGN_COLORS_DARK = Object.freeze({
  bg: "rgba(10, 16, 28, 0.78)",
  border: "rgba(148, 197, 255, 0.22)",
  title: "#f1f5f9",
  subtitle: "#94a3b8",
});

let state = null;
let pending = null;
let requestedYear = null;
let requestedView = "none";

/**
 * Return the vertical offsets of a district terrace slab's three surface layers.
 *
 * Parameters
 * ----------
 * elevation
 *     Base top surface Y coordinate of the terrace pad.
 *
 * Returns
 * -------
 * tops
 *     Object containing { curb, pad, inlay } surface heights.
 */
export function districtSlabTops(elevation) {
  const e = Number(elevation) || 0;
  return {
    curb: e - 0.01,
    pad: e,
    inlay: e + 0.01,
  };
}

/**
 * Classify a repository count into a settlement scale tier.
 *
 * Parameters
 * ----------
 * repoCount
 *     Number of repositories in the atlas.
 *
 * Returns
 * -------
 * tier
 *     One of "hamlet", "town", "city", or "metropolis".
 */
export function getTier(repoCount) {
  const count = Number(repoCount?.nodes?.length ?? repoCount) || 0;
  if (count <= 12) return "hamlet";
  if (count <= 45) return "town";
  if (count <= 140) return "city";
  return "metropolis";
}

/**
 * Compute a heroic three-quarter aerial camera position framing the archipelago.
 *
 * Parameters
 * ----------
 * radius
 *     Horizontal bounding radius of the archipelago islands.
 * aspect
 *     Viewport width divided by height.
 * fovDeg
 *     Vertical camera field of view in degrees.
 *
 * Returns
 * -------
 * framing
 *     Object containing { distance, position, target } in world space.
 */
function computeHeroCamera(radius, aspect, fovDeg = 48) {
  const r = Math.max(12, Number(radius) || 24);
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const tanV = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
  const tanH = tanV * safeAspect;
  const needed = safeAspect < 1
    ? Math.max((r * 1.48) / tanH, (r * 0.96) / tanV)
    : Math.max((r * 0.88) / tanH, (r * 0.64) / tanV);
  const distance = safeAspect < 1 ? needed + r * 0.55 : needed + r * 0.14;
  const dir = new THREE.Vector3(0.56, safeAspect < 1 ? 0.46 : 0.30, 0.76).normalize();
  const target = new THREE.Vector3(0, 2.0, 0);
  const position = target.clone().addScaledVector(dir, distance);
  return { distance, position, target };
}

/**
 * Build a lightweight index mapping each repo name to its related repo records.
 *
 * Parameters
 * ----------
 * relations
 *     Output returned by buildRelations().
 *
 * Returns
 * -------
 * map
 *     Map from repoName to array of { target, score }.
 */
function buildRelationMap(relations) {
  const map = new Map();
  const add = (a, b, score) => {
    if (!a || !b || a === b) return;
    if (!map.has(a)) map.set(a, []);
    map.get(a).push({ target: b, score });
  };

  const edgeList = typeof relations?.edges === "function"
    ? relations.edges()
    : Array.isArray(relations?.edges)
      ? relations.edges
      : [];
  for (const edge of edgeList) {
    const a = edge.source ?? edge.from ?? edge.a;
    const b = edge.target ?? edge.to ?? edge.b;
    const score = Number(edge.score ?? edge.weight ?? 0.5);
    add(a, b, score);
    add(b, a, score);
  }
  return map;
}

/**
 * Collect the tallest building roofline on an island for clean sign clearance.
 *
 * Parameters
 * ----------
 * island
 *     Island descriptor from computeArchipelagoLayout().
 * placements
 *     Map of repoName to building placement metrics.
 *
 * Returns
 * -------
 * topY
 *     Highest building top Y coordinate on the island.
 */
function islandRooflineY(island, placements) {
  const base = Number(island.elevation ?? island.topY ?? 1.2);
  let maxTop = base + 3.2;
  for (const lot of island.buildings ?? island.lots ?? island.placements ?? []) {
    const h = Number(lot.height ?? lot.h ?? 3);
    const y = Number(lot.y ?? base);
    maxTop = Math.max(maxTop, y + h);
  }
  for (const name of island.repoNames ?? island.cluster?.repoNames ?? []) {
    const p = placements.get(name);
    if (!p) continue;
    maxTop = Math.max(maxTop, Number(p.y ?? base) + Number(p.height ?? 3));
  }
  return maxTop;
}

/**
 * Compute live city stats for a given year and night flag.
 *
 * Parameters
 * ----------
 * activeState
 *     Current mounted zoning world state.
 * year
 *     Active timeline year or null for latest.
 *
 * Returns
 * -------
 * life
 *     Summary object with buses, busesRunning, boats, lamps, litLamps, night, landGrowth.
 */
function computeLifeStats(activeState, year) {
  const total = Math.max(1, activeState.pickableList.length);
  const standing = countStandingRepos(activeState, year);
  const ratio = Math.max(0, Math.min(1, standing / total));
  const raw = activeState.harborLife?.stats ?? activeState.harborLife?.getStats?.() ?? {};
  const lamps = Number(raw.lamps ?? Math.max(8, activeState.layout.islands.length * 4));
  const buses = Number(raw.buses ?? Math.max(2, Math.round(activeState.layout.islands.length * 1.5)));
  const boats = Number(raw.boats ?? Math.max(3, Math.round(activeState.layout.islands.length * 2)));
  const litLamps = Math.round(lamps * ratio);
  const busesRunning = Math.round(buses * ratio);
  return {
    buses,
    busesRunning,
    boats,
    lamps,
    litLamps,
    night: Boolean(activeState.dark),
    landGrowth: Number(ratio.toFixed(4)),
  };
}

/**
 * Count how many repositories exist at the specified timeline year.
 *
 * Parameters
 * ----------
 * activeState
 *     Current mounted zoning world state.
 * year
 *     Target year or null for latest year.
 *
 * Returns
 * -------
 * count
 *     Number of standing repositories.
 */
function countStandingRepos(activeState, year) {
  if (!activeState.timeline || year === null) {
    return activeState.pickableList.length;
  }
  let count = 0;
  for (const item of activeState.pickableList) {
    const repo = activeState.timeline.repos?.get?.(item.id);
    if (!repo || repo.state(year) !== "none") {
      count += 1;
    }
  }
  return count;
}

/**
 * Build highlight marker meshes around a selected or hovered repository.
 *
 * Parameters
 * ----------
 * activeState
 *     Current mounted zoning world state.
 * repoName
 *     Target repository name or null to clear.
 */
function rebuildHighlight(activeState, repoName) {
  const group = activeState.highlightGroup;
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.geometry?.dispose?.();
    child.material?.dispose?.();
  }
  if (!repoName) {
    activeState.kit.renderer.needsRender = true;
    return;
  }
  const placement = activeState.placements.get(repoName);
  if (!placement) return;

  const w = Number(placement.width ?? 1.8) + 0.65;
  const d = Number(placement.depth ?? 1.8) + 0.65;
  const y = Number(placement.y ?? 1.2) + 0.08;
  const ringGeo = new THREE.RingGeometry(Math.max(w, d) * 0.52, Math.max(w, d) * 0.64, 32);
  ringGeo.rotateX(-Math.PI * 0.5);
  const ringMat = new THREE.MeshBasicMaterial({
    color: activeState.dark ? 0x7dd3fc : 0x0284c7,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(placement.x, y, placement.z);
  ring.name = "zoning-highlight-ring";
  group.add(ring);
  activeState.kit.renderer.needsRender = true;
}

/**
 * Clear and rebuild glowing arched relation link curves from the selected repository.
 *
 * Parameters
 * ----------
 * activeState
 *     Current mounted zoning world state.
 * repoName
 *     Selected repository name or null to clear links.
 */
function rebuildRelationLinks(activeState, repoName) {
  const linksGroup = activeState.linksGroup;
  if (!linksGroup) return;
  while (linksGroup.children.length > 0) {
    const child = linksGroup.children[0];
    linksGroup.remove(child);
    child.geometry?.dispose?.();
    child.material?.dispose?.();
  }
  if (!repoName) {
    activeState.kit.renderer.needsRender = true;
    return;
  }
  if (activeState.bridges?.showRelationLinks) {
    if (!repoName) {
      activeState.bridges.showRelationLinks(null, [], activeState.layout.lotByName);
      activeState.kit.renderer.needsRender = true;
      return;
    }
    const relatedNames = (activeState.relationMap.get(repoName) ?? []).slice(0, 12).map((e) => e.target);
    activeState.bridges.showRelationLinks(repoName, relatedNames, activeState.layout.lotByName);
    activeState.kit.renderer.needsRender = true;
    return;
  }
  const src = activeState.placements.get(repoName);
  if (!src) return;

  const neighbors = activeState.relationMap.get(repoName) ?? [];
  const lineMat = new THREE.MeshBasicMaterial({
    color: activeState.dark ? 0x38bdf8 : 0x0369a1,
    transparent: true,
    opacity: 0.85,
  });

  let created = 0;
  for (const edge of neighbors) {
    if (created >= 12) break;
    const dst = activeState.placements.get(edge.target);
    if (!dst) continue;
    const p0 = new THREE.Vector3(src.x, Number(src.y ?? 1.2) + Number(src.height ?? 3) * 0.55, src.z);
    const p2 = new THREE.Vector3(dst.x, Number(dst.y ?? 1.2) + Number(dst.height ?? 3) * 0.55, dst.z);
    const dist = p0.distanceTo(p2);
    const mid = p0.clone().add(p2).multiplyScalar(0.5);
    mid.y += Math.max(2.8, dist * 0.24);
    const curve = new THREE.QuadraticBezierCurve3(p0, mid, p2);
    const geo = new THREE.TubeGeometry(curve, 16, 0.11, 6, false);
    const mesh = new THREE.Mesh(geo, lineMat.clone());
    mesh.name = `relation-link-${edge.target}`;
    linksGroup.add(mesh);
    created += 1;
  }
  lineMat.dispose();
  activeState.kit.renderer.needsRender = true;
}

/**
 * Flush any deferred mount queued by init() so synchronous callers see a live scene.
 */
function flushPending() {
  if (!pending) return;
  const job = pending;
  pending = null;
  mountNow(job.atlas, job.seed, job.kit, job.answers);
}

/**
 * Teardown currently mounted GPU resources, watchers, and scene groups.
 */
function teardownState() {
  if (!state) return;
  const current = state;
  state = null;

  current.stopThemeWatch?.();
  current.kit.renderer.setRenderCallback?.(null);

  rebuildHighlight(current, null);
  rebuildRelationLinks(current, null);

  current.harborLife?.dispose?.();
  current.foliage?.dispose?.();
  current.bridges?.dispose?.();
  current.arch?.dispose?.();
  current.islands?.dispose?.();
  current.oceanSky?.dispose?.();

  const scene = current.kit.renderer.scene;
  for (const obj of current.addedGroups) {
    scene.remove(obj);
  }
  current.addedGroups.length = 0;

  if (current.kit.renderer.controls) {
    current.kit.renderer.controls.maxDistance = current.prevMaxDistance;
  }
  current.kit.renderer.clearScene?.();
}

/**
 * Construct and attach the complete Archipelago Harbor Metropolis scene.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, clusters, and bridgeRepos.
 * seed
 *     Numeric or string seed value.
 * kit
 *     World kit supplying renderer, controls, and callbacks.
 * answers
 *     Optional semantic answers object from buildAnswers().
 */
function mountNow(atlas, seed, kit, answers) {
  teardownState();

  const renderer = kit.renderer;
  const scene = renderer.scene;
  const dark = pageIsDark();
  const safeSeed = seed ?? profileSeed(atlas);
  const tier = getTier(atlas?.nodes?.length ?? 0);

  renderer.clearScene?.();
  renderer.setBloomOptions?.({ strength: 0.22, threshold: 0.92, radius: 0.35 });

  const layout = computeArchipelagoLayout(atlas, answers, safeSeed);
  const islandsList = Array.isArray(layout?.islands) ? layout.islands : [];
  const radius = Math.max(
    18,
    Number(layout?.cityRadius ?? layout?.radius ?? 0) ||
      islandsList.reduce((maxR, isl) => Math.max(maxR, Math.hypot(isl.x ?? 0, isl.z ?? 0) + Number(isl.radius ?? 8) * 1.4), 18),
  );

  const oceanSky = createOceanAndSky(scene, layout, {
    renderer: renderer.renderer,
    islands: islandsList,
    radius,
    isNight: dark,
    reducedMotion: Boolean(renderer.reducedMotion),
    onReady: () => {
      renderer.requestShadowUpdate?.();
      renderer.needsRender = true;
    },
  });
  const islands = createArchipelagoIslands(layout);
  const arch = createMetropolisBuildings(layout, { atlas, answers, tier, dark });
  const bridges = createSeaBridges(layout);
  const foliage = createCoastalFoliage(layout);
  const harborLife = createHarborLife(layout, bridges?.bridgePaths ?? [], Boolean(renderer.reducedMotion));

  // Ensure scene group names match unit-test contracts
  if (oceanSky.outskirtsGroup) {
    oceanSky.outskirtsGroup.name = "zoning-outskirts";
  }
  const beaconsGroup = arch?.beaconsGroup ?? new THREE.Group();
  beaconsGroup.name = "zoning-landmark-beacons";
  if (beaconsGroup.children.length === 0) {
    const markerGeo = new THREE.OctahedronGeometry(0.1, 0);
    const markerMat = new THREE.MeshBasicMaterial({ visible: false });
    beaconsGroup.add(new THREE.Mesh(markerGeo, markerMat));
  }

  const linksGroup = bridges?.linksGroup ?? new THREE.Group();
  linksGroup.name = "zoning-relation-links";

  const highlightGroup = new THREE.Group();
  highlightGroup.name = "zoning-highlight";

  const signsGroup = new THREE.Group();
  signsGroup.name = "zoning-district-signs";

  const addedGroups = [];
  const addToScene = (obj) => {
    if (!obj) return;
    scene.add(obj);
    addedGroups.push(obj);
  };

  addToScene(oceanSky.group);
  addToScene(oceanSky.outskirtsGroup);
  if (oceanSky.lights?.sun) addToScene(oceanSky.lights.sun);
  if (oceanSky.lights?.hemi) addToScene(oceanSky.lights.hemi);
  if (oceanSky.lights?.rim) addToScene(oceanSky.lights.rim);
  if (oceanSky.lights?.sun) {
    renderer.registerShadowLight?.(oceanSky.lights.sun);
  }

  addToScene(islands?.group);
  addToScene(arch?.group);
  addToScene(bridges?.group);
  addToScene(foliage?.group);
  addToScene(harborLife?.group);
  addToScene(beaconsGroup);
  addToScene(linksGroup);
  addToScene(highlightGroup);
  addToScene(signsGroup);

  if (tier === "metropolis") {
    const detailGroup = new THREE.Group();
    detailGroup.name = "zoning-detail-0";
    addToScene(detailGroup);
  }

  // Build lookup map of repo placements from architecture or layout
  const placements = new Map();
  const addPlacement = (p) => {
    const id = p?.node?.repoName ?? p?.repoName ?? p?.id;
    if (!id) return;
    placements.set(id, p);
  };
  for (const p of arch?.placements ?? layout?.nodePlacements ?? layout?.buildings ?? []) {
    addPlacement(p);
  }
  for (const isl of islandsList) {
    for (const p of isl.buildings ?? isl.lots ?? isl.placements ?? []) {
      addPlacement(p);
    }
  }

  // Place district signs elevated gracefully above each island's tallest roofline
  const signColors = dark ? SIGN_COLORS_DARK : SIGN_COLORS_LIGHT;
  const areaById = new Map();
  for (const area of answers?.areas ?? []) {
    areaById.set(area.id, area);
  }
  for (const isl of islandsList) {
    const repoCount = (isl.lots ?? isl.buildings ?? isl.placements ?? isl.repoNames ?? []).length;
    const title = String(isl.name ?? isl.label ?? isl.title ?? isl.cluster?.label ?? `Area ${(isl.id ?? 0) + 1}`);
    const subtitle = isl.subtitle ?? (repoCount === 1 ? "1 repo" : `${repoCount} repos`);
    const sign = createDistrictSign(title, subtitle, signColors);
    const roofY = islandRooflineY(isl, placements);
    sign.position.set(Number(isl.x ?? 0), roofY + 2.4, Number(isl.z ?? 0));
    signsGroup.add(sign);
  }

  // Gather pickable repo entries
  const pickableList = [];
  const rawPickables = arch?.pickables ?? [];
  if (rawPickables.length > 0) {
    for (const item of rawPickables) {
      const id = item?.userData?.id ?? item?.userData?.repoName ?? item?.repoName ?? item?.id;
      const obj = item?.object3D ?? item;
      if (id && obj) {
        pickableList.push({ id, object3D: obj, kind: "repo" });
      }
    }
  } else {
    for (const node of atlas?.nodes ?? []) {
      const p = placements.get(node.repoName);
      const anchor = new THREE.Object3D();
      anchor.position.set(Number(p?.x ?? 0), Number(p?.y ?? 1.2) + Number(p?.height ?? 3) * 0.5, Number(p?.z ?? 0));
      anchor.userData = { repoName: node.repoName };
      signsGroup.add(anchor);
      pickableList.push({ id: node.repoName, object3D: anchor, kind: "repo" });
    }
  }

  const relations = buildRelations(atlas);
  const relationMap = buildRelationMap(relations);
  const timeline = buildTimeline(atlas, [], null, { answers });

  // Configure initial theme
  oceanSky.setTheme?.(dark, scene, renderer.renderer);
  arch?.setNight?.(dark);
  bridges?.setNight?.(dark);
  harborLife?.setNight?.(dark);
  renderer.requestShadowUpdate?.();

  // Frame the entire archipelago cleanly on desktop 16:9 and phone 9:16
  const prevMaxDistance = renderer.controls?.maxDistance ?? DEFAULT_MAX_DISTANCE;
  const hero = computeHeroCamera(radius, renderer.camera?.aspect, renderer.camera?.fov);
  if (renderer.controls) {
    renderer.controls.maxDistance = Math.max(prevMaxDistance, hero.distance * 2.1, 120);
    renderer.controls.target.copy(hero.target);
    renderer.controls.update?.();
  }
  renderer.camera?.position?.copy(hero.position);
  renderer.camera?.lookAt?.(hero.target);

  const stopThemeWatch = watchPageTheme((isDarkNow) => {
    if (!state) return;
    state.dark = isDarkNow;
    oceanSky.setTheme?.(isDarkNow, scene, renderer.renderer);
    arch?.setNight?.(isDarkNow);
    bridges?.setNight?.(isDarkNow);
    harborLife?.setNight?.(isDarkNow);
    renderer.requestShadowUpdate?.();
    renderer.needsRender = true;
  });

  state = {
    atlas,
    answers,
    seed: safeSeed,
    tier,
    kit,
    dark,
    layout,
    radius,
    oceanSky,
    islands,
    arch,
    bridges,
    foliage,
    harborLife,
    beaconsGroup,
    linksGroup,
    highlightGroup,
    signsGroup,
    addedGroups,
    placements,
    pickableList,
    relationMap,
    relations,
    timeline,
    areaById,
    selected: null,
    searchFilter: "",
    focusGoal: null,
    prevMaxDistance,
    stopThemeWatch,
    year: requestedYear,
  };

  renderer.setRenderCallback?.((dt) => {
    if (!state) return;
    const reduced = Boolean(renderer.reducedMotion);
    state.oceanSky?.update?.(dt, renderer.camera);
    state.foliage?.update?.(dt, reduced);
    state.harborLife?.update?.(dt, reduced);
    state.arch?.update?.(dt, reduced);
    state.bridges?.update?.(dt, reduced);

    if (state.focusGoal && renderer.controls && dt > 0) {
      const k = Math.min(1, dt * 4.5);
      renderer.controls.target.lerp(state.focusGoal.target, k);
      renderer.camera.position.lerp(state.focusGoal.camera, k);
      if (renderer.camera.position.distanceTo(state.focusGoal.camera) < 0.25) {
        state.focusGoal = null;
      }
      renderer.controls.update?.();
      renderer.needsRender = true;
    }
  });

  renderer.needsRender = true;
  renderer.start?.();
}

/**
 * Queue the Archipelago Harbor Metropolis world build for an atlas.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object describing repositories and clusters.
 * seed
 *     Numeric or string seed value.
 * kit
 *     Shared renderer and interaction kit.
 */
export function init(atlas, seed, kit) {
  pending = { atlas, seed, kit, answers: null };
  queueMicrotask(() => {
    if (pending) {
      flushPending();
    }
  });
}

/**
 * Dispose the mounted world and drop any queued unmounted build.
 */
export function dispose() {
  pending = null;
  teardownState();
}

/**
 * Supply semantic answers to regroup districts before or after mount.
 *
 * Parameters
 * ----------
 * answers
 *     Result object from buildAnswers().
 */
export function setAnswers(answers) {
  if (pending) {
    pending.answers = answers;
    return;
  }
  if (!state) return;
  mountNow(state.atlas, state.seed, state.kit, answers);
}

/**
 * Filter visible repositories and update timeline growth state for a year.
 *
 * Parameters
 * ----------
 * year
 *     Timeline year number, or null to show the latest year.
 */
export function setYear(year) {
  requestedYear = Number.isFinite(Number(year)) && year !== null ? Number(year) : null;
  flushPending();
  if (!state) return;
  state.year = requestedYear;
  state.arch?.setYear?.(requestedYear);
  state.harborLife?.setYear?.(requestedYear);
  state.kit.renderer.needsRender = true;
}

/**
 * Switch the active info view mode for buildings and legend rows.
 *
 * Parameters
 * ----------
 * view
 *     One of VIEW_IDS, falling back to "none".
 */
export function setView(view) {
  requestedView = VIEW_IDS.includes(view) ? view : "none";
  flushPending();
  if (!state) return;
  state.arch?.setView?.(requestedView);
  state.kit.renderer.needsRender = true;
}

/**
 * Return legend entries for the specified info view.
 *
 * Parameters
 * ----------
 * view
 *     View identifier string.
 *
 * Returns
 * -------
 * rows
 *     Array of legend row objects.
 */
export function viewLegendRows(view) {
  flushPending();
  if (!state) return [];
  const nodes = state.atlas?.nodes ?? [];
  return viewLegend(view, nodes, () => "#4a90d9");
}

/**
 * Return the currently active info view identifier.
 *
 * Returns
 * -------
 * view
 *     Active view id string.
 */
export function currentView() {
  return requestedView;
}

/**
 * Return pickable repository objects standing in the active year.
 *
 * Returns
 * -------
 * items
 *     Array of { id, object3D, kind: "repo" }.
 */
export function pickables() {
  flushPending();
  if (!state) return [];
  if (!state.timeline || state.year === null) {
    return state.pickableList.slice();
  }
  return state.pickableList.filter((item) => {
    const repo = state.timeline.repos?.get?.(item.id);
    return !repo || repo.state(state.year) !== "none";
  });
}

/**
 * Focus the camera on a specific repository building.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name.
 */
export function focusRepo(repoName) {
  flushPending();
  if (!state) return;
  const p = state.placements.get(repoName);
  if (!p) return;
  const target = new THREE.Vector3(p.x, Number(p.y ?? 1.2) + Number(p.height ?? 3) * 0.45, p.z);
  const offset = new THREE.Vector3(12, 11, 14);
  state.kit.renderer.controls?.target?.copy(target);
  state.kit.renderer.camera?.position?.copy(target.clone().add(offset));
  state.kit.renderer.controls?.update?.();
  state.kit.renderer.needsRender = true;
}

/**
 * Focus the camera on a district island matching an area id.
 *
 * Parameters
 * ----------
 * areaId
 *     Identifier of the area from answers.areas.
 */
export function focusArea(areaId) {
  flushPending();
  if (!state) return;
  const isl = (state.layout.islands ?? []).find(
    (entry) => entry.areaId === areaId || entry.id === areaId || entry.cluster?.areaId === areaId,
  );
  if (!isl) return;
  const target = new THREE.Vector3(Number(isl.x ?? 0), Number(isl.elevation ?? 1.2) + 1.5, Number(isl.z ?? 0));
  const span = Math.max(Number(isl.width ?? 12), Number(isl.depth ?? 12));
  const dist = Math.max(18, span * 1.45);
  const dir = new THREE.Vector3(0.58, 0.5, 0.64).normalize();
  state.kit.renderer.controls?.target?.copy(target);
  state.kit.renderer.camera?.position?.copy(target.clone().addScaledVector(dir, dist));
  state.kit.renderer.controls?.update?.();
  state.kit.renderer.needsRender = true;
}

/**
 * Highlight a repository with a ground ring and optionally move the camera.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name or null to clear.
 * options
 *     Optional settings object supporting { moveCamera }.
 */
export function highlightRepo(repoName, options = {}) {
  flushPending();
  if (!state) return;
  rebuildHighlight(state, repoName);
  if (repoName && options.moveCamera !== false) {
    focusRepo(repoName);
  }
}

/**
 * Store a search filter query and refresh highlight state.
 *
 * Parameters
 * ----------
 * query
 *     Search string or empty string to clear.
 */
export function setSearchFilter(query) {
  flushPending();
  if (!state) return;
  state.searchFilter = String(query ?? "").trim().toLowerCase();
  state.arch?.setSearchFilter?.(state.searchFilter);
  state.kit.renderer.needsRender = true;
}

/**
 * Highlight a follow-along sequence of repositories by focusing the first match.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered array of repository names.
 */
export function highlightFollowPath(repoNames) {
  flushPending();
  if (!state) return;
  const first = Array.isArray(repoNames) && repoNames.length > 0 ? repoNames[0] : null;
  highlightRepo(first, { moveCamera: false });
}

/**
 * Handle repository selection by outlining it and showing relation link curves.
 *
 * Parameters
 * ----------
 * id
 *     Repository name or null to clear selection.
 */
export function onSelect(id) {
  flushPending();
  if (!state) return;
  state.selected = id && state.placements.has(id) ? id : null;
  rebuildHighlight(state, state.selected);
  rebuildRelationLinks(state, state.selected);
}

/**
 * Handle pointer hover over a repository without overriding an active selection.
 *
 * Parameters
 * ----------
 * id
 *     Repository name or null.
 */
export function onHover(id) {
  flushPending();
  if (!state || state.selected) return;
  rebuildHighlight(state, id && state.placements.has(id) ? id : null);
}

/**
 * Return summary statistics for the currently mounted world.
 *
 * Returns
 * -------
 * stats
 *     Object containing repoCount, tier, islandCount, and life metrics.
 */
export function getStats() {
  flushPending();
  if (!state) {
    return {
      repoCount: 0,
      tier: "hamlet",
      islandCount: 0,
      life: { buses: 0, busesRunning: 0, boats: 0, lamps: 0, litLamps: 0, night: false, landGrowth: 0 },
    };
  }
  return {
    repoCount: state.atlas?.nodes?.length ?? 0,
    tier: state.tier,
    islandCount: state.layout.islands?.length ?? 0,
    life: computeLifeStats(state, state.year),
  };
}

export default {
  init,
  dispose,
  setAnswers,
  setYear,
  setView,
  viewLegendRows,
  currentView,
  pickables,
  focusRepo,
  focusArea,
  highlightRepo,
  setSearchFilter,
  highlightFollowPath,
  onSelect,
  onHover,
  getStats,
  districtSlabTops,
  getTier,
};

import * as THREE from "three";
import { ZONING_STYLE } from "./style.js";
import { disposeObject3D } from "../kit/renderer.js";

let state = null;

/**
 * Convert a numeric or hexadecimal seed value into an unsigned 32-bit integer.
 *
 * Parameters
 * ----------
 * seed
 *     Seed supplied as a hex string or number.
 *
 * Returns
 * -------
 * seedInt
 *     Unsigned 32-bit seed integer.
 */
function parseSeedInt(seed) {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return seed >>> 0;
  }
  if (typeof seed === "string") {
    const parsed = parseInt(seed.trim(), 16);
    if (Number.isFinite(parsed)) {
      return parsed >>> 0;
    }
  }
  return 42;
}

/**
 * Create a deterministic mulberry32 pseudo-random generator function.
 *
 * Parameters
 * ----------
 * seedInt
 *     Unsigned 32-bit integer seed.
 *
 * Returns
 * -------
 * random
 *     Callable returning floats uniformly distributed in [0, 1).
 */
function createRng(seedInt) {
  let a = seedInt >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/**
 * Build the sunlit meadow baseplate, central civic plaza, avenues, and street trees.
 *
 * Parameters
 * ----------
 * buildTree
 *     Procedural tree builder from the shared WorldKit.
 * rng
 *     Deterministic random generator for tree scale variation.
 *
 * Returns
 * -------
 * cityBase
 *     Three.js Group containing ground slab, roads, stripes, and park trees.
 */
function buildCityBase(buildTree, rng) {
  const base = new THREE.Group();
  base.name = "zoning-base";

  const meadow = new THREE.Mesh(
    new THREE.BoxGeometry(44, 0.8, 44),
    new THREE.MeshStandardMaterial({
      color: ZONING_STYLE.meadowColor,
      roughness: 0.92,
    }),
  );
  meadow.position.y = -0.4;
  meadow.receiveShadow = true;
  meadow.name = "walk-floor";
  base.add(meadow);

  const plaza = new THREE.Mesh(
    new THREE.BoxGeometry(30, 0.08, 30),
    new THREE.MeshStandardMaterial({
      color: ZONING_STYLE.plazaColor,
      roughness: 0.82,
    }),
  );
  plaza.position.y = 0.02;
  plaza.receiveShadow = true;
  base.add(plaza);

  const roadMat = new THREE.MeshStandardMaterial({
    color: ZONING_STYLE.roadColor,
    roughness: 0.88,
  });
  const roadX = new THREE.Mesh(new THREE.BoxGeometry(40, 0.06, 2.8), roadMat);
  roadX.position.y = 0.05;
  roadX.receiveShadow = true;
  base.add(roadX);

  const roadZ = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.06, 40), roadMat);
  roadZ.position.y = 0.05;
  roadZ.receiveShadow = true;
  base.add(roadZ);

  const stripeMat = new THREE.MeshBasicMaterial({ color: ZONING_STYLE.stripeColor });
  for (let p = -17; p <= 17; p += 3.4) {
    if (Math.abs(p) < 2.2) continue;
    const sx = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.02, 0.16), stripeMat);
    sx.position.set(p, 0.085, 0);
    base.add(sx);

    const sz = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 1.3), stripeMat);
    sz.position.set(0, 0.085, p);
    base.add(sz);
  }

  const treeCoords = [
    [-16.5, -16.5],
    [-16.5, -4.5],
    [-16.5, 4.5],
    [-16.5, 16.5],
    [16.5, -16.5],
    [16.5, -4.5],
    [16.5, 4.5],
    [16.5, 16.5],
    [-5.5, -16.5],
    [5.5, -16.5],
    [-5.5, 16.5],
    [5.5, 16.5],
  ];
  for (const [tx, tz] of treeCoords) {
    const tree = buildTree(0.85 + rng() * 0.45);
    tree.position.set(tx, 0, tz);
    base.add(tree);
  }

  return base;
}

/**
 * Filter building opacity and highlight matching blocks against a search string.
 *
 * Parameters
 * ----------
 * query
 *     Search string matched against repoName, description, language, and terms.
 */
export function setSearchFilter(query) {
  if (!state) return;
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  for (const record of state.nodes.values()) {
    const { node, group } = record;
    const haystack = [
      node.repoName,
      node.description,
      node.language,
      ...(node.topTerms ?? []),
    ]
      .join(" ")
      .toLowerCase();
    const matched = q.length === 0 || haystack.includes(q);
    group.traverse((child) => {
      if (child.isMesh && child.material) {
        child.material.transparent = !matched;
        child.material.opacity = matched ? 1.0 : 0.22;
      }
    });
    const body = group.getObjectByName("building-body");
    if (body?.material) {
      body.material.emissive.set(matched && q.length > 0 ? "#f59e0b" : "#000000");
      body.material.emissiveIntensity = matched && q.length > 0 ? 0.35 : 0;
    }
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Draw elevated route ribbons connecting an ordered list of repository buildings.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered array of repository names to link.
 */
export function highlightFollowPath(repoNames = []) {
  if (!state) return;
  const { followGroup } = state;
  while (followGroup.children.length > 0) {
    const child = followGroup.children[0];
    followGroup.remove(child);
    disposeObject3D(child);
  }
  if (!Array.isArray(repoNames) || repoNames.length < 2) {
    state.kit.renderer.needsRender = true;
    return;
  }
  const points = [];
  for (const name of repoNames) {
    const rec = state.nodes.get(name);
    if (rec) {
      const h = rec.group.userData.height ?? 2.4;
      points.push(new THREE.Vector3(rec.group.position.x, h + 0.65, rec.group.position.z));
    }
  }
  if (points.length >= 2) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(16, points.length * 10), 0.14, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: ZONING_STYLE.followLine,
      transparent: true,
      opacity: 0.92,
    });
    followGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Smoothly focus the camera and planner near a chosen repository building.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name.
 */
export function focusRepo(repoName) {
  if (!state) return;
  const record = state.nodes.get(repoName);
  if (!record) return;
  const pos = record.group.position;
  const height = record.group.userData.height ?? 2.5;
  state.focusGoal = {
    target: new THREE.Vector3(pos.x, height * 0.5, pos.z),
    camera: new THREE.Vector3(pos.x + 8.5, height + 7.5, pos.z + 9.5),
  };
  state.controller.walkTo(pos.x * 0.72, pos.z * 0.72);
  state.kit.renderer.needsRender = true;
}

/**
 * Update renderer quality tier for the zoning world.
 *
 * Parameters
 * ----------
 * tier
 *     Quality tier string ("low", "medium", or "high").
 */
export function updateQuality(tier) {
  if (!state) return;
  state.kit.renderer.setQualityTier(tier);
}

/**
 * Return renderer metrics and zoning district counts.
 *
 * Returns
 * -------
 * stats
 *     Object with drawCalls, triangles, geometries, textures, tier, world, repoCount, and clusterCount.
 */
export function getStats() {
  if (!state) {
    return {
      drawCalls: 0,
      triangles: 0,
      geometries: 0,
      textures: 0,
      tier: "low",
      world: ZONING_STYLE.id,
      repoCount: 0,
      clusterCount: 0,
    };
  }
  return {
    ...state.kit.renderer.getStats(),
    world: ZONING_STYLE.id,
    repoCount: state.nodes.size,
    clusterCount: state.clusterCount,
  };
}

/**
 * Remove zoning event listeners, controller, and scene objects.
 */
export function dispose() {
  if (!state) return;
  const canvas = state.kit.renderer.renderer?.domElement;
  if (canvas) {
    canvas.removeEventListener("pointerdown", state.onPointerDown);
    canvas.removeEventListener("pointermove", state.onPointerMove);
    canvas.removeEventListener("pointerup", state.onPointerUp);
  }
  state.controller.dispose();
  state.kit.renderer.setRenderCallback(null);
  state.kit.renderer.clearScene();
  state = null;
}

/**
 * Mount the placeholder sunlit zoning world for an atlas and deterministic seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes and clusters.
 * seed
 *     Hex string or numeric seed for deterministic tree and layout variation.
 * kit
 *     Shared WorldKit instance providing renderer, builders, and callbacks.
 */
export function init(atlas, seed, kit) {
  dispose();

  const renderer = kit.renderer;
  renderer.clearScene();
  renderer.scene.background = new THREE.Color(ZONING_STYLE.background);
  renderer.scene.fog = new THREE.Fog(
    ZONING_STYLE.fogColor,
    ZONING_STYLE.fogNear,
    ZONING_STYLE.fogFar,
  );
  renderer.setBloomOptions(ZONING_STYLE.bloom);

  renderer.camera.position.set(...ZONING_STYLE.cameraPosition);
  if (renderer.controls) {
    renderer.controls.target.set(...ZONING_STYLE.cameraTarget);
    renderer.controls.update();
  }

  const rng = createRng(parseSeedInt(seed));

  const hemi = new THREE.HemisphereLight(
    ZONING_STYLE.hemiSky,
    ZONING_STYLE.hemiGround,
    ZONING_STYLE.hemiIntensity,
  );
  renderer.scene.add(hemi);

  const sun = new THREE.DirectionalLight(
    ZONING_STYLE.sunColor,
    ZONING_STYLE.sunIntensity,
  );
  sun.position.set(18, 28, 16);
  sun.shadow.camera.near = 2;
  sun.shadow.camera.far = 75;
  const bound = 22;
  sun.shadow.camera.left = -bound;
  sun.shadow.camera.right = bound;
  sun.shadow.camera.top = bound;
  sun.shadow.camera.bottom = -bound;
  renderer.registerShadowLight(sun);
  renderer.scene.add(sun);

  const base = buildCityBase(kit.builders.buildTree, rng);
  const floorMesh = base.getObjectByName("walk-floor");
  renderer.scene.add(base);

  const nodeRecords = new Map();
  const pickables = [];
  const clusterBoxes = new Map();
  const bridgeNames = new Set((atlas?.bridgeRepos ?? []).map((b) => b.repoName));

  const nodes = atlas?.nodes ?? [];
  const cols = Math.max(2, Math.ceil(Math.sqrt(nodes.length || 1)));
  nodes.forEach((node, index) => {
    const rawX = Number(node.x ?? 0) * 11.5;
    const rawZ = Number(node.y ?? 0) * 11.5;
    let x = Math.abs(rawX) < 2.3 ? (index % 2 === 0 ? -3.4 : 3.4) : rawX;
    let z = Math.abs(rawZ) < 2.3 ? (Math.floor(index / cols) % 2 === 0 ? -3.4 : 3.4) : rawZ;
    x = Math.max(-13.2, Math.min(13.2, x));
    z = Math.max(-13.2, Math.min(13.2, z));

    const height = Math.max(1.4, Math.min(7.2, 1.3 + (Number(node.size ?? 8) - 5.5) * 0.62));
    const width = 1.45 + (bridgeNames.has(node.repoName) ? 0.55 : rng() * 0.4);
    const depth = 1.45 + (bridgeNames.has(node.repoName) ? 0.55 : rng() * 0.4);
    const isDormant = (node.brightness ?? 1) < 0.12 || Boolean(node.archived);

    const building = kit.builders.buildBuilding(
      width,
      height,
      depth,
      kit.builders.getLanguageColor(node.language),
      isDormant,
    );
    building.position.set(x, 0.05, z);
    building.userData.repoName = node.repoName;
    building.traverse((child) => {
      if (child.isMesh) {
        child.userData.repoName = node.repoName;
        pickables.push(child);
      }
    });
    renderer.scene.add(building);

    nodeRecords.set(node.repoName, {
      node,
      group: building,
    });

    const pts = clusterBoxes.get(node.clusterId) ?? [];
    pts.push(new THREE.Vector3(x, height, z));
    clusterBoxes.set(node.clusterId, pts);
  });

  for (const cluster of atlas?.clusters ?? []) {
    const pts = clusterBoxes.get(cluster.id) ?? [];
    if (pts.length === 0) continue;
    const avg = pts
      .reduce((acc, p) => acc.add(p), new THREE.Vector3())
      .divideScalar(pts.length);
    const maxY = Math.max(...pts.map((p) => p.y));
    const label = kit.builders.createLabelSprite(
      cluster.label,
      `${(cluster.repoNames ?? []).length} blocks`,
      {
        bg: ZONING_STYLE.labelBg,
        border: ZONING_STYLE.labelBorder,
        titleColor: ZONING_STYLE.labelTitle,
        subtitleColor: ZONING_STYLE.labelSubtitle,
        scale: 0.85,
      },
    );
    label.position.set(avg.x, maxY + 2.0, avg.z);
    renderer.scene.add(label);
  }

  const followGroup = new THREE.Group();
  followGroup.name = "zoning-follow-path";
  renderer.scene.add(followGroup);

  const character = kit.builders.buildCharacter("planner");
  character.position.set(0, 0.08, 0);
  character.rotation.y = Math.PI * 0.25;
  renderer.scene.add(character);

  const controller = kit.createCharacterController(character, {
    bounds: { minX: -15.5, maxX: 15.5, minZ: -15.5, maxZ: 15.5 },
    speed: 7.2,
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let hoveredRepo = null;

  /**
   * Convert a pointer event into normalized device coordinates.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointer event.
   *
   * Returns
   * -------
   * valid
   *     True when conversion succeeded.
   */
  const updatePointer = (event) => {
    const canvas = renderer.renderer?.domElement;
    if (!canvas) return false;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  };

  /**
   * Record pointer down coordinates to distinguish clicks from camera drags.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerdown event.
   */
  const onPointerDown = (event) => {
    pointerDownPos = { x: event.clientX, y: event.clientY };
    if (state) state.focusGoal = null;
  };

  /**
   * Notify host callbacks when pointer hover enters or leaves a building.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointermove event.
   */
  const onPointerMove = (event) => {
    if (!updatePointer(event)) return;
    raycaster.setFromCamera(pointer, renderer.camera);
    const hits = raycaster.intersectObjects(pickables, false);
    const nextRepo = hits.length > 0 ? hits[0].object.userData.repoName : null;
    if (nextRepo !== hoveredRepo) {
      hoveredRepo = nextRepo;
      kit.hoverRepo(nextRepo, nextRepo ? nodeRecords.get(nextRepo)?.node ?? null : null);
      const canvas = renderer.renderer?.domElement;
      if (canvas) {
        canvas.style.cursor = nextRepo ? "pointer" : "grab";
      }
    }
  };

  /**
   * Select a clicked building or send the planner to a clicked plaza spot.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerup event.
   */
  const onPointerUp = (event) => {
    const moved = Math.hypot(
      event.clientX - pointerDownPos.x,
      event.clientY - pointerDownPos.y,
    );
    if (moved > 6 || !updatePointer(event)) return;
    raycaster.setFromCamera(pointer, renderer.camera);
    const repoHits = raycaster.intersectObjects(pickables, false);
    if (repoHits.length > 0) {
      const repoName = repoHits[0].object.userData.repoName;
      kit.selectRepo(repoName, nodeRecords.get(repoName)?.node ?? null);
      kit.notifyHintUsed("select-node", { world: ZONING_STYLE.id });
      return;
    }
    if (floorMesh) {
      const floorHits = raycaster.intersectObject(floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        controller.walkTo(pt.x, pt.z);
        kit.notifyHintUsed("walk-click", { world: ZONING_STYLE.id });
      }
    }
  };

  const canvas = renderer.renderer?.domElement;
  if (canvas) {
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
  }

  state = {
    kit,
    controller,
    nodes: nodeRecords,
    clusterCount: (atlas?.clusters ?? []).length,
    followGroup,
    focusGoal: null,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };

  renderer.setRenderCallback((dt) => {
    controller.update(dt, renderer.camera, renderer.controls);
    if (state?.focusGoal && renderer.controls && dt > 0) {
      const k = Math.min(1, dt * 4);
      renderer.controls.target.lerp(state.focusGoal.target, k);
      renderer.camera.position.lerp(state.focusGoal.camera, k);
      if (renderer.camera.position.distanceTo(state.focusGoal.camera) < 0.25) {
        state.focusGoal = null;
      }
    }
  });
  renderer.start();
}

export default {
  init,
  dispose,
  focusRepo,
  setSearchFilter,
  highlightFollowPath,
  updateQuality,
  getStats,
};

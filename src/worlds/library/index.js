import * as THREE from "three";
import { LIBRARY_STYLE } from "./style.js";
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
 * Build the warm wooden library floor, plank inlays, central rug, and pendant lamps.
 *
 * Returns
 * -------
 * roomGroup
 *     Three.js Group containing floor meshes and ambient hanging lamps.
 */
function buildLibraryInterior() {
  const room = new THREE.Group();
  room.name = "library-interior";

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(34, 0.4, 28),
    new THREE.MeshStandardMaterial({
      color: LIBRARY_STYLE.floorColor,
      roughness: 0.72,
      metalness: 0.05,
    }),
  );
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  floor.name = "walk-floor";
  room.add(floor);

  const plankMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.floorPlankAccent,
    roughness: 0.85,
  });
  for (let z = -12; z <= 12; z += 3) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(34, 0.02, 0.08), plankMat);
    strip.position.set(0, 0.005, z);
    strip.receiveShadow = true;
    room.add(strip);
  }

  const rugBorder = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 5.6, 0.03, 40),
    new THREE.MeshStandardMaterial({
      color: LIBRARY_STYLE.rugTrim,
      roughness: 0.82,
      metalness: 0.15,
    }),
  );
  rugBorder.position.set(0, 0.015, 2);
  rugBorder.receiveShadow = true;
  room.add(rugBorder);

  const rug = new THREE.Mesh(
    new THREE.CylinderGeometry(5.15, 5.15, 0.04, 40),
    new THREE.MeshStandardMaterial({
      color: LIBRARY_STYLE.rugColor,
      roughness: 0.94,
    }),
  );
  rug.position.set(0, 0.02, 2);
  rug.receiveShadow = true;
  room.add(rug);

  const lampMat = new THREE.MeshStandardMaterial({
    color: "#fef3c7",
    emissive: LIBRARY_STYLE.lampLightColor,
    emissiveIntensity: 1.5,
    roughness: 0.2,
  });
  const cordMat = new THREE.MeshStandardMaterial({
    color: "#2b1d12",
    roughness: 0.6,
    metalness: 0.5,
  });

  for (const x of [-6, 0, 6]) {
    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 4.2, 6),
      cordMat,
    );
    cord.position.set(x, 8.1, -1.5);
    room.add(cord);

    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), lampMat);
    bulb.position.set(x, 5.9, -1.5);
    room.add(bulb);
  }

  return room;
}

/**
 * Create gently drifting warm dust motes inside the reading room.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * dust
 *     Three.js Points cloud representing floating golden dust specks.
 */
function buildDustMotes(rng) {
  const count = 180;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (rng() - 0.5) * 24;
    positions[i * 3 + 1] = 0.8 + rng() * 6.5;
    positions[i * 3 + 2] = (rng() - 0.5) * 18;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: LIBRARY_STYLE.dustColor,
    size: 0.09,
    transparent: true,
    opacity: 0.52,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = "library-dust";
  return points;
}

/**
 * Filter book meshes by matching repository metadata against a search query.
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
    const cover = group.getObjectByName("book-cover");
    if (cover?.material) {
      cover.material.transparent = !matched;
      cover.material.opacity = matched ? 1.0 : 0.2;
      cover.material.emissiveIntensity =
        matched && q.length > 0 ? 0.55 : node.isUncertain ? 0 : 0.08;
    }
    group.position.z = matched && q.length > 0 ? record.baseZ + 0.22 : record.baseZ;
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Draw glowing amber reading threads linking related books in order.
 *
 * Parameters
 * ----------
 * repoNames
 *     Ordered array of repository names to connect.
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
  state.kit.renderer.scene.updateMatrixWorld(true);
  const worldPos = new THREE.Vector3();
  const points = [];
  for (const name of repoNames) {
    const rec = state.nodes.get(name);
    if (rec) {
      rec.group.getWorldPosition(worldPos);
      points.push(worldPos.clone().add(new THREE.Vector3(0, 0.45, 0.25)));
    }
  }
  if (points.length >= 2) {
    const arcPoints = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const mid = a.clone().lerp(b, 0.5);
      mid.y += 1.2;
      mid.z += 1.0;
      arcPoints.push(a, mid, b);
    }
    const curve = new THREE.CatmullRomCurve3(arcPoints);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(16, points.length * 12), 0.06, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: LIBRARY_STYLE.followLine,
      transparent: true,
      opacity: 0.9,
    });
    followGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Smoothly focus the camera and librarian near the shelf containing a repository.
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
  state.kit.renderer.scene.updateMatrixWorld(true);
  const target = new THREE.Vector3();
  record.group.getWorldPosition(target);
  target.y += 0.4;

  const outward = new THREE.Vector3(0, 0, 1);
  if (record.shelf) {
    outward.applyQuaternion(record.shelf.quaternion);
  }
  const camPos = target
    .clone()
    .add(outward.clone().multiplyScalar(5.2))
    .add(new THREE.Vector3(0, 1.5, 0));
  const walkPos = target.clone().add(outward.clone().multiplyScalar(2.6));

  state.focusGoal = { target, camera: camPos };
  state.controller.walkTo(walkPos.x, walkPos.z);
  state.kit.renderer.needsRender = true;
}

/**
 * Update renderer quality tier for the library scene.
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
 * Return renderer metrics and library scene counts.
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
      world: LIBRARY_STYLE.id,
      repoCount: 0,
      clusterCount: 0,
    };
  }
  return {
    ...state.kit.renderer.getStats(),
    world: LIBRARY_STYLE.id,
    repoCount: state.nodes.size,
    clusterCount: state.clusterCount,
  };
}

/**
 * Clean up library event listeners, controller, and scene objects.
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
 * Mount the placeholder library world for an atlas and deterministic seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes and clusters.
 * seed
 *     Hex string or numeric seed for deterministic variation.
 * kit
 *     Shared WorldKit instance providing renderer, builders, and callbacks.
 */
export function init(atlas, seed, kit) {
  dispose();

  const renderer = kit.renderer;
  renderer.clearScene();
  renderer.scene.background = new THREE.Color(LIBRARY_STYLE.background);
  renderer.scene.fog = new THREE.FogExp2(
    LIBRARY_STYLE.fogColor,
    LIBRARY_STYLE.fogDensity,
  );
  renderer.setBloomOptions(LIBRARY_STYLE.bloom);

  renderer.camera.position.set(...LIBRARY_STYLE.cameraPosition);
  if (renderer.controls) {
    renderer.controls.target.set(...LIBRARY_STYLE.cameraTarget);
    renderer.controls.update();
  }

  const rng = createRng(parseSeedInt(seed));
  renderer.scene.add(
    new THREE.AmbientLight(
      LIBRARY_STYLE.ambientColor,
      LIBRARY_STYLE.ambientIntensity,
    ),
  );

  const keyLight = new THREE.DirectionalLight(
    LIBRARY_STYLE.keyLightColor,
    LIBRARY_STYLE.keyLightIntensity,
  );
  keyLight.position.set(6, 15, 10);
  renderer.registerShadowLight(keyLight);
  renderer.scene.add(keyLight);

  const warmLamp = new THREE.PointLight(
    LIBRARY_STYLE.lampLightColor,
    LIBRARY_STYLE.lampLightIntensity,
    38,
  );
  warmLamp.position.set(0, 5.2, -1);
  renderer.scene.add(warmLamp);

  const room = buildLibraryInterior();
  const floorMesh = room.getObjectByName("walk-floor");
  renderer.scene.add(room);

  const dust = buildDustMotes(rng);
  renderer.scene.add(dust);

  const clusters = Array.isArray(atlas?.clusters) && atlas.clusters.length > 0
    ? atlas.clusters
    : [{ id: 0, label: "All books", repoNames: (atlas?.nodes ?? []).map((n) => n.repoName), isDormant: false }];

  const nodeByName = new Map((atlas?.nodes ?? []).map((n) => [n.repoName, n]));
  const bridgeNames = new Set((atlas?.bridgeRepos ?? []).map((b) => b.repoName));
  const nodeRecords = new Map();
  const pickables = [];

  const arcRadius = clusters.length <= 2 ? 7.8 : 9.6;
  const arcSpread = Math.min(Math.PI * 0.9, Math.max(0.55, (clusters.length - 1) * 0.56));

  clusters.forEach((cluster, idx) => {
    const t = clusters.length === 1 ? 0 : idx / (clusters.length - 1) - 0.5;
    const angle = t * arcSpread;
    const shelf = kit.builders.buildBookshelf(6.4, 4.4, 1.25, LIBRARY_STYLE.shelfPalette);
    shelf.position.set(
      Math.sin(angle) * arcRadius,
      0,
      -Math.cos(angle) * arcRadius + 2.5,
    );
    shelf.rotation.y = -angle;
    renderer.scene.add(shelf);

    const plaque = kit.builders.createLabelSprite(
      cluster.label,
      `${(cluster.repoNames ?? []).length} volumes`,
      {
        bg: LIBRARY_STYLE.labelBg,
        border: LIBRARY_STYLE.labelBorder,
        titleColor: LIBRARY_STYLE.labelTitle,
        subtitleColor: LIBRARY_STYLE.labelSubtitle,
        scale: 0.78,
      },
    );
    plaque.position.set(0, 5.15, 0.2);
    shelf.add(plaque);

    const shelfYs = shelf.userData.shelfYs ?? [0.28, 1.2, 2.1, 3.0];
    const rowWidth = (shelf.userData.innerWidth ?? 5.6) - 0.3;
    const startX = -rowWidth / 2;
    let cursorX = startX;
    let rowIdx = 0;

    for (const repoName of cluster.repoNames ?? []) {
      const node = nodeByName.get(repoName);
      if (!node) continue;
      const thickness = Math.min(0.46, Math.max(0.18, 0.16 + (Number(node.size ?? 8) - 6) * 0.032));
      const height = 0.62 + rng() * 0.28;
      if (cursorX + thickness > rowWidth / 2) {
        rowIdx = (rowIdx + 1) % shelfYs.length;
        cursorX = startX;
      }

      const isDormant = Boolean(cluster.isDormant) || (node.brightness ?? 1) < 0.12;
      const hasRibbon = bridgeNames.has(node.repoName) || (node.stars ?? 0) >= 10;
      const book = kit.builders.buildBook(
        thickness,
        height,
        kit.builders.getLanguageColor(node.language),
        hasRibbon,
        isDormant,
      );
      const baseZ = 0.18 + (rng() - 0.5) * 0.08;
      book.position.set(cursorX + thickness / 2, shelfYs[rowIdx], baseZ);
      book.userData.repoName = node.repoName;
      book.traverse((child) => {
        if (child.isMesh) {
          child.userData.repoName = node.repoName;
          pickables.push(child);
        }
      });
      shelf.add(book);

      nodeRecords.set(node.repoName, {
        node,
        group: book,
        shelf,
        baseZ,
      });

      cursorX += thickness + 0.06;
    }
  });

  const followGroup = new THREE.Group();
  followGroup.name = "library-follow-path";
  renderer.scene.add(followGroup);

  const character = kit.builders.buildCharacter("librarian");
  character.position.set(0, 0, 3.2);
  character.rotation.y = Math.PI;
  renderer.scene.add(character);

  const controller = kit.createCharacterController(character, {
    bounds: { minX: -14, maxX: 14, minZ: -8, maxZ: 11 },
    speed: 6.2,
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
   * Record pointer down screen position to avoid click firing after dragging.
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
   * Detect hovered books and forward hover notifications to the host kit.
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
   * Select a clicked book or walk the librarian to a clicked floor location.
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
      kit.notifyHintUsed("select-node", { world: LIBRARY_STYLE.id });
      return;
    }
    if (floorMesh) {
      const floorHits = raycaster.intersectObject(floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        controller.walkTo(pt.x, pt.z);
        kit.notifyHintUsed("walk-click", { world: LIBRARY_STYLE.id });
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
    clusterCount: clusters.length,
    followGroup,
    focusGoal: null,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };

  renderer.setRenderCallback((dt, elapsed) => {
    warmLamp.intensity =
      LIBRARY_STYLE.lampLightIntensity + Math.sin(elapsed * 2.7) * 0.14;
    dust.rotation.y = elapsed * 0.025;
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

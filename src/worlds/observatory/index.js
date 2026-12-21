import * as THREE from "three";
import { OBSERVATORY_STYLE } from "./style.js";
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
 * Build the concentric engraved brass astrolabe deck at ground level.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator for subtle decorative tick marks.
 *
 * Returns
 * -------
 * deckGroup
 *     Three.js Group containing the floor disk, engraved rings, and compass ticks.
 */
function buildAstrolabeDeck(rng) {
  const deckGroup = new THREE.Group();
  deckGroup.name = "observatory-deck";

  const floorGeo = new THREE.CylinderGeometry(18, 19, 0.4, 64);
  const floorMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.deckColor,
    roughness: 0.72,
    metalness: 0.28,
  });
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  floor.name = "walk-floor";
  deckGroup.add(floor);

  const brassMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.ringColor,
    emissive: OBSERVATORY_STYLE.ringColor,
    emissiveIntensity: 0.24,
    roughness: 0.35,
    metalness: 0.78,
  });
  const slateRingMat = new THREE.MeshStandardMaterial({
    color: OBSERVATORY_STYLE.ringSecondary,
    roughness: 0.55,
    metalness: 0.5,
  });

  for (const spec of [
    { r: 5.5, tube: 0.06, mat: slateRingMat },
    { r: 10.5, tube: 0.075, mat: brassMat },
    { r: 15.2, tube: 0.09, mat: brassMat },
    { r: 17.6, tube: 0.14, mat: brassMat },
  ]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(spec.r, spec.tube, 10, 96),
      spec.mat,
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    deckGroup.add(ring);
  }

  const tickGeo = new THREE.BoxGeometry(0.12, 0.04, 0.75);
  for (let i = 0; i < 36; i += 1) {
    const angle = (i / 36) * Math.PI * 2;
    const isCardinal = i % 9 === 0;
    const tick = new THREE.Mesh(tickGeo, i % 3 === 0 ? brassMat : slateRingMat);
    tick.scale.set(isCardinal ? 1.8 : 1, 1, isCardinal ? 1.8 : 0.7 + rng() * 0.2);
    tick.position.set(Math.sin(angle) * 15.2, 0.03, Math.cos(angle) * 15.2);
    tick.rotation.y = angle;
    deckGroup.add(tick);
  }

  const dialRing = new THREE.Mesh(
    new THREE.TorusGeometry(16.6, 0.05, 8, 96),
    brassMat,
  );
  dialRing.rotation.x = Math.PI / 2;
  dialRing.position.y = 0.18;
  dialRing.name = "observatory-outer-ring";
  deckGroup.add(dialRing);

  return deckGroup;
}

/**
 * Create a distant sky dome of subtle twinkling background star points.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator.
 *
 * Returns
 * -------
 * points
 *     Three.js Points cloud surrounding the observatory deck.
 */
function buildStarfield(rng) {
  const count = 420;
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const radius = 38 + rng() * 48;
    const theta = rng() * Math.PI * 2;
    const phi = Math.acos(0.1 + rng() * 0.9);
    positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi) + 2;
    positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: OBSERVATORY_STYLE.starfieldColor,
    size: 0.28,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const points = new THREE.Points(geometry, material);
  points.name = "observatory-starfield";
  return points;
}

/**
 * Compute world coordinates for a repository node inside the observatory.
 *
 * Parameters
 * ----------
 * node
 *     Atlas node object containing normalized x, y, and size fields.
 * rng
 *     Deterministic random generator for altitude variation.
 *
 * Returns
 * -------
 * pos
 *     Three.js Vector3 position above the engraved deck.
 */
function computeStarPosition(node, rng) {
  const x = Number(node.x ?? 0) * 12.5;
  const z = Number(node.y ?? 0) * 12.5;
  const baseHeight = 2.6 + Math.min(4.2, Math.max(0, (Number(node.size ?? 8) - 6) * 0.35));
  const jitter = (rng() - 0.5) * 1.4;
  return new THREE.Vector3(x, Math.max(2.0, baseHeight + jitter), z);
}

/**
 * Apply language color tint and brightness scaling to a star group.
 *
 * Parameters
 * ----------
 * starGroup
 *     Three.js Group returned by buildStar.
 * colorHex
 *     Primary language color string.
 * brightness
 *     Normalized recency score in [0, 1].
 * isUncertain
 *     True when the node is marked uncertain.
 */
function tintStarGroup(starGroup, colorHex, brightness, isUncertain) {
  const tint = new THREE.Color(colorHex);
  const core = starGroup.getObjectByName("star-core");
  const halo = starGroup.getObjectByName("star-halo");
  const intensity = isUncertain ? 0.28 : 0.65 + Math.max(0, brightness) * 1.1;
  if (core?.material) {
    core.material.color.copy(tint).lerp(new THREE.Color("#ffffff"), 0.25);
    core.material.emissive.copy(tint);
    core.material.emissiveIntensity = intensity;
    core.userData.baseIntensity = intensity;
  }
  if (halo?.material) {
    halo.material.color.copy(tint);
    halo.material.opacity = isUncertain ? 0.1 : 0.18 + Math.max(0, brightness) * 0.2;
    halo.userData.baseOpacity = halo.material.opacity;
  }
}

/**
 * Update star mesh opacity and emissive emphasis for an active search query.
 *
 * Parameters
 * ----------
 * query
 *     Plain text search query matched against name, description, language, and terms.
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
    record.filteredOut = !matched;

    const core = group.getObjectByName("star-core");
    const halo = group.getObjectByName("star-halo");
    if (core?.material) {
      core.material.transparent = !matched || Boolean(node.isUncertain);
      core.material.opacity = matched ? (node.isUncertain ? 0.62 : 1.0) : 0.18;
      core.material.emissiveIntensity = matched
        ? (core.userData.baseIntensity ?? 1.0) * (q.length > 0 ? 1.45 : 1.0)
        : 0.08;
    }
    if (halo?.material) {
      halo.material.opacity = matched
        ? (halo.userData.baseOpacity ?? 0.25) * (q.length > 0 ? 1.35 : 1.0)
        : 0.02;
    }
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Draw glowing constellation path lines linking an ordered sequence of repositories.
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
  const points = [];
  for (const name of repoNames) {
    const rec = state.nodes.get(name);
    if (rec) {
      points.push(rec.group.position.clone());
    }
  }
  if (points.length >= 2) {
    const curve = new THREE.CatmullRomCurve3(points);
    const tubeGeo = new THREE.TubeGeometry(curve, Math.max(12, points.length * 10), 0.08, 8, false);
    const tubeMat = new THREE.MeshBasicMaterial({
      color: OBSERVATORY_STYLE.followLine,
      transparent: true,
      opacity: 0.92,
    });
    followGroup.add(new THREE.Mesh(tubeGeo, tubeMat));
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Smoothly focus the camera and astronomer near a target repository star.
 *
 * Parameters
 * ----------
 * repoName
 *     Target repository name in the active atlas.
 */
export function focusRepo(repoName) {
  if (!state) return;
  const record = state.nodes.get(repoName);
  if (!record) return;
  const pos = record.group.position;
  state.focusGoal = {
    target: pos.clone(),
    camera: new THREE.Vector3(pos.x + 4.5, pos.y + 3.2, pos.z + 6.5),
  };
  state.controller.walkTo(pos.x * 0.72, pos.z * 0.72);
  state.selectedRepo = repoName;
  state.kit.renderer.needsRender = true;
}

/**
 * Update renderer quality tier for the observatory scene.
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
 * Return renderer metrics and observatory scene entity counts.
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
      world: OBSERVATORY_STYLE.id,
      repoCount: 0,
      clusterCount: 0,
    };
  }
  return {
    ...state.kit.renderer.getStats(),
    world: OBSERVATORY_STYLE.id,
    repoCount: state.nodes.size,
    clusterCount: state.clusterCount,
  };
}

/**
 * Tear down observatory listeners, controller, and scene objects.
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
 * Mount the placeholder observatory world for an atlas and deterministic seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes and clusters.
 * seed
 *     Hex string or numeric seed for deterministic layout jitter.
 * kit
 *     Shared WorldKit instance providing renderer, builders, and callbacks.
 */
export function init(atlas, seed, kit) {
  dispose();

  const renderer = kit.renderer;
  renderer.clearScene();
  renderer.scene.background = new THREE.Color(OBSERVATORY_STYLE.background);
  renderer.scene.fog = new THREE.FogExp2(
    OBSERVATORY_STYLE.fogColor,
    OBSERVATORY_STYLE.fogDensity,
  );
  renderer.setBloomOptions(OBSERVATORY_STYLE.bloom);

  renderer.camera.position.set(...OBSERVATORY_STYLE.cameraPosition);
  if (renderer.controls) {
    renderer.controls.target.set(...OBSERVATORY_STYLE.cameraTarget);
    renderer.controls.update();
  }

  const rng = createRng(parseSeedInt(seed));
  const ambient = new THREE.AmbientLight(
    OBSERVATORY_STYLE.ambientColor,
    OBSERVATORY_STYLE.ambientIntensity,
  );
  renderer.scene.add(ambient);

  const keyLight = new THREE.DirectionalLight(
    OBSERVATORY_STYLE.keyLightColor,
    OBSERVATORY_STYLE.keyLightIntensity,
  );
  keyLight.position.set(14, 24, 16);
  renderer.registerShadowLight(keyLight);
  renderer.scene.add(keyLight);

  const rimLight = new THREE.PointLight(
    OBSERVATORY_STYLE.accentLightColor,
    OBSERVATORY_STYLE.accentLightIntensity,
    60,
  );
  rimLight.position.set(-12, 8, -10);
  renderer.scene.add(rimLight);

  const deck = buildAstrolabeDeck(rng);
  const floorMesh = deck.getObjectByName("walk-floor");
  const outerRing = deck.getObjectByName("observatory-outer-ring");
  renderer.scene.add(deck);
  renderer.scene.add(buildStarfield(rng));

  const nodeRecords = new Map();
  const pickables = [];
  const clusterPositions = new Map();

  for (const node of atlas?.nodes ?? []) {
    const pos = computeStarPosition(node, rng);
    const scale = 0.72 + Math.min(0.95, Math.max(0, (Number(node.size ?? 8) - 6) * 0.08));
    const starGroup = kit.builders.buildStar(node.shape, node.isUncertain, scale);
    starGroup.position.copy(pos);
    tintStarGroup(
      starGroup,
      kit.builders.getLanguageColor(node.language),
      node.brightness ?? 0.5,
      Boolean(node.isUncertain),
    );
    starGroup.userData.repoName = node.repoName;
    starGroup.traverse((child) => {
      if (child.isMesh) {
        child.userData.repoName = node.repoName;
        pickables.push(child);
      }
    });
    renderer.scene.add(starGroup);

    const pinGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(pos.x, 0.05, pos.z),
      new THREE.Vector3(pos.x, pos.y - 0.3, pos.z),
    ]);
    const pinMat = new THREE.LineBasicMaterial({
      color: OBSERVATORY_STYLE.gridLine,
      transparent: true,
      opacity: 0.42,
    });
    renderer.scene.add(new THREE.Line(pinGeo, pinMat));

    nodeRecords.set(node.repoName, {
      node,
      group: starGroup,
      baseY: pos.y,
      phase: rng() * Math.PI * 2,
      filteredOut: false,
    });

    const bucket = clusterPositions.get(node.clusterId) ?? [];
    bucket.push(pos);
    clusterPositions.set(node.clusterId, bucket);
  }

  for (const cluster of atlas?.clusters ?? []) {
    const pts = clusterPositions.get(cluster.id) ?? [];
    if (pts.length >= 2) {
      const linePts = [];
      for (let i = 0; i < pts.length - 1; i += 1) {
        linePts.push(pts[i], pts[i + 1]);
      }
      const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
      const lineMat = new THREE.LineBasicMaterial({
        color: OBSERVATORY_STYLE.constellationLine,
        transparent: true,
        opacity: 0.36,
      });
      renderer.scene.add(new THREE.LineSegments(lineGeo, lineMat));
    }
    if (pts.length > 0) {
      const avg = pts
        .reduce((acc, p) => acc.add(p), new THREE.Vector3())
        .divideScalar(pts.length);
      const label = kit.builders.createLabelSprite(
        cluster.label,
        `${(cluster.repoNames ?? []).length} repos`,
        {
          bg: OBSERVATORY_STYLE.labelBg,
          border: OBSERVATORY_STYLE.labelBorder,
          titleColor: OBSERVATORY_STYLE.labelTitle,
          subtitleColor: OBSERVATORY_STYLE.labelSubtitle,
          scale: 0.85,
        },
      );
      label.position.set(avg.x, avg.y + 1.85, avg.z);
      renderer.scene.add(label);
    }
  }

  const followGroup = new THREE.Group();
  followGroup.name = "observatory-follow-path";
  renderer.scene.add(followGroup);

  const character = kit.builders.buildCharacter("astronomer");
  character.position.set(0, 0, 6);
  character.rotation.y = Math.PI;
  renderer.scene.add(character);

  const controller = kit.createCharacterController(character, {
    bounds: { minX: -14.5, maxX: 14.5, minZ: -14.5, maxZ: 14.5 },
    speed: 6.5,
  });

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerDownPos = { x: 0, y: 0 };
  let hoveredRepo = null;

  /**
   * Convert a pointer event into normalized device coordinates on the canvas.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointer event on the renderer canvas.
   *
   * Returns
   * -------
   * valid
   *     True when canvas bounds allowed coordinate conversion.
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
   * Store the initial pointer coordinates to separate clicks from orbit drags.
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
   * Report hovered repository names as the pointer sweeps across stars.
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
   * Select a clicked star or walk the astronomer to a clicked deck point.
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
      kit.notifyHintUsed("select-node", { world: OBSERVATORY_STYLE.id });
      return;
    }
    if (floorMesh) {
      const floorHits = raycaster.intersectObject(floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        controller.walkTo(pt.x, pt.z);
        kit.notifyHintUsed("walk-click", { world: OBSERVATORY_STYLE.id });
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
    selectedRepo: null,
    onPointerDown,
    onPointerMove,
    onPointerUp,
  };

  renderer.setRenderCallback((dt, elapsed) => {
    if (outerRing) {
      outerRing.rotation.z = elapsed * 0.04;
    }
    for (const record of nodeRecords.values()) {
      record.group.position.y =
        record.baseY + Math.sin(elapsed * 1.15 + record.phase) * 0.14;
      record.group.rotation.y = elapsed * 0.18 + record.phase;
    }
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

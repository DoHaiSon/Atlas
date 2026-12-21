import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { AtlasData, ClusterNode, StarShape } from "../../semantic/types.js";
import { AstronomerCharacter } from "./character.js";
import {
  createCelestialFloor,
  createLabelSprite,
  createStarGeometry,
  getLanguageColor,
} from "./geometry.js";

const WORLD_EXTENT = 26;
const MAX_DEPENDENCY_EDGES = 80;
const DRAG_CLICK_THRESHOLD_PX = 6;
const DEFAULT_EDGE_COLOR = "#475569";
const FOLLOW_PATH_COLOR = "#fbbf24";

interface StarEntry {
  node: ClusterNode;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  dropLine: THREE.Line;
  dropLineMat: THREE.LineBasicMaterial;
  questionSprite: THREE.Sprite | null;
  position: THREE.Vector3;
  baseScale: number;
  baseEmissiveIntensity: number;
  baseOpacity: number;
  pushedYear: number | null;
  matchesSearch: boolean;
  visibleByYear: boolean;
}

interface EdgeEntry {
  line: THREE.Line;
  material: THREE.LineBasicMaterial;
  source: string;
  target: string;
  baseOpacity: number;
}

interface ClusterVisualEntry {
  repoNames: string[];
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  constellationLines: THREE.LineSegments | null;
  constellationMat: THREE.LineBasicMaterial | null;
  labelSprite: THREE.Sprite | null;
  baseHaloOpacity: number;
}

function clampUnit(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(-1, Math.min(1, value));
}

function mapNodePosition(node: ClusterNode): THREE.Vector3 {
  const x = clampUnit(node.x) * WORLD_EXTENT;
  const z = clampUnit(node.y) * WORLD_EXTENT;
  const clampedBrightness = Math.max(0, Math.min(1, node.brightness));
  const y = 0.6 + clampedBrightness * 1.8;
  return new THREE.Vector3(x, y, z);
}

function parseNodeYear(pushedAt: string): number | null {
  if (!pushedAt) {
    return null;
  }
  const timestamp = Date.parse(pushedAt);
  if (Number.isFinite(timestamp)) {
    return new Date(timestamp).getUTCFullYear();
  }
  const prefix = Number.parseInt(pushedAt.slice(0, 4), 10);
  return Number.isFinite(prefix) ? prefix : null;
}

function disposeGroupContents(group: THREE.Group): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  group.traverse((obj) => {
    const withGeo = obj as { geometry?: THREE.BufferGeometry };
    if (withGeo.geometry) {
      geometries.add(withGeo.geometry);
    }
    const withMat = obj as { material?: THREE.Material | THREE.Material[] };
    if (withMat.material) {
      const matList = Array.isArray(withMat.material) ? withMat.material : [withMat.material];
      for (const mat of matList) {
        materials.add(mat);
        const texturedMat = mat as THREE.Material & { map?: THREE.Texture | null };
        if (texturedMat.map) {
          textures.add(texturedMat.map);
        }
      }
    }
  });

  group.clear();

  for (const tex of textures) {
    tex.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
}

function createStarfieldPoints(): THREE.Points {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);

  const palette = [
    new THREE.Color("#e2e8f0"),
    new THREE.Color("#bfdbfe"),
    new THREE.Color("#93c5fd"),
    new THREE.Color("#fde68a"),
    new THREE.Color("#cbd5e1"),
  ];

  // Deterministic pseudo-random scatter so the night dome feels stable across reloads
  let seed = 1337;
  const rand = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < count; i += 1) {
    const radius = 68 + rand() * 78;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(rand() * 1.15 - 0.15);

    const sinPhi = Math.sin(phi);
    positions[i * 3] = radius * sinPhi * Math.cos(theta);
    positions[i * 3 + 1] = radius * Math.cos(phi) + 4;
    positions[i * 3 + 2] = radius * sinPhi * Math.sin(theta);

    const color = palette[Math.floor(rand() * palette.length)];
    const intensity = 0.45 + rand() * 0.55;
    colors[i * 3] = color.r * intensity;
    colors[i * 3 + 1] = color.g * intensity;
    colors[i * 3 + 2] = color.b * intensity;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 0.48,
    vertexColors: true,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    sizeAttenuation: true,
  });

  return new THREE.Points(geometry, material);
}

/**
 * Interactive Three.js midnight-blue celestial observatory rendering an Atlas dataset.
 */
export class ObservatoryWorld {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly character: AstronomerCharacter;
  private readonly floorHitMesh: THREE.Object3D | null;

  private readonly starsGroup = new THREE.Group();
  private readonly clustersGroup = new THREE.Group();
  private readonly edgesGroup = new THREE.Group();
  private readonly followPathGroup = new THREE.Group();
  private readonly starfield: THREE.Points;

  private readonly selectionRing: THREE.Mesh;
  private readonly selectionRingMat: THREE.MeshBasicMaterial;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly cameraForward = new THREE.Vector3();

  private readonly starEntries = new Map<string, StarEntry>();
  private readonly starMeshes: THREE.Mesh[] = [];
  private readonly edgeEntries: EdgeEntry[] = [];
  private readonly clusterEntries: ClusterVisualEntry[] = [];

  private searchQuery = "";
  private timelineMaxYear: number | null = null;
  private hoveredRepo: string | null = null;
  private selectedRepo: string | null = null;
  private pendingCameraTarget: THREE.Vector3 | null = null;

  private selectCallback: ((node: ClusterNode | null) => void) | null = null;
  private hoverCallback:
    | ((node: ClusterNode | null, screenPos: { x: number; y: number }) => void)
    | null = null;

  private pointerDownPos: { x: number; y: number } | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private animationFrameId: number | null = null;
  private lastFrameTime = performance.now();
  private elapsed = 0;
  private disposed = false;

  private readonly onResize = (): void => {
    if (this.disposed) {
      return;
    }
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  };

  private readonly onControlsStart = (): void => {
    // Stop automatic focus panning as soon as the user grabs the camera
    this.pendingCameraTarget = null;
  };

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return;
    }
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (this.disposed) {
      return;
    }
    this.updatePointerNdc(event);
    const hitEntry = this.raycastVisibleStar();
    const nextHover = hitEntry ? hitEntry.node.repoName : null;

    this.renderer.domElement.style.cursor = hitEntry ? "pointer" : "";

    if (hitEntry) {
      this.hoveredRepo = nextHover;
      this.applyNodeVisualStates();
      this.hoverCallback?.(hitEntry.node, { x: event.clientX, y: event.clientY });
    } else if (this.hoveredRepo !== null) {
      this.hoveredRepo = null;
      this.applyNodeVisualStates();
      this.hoverCallback?.(null, { x: event.clientX, y: event.clientY });
    }
  };

  private readonly onPointerLeave = (): void => {
    if (this.hoveredRepo !== null) {
      this.hoveredRepo = null;
      this.applyNodeVisualStates();
      this.hoverCallback?.(null, { x: 0, y: 0 });
    }
    this.renderer.domElement.style.cursor = "";
    this.pointerDownPos = null;
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (this.disposed || event.button !== 0 || !this.pointerDownPos) {
      this.pointerDownPos = null;
      return;
    }
    const movedDist = Math.hypot(
      event.clientX - this.pointerDownPos.x,
      event.clientY - this.pointerDownPos.y,
    );
    this.pointerDownPos = null;

    if (movedDist >= DRAG_CLICK_THRESHOLD_PX) {
      return;
    }

    this.updatePointerNdc(event);
    const hitStar = this.raycastVisibleStar();
    if (hitStar) {
      this.selectedRepo = hitStar.node.repoName;
      this.updateSelectionRing();
      this.applyNodeVisualStates();
      this.selectCallback?.(hitStar.node);
      return;
    }

    // Empty floor click walks the astronomer there and clears selection
    if (this.floorHitMesh) {
      this.raycaster.setFromCamera(this.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObject(this.floorHitMesh, false);
      if (hits.length > 0) {
        const point = hits[0].point;
        this.character.walkTo(point.x, point.z);
        if (this.selectedRepo !== null) {
          this.selectedRepo = null;
          this.updateSelectionRing();
          this.applyNodeVisualStates();
          this.selectCallback?.(null);
        }
      }
    }
  };

  constructor(container: HTMLElement) {
    this.container = container;

    const width = Math.max(1, container.clientWidth || 800);
    const height = Math.max(1, container.clientHeight || 600);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.domElement.style.display = "block";
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color("#070d1a");
    this.scene.fog = new THREE.FogExp2("#070d1a", 0.0085);

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 260);
    this.camera.position.set(0, 23, 33);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 76;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI * 0.465;
    this.controls.target.set(0, 0.6, 0);
    this.controls.addEventListener("start", this.onControlsStart);
    this.controls.update();

    // Balanced cool skylight with subtle warm rim fill
    const hemiLight = new THREE.HemisphereLight("#7aa2f7", "#0f172a", 0.88);
    this.scene.add(hemiLight);

    const ambientLight = new THREE.AmbientLight("#334155", 0.45);
    this.scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight("#e2e8f0", 1.15);
    keyLight.position.set(18, 34, 22);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight("#f59e0b", 0.34);
    rimLight.position.set(-22, 16, -18);
    this.scene.add(rimLight);

    this.starfield = createStarfieldPoints();
    this.scene.add(this.starfield);

    const floor = createCelestialFloor();
    this.floorHitMesh = floor.getObjectByName("observatory-floor-disc") ?? null;
    this.scene.add(floor);

    this.clustersGroup.name = "atlas-clusters";
    this.edgesGroup.name = "atlas-dependency-edges";
    this.followPathGroup.name = "atlas-follow-path";
    this.starsGroup.name = "atlas-stars";
    this.scene.add(this.clustersGroup);
    this.scene.add(this.edgesGroup);
    this.scene.add(this.followPathGroup);
    this.scene.add(this.starsGroup);

    const selRingGeo = new THREE.RingGeometry(0.92, 1.12, 36);
    this.selectionRingMat = new THREE.MeshBasicMaterial({
      color: "#fbbf24",
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(selRingGeo, this.selectionRingMat);
    this.selectionRing.rotation.x = -Math.PI / 2;
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.character = new AstronomerCharacter();
    this.scene.add(this.character.group);
    this.scene.add(this.character.targetMarker);
    this.character.attachKeyboard();

    const canvas = this.renderer.domElement;
    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerleave", this.onPointerLeave);
    canvas.addEventListener("pointerup", this.onPointerUp);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(container);
    }
    window.addEventListener("resize", this.onResize);

    this.lastFrameTime = performance.now();
    this.animate();
  }

  /**
   * Populates the observatory with stars, cluster constellations, halos, labels, and dependency arcs.
   */
  public setAtlas(atlas: AtlasData): void {
    this.clearDynamicGroups();

    for (const node of atlas.nodes) {
      const shape: StarShape = node.shape;
      const geometry = createStarGeometry(shape, node.isUncertain);
      const colorHex = getLanguageColor(node.language);
      const baseOpacity = node.isUncertain ? 0.42 : 0.94;
      const baseEmissiveIntensity = node.isUncertain
        ? 0.16 + node.brightness * 0.32
        : 0.25 + node.brightness * 0.9;

      const material = new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: baseEmissiveIntensity,
        roughness: node.isUncertain ? 0.72 : 0.26,
        metalness: node.isUncertain ? 0.1 : 0.42,
        wireframe: node.isUncertain,
        transparent: true,
        opacity: baseOpacity,
      });

      const position = mapNodePosition(node);
      const baseScale = 0.55 + Math.min(1.1, node.size * 0.12);

      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.copy(position);
      mesh.scale.setScalar(baseScale);
      mesh.userData.repoName = node.repoName;
      this.starsGroup.add(mesh);
      this.starMeshes.push(mesh);

      // Vertical floor pin tying each floating star down to its astrolabe coordinate
      const dropGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(position.x, 0.015, position.z),
        new THREE.Vector3(position.x, position.y, position.z),
      ]);
      const dropLineMat = new THREE.LineBasicMaterial({
        color: node.isUncertain ? "#475569" : colorHex,
        transparent: true,
        opacity: node.isUncertain ? 0.08 : 0.15,
      });
      const dropLine = new THREE.Line(dropGeo, dropLineMat);
      this.starsGroup.add(dropLine);

      let questionSprite: THREE.Sprite | null = null;
      if (node.isUncertain) {
        questionSprite = createLabelSprite("?", undefined, "#94a3b8");
        questionSprite.position.set(position.x, position.y + baseScale * 0.85 + 0.42, position.z);
        questionSprite.scale.multiplyScalar(0.62);
        this.starsGroup.add(questionSprite);
      }

      this.starEntries.set(node.repoName, {
        node,
        mesh,
        material,
        dropLine,
        dropLineMat,
        questionSprite,
        position,
        baseScale,
        baseEmissiveIntensity,
        baseOpacity,
        pushedYear: parseNodeYear(node.pushedAt),
        matchesSearch: true,
        visibleByYear: true,
      });
    }

    // Build cluster constellation lines, floor halo rings, and keyword labels
    for (const cluster of atlas.clusters) {
      const members = cluster.repoNames
        .map((name) => this.starEntries.get(name))
        .filter((entry): entry is StarEntry => entry !== undefined);

      if (members.length === 0) {
        continue;
      }

      const centroidX = clampUnit(cluster.centroid.x) * WORLD_EXTENT;
      const centroidZ = clampUnit(cluster.centroid.y) * WORLD_EXTENT;
      let sumY = 0;
      let maxY = 0;
      let maxDist = 0;
      const langCounts = new Map<string, number>();

      for (const entry of members) {
        sumY += entry.position.y;
        if (entry.position.y > maxY) {
          maxY = entry.position.y;
        }
        const dist = Math.hypot(entry.position.x - centroidX, entry.position.z - centroidZ);
        if (dist > maxDist) {
          maxDist = dist;
        }
        if (entry.node.language) {
          langCounts.set(
            entry.node.language,
            (langCounts.get(entry.node.language) ?? 0) + 1,
          );
        }
      }

      let dominantColor = cluster.isUncertain ? "#64748b" : "#38bdf8";
      let bestCount = 0;
      for (const [lang, count] of langCounts.entries()) {
        if (count > bestCount) {
          bestCount = count;
          dominantColor = getLanguageColor(lang);
        }
      }

      const centroidY = sumY / members.length;
      const haloRadius = Math.max(2.2, Math.min(13, maxDist + 1.4));
      const baseHaloOpacity = cluster.isUncertain ? 0.1 : 0.2;

      const haloGeo = new THREE.RingGeometry(Math.max(0.4, haloRadius - 0.16), haloRadius, 64);
      const haloMat = new THREE.MeshBasicMaterial({
        color: dominantColor,
        transparent: true,
        opacity: baseHaloOpacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.rotation.x = -Math.PI / 2;
      haloMesh.position.set(centroidX, 0.025, centroidZ);
      this.clustersGroup.add(haloMesh);

      let constellationLines: THREE.LineSegments | null = null;
      let constellationMat: THREE.LineBasicMaterial | null = null;
      if (members.length > 0) {
        const linePositions: number[] = [];
        for (const entry of members) {
          linePositions.push(
            entry.position.x,
            entry.position.y,
            entry.position.z,
            centroidX,
            centroidY,
            centroidZ,
          );
        }
        const constGeo = new THREE.BufferGeometry();
        constGeo.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
        constellationMat = new THREE.LineBasicMaterial({
          color: dominantColor,
          transparent: true,
          opacity: cluster.isUncertain ? 0.1 : 0.26,
        });
        constellationLines = new THREE.LineSegments(constGeo, constellationMat);
        this.clustersGroup.add(constellationLines);
      }

      let labelSprite: THREE.Sprite | null = null;
      if (!cluster.isUncertain) {
        const keywordsText =
          cluster.keywords.length > 0
            ? cluster.keywords.slice(0, 3).join(", ")
            : cluster.labelVi;
        const confidenceText = `${Math.round(cluster.confidence * 100)}%`;
        labelSprite = createLabelSprite(keywordsText, confidenceText, dominantColor);
        labelSprite.position.set(centroidX, maxY + 2.1, centroidZ);
        this.clustersGroup.add(labelSprite);
      }

      this.clusterEntries.push({
        repoNames: cluster.repoNames,
        haloMesh,
        haloMat,
        constellationLines,
        constellationMat,
        labelSprite,
        baseHaloOpacity,
      });
    }

    // Build top 80 dependency arcs as subtle curved lines
    const sortedEdges = [...atlas.dependencyEdges]
      .sort((a, b) => b.jaccard - a.jaccard)
      .slice(0, MAX_DEPENDENCY_EDGES);

    for (const edge of sortedEdges) {
      const fromEntry = this.starEntries.get(edge.source);
      const toEntry = this.starEntries.get(edge.target);
      if (!fromEntry || !toEntry || edge.source === edge.target) {
        continue;
      }

      const mid = fromEntry.position.clone().lerp(toEntry.position, 0.5);
      const dist = fromEntry.position.distanceTo(toEntry.position);
      mid.y = Math.max(fromEntry.position.y, toEntry.position.y) + 1.0 + Math.min(4.2, dist * 0.1);

      const curve = new THREE.QuadraticBezierCurve3(fromEntry.position, mid, toEntry.position);
      const points = curve.getPoints(20);
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const baseOpacity = Math.min(0.4, 0.14 + edge.jaccard * 0.24);
      const material = new THREE.LineBasicMaterial({
        color: DEFAULT_EDGE_COLOR,
        transparent: true,
        opacity: baseOpacity,
      });
      const line = new THREE.Line(geometry, material);
      this.edgesGroup.add(line);

      this.edgeEntries.push({
        line,
        material,
        source: edge.source,
        target: edge.target,
        baseOpacity,
      });
    }

    if (this.selectedRepo && !this.starEntries.has(this.selectedRepo)) {
      this.selectedRepo = null;
    }
    this.updateSelectionRing();
    this.recomputeFilters();
  }

  /**
   * Highlights stars matching name, top terms, Vietnamese type label, or language and dims others.
   */
  public setSearchFilter(query: string): void {
    this.searchQuery = query.trim().toLowerCase();
    this.recomputeFilters();
  }

  /**
   * Hides stars pushed after the selected year, or displays all years when null.
   */
  public setTimelineYear(maxYear: number | null): void {
    this.timelineMaxYear = maxYear;
    this.recomputeFilters();
  }

  /**
   * Draws golden path arcs from one repository to related repositories and walks toward the first.
   */
  public highlightFollowPath(fromRepo: string, relatedRepos: string[]): void {
    disposeGroupContents(this.followPathGroup);

    const fromEntry = this.starEntries.get(fromRepo);
    if (!fromEntry || relatedRepos.length === 0) {
      return;
    }

    const validTargets = relatedRepos
      .filter((name) => name !== fromRepo)
      .map((name) => this.starEntries.get(name))
      .filter((entry): entry is StarEntry => entry !== undefined);

    if (validTargets.length === 0) {
      return;
    }

    const sourceGeo = new THREE.RingGeometry(0.8, 1.04, 28);
    const sourceMat = new THREE.MeshBasicMaterial({
      color: FOLLOW_PATH_COLOR,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sourceBeacon = new THREE.Mesh(sourceGeo, sourceMat);
    sourceBeacon.rotation.x = -Math.PI / 2;
    sourceBeacon.position.set(fromEntry.position.x, 0.05, fromEntry.position.z);
    this.followPathGroup.add(sourceBeacon);

    const beaconGeo = new THREE.SphereGeometry(0.18, 12, 12);
    const beaconMat = new THREE.MeshBasicMaterial({ color: FOLLOW_PATH_COLOR });
    const targetRingGeo = new THREE.RingGeometry(0.65, 0.84, 24);

    for (const targetEntry of validTargets) {
      const dist = fromEntry.position.distanceTo(targetEntry.position);
      const mid = fromEntry.position.clone().lerp(targetEntry.position, 0.5);
      mid.y = Math.max(fromEntry.position.y, targetEntry.position.y) + 1.6 + Math.min(5, dist * 0.14);

      const curve = new THREE.QuadraticBezierCurve3(fromEntry.position, mid, targetEntry.position);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(32));
      const lineMat = new THREE.LineBasicMaterial({
        color: FOLLOW_PATH_COLOR,
        transparent: true,
        opacity: 0.95,
      });
      this.followPathGroup.add(new THREE.Line(lineGeo, lineMat));

      // Subtle glowing midpoint bead and target ring so highlighted arcs remain unmistakable
      const midBeacon = new THREE.Mesh(beaconGeo, beaconMat);
      midBeacon.position.copy(mid);
      this.followPathGroup.add(midBeacon);

      const targetRing = new THREE.Mesh(targetRingGeo, sourceMat);
      targetRing.rotation.x = -Math.PI / 2;
      targetRing.position.set(targetEntry.position.x, 0.048, targetEntry.position.z);
      this.followPathGroup.add(targetRing);
    }

    const firstTargetEntry = validTargets[0];
    const dx = fromEntry.position.x - firstTargetEntry.position.x;
    const dz = fromEntry.position.z - firstTargetEntry.position.z;
    const dist = Math.hypot(dx, dz);
    const offset = Math.min(1.9, dist * 0.3);
    const walkX =
      dist > 0.01 ? firstTargetEntry.position.x + (dx / dist) * offset : firstTargetEntry.position.x;
    const walkZ =
      dist > 0.01 ? firstTargetEntry.position.z + (dz / dist) * offset : firstTargetEntry.position.z + 1.8;
    this.character.walkTo(walkX, walkZ);
  }

  /**
   * Walks the astronomer near the chosen star and smoothly pans the camera target toward it.
   */
  public focusRepo(repoName: string): void {
    const entry = this.starEntries.get(repoName);
    if (!entry) {
      return;
    }

    const currentPos = this.character.getPosition();
    const dx = currentPos.x - entry.position.x;
    const dz = currentPos.z - entry.position.z;
    const dist = Math.hypot(dx, dz);
    const stopDistance = 2.1;
    const walkX =
      dist > 0.05 ? entry.position.x + (dx / dist) * stopDistance : entry.position.x;
    const walkZ =
      dist > 0.05 ? entry.position.z + (dz / dist) * stopDistance : entry.position.z + stopDistance;

    this.character.walkTo(walkX, walkZ);
    this.pendingCameraTarget = entry.position.clone();
    this.selectedRepo = repoName;
    this.updateSelectionRing();
    this.applyNodeVisualStates();
  }

  /**
   * Registers a callback invoked when the user clicks a star or clears selection on the floor.
   */
  public onStarSelect(cb: (node: ClusterNode | null) => void): void {
    this.selectCallback = cb;
  }

  /**
   * Registers a callback invoked as pointer hover enters, moves across, or leaves stars.
   */
  public onStarHover(
    cb: (node: ClusterNode | null, screenPos: { x: number; y: number }) => void,
  ): void {
    this.hoverCallback = cb;
  }

  /**
   * Stops animation, removes listeners, and disposes renderer and scene GPU resources.
   */
  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;

    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    window.removeEventListener("resize", this.onResize);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerleave", this.onPointerLeave);
    canvas.removeEventListener("pointerup", this.onPointerUp);

    this.controls.removeEventListener("start", this.onControlsStart);
    this.controls.dispose();
    this.character.dispose();

    disposeGroupContents(this.starsGroup);
    disposeGroupContents(this.clustersGroup);
    disposeGroupContents(this.edgesGroup);
    disposeGroupContents(this.followPathGroup);
    this.starEntries.clear();
    this.starMeshes.length = 0;
    this.edgeEntries.length = 0;
    this.clusterEntries.length = 0;

    this.starfield.geometry.dispose();
    (this.starfield.material as THREE.Material).dispose();
    this.selectionRing.geometry.dispose();
    this.selectionRingMat.dispose();

    const floorObj = this.scene.getObjectByName("celestial-floor");
    if (floorObj instanceof THREE.Group) {
      disposeGroupContents(floorObj);
    }

    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }

  private clearDynamicGroups(): void {
    disposeGroupContents(this.starsGroup);
    disposeGroupContents(this.clustersGroup);
    disposeGroupContents(this.edgesGroup);
    disposeGroupContents(this.followPathGroup);
    this.starEntries.clear();
    this.starMeshes.length = 0;
    this.edgeEntries.length = 0;
    this.clusterEntries.length = 0;
    this.hoveredRepo = null;
  }

  private recomputeFilters(): void {
    const query = this.searchQuery;
    const maxYear = this.timelineMaxYear;

    for (const entry of this.starEntries.values()) {
      const node = entry.node;
      const visibleByYear =
        maxYear === null || entry.pushedYear === null || entry.pushedYear <= maxYear;
      entry.visibleByYear = visibleByYear;

      if (!query) {
        entry.matchesSearch = true;
      } else {
        const haystacks = [
          node.repoName,
          node.typeLabelVi,
          node.language ?? "",
          ...node.topTerms,
        ];
        entry.matchesSearch = haystacks.some((value) =>
          value.toLowerCase().includes(query),
        );
      }
    }

    this.applyNodeVisualStates();
    this.applyEdgeAndClusterStates();
    this.updateSelectionRing();
  }

  private applyNodeVisualStates(): void {
    const hasSearch = this.searchQuery.length > 0;

    for (const entry of this.starEntries.values()) {
      const visible = entry.visibleByYear;
      entry.mesh.visible = visible;
      entry.dropLine.visible = visible;
      if (entry.questionSprite) {
        entry.questionSprite.visible = visible;
      }

      if (!visible) {
        continue;
      }

      const isHovered = this.hoveredRepo === entry.node.repoName;
      const isSelected = this.selectedRepo === entry.node.repoName;
      const dimmedBySearch = hasSearch && !entry.matchesSearch;

      if (dimmedBySearch) {
        entry.material.opacity = Math.min(0.14, entry.baseOpacity * 0.2);
        entry.material.emissiveIntensity = 0.05;
        entry.dropLineMat.opacity = 0.03;
        entry.mesh.scale.setScalar(entry.baseScale * 0.85);
        if (entry.questionSprite) {
          (entry.questionSprite.material as THREE.SpriteMaterial).opacity = 0.16;
        }
      } else {
        const boost = isSelected ? 0.65 : isHovered ? 0.45 : hasSearch ? 0.3 : 0;
        const scaleMult = isSelected ? 1.24 : isHovered ? 1.16 : hasSearch ? 1.12 : 1.0;
        entry.material.opacity = Math.min(1, entry.baseOpacity + (boost > 0 ? 0.2 : 0));
        entry.material.emissiveIntensity = entry.baseEmissiveIntensity + boost;
        entry.dropLineMat.opacity = isSelected || isHovered ? 0.42 : entry.node.isUncertain ? 0.08 : 0.15;
        entry.mesh.scale.setScalar(entry.baseScale * scaleMult);
        if (entry.questionSprite) {
          (entry.questionSprite.material as THREE.SpriteMaterial).opacity = 0.92;
        }
      }
    }
  }

  private applyEdgeAndClusterStates(): void {
    const hasSearch = this.searchQuery.length > 0;

    for (const edge of this.edgeEntries) {
      const fromEntry = this.starEntries.get(edge.source);
      const toEntry = this.starEntries.get(edge.target);
      if (!fromEntry || !toEntry) {
        edge.line.visible = false;
        continue;
      }
      const visible = fromEntry.visibleByYear && toEntry.visibleByYear;
      edge.line.visible = visible;
      if (!visible) {
        continue;
      }
      if (hasSearch) {
        const bothMatch = fromEntry.matchesSearch && toEntry.matchesSearch;
        const oneMatch = fromEntry.matchesSearch || toEntry.matchesSearch;
        edge.material.opacity = bothMatch
          ? Math.min(0.6, edge.baseOpacity * 2.1)
          : oneMatch
            ? edge.baseOpacity * 0.45
            : 0.03;
      } else {
        edge.material.opacity = edge.baseOpacity;
      }
    }

    for (const cluster of this.clusterEntries) {
      let anyVisible = false;
      let anyMatched = false;
      for (const name of cluster.repoNames) {
        const entry = this.starEntries.get(name);
        if (entry?.visibleByYear) {
          anyVisible = true;
          if (entry.matchesSearch) {
            anyMatched = true;
          }
        }
      }

      cluster.haloMesh.visible = anyVisible;
      if (cluster.constellationLines) {
        cluster.constellationLines.visible = anyVisible;
      }
      if (cluster.labelSprite) {
        cluster.labelSprite.visible = anyVisible;
      }

      if (!anyVisible) {
        continue;
      }

      const dimCluster = hasSearch && !anyMatched;
      cluster.haloMat.opacity = dimCluster ? cluster.baseHaloOpacity * 0.25 : cluster.baseHaloOpacity;
      if (cluster.constellationMat) {
        cluster.constellationMat.opacity = dimCluster ? 0.04 : 0.24;
      }
      if (cluster.labelSprite) {
        (cluster.labelSprite.material as THREE.SpriteMaterial).opacity = dimCluster ? 0.22 : 1;
      }
    }
  }

  private updateSelectionRing(): void {
    if (!this.selectedRepo) {
      this.selectionRing.visible = false;
      return;
    }
    const entry = this.starEntries.get(this.selectedRepo);
    if (!entry || !entry.visibleByYear) {
      this.selectionRing.visible = false;
      return;
    }
    this.selectionRing.position.set(entry.position.x, 0.032, entry.position.z);
    this.selectionRing.scale.setScalar(entry.baseScale);
    this.selectionRing.visible = true;
  }

  private updatePointerNdc(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    this.pointerNdc.x = ((event.clientX - rect.left) / width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / height) * 2 + 1;
  }

  private raycastVisibleStar(): StarEntry | null {
    const visibleMeshes = this.starMeshes.filter((mesh) => mesh.visible);
    if (visibleMeshes.length === 0) {
      return null;
    }
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(visibleMeshes, false);
    if (hits.length === 0) {
      return null;
    }
    const repoName = hits[0].object.userData.repoName;
    if (typeof repoName !== "string") {
      return null;
    }
    return this.starEntries.get(repoName) ?? null;
  }

  private readonly animate = (): void => {
    if (this.disposed) {
      return;
    }
    this.animationFrameId = requestAnimationFrame(this.animate);

    const now = performance.now();
    const dt = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0), 0.1);
    this.lastFrameTime = now;
    this.elapsed += dt;

    // Orient WASD relative to the current horizontal view direction
    this.camera.getWorldDirection(this.cameraForward);
    this.character.setMoveBasis(this.cameraForward.x, this.cameraForward.z);
    this.character.update(dt);

    // Smoothly pan camera target after focusRepo() without locking out the user
    if (this.pendingCameraTarget) {
      const alpha = Math.min(1, dt * 4.5);
      this.controls.target.lerp(this.pendingCameraTarget, alpha);
      if (this.controls.target.distanceTo(this.pendingCameraTarget) < 0.06) {
        this.controls.target.copy(this.pendingCameraTarget);
        this.pendingCameraTarget = null;
      }
    }

    // Subtle celestial motion so the observatory feels alive
    let idx = 0;
    for (const entry of this.starEntries.values()) {
      if (entry.mesh.visible) {
        if (entry.node.shape !== "circle" || entry.node.isUncertain) {
          entry.mesh.rotation.y += dt * (0.28 + (idx % 5) * 0.05);
        }
        entry.mesh.position.y =
          entry.position.y + Math.sin(this.elapsed * 1.15 + idx * 0.7) * 0.06;
      }
      idx += 1;
    }

    if (this.selectionRing.visible) {
      const pulse = 0.94 + Math.sin(this.elapsed * 4.0) * 0.07;
      this.selectionRingMat.opacity = 0.65 + Math.sin(this.elapsed * 4.0) * 0.2;
      const entry = this.selectedRepo ? this.starEntries.get(this.selectedRepo) : undefined;
      if (entry) {
        this.selectionRing.scale.setScalar(entry.baseScale * pulse);
      }
    }

    this.starfield.rotation.y += dt * 0.008;

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };
}

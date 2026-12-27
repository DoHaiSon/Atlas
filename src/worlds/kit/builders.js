import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

export const STAR_SHAPES = Object.freeze([
  "circle",
  "square",
  "diamond",
  "ring",
  "triangle",
]);

export const LANGUAGE_COLORS = Object.freeze({
  Python: "#3b82f6",
  JavaScript: "#facc15",
  TypeScript: "#38bdf8",
  HTML: "#f97316",
  CSS: "#a855f7",
  Go: "#06b6d4",
  Rust: "#fb7185",
  C: "#94a3b8",
  "C++": "#ec4899",
  "C#": "#22c55e",
  Java: "#f59e0b",
  MATLAB: "#ef4444",
  TeX: "#10b981",
  CMake: "#cbd5e1",
  "Jupyter Notebook": "#fb923c",
  Shell: "#4ade80",
  AMPL: "#c084fc",
  Ruby: "#e11d48",
  Swift: "#f43f5e",
  Kotlin: "#8b5cf6",
  PHP: "#818cf8",
  R: "#60a5fa",
  Vue: "#34d399",
  Svelte: "#ff6b4a",
  Dart: "#2dd4bf",
  Lua: "#6366f1",
  Solidity: "#a3a3a3",
  Default: "#94a3b8",
});

const CHARACTER_COSTUMES = Object.freeze(["astronomer", "librarian", "planner"]);

/**
 * Look up a display hex color for a programming language name.
 *
 * Parameters
 * ----------
 * language
 *     Primary programming language string from repository metadata.
 *
 * Returns
 * -------
 * color
 *     Hex color string from LANGUAGE_COLORS or the default slate fallback.
 */
export function getLanguageColor(language) {
  if (typeof language !== "string" || language.trim().length === 0) {
    return LANGUAGE_COLORS.Default;
  }
  const direct = LANGUAGE_COLORS[language];
  if (direct) {
    return direct;
  }
  const lower = language.trim().toLowerCase();
  for (const [key, value] of Object.entries(LANGUAGE_COLORS)) {
    if (key.toLowerCase() === lower) {
      return value;
    }
  }
  return LANGUAGE_COLORS.Default;
}

/**
 * Create a star geometry matching one of the canonical Atlas repo shapes.
 *
 * Parameters
 * ----------
 * shape
 *     Shape identifier from STAR_SHAPES.
 *
 * Returns
 * -------
 * geometry
 *     Three.js BufferGeometry representing the star body.
 */
function createStarGeometry(shape) {
  switch (shape) {
    case "square":
      return new THREE.BoxGeometry(0.72, 0.72, 0.72);
    case "diamond":
      return new THREE.OctahedronGeometry(0.56, 0);
    case "ring":
      return new THREE.TorusGeometry(0.42, 0.14, 12, 24);
    case "triangle":
      return new THREE.ConeGeometry(0.5, 0.88, 3);
    case "circle":
    default:
      return new THREE.SphereGeometry(0.45, 18, 14);
  }
}

/**
 * Build a glowing 3D star marker encoding repository shape and certainty.
 *
 * Parameters
 * ----------
 * shape
 *     Shape key from STAR_SHAPES.
 * isUncertain
 *     True when the node lacks strong placement evidence.
 * scale
 *     Uniform scale factor applied to the returned group.
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing core mesh, outer halo, and optional uncertainty ring.
 */
export function buildStar(shape = "circle", isUncertain = false, scale = 1) {
  const normalizedShape = STAR_SHAPES.includes(shape) ? shape : "circle";
  const group = new THREE.Group();
  group.name = `star-${normalizedShape}`;

  const coreMat = new THREE.MeshStandardMaterial({
    color: isUncertain ? "#94a3b8" : "#f8fafc",
    emissive: isUncertain ? "#475569" : "#dbeafe",
    emissiveIntensity: isUncertain ? 0.35 : 1.15,
    roughness: isUncertain ? 0.65 : 0.2,
    metalness: 0.15,
    transparent: isUncertain,
    opacity: isUncertain ? 0.62 : 1.0,
  });

  const core = new THREE.Mesh(createStarGeometry(normalizedShape), coreMat);
  core.name = "star-core";
  group.add(core);

  const haloMat = new THREE.MeshBasicMaterial({
    color: isUncertain ? "#64748b" : "#93c5fd",
    transparent: true,
    opacity: isUncertain ? 0.12 : 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.76, 14, 12), haloMat);
  halo.name = "star-halo";
  group.add(halo);

  if (isUncertain) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: "#cbd5e1",
      wireframe: true,
      transparent: true,
      opacity: 0.55,
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.04, 6, 16), ringMat);
    ring.rotation.x = Math.PI * 0.42;
    ring.name = "star-uncertain-ring";
    group.add(ring);
  }

  group.scale.setScalar(Math.max(0.1, scale));
  group.userData = {
    builder: "star",
    shape: normalizedShape,
    isUncertain: Boolean(isUncertain),
  };
  return group;
}

/**
 * Build a warm procedural bookshelf grounded at y = 0.
 *
 * Parameters
 * ----------
 * width
 *     Total shelf unit width in world units.
 * height
 *     Total shelf unit height in world units.
 * depth
 *     Shelf unit depth in world units.
 * palette
 *     Optional color overrides for frame, back, trim, and accent.
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing cabinet panels and shelf surface elevations.
 */
export function buildBookshelf(width = 6, height = 4.2, depth = 1.2, palette = {}) {
  const colors = {
    frame: palette.frame ?? "#5c3b22",
    back: palette.back ?? "#3a2415",
    trim: palette.trim ?? "#8c6239",
    accent: palette.accent ?? "#d99b43",
  };

  const group = new THREE.Group();
  group.name = "bookshelf";

  const frameMat = new THREE.MeshStandardMaterial({
    color: colors.frame,
    roughness: 0.78,
    metalness: 0.05,
  });
  const backMat = new THREE.MeshStandardMaterial({
    color: colors.back,
    roughness: 0.88,
    metalness: 0.02,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: colors.trim,
    roughness: 0.62,
    metalness: 0.12,
  });

  const panelThickness = 0.18;
  const plinthHeight = 0.28;
  const crownHeight = 0.24;

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.16, plinthHeight, depth + 0.12),
    trimMat,
  );
  plinth.position.y = plinthHeight / 2;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  group.add(plinth);

  const sideHeight = height - plinthHeight - crownHeight;
  const sideY = plinthHeight + sideHeight / 2;

  for (const dir of [-1, 1]) {
    const side = new THREE.Mesh(
      new THREE.BoxGeometry(panelThickness, sideHeight, depth),
      frameMat,
    );
    side.position.set(dir * (width / 2 - panelThickness / 2), sideY, 0);
    side.castShadow = true;
    side.receiveShadow = true;
    group.add(side);
  }

  const back = new THREE.Mesh(
    new THREE.BoxGeometry(width - panelThickness, sideHeight, 0.12),
    backMat,
  );
  back.position.set(0, sideY, -depth / 2 + 0.06);
  back.receiveShadow = true;
  group.add(back);

  const crown = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.24, crownHeight, depth + 0.18),
    trimMat,
  );
  crown.position.y = height - crownHeight / 2;
  crown.castShadow = true;
  crown.receiveShadow = true;
  group.add(crown);

  const accentStrip = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.2, 0.06, 0.05),
    new THREE.MeshStandardMaterial({
      color: colors.accent,
      emissive: colors.accent,
      emissiveIntensity: 0.22,
      roughness: 0.4,
      metalness: 0.55,
    }),
  );
  accentStrip.position.set(0, height - crownHeight - 0.05, depth / 2 + 0.02);
  group.add(accentStrip);

  const shelfYs = [];
  const shelfCount = 3;
  const usableHeight = sideHeight - 0.16;
  const shelfBoardThickness = 0.1;

  for (let i = 0; i <= shelfCount; i += 1) {
    const y = plinthHeight + (usableHeight / (shelfCount + 1)) * i;
    if (i > 0) {
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(width - panelThickness * 1.6, shelfBoardThickness, depth - 0.1),
        frameMat,
      );
      board.position.set(0, y, 0.02);
      board.castShadow = true;
      board.receiveShadow = true;
      group.add(board);
      shelfYs.push(+(y + shelfBoardThickness / 2).toFixed(3));
    } else {
      shelfYs.push(+(plinthHeight).toFixed(3));
    }
  }

  group.userData = {
    builder: "bookshelf",
    width,
    height,
    depth,
    shelfYs,
    innerWidth: +(width - panelThickness * 2.2).toFixed(3),
  };
  return group;
}

/**
 * Build a standing hardcover book grounded at y = 0 with its spine toward +Z.
 *
 * Parameters
 * ----------
 * thickness
 *     Spine width in world units.
 * height
 *     Book height in world units.
 * color
 *     Primary cover and spine hex color.
 * hasRibbon
 *     True to add a hanging bookmark ribbon accent.
 * isDormant
 *     True to mute the cover and add a light dust layer on top.
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing cover, pages, spine bands, and optional ribbon.
 */
export function buildBook(
  thickness = 0.28,
  height = 0.95,
  color = "#3b82f6",
  hasRibbon = false,
  isDormant = false,
) {
  const safeThickness = Math.max(0.14, thickness);
  const safeHeight = Math.max(0.45, height);
  const bookDepth = 0.72;

  const group = new THREE.Group();
  group.name = "book";

  const baseColor = new THREE.Color(color);
  if (isDormant) {
    baseColor.lerp(new THREE.Color("#736b63"), 0.55);
  }

  const coverMat = new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: isDormant ? 0.92 : 0.52,
    metalness: 0.08,
    emissive: isDormant ? "#000000" : baseColor,
    emissiveIntensity: isDormant ? 0 : 0.08,
  });

  const cover = new THREE.Mesh(
    new THREE.BoxGeometry(safeThickness, safeHeight, bookDepth),
    coverMat,
  );
  cover.position.y = safeHeight / 2;
  cover.castShadow = true;
  cover.receiveShadow = true;
  cover.name = "book-cover";
  group.add(cover);

  const pagesMat = new THREE.MeshStandardMaterial({
    color: isDormant ? "#cbc1ad" : "#efe5cf",
    roughness: 0.9,
  });
  const pages = new THREE.Mesh(
    new THREE.BoxGeometry(safeThickness * 0.78, safeHeight * 0.92, bookDepth * 0.14),
    pagesMat,
  );
  pages.position.set(0, safeHeight / 2, -bookDepth / 2 + 0.04);
  group.add(pages);

  const bandMat = new THREE.MeshStandardMaterial({
    color: isDormant ? "#9c9282" : "#e5b869",
    roughness: 0.35,
    metalness: 0.65,
  });
  for (const frac of [0.22, 0.78]) {
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(safeThickness + 0.015, 0.045, 0.04),
      bandMat,
    );
    band.position.set(0, safeHeight * frac, bookDepth / 2 + 0.005);
    group.add(band);
  }

  if (hasRibbon) {
    const ribbon = new THREE.Mesh(
      new THREE.BoxGeometry(Math.max(0.04, safeThickness * 0.24), safeHeight * 0.28, 0.02),
      new THREE.MeshStandardMaterial({
        color: "#dc2626",
        emissive: "#991b1b",
        emissiveIntensity: 0.25,
        roughness: 0.55,
      }),
    );
    ribbon.position.set(0, safeHeight * 0.88, bookDepth / 2 + 0.018);
    ribbon.name = "book-ribbon";
    group.add(ribbon);
  }

  if (isDormant) {
    const dust = new THREE.Mesh(
      new THREE.BoxGeometry(safeThickness * 0.95, 0.03, bookDepth * 0.95),
      new THREE.MeshStandardMaterial({
        color: "#b8aea2",
        roughness: 1.0,
        transparent: true,
        opacity: 0.75,
      }),
    );
    dust.position.set(0, safeHeight + 0.015, 0);
    dust.name = "book-dust";
    group.add(dust);
  }

  group.userData = {
    builder: "book",
    thickness: safeThickness,
    height: safeHeight,
    hasRibbon: Boolean(hasRibbon),
    isDormant: Boolean(isDormant),
  };
  return group;
}

/**
 * Build a low-poly architectural city building grounded at y = 0.
 *
 * Parameters
 * ----------
 * width
 *     Building footprint width along X.
 * height
 *     Building height along Y.
 * depth
 *     Building footprint depth along Z.
 * color
 *     Primary facade hex color.
 * isDormant
 *     True to render weathered masonry and dimmed windows.
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing foundation, tower mass, window bands, and roof cap.
 */
export function buildBuilding(
  width = 1.8,
  height = 3.2,
  depth = 1.8,
  color = "#4f83cc",
  isDormant = false,
) {
  const safeWidth = Math.max(0.8, width);
  const safeHeight = Math.max(1.0, height);
  const safeDepth = Math.max(0.8, depth);

  const group = new THREE.Group();
  group.name = "building";

  const baseColor = new THREE.Color(color);
  if (isDormant) {
    baseColor.lerp(new THREE.Color("#8b949e"), 0.62);
  }

  const plinthHeight = 0.22;
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(safeWidth + 0.2, plinthHeight, safeDepth + 0.2),
    new THREE.MeshStandardMaterial({
      color: isDormant ? "#9ca3af" : "#cbd5e1",
      roughness: 0.88,
    }),
  );
  plinth.position.y = plinthHeight / 2;
  plinth.receiveShadow = true;
  plinth.castShadow = true;
  group.add(plinth);

  const bodyHeight = Math.max(0.6, safeHeight - plinthHeight - 0.18);
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(safeWidth, bodyHeight, safeDepth),
    new THREE.MeshStandardMaterial({
      color: baseColor,
      roughness: isDormant ? 0.9 : 0.6,
      metalness: isDormant ? 0.02 : 0.12,
    }),
  );
  body.position.y = plinthHeight + bodyHeight / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  body.name = "building-body";
  group.add(body);

  const floors = Math.max(1, Math.min(6, Math.floor(bodyHeight / 0.72)));
  const windowMat = new THREE.MeshStandardMaterial({
    color: isDormant ? "#64748b" : "#e0f2fe",
    emissive: isDormant ? "#1e293b" : "#bae6fd",
    emissiveIntensity: isDormant ? 0.05 : 0.28,
    roughness: 0.25,
    metalness: 0.35,
  });
  for (let i = 0; i < floors; i += 1) {
    const bandY = plinthHeight + ((i + 0.6) / (floors + 0.2)) * bodyHeight;
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(safeWidth + 0.03, 0.22, safeDepth + 0.03),
      windowMat,
    );
    band.position.y = bandY;
    group.add(band);
  }

  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(safeWidth * 0.84, 0.24, safeDepth * 0.84),
    new THREE.MeshStandardMaterial({
      color: isDormant ? "#7c8591" : "#f1f5f9",
      roughness: 0.72,
    }),
  );
  roof.position.y = plinthHeight + bodyHeight + 0.12;
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  group.userData = {
    builder: "building",
    width: safeWidth,
    height: safeHeight,
    depth: safeDepth,
    isDormant: Boolean(isDormant),
  };
  return group;
}

/**
 * Build a multi-branch botanical tree with root-flared trunk, three forked
 * branch limbs, and crossed leaf-cluster cards whose normals bend radially
 * outward from the crown center for soft sunlight shading.
 *
 * Parameters
 * ----------
 * scale
 *     Uniform scale multiplier applied to the tree group.
 * palette
 *     Optional color and species overrides: trunk, foliage, foliageHighlight,
 *     and species ("oak", "cypress", "pine", or "blossom").
 *
 * Returns
 * -------
 * group
 *     Three.js Group containing tapered bark cylinders and leaf-card planes.
 */
export function buildTree(scale = 1, palette = {}) {
  const species = ["oak", "cypress", "pine", "blossom"].includes(palette.species)
    ? palette.species
    : "oak";

  const speciesDefaults = {
    oak: {
      trunk: "#4f3a2a",
      foliage: "#2d5a34",
      foliageHighlight: "#4f8a4e",
      trunkTop: 0.08,
      trunkBot: 0.17,
      trunkH: 1.24,
      flareTop: 0.16,
      flareBot: 0.28,
      flareH: 0.28,
      crownCenter: [0, 1.56, 0],
      branches: [
        { x: 0.21, y: 1.12, z: 0.08, rotZ: -0.62, rotX: 0.24, len: 0.66, rTop: 0.036, rBot: 0.072 },
        { x: -0.2, y: 1.06, z: -0.1, rotZ: 0.66, rotX: -0.28, len: 0.6, rTop: 0.034, rBot: 0.068 },
        { x: 0.02, y: 1.16, z: -0.2, rotZ: 0.1, rotX: -0.62, len: 0.54, rTop: 0.032, rBot: 0.062 },
      ],
      cards: [
        // Lower outer ring around branch tips
        { x: 0.44, y: 1.38, z: 0.18, s: 0.88, rx: 0.34, ry: 0.4, rz: -0.12, shade: 0.12 },
        { x: 0.44, y: 1.38, z: 0.18, s: 0.86, rx: -0.26, ry: 1.98, rz: 0.1, shade: 0.22 },
        { x: -0.44, y: 1.32, z: -0.14, s: 0.86, rx: 0.28, ry: -0.5, rz: 0.16, shade: 0.06 },
        { x: -0.44, y: 1.32, z: -0.14, s: 0.84, rx: -0.32, ry: 1.08, rz: -0.14, shade: 0.18 },
        { x: 0.06, y: 1.36, z: -0.42, s: 0.84, rx: -0.35, ry: 0.15, rz: 0.08, shade: 0.1 },
        { x: 0.06, y: 1.36, z: -0.42, s: 0.82, rx: 0.24, ry: 1.72, rz: -0.1, shade: 0.24 },
        { x: -0.08, y: 1.36, z: 0.4, s: 0.84, rx: 0.3, ry: -0.2, rz: 0.12, shade: 0.16 },
        { x: -0.08, y: 1.36, z: 0.4, s: 0.82, rx: -0.22, ry: 1.38, rz: -0.08, shade: 0.3 },
        // Mid crown volume
        { x: 0.0, y: 1.58, z: 0.0, s: 1.0, rx: 0.18, ry: 0.78, rz: 0.05, shade: 0.4 },
        { x: 0.0, y: 1.58, z: 0.0, s: 0.96, rx: -0.2, ry: 2.34, rz: -0.06, shade: 0.48 },
        { x: 0.28, y: 1.66, z: -0.22, s: 0.8, rx: 0.24, ry: 0.92, rz: 0.14, shade: 0.56 },
        { x: -0.26, y: 1.68, z: 0.22, s: 0.82, rx: -0.26, ry: -0.75, rz: -0.12, shade: 0.62 },
        // Upper dome cap
        { x: 0.14, y: 1.9, z: 0.04, s: 0.84, rx: 0.48, ry: 0.32, rz: -0.08, shade: 0.78 },
        { x: 0.14, y: 1.9, z: 0.04, s: 0.8, rx: -0.44, ry: 1.9, rz: 0.1, shade: 0.86 },
        { x: -0.1, y: 1.96, z: -0.06, s: 0.78, rx: 0.92, ry: 0.55, rz: 0.12, shade: 0.94 },
        { x: 0.0, y: 2.04, z: 0.02, s: 0.72, rx: -1.18, ry: 0.22, rz: -0.08, shade: 1.0 },
      ],
    },
    cypress: {
      trunk: "#4b3828",
      foliage: "#254d38",
      foliageHighlight: "#3f7556",
      trunkTop: 0.055,
      trunkBot: 0.125,
      trunkH: 1.9,
      flareTop: 0.12,
      flareBot: 0.2,
      flareH: 0.24,
      crownCenter: [0, 1.85, 0],
      branches: [
        { x: 0.08, y: 1.15, z: 0.03, rotZ: -0.26, rotX: 0.1, len: 0.55, rTop: 0.024, rBot: 0.046 },
        { x: -0.08, y: 1.38, z: -0.04, rotZ: 0.28, rotX: -0.12, len: 0.52, rTop: 0.022, rBot: 0.042 },
        { x: 0.01, y: 1.62, z: -0.07, rotZ: 0.06, rotX: -0.24, len: 0.48, rTop: 0.02, rBot: 0.038 },
      ],
      cards: [
        { x: 0.0, y: 1.05, z: 0.0, s: 0.64, rx: 0.12, ry: 0.1, rz: 0.0, shade: 0.08 },
        { x: 0.0, y: 1.05, z: 0.0, s: 0.64, rx: -0.12, ry: 1.67, rz: 0.0, shade: 0.14 },
        { x: 0.06, y: 1.34, z: 0.04, s: 0.68, rx: 0.14, ry: 0.62, rz: -0.05, shade: 0.22 },
        { x: -0.06, y: 1.34, z: -0.04, s: 0.68, rx: -0.1, ry: 2.2, rz: 0.06, shade: 0.28 },
        { x: 0.0, y: 1.64, z: 0.0, s: 0.66, rx: 0.1, ry: 1.05, rz: 0.04, shade: 0.38 },
        { x: 0.0, y: 1.64, z: 0.0, s: 0.66, rx: -0.14, ry: 2.62, rz: -0.04, shade: 0.46 },
        { x: 0.04, y: 1.94, z: -0.03, s: 0.6, rx: 0.16, ry: 0.34, rz: 0.05, shade: 0.56 },
        { x: -0.04, y: 1.94, z: 0.03, s: 0.6, rx: -0.12, ry: 1.9, rz: -0.05, shade: 0.62 },
        { x: 0.0, y: 2.22, z: 0.0, s: 0.54, rx: 0.18, ry: 0.88, rz: 0.0, shade: 0.72 },
        { x: 0.0, y: 2.22, z: 0.0, s: 0.54, rx: -0.18, ry: 2.45, rz: 0.0, shade: 0.78 },
        { x: 0.02, y: 2.48, z: -0.02, s: 0.46, rx: 0.22, ry: 0.18, rz: 0.0, shade: 0.86 },
        { x: -0.02, y: 2.48, z: 0.02, s: 0.46, rx: -0.22, ry: 1.75, rz: 0.0, shade: 0.9 },
        { x: 0.0, y: 2.72, z: 0.0, s: 0.38, rx: 0.26, ry: 0.72, rz: 0.0, shade: 0.94 },
        { x: 0.0, y: 2.72, z: 0.0, s: 0.38, rx: -0.26, ry: 2.3, rz: 0.0, shade: 0.98 },
        { x: 0.0, y: 2.9, z: 0.0, s: 0.3, rx: 0.08, ry: 0.4, rz: 0.0, shade: 1.0 },
      ],
    },
    pine: {
      trunk: "#4b3424",
      foliage: "#22462e",
      foliageHighlight: "#3a6e44",
      trunkTop: 0.06,
      trunkBot: 0.15,
      trunkH: 1.72,
      flareTop: 0.14,
      flareBot: 0.24,
      flareH: 0.26,
      crownCenter: [0, 1.78, 0],
      branches: [
        { x: 0.24, y: 1.06, z: 0.08, rotZ: -0.92, rotX: 0.26, len: 0.62, rTop: 0.028, rBot: 0.056 },
        { x: -0.22, y: 1.18, z: -0.1, rotZ: 0.88, rotX: -0.28, len: 0.56, rTop: 0.026, rBot: 0.052 },
        { x: 0.02, y: 1.38, z: -0.2, rotZ: 0.1, rotX: -0.86, len: 0.48, rTop: 0.024, rBot: 0.046 },
      ],
      cards: [
        // Wide lower tier
        { x: 0.42, y: 1.08, z: 0.14, s: 0.78, rx: 0.96, ry: 0.3, rz: -0.18, shade: 0.06 },
        { x: -0.4, y: 1.08, z: -0.14, s: 0.78, rx: -0.92, ry: 0.5, rz: 0.16, shade: 0.12 },
        { x: 0.06, y: 1.1, z: -0.42, s: 0.76, rx: 0.98, ry: 1.62, rz: 0.08, shade: 0.16 },
        { x: -0.06, y: 1.1, z: 0.42, s: 0.76, rx: -0.96, ry: 1.48, rz: -0.08, shade: 0.2 },
        { x: 0.0, y: 1.16, z: 0.0, s: 0.92, rx: 0.26, ry: 0.78, rz: 0.0, shade: 0.24 },
        // Middle tier
        { x: 0.3, y: 1.5, z: 0.16, s: 0.72, rx: 0.82, ry: 0.65, rz: -0.14, shade: 0.36 },
        { x: -0.3, y: 1.52, z: -0.16, s: 0.72, rx: -0.8, ry: 0.82, rz: 0.14, shade: 0.42 },
        { x: 0.1, y: 1.54, z: -0.3, s: 0.7, rx: 0.76, ry: 2.1, rz: 0.08, shade: 0.48 },
        { x: -0.1, y: 1.54, z: 0.3, s: 0.7, rx: -0.78, ry: 2.0, rz: -0.08, shade: 0.52 },
        { x: 0.0, y: 1.62, z: 0.0, s: 0.76, rx: -0.22, ry: 2.34, rz: 0.0, shade: 0.58 },
        // Upper tier
        { x: 0.16, y: 1.92, z: 0.06, s: 0.62, rx: 0.62, ry: 0.22, rz: -0.08, shade: 0.7 },
        { x: -0.16, y: 1.94, z: -0.06, s: 0.62, rx: -0.62, ry: 1.8, rz: 0.08, shade: 0.76 },
        { x: 0.0, y: 2.02, z: 0.0, s: 0.58, rx: 0.35, ry: 0.92, rz: 0.0, shade: 0.82 },
        { x: 0.0, y: 2.02, z: 0.0, s: 0.58, rx: -0.35, ry: 2.48, rz: 0.0, shade: 0.88 },
        // Leader spire
        { x: 0.0, y: 2.3, z: 0.0, s: 0.44, rx: 0.18, ry: 0.4, rz: 0.0, shade: 0.94 },
        { x: 0.0, y: 2.34, z: 0.0, s: 0.42, rx: -0.18, ry: 1.98, rz: 0.0, shade: 1.0 },
      ],
    },
    blossom: {
      trunk: "#523a32",
      foliage: "#d97ca3",
      foliageHighlight: "#f6c2d6",
      trunkTop: 0.075,
      trunkBot: 0.16,
      trunkH: 1.18,
      flareTop: 0.15,
      flareBot: 0.26,
      flareH: 0.26,
      crownCenter: [0, 1.54, 0],
      branches: [
        { x: 0.24, y: 1.08, z: 0.1, rotZ: -0.74, rotX: 0.28, len: 0.68, rTop: 0.032, rBot: 0.066 },
        { x: -0.22, y: 1.04, z: -0.12, rotZ: 0.76, rotX: -0.32, len: 0.62, rTop: 0.03, rBot: 0.062 },
        { x: 0.04, y: 1.14, z: -0.22, rotZ: 0.14, rotX: -0.68, len: 0.56, rTop: 0.028, rBot: 0.056 },
      ],
      cards: [
        { x: 0.48, y: 1.38, z: 0.22, s: 0.9, rx: 0.36, ry: 0.32, rz: -0.14, shade: 0.18 },
        { x: 0.48, y: 1.38, z: 0.22, s: 0.88, rx: -0.28, ry: 1.88, rz: 0.12, shade: 0.3 },
        { x: -0.46, y: 1.32, z: -0.18, s: 0.88, rx: 0.3, ry: -0.58, rz: 0.16, shade: 0.1 },
        { x: -0.46, y: 1.32, z: -0.18, s: 0.86, rx: -0.34, ry: 1.02, rz: -0.14, shade: 0.24 },
        { x: 0.1, y: 1.36, z: -0.44, s: 0.86, rx: -0.38, ry: 0.22, rz: 0.08, shade: 0.16 },
        { x: 0.1, y: 1.36, z: -0.44, s: 0.84, rx: 0.28, ry: 1.78, rz: -0.12, shade: 0.32 },
        { x: -0.1, y: 1.38, z: 0.42, s: 0.86, rx: 0.34, ry: -0.24, rz: 0.1, shade: 0.26 },
        { x: -0.1, y: 1.38, z: 0.42, s: 0.84, rx: -0.26, ry: 1.32, rz: -0.1, shade: 0.4 },
        { x: 0.0, y: 1.56, z: 0.0, s: 0.98, rx: 0.2, ry: 0.72, rz: 0.06, shade: 0.48 },
        { x: 0.0, y: 1.56, z: 0.0, s: 0.96, rx: -0.22, ry: 2.28, rz: -0.06, shade: 0.56 },
        { x: 0.3, y: 1.66, z: -0.22, s: 0.84, rx: 0.26, ry: 0.88, rz: 0.14, shade: 0.64 },
        { x: -0.28, y: 1.68, z: 0.24, s: 0.84, rx: -0.28, ry: -0.7, rz: -0.14, shade: 0.72 },
        { x: 0.16, y: 1.88, z: 0.04, s: 0.82, rx: 0.5, ry: 0.38, rz: -0.08, shade: 0.82 },
        { x: 0.16, y: 1.88, z: 0.04, s: 0.8, rx: -0.46, ry: 1.94, rz: 0.1, shade: 0.88 },
        { x: -0.1, y: 1.94, z: -0.06, s: 0.78, rx: 0.98, ry: 0.52, rz: 0.1, shade: 0.95 },
        { x: 0.0, y: 2.0, z: 0.02, s: 0.74, rx: -1.16, ry: 0.18, rz: -0.08, shade: 1.0 },
      ],
    },
  };

  const spec = speciesDefaults[species];
  const colors = {
    trunk: palette.trunk ?? spec.trunk,
    foliage: palette.foliage ?? spec.foliage,
    foliageHighlight: palette.foliageHighlight ?? spec.foliageHighlight,
  };

  const group = new THREE.Group();
  group.name = "tree";

  const trunkMat = new THREE.MeshStandardMaterial({ color: colors.trunk, roughness: 0.94 });

  // Root-flared base collar (non-zero radiusBottom for bark separation)
  const flare = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.flareTop, spec.flareBot, spec.flareH, 8),
    trunkMat,
  );
  flare.position.y = spec.flareH * 0.5;
  flare.castShadow = true;
  flare.receiveShadow = true;
  group.add(flare);

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(spec.trunkTop, spec.trunkBot, spec.trunkH, 8),
    trunkMat,
  );
  trunk.position.y = spec.trunkH * 0.5;
  trunk.castShadow = true;
  trunk.receiveShadow = true;
  group.add(trunk);

  // Three forked branch limbs
  for (const b of spec.branches) {
    const limb = new THREE.Mesh(
      new THREE.CylinderGeometry(b.rTop, b.rBot, b.len, 6),
      trunkMat,
    );
    limb.position.set(b.x, b.y, b.z);
    limb.rotation.set(b.rotX, 0, b.rotZ);
    limb.castShadow = true;
    limb.receiveShadow = true;
    group.add(limb);
  }

  // Crossed leaf-cluster cards with vertex normals bent radially outward
  const baseColor = new THREE.Color(colors.foliage);
  const crownColor = new THREE.Color(colors.foliageHighlight);
  const crownCenter = new THREE.Vector3(...spec.crownCenter);
  const cardMatrix = new THREE.Matrix4();
  const invQuat = new THREE.Quaternion();
  const vPos = new THREE.Vector3();
  const outNormal = new THREE.Vector3();

  for (const c of spec.cards) {
    const leafColor = baseColor.clone().lerp(crownColor, c.shade);
    if (c.shade < 0.14) {
      leafColor.multiplyScalar(0.86);
    }

    const geo = new THREE.PlaneGeometry(c.s, c.s, 1, 1);
    const card = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: leafColor,
        roughness: 0.8 - c.shade * 0.08,
        side: THREE.DoubleSide,
      }),
    );
    card.position.set(c.x, c.y, c.z);
    card.rotation.set(c.rx, c.ry, c.rz);
    card.updateMatrix();
    cardMatrix.copy(card.matrix);
    invQuat.copy(card.quaternion).invert();

    // Bend vertex normals radially outward from crownCenter in local card space
    const posAttr = geo.attributes.position;
    const normAttr = geo.attributes.normal;
    for (let i = 0; i < posAttr.count; i += 1) {
      vPos.fromBufferAttribute(posAttr, i).applyMatrix4(cardMatrix);
      outNormal.copy(vPos).sub(crownCenter);
      outNormal.y += 0.35;
      if (outNormal.lengthSq() < 1e-6) {
        outNormal.set(0, 1, 0);
      }
      outNormal.normalize().applyQuaternion(invQuat);
      normAttr.setXYZ(i, outNormal.x, outNormal.y, outNormal.z);
    }
    normAttr.needsUpdate = true;

    card.userData.isLeafCard = true;
    card.castShadow = true;
    card.receiveShadow = true;
    group.add(card);
  }

  group.scale.setScalar(Math.max(0.2, scale));
  group.userData = { builder: "tree", species };
  return group;
}

/**
 * Attach astronomer coat trim, pointed hat, and brass telescope props.
 *
 * Parameters
 * ----------
 * group
 *     Root character group receiving headgear.
 * leftArm
 *     Left arm pivot group.
 * rightArm
 *     Right arm pivot group.
 */
function dressAstronomer(group, leftArm, rightArm) {
  const hatMat = new THREE.MeshStandardMaterial({ color: "#172554", roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({
    color: "#f59e0b",
    roughness: 0.35,
    metalness: 0.6,
  });

  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.38, 0.05, 12), hatMat);
  brim.position.y = 1.66;
  brim.castShadow = true;
  group.add(brim);

  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.42, 10), hatMat);
  cone.position.y = 1.88;
  cone.rotation.z = -0.08;
  cone.castShadow = true;
  group.add(cone);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.025, 6, 12), trimMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.69;
  group.add(band);

  const scope = new THREE.Group();
  scope.name = "telescope";
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.032, 0.78, 10),
    trimMat,
  );
  tube.rotation.x = Math.PI / 2.2;
  tube.position.set(0, -0.34, 0.28);
  tube.castShadow = true;
  scope.add(tube);

  const lens = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.058, 0.05, 10),
    new THREE.MeshStandardMaterial({
      color: "#93c5fd",
      emissive: "#60a5fa",
      emissiveIntensity: 0.6,
      roughness: 0.15,
    }),
  );
  lens.rotation.x = Math.PI / 2.2;
  lens.position.set(0, -0.38, 0.66);
  scope.add(lens);

  rightArm.add(scope);
  leftArm.rotation.x = 0.08;
}

/**
 * Attach librarian spectacles, held hardcover book, and wooden ladder props.
 *
 * Parameters
 * ----------
 * group
 *     Root character group receiving headgear.
 * leftArm
 *     Left arm pivot group.
 * rightArm
 *     Right arm pivot group.
 */
function dressLibrarian(group, leftArm, rightArm) {
  const frameMat = new THREE.MeshStandardMaterial({
    color: "#d99b43",
    roughness: 0.3,
    metalness: 0.7,
  });
  for (const dir of [-1, 1]) {
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.01, 6, 12), frameMat);
    rim.position.set(dir * 0.085, 1.49, 0.225);
    group.add(rim);
  }

  const hairBun = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 10, 8),
    new THREE.MeshStandardMaterial({ color: "#5c3b22", roughness: 0.85 }),
  );
  hairBun.position.set(0, 1.62, -0.18);
  group.add(hairBun);

  const heldBook = buildBook(0.16, 0.36, "#b45309", true, false);
  heldBook.position.set(0, -0.44, 0.24);
  heldBook.rotation.x = -0.35;
  heldBook.scale.setScalar(0.65);
  rightArm.add(heldBook);

  const ladder = new THREE.Group();
  ladder.name = "ladder";
  const woodMat = new THREE.MeshStandardMaterial({ color: "#9a6b3f", roughness: 0.8 });
  for (const dir of [-0.14, 0.14]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.35, 0.05), woodMat);
    rail.position.set(dir, 0.1, -0.02);
    rail.castShadow = true;
    ladder.add(rail);
  }
  for (let i = 0; i < 4; i += 1) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.035, 0.035), woodMat);
    rung.position.set(0, -0.38 + i * 0.32, -0.02);
    ladder.add(rung);
  }
  ladder.position.set(-0.18, 0.05, -0.08);
  ladder.rotation.z = 0.24;
  leftArm.add(ladder);
}

/**
 * Attach planner hard hat and clipboard props.
 *
 * Parameters
 * ----------
 * group
 *     Root character group receiving headgear.
 * leftArm
 *     Left arm pivot group.
 * rightArm
 *     Right arm pivot group.
 */
function dressPlanner(group, leftArm, rightArm) {
  const helmetMat = new THREE.MeshStandardMaterial({
    color: "#f59e0b",
    roughness: 0.38,
    metalness: 0.1,
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
    helmetMat,
  );
  dome.position.y = 1.54;
  dome.castShadow = true;
  group.add(dome);

  const visor = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.035, 12), helmetMat);
  visor.position.set(0, 1.58, 0.04);
  visor.castShadow = true;
  group.add(visor);

  const board = new THREE.Group();
  board.name = "clipboard";
  const backing = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.34, 0.03),
    new THREE.MeshStandardMaterial({ color: "#8c6239", roughness: 0.72 }),
  );
  backing.castShadow = true;
  board.add(backing);

  const sheet = new THREE.Mesh(
    new THREE.BoxGeometry(0.21, 0.27, 0.012),
    new THREE.MeshStandardMaterial({ color: "#f8fafc", roughness: 0.9 }),
  );
  sheet.position.z = 0.02;
  board.add(sheet);

  const clip = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.045, 0.028),
    new THREE.MeshStandardMaterial({ color: "#475569", metalness: 0.7, roughness: 0.3 }),
  );
  clip.position.set(0, 0.145, 0.024);
  board.add(clip);

  board.position.set(0.02, -0.34, 0.22);
  board.rotation.x = -0.6;
  rightArm.add(board);
  leftArm.rotation.x = -0.1;
}

/**
 * Build a stylized low-poly world avatar grounded at y = 0 facing +Z.
 *
 * Parameters
 * ----------
 * costume
 *     Avatar role name: "astronomer", "librarian", or "planner".
 *
 * Returns
 * -------
 * group
 *     Three.js Group with articulated limb pivots stored in userData.parts.
 */
export function buildCharacter(costume = "astronomer") {
  const safeCostume = CHARACTER_COSTUMES.includes(costume) ? costume : "astronomer";
  const coatColor =
    safeCostume === "astronomer"
      ? "#1e3a8a"
      : safeCostume === "librarian"
        ? "#7c2d3b"
        : "#2f5d62";
  const pantsColor =
    safeCostume === "planner" ? "#334155" : safeCostume === "librarian" ? "#452c22" : "#0f172a";

  const group = new THREE.Group();
  group.name = `character-${safeCostume}`;

  const skinMat = new THREE.MeshStandardMaterial({ color: "#f1c7a4", roughness: 0.75 });
  const coatMat = new THREE.MeshStandardMaterial({ color: coatColor, roughness: 0.68 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: pantsColor, roughness: 0.8 });

  const leftLeg = new THREE.Group();
  leftLeg.position.set(-0.13, 0.62, 0);
  const leftLegMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.62, 0.2),
    pantsMat,
  );
  leftLegMesh.position.y = -0.31;
  leftLegMesh.castShadow = true;
  leftLeg.add(leftLegMesh);
  group.add(leftLeg);

  const rightLeg = new THREE.Group();
  rightLeg.position.set(0.13, 0.62, 0);
  const rightLegMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.62, 0.2),
    pantsMat,
  );
  rightLegMesh.position.y = -0.31;
  rightLegMesh.castShadow = true;
  rightLeg.add(rightLegMesh);
  group.add(rightLeg);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.68, 0.3), coatMat);
  torso.position.y = 0.96;
  torso.castShadow = true;
  torso.receiveShadow = true;
  group.add(torso);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.34, 1.24, 0);
  const leftArmMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.56, 0.16),
    coatMat,
  );
  leftArmMesh.position.y = -0.24;
  leftArmMesh.castShadow = true;
  leftArm.add(leftArmMesh);
  group.add(leftArm);

  const rightArm = new THREE.Group();
  rightArm.position.set(0.34, 1.24, 0);
  const rightArmMesh = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.56, 0.16),
    coatMat,
  );
  rightArmMesh.position.y = -0.24;
  rightArmMesh.castShadow = true;
  rightArm.add(rightArmMesh);
  group.add(rightArm);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), skinMat);
  head.position.y = 1.48;
  head.castShadow = true;
  group.add(head);

  const eyeMat = new THREE.MeshBasicMaterial({ color: "#0f172a" });
  for (const dir of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 6, 6), eyeMat);
    eye.position.set(dir * 0.08, 1.49, 0.2);
    group.add(eye);
  }

  if (safeCostume === "astronomer") {
    dressAstronomer(group, leftArm, rightArm);
  } else if (safeCostume === "librarian") {
    dressLibrarian(group, leftArm, rightArm);
  } else {
    dressPlanner(group, leftArm, rightArm);
  }

  group.userData = {
    builder: "character",
    costume: safeCostume,
    parts: { leftLeg, rightLeg, leftArm, rightArm, head },
  };
  return group;
}

/**
 * Build an HTML text element styled as a world label.
 *
 * Parameters
 * ----------
 * title, subtitle
 *     Lines of text; the subtitle is left out when empty.
 * style
 *     { bg, border, titleColor, subtitleColor, fontPx }.
 *
 * Returns
 * -------
 * element
 *     HTMLDivElement ready for a CSS2DObject.
 */
export function createLabelElement(title, subtitle, style) {
  const el = document.createElement("div");
  el.className = "world-label";
  Object.assign(el.style, {
    background: style.bg,
    border: `1px solid ${style.border}`,
    borderRadius: "8px",
    padding: "3px 10px",
    color: style.titleColor,
    font: `600 ${style.fontPx}px Inter, system-ui, -apple-system, sans-serif`,
    lineHeight: "1.25",
    textAlign: "center",
    // Long names wrap to a second line on phones instead of running off screen.
    width: "max-content",
    maxWidth: "min(30vw, 280px)",
    overflowWrap: "break-word",
    pointerEvents: "none",
    userSelect: "none",
  });
  el.textContent = title;
  if (subtitle) {
    const sub = document.createElement("div");
    Object.assign(sub.style, { color: style.subtitleColor, fontSize: "0.76em", fontWeight: "500" });
    sub.textContent = subtitle;
    el.appendChild(sub);
  }
  return el;
}

/**
 * Build a floating text label that stays sharp at any zoom.
 *
 * In the browser the label is HTML (a CSS2DObject drawn by the kit's label
 * layer), so the text keeps a fixed, readable size on screen. Without a
 * document (Node unit tests) a plain sprite stands in.
 *
 * Parameters
 * ----------
 * title
 *     Primary line of text.
 * subtitle
 *     Optional secondary line rendered beneath title.
 * options
 *     Optional styling: bg, border, titleColor, subtitleColor, and scale
 *     (text size factor; the font stays between 12 and 16 px).
 *
 * Returns
 * -------
 * label
 *     THREE.Object3D placed like a sprite; set its position only.
 */
export function createLabelSprite(title, subtitle = "", options = {}) {
  const safeTitle = String(title ?? "");
  const safeSubtitle = String(subtitle ?? "");
  const scaleFactor = options.scale ?? 1;

  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    const material = new THREE.SpriteMaterial({
      color: options.titleColor ?? "#f8fafc",
      transparent: true,
      depthWrite: false,
      depthTest: options.depthTest ?? true,
    });
    const sprite = new THREE.Sprite(material);
    sprite.scale.set(4 * scaleFactor, 1.25 * scaleFactor, 1);
    sprite.userData = { builder: "label", title: safeTitle, subtitle: safeSubtitle };
    return sprite;
  }

  const fontPx = Math.round(Math.min(16, Math.max(12, 15 * scaleFactor)));
  const element = createLabelElement(safeTitle, safeSubtitle, {
    bg: options.bg ?? "rgba(10, 18, 34, 0.86)",
    border: options.border ?? "rgba(148, 163, 184, 0.42)",
    titleColor: options.titleColor ?? "#f8fafc",
    subtitleColor: options.subtitleColor ?? "#cbd5e1",
    fontPx,
  });
  const label = new CSS2DObject(element);
  label.userData = { builder: "label", title: safeTitle, subtitle: safeSubtitle, fontPx };
  return label;
}

/**
 * Return reference dimensions and supported variant lists for procedural builders.
 *
 * Returns
 * -------
 * metrics
 *     Object summarizing canonical dimensions and builder catalog entries.
 */
export function getBuilderMetrics() {
  return {
    starShapes: [...STAR_SHAPES],
    costumes: [...CHARACTER_COSTUMES],
    languageCount: Object.keys(LANGUAGE_COLORS).length - 1,
    starRadius: 0.45,
    characterHeight: 1.85,
    treeHeight: 2.1,
    bookshelfDefaults: { width: 6, height: 4.2, depth: 1.2 },
    bookDefaults: { thickness: 0.28, height: 0.95, depth: 0.72 },
    buildingDefaults: { width: 1.8, height: 3.2, depth: 1.8 },
  };
}

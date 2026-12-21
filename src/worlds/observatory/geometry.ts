import * as THREE from "three";
import type { StarShape } from "../../semantic/types.js";

const DEFAULT_LANGUAGE_COLOR = "#94a3b8";

/**
 * Palette of luminous celestial colors keyed by GitHub primary language.
 */
export const LANGUAGE_COLORS: Record<string, string> = {
  Python: "#4f9cf9",
  JavaScript: "#f7df1e",
  TypeScript: "#38bdf8",
  Rust: "#f97316",
  Go: "#22d3ee",
  C: "#cbd5e1",
  "C++": "#f472b6",
  HTML: "#ef4444",
  CSS: "#a855f7",
  "Jupyter Notebook": "#fb923c",
  TeX: "#2dd4bf",
  MATLAB: "#d946ef",
  Shell: "#4ade80",
  Lua: "#6366f1",
  Cuda: "#84cc16",
  Ruby: "#e11d48",
  Haskell: "#8b5cf6",
  Java: "#f59e0b",
  Swift: "#fa7343",
  WebAssembly: "#c084fc",
};

/**
 * Resolves a repository language to its observatory star color.
 */
export function getLanguageColor(language: string | null): string {
  if (!language) {
    return DEFAULT_LANGUAGE_COLOR;
  }
  if (Object.prototype.hasOwnProperty.call(LANGUAGE_COLORS, language)) {
    return LANGUAGE_COLORS[language];
  }
  return DEFAULT_LANGUAGE_COLOR;
}

/**
 * Maps a repository semantic shape classification to its 3D star geometry.
 */
export function createStarGeometry(
  shape: StarShape,
  isUncertain: boolean,
): THREE.BufferGeometry {
  if (isUncertain) {
    return new THREE.SphereGeometry(0.45, 10, 10);
  }
  switch (shape) {
    case "circle":
      return new THREE.SphereGeometry(0.5, 16, 16);
    case "square":
      return new THREE.BoxGeometry(0.85, 0.85, 0.85);
    case "diamond":
      return new THREE.OctahedronGeometry(0.6, 0);
    case "ring":
      return new THREE.TorusGeometry(0.45, 0.16, 10, 22);
    case "triangle":
      return new THREE.ConeGeometry(0.55, 0.95, 4);
  }
}

function createFloorSurfaceTexture(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  const center = size / 2;
  const radial = ctx.createRadialGradient(center, center, 24, center, center, center);
  radial.addColorStop(0, "#101e36");
  radial.addColorStop(0.38, "#0c172b");
  radial.addColorStop(0.75, "#091224");
  radial.addColorStop(1, "#070d1a");
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(center, center);

  // Subtle engraved degree ring markings baked into the stone disc
  const tickRadius = center * 0.92;
  for (let deg = 0; deg < 360; deg += 2) {
    const rad = (deg * Math.PI) / 180;
    const isMajor = deg % 30 === 0;
    const isMid = deg % 10 === 0;
    const len = isMajor ? 22 : isMid ? 12 : 6;
    ctx.strokeStyle = isMajor
      ? "rgba(181, 148, 73, 0.28)"
      : isMid
        ? "rgba(51, 65, 85, 0.55)"
        : "rgba(30, 58, 95, 0.35)";
    ctx.lineWidth = isMajor ? 2 : 1;
    ctx.beginPath();
    ctx.moveTo(Math.cos(rad) * (tickRadius - len), Math.sin(rad) * (tickRadius - len));
    ctx.lineTo(Math.cos(rad) * tickRadius, Math.sin(rad) * tickRadius);
    ctx.stroke();
  }

  ctx.restore();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function createCircleLoop(
  radius: number,
  segments: number,
  color: string,
  opacity: number,
  y: number,
): THREE.LineLoop {
  const points: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i += 1) {
    const angle = (i / segments) * Math.PI * 2;
    points.push(new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius));
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: true,
    opacity,
  });
  return new THREE.LineLoop(geometry, material);
}

/**
 * Builds an engraved midnight-blue celestial observatory floor with concentric
 * astrolabe rings, subtle cyan/gold bands, and radial compass lines.
 */
export function createCelestialFloor(): THREE.Group {
  const floorGroup = new THREE.Group();
  floorGroup.name = "celestial-floor";
  floorGroup.position.y = -0.05;

  const surfaceTexture = createFloorSurfaceTexture();
  const baseGeometry = new THREE.CircleGeometry(38, 96);
  const baseMaterial = new THREE.MeshStandardMaterial({
    color: surfaceTexture ? "#ffffff" : "#0b1426",
    map: surfaceTexture ?? undefined,
    roughness: 0.88,
    metalness: 0.16,
  });
  const baseMesh = new THREE.Mesh(baseGeometry, baseMaterial);
  baseMesh.name = "observatory-floor-disc";
  baseMesh.rotation.x = -Math.PI / 2;
  floorGroup.add(baseMesh);

  // Subtle flat engraved astrolabe bands
  const bands: Array<{ inner: number; outer: number; color: string; opacity: number; y: number }> = [
    { inner: 6.42, outer: 6.55, color: "#1e3a5f", opacity: 0.42, y: 0.012 },
    { inner: 12.92, outer: 13.06, color: "#334155", opacity: 0.5, y: 0.012 },
    { inner: 19.4, outer: 19.56, color: "#1e3a5f", opacity: 0.45, y: 0.012 },
    { inner: 25.9, outer: 26.12, color: "#7c6334", opacity: 0.36, y: 0.014 },
    { inner: 32.85, outer: 33.08, color: "#334155", opacity: 0.52, y: 0.014 },
    { inner: 34.9, outer: 35.15, color: "#7c6334", opacity: 0.44, y: 0.015 },
  ];

  for (const band of bands) {
    const ringGeo = new THREE.RingGeometry(band.inner, band.outer, 128);
    const ringMat = new THREE.MeshBasicMaterial({
      color: band.color,
      transparent: true,
      opacity: band.opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = band.y;
    floorGroup.add(ring);
  }

  // Crisp concentric line loops layered gently between engraved bands
  floorGroup.add(createCircleLoop(2.2, 64, "#7c6334", 0.5, 0.016));
  floorGroup.add(createCircleLoop(9.75, 96, "#1e3a5f", 0.35, 0.015));
  floorGroup.add(createCircleLoop(16.25, 112, "#1e3a5f", 0.35, 0.015));
  floorGroup.add(createCircleLoop(22.75, 128, "#334155", 0.38, 0.015));
  floorGroup.add(createCircleLoop(29.5, 128, "#1e3a5f", 0.42, 0.015));
  floorGroup.add(createCircleLoop(36.2, 128, "#334155", 0.45, 0.016));

  // Radial compass lines (major cardinal/ordinal and minor divisions)
  const majorLinePositions: number[] = [];
  const minorLinePositions: number[] = [];
  const spokes = 24;
  for (let i = 0; i < spokes; i += 1) {
    const angle = (i / spokes) * Math.PI * 2;
    const isMajor = i % 3 === 0;
    const innerR = isMajor ? 2.2 : 6.55;
    const outerR = isMajor ? 35.15 : 32.95;
    const target = isMajor ? majorLinePositions : minorLinePositions;
    target.push(
      Math.cos(angle) * innerR,
      0.016,
      Math.sin(angle) * innerR,
      Math.cos(angle) * outerR,
      0.016,
      Math.sin(angle) * outerR,
    );
  }

  const majorGeo = new THREE.BufferGeometry();
  majorGeo.setAttribute("position", new THREE.Float32BufferAttribute(majorLinePositions, 3));
  const majorMat = new THREE.LineBasicMaterial({
    color: "#334155",
    transparent: true,
    opacity: 0.62,
  });
  floorGroup.add(new THREE.LineSegments(majorGeo, majorMat));

  const minorGeo = new THREE.BufferGeometry();
  minorGeo.setAttribute("position", new THREE.Float32BufferAttribute(minorLinePositions, 3));
  const minorMat = new THREE.LineBasicMaterial({
    color: "#1e3a5f",
    transparent: true,
    opacity: 0.42,
  });
  floorGroup.add(new THREE.LineSegments(minorGeo, minorMat));

  // Outer brass compass tick marks every 5 degrees
  const tickPositions: number[] = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const angle = (deg * Math.PI) / 180;
    const isQuarter = deg % 45 === 0;
    const isMajor = deg % 15 === 0;
    const innerR = isQuarter ? 33.4 : isMajor ? 34.0 : 34.45;
    const outerR = 34.9;
    tickPositions.push(
      Math.cos(angle) * innerR,
      0.018,
      Math.sin(angle) * innerR,
      Math.cos(angle) * outerR,
      0.018,
      Math.sin(angle) * outerR,
    );
  }
  const tickGeo = new THREE.BufferGeometry();
  tickGeo.setAttribute("position", new THREE.Float32BufferAttribute(tickPositions, 3));
  const tickMat = new THREE.LineBasicMaterial({
    color: "#b08d46",
    transparent: true,
    opacity: 0.36,
  });
  floorGroup.add(new THREE.LineSegments(tickGeo, tickMat));

  // Subtle inlaid diamond markers on the four cardinal axes
  const diamondGeo = new THREE.OctahedronGeometry(0.32, 0);
  const diamondMat = new THREE.MeshBasicMaterial({
    color: "#b08d46",
    transparent: true,
    opacity: 0.55,
  });
  for (let i = 0; i < 4; i += 1) {
    const angle = (i * Math.PI) / 2;
    const marker = new THREE.Mesh(diamondGeo, diamondMat);
    marker.position.set(Math.cos(angle) * 35.02, 0.04, Math.sin(angle) * 35.02);
    marker.scale.set(1, 0.25, 1);
    floorGroup.add(marker);
  }

  // Central observatory rosette inlay
  const centerHubGeo = new THREE.RingGeometry(0.35, 0.72, 32);
  const centerHubMat = new THREE.MeshBasicMaterial({
    color: "#b08d46",
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const centerHub = new THREE.Mesh(centerHubGeo, centerHubMat);
  centerHub.rotation.x = -Math.PI / 2;
  centerHub.position.y = 0.018;
  floorGroup.add(centerHub);

  return floorGroup;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

/**
 * Creates a crisp canvas-backed pill sprite for cluster labels and uncertainty markers.
 */
export function createLabelSprite(
  text: string,
  subtext?: string,
  accentColor?: string,
): THREE.Sprite {
  const dpr = 2;
  const mainFont = "600 22px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const subFont = "500 16px system-ui, -apple-system, 'Segoe UI', sans-serif";
  const padX = subtext ? 18 : 14;
  const padY = subtext ? 10 : 8;
  const gapY = subtext ? 4 : 0;
  const dotRadius = accentColor && text.length > 1 ? 5 : 0;
  const dotGap = dotRadius > 0 ? 10 : 0;

  if (typeof document === "undefined") {
    const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
    return new THREE.Sprite(material);
  }

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    const material = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
    return new THREE.Sprite(material);
  }

  ctx.font = mainFont;
  const mainMetrics = ctx.measureText(text);
  const mainWidth = Math.ceil(mainMetrics.width) + dotRadius * 2 + dotGap;

  let subWidth = 0;
  if (subtext) {
    ctx.font = subFont;
    subWidth = Math.ceil(ctx.measureText(subtext).width);
  }

  const mainHeight = 26;
  const subHeight = subtext ? 20 : 0;
  const logicalWidth = Math.max(40, Math.max(mainWidth, subWidth) + padX * 2);
  const logicalHeight = Math.max(36, mainHeight + gapY + subHeight + padY * 2);

  canvas.width = logicalWidth * dpr;
  canvas.height = logicalHeight * dpr;

  ctx.scale(dpr, dpr);

  // Translucent dark pill background with subtle accent rim
  drawRoundedRect(ctx, 1, 1, logicalWidth - 2, logicalHeight - 2, logicalHeight / 2);
  ctx.fillStyle = "rgba(7, 13, 26, 0.84)";
  ctx.fill();
  ctx.strokeStyle = accentColor ? `${accentColor}88` : "rgba(100, 116, 139, 0.6)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textBaseline = "middle";

  const contentCenterY = subtext
    ? padY + mainHeight / 2
    : logicalHeight / 2;

  ctx.font = mainFont;
  const startX = (logicalWidth - mainWidth) / 2;
  if (dotRadius > 0 && accentColor) {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.arc(startX + dotRadius, contentCenterY, dotRadius, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = "#f1f5f9";
  ctx.textAlign = "left";
  ctx.fillText(text, startX + dotRadius * 2 + dotGap, contentCenterY + 0.5);

  if (subtext) {
    ctx.font = subFont;
    ctx.fillStyle = accentColor ?? "#94a3b8";
    ctx.textAlign = "center";
    ctx.fillText(subtext, logicalWidth / 2, padY + mainHeight + gapY + subHeight / 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
  });

  const sprite = new THREE.Sprite(material);
  const worldHeight = subtext ? 1.15 : 0.72;
  const aspect = logicalWidth / logicalHeight;
  sprite.scale.set(worldHeight * aspect, worldHeight, 1);
  sprite.renderOrder = 15;
  return sprite;
}

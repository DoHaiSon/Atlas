import * as THREE from "three";
import { LIBRARY_STYLE } from "./style.js";
import { disposeObject3D } from "../kit/renderer.js";
import { applySceneLook, pageIsDark, sceneLook, watchPageTheme } from "../kit/scene-theme.js";
import { portraitFov } from "../kit/framing.js";

/** Smallest half-width tangent kept on phones (about 38 degrees across). */
const LIBRARY_PHONE_HALF_TAN = 0.35;
import { hasCobweb, openBookSlots, planShelves, spineLabel, spineLook } from "./answers.js";

let state = null;
let lastAnswers = null;

const UNIT_DOWN = new THREE.Vector3(0, -1, 0);
const BOOK_DEPTH = 0.72;
const WALL_HEIGHT = 7.2;
const ARCH_RISE = 5.4;
const DESK_HEIGHT = 0.82;
const OPEN_PAGE_W = 0.3;
const OPEN_PAGE_H = 0.44;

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
 * Create a canvas element when running in a browser DOM environment.
 *
 * Parameters
 * ----------
 * width
 *     Canvas pixel width.
 * height
 *     Canvas pixel height.
 *
 * Returns
 * -------
 * canvas
 *     HTMLCanvasElement or null in headless Node environments.
 */
function makeCanvas(width, height) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Build a repeating dark walnut plank texture for the reading hall floor.
 *
 * Parameters
 * ----------
 * repeatX
 *     Horizontal texture repeat count.
 * repeatZ
 *     Depth texture repeat count.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createWoodFloorTexture(repeatX, repeatZ) {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const rng = createRng(1337);

  ctx.fillStyle = LIBRARY_STYLE.floorColor;
  ctx.fillRect(0, 0, 512, 512);

  const tones = [
    LIBRARY_STYLE.floorColor,
    "#2c1b10",
    LIBRARY_STYLE.floorPlankAccent,
    "#321f13",
    LIBRARY_STYLE.floorPlankLight,
  ];
  const rows = 8;
  const rowH = 512 / rows;

  for (let r = 0; r < rows; r += 1) {
    const y = r * rowH;
    const offset = (r % 2) * 128 + Math.floor(rng() * 64);
    let x = -offset;
    while (x < 512) {
      const w = 150 + Math.floor(rng() * 140);
      ctx.fillStyle = tones[Math.floor(rng() * tones.length)];
      ctx.fillRect(x, y + 1, w - 2, rowH - 2);

      for (let g = 0; g < 11; g += 1) {
        ctx.strokeStyle = rng() > 0.5 ? "rgba(92, 58, 34, 0.22)" : "rgba(18, 10, 6, 0.3)";
        ctx.lineWidth = 1 + rng() * 1.4;
        ctx.beginPath();
        const gy = y + 4 + rng() * (rowH - 8);
        ctx.moveTo(x + 1, gy);
        ctx.bezierCurveTo(
          x + w * 0.33,
          gy + (rng() - 0.5) * 6,
          x + w * 0.66,
          gy + (rng() - 0.5) * 6,
          x + w - 2,
          gy + (rng() - 0.5) * 3,
        );
        ctx.stroke();
      }

      ctx.strokeStyle = "rgba(12, 7, 4, 0.65)";
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, w, rowH);
      x += w;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatZ);
  return tex;
}

/**
 * Build a softly mottled warm cream plaster texture for interior walls and vaults.
 *
 * Parameters
 * ----------
 * repeatX
 *     Horizontal texture repeat count.
 * repeatY
 *     Vertical texture repeat count.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createPlasterWallTexture(repeatX, repeatY) {
  const canvas = makeCanvas(256, 256);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const rng = createRng(9021);

  ctx.fillStyle = LIBRARY_STYLE.wallCream;
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 420; i += 1) {
    const cx = rng() * 256;
    const cy = rng() * 256;
    const rad = 10 + rng() * 34;
    ctx.fillStyle =
      rng() > 0.45 ? "rgba(255, 245, 224, 0.08)" : "rgba(158, 134, 98, 0.06)";
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Build a woven burgundy and antique-gold rug texture for the reading nave.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createRugTexture() {
  const canvas = makeCanvas(512, 384);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = LIBRARY_STYLE.rugColor;
  ctx.fillRect(0, 0, 512, 384);

  ctx.strokeStyle = LIBRARY_STYLE.rugBorder;
  ctx.lineWidth = 16;
  ctx.strokeRect(22, 22, 468, 340);

  ctx.strokeStyle = "rgba(245, 196, 108, 0.72)";
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, 428, 300);

  ctx.strokeStyle = "rgba(38, 16, 12, 0.55)";
  ctx.lineWidth = 8;
  ctx.strokeRect(58, 58, 396, 268);

  ctx.save();
  ctx.translate(256, 192);
  ctx.fillStyle = "rgba(138, 48, 38, 0.9)";
  ctx.beginPath();
  ctx.moveTo(0, -96);
  ctx.lineTo(132, 0);
  ctx.lineTo(0, 96);
  ctx.lineTo(-132, 0);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = LIBRARY_STYLE.rugBorder;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 38, 0, Math.PI * 2);
  ctx.fillStyle = "#3f1a16";
  ctx.fill();
  ctx.strokeStyle = LIBRARY_STYLE.rugTrim;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = LIBRARY_STYLE.rugTrim;
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a sunlit frosted-glass pane texture for the arched skylight ceiling.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createSkylightTexture() {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, "#fff8e6");
  grad.addColorStop(0.5, "#ffeec2");
  grad.addColorStop(1, "#f7d996");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = "rgba(92, 60, 34, 0.45)";
  ctx.lineWidth = 6;
  const cols = 4;
  const rows = 4;
  for (let i = 0; i <= cols; i += 1) {
    const x = (i / cols) * 512;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 512);
    ctx.stroke();
  }
  for (let j = 0; j <= rows; j += 1) {
    const y = (j / rows) * 512;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 4);
  return tex;
}

/**
 * Build an aged ivory wall clock face texture with Roman numerals and minute track.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createClockFaceTexture() {
  const canvas = makeCanvas(512, 512);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const cx = 256;
  const cy = 256;

  const grad = ctx.createRadialGradient(cx, cy, 30, cx, cy, 248);
  grad.addColorStop(0, "#fcf6e8");
  grad.addColorStop(0.75, LIBRARY_STYLE.clockFace);
  grad.addColorStop(1, "#dcc8a3");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 248, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = LIBRARY_STYLE.clockInk;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 224, 0, Math.PI * 2);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 206, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 60; i += 1) {
    const angle = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const isHour = i % 5 === 0;
    const r0 = isHour ? 196 : 206;
    const r1 = 223;
    ctx.strokeStyle = LIBRARY_STYLE.clockInk;
    ctx.lineWidth = isHour ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }

  const numerals = [
    "XII",
    "I",
    "II",
    "III",
    "IV",
    "V",
    "VI",
    "VII",
    "VIII",
    "IX",
    "X",
    "XI",
  ];
  ctx.fillStyle = LIBRARY_STYLE.clockInk;
  ctx.font = "600 42px Georgia, serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2 - Math.PI / 2;
    ctx.fillText(
      numerals[i],
      cx + Math.cos(angle) * 158,
      cy + Math.sin(angle) * 158 + 2,
    );
  }

  ctx.strokeStyle = "rgba(180, 128, 52, 0.5)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 98, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a soft radial glow texture for dust motes and warm desk light pools.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createSoftDiscTexture() {
  const canvas = makeCanvas(64, 64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255, 240, 196, 1.0)");
  grad.addColorStop(0.35, "rgba(255, 224, 152, 0.55)");
  grad.addColorStop(1, "rgba(255, 210, 120, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Build a faint cobweb texture: spokes and sagging rings from the centre.
 *
 * Returns
 * -------
 * texture
 *     Configured CanvasTexture or null when DOM canvas is unavailable.
 */
function createCobwebTexture() {
  const canvas = makeCanvas(64, 64);
  if (!canvas) return null;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.strokeStyle = "rgba(245, 240, 230, 0.85)";
  ctx.lineWidth = 1;
  const spokes = 8;
  for (let i = 0; i < spokes; i += 1) {
    const a = (i / spokes) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(32, 32);
    ctx.lineTo(32 + Math.cos(a) * 31, 32 + Math.sin(a) * 31);
    ctx.stroke();
  }
  for (let r = 7; r < 31; r += 7) {
    ctx.beginPath();
    for (let i = 0; i <= spokes; i += 1) {
      const a = (i / spokes) * Math.PI * 2;
      const x = 32 + Math.cos(a) * r;
      const y = 32 + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else {
        const m = ((i - 0.5) / spokes) * Math.PI * 2;
        ctx.quadraticCurveTo(32 + Math.cos(m) * r * 0.86, 32 + Math.sin(m) * r * 0.86, x, y);
      }
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Construct a curved vault or skylight strip geometry spanning the hall depth.
 *
 * Parameters
 * ----------
 * wallHalfW
 *     Half width of the reading hall interior along X.
 * lengthZ
 *     Length of the reading hall along Z.
 * thetaStart
 *     Starting arch angle in radians where 0 is +X and PI is -X.
 * thetaEnd
 *     Ending arch angle in radians.
 * segments
 *     Number of arc segments across the curve.
 *
 * Returns
 * -------
 * geometry
 *     Indexed BufferGeometry following the elliptical barrel arch.
 */
function createArchStripGeometry(wallHalfW, lengthZ, thetaStart, thetaEnd, segments) {
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfZ = lengthZ / 2;

  for (let i = 0; i <= segments; i += 1) {
    const f = i / segments;
    const t = thetaStart + (thetaEnd - thetaStart) * f;
    const x = Math.cos(t) * wallHalfW;
    const y = WALL_HEIGHT + Math.sin(t) * ARCH_RISE;
    positions.push(x, y, -halfZ, x, y, halfZ);
    uvs.push(f, 0, f, 1);
  }
  for (let i = 0; i < segments; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Build an elliptical arch gable wall closing the upper end of the barrel vault.
 *
 * Parameters
 * ----------
 * wallHalfW
 *     Half width of the reading hall interior along X.
 * segments
 *     Number of segments along the arch curve.
 *
 * Returns
 * -------
 * geometry
 *     ShapeGeometry spanning y from WALL_HEIGHT to WALL_HEIGHT + ARCH_RISE.
 */
function createGableArchGeometry(wallHalfW, segments = 32) {
  const shape = new THREE.Shape();
  shape.moveTo(-wallHalfW, WALL_HEIGHT);
  for (let i = 0; i <= segments; i += 1) {
    const t = Math.PI - (i / segments) * Math.PI;
    shape.lineTo(Math.cos(t) * wallHalfW, WALL_HEIGHT + Math.sin(t) * ARCH_RISE);
  }
  shape.lineTo(wallHalfW, WALL_HEIGHT);
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

/**
 * Build the ornate quiet wall clock with brass bezel and animated hands.
 *
 * Returns
 * -------
 * clock
 *     Object containing the root group and pivoted hand references.
 */
function buildWallClock() {
  const group = new THREE.Group();
  group.name = "library-wall-clock";

  const brassMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.brassColor,
    roughness: 0.3,
    metalness: 0.82,
  });
  const walnutMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.wainscotColor,
    roughness: 0.72,
    metalness: 0.08,
  });

  const backing = new THREE.Mesh(
    new THREE.CylinderGeometry(1.52, 1.56, 0.16, 36),
    walnutMat,
  );
  backing.rotation.x = Math.PI / 2;
  group.add(backing);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.11, 12, 48), brassMat);
  bezel.position.z = 0.08;
  group.add(bezel);

  const faceTex = createClockFaceTexture();
  const faceMat = new THREE.MeshStandardMaterial({
    color: faceTex ? "#ffffff" : LIBRARY_STYLE.clockFace,
    map: faceTex,
    emissive: "#ffecc2",
    emissiveIntensity: 0.04,
    roughness: 0.8,
    metalness: 0.02,
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.34, 40), faceMat);
  face.position.z = 0.095;
  group.add(face);

  const inkMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.clockInk,
    roughness: 0.42,
    metalness: 0.35,
  });

  const hourPivot = new THREE.Group();
  hourPivot.position.z = 0.13;
  const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.68, 0.03), inkMat);
  hourHand.position.y = 0.28;
  hourPivot.add(hourHand);
  group.add(hourPivot);

  const minutePivot = new THREE.Group();
  minutePivot.position.z = 0.155;
  const minuteHand = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.96, 0.03), inkMat);
  minuteHand.position.y = 0.4;
  minutePivot.add(minuteHand);
  group.add(minutePivot);

  const secondPivot = new THREE.Group();
  secondPivot.position.z = 0.18;
  const secondHand = new THREE.Mesh(new THREE.BoxGeometry(0.026, 1.06, 0.02), brassMat);
  secondHand.position.y = 0.42;
  secondPivot.add(secondHand);
  group.add(secondPivot);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), brassMat);
  cap.position.z = 0.19;
  cap.scale.set(1, 1, 0.55);
  group.add(cap);

  const now = new Date();
  const baseSec =
    now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds() + now.getMilliseconds() / 1000;

  /**
   * Update hand rotations from base local time plus elapsed seconds.
   *
   * Parameters
   * ----------
   * elapsed
   *     Elapsed animation seconds.
   */
  const update = (elapsed) => {
    const total = baseSec + elapsed;
    const sec = total % 60;
    const min = (total / 60) % 60;
    const hr = (total / 3600) % 12;
    secondPivot.rotation.z = -(sec / 60) * Math.PI * 2;
    minutePivot.rotation.z = -(min / 60) * Math.PI * 2;
    hourPivot.rotation.z = -(hr / 12) * Math.PI * 2;
  };
  update(0);

  return { group, update };
}

/**
 * Build the sunlit reading hall floor, cream plaster walls, wainscoting,
 * arched glass skylight, ribs, brass shelf rail, and animated wall clock.
 *
 * Parameters
 * ----------
 * layout
 *     Hall dimensions containing wallHalfW, northWallZ, southWallZ, and arc params.
 *
 * Returns
 * -------
 * hall
 *     Object with group, floorMesh, and clock controller.
 */
function buildReadingHall(layout) {
  const { wallHalfW, northWallZ, southWallZ, centerZ, arcRadius, arcSpread, shelfHeight } = layout;
  const hallDepth = southWallZ - northWallZ;
  const hallCenterZ = (northWallZ + southWallZ) / 2;

  const group = new THREE.Group();
  group.name = "library-interior";

  const woodTex = createWoodFloorTexture(Math.max(4, Math.round(wallHalfW / 2.2)), Math.max(4, Math.round(hallDepth / 2.4)));
  const floorMat = new THREE.MeshStandardMaterial({
    color: woodTex ? "#ffffff" : LIBRARY_STYLE.floorColor,
    map: woodTex,
    roughness: 0.68,
    metalness: 0.06,
  });
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(wallHalfW * 2 + 0.4, 0.4, hallDepth + 0.4),
    floorMat,
  );
  floor.position.set(0, -0.2, hallCenterZ);
  floor.receiveShadow = true;
  floor.name = "walk-floor";
  group.add(floor);

  const rugTex = createRugTexture();
  const rug = new THREE.Mesh(
    new THREE.BoxGeometry(Math.min(13.5, wallHalfW * 0.95), 0.025, Math.min(11.0, hallDepth * 0.42)),
    new THREE.MeshStandardMaterial({
      color: rugTex ? "#ffffff" : LIBRARY_STYLE.rugColor,
      map: rugTex,
      roughness: 0.94,
    }),
  );
  rug.position.set(0, 0.012, 1.3);
  rug.receiveShadow = true;
  group.add(rug);

  const plasterTex = createPlasterWallTexture(3, 2);
  const plasterMat = new THREE.MeshStandardMaterial({
    color: plasterTex ? "#ffffff" : LIBRARY_STYLE.wallCream,
    map: plasterTex,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const wainscotMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.wainscotColor,
    roughness: 0.76,
    metalness: 0.04,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.wainscotTrim,
    roughness: 0.66,
    metalness: 0.08,
  });
  const ribMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.ribColor,
    roughness: 0.72,
    metalness: 0.06,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.brassColor,
    roughness: 0.34,
    metalness: 0.78,
  });

  const wallW = wallHalfW * 2;
  const upperWallH = WALL_HEIGHT;

  const northWall = new THREE.Mesh(new THREE.PlaneGeometry(wallW, upperWallH), plasterMat);
  northWall.position.set(0, upperWallH / 2, northWallZ);
  northWall.receiveShadow = true;
  group.add(northWall);

  const southWall = new THREE.Mesh(new THREE.PlaneGeometry(wallW, upperWallH), plasterMat);
  southWall.position.set(0, upperWallH / 2, southWallZ);
  southWall.rotation.y = Math.PI;
  southWall.receiveShadow = true;
  group.add(southWall);

  const westWall = new THREE.Mesh(new THREE.PlaneGeometry(hallDepth, upperWallH), plasterMat);
  westWall.position.set(-wallHalfW, upperWallH / 2, hallCenterZ);
  westWall.rotation.y = Math.PI / 2;
  westWall.receiveShadow = true;
  group.add(westWall);

  const eastWall = new THREE.Mesh(new THREE.PlaneGeometry(hallDepth, upperWallH), plasterMat);
  eastWall.position.set(wallHalfW, upperWallH / 2, hallCenterZ);
  eastWall.rotation.y = -Math.PI / 2;
  eastWall.receiveShadow = true;
  group.add(eastWall);

  const wainscotH = 2.15;
  const wainscotSpecs = [
    { w: wallW, d: 0.14, x: 0, z: northWallZ + 0.07 },
    { w: wallW, d: 0.14, x: 0, z: southWallZ - 0.07 },
    { w: 0.14, d: hallDepth, x: -wallHalfW + 0.07, z: hallCenterZ },
    { w: 0.14, d: hallDepth, x: wallHalfW - 0.07, z: hallCenterZ },
  ];
  for (const s of wainscotSpecs) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(s.w, wainscotH, s.d), wainscotMat);
    panel.position.set(s.x, wainscotH / 2, s.z);
    panel.receiveShadow = true;
    group.add(panel);

    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(s.w + 0.06, 0.14, s.d + 0.06),
      trimMat,
    );
    rail.position.set(s.x, wainscotH + 0.07, s.z);
    group.add(rail);

    const cornice = new THREE.Mesh(
      new THREE.BoxGeometry(s.w + 0.14, 0.28, s.d + 0.2),
      ribMat,
    );
    cornice.position.set(s.x, WALL_HEIGHT - 0.14, s.z);
    group.add(cornice);
  }

  const pilasterPositions = [];
  const zStep = hallDepth / 6;
  for (let i = 1; i < 6; i += 1) {
    const pz = northWallZ + i * zStep;
    pilasterPositions.push({ x: -wallHalfW + 0.18, z: pz, ry: Math.PI / 2 });
    pilasterPositions.push({ x: wallHalfW - 0.18, z: pz, ry: -Math.PI / 2 });
  }
  const xStep = wallW / 6;
  for (let i = 1; i < 6; i += 1) {
    if (i === 3) continue;
    const px = -wallHalfW + i * xStep;
    pilasterPositions.push({ x: px, z: northWallZ + 0.18, ry: 0 });
  }
  const pilasters = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, WALL_HEIGHT - 0.28, 0.28),
    wainscotMat,
    pilasterPositions.length,
  );
  const dummy = new THREE.Object3D();
  pilasterPositions.forEach((p, i) => {
    dummy.position.set(p.x, (WALL_HEIGHT - 0.28) / 2, p.z);
    dummy.rotation.set(0, p.ry, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    pilasters.setMatrixAt(i, dummy.matrix);
  });
  pilasters.instanceMatrix.needsUpdate = true;
  group.add(pilasters);

  const gablePlasterMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.wallCream,
    roughness: 0.92,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  const gableGeo = createGableArchGeometry(wallHalfW, 32);
  const northGable = new THREE.Mesh(gableGeo, gablePlasterMat);
  northGable.position.z = northWallZ;
  group.add(northGable);

  const southGable = new THREE.Mesh(gableGeo, gablePlasterMat);
  southGable.position.z = southWallZ;
  group.add(southGable);

  const vaultMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.vaultColor,
    roughness: 0.9,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });

  const leftVault = new THREE.Mesh(
    createArchStripGeometry(wallHalfW, hallDepth, Math.PI * 0.66, Math.PI, 14),
    vaultMat,
  );
  leftVault.position.z = hallCenterZ;
  group.add(leftVault);

  const rightVault = new THREE.Mesh(
    createArchStripGeometry(wallHalfW, hallDepth, 0, Math.PI * 0.34, 14),
    vaultMat,
  );
  rightVault.position.z = hallCenterZ;
  group.add(rightVault);

  const skyTex = createSkylightTexture();
  const skylightMat = new THREE.MeshBasicMaterial({
    color: skyTex ? "#ead6ab" : LIBRARY_STYLE.skylightGlass,
    map: skyTex,
    side: THREE.DoubleSide,
  });
  const skylight = new THREE.Mesh(
    createArchStripGeometry(wallHalfW, hallDepth, Math.PI * 0.34, Math.PI * 0.66, 16),
    skylightMat,
  );
  skylight.position.z = hallCenterZ;
  skylight.name = "library-skylight";
  group.add(skylight);

  const ribPoints = [];
  for (let i = 0; i <= 28; i += 1) {
    const t = 0.015 + (i / 28) * (Math.PI - 0.03);
    ribPoints.push(
      new THREE.Vector3(Math.cos(t) * (wallHalfW - 0.14), WALL_HEIGHT + Math.sin(t) * (ARCH_RISE - 0.12), 0),
    );
  }
  const ribCurve = new THREE.CatmullRomCurve3(ribPoints);
  const ribGeo = new THREE.TubeGeometry(ribCurve, 28, 0.19, 6, false);
  const ribCount = 5;
  const ribs = new THREE.InstancedMesh(ribGeo, ribMat, ribCount);
  for (let i = 0; i < ribCount; i += 1) {
    const rz = northWallZ + ((i + 1) / (ribCount + 1)) * hallDepth;
    dummy.position.set(0, 0, rz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    ribs.setMatrixAt(i, dummy.matrix);
  }
  ribs.instanceMatrix.needsUpdate = true;
  group.add(ribs);

  const mullionAngles = [0.34, 0.42, 0.5, 0.58, 0.66];
  const mullions = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, 0.14, hallDepth),
    ribMat,
    mullionAngles.length,
  );
  mullionAngles.forEach((frac, i) => {
    const t = frac * Math.PI;
    dummy.position.set(
      Math.cos(t) * (wallHalfW - 0.12),
      WALL_HEIGHT + Math.sin(t) * (ARCH_RISE - 0.12),
      hallCenterZ,
    );
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    mullions.setMatrixAt(i, dummy.matrix);
  });
  mullions.instanceMatrix.needsUpdate = true;
  group.add(mullions);

  const railHalf = Math.max(0.42, arcSpread * 0.52);
  const railPts = [];
  const railSteps = 24;
  const railRadius = Math.max(4, arcRadius - 0.68);
  for (let i = 0; i <= railSteps; i += 1) {
    const angle = -railHalf + (i / railSteps) * railHalf * 2;
    railPts.push(
      new THREE.Vector3(
        Math.sin(angle) * railRadius,
        shelfHeight - 0.3,
        centerZ - Math.cos(angle) * railRadius,
      ),
    );
  }
  const railGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPts), 32, 0.042, 8, false);
  group.add(new THREE.Mesh(railGeo, brassMat));

  const clock = buildWallClock();
  clock.group.scale.setScalar(0.76);
  clock.group.position.set(0, 6.72, northWallZ + 0.36);
  group.add(clock.group);

  return { group, floorMesh: floor, clock };
}

/**
 * Build walnut reading desks, upholstered chairs, banker lamps, and soft light pools
 * using instanced geometry for minimal draw calls.
 *
 * Parameters
 * ----------
 * deskSpecs
 *     Array of desk descriptor objects with x, z, width, depth, yaw, and lampSide.
 *
 * Returns
 * -------
 * result
 *     Object containing the desks group and horizontal obstacle bounding boxes.
 */
function buildReadingDesks(deskSpecs) {
  const group = new THREE.Group();
  group.name = "library-reading-desks";

  if (deskSpecs.length === 0) {
    return { group, obstacles: [] };
  }

  const woodMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.deskWood,
    roughness: 0.58,
    metalness: 0.06,
  });
  const legMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.deskLeg,
    roughness: 0.68,
    metalness: 0.08,
  });
  const blotterMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.deskBlotter,
    roughness: 0.86,
  });
  const cushionMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.chairCushion,
    roughness: 0.82,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.brassColor,
    roughness: 0.28,
    metalness: 0.85,
  });
  const shadeMat = new THREE.MeshStandardMaterial({
    color: LIBRARY_STYLE.lampShadeGreen,
    emissive: LIBRARY_STYLE.lampShadeGlow,
    emissiveIntensity: 0.72,
    roughness: 0.22,
    metalness: 0.15,
  });
  const bulbMat = new THREE.MeshBasicMaterial({
    color: LIBRARY_STYLE.lampBulbColor,
  });
  const poolTex = createSoftDiscTexture();
  const poolMat = new THREE.MeshBasicMaterial({
    color: "#ffd98c",
    map: poolTex,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const deskCount = deskSpecs.length;
  const chairsPerDesk = deskSpecs.reduce((acc, s) => acc + (s.chairs ?? 0), 0);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitCyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 12);

  const woodParts = new THREE.InstancedMesh(unitBox, woodMat, deskCount * 2 + chairsPerDesk);
  woodParts.castShadow = true;
  woodParts.receiveShadow = true;
  const legParts = new THREE.InstancedMesh(unitBox, legMat, deskCount * 4 + chairsPerDesk * 4);
  legParts.castShadow = true;
  const blotterParts = new THREE.InstancedMesh(unitBox, blotterMat, deskCount);
  blotterParts.receiveShadow = true;
  const cushionParts = new THREE.InstancedMesh(unitBox, cushionMat, Math.max(1, chairsPerDesk));
  const brassParts = new THREE.InstancedMesh(unitCyl, brassMat, deskCount * 2);
  const shadeParts = new THREE.InstancedMesh(unitCyl, shadeMat, deskCount);
  const bulbParts = new THREE.InstancedMesh(new THREE.SphereGeometry(0.065, 8, 6), bulbMat, deskCount);
  const glowPools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 0.9), poolMat, deskCount);

  const parent = new THREE.Object3D();
  const child = new THREE.Object3D();
  const matWorld = new THREE.Matrix4();
  const composePart = (px, py, pz, sx, sy, sz, rx = 0, ry = 0, rz = 0) => {
    child.position.set(px, py, pz);
    child.rotation.set(rx, ry, rz);
    child.scale.set(sx, sy, sz);
    child.updateMatrix();
    matWorld.multiplyMatrices(parent.matrix, child.matrix);
    return matWorld;
  };

  let woodIdx = 0;
  let legIdx = 0;
  let cushionIdx = 0;
  let brassIdx = 0;
  const obstacles = [];

  deskSpecs.forEach((spec, i) => {
    parent.position.set(spec.x, 0, spec.z);
    parent.rotation.set(0, spec.yaw ?? 0, 0);
    parent.updateMatrix();

    const w = spec.width;
    const d = spec.depth;
    woodParts.setMatrixAt(woodIdx++, composePart(0, DESK_HEIGHT - 0.045, 0, w, 0.09, d));
    woodParts.setMatrixAt(woodIdx++, composePart(0, DESK_HEIGHT - 0.16, 0, w - 0.24, 0.14, d - 0.24));

    const lx = w / 2 - 0.2;
    const lz = d / 2 - 0.2;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        legParts.setMatrixAt(
          legIdx++,
          composePart(sx * lx, (DESK_HEIGHT - 0.09) / 2, sz * lz, 0.1, DESK_HEIGHT - 0.09, 0.1),
        );
      }
    }

    blotterParts.setMatrixAt(
      i,
      composePart(0, DESK_HEIGHT + 0.008, 0.06, Math.min(w - 0.55, 2.0), 0.016, Math.min(d - 0.35, 0.85)),
    );

    const lampX = (spec.lampSide ?? -1) * (w / 2 - 0.42);
    const lampZ = -d / 2 + 0.34;
    brassParts.setMatrixAt(brassIdx++, composePart(lampX, DESK_HEIGHT + 0.03, lampZ, 0.26, 0.06, 0.26));
    brassParts.setMatrixAt(brassIdx++, composePart(lampX, DESK_HEIGHT + 0.24, lampZ, 0.04, 0.42, 0.04));
    shadeParts.setMatrixAt(
      i,
      composePart(lampX, DESK_HEIGHT + 0.46, lampZ + 0.06, 0.2, 0.34, 0.2, 0, 0, Math.PI / 2),
    );
    bulbParts.setMatrixAt(i, composePart(lampX, DESK_HEIGHT + 0.41, lampZ + 0.06, 1, 1, 1));
    glowPools.setMatrixAt(
      i,
      composePart(lampX, DESK_HEIGHT + 0.02, lampZ + 0.22, 1.0, 1.0, 1.0, -Math.PI / 2, 0, 0),
    );

    const countChairs = spec.chairs ?? 0;
    for (let c = 0; c < countChairs; c += 1) {
      const side = countChairs === 1 ? 0 : c === 0 ? -0.78 : 0.78;
      const cz = d / 2 + 0.34;
      cushionParts.setMatrixAt(cushionIdx++, composePart(side, 0.46, cz, 0.48, 0.08, 0.46));
      woodParts.setMatrixAt(woodIdx++, composePart(side, 0.78, cz + 0.22, 0.46, 0.52, 0.06));
      for (const sx of [-0.19, 0.19]) {
        for (const sz of [-0.18, 0.18]) {
          legParts.setMatrixAt(legIdx++, composePart(side + sx, 0.23, cz + sz, 0.05, 0.46, 0.05));
        }
      }
    }

    obstacles.push({
      minX: spec.x - w / 2 - 0.35,
      maxX: spec.x + w / 2 + 0.35,
      minZ: spec.z - d / 2 - 0.35,
      maxZ: spec.z + d / 2 + (countChairs > 0 ? 0.72 : 0.35),
    });
  });

  woodParts.count = woodIdx;
  legParts.count = legIdx;
  cushionParts.count = cushionIdx;
  brassParts.count = brassIdx;

  for (const mesh of [woodParts, legParts, blotterParts, cushionParts, brassParts, shadeParts, bulbParts, glowPools]) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.count > 0) {
      mesh.computeBoundingSphere();
      group.add(mesh);
    }
  }

  return { group, obstacles };
}

/**
 * Create soft slanted volumetric sunlight cones descending from the arched skylight.
 *
 * Parameters
 * ----------
 * northWallZ
 *     Z coordinate of the north wall.
 * southWallZ
 *     Z coordinate of the south wall.
 *
 * Returns
 * -------
 * result
 *     Object containing the sunbeams group, material uniforms, and beam anchors.
 */
function buildSunbeams(northWallZ, southWallZ) {
  const group = new THREE.Group();
  group.name = "library-sunbeams";

  const uniforms = {
    uColor: { value: new THREE.Color(LIBRARY_STYLE.sunbeamColor) },
    uIntensity: { value: 0.036 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: [
      "varying vec2 vUv;",
      "varying vec3 vNormalView;",
      "varying vec3 vViewPos;",
      "void main() {",
      "  vUv = uv;",
      "  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);",
      "  vViewPos = -mvPos.xyz;",
      "  vNormalView = normalize(normalMatrix * normal);",
      "  gl_Position = projectionMatrix * mvPos;",
      "}",
    ].join("\n"),
    fragmentShader: [
      "uniform vec3 uColor;",
      "uniform float uIntensity;",
      "varying vec2 vUv;",
      "varying vec3 vNormalView;",
      "varying vec3 vViewPos;",
      "void main() {",
      "  float fresnel = abs(dot(normalize(vNormalView), normalize(vViewPos)));",
      "  float edge = pow(clamp(fresnel, 0.0, 1.0), 2.1);",
      "  float topFade = smoothstep(1.0, 0.8, vUv.y);",
      "  float bottomFade = smoothstep(0.0, 0.36, vUv.y);",
      "  float alpha = edge * topFade * bottomFade * uIntensity;",
      "  gl_FragColor = vec4(uColor, alpha);",
      "}",
    ].join("\n"),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const beamLength = 12.6;
  const beamGeo = new THREE.CylinderGeometry(0.95, 2.25, beamLength, 20, 1, true);
  const rayDir = new THREE.Vector3(-4.6, -11.4, -1.6).normalize();
  const quat = new THREE.Quaternion().setFromUnitVectors(UNIT_DOWN, rayDir);

  const beamOffsets = [
    new THREE.Vector3(-0.9, WALL_HEIGHT + ARCH_RISE - 0.9, -1.0),
    new THREE.Vector3(3.8, WALL_HEIGHT + ARCH_RISE - 0.9, 1.2),
    new THREE.Vector3(1.8, WALL_HEIGHT + ARCH_RISE - 0.9, 5.2),
  ];
  const anchors = [];

  for (const topPos of beamOffsets) {
    const center = topPos.clone().addScaledVector(rayDir, beamLength * 0.5);
    const mesh = new THREE.Mesh(beamGeo, material);
    mesh.position.copy(center);
    mesh.quaternion.copy(quat);
    group.add(mesh);
    anchors.push({ top: topPos, dir: rayDir, length: beamLength });
  }

  return { group, uniforms, anchors };
}

/**
 * Create drifting golden dust motes concentrated inside the sunlit shafts.
 *
 * Parameters
 * ----------
 * rng
 *     Deterministic random generator.
 * beamAnchors
 *     Array of sunlight shaft origin and direction records.
 *
 * Returns
 * -------
 * dust
 *     Object containing the Points mesh, base coordinates, and motion phases.
 */
function buildDustMotes(rng, beamAnchors) {
  const count = 240;
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  for (let i = 0; i < count; i += 1) {
    let x = 0;
    let y = 0;
    let z = 0;
    if (beamAnchors.length > 0 && i < count * 0.72) {
      const anchor = beamAnchors[i % beamAnchors.length];
      const along = 0.08 + rng() * 0.86;
      const spread = 0.9 + along * 1.4;
      x = anchor.top.x + anchor.dir.x * anchor.length * along + (rng() - 0.5) * spread * 1.4;
      y = anchor.top.y + anchor.dir.y * anchor.length * along + (rng() - 0.5) * 0.6;
      z = anchor.top.z + anchor.dir.z * anchor.length * along + (rng() - 0.5) * spread * 1.4;
    } else {
      x = (rng() - 0.5) * 20;
      y = 1.0 + rng() * 7.5;
      z = (rng() - 0.5) * 18;
    }
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = Math.max(0.4, y);
    basePositions[i * 3 + 2] = z;
    positions[i * 3] = x;
    positions[i * 3 + 1] = basePositions[i * 3 + 1];
    positions[i * 3 + 2] = z;
    phases[i] = rng() * Math.PI * 2;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const discTex = createSoftDiscTexture();
  const material = new THREE.PointsMaterial({
    color: LIBRARY_STYLE.dustColor,
    map: discTex,
    size: 0.16,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.name = "library-dust";
  return { points, basePositions, phases };
}

/**
 * Build spine binding band descriptors encoded by repository shape kind.
 *
 * Parameters
 * ----------
 * shape
 *     Canonical shape identifier from node.shape.
 * thickness
 *     Book spine width.
 * height
 *     Book vertical height.
 *
 * Returns
 * -------
 * bands
 *     Array of local transform descriptors relative to the book base center.
 */
function buildBindingBands(shape, thickness, height) {
  const zFront = BOOK_DEPTH / 2 + 0.01;
  const fullW = thickness + 0.018;
  switch (shape) {
    case "square":
      return [0.18, 0.5, 0.82].map((f) => ({
        x: 0,
        y: height * f,
        z: zFront,
        sx: fullW,
        sy: 0.052,
        sz: 0.036,
        rz: 0,
      }));
    case "diamond":
      return [
        { x: 0, y: height * 0.2, z: zFront, sx: fullW, sy: 0.04, sz: 0.032, rz: 0 },
        { x: 0, y: height * 0.8, z: zFront, sx: fullW, sy: 0.04, sz: 0.032, rz: 0 },
        {
          x: 0,
          y: height * 0.5,
          z: zFront + 0.008,
          sx: Math.min(fullW * 0.62, 0.12),
          sy: Math.min(fullW * 0.62, 0.12),
          sz: 0.036,
          rz: Math.PI / 4,
        },
      ];
    case "ring":
      return [0.18, 0.255, 0.745, 0.82].map((f) => ({
        x: 0,
        y: height * f,
        z: zFront,
        sx: fullW,
        sy: 0.026,
        sz: 0.034,
        rz: 0,
      }));
    case "triangle":
      return [
        { x: 0, y: height * 0.8, z: zFront, sx: fullW, sy: 0.068, sz: 0.038, rz: 0 },
        { x: 0, y: height * 0.14, z: zFront, sx: fullW, sy: 0.034, sz: 0.032, rz: 0 },
        {
          x: 0,
          y: height * 0.47,
          z: zFront + 0.005,
          sx: Math.max(0.035, thickness * 0.22),
          sy: height * 0.42,
          sz: 0.03,
          rz: 0,
        },
      ];
    case "circle":
    default:
      return [0.22, 0.78].map((f) => ({
        x: 0,
        y: height * f,
        z: zFront,
        sx: fullW,
        sy: 0.044,
        sz: 0.034,
        rz: 0,
      }));
  }
}

/**
 * Compute world-space transforms for every batched book mesh from current record state.
 *
 * Updates opaque, search-matched, and search-dimmed cover instanced meshes along with
 * pages, binding bands, golden bridge ribbons, and dormant dust caps.
 */
function rebuildBookInstances() {
  if (!state) return;
  const { bookBatch, nodes, searchQuery, focusedRepo } = state;
  const q = searchQuery;

  state.kit.renderer.scene.updateMatrixWorld(true);

  let opaqueIdx = 0;
  let matchedIdx = 0;
  let dimmedIdx = 0;
  let pageIdx = 0;
  let bandIdx = 0;
  let ribbonIdx = 0;
  let dustIdx = 0;
  let labelIdx = 0;
  let cobwebIdx = 0;

  const opaqueLookup = [];
  const matchedLookup = [];
  const dimmedLookup = [];

  const partObj = new THREE.Object3D();
  const bookMat = new THREE.Matrix4();
  const partMat = new THREE.Matrix4();
  const offsetVec = new THREE.Vector3();

  for (const rec of nodes.values()) {
    if (rec.isOpen) {
      const lift = rec.repoName === focusedRepo ? 0.14 : q.length > 0 && rec.matched ? 0.08 : 0;
      rec.group.position.set(rec.baseX, rec.baseY + lift, rec.baseZ);
      rec.group.updateMatrixWorld(true);
      bookMat.copy(rec.group.matrixWorld);
      const isMatchedOpen = q.length === 0 || rec.matched;
      const isHighlightedOpen = rec.repoName === focusedRepo || (q.length > 0 && rec.matched);
      partObj.position.set(0, 0.015, 0);
      partObj.rotation.set(0, 0, 0);
      partObj.scale.set(OPEN_PAGE_W * 2 + 0.05, 0.03, OPEN_PAGE_H + 0.04);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      const target = !isMatchedOpen
        ? ["coversDimmed", dimmedLookup, dimmedIdx++]
        : isHighlightedOpen
          ? ["coversMatched", matchedLookup, matchedIdx++]
          : ["coversOpaque", opaqueLookup, opaqueIdx++];
      bookBatch[target[0]].setMatrixAt(target[2], partMat);
      bookBatch[target[0]].setColorAt(target[2], rec.coverColor);
      target[1].push(rec.repoName);
      for (const side of [-1, 1]) {
        partObj.position.set(side * (OPEN_PAGE_W / 2 + 0.006), 0.05, 0);
        partObj.rotation.set(0, 0, side * 0.07);
        partObj.scale.set(OPEN_PAGE_W, 0.035, OPEN_PAGE_H);
        partObj.updateMatrix();
        partMat.multiplyMatrices(bookMat, partObj.matrix);
        bookBatch.pages.setMatrixAt(pageIdx, partMat);
        bookBatch.pages.setColorAt(pageIdx, rec.pagesColor);
        pageIdx += 1;
      }
      offsetVec.set(0, 0.06, 0).applyMatrix4(bookMat);
      rec.worldCenter.copy(offsetVec);
      continue;
    }
    const pull =
      rec.repoName === focusedRepo
        ? rec.isDeskStack
          ? 0.16
          : 0.26
        : q.length > 0 && rec.matched
          ? rec.isDeskStack
            ? 0.1
            : 0.2
          : 0;

    if (rec.isDeskStack) {
      rec.group.position.set(rec.baseX, rec.baseY + pull, rec.baseZ);
    } else {
      rec.group.position.set(rec.baseX, rec.baseY, rec.baseZ + pull);
    }
    rec.group.updateMatrixWorld(true);
    bookMat.copy(rec.group.matrixWorld);

    partObj.position.set(0, rec.height / 2, 0);
    partObj.rotation.set(0, 0, 0);
    partObj.scale.set(rec.thickness, rec.height, BOOK_DEPTH);
    partObj.updateMatrix();
    partMat.multiplyMatrices(bookMat, partObj.matrix);

    const isMatched = q.length === 0 || rec.matched;
    const isHighlighted = rec.repoName === focusedRepo || (q.length > 0 && rec.matched);

    if (!isMatched) {
      bookBatch.coversDimmed.setMatrixAt(dimmedIdx, partMat);
      bookBatch.coversDimmed.setColorAt(dimmedIdx, rec.coverColor);
      dimmedLookup.push(rec.repoName);
      dimmedIdx += 1;
    } else if (isHighlighted) {
      bookBatch.coversMatched.setMatrixAt(matchedIdx, partMat);
      bookBatch.coversMatched.setColorAt(matchedIdx, rec.coverColor);
      matchedLookup.push(rec.repoName);
      matchedIdx += 1;
    } else {
      bookBatch.coversOpaque.setMatrixAt(opaqueIdx, partMat);
      bookBatch.coversOpaque.setColorAt(opaqueIdx, rec.coverColor);
      opaqueLookup.push(rec.repoName);
      opaqueIdx += 1;
    }

    partObj.position.set(0, rec.height / 2, -BOOK_DEPTH / 2 + 0.04);
    partObj.rotation.set(0, 0, 0);
    partObj.scale.set(rec.thickness * 0.78, rec.height * 0.92, BOOK_DEPTH * 0.14);
    partObj.updateMatrix();
    partMat.multiplyMatrices(bookMat, partObj.matrix);
    bookBatch.pages.setMatrixAt(pageIdx, partMat);
    bookBatch.pages.setColorAt(pageIdx, rec.pagesColor);
    pageIdx += 1;

    for (const band of rec.bands) {
      partObj.position.set(band.x, band.y, band.z);
      partObj.rotation.set(0, 0, band.rz);
      partObj.scale.set(band.sx, band.sy, band.sz);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.bands.setMatrixAt(bandIdx, partMat);
      bookBatch.bands.setColorAt(bandIdx, rec.bandColor);
      bandIdx += 1;
    }

    if (rec.isBridge) {
      const rw = Math.max(0.048, rec.thickness * 0.28);
      partObj.position.set(0, rec.height * 0.85, BOOK_DEPTH / 2 + 0.022);
      partObj.rotation.set(0, 0, 0);
      partObj.scale.set(rw, rec.height * 0.34, 0.026);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.ribbons.setMatrixAt(ribbonIdx, partMat);
      bookBatch.ribbons.setColorAt(ribbonIdx, state.ribbonGoldColor);
      ribbonIdx += 1;

      partObj.position.set(0, rec.height + 0.014, 0.18);
      partObj.rotation.set(0, 0, 0);
      partObj.scale.set(rw, 0.026, BOOK_DEPTH * 0.56);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.ribbons.setMatrixAt(ribbonIdx, partMat);
      bookBatch.ribbons.setColorAt(ribbonIdx, state.ribbonGoldColor);
      ribbonIdx += 1;
    }

    if (rec.label) {
      const torn = rec.label === "torn";
      partObj.position.set(
        torn ? rec.thickness * 0.1 : 0,
        rec.height * (torn ? 0.67 : 0.6),
        BOOK_DEPTH / 2 + 0.03,
      );
      partObj.rotation.set(0, 0, torn ? 0.38 : 0);
      partObj.scale.set(rec.thickness * (torn ? 0.5 : 0.72), rec.height * (torn ? 0.07 : 0.16), 0.012);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.labels.setMatrixAt(labelIdx, partMat);
      labelIdx += 1;
    }

    if (rec.cobweb) {
      const side = rec.repoName.length % 2 === 0 ? 1 : -1;
      partObj.position.set(side * rec.thickness * 0.5, rec.height + 0.04, BOOK_DEPTH / 2 + 0.04);
      partObj.rotation.set(0, 0, side * 0.5);
      partObj.scale.set(0.26, 0.26, 1);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.cobwebs.setMatrixAt(cobwebIdx, partMat);
      cobwebIdx += 1;
    }

    if (rec.isDormant) {
      partObj.position.set(0, rec.height + 0.016, 0);
      partObj.rotation.set(0, 0, 0);
      partObj.scale.set(rec.thickness * 0.96, 0.032, BOOK_DEPTH * 0.96);
      partObj.updateMatrix();
      partMat.multiplyMatrices(bookMat, partObj.matrix);
      bookBatch.dustCaps.setMatrixAt(dustIdx, partMat);
      dustIdx += 1;
    }

    offsetVec.set(0, rec.height / 2, 0).applyMatrix4(bookMat);
    rec.worldCenter.copy(offsetVec);
  }

  bookBatch.coversOpaque.count = opaqueIdx;
  bookBatch.coversOpaque.userData.repoLookup = opaqueLookup;
  bookBatch.coversMatched.count = matchedIdx;
  bookBatch.coversMatched.userData.repoLookup = matchedLookup;
  bookBatch.coversDimmed.count = dimmedIdx;
  bookBatch.coversDimmed.userData.repoLookup = dimmedLookup;
  bookBatch.pages.count = pageIdx;
  bookBatch.bands.count = bandIdx;
  bookBatch.ribbons.count = ribbonIdx;
  bookBatch.dustCaps.count = dustIdx;
  bookBatch.labels.count = labelIdx;
  bookBatch.cobwebs.count = cobwebIdx;

  for (const mesh of Object.values(bookBatch)) {
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) {
      mesh.instanceColor.needsUpdate = true;
    }
    if (mesh.count > 0) {
      mesh.computeBoundingSphere();
    }
  }
}

/**
 * Update the warm golden focus halo and local accent light around a selected book.
 *
 * Parameters
 * ----------
 * repoName
 *     Selected repository name or null to clear the highlight.
 */
function setFocusedHighlight(repoName) {
  if (!state) return;
  state.focusedRepo = repoName && state.nodes.has(repoName) ? repoName : null;
  rebuildBookInstances();

  const { focusHalo, focusLight } = state;
  if (!state.focusedRepo) {
    focusHalo.visible = false;
    focusLight.visible = false;
    state.kit.renderer.needsRender = true;
    return;
  }

  const rec = state.nodes.get(state.focusedRepo);
  rec.group.updateMatrixWorld(true);
  focusHalo.position.copy(rec.worldCenter);
  rec.group.getWorldQuaternion(focusHalo.quaternion);
  if (rec.isOpen) {
    focusHalo.scale.set(OPEN_PAGE_W * 2 + 0.2, 0.2, OPEN_PAGE_H + 0.18);
  } else {
    focusHalo.scale.set(rec.thickness + 0.14, rec.height + 0.12, BOOK_DEPTH + 0.16);
  }
  focusHalo.visible = true;

  const outward = rec.isOpen
    ? new THREE.Vector3(0, 1, 0)
    : new THREE.Vector3(0, 0, 1).applyQuaternion(focusHalo.quaternion);
  focusLight.position.copy(rec.worldCenter).addScaledVector(outward, 0.9);
  focusLight.intensity = 2.1;
  focusLight.visible = true;
  state.kit.renderer.needsRender = true;
}

/**
 * Compute horizontal shelf arc parameters scaled to cluster count.
 *
 * Parameters
 * ----------
 * shelfCount
 *     Number of non-uncertain bookshelf clusters.
 *
 * Returns
 * -------
 * layout
 *     Object describing shelf dimensions, semicircle geometry, and hall bounds.
 */
function computeHallLayout(shelfCount) {
  const safeCount = Math.max(1, shelfCount);
  const shelfWidth = safeCount <= 3 ? 5.6 : safeCount <= 6 ? 4.8 : safeCount <= 9 ? 4.25 : 3.85;
  const shelfHeight = 4.35;
  const shelfDepth = 1.15;
  const arcSpread =
    safeCount === 1
      ? 0
      : Math.min(Math.PI * 0.94, Math.max(0.62, (safeCount - 1) * (safeCount <= 4 ? 0.56 : 0.42)));
  const chordSpacing = shelfWidth + 0.44;
  const minArcRadius =
    safeCount === 1 ? 8.2 : Math.max(8.4, ((safeCount - 1) * chordSpacing) / Math.max(0.55, arcSpread));
  const arcRadius = Math.min(13.2, minArcRadius);
  const centerZ = safeCount <= 3 ? 1.4 : 1.9;
  const wallHalfW = Math.max(14.6, arcRadius + 3.4);
  const northWallZ = Math.min(-12.0, centerZ - arcRadius - 2.6);
  const southWallZ = 18.8;

  return {
    shelfWidth,
    shelfHeight,
    shelfDepth,
    arcSpread,
    arcRadius,
    centerZ,
    wallHalfW,
    northWallZ,
    southWallZ,
  };
}

/**
 * Filter book spines by matching repository metadata against a search query.
 *
 * Parameters
 * ----------
 * query
 *     Search string matched against repoName, description, language, and terms.
 */
export function setSearchFilter(query) {
  if (!state) return;
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  state.searchQuery = q;
  for (const rec of state.nodes.values()) {
    const { node } = rec;
    const haystack = [
      node.repoName,
      node.description,
      node.language,
      ...(node.topTerms ?? []),
    ]
      .join(" ")
      .toLowerCase();
    rec.matched = q.length === 0 || haystack.includes(q);
  }
  rebuildBookInstances();
  state.kit.renderer.needsRender = true;
}

/**
 * Draw a glowing golden ribbon arc and waypoint beads linking repositories in order.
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
  state.followMaterials = [];

  if (!Array.isArray(repoNames) || repoNames.length < 2) {
    state.kit.renderer.needsRender = true;
    return;
  }

  state.kit.renderer.scene.updateMatrixWorld(true);
  const points = [];
  const outward = new THREE.Vector3();
  const quat = new THREE.Quaternion();

  for (const name of repoNames) {
    const rec = state.nodes.get(name);
    if (!rec) continue;
    rec.group.getWorldQuaternion(quat);
    outward.set(0, 0, 1).applyQuaternion(quat);
    const pt = rec.worldCenter.clone().addScaledVector(outward, 0.55);
    pt.y += 0.12;
    points.push(pt);
  }

  if (points.length >= 2) {
    const arcPoints = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      const a = points[i];
      const b = points[i + 1];
      const mid = a.clone().lerp(b, 0.5);
      const span = a.distanceTo(b);
      mid.y += Math.min(2.6, 0.9 + span * 0.16);
      mid.multiplyScalar(0.88).add(new THREE.Vector3(0, mid.y * 0.12, 0.2));
      arcPoints.push(a, mid, b);
    }
    const curve = new THREE.CatmullRomCurve3(arcPoints);
    const tubularSegments = Math.max(28, points.length * 18);

    const coreMat = new THREE.MeshBasicMaterial({
      color: LIBRARY_STYLE.followLine,
      transparent: true,
      opacity: 0.96,
    });
    const core = new THREE.Mesh(
      new THREE.TubeGeometry(curve, tubularSegments, 0.055, 8, false),
      coreMat,
    );
    followGroup.add(core);

    const haloMat = new THREE.MeshBasicMaterial({
      color: LIBRARY_STYLE.followGlow,
      transparent: true,
      opacity: 0.34,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(
      new THREE.TubeGeometry(curve, tubularSegments, 0.15, 8, false),
      haloMat,
    );
    followGroup.add(halo);

    const beadGeo = new THREE.SphereGeometry(0.11, 12, 10);
    const beads = new THREE.InstancedMesh(beadGeo, coreMat, points.length);
    const dummy = new THREE.Object3D();
    points.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.scale.setScalar(idx === 0 || idx === points.length - 1 ? 1.25 : 0.95);
      dummy.updateMatrix();
      beads.setMatrixAt(idx, dummy.matrix);
    });
    beads.instanceMatrix.needsUpdate = true;
    followGroup.add(beads);

    state.followMaterials = [coreMat, haloMat];
  }

  state.kit.renderer.needsRender = true;
}

/**
 * Highlight a repository book with a warm golden glow and smoothly glide to inspect it.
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

  setFocusedHighlight(repoName);
  state.kit.renderer.scene.updateMatrixWorld(true);
  const target = record.worldCenter.clone();
  const quat = new THREE.Quaternion();
  record.group.getWorldQuaternion(quat);

  let camPos;
  let walkPos;
  if (record.isDeskStack || record.isOpen) {
    camPos = target.clone().add(new THREE.Vector3(1.6, 1.85, 3.35));
    walkPos = new THREE.Vector3(target.x + 1.5, 0, target.z + 2.0);
  } else {
    const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    const side = new THREE.Vector3(1, 0, 0).applyQuaternion(quat);
    camPos = target
      .clone()
      .addScaledVector(outward, 4.4)
      .add(new THREE.Vector3(0, 0.85, 0));
    walkPos = target
      .clone()
      .addScaledVector(outward, 2.55)
      .addScaledVector(side, 1.15);
  }

  const { bounds } = state;
  camPos.x = Math.max(bounds.minX - 1.2, Math.min(bounds.maxX + 1.2, camPos.x));
  camPos.z = Math.max(bounds.minZ - 1.8, Math.min(bounds.maxZ + 6.5, camPos.z));
  camPos.y = Math.max(1.3, Math.min(9.5, camPos.y));

  state.followCharacterCamera = false;
  state.focusGoal = { target, camera: camPos };
  state.controller.walkTo(walkPos.x, walkPos.z);

  if (state.kit.renderer.reducedMotion && state.kit.renderer.controls) {
    state.kit.renderer.controls.target.copy(target);
    state.kit.renderer.camera.position.copy(camPos);
    state.kit.renderer.controls.update();
    state.focusGoal = null;
  }
  state.kit.renderer.needsRender = true;
}

/**
 * Take the five answers: shelves become areas, start-here books lie open on the
 * reading tables, spines show activity and tidy marks. Rebuilds the hall once
 * when the answers change what goes where.
 *
 * Parameters
 * ----------
 * answers
 *     buildAnswers() result, or null.
 */
export function setAnswers(answers) {
  lastAnswers = answers ?? null;
  if (!state || !answers) return;
  if (state.answersUsed === answers) return;
  const { atlas, seed, kit } = state;
  if (!planShelves(atlas, answers).usesAnswers) return;
  init(atlas, seed, kit);
}

/**
 * Frame one area's shelf.
 *
 * Parameters
 * ----------
 * areaId
 *     Area.id from the answers.
 */
export function focusArea(areaId) {
  if (!state) return;
  const shelf = state.shelfByArea.get(areaId);
  if (!shelf) {
    const onTable = [...state.nodes.values()].find(
      (r) => r.isOpen && state.answersUsed && areaOfOpenBook(r.repoName) === areaId,
    );
    if (onTable) focusRepo(onTable.repoName);
    return;
  }
  shelf.updateMatrixWorld(true);
  const quat = new THREE.Quaternion();
  shelf.getWorldQuaternion(quat);
  const outward = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
  const target = new THREE.Vector3();
  shelf.getWorldPosition(target);
  target.y = state.layout.shelfHeight * 0.5;
  const camPos = target.clone().addScaledVector(outward, 7.2);
  camPos.y = state.layout.shelfHeight * 0.62;
  const { bounds } = state;
  camPos.x = Math.max(bounds.minX - 1.2, Math.min(bounds.maxX + 1.2, camPos.x));
  camPos.z = Math.max(bounds.minZ - 1.8, Math.min(bounds.maxZ + 6.5, camPos.z));

  state.followCharacterCamera = false;
  const renderer = state.kit.renderer;
  if (renderer.reducedMotion && renderer.controls) {
    renderer.controls.target.copy(target);
    renderer.camera.position.copy(camPos);
    renderer.controls.update();
    state.focusGoal = null;
  } else {
    state.focusGoal = { target, camera: camPos };
  }
  renderer.needsRender = true;
}

/**
 * Area id of an open (start-here) book, read from the answers it came from.
 *
 * Parameters
 * ----------
 * repoName
 *     Repository name.
 *
 * Returns
 * -------
 * areaId
 *     Area id or null.
 */
function areaOfOpenBook(repoName) {
  for (const area of state?.answersUsed?.areas ?? []) {
    if (area.repos?.includes(repoName)) return area.id;
  }
  return null;
}

/**
 * Lift and glow one book; with moveCamera also walk over and look at it.
 *
 * Parameters
 * ----------
 * repoName
 *     Repository name, or null to clear.
 * options
 *     { moveCamera } (default true). False only highlights.
 */
export function highlightRepo(repoName, { moveCamera = true } = {}) {
  if (!state) return;
  if (!repoName || !state.nodes.has(repoName)) {
    setFocusedHighlight(null);
    return;
  }
  if (moveCamera) focusRepo(repoName);
  else setFocusedHighlight(repoName);
}

/**
 * Update renderer quality tier for the library reading hall scene.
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
 * Clean up library event listeners, controller, control overrides, and scene objects.
 */
export function dispose() {
  if (!state) return;
  const canvas = state.kit.renderer.renderer?.domElement;
  if (canvas) {
    canvas.removeEventListener("pointerdown", state.onPointerDown);
    canvas.removeEventListener("pointermove", state.onPointerMove);
    canvas.removeEventListener("pointerup", state.onPointerUp);
  }
  if (typeof globalThis.window !== "undefined") {
    globalThis.window.removeEventListener("keydown", state.onMoveKey);
  }
  if (state.kit.renderer.controls && state.prevControls) {
    state.kit.renderer.controls.removeEventListener("start", state.onOrbitStart);
    state.kit.renderer.controls.minDistance = state.prevControls.minDistance;
    state.kit.renderer.controls.maxDistance = state.prevControls.maxDistance;
    state.kit.renderer.controls.maxPolarAngle = state.prevControls.maxPolarAngle;
  }
  state.controller.dispose();
  state.stopThemeWatch?.();
  if (typeof state.prevFov === "number") {
    state.kit.renderer.camera.fov = state.prevFov;
    state.kit.renderer.camera.updateProjectionMatrix();
  }
  state.kit.renderer.setRenderCallback(null);
  state.kit.renderer.clearScene();
  state = null;
}

/**
 * Push a character position softly outside rectangular desk obstacle boxes.
 *
 * Parameters
 * ----------
 * pos
 *     THREE.Vector3 character position updated in place.
 * obstacles
 *     Array of horizontal bounding boxes { minX, maxX, minZ, maxZ }.
 */
function resolveDeskCollisions(pos, obstacles) {
  for (const box of obstacles) {
    if (pos.x > box.minX && pos.x < box.maxX && pos.z > box.minZ && pos.z < box.maxZ) {
      const dl = Math.abs(pos.x - box.minX);
      const dr = Math.abs(box.maxX - pos.x);
      const dn = Math.abs(pos.z - box.minZ);
      const ds = Math.abs(box.maxZ - pos.z);
      const smallest = Math.min(dl, dr, dn, ds);
      if (smallest === dl) pos.x = box.minX;
      else if (smallest === dr) pos.x = box.maxX;
      else if (smallest === dn) pos.z = box.minZ;
      else pos.z = box.maxZ;
    }
  }
}

/**
 * Mount the sunlit interior Library world for an atlas and deterministic seed.
 *
 * Parameters
 * ----------
 * atlas
 *     AtlasData object containing nodes, clusters, and optional bridgeRepos.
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

  const prevControls = renderer.controls
    ? {
        minDistance: renderer.controls.minDistance,
        maxDistance: renderer.controls.maxDistance,
        maxPolarAngle: renderer.controls.maxPolarAngle,
      }
    : null;

  const plan = planShelves(atlas, lastAnswers);
  const shelfClusters = plan.shelves;
  const nodeByNameAll = new Map((atlas?.nodes ?? []).map((n) => [n.repoName, n]));
  const uncertainNodes = plan.unsorted.map((name) => nodeByNameAll.get(name)).filter(Boolean);
  const layout = computeHallLayout(shelfClusters.length);

  renderer.camera.position.set(...LIBRARY_STYLE.cameraPosition);
  if (renderer.controls) {
    renderer.controls.minDistance = 2.6;
    renderer.controls.maxDistance = 24;
    renderer.controls.maxPolarAngle = Math.PI * 0.495;
    renderer.controls.target.set(...LIBRARY_STYLE.cameraTarget);
    renderer.controls.update();
  }

  const rng = createRng(parseSeedInt(seed));

  const hemiLight = new THREE.HemisphereLight(
    LIBRARY_STYLE.hemiSkyColor,
    LIBRARY_STYLE.hemiGroundColor,
    LIBRARY_STYLE.hemiIntensity,
  );
  renderer.scene.add(hemiLight);

  const ambientLight = new THREE.AmbientLight(
    LIBRARY_STYLE.ambientColor,
    LIBRARY_STYLE.ambientIntensity,
  );
  renderer.scene.add(ambientLight);

  const sunKey = new THREE.DirectionalLight(
    LIBRARY_STYLE.keyLightColor,
    LIBRARY_STYLE.keyLightIntensity,
  );
  sunKey.position.set(8, 17, 7.5);
  sunKey.shadow.camera.near = 1;
  sunKey.shadow.camera.far = 45;
  sunKey.shadow.camera.left = -16;
  sunKey.shadow.camera.right = 16;
  sunKey.shadow.camera.top = 16;
  sunKey.shadow.camera.bottom = -16;
  sunKey.shadow.bias = -0.0005;
  renderer.registerShadowLight(sunKey);
  renderer.scene.add(sunKey);

  const lampLightLeft = new THREE.PointLight(
    LIBRARY_STYLE.lampLightColor,
    LIBRARY_STYLE.lampLightIntensity,
    22,
  );
  lampLightLeft.position.set(-4.0, 2.2, 0.2);
  renderer.scene.add(lampLightLeft);

  const lampLightRight = new THREE.PointLight(
    LIBRARY_STYLE.lampLightColor,
    LIBRARY_STYLE.lampLightIntensity,
    22,
  );
  lampLightRight.position.set(4.0, 2.2, 0.2);
  renderer.scene.add(lampLightRight);

  const hall = buildReadingHall(layout);
  renderer.scene.add(hall.group);

  const deskSpecs = [
    { x: -4.2, z: 0.4, width: 3.1, depth: 1.4, yaw: 0, lampSide: 1, chairs: 2 },
    { x: 4.2, z: 0.4, width: 3.1, depth: 1.4, yaw: 0, lampSide: -1, chairs: 2 },
  ];
  const readingTables = [deskSpecs[0], deskSpecs[1]];
  const hasUncertainDesk = uncertainNodes.length > 0;
  if (hasUncertainDesk) {
    deskSpecs.push({ x: 0, z: -2.0, width: 3.2, depth: 1.38, yaw: 0, lampSide: -1, chairs: 1 });
  }
  const desks = buildReadingDesks(deskSpecs);
  renderer.scene.add(desks.group);

  const sunbeams = buildSunbeams(layout.northWallZ, layout.southWallZ);
  renderer.scene.add(sunbeams.group);

  const dust = buildDustMotes(rng, sunbeams.anchors);
  renderer.scene.add(dust.points);

  const bridgeNames = new Set(
    (atlas?.bridgeRepos ?? []).map((b) => (typeof b === "string" ? b : b?.repoName)).filter(Boolean),
  );
  const nodeByName = new Map((atlas?.nodes ?? []).map((n) => [n.repoName, n]));
  const nodeRecords = new Map();
  let totalBands = 0;
  let totalRibbons = 0;
  let totalDustCaps = 0;
  let totalLabels = 0;
  let totalCobwebs = 0;

  /**
   * Sample canonical book metrics and tinted colors using kit.builders.buildBook.
   *
   * Parameters
   * ----------
   * node
   *     Repository node object.
   * thickness
   *     Target spine width.
   * height
   *     Target standing height.
   * isDormant
   *     True for dormant clusters or low-recency books.
   * isBridge
   *     True when the repository appears in atlas.bridgeRepos.
   *
   * Returns
   * -------
   * spec
   *     Extracted visual attributes ready for instanced batching.
   */
  const sampleBookSpec = (node, thickness, height, isDormant, isBridge, activity = null) => {
    const langColor = kit.builders.getLanguageColor(node.language);
    const built = kit.builders.buildBook(thickness, height, langColor, isBridge, isDormant);
    const coverMesh = built.getObjectByName("book-cover");
    const coverColor = coverMesh?.material?.color
      ? coverMesh.material.color.clone()
      : new THREE.Color(langColor);
    const look = spineLook(activity);
    if (look.saturation || look.lightness) {
      coverColor.offsetHSL(0, look.saturation, look.lightness);
    }
    const pagesColor = new THREE.Color(isDormant ? "#cbc1ad" : "#efe5cf");
    const bandColor = new THREE.Color(isDormant ? "#9c9282" : "#e5b869");
    const safeT = built.userData?.thickness ?? thickness;
    const safeH = built.userData?.height ?? height;
    disposeObject3D(built);
    const bands = buildBindingBands(node.shape, safeT, safeH);
    totalBands += bands.length;
    if (isBridge) totalRibbons += 2;
    if (isDormant) totalDustCaps += 1;
    return {
      thickness: safeT,
      height: safeH,
      coverColor,
      pagesColor,
      bandColor,
      bands,
    };
  };

  const renderClusters =
    shelfClusters.length > 0
      ? shelfClusters
      : [{ areaId: null, title: "Reading Room", repoNames: [] }];
  const shelfByArea = new Map();
  const hintOf = (name) => plan.hints.get(name) ?? null;

  const shelfPlaques = [];
  renderClusters.forEach((cluster, idx) => {
    const t = renderClusters.length === 1 ? 0 : idx / (renderClusters.length - 1) - 0.5;
    const angle = t * layout.arcSpread;
    const shelf = kit.builders.buildBookshelf(
      layout.shelfWidth,
      layout.shelfHeight,
      layout.shelfDepth,
      LIBRARY_STYLE.shelfPalette,
    );
    shelf.position.set(
      Math.sin(angle) * layout.arcRadius,
      0,
      layout.centerZ - Math.cos(angle) * layout.arcRadius,
    );
    shelf.rotation.y = -angle;
    renderer.scene.add(shelf);
    if (cluster.areaId) shelfByArea.set(cluster.areaId, shelf);

    const members = (cluster.repoNames ?? []).map((name) => nodeByName.get(name)).filter(Boolean);
    const plaque = kit.builders.createLabelSprite(cluster.title, "", {
      bg: LIBRARY_STYLE.labelBg,
      border: LIBRARY_STYLE.labelBorder,
      titleColor: LIBRARY_STYLE.labelTitle,
      subtitleColor: LIBRARY_STYLE.labelSubtitle,
      scale: renderClusters.length <= 5 ? 0.82 : 0.72,
    });
    plaque.position.set(0, layout.shelfHeight + 0.6, 0.28);
    plaque.renderOrder = 3;
    plaque.material.fog = false;
    plaque.material.toneMapped = false;
    shelfPlaques.push({ sprite: plaque, base: plaque.scale.clone() });
    shelf.add(plaque);

    const shelfYs = shelf.userData.shelfYs ?? [0.28, 1.24, 2.2, 3.16];
    const rowWidth = (shelf.userData.innerWidth ?? layout.shelfWidth - 0.4) - 0.24;
    const rawSizes = members.map((node) =>
      Math.min(0.4, Math.max(0.16, 0.14 + (Number(node.size ?? 5) - 1) * 0.02)),
    );
    const gap = 0.05;
    const totalNeeded = rawSizes.reduce((acc, w) => acc + w + gap, 0);
    const capacity = rowWidth * shelfYs.length;
    const fitScale = totalNeeded > capacity * 0.94 ? (capacity * 0.92) / totalNeeded : 1.0;

    const rowOrder = [1, 2, 0, 3];
    const rowLists = shelfYs.map(() => []);
    const targetPerRow = Math.max(1, Math.ceil(members.length / Math.min(shelfYs.length, members.length >= 9 ? 3 : 2)));
    let fillPos = 0;
    let fillCursor = 0;

    members.forEach((node, mIdx) => {
      const estW = Math.max(0.15, rawSizes[mIdx] * fitScale);
      if (
        fillPos < rowOrder.length - 1 &&
        (fillCursor + estW > rowWidth || (rowLists[rowOrder[fillPos]].length >= targetPerRow && members.length <= 16))
      ) {
        fillPos += 1;
        fillCursor = 0;
      }
      const targetRow = rowOrder[Math.min(fillPos, rowOrder.length - 1)];
      rowLists[targetRow].push({ node, thickness: estW });
      fillCursor += estW + gap * fitScale;
    });

    rowLists.forEach((rowItems, rowIdx) => {
      if (rowItems.length === 0) return;
      const rowTotal = rowItems.reduce((acc, it) => acc + it.thickness, 0) + (rowItems.length - 1) * gap * fitScale;
      let cursorX = -rowTotal / 2;

      rowItems.forEach(({ node, thickness }) => {
        const height = Math.min(0.76, Math.max(0.54, 0.56 + rng() * 0.19));
        const hint = hintOf(node.repoName);
        const activity = hint?.activity ?? null;
        const isDormant = plan.usesAnswers ? spineLook(activity).faded : Boolean(cluster.isDormant);
        const isBridge = bridgeNames.has(node.repoName);
        const spec = sampleBookSpec(node, thickness, height, isDormant, isBridge, activity);
        const label = plan.usesAnswers ? spineLabel(hint?.tidyCount ?? 0) : null;
        const cobweb = isDormant && hasCobweb(node.repoName);
        if (label) totalLabels += 1;
        if (cobweb) totalCobwebs += 1;

        const anchor = new THREE.Group();
        anchor.userData.repoName = node.repoName;
        const baseX = Math.max(
          -rowWidth / 2 + spec.thickness / 2,
          Math.min(rowWidth / 2 - spec.thickness / 2, cursorX + spec.thickness / 2),
        );
        const baseY = shelfYs[rowIdx];
        const baseZ = 0.12 + (rng() - 0.5) * 0.06;
        anchor.position.set(baseX, baseY, baseZ);
        shelf.add(anchor);

        nodeRecords.set(node.repoName, {
          repoName: node.repoName,
          node,
          group: anchor,
          shelf,
          baseX,
          baseY,
          baseZ,
          isDeskStack: false,
          isOpen: false,
          matched: true,
          isDormant,
          isBridge,
          label,
          cobweb,
          worldCenter: new THREE.Vector3(),
          ...spec,
        });

        cursorX += spec.thickness + gap * fitScale;
      });
    });
  });

  if (hasUncertainDesk) {
    const stackRoot = new THREE.Group();
    stackRoot.name = "uncertain-desk-stack";
    stackRoot.position.set(0, 0, -2.0);
    renderer.scene.add(stackRoot);

    const deskPlaque = kit.builders.createLabelSprite(
      "Unsorted",
      "",
      {
        bg: LIBRARY_STYLE.labelBg,
        border: LIBRARY_STYLE.labelBorder,
        titleColor: LIBRARY_STYLE.labelTitle,
        subtitleColor: LIBRARY_STYLE.labelSubtitle,
        scale: 0.64,
      },
    );
    deskPlaque.position.set(0, 2.1, 0);
    stackRoot.add(deskPlaque);

    const perStack = Math.max(1, Math.min(6, Math.ceil(uncertainNodes.length / 3)));
    const stackCount = Math.ceil(uncertainNodes.length / perStack);
    const stackYs = new Array(stackCount).fill(DESK_HEIGHT + 0.016);

    uncertainNodes.forEach((node, idx) => {
      const sIdx = Math.floor(idx / perStack);
      const offsetFrac = stackCount === 1 ? 0.15 : sIdx / (stackCount - 1) - 0.5;
      const sx = offsetFrac * 1.45 + 0.18;
      const sz = 0.1 + (rng() - 0.5) * 0.08;
      const thickness = Math.min(0.32, Math.max(0.14, 0.12 + (Number(node.size ?? 5) - 1) * 0.016));
      const height = 0.62 + rng() * 0.14;
      const isBridge = bridgeNames.has(node.repoName);
      const spec = sampleBookSpec(node, thickness, height, false, isBridge);

      const anchor = new THREE.Group();
      anchor.userData.repoName = node.repoName;
      const baseY = stackYs[sIdx] + spec.thickness / 2;
      anchor.position.set(sx, baseY, sz);
      anchor.rotation.set(0, (rng() - 0.5) * 0.24, Math.PI / 2);
      stackRoot.add(anchor);
      stackYs[sIdx] += spec.thickness + 0.008;

      nodeRecords.set(node.repoName, {
        repoName: node.repoName,
        node,
        group: anchor,
        shelf: stackRoot,
        baseX: sx,
        baseY,
        baseZ: sz,
        isDeskStack: true,
        isOpen: false,
        matched: true,
        isDormant: false,
        isBridge,
        label: null,
        cobweb: false,
        worldCenter: new THREE.Vector3(),
        ...spec,
      });
    });
  }

  const slots = openBookSlots(plan.openBooks.length);
  plan.openBooks.forEach((name, idx) => {
    const node = nodeByName.get(name);
    const slot = slots[idx];
    if (!node || !slot) return;
    const desk = readingTables[slot.desk];
    const activity = hintOf(name)?.activity ?? null;
    const spec = sampleBookSpec(node, OPEN_PAGE_W, OPEN_PAGE_H, false, false, activity);
    const anchor = new THREE.Group();
    anchor.userData.repoName = name;
    const baseX = desk.x + slot.offset;
    const baseY = DESK_HEIGHT + 0.004;
    const baseZ = desk.z + 0.12;
    anchor.position.set(baseX, baseY, baseZ);
    anchor.rotation.y = (rng() - 0.5) * 0.3;
    renderer.scene.add(anchor);
    nodeRecords.set(name, {
      repoName: name,
      node,
      group: anchor,
      shelf: null,
      baseX,
      baseY,
      baseZ,
      isDeskStack: false,
      isOpen: true,
      matched: true,
      isDormant: false,
      isBridge: false,
      label: null,
      cobweb: false,
      worldCenter: new THREE.Vector3(),
      ...spec,
      pagesColor: new THREE.Color("#fff4d6"),
      bands: [],
    });
  });
  const openCount = [...nodeRecords.values()].filter((r) => r.isOpen).length;

  const maxBooks = Math.max(1, nodeRecords.size);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const coversOpaque = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.56,
      metalness: 0.08,
    }),
    maxBooks,
  );
  coversOpaque.castShadow = true;
  coversOpaque.receiveShadow = true;
  coversOpaque.name = "books-opaque";

  const coversMatched = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: LIBRARY_STYLE.focusGlow,
      emissiveIntensity: 0.28,
      roughness: 0.42,
      metalness: 0.14,
    }),
    maxBooks,
  );
  coversMatched.castShadow = true;
  coversMatched.receiveShadow = true;
  coversMatched.name = "books-matched";

  const coversDimmed = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      roughness: 0.88,
    }),
    maxBooks,
  );
  coversDimmed.name = "books-dimmed";

  const pagesMesh = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.9,
    }),
    maxBooks + openCount,
  );
  pagesMesh.name = "books-pages";

  const bandsMesh = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      roughness: 0.34,
      metalness: 0.72,
    }),
    Math.max(1, totalBands),
  );
  bandsMesh.name = "books-bands";

  const ribbonsMesh = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#ffffff",
      emissive: LIBRARY_STYLE.ribbonGoldEmissive,
      emissiveIntensity: 0.55,
      roughness: 0.34,
      metalness: 0.46,
    }),
    Math.max(1, totalRibbons),
  );
  ribbonsMesh.name = "books-ribbons";

  const dustCapsMesh = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#c8bfb2",
      roughness: 1.0,
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
    }),
    Math.max(1, totalDustCaps),
  );
  dustCapsMesh.name = "books-dust-caps";

  const labelsMesh = new THREE.InstancedMesh(
    unitBox,
    new THREE.MeshStandardMaterial({
      color: "#eadcb8",
      roughness: 0.82,
    }),
    Math.max(1, totalLabels),
  );
  labelsMesh.name = "books-labels";

  const cobwebMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({
      color: "#efe9dd",
      map: createCobwebTexture(),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    Math.max(1, totalCobwebs),
  );
  cobwebMesh.name = "books-cobwebs";

  const bookBatch = {
    coversOpaque,
    coversMatched,
    coversDimmed,
    pages: pagesMesh,
    bands: bandsMesh,
    ribbons: ribbonsMesh,
    dustCaps: dustCapsMesh,
    labels: labelsMesh,
    cobwebs: cobwebMesh,
  };
  const bookBatchGroup = new THREE.Group();
  bookBatchGroup.name = "library-books-batch";
  for (const mesh of Object.values(bookBatch)) {
    bookBatchGroup.add(mesh);
  }
  renderer.scene.add(bookBatchGroup);

  const pickables = [coversOpaque, coversMatched, coversDimmed];

  const focusHaloMat = new THREE.MeshBasicMaterial({
    color: LIBRARY_STYLE.focusGlow,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const focusHalo = new THREE.Mesh(unitBox, focusHaloMat);
  focusHalo.visible = false;
  focusHalo.name = "book-focus-halo";
  renderer.scene.add(focusHalo);

  const focusLight = new THREE.PointLight(LIBRARY_STYLE.focusGlow, 2.0, 6.5);
  focusLight.visible = false;
  renderer.scene.add(focusLight);

  const followGroup = new THREE.Group();
  followGroup.name = "library-follow-path";
  renderer.scene.add(followGroup);

  const character = kit.builders.buildCharacter("librarian");
  character.position.set(0, 0, 5.2);
  character.rotation.y = Math.PI;
  renderer.scene.add(character);

  const bounds = {
    minX: -(layout.wallHalfW - 1.8),
    maxX: layout.wallHalfW - 1.8,
    minZ: layout.northWallZ + 2.6,
    maxZ: 8.6,
  };
  const controller = kit.createCharacterController(character, {
    mode: "walkthrough",
    cameraMode: "walkthrough",
    bounds,
    speed: 5.8,
    cameraOffset: new THREE.Vector3(...LIBRARY_STYLE.walkCameraOffset),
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
   * Resolve the repository name associated with a raycast hit on instanced book covers.
   *
   * Parameters
   * ----------
   * hits
   *     Array of Three.js raycast intersection records.
   *
   * Returns
   * -------
   * repoName
   *     Matched repository name or null.
   */
  const pickRepoFromHits = (hits) => {
    for (const hit of hits) {
      const lookup = hit.object?.userData?.repoLookup;
      if (Array.isArray(lookup) && Number.isInteger(hit.instanceId)) {
        const name = lookup[hit.instanceId];
        if (name) return name;
      }
    }
    return null;
  };

  /**
   * Record pointer down screen position to avoid click firing after camera orbit drags.
   *
   * Parameters
   * ----------
   * event
   *     DOM pointerdown event.
   */
  const onPointerDown = (event) => {
    pointerDownPos = { x: event.clientX, y: event.clientY };
  };

  /**
   * Cancel automatic focus and walkthrough follow when the user manually orbits.
   */
  const onOrbitStart = () => {
    if (!state) return;
    state.focusGoal = null;
    state.followCharacterCamera = false;
  };

  /**
   * Engage walkthrough follow camera when movement keys are pressed.
   *
   * Parameters
   * ----------
   * event
   *     DOM keydown event.
   */
  const onMoveKey = (event) => {
    if (!state) return;
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (
      key === "w" ||
      key === "a" ||
      key === "s" ||
      key === "d" ||
      key === "arrowup" ||
      key === "arrowdown" ||
      key === "arrowleft" ||
      key === "arrowright"
    ) {
      const tag = event.target?.tagName?.toUpperCase?.() ?? "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      state.focusGoal = null;
      state.followCharacterCamera = true;
    }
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
    const nextRepo = pickRepoFromHits(hits);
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
   * Select a clicked book with golden highlight or walk the librarian to a floor point.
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
    const pickedName = pickRepoFromHits(repoHits);
    if (pickedName) {
      setFocusedHighlight(pickedName);
      kit.selectRepo(pickedName, nodeRecords.get(pickedName)?.node ?? null);
      kit.notifyHintUsed("select-node", { world: LIBRARY_STYLE.id });
      return;
    }
    if (hall.floorMesh) {
      const floorHits = raycaster.intersectObject(hall.floorMesh, false);
      if (floorHits.length > 0) {
        const pt = floorHits[0].point;
        state.focusGoal = null;
        state.followCharacterCamera = true;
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
  if (renderer.controls) {
    renderer.controls.addEventListener("start", onOrbitStart);
  }
  if (typeof globalThis.window !== "undefined") {
    globalThis.window.addEventListener("keydown", onMoveKey);
  }

  state = {
    kit,
    atlas,
    seed,
    answersUsed: plan.usesAnswers ? lastAnswers : null,
    shelfByArea,
    layout,
    controller,
    nodes: nodeRecords,
    clusterCount: renderClusters.length + (hasUncertainDesk ? 1 : 0),
    bookBatch,
    ribbonGoldColor: new THREE.Color(LIBRARY_STYLE.ribbonGold),
    focusHalo,
    focusLight,
    followGroup,
    followMaterials: [],
    searchQuery: "",
    focusedRepo: null,
    focusGoal: null,
    followCharacterCamera: false,
    bounds,
    prevControls,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onOrbitStart,
    onMoveKey,
  };

  rebuildBookInstances();

  // Day look from the style; the dark theme swaps in nightLook. Only lights and fog change.
  const dayLook = {
    background: LIBRARY_STYLE.background,
    fogColor: LIBRARY_STYLE.fogColor,
    fogDensity: LIBRARY_STYLE.fogDensity,
    hemiColor: LIBRARY_STYLE.hemiSkyColor,
    hemiGround: LIBRARY_STYLE.hemiGroundColor,
    hemiIntensity: LIBRARY_STYLE.hemiIntensity,
    ambientColor: LIBRARY_STYLE.ambientColor,
    ambientIntensity: LIBRARY_STYLE.ambientIntensity,
    sunColor: LIBRARY_STYLE.keyLightColor,
    sunIntensity: LIBRARY_STYLE.keyLightIntensity,
    lampIntensity: LIBRARY_STYLE.lampLightIntensity,
    beamScale: 1,
  };
  let look = dayLook;
  const applyTheme = (dark) => {
    look = sceneLook(dayLook, LIBRARY_STYLE.nightLook, dark);
    applySceneLook(renderer.scene, { hemi: hemiLight, ambient: ambientLight, sun: sunKey }, look);
    lampLightLeft.intensity = look.lampIntensity;
    lampLightRight.intensity = look.lampIntensity;
    sunbeams.uniforms.uIntensity.value = 0.036 * look.beamScale;
    renderer.needsRender = true;
  };
  applyTheme(pageIsDark());
  state.stopThemeWatch = watchPageTheme(applyTheme);

  // Phones: widen the view so the side shelves and a reading table stay in frame.
  state.prevFov = renderer.camera.fov;
  let framedAspect = 0;
  const frameForAspect = () => {
    if (renderer.camera.aspect === framedAspect) return;
    framedAspect = renderer.camera.aspect;
    renderer.camera.fov = portraitFov(state.prevFov, framedAspect, LIBRARY_PHONE_HALF_TAN, 76);
    renderer.camera.updateProjectionMatrix();
    // The wider view shrinks everything; grow shelf names back, up to the shelf's width.
    const grow = renderer.camera.fov > state.prevFov ? 1.25 : 1;
    for (const { sprite, base } of shelfPlaques) {
      const factor = Math.min(grow, (layout.shelfWidth * 0.96) / base.x);
      sprite.scale.set(base.x * factor, base.y * factor, 1);
    }
    renderer.needsRender = true;
  };
  frameForAspect();

  const dustAttr = dust.points.geometry.getAttribute("position");
  renderer.setRenderCallback((dt, elapsed) => {
    const animate = !renderer.reducedMotion && dt > 0;
    frameForAspect();

    if (animate) {
      const pulse = Math.sin(elapsed * 2.1);
      lampLightLeft.intensity = look.lampIntensity + pulse * 0.08;
      lampLightRight.intensity = look.lampIntensity - pulse * 0.08;
      sunbeams.uniforms.uIntensity.value = (0.036 + Math.sin(elapsed * 0.45) * 0.008) * look.beamScale;

      for (let i = 0; i < dust.phases.length; i += 1) {
        const ph = dust.phases[i];
        const bx = dust.basePositions[i * 3];
        const by = dust.basePositions[i * 3 + 1];
        const bz = dust.basePositions[i * 3 + 2];
        dustAttr.setXYZ(
          i,
          bx + Math.sin(elapsed * 0.35 + ph) * 0.18,
          by + Math.sin(elapsed * 0.28 + ph * 1.7) * 0.22,
          bz + Math.cos(elapsed * 0.31 + ph * 0.9) * 0.16,
        );
      }
      dustAttr.needsUpdate = true;

      hall.clock.update(elapsed);

      if (focusHalo.visible) {
        focusHaloMat.opacity = 0.28 + Math.sin(elapsed * 3.4) * 0.1;
        focusLight.intensity = 1.9 + Math.sin(elapsed * 3.4) * 0.35;
      }
      if (state?.followMaterials.length === 2) {
        state.followMaterials[1].opacity = 0.28 + Math.sin(elapsed * 2.8) * 0.1;
      }
    }

    const joystickActive =
      controller.joystick &&
      Math.hypot(controller.joystick.x, controller.joystick.y) > 0.05;
    if (joystickActive && state) {
      state.focusGoal = null;
      state.followCharacterCamera = true;
    }

    const useChase = Boolean(state?.followCharacterCamera) && !state?.focusGoal;
    controller.update(
      dt,
      useChase ? renderer.camera : null,
      useChase ? renderer.controls : null,
    );
    resolveDeskCollisions(character.position, desks.obstacles);

    if (state?.focusGoal && renderer.controls && dt > 0) {
      const k = Math.min(1, dt * 4.2);
      renderer.controls.target.lerp(state.focusGoal.target, k);
      renderer.camera.position.lerp(state.focusGoal.camera, k);
      if (renderer.camera.position.distanceTo(state.focusGoal.camera) < 0.18) {
        state.focusGoal = null;
      }
    }

    if (renderer.camera) {
      renderer.camera.position.x = Math.max(
        -(layout.wallHalfW - 0.8),
        Math.min(layout.wallHalfW - 0.8, renderer.camera.position.x),
      );
      renderer.camera.position.y = Math.max(
        0.9,
        Math.min(WALL_HEIGHT + ARCH_RISE - 0.9, renderer.camera.position.y),
      );
      renderer.camera.position.z = Math.max(
        layout.northWallZ + 0.9,
        Math.min(layout.southWallZ - 0.9, renderer.camera.position.z),
      );
    }
  });
  renderer.start();
}

export default {
  init,
  dispose,
  setAnswers,
  focusArea,
  highlightRepo,
  focusRepo,
  setSearchFilter,
  highlightFollowPath,
  updateQuality,
  getStats,
};

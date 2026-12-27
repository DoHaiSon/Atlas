/**
 * Cached procedural PBR canvas textures for realistic Zoning architecture
 * and terrain. Generated once in memory with zero network requests and
 * disposed cleanly on demand.
 */
import * as THREE from "three";

let cached = null;

/**
 * Deterministic 32-bit hash for repeatable surface noise.
 *
 * Parameters
 * ----------
 * n
 *     Integer input coordinate.
 *
 * Returns
 * -------
 * value
 *     Float in [0, 1).
 */
function hash1(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Create a 2D canvas and context, returning null outside browser DOMs.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * ctxInfo
 *     Object with canvas and ctx, or null when unavailable.
 */
function makeCanvas(size) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  return { canvas, ctx };
}

/**
 * Configure a seamless repeating canvas texture.
 *
 * Parameters
 * ----------
 * canvas
 *     Source HTMLCanvasElement.
 * repeat
 *     Tile repetition count on U and V.
 * colorSpace
 *     Three.js color space identifier.
 *
 * Returns
 * -------
 * texture
 *     Configured THREE.CanvasTexture.
 */
function finishTexture(canvas, repeat = 1, colorSpace = THREE.NoColorSpace) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = colorSpace;
  tex.userData = { shared: true };
  tex.needsUpdate = true;
  return tex;
}

/**
 * Build paired architectural cladding bump and roughness maps with subtle
 * panel seams, masonry grain, and weathering micro-detail.
 *
 * Returns
 * -------
 * bundle
 *     Object containing bumpMap, roughnessMap, and asphaltBump textures,
 *     plus dispose().
 */
export function getZoningPbrTextures() {
  if (cached) return cached;

  const size = 256;
  const bumpCanvas = makeCanvas(size);
  const roughCanvas = makeCanvas(size);
  const asphaltCanvas = makeCanvas(size);

  if (!bumpCanvas || !roughCanvas || !asphaltCanvas) {
    cached = {
      bumpMap: null,
      roughnessMap: null,
      asphaltBump: null,
      dispose() {},
    };
    return cached;
  }

  // Architectural limestone/concrete panel seams + micro-grain bump
  const bCtx = bumpCanvas.ctx;
  bCtx.fillStyle = "#888888";
  bCtx.fillRect(0, 0, size, size);
  const rCtx = roughCanvas.ctx;
  rCtx.fillStyle = "#b8b8b8";
  rCtx.fillRect(0, 0, size, size);

  const bImg = bCtx.getImageData(0, 0, size, size);
  const rImg = rCtx.getImageData(0, 0, size, size);
  const bData = bImg.data;
  const rData = rImg.data;

  for (let y = 0; y < size; y += 1) {
    const hSeam = (y % 32 === 0 || y % 32 === 1);
    const brickRow = Math.floor(y / 16);
    const mortarH = y % 16 === 0;
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const noise = (hash1(y * 1013 + x * 37) - 0.5) * 28;
      const vSeam = (x % 64 === 0);
      const offset = (brickRow % 2) * 16;
      const mortarV = (x + offset) % 32 === 0;

      let bVal = 136 + noise;
      if (hSeam || vSeam) bVal -= 38;
      else if (mortarH || mortarV) bVal -= 14;
      bVal = Math.max(0, Math.min(255, bVal));

      let rVal = 186 + noise * 0.7;
      if (hSeam || vSeam) rVal += 32;
      rVal = Math.max(110, Math.min(245, rVal));

      bData[idx] = bVal;
      bData[idx + 1] = bVal;
      bData[idx + 2] = bVal;
      bData[idx + 3] = 255;

      rData[idx] = rVal;
      rData[idx + 1] = rVal;
      rData[idx + 2] = rVal;
      rData[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Asphalt aggregate bump
  const aCtx = asphaltCanvas.ctx;
  const aImg = aCtx.createImageData(size, size);
  const aData = aImg.data;
  for (let i = 0; i < size * size; i += 1) {
    const grain = 110 + hash1(i * 19.7 + 3.1) * 58;
    const idx = i * 4;
    aData[idx] = grain;
    aData[idx + 1] = grain;
    aData[idx + 2] = grain;
    aData[idx + 3] = 255;
  }
  aCtx.putImageData(aImg, 0, 0);

  const bumpMap = finishTexture(bumpCanvas.canvas, 1, THREE.NoColorSpace);
  const roughnessMap = finishTexture(roughCanvas.canvas, 1, THREE.NoColorSpace);
  const asphaltBump = finishTexture(asphaltCanvas.canvas, 2, THREE.NoColorSpace);

  cached = {
    bumpMap,
    roughnessMap,
    asphaltBump,
    dispose() {
      bumpMap.dispose();
      roughnessMap.dispose();
      asphaltBump.dispose();
      cached = null;
    },
  };
  return cached;
}

/**
 * Release the cached procedural PBR texture bundle.
 */
export function disposeZoningPbrTextures() {
  if (cached) {
    cached.dispose();
    cached = null;
  }
}

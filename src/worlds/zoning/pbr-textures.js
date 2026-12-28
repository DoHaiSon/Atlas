/**
 * Cached procedural PBR canvas textures for realistic Zoning architecture,
 * terrain, bark, and foliage. Generated once in memory with zero network
 * requests and disposed cleanly on demand.
 */
import * as THREE from "three";
import { getArchvizTextures } from "./metropolis/assets.js";

let cached = null;

/**
 * Determine whether the runtime is a real browser capable of loading images.
 *
 * Returns
 * -------
 * ready
 *     True outside Node and jsdom when window and Image exist
 */
function isRealBrowser() {
  if (typeof window === "undefined" || typeof Image === "undefined") {
    return false;
  }
  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  return !userAgent?.includes("jsdom");
}

/**
 * Ensure a borrowed texture carries the shared flag in userData.
 *
 * Parameters
 * ----------
 * tex
 *     Candidate Three.js texture or null
 *
 * Returns
 * -------
 * texture
 *     The texture with userData.shared set to true, or null
 */
function markShared(tex) {
  if (!tex) return null;
  tex.userData = { ...(tex.userData ?? {}), shared: true };
  return tex;
}

/**
 * Deterministic hash returning a repeatable float in [0, 1).
 *
 * Parameters
 * ----------
 * n
 *     Numeric input coordinate.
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
 * Tileable 2D value noise evaluated on a wrapping integer lattice.
 *
 * Parameters
 * ----------
 * x
 *     Continuous horizontal sample coordinate.
 * y
 *     Continuous vertical sample coordinate.
 * period
 *     Lattice repeat period in cells.
 * seed
 *     Hash seed offset.
 *
 * Returns
 * -------
 * value
 *     Smooth interpolated noise value in [0, 1).
 */
function tileableNoise(x, y, period, seed = 0) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;

  const h = (cx, cy) => hash1(cx * 127.1 + cy * 311.7 + seed * 74.7);
  const n00 = h(x0, y0);
  const n10 = h(x1, y0);
  const n01 = h(x0, y1);
  const n11 = h(x1, y1);

  const nx0 = n00 + (n10 - n00) * ux;
  const nx1 = n01 + (n11 - n01) * ux;
  return nx0 + (nx1 - nx0) * uy;
}

/**
 * Tileable fractal Brownian motion built from tileableNoise octaves.
 *
 * Parameters
 * ----------
 * u
 *     Normalized horizontal coordinate in [0, 1).
 * v
 *     Normalized vertical coordinate in [0, 1).
 * basePeriod
 *     Starting lattice frequency.
 * octaves
 *     Number of octaves to accumulate.
 * seed
 *     Hash seed offset.
 *
 * Returns
 * -------
 * value
 *     Normalized value in approximately [0, 1].
 */
function tileableFbm(u, v, basePeriod = 4, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let i = 0; i < octaves; i += 1) {
    sum += tileableNoise(u * freq, v * freq, freq, seed + i * 19.3) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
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
 * Clamp a numeric value to the byte range [0, 255].
 *
 * Parameters
 * ----------
 * v
 *     Input scalar value.
 *
 * Returns
 * -------
 * byte
 *     Clamped integer in [0, 255].
 */
function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/**
 * Write a tangent-space normal map canvas from a wrapping heightfield using
 * a 3x3 Sobel gradient operator.
 *
 * Parameters
 * ----------
 * canvasInfo
 *     Canvas and 2D context bundle returned by makeCanvas.
 * height
 *     Float32Array of normalized height samples in [0, 1].
 * size
 *     Square dimension of the heightfield and canvas.
 * strength
 *     Slope scale factor controlling normal tilt intensity.
 */
function writeSobelNormalMap(canvasInfo, height, size, strength = 2.4) {
  const { ctx } = canvasInfo;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const sample = (x, y) => {
    const wx = (x + size) % size;
    const wy = (y + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dY = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const nx = -dX;
      const ny = -dY;
      const nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);

      const idx = (y * size + x) * 4;
      data[idx] = clampByte((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Write a grayscale canvas texture from a normalized heightfield.
 *
 * Parameters
 * ----------
 * canvasInfo
 *     Canvas and 2D context bundle returned by makeCanvas.
 * height
 *     Float32Array of normalized samples in [0, 1].
 * size
 *     Square dimension of the heightfield and canvas.
 */
function writeGrayscaleCanvas(canvasInfo, height, size) {
  const { ctx } = canvasInfo;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let i = 0; i < size * size; i += 1) {
    const val = clampByte(height[i] * 255);
    const idx = i * 4;
    data[idx] = val;
    data[idx + 1] = val;
    data[idx + 2] = val;
    data[idx + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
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
 *     Configured THREE.CanvasTexture marked as shared.
 */
function finishTexture(canvas, repeat = 1, colorSpace = THREE.NoColorSpace, clamp = false) {
  const tex = new THREE.CanvasTexture(canvas);
  const wrap = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  if (!clamp) {
    tex.repeat.set(repeat, repeat);
  }
  tex.colorSpace = colorSpace;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.userData = { shared: true };
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generate architectural cladding albedo, height, roughness, and normal maps.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * maps
 *     Object containing facadeMap, facadeNormal, facadeRoughness, and bumpMap
 *     canvases.
 */
function buildFacadeCanvases(size) {
  const albedoInfo = makeCanvas(size);
  const bumpInfo = makeCanvas(size);
  const roughInfo = makeCanvas(size);
  const normalInfo = makeCanvas(size);
  if (!albedoInfo || !bumpInfo || !roughInfo || !normalInfo) return null;

  const height = new Float32Array(size * size);
  const aImg = albedoInfo.ctx.createImageData(size, size);
  const rImg = roughInfo.ctx.createImageData(size, size);
  const aData = aImg.data;
  const rData = rImg.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    const hSeamDist = y % 64;
    const hSeam = hSeamDist === 0 || hSeamDist === 1;
    const hBevel = hSeamDist === 2 || hSeamDist === 63;
    const panelRow = Math.floor(y / 64);
    const courseRow = Math.floor(y / 32);
    const mortarH = y % 32 === 0;

    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      const vSeamDist = x % 128;
      const vSeam = vSeamDist === 0 || vSeamDist === 1;
      const vBevel = vSeamDist === 2 || vSeamDist === 127;
      const panelCol = Math.floor(x / 128);
      const panelShift = (hash1(panelRow * 31.7 + panelCol * 17.3) - 0.5) * 0.04;
      const offset = (courseRow % 2) * 32;
      const mortarV = (x + offset) % 64 === 0;

      const grain = (hash1(y * 1013 + x * 37.3) - 0.5) * 0.08;
      const macro = tileableFbm(u, v, 4, 3, 2.1) - 0.5;
      const streak = tileableFbm(u * 2, v * 0.5, 8, 2, 11.4) - 0.5;

      let h = 0.66 + panelShift + grain + macro * 0.1;
      if (hSeam || vSeam) {
        h -= 0.34;
      } else if (hBevel || vBevel) {
        h -= 0.12;
      } else if (mortarH || mortarV) {
        h -= 0.1;
      }
      h = Math.max(0.05, Math.min(0.98, h));
      height[i] = h;

      // White-centered multiplier around #ececec to #ffffff so vertex colors stay bright
      let alb = 247 + panelShift * 70 + grain * 42 + macro * 14 + streak * 8;
      if (hSeam || vSeam) alb -= 24;
      else if (mortarH || mortarV) alb -= 10;
      const aByte = clampByte(Math.max(216, Math.min(255, alb)));
      aData[idx] = aByte;
      aData[idx + 1] = aByte;
      aData[idx + 2] = clampByte(Math.max(214, Math.min(255, alb - 1)));
      aData[idx + 3] = 255;

      let rough = 182 + macro * 34 + streak * 22 + grain * 36;
      if (hSeam || vSeam) rough += 44;
      else if (mortarH || mortarV) rough += 20;
      const rByte = clampByte(Math.max(128, Math.min(246, rough)));
      rData[idx] = rByte;
      rData[idx + 1] = rByte;
      rData[idx + 2] = rByte;
      rData[idx + 3] = 255;
    }
  }

  albedoInfo.ctx.putImageData(aImg, 0, 0);
  roughInfo.ctx.putImageData(rImg, 0, 0);
  writeGrayscaleCanvas(bumpInfo, height, size);
  writeSobelNormalMap(normalInfo, height, size, 2.5);

  return { albedoInfo, bumpInfo, roughInfo, normalInfo };
}

/**
 * Generate aggregate asphalt albedo and tangent-space normal map canvases.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * maps
 *     Object containing asphaltMap and asphaltNormal canvases.
 */
function buildAsphaltCanvases(size) {
  const albedoInfo = makeCanvas(size);
  const normalInfo = makeCanvas(size);
  if (!albedoInfo || !normalInfo) return null;

  const height = new Float32Array(size * size);
  const img = albedoInfo.ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const i = y * size + x;
      const idx = i * 4;

      const grit = hash1(y * 743.1 + x * 97.7);
      const speck = grit > 0.9 ? 0.24 : grit < 0.08 ? -0.18 : (grit - 0.5) * 0.28;
      const patch = tileableFbm(u, v, 8, 3, 5.5) - 0.5;
      const h = Math.max(0.05, Math.min(0.98, 0.5 + speck + patch * 0.22));
      height[i] = h;

      // Subtle neutral aggregate variation to multiply with roadColor
      const base = clampByte(Math.max(185, Math.min(252, 224 + speck * 68 + patch * 30)));
      data[idx] = base;
      data[idx + 1] = base;
      data[idx + 2] = clampByte(Math.min(255, base + 3));
      data[idx + 3] = 255;
    }
  }

  albedoInfo.ctx.putImageData(img, 0, 0);
  writeSobelNormalMap(normalInfo, height, size, 2.2);
  return { albedoInfo, normalInfo };
}

/**
 * Generate a vertical fibrous tree bark tangent-space normal map canvas.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * normalInfo
 *     Canvas info for barkNormal.
 */
function buildBarkNormalCanvas(size) {
  const normalInfo = makeCanvas(size);
  if (!normalInfo) return null;

  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    const v = y / size;
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const warp = (tileableFbm(u, v, 4, 3, 8.2) - 0.5) * 0.08;
      const ridgeA = Math.sin((u + warp) * Math.PI * 2 * 14);
      const ridgeB = Math.sin((u * 2 - warp * 1.4) * Math.PI * 2 * 9) * 0.5;
      const fiber = tileableFbm(u * 6, v * 0.75, 4, 3, 14.9) - 0.5;
      const grain = (hash1(y * 313 + x * 41) - 0.5) * 0.08;
      height[y * size + x] = Math.max(
        0.02,
        Math.min(0.98, 0.5 + (ridgeA + ridgeB) * 0.18 + fiber * 0.36 + grain),
      );
    }
  }

  writeSobelNormalMap(normalInfo, height, size, 3.6);
  return normalInfo;
}

/**
 * Generate organic dappled leaf cluster albedo and normal map canvases.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * maps
 *     Object containing foliageMap and foliageNormal canvases.
 */
function buildFoliageCanvases(size) {
  const albedoInfo = makeCanvas(size);
  const normalInfo = makeCanvas(size);
  if (!albedoInfo || !normalInfo) return null;

  const height = new Float32Array(size * size);
  const shade = new Float32Array(size * size);

  for (let i = 0; i < size * size; i += 1) {
    height[i] = 0.22;
    shade[i] = 0.78;
  }

  const leafCount = 920;
  for (let n = 0; n < leafCount; n += 1) {
    const cx = hash1(n * 17.3 + 1.1) * size;
    const cy = hash1(n * 29.7 + 3.4) * size;
    const rx = 7 + hash1(n * 13.9 + 7.2) * 11;
    const ry = rx * (0.55 + hash1(n * 7.1 + 5.8) * 0.38);
    const angle = hash1(n * 23.1 + 9.6) * Math.PI * 2;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const leafPeak = 0.45 + hash1(n * 41.3 + 2.5) * 0.52;
    const leafBright = 0.82 + hash1(n * 53.7 + 6.1) * 0.22;
    const bound = Math.ceil(Math.max(rx, ry)) + 1;

    for (let dy = -bound; dy <= bound; dy += 1) {
      const py = ((Math.round(cy + dy) % size) + size) % size;
      for (let dx = -bound; dx <= bound; dx += 1) {
        const lx = (dx * cosA + dy * sinA) / rx;
        const ly = (-dx * sinA + dy * cosA) / ry;
        const d2 = lx * lx + ly * ly;
        if (d2 >= 1) continue;
        const px = ((Math.round(cx + dx) % size) + size) % size;
        const idx = py * size + px;
        const profile = Math.sqrt(1 - d2);
        const h = Math.min(1, 0.24 + profile * leafPeak * 0.76);
        if (h >= height[idx]) {
          height[idx] = h;
          shade[idx] = Math.min(1, leafBright * (0.86 + profile * 0.16));
        }
      }
    }
  }

  const aImg = albedoInfo.ctx.createImageData(size, size);
  const aData = aImg.data;
  for (let i = 0; i < size * size; i += 1) {
    const idx = i * 4;
    const s = shade[i];
    aData[idx] = clampByte(s * 246);
    aData[idx + 1] = clampByte(s * 255);
    aData[idx + 2] = clampByte(s * 238);
    aData[idx + 3] = 255;
  }
  albedoInfo.ctx.putImageData(aImg, 0, 0);
  writeSobelNormalMap(normalInfo, height, size, 2.8);

  return { albedoInfo, normalInfo };
}

/**
 * Generate a 256x256 RGBA alpha-cutout leaf cluster card canvas with crisp
 * overlapping organic leaf silhouettes, midrib veins, and subtle tonal shifts.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * canvasInfo
 *     Canvas and 2D context bundle for leafCardMap, or null if unavailable.
 */
function buildLeafCardCanvas(size = 256) {
  const info = makeCanvas(size);
  if (!info) return null;
  const { ctx } = info;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const leafCount = 41;

  for (let i = 0; i < leafCount; i += 1) {
    const t = i / leafCount;
    const goldenAngle = i * 2.3999632;
    const radial = Math.sqrt(0.08 + t * 0.88) * size * 0.34;
    const jitterX = (hash1(i * 19.7 + 1.3) - 0.5) * size * 0.08;
    const jitterY = (hash1(i * 31.1 + 4.7) - 0.5) * size * 0.08;
    const lx = cx + Math.cos(goldenAngle) * radial + jitterX;
    const ly = cy + Math.sin(goldenAngle) * radial + jitterY;
    const angle = goldenAngle + (hash1(i * 13.3 + 2.9) - 0.5) * 1.1;
    const len = size * (0.11 + hash1(i * 23.9 + 5.1) * 0.075);
    const wid = len * (0.42 + hash1(i * 41.7 + 7.4) * 0.2);

    // Bright neutral-tinted leaf values so species vertex colors stay crisp
    const shade = 0.72 + t * 0.24 + (hash1(i * 53.3 + 8.2) - 0.5) * 0.14;
    const r = clampByte(Math.min(252, shade * 236));
    const g = clampByte(Math.min(255, shade * 252));
    const b = clampByte(Math.min(242, shade * 226));
    const vr = clampByte(Math.min(255, r + 18));
    const vg = clampByte(Math.min(255, g + 16));
    const vb = clampByte(Math.min(255, b + 14));

    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(angle);

    ctx.beginPath();
    ctx.moveTo(-len * 0.5, 0);
    ctx.bezierCurveTo(-len * 0.22, -wid * 0.62, len * 0.22, -wid * 0.54, len * 0.52, 0);
    ctx.bezierCurveTo(len * 0.22, wid * 0.54, -len * 0.22, wid * 0.62, -len * 0.5, 0);
    ctx.closePath();

    const grad = ctx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
    grad.addColorStop(0, `rgba(${clampByte(r * 0.84)}, ${clampByte(g * 0.86)}, ${clampByte(b * 0.82)}, 1)`);
    grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 1)`);
    grad.addColorStop(1, `rgba(${vr}, ${vg}, ${vb}, 1)`);
    ctx.fillStyle = grad;
    ctx.fill();

    // Crisp midrib vein and lateral pair
    ctx.strokeStyle = `rgba(${clampByte(r * 0.76)}, ${clampByte(g * 0.8)}, ${clampByte(b * 0.74)}, 0.72)`;
    ctx.lineWidth = Math.max(1, size * 0.006);
    ctx.beginPath();
    ctx.moveTo(-len * 0.44, 0);
    ctx.lineTo(len * 0.4, 0);
    ctx.stroke();

    ctx.lineWidth = Math.max(0.7, size * 0.004);
    for (const s of [-0.14, 0.08]) {
      ctx.beginPath();
      ctx.moveTo(len * s, 0);
      ctx.lineTo(len * (s + 0.14), -wid * 0.26);
      ctx.moveTo(len * s, 0);
      ctx.lineTo(len * (s + 0.14), wid * 0.26);
      ctx.stroke();
    }

    ctx.restore();
  }

  return info;
}

/**
 * Generate a 128x128 RGBA alpha-cutout grass tuft canvas with slender curved
 * blades and soft root darkening for instanced meadow and park undergrowth.
 *
 * Parameters
 * ----------
 * size
 *     Square texture dimension in pixels.
 *
 * Returns
 * -------
 * canvasInfo
 *     Canvas and 2D context bundle for grassTuftMap, or null if unavailable.
 */
function buildGrassTuftCanvas(size = 128) {
  const info = makeCanvas(size);
  if (!info) return null;
  const { ctx } = info;
  ctx.clearRect(0, 0, size, size);

  const bladeCount = 13;
  const baseY = size - 1;

  for (let i = 0; i < bladeCount; i += 1) {
    const spread = (i / (bladeCount - 1) - 0.5) * 2;
    const baseX = size * 0.5 + spread * size * 0.24 + (hash1(i * 17.3 + 2.1) - 0.5) * size * 0.04;
    const height = size * (0.48 + hash1(i * 29.7 + 4.3) * 0.42 - Math.abs(spread) * 0.12);
    const lean = spread * size * 0.26 + (hash1(i * 43.1 + 6.5) - 0.5) * size * 0.1;
    const halfW = size * (0.022 + hash1(i * 11.9 + 3.7) * 0.014);
    const tipX = baseX + lean;
    const tipY = Math.max(4, baseY - height);
    const ctrlX = baseX + lean * 0.34;
    const ctrlY = baseY - height * 0.58;

    const shade = 0.84 + hash1(i * 59.3 + 1.9) * 0.18;
    const rootR = clampByte(118 * shade);
    const rootG = clampByte(132 * shade);
    const rootB = clampByte(108 * shade);
    const tipR = clampByte(Math.min(250, 232 * shade));
    const tipG = clampByte(Math.min(255, 248 * shade));
    const tipB = clampByte(Math.min(235, 218 * shade));

    const grad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    grad.addColorStop(0, `rgba(${rootR}, ${rootG}, ${rootB}, 1)`);
    grad.addColorStop(0.35, `rgba(${clampByte((rootR + tipR) * 0.5)}, ${clampByte((rootG + tipG) * 0.5)}, ${clampByte((rootB + tipB) * 0.5)}, 1)`);
    grad.addColorStop(1, `rgba(${tipR}, ${tipG}, ${tipB}, 1)`);

    ctx.beginPath();
    ctx.moveTo(baseX - halfW, baseY);
    ctx.quadraticCurveTo(ctrlX - halfW * 0.42, ctrlY, tipX, tipY);
    ctx.quadraticCurveTo(ctrlX + halfW * 0.42, ctrlY, baseX + halfW, baseY);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }

  return info;
}

/**
 * Build paired procedural PBR maps and, in real browsers, bind photographed
 * Poly Haven CC0 archviz maps for concrete, brick, paving, grass, asphalt,
 * bark, and foliage.
 *
 * Returns
 * -------
 * bundle
 *     Object containing facadeMap, facadeNormal, facadeRoughness, asphaltMap,
 *     asphaltNormal, barkMap, barkNormal, foliageMap, foliageNormal,
 *     leafCardMap, grassTuftMap, concreteMap, concreteNormal,
 *     concreteRoughness, brickMap, brickNormal, brickRoughness, pavingMap,
 *     pavingNormal, grassMap, grassNormal, backward-compatible aliases
 *     bumpMap, roughnessMap, asphaltBump, and dispose().
 */
export function getZoningPbrTextures() {
  if (cached) return cached;

  const size = 512;
  const detailSize = isRealBrowser() ? 1024 : 512;
  const facadeCanvases = buildFacadeCanvases(detailSize);
  const asphaltCanvases = facadeCanvases ? buildAsphaltCanvases(detailSize) : null;
  const barkCanvas = asphaltCanvases ? buildBarkNormalCanvas(size) : null;
  const foliageCanvases = barkCanvas ? buildFoliageCanvases(size) : null;
  const leafCardCanvas = foliageCanvases ? buildLeafCardCanvas(256) : null;
  const grassTuftCanvas = leafCardCanvas ? buildGrassTuftCanvas(128) : null;

  if (!facadeCanvases || !asphaltCanvases || !barkCanvas || !foliageCanvases || !leafCardCanvas || !grassTuftCanvas) {
    cached = {
      facadeMap: null,
      facadeNormal: null,
      facadeRoughness: null,
      asphaltMap: null,
      asphaltNormal: null,
      barkMap: null,
      barkNormal: null,
      foliageMap: null,
      foliageNormal: null,
      leafCardMap: null,
      grassTuftMap: null,
      concreteMap: null,
      concreteNormal: null,
      concreteRoughness: null,
      brickMap: null,
      brickNormal: null,
      brickRoughness: null,
      pavingMap: null,
      pavingNormal: null,
      grassMap: null,
      grassNormal: null,
      bumpMap: null,
      roughnessMap: null,
      asphaltBump: null,
      dispose() {},
    };
    return cached;
  }

  const facadeMap = finishTexture(facadeCanvases.albedoInfo.canvas, 1, THREE.SRGBColorSpace);
  const facadeNormal = finishTexture(facadeCanvases.normalInfo.canvas, 1, THREE.NoColorSpace);
  const facadeRoughness = finishTexture(facadeCanvases.roughInfo.canvas, 1, THREE.NoColorSpace);
  const bumpMap = finishTexture(facadeCanvases.bumpInfo.canvas, 1, THREE.NoColorSpace);
  const proceduralAsphaltMap = finishTexture(asphaltCanvases.albedoInfo.canvas, 2, THREE.SRGBColorSpace);
  const proceduralAsphaltNormal = finishTexture(asphaltCanvases.normalInfo.canvas, 2, THREE.NoColorSpace);
  const proceduralBarkNormal = finishTexture(barkCanvas.canvas, 1, THREE.NoColorSpace);
  const proceduralFoliageMap = finishTexture(foliageCanvases.albedoInfo.canvas, 1, THREE.SRGBColorSpace);
  const proceduralFoliageNormal = finishTexture(foliageCanvases.normalInfo.canvas, 1, THREE.NoColorSpace);
  const proceduralLeafCardMap = finishTexture(leafCardCanvas.canvas, 1, THREE.SRGBColorSpace, true);
  const grassTuftMap = finishTexture(grassTuftCanvas.canvas, 1, THREE.SRGBColorSpace, true);

  const uniqueTextures = [
    facadeMap,
    facadeNormal,
    facadeRoughness,
    bumpMap,
    proceduralAsphaltMap,
    proceduralAsphaltNormal,
    proceduralBarkNormal,
    proceduralFoliageMap,
    proceduralFoliageNormal,
    proceduralLeafCardMap,
    grassTuftMap,
  ];

  const archviz = isRealBrowser() ? getArchvizTextures() : null;

  const asphaltMap = markShared(archviz?.asphalt?.map) ?? proceduralAsphaltMap;
  const asphaltNormal = markShared(archviz?.asphalt?.normalMap) ?? proceduralAsphaltNormal;
  const barkMap = markShared(archviz?.bark?.map);
  const barkNormal = markShared(archviz?.bark?.normalMap) ?? proceduralBarkNormal;
  const foliageMap = proceduralFoliageMap;
  const foliageNormal = markShared(archviz?.leaves?.normalMap) ?? proceduralFoliageNormal;
  const leafCardMap = markShared(archviz?.leaves?.map) ?? proceduralLeafCardMap;

  const concreteMap = markShared(archviz?.concrete?.map);
  const concreteNormal = markShared(archviz?.concrete?.normalMap);
  const concreteRoughness = markShared(archviz?.concrete?.roughnessMap);
  const brickMap = markShared(archviz?.brick?.map);
  const brickNormal = markShared(archviz?.brick?.normalMap);
  const brickRoughness = markShared(archviz?.brick?.roughnessMap);
  const pavingMap = markShared(archviz?.paving?.map);
  const pavingNormal = markShared(archviz?.paving?.normalMap);
  const grassMap = markShared(archviz?.grass?.map);
  const grassNormal = markShared(archviz?.grass?.normalMap);

  cached = {
    facadeMap,
    facadeNormal,
    facadeRoughness,
    asphaltMap,
    asphaltNormal,
    barkMap,
    barkNormal,
    foliageMap,
    foliageNormal,
    leafCardMap,
    grassTuftMap,
    concreteMap,
    concreteNormal,
    concreteRoughness,
    brickMap,
    brickNormal,
    brickRoughness,
    pavingMap,
    pavingNormal,
    grassMap,
    grassNormal,
    // Backward-compatible aliases for existing callers
    bumpMap,
    roughnessMap: facadeRoughness,
    asphaltBump: asphaltNormal,
    dispose() {
      for (const tex of uniqueTextures) {
        tex.dispose();
      }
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

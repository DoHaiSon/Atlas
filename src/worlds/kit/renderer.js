import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

/** Speed of world motion while the system asks for reduced motion. */
export const REDUCED_MOTION_SCALE = 0.2;

/**
 * Time step handed to worlds: slowed, never stopped, under reduced motion.
 *
 * Parameters
 * ----------
 * dt
 *     Real frame time in seconds.
 * reducedMotion
 *     Whether the system asks for reduced motion.
 *
 * Returns
 * -------
 * step
 *     dt, or dt times REDUCED_MOTION_SCALE under reduced motion.
 */
export function motionDt(dt, reducedMotion) {
  return reducedMotion ? dt * REDUCED_MOTION_SCALE : dt;
}

/**
 * Normal bias for a directional light's shadow, from its shadow-map texel size.
 *
 * Without it, surfaces at a slant to the light shadow themselves in fine
 * stripes (shadow acne) that crawl as the camera moves.
 *
 * Parameters
 * ----------
 * shadowCamera
 *     Orthographic shadow camera with left, right, top, and bottom.
 * mapSize
 *     Shadow map size in texels.
 * floor
 *     Smallest normal bias to keep (a world's own value).
 *
 * Returns
 * -------
 * normalBias
 *     World-space offset along the surface normal.
 */
export function shadowNormalBias(shadowCamera, mapSize, floor = 0) {
  if (!shadowCamera || !(mapSize > 0)) {
    return floor;
  }
  const span = Math.max(
    Math.abs((shadowCamera.right ?? 0) - (shadowCamera.left ?? 0)),
    Math.abs((shadowCamera.top ?? 0) - (shadowCamera.bottom ?? 0)),
  );
  return Math.max(floor, span / mapSize);
}

/**
 * Pick MSAA samples for the post-processing targets.
 *
 * The canvas antialias flag does not reach the post chain, so without samples
 * thin edges and lines crawl and flicker while the camera moves. Dense screens
 * alias less and cost more memory per sample, so they get fewer samples.
 *
 * Parameters
 * ----------
 * preset
 *     Render preset with pixelRatio and bloom (the composer only runs with bloom).
 *
 * Returns
 * -------
 * samples
 *     0, 2, or 4.
 */
export function composerSamplesFor(preset) {
  if (!preset || !preset.bloom) {
    return 0;
  }
  return preset.pixelRatio < 1.5 ? 4 : 2;
}

/** Frames slower than this, in ms, leave the next frame to the page. */
export const SLOW_FRAME_MS = 100;

/**
 * Whether the render loop skips this frame.
 *
 * Parameters
 * ----------
 * sinceLastDraw
 *     Milliseconds since the last drawn frame began (0 for the first).
 * drewLastTick
 *     Whether the previous frame drew the scene.
 *
 * Returns
 * -------
 * skip
 *     True after a drawn frame that took longer than SLOW_FRAME_MS.
 */
export function shouldYieldFrame(sinceLastDraw, drewLastTick) {
  return Boolean(drewLastTick) && sinceLastDraw > SLOW_FRAME_MS;
}

const TEXTURE_KEYS = Object.freeze([
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "emissiveMap",
  "aoMap",
  "bumpMap",
  "alphaMap",
  "envMap",
  "lightMap",
  "displacementMap",
]);

/**
 * Dispose all GPU resources inside a single Three.js material.
 *
 * Parameters
 * ----------
 * material
 *     Three.js Material instance to dispose along with attached textures.
 */
function disposeMaterial(material, retired = null) {
  if (!material || typeof material !== "object") {
    return;
  }
  for (const key of TEXTURE_KEYS) {
    const tex = material[key];
    if (tex && !tex.userData?.shared && typeof tex.dispose === "function") {
      tex.dispose();
    }
  }
  if (typeof material.dispose !== "function") return;
  // A retired material is disposed after the next frame, so the next scene's
  // matching materials reuse its compiled shader instead of compiling again.
  if (retired) retired.add(material);
  else material.dispose();
}

/**
 * Recursively dispose geometries, materials, and textures under an Object3D.
 *
 * Parameters
 * ----------
 * root
 *     Root Three.js Object3D subtree to release.
 */
export function disposeObject3D(root, retired = null) {
  if (!root || typeof root.traverse !== "function") {
    return;
  }
  root.traverse((obj) => {
    if (obj.geometry && typeof obj.geometry.dispose === "function") {
      obj.geometry.dispose();
    }
    // Shadow materials compile shaders too.
    if (obj.customDepthMaterial) disposeMaterial(obj.customDepthMaterial, retired);
    if (obj.customDistanceMaterial) disposeMaterial(obj.customDistanceMaterial, retired);
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) {
          disposeMaterial(mat, retired);
        }
      } else {
        disposeMaterial(obj.material, retired);
      }
    }
  });
}

/**
 * Move overlapping labels apart on screen: a lower label steps down just below
 * any label it would cover. Offsets are worked out from the unshifted spots each
 * frame, so labels settle and do not jitter.
 *
 * Parameters
 * ----------
 * layer
 *     The label layer element holding one element per label.
 */
export function spreadLabels(layer) {
  const items = [];
  for (const el of layer.children) {
    if (el.style.display === "none") continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const nudge = Number(el.dataset.nudge || 0);
    items.push({ el, left: r.left, right: r.right, top: r.top - nudge, h: r.height, nudge });
  }
  if (items.length < 2 && items.every((it) => it.nudge === 0)) return;
  items.sort((a, b) => a.top - b.top);
  const placed = [];
  for (const it of items) {
    let top = it.top;
    for (let pass = 0; pass <= placed.length; pass += 1) {
      const hit = placed.find((p) => it.left < p.right && it.right > p.left && top < p.top + p.h + 2 && top + it.h > p.top);
      if (!hit) break;
      top = hit.top + hit.h + 2;
    }
    const n = Math.round(top - it.top);
    if (n !== it.nudge) {
      it.el.style.marginTop = n ? `${n}px` : "";
      it.el.dataset.nudge = String(n);
    }
    placed.push({ left: it.left, right: it.right, top, h: it.h });
  }
}

/**
 * Text size factor for world labels on narrow screens.
 *
 * Parameters
 * ----------
 * width
 *     Canvas width in CSS pixels.
 *
 * Returns
 * -------
 * factor
 *     0.8 under 360 px, 0.9 under 480 px, else 1.
 */
export function labelNarrowFactor(width) {
  if (width < 360) return 0.8;
  if (width < 480) return 0.9;
  return 1;
}

/**
 * Build the one render preset Atlas uses (High quality).
 *
 * Returns
 * -------
 * preset
 *     Rendering configuration containing pixelRatio, shadowMapSize, shadows, and bloom.
 */
export function renderPreset() {
  const dpr =
    typeof globalThis.devicePixelRatio === "number"
      ? globalThis.devicePixelRatio
      : 1;
  return {
    pixelRatio: Math.min(dpr, 2),
    shadowMapSize: 2048,
    shadows: true,
    bloom: true,
    bloomStrength: 0.45,
  };
}

/** Soft physical-pixel ceiling for the main backbuffer (about 9.5M pixels). */
export const MAX_BACKBUFFER_PIXELS = Math.round(3840 * 2160 * 1.15);

/**
 * Compute adaptive pixel ratio and shadow resolution from viewport metrics.
 *
 * Parameters
 * ----------
 * width
 *     Viewport width in CSS pixels.
 * height
 *     Viewport height in CSS pixels.
 * dpr
 *     Reported devicePixelRatio for the active screen.
 * maxTextureSize
 *     Maximum texture dimension supported by the WebGL context.
 *
 * Returns
 * -------
 * settings
 *     Object with pixelRatio, shadowMapSize, physicalWidth, and physicalHeight.
 */
export function adaptiveRenderSettings(width, height, dpr, maxTextureSize = 4096) {
  const safeW = Math.max(1, Number(width) || 1);
  const safeH = Math.max(1, Number(height) || 1);
  const rawDpr = Math.max(1, Number(dpr) || 1);
  const capByBudget = Math.sqrt(MAX_BACKBUFFER_PIXELS / (safeW * safeH));
  const pixelRatio = Math.round(Math.max(1, Math.min(rawDpr, 3, capByBudget)) * 100) / 100;
  const physicalWidth = Math.round(safeW * pixelRatio);
  const physicalHeight = Math.round(safeH * pixelRatio);
  let size = 4096;
  if (physicalWidth < 900) {
    size = 1024;
  } else if (physicalWidth < 2200) {
    size = 2048;
  }
  const shadowMapSize = Math.max(512, Math.min(size, Number(maxTextureSize) || 4096));
  return { pixelRatio, shadowMapSize, physicalWidth, physicalHeight };
}

/**
 * Shared Three.js rendering host with postprocessing and lifecycle guards.
 */
export class SharedRenderer {
  /**
   * Initialize the WebGL renderer, OrbitControls, composer, and browser listeners.
   *
   * Parameters
   * ----------
   * container
   *     DOM element hosting the canvas.
   * options
   *     Optional settings including fov, near, far, exposure, and shadows.
   */
  constructor(container, options = {}) {
    this.container = container;
    this.options = options;
    this.scene = new THREE.Scene();

    const initialSize = this.readContainerSize();
    this.width = initialSize.width;
    this.height = initialSize.height;

    this.camera = new THREE.PerspectiveCamera(
      options.fov ?? 48,
      this.width / Math.max(1, this.height),
      // 0.8 rather than 0.3 for ~2.7x finer depth precision across the city.
      options.near ?? 0.8,
      options.far ?? 450,
    );
    this.camera.position.set(0, 12, 22);

    this.renderer = null;
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.controls = null;
    this.labelRenderer = null;
    this.labelEpoch = 0;
    this.fallbackCanvas = null;
    this.fallback = false;
    this.contextLost = false;
    this.paused = false;
    this.reducedMotion = false;
    this.rafId = null;
    this.lastTimestamp = 0;
    this.elapsed = 0;
    this.renderCallback = null;
    this.frameHooks = new Set();
    this.bloomEnabled = true;
    this.bloomStrengthOverride = null;
    this.shadowLights = [];
    this.retiredMaterials = new Set();
    this.needsRender = true;
    this.frameStats = null;
    this.resizeObserver = null;
    this.motionQuery = null;
    this.dprQuery = null;
    this.handleDprChange = null;
    this.lastShadowMapSize = 0;

    this.handleContextLost = this.onContextLost.bind(this);
    this.handleContextRestored = this.onContextRestored.bind(this);
    this.handleVisibilityChange = this.onVisibilityChange.bind(this);
    this.handleWindowResize = this.onWindowResize.bind(this);
    this.handleMotionChange = this.onMotionChange.bind(this);
    this.handleControlsChange = () => {
      this.needsRender = true;
    };
    this.animate = this.tick.bind(this);

    this.setupMotionPreference();
    this.setupRenderer();
    this.setupListeners();
    this.applyPreset();
  }

  /**
   * Measure the host container dimensions with safe positive defaults.
   *
   * Returns
   * -------
   * size
   *     Object containing positive width and height in CSS pixels.
   */
  readContainerSize() {
    const rect =
      this.container && typeof this.container.getBoundingClientRect === "function"
        ? this.container.getBoundingClientRect()
        : null;
    const width = rect && rect.width > 0 ? Math.floor(rect.width) : 800;
    const height = rect && rect.height > 0 ? Math.floor(rect.height) : 500;
    return { width, height };
  }

  /**
   * Configure initial reduced-motion state from the browser media query.
   */
  setupMotionPreference() {
    if (
      typeof globalThis.window === "undefined" ||
      typeof globalThis.window.matchMedia !== "function"
    ) {
      this.reducedMotion = false;
      return;
    }
    try {
      this.motionQuery = globalThis.window.matchMedia("(prefers-reduced-motion: reduce)");
      this.reducedMotion = Boolean(this.motionQuery.matches);
    } catch {
      this.reducedMotion = false;
    }
  }

  /**
   * Create the WebGLRenderer, OrbitControls, and postprocessing pipeline.
   *
   * Falls back cleanly to a 2D placeholder canvas if WebGL is unavailable.
   */
  setupRenderer() {
    if (typeof document === "undefined") {
      this.fallback = true;
      return;
    }

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
        alpha: false,
      });
      // Shader error checks cost a wait on the GPU per program at first draw;
      // three.js advises turning them off outside development.
      this.renderer.debug.checkShaderErrors = import.meta.env?.DEV === true;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = this.options.exposure ?? 1.0;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      // Only re-render shadow maps when the scene or timeline changes.
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = true;
      // Count every pass of a frame; renderOnce resets the totals per frame.
      this.renderer.info.autoReset = false;
      this.renderer.setSize(this.width, this.height, false);

      // Lightweight procedural IBL so glass, roofs, and walls catch realistic reflections.
      try {
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader();
        const envScene = new RoomEnvironment();
        this.envTarget = pmrem.fromScene(envScene, 0.04);
        this.scene.environment = this.envTarget.texture;
        this.scene.environmentIntensity = 0.65;
        envScene.dispose();
        pmrem.dispose();
      } catch {
        this.envTarget = null;
      }

      const canvas = this.renderer.domElement;
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.style.display = "block";
      if (this.container && typeof this.container.appendChild === "function") {
        this.container.appendChild(canvas);
        this.setupLabelLayer();
      }

      this.controls = new OrbitControls(this.camera, canvas);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.minDistance = 4;
      this.controls.maxDistance = 85;
      this.controls.maxPolarAngle = Math.PI * 0.49;
      this.controls.addEventListener("change", this.handleControlsChange);
    } catch {
      this.fallback = true;
      this.renderer = null;
      this.setupFallbackCanvas();
    }
  }

  /**
   * Compute adaptive pixel ratio and shadow size for the active viewport.
   *
   * Returns
   * -------
   * metrics
   *     Object with pixelRatio, shadowMapSize, physicalWidth, and physicalHeight.
   */
  currentRenderMetrics() {
    const dpr =
      typeof globalThis.devicePixelRatio === "number"
        ? globalThis.devicePixelRatio
        : 1;
    return adaptiveRenderSettings(
      this.width,
      this.height,
      dpr,
      this.renderer?.capabilities?.maxTextureSize || 4096,
    );
  }

  /**
   * Lazily allocate the EffectComposer and bloom passes only when bloom > 0.
   */
  ensureComposer() {
    if (this.composer || this.fallback || !this.renderer) return;
    const preset = renderPreset();
    const metrics = this.currentRenderMetrics();
    const samples = composerSamplesFor({ ...preset, pixelRatio: metrics.pixelRatio });
    this.composer = new EffectComposer(
      this.renderer,
      new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        samples,
      }),
    );
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(metrics.physicalWidth, metrics.physicalHeight),
      preset.bloomStrength,
      0.4,
      0.55,
    );
    this.outputPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
    this.composer.setPixelRatio(metrics.pixelRatio);
    this.composer.setSize(this.width, this.height);
  }

  /**
   * Request a one-shot shadow map update on the next rendered frame.
   */
  requestShadowUpdate() {
    if (this.renderer?.shadowMap) {
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.needsRender = true;
  }

  /**
   * Adjust procedural environment lighting strength for day or night moods.
   *
   * Parameters
   * ----------
   * intensity
   *     Non-negative environment intensity scalar.
   */
  setEnvironmentIntensity(intensity) {
    if (this.scene && typeof intensity === "number") {
      this.scene.environmentIntensity = Math.max(0, intensity);
      this.needsRender = true;
    }
  }

  /**
   * Add the HTML label layer over the canvas. Labels made by the kit are
   * CSS2DObjects, so their text is drawn by the browser and stays sharp at any zoom.
   */
  setupLabelLayer() {
    try {
      this.labelRenderer = new CSS2DRenderer();
      this.labelRenderer.setSize(this.width, this.height);
      const layer = this.labelRenderer.domElement;
      layer.className = "world-labels";
      Object.assign(layer.style, {
        position: "absolute",
        inset: "0",
        pointerEvents: "none",
        overflow: "hidden",
      });
      this.container.appendChild(layer);
    } catch {
      this.labelRenderer = null;
    }
  }

  /**
   * Draw the HTML labels, sized by distance between 75% and 100%, and drop any
   * whose object has left the scene (three only removes a label's element when
   * the label itself is removed, not when a parent group goes).
   */
  renderLabels() {
    const layer = this.labelRenderer.domElement;
    const live = new Set();
    const camPos = this.camera.position;
    const narrow = labelNarrowFactor(this.width);
    const at = this.labelPos ?? (this.labelPos = new THREE.Vector3());
    this.scene.traverse((obj) => {
      if (!obj.isCSS2DObject) return;
      live.add(obj.element);
      // Shrink a little when zoomed out past the framed view (down to 75%), never
      // grow; phones get slightly smaller text so names overlap less. Never under 10 px.
      const ud = obj.userData;
      if (!ud.fontPx) return;
      const d = obj.getWorldPosition(at).distanceTo(camPos);
      if (!ud.refDist || ud.labelEpoch !== this.labelEpoch) {
        ud.refDist = d;
        ud.labelEpoch = this.labelEpoch;
      }
      const zoom = Math.min(1, Math.max(0.75, Math.round((ud.refDist / Math.max(d, 0.001)) * 20) / 20));
      const px = Math.max(10, Math.round(ud.fontPx * zoom * narrow * 2) / 2);
      if (ud.labelPx !== px) {
        ud.labelPx = px;
        obj.element.style.fontSize = `${px}px`;
      }
    });
    for (const el of [...layer.children]) {
      if (!live.has(el)) el.remove();
    }
    this.labelRenderer.render(this.scene, this.camera);
    spreadLabels(layer);
  }

  /**
   * Create a minimal 2D canvas notice when WebGL context creation fails.
   */
  setupFallbackCanvas() {
    if (
      typeof document === "undefined" ||
      !this.container ||
      typeof this.container.appendChild !== "function"
    ) {
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = this.width;
    canvas.height = this.height;
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.display = "block";
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#0b1220";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "600 18px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("WebGL view unavailable in this browser", canvas.width / 2, canvas.height / 2);
    }
    this.fallbackCanvas = canvas;
    this.container.appendChild(canvas);
  }

  /**
   * Attach resize, visibility, reduced-motion, and WebGL context event listeners.
   */
  setupListeners() {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (this.renderer?.domElement) {
      this.renderer.domElement.addEventListener("webglcontextlost", this.handleContextLost, false);
      this.renderer.domElement.addEventListener(
        "webglcontextrestored",
        this.handleContextRestored,
        false,
      );
    }
    if (this.motionQuery) {
      if (typeof this.motionQuery.addEventListener === "function") {
        this.motionQuery.addEventListener("change", this.handleMotionChange);
      } else if (typeof this.motionQuery.addListener === "function") {
        this.motionQuery.addListener(this.handleMotionChange);
      }
    }
    if (
      typeof ResizeObserver !== "undefined" &&
      this.container &&
      typeof Element !== "undefined" &&
      this.container instanceof Element
    ) {
      this.resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const rect = entry.contentRect;
          if (rect.width > 0 && rect.height > 0) {
            this.resize(Math.floor(rect.width), Math.floor(rect.height));
          }
        }
      });
      this.resizeObserver.observe(this.container);
    } else if (typeof globalThis.window !== "undefined") {
      globalThis.window.addEventListener("resize", this.handleWindowResize);
    }
    this.setupDprWatcher();
  }

  /**
   * Watch for devicePixelRatio changes and re-arm the resolution query.
   */
  setupDprWatcher() {
    if (
      typeof globalThis.window === "undefined" ||
      typeof globalThis.window.matchMedia !== "function"
    ) {
      return;
    }
    if (this.dprQuery && this.handleDprChange) {
      if (typeof this.dprQuery.removeEventListener === "function") {
        this.dprQuery.removeEventListener("change", this.handleDprChange);
      } else if (typeof this.dprQuery.removeListener === "function") {
        this.dprQuery.removeListener(this.handleDprChange);
      }
    }
    const dpr =
      typeof globalThis.devicePixelRatio === "number"
        ? globalThis.devicePixelRatio
        : 1;
    try {
      this.dprQuery = globalThis.window.matchMedia(`(resolution: ${dpr}dppx)`);
      this.handleDprChange = () => {
        this.resize(this.width, this.height);
        this.setupDprWatcher();
      };
      if (typeof this.dprQuery.addEventListener === "function") {
        this.dprQuery.addEventListener("change", this.handleDprChange, { once: true });
      } else if (typeof this.dprQuery.addListener === "function") {
        this.dprQuery.addListener(this.handleDprChange);
      }
    } catch {
      this.dprQuery = null;
      this.handleDprChange = null;
    }
  }

  /**
   * Handle WebGL context loss by suspending render calls.
   *
   * Parameters
   * ----------
   * event
   *     WebGL context lost event.
   */
  onContextLost(event) {
    if (event && typeof event.preventDefault === "function") {
      event.preventDefault();
    }
    this.contextLost = true;
  }

  /**
   * Handle WebGL context restoration by resizing and resuming rendering.
   */
  onContextRestored() {
    this.contextLost = false;
    const size = this.readContainerSize();
    this.resize(size.width, size.height);
    this.needsRender = true;
  }

  /**
   * Pause animation updates while the browser tab is hidden.
   */
  onVisibilityChange() {
    this.paused = typeof document !== "undefined" ? Boolean(document.hidden) : false;
    if (!this.paused) {
      this.lastTimestamp = 0;
      this.needsRender = true;
    }
  }

  /**
   * React to system prefers-reduced-motion preference updates.
   *
   * Parameters
   * ----------
   * event
   *     MediaQueryList change event.
   */
  onMotionChange(event) {
    this.reducedMotion = Boolean(event?.matches);
    this.needsRender = true;
  }

  /**
   * Resize handler fallback when ResizeObserver is unavailable.
   */
  onWindowResize() {
    const size = this.readContainerSize();
    this.resize(size.width, size.height);
  }

  /**
   * Track shadow-casting lights so the preset sets their shadow resolution.
   *
   * Parameters
   * ----------
   * light
   *     Three.js Light whose shadow map size follows the preset.
   */
  registerShadowLight(light) {
    if (light && light.shadow && !this.shadowLights.includes(light)) {
      this.shadowLights.push(light);
      light.userData.baseNormalBias ??= light.shadow.normalBias ?? 0;
      const preset = renderPreset();
      const metrics = this.currentRenderMetrics();
      light.castShadow = preset.shadows;
      this.applyShadowMapSize(light, metrics.shadowMapSize);
      this.lastShadowMapSize = metrics.shadowMapSize;
    }
  }

  /**
   * Set a light's shadow map size and the normal bias that size needs.
   *
   * Parameters
   * ----------
   * light
   *     Registered shadow-casting light.
   * size
   *     Shadow map size in texels.
   */
  applyShadowMapSize(light, size) {
    light.shadow.mapSize.set(size, size);
    light.shadow.normalBias = shadowNormalBias(
      light.shadow.camera,
      size,
      light.userData.baseNormalBias ?? 0,
    );
  }

  /**
   * Apply the render preset to the renderer and postprocessing.
   */
  applyPreset() {
    const preset = renderPreset();
    const metrics = this.currentRenderMetrics();
    this.bloomEnabled = preset.bloom;

    if (!this.fallback && this.renderer) {
      this.renderer.setPixelRatio(metrics.pixelRatio);
      this.renderer.shadowMap.enabled = preset.shadows;
      this.renderer.setSize(this.width, this.height, false);

      if (this.bloomPass) {
        this.bloomPass.enabled = preset.bloom;
        const strength =
          this.bloomStrengthOverride !== null
            ? this.bloomStrengthOverride
            : preset.bloomStrength;
        this.bloomPass.strength = preset.bloom ? strength : 0;
      }

      if (this.composer) {
        const samples = composerSamplesFor({ ...preset, pixelRatio: metrics.pixelRatio });
        for (const target of [this.composer.renderTarget1, this.composer.renderTarget2]) {
          if (target && target.samples !== samples) {
            target.samples = samples;
            target.dispose();
          }
        }
        this.composer.setPixelRatio(metrics.pixelRatio);
        this.composer.setSize(this.width, this.height);
      }

      for (const light of this.shadowLights) {
        light.castShadow = preset.shadows;
        if (light.shadow) {
          this.applyShadowMapSize(light, metrics.shadowMapSize);
          if (light.shadow.map) {
            light.shadow.map.dispose();
            light.shadow.map = null;
          }
        }
      }
      this.lastShadowMapSize = metrics.shadowMapSize;
      if (this.renderer.shadowMap) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.needsRender = true;
  }

  /**
   * Tune bloom intensity, radius, and threshold for the active world mood.
   *
   * Parameters
   * ----------
   * options
   *     Object containing optional strength, radius, and threshold floats.
   */
  setBloomOptions({ strength, radius, threshold } = {}) {
    if (typeof strength === "number") {
      this.bloomStrengthOverride = Math.max(0, strength);
    }
    if ((this.bloomStrengthOverride ?? 0) > 0 && this.bloomEnabled) {
      this.ensureComposer();
    }
    if (this.bloomPass) {
      if (typeof radius === "number") {
        this.bloomPass.radius = radius;
      }
      if (typeof threshold === "number") {
        this.bloomPass.threshold = threshold;
      }
      if (this.bloomEnabled && this.bloomStrengthOverride !== null) {
        this.bloomPass.strength = this.bloomStrengthOverride;
      }
    }
    this.needsRender = true;
  }

  /**
   * Reset scene contents and shadow light tracking before mounting a new world.
   */
  clearScene() {
    this.shadowLights = [];
    this.bloomStrengthOverride = null;
    while (this.scene.children.length > 0) {
      const child = this.scene.children[0];
      this.scene.remove(child);
      disposeObject3D(child, this.retiredMaterials);
    }
    this.scene.fog = null;
    this.scene.background = null;
    this.needsRender = true;
  }

  /**
   * Update camera aspect ratio, renderer dimensions, and composer targets.
   *
   * Parameters
   * ----------
   * width
   *     New viewport width in CSS pixels.
   * height
   *     New viewport height in CSS pixels.
   */
  resize(width, height) {
    const safeWidth = Math.max(1, Math.floor(width));
    const safeHeight = Math.max(1, Math.floor(height));
    this.width = safeWidth;
    this.height = safeHeight;

    this.camera.aspect = safeWidth / safeHeight;
    this.camera.updateProjectionMatrix();

    if (!this.fallback && this.renderer) {
      const metrics = this.currentRenderMetrics();
      const dpr = metrics.pixelRatio;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(safeWidth, safeHeight, false);
      if (this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(safeWidth, safeHeight);
      }
      if (this.bloomPass) {
        this.bloomPass.setSize(metrics.physicalWidth, metrics.physicalHeight);
      }
      if (metrics.shadowMapSize !== this.lastShadowMapSize) {
        for (const light of this.shadowLights) {
          if (light.shadow) {
            this.applyShadowMapSize(light, metrics.shadowMapSize);
            if (light.shadow.map) {
              light.shadow.map.dispose();
              light.shadow.map = null;
            }
          }
        }
        this.lastShadowMapSize = metrics.shadowMapSize;
        if (this.renderer.shadowMap) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      this.labelRenderer?.setSize(safeWidth, safeHeight);
      // Worlds re-frame after a resize; labels take their size from the new view.
      this.labelEpoch += 1;
    } else if (this.fallbackCanvas) {
      this.fallbackCanvas.width = safeWidth;
      this.fallbackCanvas.height = safeHeight;
    }
    this.needsRender = true;
  }

  /**
   * Register the per-frame update callback invoked before rendering.
   *
   * Parameters
   * ----------
   * fn
   *     Callback receiving delta time in seconds and total elapsed seconds.
   */
  /**
   * Release a material once the next scene has drawn, so a matching material
   * there reuses its compiled shader. Its textures are released now.
   *
   * Parameters
   * ----------
   * material
   *     Three.js Material a world no longer uses.
   */
  retireMaterial(material) {
    disposeMaterial(material, this.retiredMaterials);
  }

  flushRetiredMaterials() {
    if (!this.retiredMaterials?.size) return;
    for (const mat of this.retiredMaterials) mat.dispose();
    this.retiredMaterials.clear();
  }

  setRenderCallback(fn) {
    this.renderCallback = typeof fn === "function" ? fn : null;
  }

  /**
   * Render a single frame using either the postprocessing composer or direct pass.
   */
  renderOnce() {
    if (this.fallback || this.contextLost || !this.renderer) {
      return;
    }
    const info = this.renderer.info;
    info?.reset?.();
    if (this.bloomEnabled && this.composer && this.bloomPass?.strength > 0) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    if (this.labelRenderer) this.renderLabels();
    // The new scene has compiled what it needs, reusing the old shaders: release the old materials.
    this.flushRetiredMaterials();
    if (info?.render) {
      this.frameStats = { drawCalls: info.render.calls, triangles: info.render.triangles };
    }
    this.needsRender = false;
  }

  /**
   * Animation frame handler invoking scene updates and rendering.
   *
   * Parameters
   * ----------
   * timestamp
   *     High-resolution frame timestamp provided by requestAnimationFrame.
   */
  tick(timestamp) {
    this.rafId = globalThis.requestAnimationFrame(this.animate);
    if (this.paused || this.contextLost || this.fallback) {
      return;
    }
    const now = typeof timestamp === "number" ? timestamp : performance.now();
    // When the GPU needs longer than SLOW_FRAME_MS per frame, leave every other
    // frame to the page: buttons and panels answer at once and the city draws as often.
    if (shouldYieldFrame(this.lastTimestamp > 0 ? now - this.lastTimestamp : 0, this.drewLastTick)) {
      this.drewLastTick = false;
      return;
    }
    this.drewLastTick = true;
    const rawDt = this.lastTimestamp > 0 ? (now - this.lastTimestamp) / 1000 : 1 / 60;
    this.lastTimestamp = now;
    const dt = Math.min(0.05, Math.max(0.001, rawDt));

    // Reduced motion slows the worlds down instead of freezing them.
    const step = motionDt(dt, this.reducedMotion);
    this.elapsed += step;

    for (const hook of this.frameHooks) hook(dt);
    if (this.controls) {
      this.controls.update();
    }
    if (this.renderCallback) {
      this.renderCallback(step, this.elapsed);
    }

    this.renderOnce();
  }

  /**
   * Run a function every frame before the world update (camera flights).
   *
   * Parameters
   * ----------
   * fn
   *     Callback receiving the real frame time in seconds.
   *
   * Returns
   * -------
   * remove
   *     Function that unregisters the hook.
   */
  addFrameHook(fn) {
    if (typeof fn !== "function") return () => {};
    this.frameHooks.add(fn);
    return () => this.frameHooks.delete(fn);
  }

  /**
   * Render one frame and read the canvas as a PNG blob.
   *
   * Reading right after the render works without preserveDrawingBuffer.
   *
   * Returns
   * -------
   * blob
   *     Promise of a PNG Blob, or null when there is no canvas.
   */
  captureImage() {
    const canvas = this.renderer?.domElement;
    if (!canvas || typeof canvas.toBlob !== "function" || this.contextLost) {
      return Promise.resolve(null);
    }
    this.renderOnce();
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  }

  /**
   * Start the animation loop if not already running.
   */
  start() {
    if (
      this.rafId !== null ||
      this.fallback ||
      typeof globalThis.requestAnimationFrame !== "function"
    ) {
      return;
    }
    this.lastTimestamp = 0;
    this.needsRender = true;
    this.rafId = globalThis.requestAnimationFrame(this.animate);
  }

  /**
   * Stop the animation loop.
   */
  stop() {
    if (
      this.rafId !== null &&
      typeof globalThis.cancelAnimationFrame === "function"
    ) {
      globalThis.cancelAnimationFrame(this.rafId);
    }
    this.rafId = null;
  }

  /**
   * Return current rendering statistics.
   *
   * Returns
   * -------
   * stats
   *     Object containing drawCalls, triangles, geometries, and textures.
   */
  getStats() {
    if (this.fallback || !this.renderer?.info) {
      return {
        drawCalls: 0,
        triangles: 0,
        geometries: 0,
        textures: 0,
      };
    }
    const { render, memory } = this.renderer.info;
    const frame = this.frameStats;
    return {
      drawCalls: frame?.drawCalls ?? render?.calls ?? 0,
      triangles: frame?.triangles ?? render?.triangles ?? 0,
      geometries: memory?.geometries ?? 0,
      textures: memory?.textures ?? 0,
    };
  }

  /**
   * Release listeners, postprocessing passes, scene GPU buffers, and DOM canvas.
   */
  dispose() {
    this.stop();
    this.renderCallback = null;
    this.frameHooks.clear();

    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
    }
    if (typeof globalThis.window !== "undefined") {
      globalThis.window.removeEventListener("resize", this.handleWindowResize);
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.motionQuery) {
      if (typeof this.motionQuery.removeEventListener === "function") {
        this.motionQuery.removeEventListener("change", this.handleMotionChange);
      } else if (typeof this.motionQuery.removeListener === "function") {
        this.motionQuery.removeListener(this.handleMotionChange);
      }
      this.motionQuery = null;
    }
    if (this.dprQuery) {
      if (typeof this.dprQuery.removeEventListener === "function" && this.handleDprChange) {
        this.dprQuery.removeEventListener("change", this.handleDprChange);
      } else if (typeof this.dprQuery.removeListener === "function" && this.handleDprChange) {
        this.dprQuery.removeListener(this.handleDprChange);
      }
      this.dprQuery = null;
      this.handleDprChange = null;
    }

    if (this.controls) {
      this.controls.removeEventListener("change", this.handleControlsChange);
      this.controls.dispose();
      this.controls = null;
    }

    this.clearScene();
    this.flushRetiredMaterials();

    if (this.envTarget) {
      this.scene.environment = null;
      this.envTarget.dispose();
      this.envTarget = null;
    }

    if (this.composer) {
      if (typeof this.composer.dispose === "function") {
        this.composer.dispose();
      }
      this.composer = null;
      this.renderPass = null;
      this.bloomPass = null;
      this.outputPass = null;
    }

    if (this.renderer) {
      const canvas = this.renderer.domElement;
      if (canvas) {
        canvas.removeEventListener("webglcontextlost", this.handleContextLost, false);
        canvas.removeEventListener(
          "webglcontextrestored",
          this.handleContextRestored,
          false,
        );
        if (canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
      }
      this.renderer.dispose();
      this.renderer = null;
    }

    if (this.labelRenderer) {
      this.labelRenderer.domElement.remove();
      this.labelRenderer = null;
    }

    if (this.fallbackCanvas && this.fallbackCanvas.parentNode) {
      this.fallbackCanvas.parentNode.removeChild(this.fallbackCanvas);
      this.fallbackCanvas = null;
    }
  }
}

import * as THREE from "three";

/** Sign height as a share of the viewport's height (about 36 px on an 800 px screen). */
export const SIGN_SCREEN_HEIGHT = 0.04;

/** Smallest sign height on screen, in CSS pixels. */
export const SIGN_MIN_PX = 34;

/**
 * Scale factor that keeps signs at least SIGN_MIN_PX tall on short screens.
 *
 * Parameters
 * ----------
 * viewportHeight
 *     Canvas height in CSS pixels.
 * fovDeg
 *     Vertical field of view in degrees.
 *
 * Returns
 * -------
 * factor
 *     1 on tall screens, larger on short ones (at most 1.6).
 */
export function signGrowth(viewportHeight, fovDeg) {
  const h = Number(viewportHeight);
  if (!Number.isFinite(h) || h <= 0) return 1;
  const px = (SIGN_SCREEN_HEIGHT / (2 * Math.tan(((fovDeg * Math.PI) / 180) * 0.5))) * h;
  return Math.min(1.6, Math.max(1, SIGN_MIN_PX / px));
}

/**
 * District sign that keeps the same size on screen at any zoom, sized to its text.
 *
 * Parameters
 * ----------
 * title
 *     Plain area name.
 * subtitle
 *     Short second line ("4 repos").
 * colors
 *     { bg, border, title, subtitle }.
 *
 * Returns
 * -------
 * sprite
 *     THREE.Sprite with sizeAttenuation off; dispose its material and map.
 */
export function createDistrictSign(title, subtitle, colors) {
  const safeTitle = String(title ?? "");
  const safeSub = String(subtitle ?? "");
  const h = 128;
  let width = 512;
  let texture = null;

  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext?.("2d");
    if (ctx) {
      const titleFont = "600 50px Inter, system-ui, -apple-system, sans-serif";
      const subFont = "500 30px Inter, system-ui, -apple-system, sans-serif";
      ctx.font = titleFont;
      const tw = ctx.measureText(safeTitle).width;
      ctx.font = subFont;
      const sw = ctx.measureText(safeSub).width;
      width = Math.ceil(Math.min(1024, Math.max(tw, sw) + 64));
      canvas.width = width;
      canvas.height = h;
      ctx.beginPath();
      ctx.roundRect?.(3, 3, width - 6, h - 6, 22);
      if (!ctx.roundRect) ctx.rect(3, 3, width - 6, h - 6);
      ctx.fillStyle = colors.bg;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = colors.border;
      ctx.stroke();
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = titleFont;
      ctx.fillStyle = colors.title;
      ctx.fillText(safeTitle, width / 2, safeSub ? 50 : 64, width - 40);
      if (safeSub) {
        ctx.font = subFont;
        ctx.fillStyle = colors.subtitle;
        ctx.fillText(safeSub, width / 2, 96, width - 40);
      }
      texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
    }
  }

  const material = new THREE.SpriteMaterial({
    map: texture,
    color: texture ? 0xffffff : colors.title,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    sizeAttenuation: false,
    // Keep sign colors exact: no fog haze or tone mapping washing out the text.
    fog: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.center.set(0.5, 0);
  sprite.scale.set((SIGN_SCREEN_HEIGHT * width) / h, SIGN_SCREEN_HEIGHT, 1);
  sprite.renderOrder = 8;
  sprite.userData = { builder: "district-sign", title: safeTitle, subtitle: safeSub };
  return sprite;
}

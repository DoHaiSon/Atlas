import * as THREE from "three";
import { CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";
import { createLabelElement } from "../kit/builders.js";

/** Title size of a district sign, in CSS pixels. */
export const SIGN_FONT_PX = 15;

/**
 * Estimated on-screen width of a sign, in CSS pixels.
 *
 * Parameters
 * ----------
 * title, subtitle
 *     Sign text.
 * measure
 *     Optional ``(text, font) => width``; defaults to a rough per-letter width.
 *
 * Returns
 * -------
 * width
 *     Text width plus the sign's padding and border.
 */
export function signWidthPx(title, subtitle = "", measure = null, fontPx = SIGN_FONT_PX) {
  const titleFont = `600 ${fontPx}px Inter, system-ui, sans-serif`;
  const subFont = `500 ${Math.round(fontPx * 0.76)}px Inter, system-ui, sans-serif`;
  const width = (text, font, px) =>
    measure ? measure(text, font) : String(text).length * px * 0.56;
  const tw = width(title, titleFont, fontPx);
  const sw = subtitle ? width(subtitle, subFont, fontPx * 0.76) : 0;
  return Math.ceil(Math.max(tw, sw) + 22);
}

/**
 * Half a sign's width as a view tangent, for camera fitting.
 *
 * Parameters
 * ----------
 * widthPx
 *     Sign width in CSS pixels.
 * viewportHeight
 *     Canvas height in CSS pixels.
 * fovDeg
 *     Vertical field of view in degrees.
 *
 * Returns
 * -------
 * halfTan
 *     Tangent of the angle covered by half the sign.
 */
export function signHalfTan(widthPx, viewportHeight, fovDeg) {
  const h = Number(viewportHeight);
  if (!Number.isFinite(h) || h <= 0) return 0;
  const tanV = Math.tan(((fovDeg * Math.PI) / 180) * 0.5);
  return (widthPx * tanV) / h;
}

let measureCtx = null;

/**
 * Measure text with a shared 2D canvas when one is available.
 *
 * Returns
 * -------
 * measure
 *     ``(text, font) => width`` or null outside the browser.
 */
function canvasMeasure() {
  if (measureCtx === null && typeof document !== "undefined") {
    try {
      measureCtx = document.createElement("canvas").getContext?.("2d") ?? false;
    } catch {
      measureCtx = false;
    }
  }
  if (!measureCtx) return null;
  return (text, font) => {
    measureCtx.font = font;
    return measureCtx.measureText(String(text)).width;
  };
}

/**
 * District sign: sharp HTML text that keeps the same size on screen at any zoom.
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
 * sign
 *     THREE.Object3D anchored at its bottom centre. ``userData.widthPx`` holds
 *     its estimated width for camera fitting.
 */
export function createDistrictSign(title, subtitle, colors, fontPx = SIGN_FONT_PX) {
  const safeTitle = String(title ?? "");
  const safeSub = String(subtitle ?? "");
  const widthPx = signWidthPx(safeTitle, safeSub, canvasMeasure(), fontPx);
  const userData = { builder: "district-sign", title: safeTitle, subtitle: safeSub, widthPx };

  if (typeof document === "undefined" || typeof document.createElement !== "function") {
    const stand = new THREE.Object3D();
    stand.userData = userData;
    return stand;
  }

  const element = createLabelElement(safeTitle, safeSub, {
    bg: colors.bg,
    border: colors.border,
    titleColor: colors.title,
    subtitleColor: colors.subtitle,
    fontPx,
  });
  element.style.maxWidth = "none";
  element.style.transition = "opacity 0.3s";
  element.style.whiteSpace = "nowrap";
  const sign = new CSS2DObject(element);
  sign.center.set(0.5, 1);
  sign.userData = { ...userData, fontPx };
  return sign;
}

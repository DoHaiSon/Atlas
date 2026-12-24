/**
 * Camera framing helpers for narrow (phone) screens.
 */

const DEG = Math.PI / 180;

/**
 * Vertical field of view that keeps a minimum width in view on tall screens.
 *
 * Parameters
 * ----------
 * baseFov
 *     Normal vertical field of view in degrees.
 * aspect
 *     Width divided by height.
 * minHalfTanH
 *     Smallest tangent of half the horizontal view to keep.
 * maxFov
 *     Upper bound for the result, in degrees.
 *
 * Returns
 * -------
 * fov
 *     ``baseFov`` on wide screens, wider on tall ones.
 */
export function portraitFov(baseFov, aspect, minHalfTanH, maxFov = 72) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const tanV = Math.tan(baseFov * DEG * 0.5);
  if (tanV * safeAspect >= minHalfTanH) return baseFov;
  const fov = (2 * Math.atan(minHalfTanH / safeAspect)) / DEG;
  return Math.min(maxFov, fov);
}

/**
 * Camera distance along a view direction so that screen-sized signs fit across.
 *
 * Signs keep a fixed size on screen, so on a narrow screen a sign near the edge
 * spills out even when its anchor point is in view. This finds the distance at
 * which every sign's anchor plus half its width stays inside the view.
 *
 * Parameters
 * ----------
 * signs
 *     Array of { x, y, z, halfTan }: anchor relative to the camera target and
 *     half the sign's width as a tangent (its scale.x / 2 for a sprite with
 *     sizeAttenuation off).
 * dir
 *     Unit vector from the target towards the camera.
 * aspect
 *     Width divided by height.
 * fovDeg
 *     Vertical field of view in degrees.
 * margin
 *     Share of the half width that signs may use (leaves a small gap).
 *
 * Returns
 * -------
 * distance
 *     Smallest distance that fits every sign, or 0 when none can limit it.
 */
export function signFitDistance(signs, dir, aspect, fovDeg, margin = 0.94) {
  const safeAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const tanH = Math.tan(fovDeg * DEG * 0.5) * safeAspect * margin;
  // Screen right is horizontal and perpendicular to the view direction.
  const len = Math.hypot(dir.x, dir.z) || 1;
  const right = { x: dir.z / len, z: -dir.x / len };
  let need = 0;
  for (const s of signs ?? []) {
    const room = tanH - (s.halfTan ?? 0);
    if (room <= 0.02) continue;
    const across = Math.abs(s.x * right.x + s.z * right.z);
    const along = s.x * dir.x + (s.y ?? 0) * dir.y + s.z * dir.z;
    need = Math.max(need, along + across / room);
  }
  return need;
}

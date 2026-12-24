/**
 * Where an area name goes: the first pad corner where the whole label is on
 * screen and covers no district's buildings. Plain numbers in screen pixels.
 */

/**
 * Convex hull of screen points (monotone chain), counter-clockwise.
 *
 * Parameters
 * ----------
 * points
 *     Array of { x, y }.
 *
 * Returns
 * -------
 * hull
 *     Array of { x, y }.
 */
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = pts.length - 1; i >= 0; i -= 1) {
    const p = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * Whether a screen rectangle overlaps a convex polygon (separating axes).
 *
 * Parameters
 * ----------
 * rect
 *     { x0, y0, x1, y1 }.
 * poly
 *     Convex polygon, array of { x, y }.
 *
 * Returns
 * -------
 * overlap
 *     Boolean.
 */
export function rectHitsPolygon(rect, poly) {
  if (!poly || poly.length === 0) return false;
  const corners = [
    { x: rect.x0, y: rect.y0 },
    { x: rect.x1, y: rect.y0 },
    { x: rect.x1, y: rect.y1 },
    { x: rect.x0, y: rect.y1 },
  ];
  const axes = [{ x: 1, y: 0 }, { x: 0, y: 1 }];
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    axes.push({ x: -(b.y - a.y), y: b.x - a.x });
  }
  for (const ax of axes) {
    const proj = (pts) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (const p of pts) {
        const v = p.x * ax.x + p.y * ax.y;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      return [lo, hi];
    };
    const [r0, r1] = proj(corners);
    const [p0, p1] = proj(poly);
    if (r1 <= p0 || p1 <= r0) return false;
  }
  return true;
}

/**
 * Whether two screen rectangles overlap.
 *
 * Parameters
 * ----------
 * a, b
 *     { x0, y0, x1, y1 } in pixels, y down.
 *
 * Returns
 * -------
 * overlap
 *     Boolean.
 */
export function rectsOverlap(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/**
 * Screen box of a label hanging below (or standing above) its anchor.
 *
 * Parameters
 * ----------
 * px
 *     { x, y } of the anchor in pixels.
 * size
 *     { w, h } of the label in pixels.
 * above
 *     True when the label stands above the anchor.
 *
 * Returns
 * -------
 * rect
 *     { x0, y0, x1, y1 }.
 */
export function labelRect(px, size, above = false) {
  const gap = size.h * 0.15;
  const y0 = above ? px.y - gap - size.h : px.y + gap;
  return { x0: px.x - size.w / 2, y0, x1: px.x + size.w / 2, y1: y0 + size.h };
}

/**
 * Pick the first candidate spot whose label stays on screen and clear of
 * every obstacle (the screen boxes of district buildings).
 *
 * Parameters
 * ----------
 * spots
 *     Array of { x, y, above, visible } in pixels; visible false when the
 *     point is behind the camera.
 * size
 *     { w, h } of the label in pixels.
 * obstacles
 *     Convex polygons (arrays of { x, y }) to keep clear: the screen
 *     outlines of district buildings.
 * view
 *     { width, height, bottom }: viewport and the band kept free at the bottom.
 *
 * Returns
 * -------
 * index
 *     Index of the chosen spot, or -1 when none fits.
 */
export function pickLabelSpot(spots, size, obstacles, view) {
  for (let i = 0; i < spots.length; i += 1) {
    const s = spots[i];
    if (!s || s.visible === false) continue;
    const r = labelRect(s, size, s.above);
    if (r.x0 < 4 || r.x1 > view.width - 4 || r.y0 < 4 || r.y1 > view.height - (view.bottom ?? 0)) continue;
    if (obstacles.some((o) => rectHitsPolygon(r, o))) continue;
    return i;
  }
  return -1;
}

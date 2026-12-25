/**
 * Plain logic behind kit/interaction.js: keyboard selection, click versus
 * drag, and camera fly-to maths. No three.js, so it loads with the page and
 * runs in unit tests.
 */

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown"]);
const PREV_KEYS = new Set(["ArrowLeft", "ArrowUp"]);
const CLICK_MOVE_PX = 6;
const CLICK_MS = 500;
export const FLY_SECONDS = 0.9;

/**
 * Keyboard and pointer selection state over a list of pickable items.
 *
 * Parameters
 * ----------
 * options
 *     { getItems, onHover, onSelect, onClose }. getItems returns the current
 *     [{ id, kind }] list; callbacks receive an item (or null for onHover)
 *     and, for onSelect, the info passed to select().
 *
 * Returns
 * -------
 * model
 *     { hover, select, close, handleKey, state }.
 */
export function createSelectionModel({ getItems, onHover, onSelect, onClose } = {}) {
  const state = { focusIndex: -1, hoverId: null, selectedId: null };
  const items = () => (typeof getItems === "function" ? getItems() || [] : []);
  const byId = (id) => items().find((it) => it.id === id) || null;

  /**
   * Set or clear the hovered item.
   *
   * Parameters
   * ----------
   * id
   *     Item id, or null.
   */
  function hover(id) {
    const next = id && byId(id) ? id : null;
    if (next === state.hoverId) return;
    state.hoverId = next;
    onHover?.(next ? byId(next) : null);
  }

  /**
   * Open one item.
   *
   * Parameters
   * ----------
   * id
   *     Item id.
   * info
   *     Optional { local } when the visitor picked it on the scene (click, tap, keys).
   *
   * Returns
   * -------
   * opened
   *     True when the id named an item.
   */
  function select(id, info) {
    const item = byId(id);
    if (!item) return false;
    state.selectedId = id;
    state.focusIndex = items().indexOf(item);
    onSelect?.(item, info);
    return true;
  }

  /**
   * Close the open item.
   *
   * Returns
   * -------
   * closed
   *     True when something was open.
   */
  function close() {
    const had = state.selectedId !== null;
    state.selectedId = null;
    if (had) onClose?.();
    return had;
  }

  /**
   * Handle one key press.
   *
   * Parameters
   * ----------
   * key
   *     KeyboardEvent.key value.
   *
   * Returns
   * -------
   * handled
   *     True when the key moved focus, opened or closed an item.
   */
  function handleKey(key) {
    const list = items();
    if (key === "Escape") return close();
    if (list.length === 0) return false;
    if (NEXT_KEYS.has(key) || PREV_KEYS.has(key)) {
      const step = NEXT_KEYS.has(key) ? 1 : -1;
      const start = state.focusIndex < 0 || state.focusIndex >= list.length
        ? (step > 0 ? -1 : 0)
        : state.focusIndex;
      state.focusIndex = (start + step + list.length) % list.length;
      const item = list[state.focusIndex];
      state.hoverId = item.id;
      onHover?.(item, { fromKeyboard: true });
      return true;
    }
    if (key === "Enter") {
      const item = list[state.focusIndex];
      return item ? select(item.id, { local: true }) : false;
    }
    return false;
  }

  return { hover, select, close, handleKey, state };
}

/**
 * Camera goal that looks at a point from the current direction.
 *
 * Parameters
 * ----------
 * camera
 *     Current camera position { x, y, z }.
 * target
 *     Current orbit target { x, y, z }.
 * point
 *     Point to look at { x, y, z }.
 * distance
 *     Distance from the point, kept between the given limits.
 * limits
 *     { min, max } distance bounds.
 *
 * Returns
 * -------
 * goal
 *     { camera, target } plain points.
 */
export function flyGoal(camera, target, point, distance = 12, { min = 4, max = 60 } = {}) {
  let dx = camera.x - target.x;
  let dy = camera.y - target.y;
  let dz = camera.z - target.z;
  let len = Math.hypot(dx, dy, dz);
  if (!(len > 1e-6)) {
    dx = 0;
    dy = 0.6;
    dz = 0.8;
    len = 1;
  }
  const d = Math.min(max, Math.max(min, distance));
  return {
    camera: { x: point.x + (dx / len) * d, y: point.y + (dy / len) * d, z: point.z + (dz / len) * d },
    target: { x: point.x, y: point.y, z: point.z },
  };
}

/**
 * Camera goal that slides the view sideways over a point, keeping the
 * current distance, angle and height.
 *
 * Parameters
 * ----------
 * camera
 *     Current camera position { x, y, z }.
 * target
 *     Current orbit target { x, y, z }.
 * point
 *     Point to bring into view { x, y, z }.
 *
 * Returns
 * -------
 * goal
 *     { camera, target } plain points.
 */
export function panGoal(camera, target, point) {
  const dx = point.x - target.x;
  const dz = point.z - target.z;
  return {
    camera: { x: camera.x + dx, y: camera.y, z: camera.z + dz },
    target: { x: target.x + dx, y: target.y, z: target.z + dz },
  };
}

/**
 * Whether a projected point sits well inside the view.
 *
 * Parameters
 * ----------
 * ndc
 *     { x, y, z } in normalised device coordinates (Vector3.project).
 * margin
 *     Share of the half view kept clear at the edges.
 *
 * Returns
 * -------
 * inView
 *     True when in front of the camera and inside the margin.
 */
export function inView(ndc, margin = 0.15) {
  if (!ndc || !(ndc.z < 1) || !(ndc.z > -1)) return false;
  const edge = 1 - margin;
  return Math.abs(ndc.x) <= edge && Math.abs(ndc.y) <= edge;
}

/**
 * Smooth ease-in-out over 0..1.
 *
 * Parameters
 * ----------
 * t
 *     Progress.
 *
 * Returns
 * -------
 * eased
 *     Eased progress clamped to 0..1.
 */
export function easeInOut(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * Linear blend of two plain points.
 *
 * Parameters
 * ----------
 * a
 *     Start point.
 * b
 *     End point.
 * k
 *     Blend 0..1.
 *
 * Returns
 * -------
 * point
 *     Blended { x, y, z }.
 */
export function mixPoint(a, b, k) {
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
}

/**
 * Whether a pointer press and release count as a click, not a drag.
 *
 * Parameters
 * ----------
 * down
 *     { x, y, time } at press.
 * up
 *     { x, y, time } at release.
 *
 * Returns
 * -------
 * click
 *     True for a short press that barely moved.
 */
export function isClick(down, up) {
  if (!down || !up) return false;
  return Math.hypot(up.x - down.x, up.y - down.y) <= CLICK_MOVE_PX && up.time - down.time <= CLICK_MS;
}

/**
 * Whether a key event should be left to the page (typing, menus, panels).
 *
 * Parameters
 * ----------
 * event
 *     KeyboardEvent.
 *
 * Returns
 * -------
 * ignore
 *     True when the world should not react.
 */
export function ignoreKey(event) {
  if (!event || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return true;
  const t = event.target;
  if (!t || typeof t.closest !== "function") return false;
  if (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || "")) return true;
  // A focused button or link keeps Enter and Space for itself.
  if (/^(BUTTON|A)$/.test(t.tagName || "") && (event.key === "Enter" || event.key === " ")) return true;
  return Boolean(t.closest('[role="dialog"], .drawer, .reading-panel, .hud-menu'));
}


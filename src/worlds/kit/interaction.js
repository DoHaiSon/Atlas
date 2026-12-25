/**
 * Shared picking for every world: hover, click, keyboard and camera moves.
 *
 * A click, tap or key on the scene only selects; the camera slides over only
 * when the item is off screen. Opening an item from elsewhere (search, map,
 * share links) flies there.
 *
 * A world opts in by exporting pickables() (see contract.js). The plain logic
 * lives in interaction-model.js; this file wires it to the canvas and camera.
 */
import * as THREE from "three";
import {
  FLY_SECONDS,
  createSelectionModel,
  easeInOut,
  flyGoal,
  ignoreKey,
  inView,
  isClick,
  mixPoint,
  panGoal,
} from "./interaction-model.js";

export { FLY_SECONDS, createSelectionModel, easeInOut, flyGoal, ignoreKey, inView, isClick, mixPoint, panGoal };

/**
 * Wire picking, the tooltip hooks and fly-to into the shared renderer.
 *
 * Parameters
 * ----------
 * renderer
 *     SharedRenderer (camera, controls, renderer.domElement, addFrameHook).
 * options
 *     { getWorld, onHover(item, screen), onSelect(item), onClose(), doc }.
 *
 * Returns
 * -------
 * interaction
 *     { refresh, select, flyTo, close, model, dispose }.
 */
export function createInteraction(renderer, { getWorld, onHover, onSelect, onClose, doc = globalThis.document } = {}) {
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const tmp = new THREE.Vector3();
  const tmpMatrix = new THREE.Matrix4();
  let items = [];
  let down = null;
  let flight = null;
  let pointerScreen = null;
  let domOff = [];

  const world = () => (typeof getWorld === "function" ? getWorld() : null);

  /** Re-read the world's pickables (after mount or remount). */
  function refresh() {
    const mod = world();
    let list = [];
    if (typeof mod?.pickables === "function") {
      try {
        list = mod.pickables() || [];
      } catch {
        list = [];
      }
    }
    items = list.filter((p) => p && p.id && p.object3D);
    model.state.focusIndex = -1;
    model.state.hoverId = null;
    bindElements();
  }

  /**
   * Make DOM labels (CSS2D) of pickables clickable, since rays miss them.
   */
  function bindElements() {
    for (const off of domOff) off();
    domOff = [];
    for (const item of items) {
      const node = item.element;
      if (!node || typeof node.addEventListener !== "function") continue;
      node.style.pointerEvents = "auto";
      node.style.cursor = "pointer";
      const onClick = (e) => {
        e.stopPropagation();
        model.select(item.id, { local: true });
      };
      const onEnter = (e) => {
        pointerScreen = { x: e.clientX, y: e.clientY };
        model.hover(item.id);
      };
      const onLeave = () => model.hover(null);
      node.addEventListener("click", onClick);
      node.addEventListener("pointerenter", onEnter);
      node.addEventListener("pointerleave", onLeave);
      domOff.push(() => {
        node.removeEventListener("click", onClick);
        node.removeEventListener("pointerenter", onEnter);
        node.removeEventListener("pointerleave", onLeave);
      });
    }
  }

  /**
   * World position of one pickable.
   *
   * Parameters
   * ----------
   * item
   *     Pickable record.
   *
   * Returns
   * -------
   * point
   *     THREE.Vector3 (shared temporary).
   */
  function positionOf(item) {
    if (item.position) return tmp.set(item.position.x, item.position.y, item.position.z);
    const obj = item.object3D;
    if (obj.isInstancedMesh && Number.isInteger(item.instanceId)) {
      obj.getMatrixAt(item.instanceId, tmpMatrix);
      tmp.setFromMatrixPosition(tmpMatrix);
      return tmp.applyMatrix4(obj.matrixWorld);
    }
    return obj.getWorldPosition(tmp);
  }

  /**
   * Screen point (CSS pixels in the canvas) of one pickable.
   *
   * Parameters
   * ----------
   * item
   *     Pickable record.
   *
   * Returns
   * -------
   * screen
   *     { x, y } or null when behind the camera.
   */
  function screenOf(item) {
    const canvas = renderer?.renderer?.domElement;
    if (!canvas || !renderer.camera) return null;
    const p = positionOf(item).clone().project(renderer.camera);
    if (p.z > 1) return null;
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  const model = createSelectionModel({
    getItems: () => items,
    onHover: (item, info) => {
      try {
        world()?.onHover?.(item ? item.id : null);
      } catch {
        // A world hover error must not break the page
      }
      if (item && info?.fromKeyboard) reveal(item);
      onHover?.(item, item && info?.fromKeyboard ? screenOf(item) : pointerScreen);
    },
    onSelect: (item, info) => {
      try {
        world()?.onSelect?.(item.id);
      } catch {
        // Keep the card even if the world fails to react
      }
      if (info?.local) reveal(item);
      else flyTo(positionOf(item).clone(), item.distance);
      onSelect?.(item);
    },
    onClose: () => onClose?.(),
  });

  /**
   * Item under a pointer event.
   *
   * Parameters
   * ----------
   * event
   *     PointerEvent on the canvas.
   *
   * Returns
   * -------
   * item
   *     Pickable record or null.
   */
  function pick(event) {
    if (items.length === 0 || !renderer?.camera) return null;
    const canvas = renderer.renderer?.domElement;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(pointer, renderer.camera);
    const objects = [...new Set(items.map((p) => p.object3D))];
    for (const hit of raycaster.intersectObjects(objects, true)) {
      for (let o = hit.object; o; o = o.parent) {
        const found = items.find((p) => p.object3D === o
          && (!Number.isInteger(p.instanceId) || (o === hit.object && p.instanceId === hit.instanceId)));
        if (found) return found;
      }
    }
    return null;
  }

  /**
   * Fly the camera to look at a point; a jump under reduced motion.
   *
   * Parameters
   * ----------
   * point
   *     THREE.Vector3 to look at.
   * distance
   *     Optional camera distance.
   */
  function flyTo(point, distance) {
    const controls = renderer?.controls;
    const camera = renderer?.camera;
    if (!controls || !camera || !point) return;
    const limits = { min: controls.minDistance ?? 4, max: Math.min(60, controls.maxDistance ?? 60) };
    moveTo(flyGoal(camera.position, controls.target, point, distance ?? 12, limits));
  }

  /**
   * Slide the view over an item only when it is off screen, keeping the
   * distance: picking on the scene never zooms.
   *
   * Parameters
   * ----------
   * item
   *     Pickable record.
   */
  function reveal(item) {
    const controls = renderer?.controls;
    const camera = renderer?.camera;
    if (!controls || !camera) return;
    const point = positionOf(item).clone();
    if (inView(point.clone().project(camera))) return;
    moveTo(panGoal(camera.position, controls.target, point));
  }

  /**
   * Move the camera and target to a goal; a jump under reduced motion.
   *
   * Parameters
   * ----------
   * goal
   *     { camera, target } plain points.
   */
  function moveTo(goal) {
    const controls = renderer.controls;
    const camera = renderer.camera;
    if (renderer.reducedMotion) {
      camera.position.set(goal.camera.x, goal.camera.y, goal.camera.z);
      controls.target.set(goal.target.x, goal.target.y, goal.target.z);
      renderer.needsRender = true;
      return;
    }
    stopFlight();
    const from = { camera: camera.position.clone(), target: controls.target.clone() };
    let t = 0;
    const remove = renderer.addFrameHook((dt) => {
      t += dt / FLY_SECONDS;
      const k = easeInOut(t);
      const c = mixPoint(from.camera, goal.camera, k);
      const g = mixPoint(from.target, goal.target, k);
      camera.position.set(c.x, c.y, c.z);
      controls.target.set(g.x, g.y, g.z);
      if (t >= 1) stopFlight();
    });
    flight = { remove };
  }

  /** Stop a running camera flight. */
  function stopFlight() {
    flight?.remove();
    flight = null;
  }

  const canvas = renderer?.renderer?.domElement || null;
  const onPointerDown = (e) => {
    stopFlight();
    down = { x: e.clientX, y: e.clientY, time: e.timeStamp || Date.now() };
  };
  const onPointerUp = (e) => {
    const up = { x: e.clientX, y: e.clientY, time: e.timeStamp || Date.now() };
    const wasClick = isClick(down, up);
    down = null;
    if (!wasClick) return;
    const item = pick(e);
    if (item) model.select(item.id, { local: true });
  };
  const onPointerMove = (e) => {
    if (e.buttons || items.length === 0) return;
    const item = pick(e);
    pointerScreen = { x: e.clientX, y: e.clientY };
    const same = item && item.id === model.state.hoverId;
    model.hover(item ? item.id : null);
    // Same item: only move the tooltip with the pointer.
    if (same) onHover?.(item, pointerScreen);
    if (canvas) canvas.style.cursor = item ? "pointer" : "";
  };
  const onPointerLeave = () => model.hover(null);
  const onKeyDown = (e) => {
    if (ignoreKey(e)) return;
    if (e.key !== "Escape" && items.length === 0) return;
    if (model.handleKey(e.key)) e.preventDefault();
  };

  canvas?.addEventListener("pointerdown", onPointerDown);
  canvas?.addEventListener("pointerup", onPointerUp);
  canvas?.addEventListener("pointermove", onPointerMove);
  canvas?.addEventListener("pointerleave", onPointerLeave);
  doc?.addEventListener?.("keydown", onKeyDown);

  /**
   * Open an item by id from outside (share links, lists).
   *
   * Parameters
   * ----------
   * id
   *     Pickable id.
   *
   * Returns
   * -------
   * opened
   *     True when the world had that item.
   */
  function select(id) {
    return model.select(id);
  }

  /** Remove listeners and stop any flight. */
  function dispose() {
    stopFlight();
    canvas?.removeEventListener("pointerdown", onPointerDown);
    canvas?.removeEventListener("pointerup", onPointerUp);
    canvas?.removeEventListener("pointermove", onPointerMove);
    canvas?.removeEventListener("pointerleave", onPointerLeave);
    doc?.removeEventListener?.("keydown", onKeyDown);
    for (const off of domOff) off();
    domOff = [];
    items = [];
  }

  return { refresh, select, flyTo, close: () => model.close(), model, dispose, screenOf: (id) => {
    const item = items.find((p) => p.id === id);
    return item ? screenOf(item) : null;
  } };
}

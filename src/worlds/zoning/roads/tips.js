/**
 * Hover (or tap) a road or bridge between districts to see why it is there.
 */
import * as THREE from "three";
import { t } from "../../../i18n/index.js";
import { linkReasonLines } from "./links.js";
import { bridgeDeckY } from "./route.js";

/**
 * Road or bridge under a ground point.
 *
 * Parameters
 * ----------
 * x, z
 *     Ground point.
 * roads
 *     Road segments { startX, startZ, dirX, dirZ, nx, nz, length, width }.
 *
 * Returns
 * -------
 * index
 *     Index of the closest road containing the point, or -1.
 */
export function roadAt(x, z, roads) {
  let best = -1;
  let bestPerp = Infinity;
  (roads ?? []).forEach((r, i) => {
    const rx = x - r.startX;
    const rz = z - r.startZ;
    const along = rx * r.dirX + rz * r.dirZ;
    if (along < -0.3 || along > r.length + 0.3) return;
    const perp = Math.abs(rx * r.nx + rz * r.nz);
    const half = (r.width ?? r.deckWidth ?? 2) * 0.5 + 0.15;
    if (perp <= half && perp < bestPerp) {
      best = i;
      bestPerp = perp;
    }
  });
  return best;
}

/**
 * Where a ray meets a bridge deck.
 *
 * Parameters
 * ----------
 * origin, dir
 *     Ray { x, y, z } (dir need not be unit length).
 * br
 *     Bridge span.
 *
 * Returns
 * -------
 * distance
 *     Ray parameter of the hit, or null.
 */
export function bridgeHit(origin, dir, br) {
  const denom = dir.x * br.nx + dir.z * br.nz;
  if (Math.abs(denom) < 1e-6) return null;
  const s = ((br.startX - origin.x) * br.nx + (br.startZ - origin.z) * br.nz) / denom;
  if (s <= 0) return null;
  const px = origin.x + dir.x * s;
  const py = origin.y + dir.y * s;
  const pz = origin.z + dir.z * s;
  const along = ((px - br.startX) * br.dirX + (pz - br.startZ) * br.dirZ) / br.length;
  if (along < 0 || along > 1) return null;
  const y = bridgeDeckY(br, along);
  return py <= y + 0.35 && py >= y - 0.3 ? s : null;
}

/**
 * Wire the road tooltip to the canvas.
 *
 * Parameters
 * ----------
 * options
 *     { renderer, roads, bridges, links (Map key -> link), nameOf(id), isShown(route),
 *       occluders() -> Object3D[] that hide roads (buildings) }.
 *
 * Returns
 * -------
 * tips
 *     { dispose() }.
 */
export function createRoadTips({ renderer, roads, bridges, links, nameOf, isShown, occluders }) {
  const canvas = renderer?.renderer?.domElement;
  const doc = canvas?.ownerDocument;
  if (!canvas || !doc || (!roads?.length && !bridges?.length)) return { dispose() {} };

  const tip = doc.createElement("div");
  tip.className = "hover-tip glass road-tip";
  tip.setAttribute("role", "tooltip");
  tip.style.display = "none";
  const title = doc.createElement("strong");
  title.className = "hover-tip-title";
  const body = doc.createElement("span");
  body.className = "hover-tip-line";
  body.style.whiteSpace = "pre-line";
  tip.append(title, body);
  doc.body.appendChild(tip);

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.07);
  const hit = new THREE.Vector3();
  let down = null;
  let hideTimer = null;

  const hide = () => {
    tip.style.display = "none";
  };

  const pick = (e) => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, renderer.camera);
    const { origin, direction } = raycaster.ray;
    let found = null;
    let dist = Infinity;
    (bridges ?? []).forEach((br) => {
      if (isShown && !isShown(br)) return;
      const s = bridgeHit(origin, direction, br);
      if (s !== null && s < dist) {
        dist = s;
        found = br;
      }
    });
    if (!found && raycaster.ray.intersectPlane(plane, hit)) {
      const i = roadAt(hit.x, hit.z, roads);
      if (i >= 0 && (!isShown || isShown(roads[i]))) {
        found = roads[i];
        dist = origin.distanceTo(hit);
      }
    }
    if (!found) return null;
    const blockers = occluders?.() ?? [];
    if (blockers.length) {
      const hits = raycaster.intersectObjects(blockers, false);
      if (hits.length && hits[0].distance < dist) return null;
    }
    return found;
  };

  const show = (route, e) => {
    const link = route.linkKey ? links.get(route.linkKey) : null;
    title.textContent = route.stub ? nameOf(route.fromId) : `${nameOf(route.fromId)} ↔ ${nameOf(route.toId)}`;
    body.textContent = linkReasonLines(link, t).join("\n");
    tip.style.display = "grid";
    const w = globalThis.innerWidth || 1024;
    const x = Math.min(Math.max(8, e.clientX + 14), Math.max(8, w - 280));
    const y = Math.max(8, e.clientY - 12);
    tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) translateY(-100%)`;
  };

  const onMove = (e) => {
    if (e.buttons || e.pointerType === "touch") return;
    const route = pick(e);
    if (route) show(route, e);
    else hide();
  };
  const onDown = (e) => {
    down = { x: e.clientX, y: e.clientY };
    if (e.pointerType === "touch") hide();
  };
  const onUp = (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    down = null;
    const route = pick(e);
    if (!route) return;
    show(route, e);
    clearTimeout(hideTimer);
    if (e.pointerType === "touch") hideTimer = setTimeout(hide, 3500);
  };

  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointerleave", hide);

  return {
    dispose() {
      clearTimeout(hideTimer);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", hide);
      tip.remove();
    },
  };
}

/**
 * Minimap: a small top-down map of the city in a corner of the screen.
 *
 * It shows each area as a coloured block, a dot per repo and where the camera
 * looks. Click a dot to open that repo, click anywhere else to fly there. The
 * map is turned so that the city's starting view points up.
 *
 * The maths (bounds, world to map and back, area blocks, hit testing) are plain
 * functions with unit tests. ``Minimap`` wires them to a canvas.
 */
import { bind } from "../i18n/index.js";
import "./minimap.css";

/** Map turn in radians: the iso camera looks along (-x, -z), which points up. */
export const MAP_ROTATION = Math.PI / 4;

/** Area colours, in the order areas are listed. */
export const AREA_COLORS = Object.freeze([
  "#0ea5e9", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#14b8a6", "#ec4899", "#84cc16",
]);

/** World units added around an area's repos to draw its block. */
const AREA_MARGIN = 2.2;
/** Largest distance in CSS pixels from a dot that still counts as a hit. */
const HIT_PX = 8;
const COLLAPSED_KEY = "atlas.minimap.closed";

/**
 * Turn a world point into the map's rotated frame.
 *
 * Parameters
 * ----------
 * x, z
 *     World ground coordinates.
 * rotation
 *     Map turn in radians.
 *
 * Returns
 * -------
 * point
 *     { u, v } where v grows downward on the map.
 */
export function rotatePoint(x, z, rotation = MAP_ROTATION) {
  const c = Math.cos(rotation);
  const s = Math.sin(rotation);
  return { u: x * c - z * s, v: x * s + z * c };
}

/**
 * Square bounds that hold every point, with padding, in the rotated frame.
 *
 * Parameters
 * ----------
 * points
 *     [{ x, z }] world points.
 * pad
 *     World units added on every side.
 * rotation
 *     Map turn in radians.
 *
 * Returns
 * -------
 * bounds
 *     { cu, cv, span, rotation }: centre and side length, or null when empty.
 */
export function mapBounds(points, pad = 4, rotation = MAP_ROTATION) {
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of points) {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.z)) continue;
    const { u, v } = rotatePoint(p.x, p.z, rotation);
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  if (minU === Infinity) return null;
  const span = Math.max(maxU - minU, maxV - minV, 1) + pad * 2;
  return { cu: (minU + maxU) / 2, cv: (minV + maxV) / 2, span, rotation };
}

/**
 * World point to map pixels.
 *
 * Parameters
 * ----------
 * x, z
 *     World ground coordinates.
 * bounds
 *     mapBounds() result.
 * size
 *     Map side in CSS pixels.
 *
 * Returns
 * -------
 * point
 *     { px, py } in CSS pixels from the map's top-left corner.
 */
export function worldToMap(x, z, bounds, size) {
  const { u, v } = rotatePoint(x, z, bounds.rotation);
  const k = size / bounds.span;
  return { px: (u - bounds.cu) * k + size / 2, py: (v - bounds.cv) * k + size / 2 };
}

/**
 * Map pixels back to a world point (inverse of worldToMap).
 *
 * Parameters
 * ----------
 * px, py
 *     CSS pixels from the map's top-left corner.
 * bounds
 *     mapBounds() result.
 * size
 *     Map side in CSS pixels.
 *
 * Returns
 * -------
 * point
 *     { x, z } world ground coordinates.
 */
export function mapToWorld(px, py, bounds, size) {
  const k = bounds.span / size;
  const u = (px - size / 2) * k + bounds.cu;
  const v = (py - size / 2) * k + bounds.cv;
  const back = rotatePoint(u, v, -bounds.rotation);
  return { x: back.u, z: back.v };
}

/**
 * Keep a map point inside the map, for a camera that has walked off the city.
 *
 * Parameters
 * ----------
 * px, py
 *     Map point in CSS pixels.
 * size
 *     Map side in CSS pixels.
 * inset
 *     Distance kept from the edge.
 *
 * Returns
 * -------
 * point
 *     { px, py, outside } where outside is true when the point was moved.
 */
export function clampToMap(px, py, size, inset = 6) {
  const cx = Math.min(size - inset, Math.max(inset, px));
  const cy = Math.min(size - inset, Math.max(inset, py));
  return { px: cx, py: cy, outside: cx !== px || cy !== py };
}

/**
 * Split points into groups whose members are within ``gap`` of another member.
 *
 * Parameters
 * ----------
 * points
 *     [{ x, z }].
 * gap
 *     Largest world distance that still joins two points.
 *
 * Returns
 * -------
 * groups
 *     Arrays of points.
 */
export function nearGroups(points, gap) {
  const left = [...points];
  const groups = [];
  while (left.length) {
    const group = [left.pop()];
    for (let i = 0; i < group.length; i += 1) {
      for (let j = left.length - 1; j >= 0; j -= 1) {
        if (Math.hypot(left[j].x - group[i].x, left[j].z - group[i].z) <= gap) group.push(left.splice(j, 1)[0]);
      }
    }
    groups.push(group);
  }
  return groups;
}

/**
 * Blocks for each area around its repos. An area whose repos stand apart (a
 * fork in the suburb) gets one block per group, so blocks never span empty land.
 *
 * Parameters
 * ----------
 * repos
 *     [{ id, x, z }] repo positions.
 * areas
 *     [{ id, name }] in display order.
 * areaOf
 *     Function repo id -> area id.
 * margin
 *     World units added around the repos.
 * gap
 *     Distance that splits an area's repos into separate blocks.
 *
 * Returns
 * -------
 * blocks
 *     [{ id, name, color, minX, maxX, minZ, maxZ, x, z }] for areas with repos.
 */
export function areaBlocks(repos, areas, areaOf, margin = AREA_MARGIN, gap = 6) {
  const byArea = new Map();
  for (const r of repos) {
    const id = areaOf(r.id);
    if (!id) continue;
    if (!byArea.has(id)) byArea.set(id, []);
    byArea.get(id).push(r);
  }
  const out = [];
  areas.forEach((area, i) => {
    const members = byArea.get(area.id);
    if (!members) return;
    for (const group of nearGroups(members, gap)) {
      const xs = group.map((r) => r.x);
      const zs = group.map((r) => r.z);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minZ = Math.min(...zs);
      const maxZ = Math.max(...zs);
      out.push({
        id: area.id,
        name: area.name,
        color: AREA_COLORS[i % AREA_COLORS.length],
        minX: minX - margin,
        maxX: maxX + margin,
        minZ: minZ - margin,
        maxZ: maxZ + margin,
        x: (minX + maxX) / 2,
        z: (minZ + maxZ) / 2,
      });
    }
  });
  return out;
}

/**
 * Nearest repo dot under a map point.
 *
 * Parameters
 * ----------
 * px, py
 *     Map point in CSS pixels.
 * dots
 *     [{ id, px, py }] dots in map pixels.
 * radius
 *     Largest distance that counts.
 *
 * Returns
 * -------
 * id
 *     Repo id or null.
 */
export function hitDot(px, py, dots, radius = HIT_PX) {
  let best = null;
  let bestD = radius * radius;
  for (const d of dots) {
    const dd = (d.px - px) ** 2 + (d.py - py) ** 2;
    if (dd <= bestD) {
      bestD = dd;
      best = d.id;
    }
  }
  return best;
}

/**
 * Area block holding a world point.
 *
 * Parameters
 * ----------
 * point
 *     { x, z } world point.
 * blocks
 *     areaBlocks() result.
 *
 * Returns
 * -------
 * block
 *     The block, or null.
 */
export function blockAt(point, blocks) {
  return blocks.find((b) => point.x >= b.minX && point.x <= b.maxX && point.z >= b.minZ && point.z <= b.maxZ) ?? null;
}

/**
 * Ground heading of the view, as a map angle.
 *
 * Parameters
 * ----------
 * camera, target
 *     { x, z } camera position and the point it looks at.
 * rotation
 *     Map turn in radians.
 *
 * Returns
 * -------
 * angle
 *     Radians for canvas drawing (0 = right, pi/2 = down), or null when looking straight down.
 */
export function viewAngle(camera, target, rotation = MAP_ROTATION) {
  const dx = target.x - camera.x;
  const dz = target.z - camera.z;
  if (Math.hypot(dx, dz) < 1e-6) return null;
  const { u, v } = rotatePoint(dx, dz, rotation);
  return Math.atan2(v, u);
}

/**
 * Minimap widget on a canvas.
 *
 * Parameters
 * ----------
 * host
 *     Element to draw into.
 * options
 *     { getView: () => { camera, target, fov, aspect } | null,
 *       onPickRepo: (id) => void, onFlyTo: ({ x, z }) => void,
 *       onToggle: (open) => void, size, storage }.
 *
 * Returns
 * -------
 * controller
 *     { setData, setSelected, setOpen, isOpen, redraw, dispose, element }.
 */
export function Minimap(host, options = {}) {
  const { getView, onPickRepo, onFlyTo, onToggle } = options;
  const size = options.size ?? 176;
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const storage = options.storage ?? null;

  const canvas = doc.createElement("canvas");
  canvas.className = "minimap-canvas";
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.setAttribute("role", "img");
  bind(canvas, "map.label", {}, "aria-label");
  host.appendChild(canvas);

  const ctx2d = canvas.getContext?.("2d") ?? null;
  let data = { repos: [], blocks: [], bounds: null };
  let dots = [];
  let selected = null;
  let open = false;
  let raf = 0;
  let lastKey = "";

  /**
   * Replace the map content.
   *
   * Parameters
   * ----------
   * repos
   *     [{ id, x, z }].
   * blocks
   *     areaBlocks() result.
   */
  function setData(repos, blocks) {
    const corners = [];
    for (const b of blocks) {
      corners.push({ x: b.minX, z: b.minZ }, { x: b.maxX, z: b.minZ }, { x: b.minX, z: b.maxZ }, { x: b.maxX, z: b.maxZ });
    }
    data = { repos, blocks, bounds: mapBounds([...repos, ...corners], 3) };
    lastKey = "";
    redraw();
  }

  function setSelected(id) {
    selected = id || null;
    lastKey = "";
    redraw();
  }

  /** Draw if the view or data changed since the last frame. */
  function redraw() {
    if (!open || !ctx2d || !data.bounds) return;
    const view = getView?.() ?? null;
    const key = view
      ? `${view.camera.x.toFixed(2)},${view.camera.z.toFixed(2)},${view.target.x.toFixed(2)},${view.target.z.toFixed(2)}`
      : "none";
    if (key === lastKey) return;
    lastKey = key;
    const dpr = Math.min(2, win?.devicePixelRatio || 1);
    if (canvas.width !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
    }
    const g = ctx2d;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size, size);
    const css = win?.getComputedStyle?.(host);
    const ink = css?.getPropertyValue("--text")?.trim() || "#0f172a";
    const accent = css?.getPropertyValue("--accent")?.trim() || "#2563eb";
    const b = data.bounds;

    for (const block of data.blocks) {
      const pts = [
        worldToMap(block.minX, block.minZ, b, size),
        worldToMap(block.maxX, block.minZ, b, size),
        worldToMap(block.maxX, block.maxZ, b, size),
        worldToMap(block.minX, block.maxZ, b, size),
      ];
      g.beginPath();
      g.moveTo(pts[0].px, pts[0].py);
      for (const p of pts.slice(1)) g.lineTo(p.px, p.py);
      g.closePath();
      g.globalAlpha = 0.28;
      g.fillStyle = block.color;
      g.fill();
      g.globalAlpha = 0.9;
      g.strokeStyle = block.color;
      g.lineWidth = 1.2;
      g.stroke();
    }

    dots = [];
    g.globalAlpha = 1;
    for (const r of data.repos) {
      const p = worldToMap(r.x, r.z, b, size);
      dots.push({ id: r.id, px: p.px, py: p.py });
      g.beginPath();
      g.arc(p.px, p.py, r.id === selected ? 3.6 : 2.1, 0, Math.PI * 2);
      g.fillStyle = r.id === selected ? accent : ink;
      g.fill();
      if (r.id === selected) {
        g.lineWidth = 1.5;
        g.strokeStyle = accent;
        g.beginPath();
        g.arc(p.px, p.py, 6.5, 0, Math.PI * 2);
        g.stroke();
      }
    }

    if (view) {
      const raw = worldToMap(view.target.x, view.target.z, b, size);
      const p = clampToMap(raw.px, raw.py, size);
      const angle = viewAngle(view.camera, view.target, b.rotation);
      const half = Math.min(1.2, Math.max(0.3, Math.atan(Math.tan(((view.fov ?? 45) * Math.PI) / 360) * (view.aspect ?? 1))));
      if (angle !== null) {
        const reach = 26;
        const grad = g.createRadialGradient?.(p.px, p.py, 0, p.px, p.py, reach);
        if (grad) {
          grad.addColorStop(0, accent);
          grad.addColorStop(1, "transparent");
        }
        g.globalAlpha = 0.7;
        g.fillStyle = grad ?? accent;
        g.beginPath();
        g.moveTo(p.px, p.py);
        g.arc(p.px, p.py, reach, angle - half, angle + half);
        g.closePath();
        g.fill();
      }
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(p.px, p.py, 4, 0, Math.PI * 2);
      g.fillStyle = p.outside ? "transparent" : accent;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = p.outside ? accent : "#ffffff";
      g.stroke();
    }
  }

  function loop() {
    raf = 0;
    if (!open) return;
    if (doc.visibilityState !== "hidden") redraw();
    raf = win?.requestAnimationFrame?.(loop) ?? 0;
  }

  /**
   * Show or hide the map.
   *
   * Parameters
   * ----------
   * next
   *     True to show.
   * remember
   *     Save the choice for the next visit.
   */
  function setOpen(next, remember = false) {
    open = Boolean(next);
    canvas.hidden = !open;
    if (remember) {
      try {
        storage?.setItem(COLLAPSED_KEY, open ? "0" : "1");
      } catch {
        // Storage may be blocked
      }
    }
    lastKey = "";
    if (open && !raf) raf = win?.requestAnimationFrame?.(loop) ?? 0;
    onToggle?.(open);
  }

  /** Saved choice: true open, false closed, null none. */
  function savedOpen() {
    try {
      const v = storage?.getItem(COLLAPSED_KEY);
      return v === null || v === undefined ? null : v !== "1";
    } catch {
      return null;
    }
  }

  const localPoint = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { px: ((e.clientX - rect.left) / rect.width) * size, py: ((e.clientY - rect.top) / rect.height) * size };
  };
  const onClick = (e) => {
    if (!data.bounds) return;
    const { px, py } = localPoint(e);
    const id = hitDot(px, py, dots);
    if (id) onPickRepo?.(id);
    else onFlyTo?.(mapToWorld(px, py, data.bounds, size));
  };
  const onMove = (e) => {
    if (!data.bounds) return;
    const { px, py } = localPoint(e);
    const id = hitDot(px, py, dots);
    canvas.style.cursor = id ? "pointer" : "crosshair";
    // The name under the pointer shows as a tooltip: the repo, else its area.
    const name = id || blockAt(mapToWorld(px, py, data.bounds, size), data.blocks)?.name || "";
    if (canvas.title !== name) canvas.title = name;
  };
  canvas.addEventListener("click", onClick);
  canvas.addEventListener("pointermove", onMove);

  function dispose() {
    open = false;
    if (raf) win?.cancelAnimationFrame?.(raf);
    raf = 0;
    canvas.removeEventListener("click", onClick);
    canvas.removeEventListener("pointermove", onMove);
    canvas.remove();
  }

  return { setData, setSelected, setOpen, isOpen: () => open, savedOpen, redraw, dispose, element: canvas };
}

/**
 * Corner dock with the search box, a map button and the minimap.
 *
 * Parameters
 * ----------
 * root
 *     Overlay element to add the dock to.
 * options
 *     Minimap options plus { SearchBox, searchOptions, phone } where phone is a
 *     boolean or a MediaQueryList for narrow screens.
 *
 * Returns
 * -------
 * dock
 *     { map, search, element, dispose }.
 */
export function createMapDock(root, options = {}) {
  const doc = root.ownerDocument;
  const dock = doc.createElement("div");
  dock.className = "map-dock glass";
  const bar = doc.createElement("div");
  bar.className = "map-dock-bar";
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "map-dock-toggle";
  toggle.setAttribute("aria-controls", "map-dock-body");
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("aria-hidden", "true");
  const use = doc.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", "#i-compass");
  svg.appendChild(use);
  toggle.appendChild(svg);
  bar.appendChild(toggle);
  const body = doc.createElement("div");
  body.className = "map-dock-body";
  body.id = "map-dock-body";
  dock.append(bar, body);
  root.appendChild(dock);

  const query = typeof options.phone === "object" && options.phone ? options.phone : null;
  const isPhone = () => (query ? Boolean(query.matches) : Boolean(options.phone));

  // On phones the dock closes after a pick so the view and the card are free.
  let map = null;
  const thenClose = (fn) => (...args) => {
    if (isPhone()) map?.setOpen(false);
    return fn?.(...args);
  };
  const searchOptions = { ...(options.searchOptions ?? {}) };
  searchOptions.onPick = thenClose(searchOptions.onPick);
  const search = options.SearchBox ? options.SearchBox(bar, searchOptions) : null;
  map = Minimap(body, {
    ...options,
    onPickRepo: thenClose(options.onPickRepo),
    onFlyTo: thenClose(options.onFlyTo),
    onToggle: (open) => {
      dock.dataset.open = open ? "true" : "false";
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      bind(toggle, open ? "map.hide" : "map.show", {}, "aria-label");
      bind(toggle, open ? "map.hide" : "map.show", {}, "title");
    },
  });
  map.setOpen(map.savedOpen() ?? !isPhone());
  // Until the visitor picks, the map follows the screen width (rotation, resize).
  const onWidth = () => {
    if (map.savedOpen() === null) map.setOpen(!isPhone());
  };
  query?.addEventListener?.("change", onWidth);

  toggle.addEventListener("click", () => {
    map.setOpen(!map.isOpen(), true);
  });
  // "/" on a phone with the dock closed opens it first.
  dock.addEventListener("map-search-focus", () => {
    if (!map.isOpen() && isPhone()) map.setOpen(true);
  });

  function dispose() {
    query?.removeEventListener?.("change", onWidth);
    search?.dispose();
    map.dispose();
    dock.remove();
  }
  return { map, search, element: dock, dispose };
}

/**
 * Ground positions of the world's pickable repos.
 *
 * Parameters
 * ----------
 * items
 *     The world's pickables(): [{ id, kind, object3D, position? }].
 *
 * Returns
 * -------
 * repos
 *     [{ id, x, z }].
 */
export function reposFromPickables(items) {
  const out = [];
  for (const item of items ?? []) {
    if (item?.kind !== "repo" || !item.id) continue;
    if (item.position) {
      out.push({ id: item.id, x: item.position.x, z: item.position.z });
      continue;
    }
    const obj = item.object3D;
    obj?.updateWorldMatrix?.(true, false);
    const e = obj?.matrixWorld?.elements;
    if (!e) continue;
    out.push({ id: item.id, x: e[12], z: e[14] });
  }
  return out;
}

/**
 * Area id of each repo from the areas answer.
 *
 * Parameters
 * ----------
 * areas
 *     [{ id, repos }].
 *
 * Returns
 * -------
 * areaOf
 *     Function repo name -> area id or null.
 */
export function areaLookup(areas) {
  const m = new Map();
  for (const a of areas ?? []) for (const r of a.repos ?? []) m.set(r, a.id);
  return (repo) => m.get(repo) ?? null;
}

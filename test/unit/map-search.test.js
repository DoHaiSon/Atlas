// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import en from "../../src/i18n/en.js";
import viDict from "../../src/i18n/vi.js";
import { LEGEND_ITEMS, renderLegend } from "../../src/ui/legend.js";
import {
  MAP_ROTATION,
  areaBlocks,
  areaLookup,
  blockAt,
  clampToMap,
  createMapDock,
  hitDot,
  mapBounds,
  mapToWorld,
  reposFromPickables,
  rotatePoint,
  viewAngle,
  worldToMap,
} from "../../src/ui/minimap.js";
import { SearchBox, matchRank, normalize, searchItems, searchList } from "../../src/ui/search.js";
import { OverlayController } from "../../src/ui/overlay.js";

// jsdom has no 2D canvas; the map draws nothing here.
HTMLCanvasElement.prototype.getContext = () => null;

afterEach(() => {
  document.body.replaceChildren();
  localStorage.clear();
});

describe("search matching", () => {
  it("folds case and Vietnamese accents", () => {
    expect(normalize("  Hệ Thống Đo ")).toBe("he thong do");
  });

  it("ranks same, start, word start, inside and letters in order", () => {
    expect(matchRank("cfp", "cfp")).toBe(0);
    expect(matchRank("cfp-tracker", "cfp")).toBe(1);
    expect(matchRank("my-cfp", "cfp")).toBe(2);
    expect(matchRank("mycfp", "cfp")).toBe(3);
    expect(matchRank("c-f-p", "cfp")).toBe(4);
    expect(matchRank("atlas", "cfp")).toBeNull();
    expect(matchRank("atlas", "")).toBeNull();
  });

  it("puts better matches first, areas before repos on ties, then stars", () => {
    const items = [
      { kind: "repo", id: "atlas-old", label: "atlas-old", weight: 1 },
      { kind: "repo", id: "atlas-new", label: "atlas-new", weight: 9 },
      { kind: "area", id: "atlas-area", label: "Atlas tools", weight: 3 },
      { kind: "repo", id: "my-atlas", label: "my-atlas", weight: 50 },
      { kind: "repo", id: "zzz", label: "zzz", weight: 99 },
    ];
    expect(searchItems("atlas", items).map((i) => i.id)).toEqual(["atlas-area", "atlas-new", "atlas-old", "my-atlas"]);
    expect(searchItems("", items)).toEqual([]);
    expect(searchItems("a", items, 2)).toHaveLength(2);
  });

  it("lists areas and repos with the repo's area name", () => {
    const atlas = { nodes: [{ repoName: "cfp", stargazersCount: 4, language: "JS" }, { repoName: "x" }] };
    const areas = [{ id: "web", name: "Web", repoCount: 1, repos: ["cfp"] }];
    const items = searchList(atlas, areas, (r) => (r === "cfp" ? "Web" : null));
    expect(items).toEqual([
      { kind: "area", id: "web", label: "Web", sub: "1", weight: 1 },
      { kind: "repo", id: "cfp", label: "cfp", sub: "Web", weight: 4 },
      { kind: "repo", id: "x", label: "x", sub: "", weight: 0 },
    ]);
  });
});

describe("search box", () => {
  const items = [
    { kind: "repo", id: "cfp", label: "cfp", sub: "Web", weight: 1 },
    { kind: "repo", id: "cfp-old", label: "cfp-old", sub: "Web", weight: 0 },
  ];

  it("shows matches as you type, moves with arrows and picks with Enter", () => {
    const onPick = vi.fn();
    const box = SearchBox(document.body, { onPick, getItems: () => items });
    box.input.value = "cf";
    box.input.dispatchEvent(new Event("input"));
    const opts = document.querySelectorAll(".map-search-opt");
    expect(opts).toHaveLength(2);
    expect(box.input.getAttribute("aria-expanded")).toBe("true");
    box.input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(box.input.getAttribute("aria-activedescendant")).toBe("map-search-opt-1");
    box.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onPick).toHaveBeenCalledWith(items[1]);
    expect(box.input.value).toBe("");
  });

  it("focuses on / unless typing elsewhere", () => {
    const box = SearchBox(document.body, { getItems: () => items });
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }));
    expect(document.activeElement).toBe(box.input);
    box.input.blur();
    const other = document.createElement("input");
    document.body.appendChild(other);
    other.focus();
    other.dispatchEvent(new KeyboardEvent("keydown", { key: "/", bubbles: true }));
    expect(document.activeElement).toBe(other);
  });

  it("says when nothing matches", () => {
    const box = SearchBox(document.body, { getItems: () => items });
    box.input.value = "zzz";
    box.input.dispatchEvent(new Event("input"));
    expect(document.querySelector(".map-search-empty")?.textContent).toBe("No match");
  });
});

describe("minimap maths", () => {
  it("turns the map so the starting view points up", () => {
    const forward = rotatePoint(-1, -1, MAP_ROTATION);
    expect(forward.u).toBeCloseTo(0);
    expect(forward.v).toBeLessThan(0);
    expect(viewAngle({ x: 10, z: 10 }, { x: 0, z: 0 })).toBeCloseTo(-Math.PI / 2);
    expect(viewAngle({ x: 0, z: 0 }, { x: 0, z: 0 })).toBeNull();
  });

  it("fits points in square bounds and maps back and forth", () => {
    const pts = [{ x: -10, z: 0 }, { x: 10, z: 0 }, { x: 0, z: 5 }];
    const b = mapBounds(pts, 2);
    expect(b.span).toBeGreaterThan(20 * Math.SQRT1_2);
    expect(mapBounds([])).toBeNull();
    for (const p of pts) {
      const m = worldToMap(p.x, p.z, b, 176);
      expect(m.px).toBeGreaterThanOrEqual(0);
      expect(m.px).toBeLessThanOrEqual(176);
      expect(m.py).toBeGreaterThanOrEqual(0);
      expect(m.py).toBeLessThanOrEqual(176);
      const w = mapToWorld(m.px, m.py, b, 176);
      expect(w.x).toBeCloseTo(p.x);
      expect(w.z).toBeCloseTo(p.z);
    }
  });

  it("keeps an off-map camera on the edge", () => {
    expect(clampToMap(50, 60, 100)).toEqual({ px: 50, py: 60, outside: false });
    expect(clampToMap(-20, 300, 100)).toEqual({ px: 6, py: 94, outside: true });
  });

  it("builds one block per area around its repos, in area order", () => {
    const repos = [{ id: "a", x: 0, z: 0 }, { id: "b", x: 4, z: 2 }, { id: "c", x: 20, z: 20 }, { id: "d", x: 9, z: 9 }];
    const areas = [{ id: "one", name: "One", repos: ["a", "b"] }, { id: "two", name: "Two", repos: ["c"] }, { id: "none", name: "None", repos: [] }];
    const blocks = areaBlocks(repos, areas, areaLookup(areas), 1);
    expect(blocks.map((b) => b.id)).toEqual(["one", "two"]);
    expect(blocks[0]).toMatchObject({ minX: -1, maxX: 5, minZ: -1, maxZ: 3, x: 2, z: 1 });
    expect(blocks[0].color).not.toBe(blocks[1].color);
    expect(blockAt({ x: 4.5, z: 2.5 }, blocks)?.id).toBe("one");
    expect(blockAt({ x: 10, z: 10 }, blocks)).toBeNull();
  });

  it("splits an area whose repos stand far apart, like a fork in the suburb", () => {
    const repos = [{ id: "a", x: 0, z: 0 }, { id: "b", x: 3, z: 0 }, { id: "f", x: 40, z: 0 }];
    const areas = [{ id: "one", name: "One", repos: ["a", "b", "f"] }];
    const blocks = areaBlocks(repos, areas, areaLookup(areas), 1);
    expect(blocks).toHaveLength(2);
    expect(blocks.every((b) => b.color === blocks[0].color)).toBe(true);
    expect(blocks.map((b) => b.maxX - b.minX).sort((x, y) => x - y)).toEqual([2, 5]);
  });

  it("finds the nearest dot within reach", () => {
    const dots = [{ id: "a", px: 10, py: 10 }, { id: "b", px: 14, py: 10 }];
    expect(hitDot(13, 10, dots)).toBe("b");
    expect(hitDot(40, 40, dots)).toBeNull();
  });

  it("reads repo ground positions from pickables", () => {
    const items = [
      { id: "a", kind: "repo", object3D: { updateWorldMatrix: vi.fn(), matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 7, -2, 1] } } },
      { id: "b", kind: "repo", position: { x: 1, y: 0, z: 2 } },
      { id: "c", kind: "area", position: { x: 0, y: 0, z: 0 } },
    ];
    expect(reposFromPickables(items)).toEqual([{ id: "a", x: 3, z: -2 }, { id: "b", x: 1, z: 2 }]);
  });
});

describe("map dock", () => {
  it("is open on desktop, closed on phones, and remembers the toggle", () => {
    const desk = createMapDock(document.body, { storage: localStorage });
    expect(desk.element.dataset.open).toBe("true");
    desk.dispose();
    const phone = createMapDock(document.body, { phone: true, storage: localStorage });
    expect(phone.element.dataset.open).toBe("false");
    phone.element.querySelector(".map-dock-toggle").click();
    expect(phone.element.dataset.open).toBe("true");
    phone.dispose();
    const again = createMapDock(document.body, { phone: true, storage: localStorage });
    expect(again.element.dataset.open).toBe("true");
  });

  it("closes on phones after a search pick", () => {
    const onPick = vi.fn();
    const dock = createMapDock(document.body, {
      phone: true,
      SearchBox,
      searchOptions: { onPick, getItems: () => [{ kind: "repo", id: "cfp", label: "cfp", sub: "" }] },
    });
    dock.map.setOpen(true);
    dock.search.input.value = "cfp";
    dock.search.input.dispatchEvent(new Event("input"));
    dock.search.input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(onPick).toHaveBeenCalled();
    expect(dock.element.dataset.open).toBe("false");
  });
});

describe("legend", () => {
  it("has every sign in English and Vietnamese", () => {
    expect(LEGEND_ITEMS.length).toBeGreaterThanOrEqual(12);
    for (const item of LEGEND_ITEMS) {
      expect(en[item.key]).toBeTruthy();
      expect(viDict[item.key]).toBeTruthy();
    }
    const list = renderLegend(document.body);
    expect(list.querySelectorAll(".legend-row")).toHaveLength(LEGEND_ITEMS.length);
  });

  it("opens from the menu", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const overlay = OverlayController(root, {});
    const item = [...root.querySelectorAll(".menu-item")].find((b) => b.textContent === "What the signs mean");
    item.click();
    expect(root.querySelector(".panel-title")?.textContent).toBe("What the signs mean");
    expect(root.querySelectorAll(".legend-row")).toHaveLength(LEGEND_ITEMS.length);
    overlay.destroy();
  });
});

describe("map dock and screen width", () => {
  it("follows the screen width until the visitor toggles", () => {
    const listeners = [];
    const query = { matches: true, addEventListener: (_e, fn) => listeners.push(fn), removeEventListener: vi.fn() };
    const dock = createMapDock(document.body, { phone: query, storage: localStorage });
    expect(dock.element.dataset.open).toBe("false");
    query.matches = false;
    listeners.forEach((fn) => fn());
    expect(dock.element.dataset.open).toBe("true");
    dock.element.querySelector(".map-dock-toggle").click();
    query.matches = true;
    listeners.forEach((fn) => fn());
    expect(dock.element.dataset.open).toBe("false");
    query.matches = false;
    listeners.forEach((fn) => fn());
    expect(dock.element.dataset.open).toBe("false");
  });
});

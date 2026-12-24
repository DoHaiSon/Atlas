// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  FORK_DISTRICT_ID,
  MAX_CONES,
  STYLE_FAMILIES,
  addDataSigns,
  addStyledBuilding,
  beaconRepos,
  billboardText,
  buildingSigns,
  buildingSize,
  coneCount,
  createSignBoard,
  familyFor,
  isForkNode,
  placeForkSuburb,
  shopSignText,
  variantFor,
} from "../../src/worlds/zoning/buildings/index.js";
import { ZONING_STYLE } from "../../src/worlds/zoning/style.js";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import * as builders from "../../src/worlds/kit/builders.js";
import { CharacterController } from "../../src/worlds/kit/character-controller.js";
import zoning from "../../src/worlds/zoning/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
// jsdom has no 2D canvas.
HTMLCanvasElement.prototype.getContext = () => null;

describe("style families", () => {
  it("picks one family per language, plain for unknown", () => {
    expect(familyFor("Python")).toBe("brick");
    expect(familyFor("typescript")).toBe("glass");
    expect(familyFor("Rust")).toBe("industrial");
    expect(familyFor("TeX")).toBe("academic");
    expect(familyFor("Shell")).toBe("utility");
    expect(familyFor("Swift")).toBe("pavilion");
    expect(familyFor("Brainfuck")).toBe("plain");
    expect(familyFor(null)).toBe("plain");
    expect(Object.keys(STYLE_FAMILIES).length).toBeGreaterThanOrEqual(9);
  });

  it("gives the same variant for the same name and seed, and varies across names", () => {
    const a = variantFor("ripgrep", "industrial", 42);
    expect(variantFor("ripgrep", "industrial", 42)).toEqual(a);
    expect(STYLE_FAMILIES.industrial.roofs).toContain(a.roof);
    expect(STYLE_FAMILIES.industrial.facades).toContain(a.facade);
    const roofs = new Set();
    const bodies = new Set();
    for (let i = 0; i < 60; i += 1) {
      const v = variantFor(`repo-${i}`, "brick", 7);
      roofs.add(v.roof);
      bodies.add(v.body);
      expect(v.setbacks).toBeLessThanOrEqual(STYLE_FAMILIES.brick.maxSetbacks);
    }
    expect(roofs.size).toBeGreaterThanOrEqual(3);
    expect(bodies.size).toBeGreaterThanOrEqual(4);
  });

  it("makes towers taller on a log scale of stars", () => {
    const base = { size: 7 };
    const none = buildingSize({ ...base, stars: 0 }, "plain");
    const ten = buildingSize({ ...base, stars: 10 }, "plain");
    const big = buildingSize({ ...base, stars: 70000 }, "plain");
    expect(ten.height).toBeGreaterThan(none.height);
    expect(big.height).toBeGreaterThan(ten.height);
    expect(big.height).toBeLessThanOrEqual(11.2);
    expect(big.height - ten.height).toBeLessThan((70000 - 10) / 1000);
    const wide = buildingSize({ size: 16, stars: 0 }, "plain", { jitterX: 0, jitterZ: 0 });
    expect(wide.width).toBeGreaterThan(none.width - 0.2);
    const round = buildingSize({ size: 9 }, "pavilion", { jitterX: 0.2, jitterZ: 0.9 });
    expect(round.width).toBe(round.depth);
  });
});

describe("data signs", () => {
  it("adds a cone per doubling of open issues, capped", () => {
    expect(coneCount(0)).toBe(0);
    expect(coneCount(1)).toBe(1);
    expect(coneCount(3)).toBe(2);
    expect(coneCount(8)).toBe(4);
    expect(coneCount(5000)).toBe(MAX_CONES);
    expect(coneCount(undefined)).toBe(0);
  });

  it("writes the first topic on the shop sign and the host on the billboard", () => {
    expect(shopSignText(["git-scraping", "x"])).toBe("git scraping");
    expect(shopSignText(["a-very-long-topic-name-indeed"])).toHaveLength(18);
    expect(shopSignText([])).toBeNull();
    expect(billboardText("https://www.example.org/docs")).toBe("example.org");
    expect(billboardText("datasette.io")).toBe("datasette.io");
    expect(billboardText("javascript:alert(1)")).toBeNull();
    expect(billboardText("")).toBeNull();
  });

  it("puts beacons on the three most starred repos only", () => {
    const nodes = [
      { repoName: "a", stars: 5 },
      { repoName: "b", stars: 50 },
      { repoName: "c", stars: 0 },
      { repoName: "d", stars: 500 },
      { repoName: "e", stars: 7 },
    ];
    expect([...beaconRepos(nodes)]).toEqual(["d", "b", "e"]);
    expect(beaconRepos([{ repoName: "z", stars: 0 }]).size).toBe(0);
  });

  it("reads every sign from the node", () => {
    const signs = buildingSigns(
      { repoName: "d", archived: true, fork: false, openIssues: 4, topics: ["cli"], license: "MIT", homepage: "https://d.dev" },
      new Set(["d"]),
    );
    expect(signs).toEqual({ archived: true, fork: false, cones: 3, shop: "cli", flag: true, billboard: "d.dev", beacon: true });
    expect(isForkNode({ typeId: "fork-or-mirror" })).toBe(true);
    expect(isForkNode({ fork: false, typeId: "fork-or-mirror" })).toBe(false);
  });
});

describe("fork suburb", () => {
  it("moves the forks district clear of the city", () => {
    const districts = [
      { id: 0, x: -6, z: 0, padWidth: 10, padDepth: 10 },
      { id: 1, x: 8, z: 2, padWidth: 12, padDepth: 8 },
      { id: FORK_DISTRICT_ID, x: 0, z: 0, padWidth: 6, padDepth: 6 },
    ];
    const suburb = placeForkSuburb(districts, 0.3);
    expect(suburb.id).toBe(FORK_DISTRICT_ID);
    for (const d of districts.slice(0, 2)) {
      const clearX = Math.abs(d.x - suburb.x) >= (d.padWidth + suburb.padWidth) / 2 + 6;
      const clearZ = Math.abs(d.z - suburb.z) >= (d.padDepth + suburb.padDepth) / 2 + 6;
      expect(clearX || clearZ).toBe(true);
    }
    expect(placeForkSuburb([{ id: 0, x: 0, z: 0, padWidth: 4, padDepth: 4 }])).toBeNull();
  });
});

function fakeCollector() {
  const count = { solid: 0, accent: 0, windowsActive: 0, windowsDormant: 0, edges: 0 };
  const col = { solid: [], accent: [], windowsActive: [], windowsDormant: [], style: ZONING_STYLE };
  const push = (target) => {
    for (const key of ["solid", "accent", "windowsActive", "windowsDormant"]) {
      if (col[key] === target) count[key] += 1;
    }
  };
  col.addBox = (target) => push(target);
  col.addCylinder = (target) => push(target);
  col.addCone = (target) => push(target);
  col.addGeo = (target, geo) => {
    expect(geo.getAttribute("position").count).toBeGreaterThan(0);
    push(target);
  };
  col.addEdges = () => {
    count.edges += 1;
  };
  return { col, count };
}

describe("building geometry", () => {
  it("builds every roof and facade with a roof above the body", () => {
    for (const [family, fam] of Object.entries(STYLE_FAMILIES)) {
      for (const roof of fam.roofs) {
        for (const facade of fam.facades) {
          const { col, count } = fakeCollector();
          const p = { x: 1, y: 0.1, z: -2, width: 1.8, depth: 1.6, height: 6, isDormant: false, node: {} };
          const variant = { ...variantFor("x", family, 1), roof, facade, setbacks: 1 };
          const shape = addStyledBuilding(col, p, { family, variant, accent: "#3b82f6" });
          expect(shape.peakY).toBeGreaterThan(shape.bodyTopY);
          expect(shape.bodyTopY).toBeCloseTo(p.y + p.height, 5);
          expect(count.solid).toBeGreaterThan(2);
          expect(count.windowsActive + count.solid).toBeGreaterThan(3);
        }
      }
    }
  });

  it("boards up archived windows and puts dormant windows in the dark batch", () => {
    const p = { x: 0, y: 0, z: 0, width: 2, depth: 2, height: 4, isDormant: true, node: {}, growSlot: 3 };
    const variant = { ...variantFor("old", "brick", 1), facade: "grid", roof: "flat", setbacks: 0, balconies: false };
    const plain = fakeCollector();
    const shape = addStyledBuilding(plain.col, p, { family: "brick", variant, accent: "#3b82f6", archived: true });
    expect(plain.count.windowsActive).toBe(0);
    expect(plain.count.windowsDormant).toBeGreaterThan(0);
    expect(shape.frontWindows.length).toBeGreaterThan(0);
    const before = plain.count.solid;
    const glow = [];
    const board = createSignBoard();
    addDataSigns(plain.col, p, shape, { archived: true, cones: 0, shop: null, flag: false, billboard: null, beacon: false }, { glow, board, accent: "#3b82f6" });
    expect(plain.count.solid - before).toBe(Math.min(14, shape.frontWindows.length) * 2);
  });

  it("adds cones, a sign, a flag, a billboard and a beacon", () => {
    const { col, count } = fakeCollector();
    const p = { x: 0, y: 0, z: 0, width: 2, depth: 2, height: 5, isDormant: false, node: {}, growSlot: 1 };
    const variant = { ...variantFor("new", "glass", 1), roof: "flat" };
    const shape = addStyledBuilding(col, p, { family: "glass", variant, accent: "#38bdf8" });
    const glow = [];
    const entries = [];
    const board = { add: (e) => entries.push(e) };
    const accentBefore = count.accent;
    addDataSigns(col, p, shape, { archived: false, cones: 3, shop: "cli", flag: true, billboard: "x.dev", beacon: true }, { glow, board, accent: "#38bdf8" });
    expect(count.accent - accentBefore).toBeGreaterThanOrEqual(3 + 2 + 2);
    expect(entries.map((e) => e.kind).sort()).toEqual(["billboard", "shop"]);
    expect(entries.every((e) => e.slot === 1)).toBe(true);
    // 3 billboard lamps, beacon light and ring, all unlit.
    expect(glow).toHaveLength(5);
    for (const g of glow) {
      expect(g.getAttribute("aGrow")).toBeTruthy();
      expect(g.getAttribute("color")).toBeTruthy();
    }
  });

  it("returns no sign mesh without a 2D canvas", () => {
    const board = createSignBoard();
    board.add({ text: "cli", kind: "shop", bg: "#000", x: 0, y: 0, z: 0, w: 1, h: 0.25, face: "+z" });
    expect(board.count()).toBe(1);
    const glow = [new THREE.BoxGeometry(1, 1, 1)];
    expect(board.build(glow)).toBeNull();
  });
});

function stubKit() {
  const scene = new THREE.Scene();
  const renderer = {
    scene,
    camera: new THREE.PerspectiveCamera(48, 1.6, 0.1, 450),
    reducedMotion: true,
    renderer: null,
    controls: { target: new THREE.Vector3(), maxDistance: 85, update() {}, addEventListener() {}, removeEventListener() {} },
    clearScene() {
      while (scene.children.length) scene.remove(scene.children[0]);
    },
    setBloomOptions() {},
    registerShadowLight() {},
    setRenderCallback() {},
    start() {},
    setQualityTier() {},
    getStats: () => ({}),
  };
  return {
    renderer,
    builders,
    createCharacterController: (c, o) => new CharacterController(c, { ...o, listenKeyboard: false }),
    selectRepo() {},
    hoverRepo() {},
    notifyHintUsed() {},
  };
}

describe("zoning city with varied buildings", () => {
  it("puts forks in their own suburb and keeps every repo pickable", async () => {
    const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
    const atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
    atlas.nodes[0] = { ...atlas.nodes[0], fork: true };
    atlas.nodes[1] = { ...atlas.nodes[1], fork: true };
    const answers = buildAnswers(atlas, { referenceDate: "2026-12-24T00:00:00Z", repos });
    const kit = stubKit();
    zoning.init(atlas, 42, kit);
    zoning.setAnswers(answers);
    await Promise.resolve();
    const signs = [];
    kit.renderer.scene.traverse((o) => {
      if (o.userData?.builder === "district-sign") signs.push(o.userData);
    });
    const forks = signs.find((s) => s.title === "Forks");
    expect(forks?.subtitle).toBe("2 repos");
    expect(zoning.pickables()).toHaveLength(atlas.nodes.length);
    zoning.dispose();
  });
});

describe("node fields for the signs", () => {
  it("carries the first three topics and the fork flag on atlas nodes", async () => {
    const repos = [
      { name: "a", description: "radio tools", topics: ["sdr", "radio", "dsp", "extra"], fork: true, language: "Python" },
      { name: "b", description: "web page", language: "HTML" },
    ];
    const atlas = await buildAtlasFromRaw("someone", repos, { disableEmbeddings: true, seed: 1 });
    const byName = new Map(atlas.nodes.map((n) => [n.repoName, n]));
    expect(byName.get("a").topics).toEqual(["sdr", "radio", "dsp"]);
    expect(byName.get("a").fork).toBe(true);
    expect(byName.get("b").topics).toEqual([]);
    expect(byName.get("b").fork).toBe(false);
  });
});

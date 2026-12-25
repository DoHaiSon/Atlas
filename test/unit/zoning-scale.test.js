import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  TIERS,
  cloudBand,
  cloudInView,
  convexHull,
  labelRect,
  rectHitsPolygon,
  pickLabelSpot,
  rectsOverlap,
  createDistrictLod,
  detailShown,
  districtLabelShown,
  forkCopies,
  gardenSize,
  getTier,
  outskirtsClearance,
  planOutskirts,
  roomNames,
  shopSpots,
  tierForCount,
  viewDirection,
} from "../../src/worlds/zoning/scale/index.js";
import { ISO_DIRECTION } from "../../src/worlds/zoning/answer-look.js";
import { readmeHeadings } from "../../src/semantic/readme-headings.js";
import * as builders from "../../src/worlds/kit/builders.js";
import zoning from "../../src/worlds/zoning/index.js";
import { makeBigAtlas } from "../fixtures/big-atlas.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = (name) => JSON.parse(readFileSync(join(ROOT, "test/fixtures", name), "utf8"));
const sample = (name) => JSON.parse(readFileSync(join(ROOT, "public/data", `${name}.atlas.json`), "utf8"));

describe("settlement tiers", () => {
  it("picks the tier from the repo count", () => {
    const cases = [
      [0, "hamlet"],
      [1, "hamlet"],
      [5, "hamlet"],
      [6, "village"],
      [20, "village"],
      [21, "town"],
      [60, "town"],
      [61, "city"],
      [150, "city"],
      [151, "metropolis"],
      [300, "metropolis"],
    ];
    for (const [n, id] of cases) expect(tierForCount(n).id).toBe(id);
  });

  it("reads the tier of the test profiles", () => {
    expect(getTier(fixture("atlas-hamlet.json")).id).toBe("hamlet");
    expect(getTier(fixture("atlas-village.json")).id).toBe("village");
    expect(getTier(sample("DoHaiSon")).id).toBe("town");
    expect(getTier(makeBigAtlas(300)).id).toBe("metropolis");
  });

  it("grows the slab and lifts the camera with the tier, town as before", () => {
    for (let i = 1; i < TIERS.length; i += 1) {
      expect(TIERS[i].cityHalf[1]).toBeGreaterThan(TIERS[i - 1].cityHalf[1]);
      expect(TIERS[i].viewLift).toBeGreaterThan(TIERS[i - 1].viewLift);
      expect(TIERS[i].buildingScale).toBeLessThanOrEqual(TIERS[i - 1].buildingScale);
    }
    const town = tierForCount(30);
    expect(town.cityHalf).toEqual([24, 42]);
    const d = viewDirection(town);
    expect(Math.hypot(d.x, d.y, d.z)).toBeCloseTo(1, 6);
    expect(d.x).toBeCloseTo(ISO_DIRECTION.x, 3);
    expect(d.y).toBeCloseTo(ISO_DIRECTION.y, 3);
  });

  it("keeps clouds out of the opening camera's way", () => {
    expect(cloudBand(60)).toEqual([16.5, 23]);
    expect(cloudBand(60, tierForCount(3))[0]).toBeGreaterThan(60);
    expect(cloudBand(60, tierForCount(30))).toEqual([16.5, 23]);
    const [lo, hi] = cloudBand(18);
    expect(lo).toBeGreaterThan(18);
    expect(hi).toBeGreaterThan(lo);
  });

  it("spots a cloud between the opening camera and the city", () => {
    const view = { camera: { x: 0, y: 40, z: 40 }, target: { x: 0, y: 1, z: 0 }, fov: 50, aspect: 1.6 };
    expect(cloudInView(view, { x: 0, y: 20, z: 20 })).toBe(true);
    expect(cloudInView(view, { x: 60, y: 20, z: 20 })).toBe(false);
    expect(cloudInView(view, { x: 0, y: 20, z: -20 })).toBe(false);
    expect(cloudInView(view, { x: 0, y: 46, z: 46 })).toBe(false);
  });

  it("names only the bigger districts of a metropolis", () => {
    const metro = tierForCount(200);
    expect(districtLabelShown(metro, 1, 2)).toBe(true);
    expect(districtLabelShown(metro, 2, 10)).toBe(false);
    expect(districtLabelShown(metro, 9, 10)).toBe(true);
    expect(districtLabelShown(tierForCount(3), 1, 0)).toBe(false);
    expect(districtLabelShown(tierForCount(12), 5, 0)).toBe(false);
    expect(districtLabelShown(tierForCount(30), 1, 20)).toBe(true);
  });

  it("places an area name on screen and clear of buildings, or hides it", () => {
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(true);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 10, y0: 0, x1: 20, y1: 10 })).toBe(false);
    const size = { w: 100, h: 40 };
    expect(labelRect({ x: 200, y: 100 }, size)).toEqual({ x0: 150, y0: 106, x1: 250, y1: 146 });
    expect(labelRect({ x: 200, y: 100 }, size, true).y1).toBe(94);
    const view = { width: 390, height: 844, bottom: 96 };
    const building = convexHull([{ x: 120, y: 120 }, { x: 300, y: 120 }, { x: 300, y: 300 }, { x: 120, y: 300 }, { x: 200, y: 200 }]);
    expect(building).toHaveLength(4);
    // A diamond leaves its corners free.
    const diamond = [{ x: 100, y: 0 }, { x: 200, y: 100 }, { x: 100, y: 200 }, { x: 0, y: 100 }];
    expect(rectHitsPolygon({ x0: 0, y0: 0, x1: 30, y1: 30 }, diamond)).toBe(false);
    expect(rectHitsPolygon({ x0: 80, y0: 80, x1: 120, y1: 120 }, diamond)).toBe(true);
    // Front corner lands on a building, the right corner is clear.
    const spots = [{ x: 200, y: 100 }, { x: 200, y: 400 }];
    expect(pickLabelSpot(spots, size, [building], view)).toBe(1);
    // Off the screen edge or under the bottom bar: no spot.
    expect(pickLabelSpot([{ x: 20, y: 400 }, { x: 200, y: 780 }], size, [], view)).toBe(-1);
    expect(pickLabelSpot([{ x: 200, y: 400, visible: false }], size, [], view)).toBe(-1);
  });
});

describe("README headings", () => {
  it("reads ATX and setext headings, skips code, contents and the title", () => {
    const md = [
      "# my-tool",
      "Intro",
      "## Table of contents",
      "## 🚀 Install",
      "```",
      "# not a heading",
      "```",
      "Usage",
      "-----",
      "### [Config](#config) `file`",
      "## Install",
      "## A very long heading that keeps going on",
    ].join("\n");
    expect(readmeHeadings(md)).toEqual(["Install", "Usage", "Config file", "A very long heading that…"]);
    expect(readmeHeadings(md, 2)).toEqual(["Install", "Usage"]);
    expect(readmeHeadings("")).toEqual([]);
    expect(readmeHeadings(null)).toEqual([]);
  });
});

describe("detail for small places", () => {
  it("sizes gardens by stars and fork copies by forks", () => {
    expect(gardenSize(0)).toBe(0);
    expect(gardenSize(1)).toBeGreaterThan(0);
    expect(gardenSize(20)).toBeGreaterThan(gardenSize(3));
    expect(gardenSize(1e6)).toBe(16);
    expect(forkCopies(0)).toBe(0);
    expect(forkCopies(2)).toBe(2);
    expect(forkCopies(40)).toBe(3);
  });

  it("names shops from README headings, else from key terms", () => {
    expect(roomNames({ readmeHeadings: ["A", "B"] })).toEqual(["A", "B"]);
    expect(roomNames({ topTerms: ["radio", "sdr", "ofdm", "dsp"] })).toEqual(["Radio", "Sdr", "Ofdm"]);
    expect(roomNames({ readmeHeadings: ["A"] }, 0)).toEqual([]);
  });

  it("keeps shop fronts inside the yard", () => {
    const cell = { x: 10, z: -4, w: 7, d: 7 };
    const spots = shopSpots(6, cell);
    expect(spots).toHaveLength(6);
    expect(spots.filter((s) => s.face === "+z")).toHaveLength(3);
    for (const s of spots) {
      expect(Math.abs(s.x - cell.x)).toBeLessThanOrEqual(cell.w / 2);
      expect(Math.abs(s.z - cell.z)).toBeLessThanOrEqual(cell.d / 2);
    }
    expect(shopSpots(9, cell)).toHaveLength(6);
  });
});

describe("outskirts", () => {
  it("puts a stream and fields round a hamlet, a ring road and suburbs round a metropolis", () => {
    const hamlet = planOutskirts(tierForCount(3), { half: 8 }, 18, 7);
    expect(hamlet.stream?.points.length).toBeGreaterThan(10);
    expect(hamlet.fields.length).toBeGreaterThan(3);
    expect(hamlet.ring).toBeNull();
    expect(hamlet.suburbs).toHaveLength(0);

    const metro = planOutskirts(tierForCount(300), { half: 60 }, 70, 7);
    expect(metro.stream).toBeNull();
    expect(metro.ring.half).toBeGreaterThan(60);
    expect(metro.ring.half).toBeLessThan(70);
    expect(metro.spokes).toHaveLength(4);
    expect(metro.suburbs.length).toBeGreaterThan(80);
    expect(planOutskirts(tierForCount(300), { half: 60 }, 70, 7)).toEqual(metro);

    const clear = outskirtsClearance(metro);
    expect(clear(metro.ring.half, 0)).toBe(true);
    expect(clear(0, 0)).toBe(false);
    expect(planOutskirts(tierForCount(30), { half: 20 }, 30, 7)).toMatchObject({ stream: null, ring: null, fields: [], suburbs: [] });
  });
});

describe("distance detail", () => {
  it("hides a far district's detail and shows it again up close", () => {
    expect(detailShown(100, 10, 88)).toBe(false);
    expect(detailShown(90, 10, 88)).toBe(true);
    const lod = createDistrictLod(tierForCount(300));
    const obj = new THREE.Group();
    lod.add(obj, new THREE.Vector3(0, 0, 0), 5);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(200, 0, 0);
    expect(lod.update(cam)).toBe(true);
    expect(obj.visible).toBe(false);
    cam.position.set(20, 0, 0);
    lod.update(cam);
    expect(obj.visible).toBe(true);
    expect(createDistrictLod(tierForCount(30)).enabled).toBe(false);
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
    selectRepo() {},
    hoverRepo() {},
    notifyHintUsed() {},
  };
}

function mountCity(atlas) {
  const kit = stubKit();
  zoning.init(atlas, 42, kit);
  const stats = zoning.getStats();
  const signs = [];
  const names = new Set();
  kit.renderer.scene.traverse((o) => {
    if (o.userData?.builder === "district-sign") signs.push(o.userData);
    if (o.name) names.add(o.name);
  });
  const camDist = kit.renderer.camera.position.distanceTo(kit.renderer.controls.target);
  const picks = zoning.pickables().length;
  zoning.dispose();
  return { signs, names, camDist, stats, picks };
}

describe("zoning at every scale", () => {
  it("names each house of a hamlet and opens close", () => {
    const atlas = fixture("atlas-hamlet.json");
    const city = mountCity(atlas);
    expect(city.stats.tier).toBe("hamlet");
    expect(city.picks).toBe(3);
    for (const n of atlas.nodes) expect(city.signs.some((s) => s.title === n.repoName)).toBe(true);
    // House names only: no area sign sits on top of them.
    expect(city.signs).toHaveLength(atlas.nodes.length);
    expect(city.names.has("zoning-outskirts")).toBe(true);
    const town = mountCity(sample("DoHaiSon"));
    expect(town.stats.tier).toBe("town");
    expect(city.camDist).toBeLessThan(town.camDist);
    expect(town.signs.every((s) => !atlas.nodes.some((n) => n.repoName === s.title))).toBe(true);
  });

  it("builds a village and a 300-repo metropolis with every repo pickable", () => {
    const village = mountCity(fixture("atlas-village.json"));
    expect(village.stats.tier).toBe("village");
    expect(village.picks).toBe(12);
    expect(village.signs).toHaveLength(12);

    const big = makeBigAtlas(300);
    const metro = mountCity(big);
    expect(metro.stats.tier).toBe("metropolis");
    expect(metro.picks).toBe(300);
    expect([...metro.names].some((n) => n.startsWith("zoning-detail-"))).toBe(true);
    expect(metro.signs.length).toBeLessThan(big.clusters.length);
  });
});

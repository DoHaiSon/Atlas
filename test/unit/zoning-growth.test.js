// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlasFromRaw, buildTimeline } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import * as builders from "../../src/worlds/kit/builders.js";
import { MAX_CARS, MIN_SCALE, cityAt, repoLookAt, trafficAt } from "../../src/worlds/zoning/growth.js";
import { createGrowthField, tagGrowth } from "../../src/worlds/zoning/growth-field.js";
import zoning from "../../src/worlds/zoning/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const REF = "2026-12-24T00:00:00Z";

function repo(from, to, sizes, states) {
  return {
    activeFrom: from,
    activeTo: to,
    sizeAt: (y) => sizes[y] ?? (y < from ? 0 : 1),
    state: (y) => states[y] ?? (y < from ? "none" : "dormant"),
  };
}

const timeline = {
  years: [2020, 2021, 2022],
  repos: new Map([
    ["a", repo(2020, 2022, { 2020: 0, 2021: 0.5, 2022: 1 }, { 2020: "active", 2021: "active", 2022: "active" })],
    ["b", repo(2021, 2021, { 2021: 1 }, { 2021: "active", 2022: "slowing" })],
    ["c", repo(2022, 2022, { 2022: 1 }, { 2022: "dormant" })],
  ]),
};

describe("building look by year", () => {
  it("rises from its start year, keeps lights and cranes while active", () => {
    const a = timeline.repos.get("a");
    expect(repoLookAt(a, 2019)).toMatchObject({ exists: false, scale: 0, crane: false });
    expect(repoLookAt(a, 2020)).toMatchObject({ exists: true, scale: MIN_SCALE, lit: 1, crane: true });
    expect(repoLookAt(a, 2021).scale).toBeCloseTo(MIN_SCALE + (1 - MIN_SCALE) * 0.5);
    expect(repoLookAt(a, 2022).scale).toBe(1);
    const b = timeline.repos.get("b");
    expect(repoLookAt(b, 2022)).toMatchObject({ lit: 0.75, crane: false, dormant: false });
    expect(repoLookAt(timeline.repos.get("c"), 2022)).toMatchObject({ lit: 0, crane: false, dormant: true });
  });

  it("shows repos without dates as they are today", () => {
    expect(repoLookAt(null, 2000)).toMatchObject({ exists: true, scale: 1, lit: 1 });
    expect(repoLookAt({ activeFrom: null }, 2000).exists).toBe(true);
  });
});

describe("city by year", () => {
  const city = {
    repos: ["a", "b", "c"],
    districts: [
      { id: 0, repos: ["a"] },
      { id: 1, repos: ["b"] },
      { id: 2, repos: ["c"] },
    ],
    routes: [
      { fromId: 0, toId: 1 },
      { fromId: 1, toId: 2 },
    ],
  };
  const districtOf = new Map([["a", 0], ["b", 1], ["c", 2]]);

  it("opens districts and roads only once both ends stand", () => {
    const y2020 = cityAt(city, timeline, 2020);
    expect([...y2020.districts.values()].map((d) => d.exists)).toEqual([true, false, false]);
    expect(y2020.routes.map((r) => r.exists)).toEqual([false, false]);
    const y2022 = cityAt(city, timeline, 2022);
    expect(y2022.routes.map((r) => r.exists)).toEqual([true, true]);
    expect(y2022.districts.get(0)).toMatchObject({ standing: 1, activeRepos: 1, active: true });
    expect(cityAt(city, null, 2000).routes.every((r) => r.exists)).toBe(true);
  });

  it("puts more cars where related repos at both ends are active", () => {
    const edges = [
      { source: "a", target: "b", score: 0.6 },
      { source: "b", target: "c", score: 0.5 },
      { source: "a", target: "a2", score: 0.9 },
    ];
    const at2021 = trafficAt(city.routes, edges, districtOf, cityAt(city, timeline, 2021));
    const at2022 = trafficAt(city.routes, edges, districtOf, cityAt(city, timeline, 2022));
    expect(at2021[0]).toBeGreaterThan(at2022[0]);
    expect(at2021[1]).toBe(0);
    expect(at2022[1]).toBeLessThan(at2021[0]);
    for (const n of [...at2021, ...at2022]) expect(n).toBeLessThanOrEqual(MAX_CARS);
    expect(trafficAt(city.routes, [], districtOf, cityAt(city, timeline, 2020))).toEqual([0, 0]);
  });
});

describe("growth field", () => {
  it("eases slots toward the year, hides after shrinking and snaps without motion", () => {
    const field = createGrowthField(3);
    field.setTarget(1, 0.5, 0, true);
    field.setTarget(2, 1, 1, false);
    expect(field.step(0.1)).toBe(true);
    expect(field.current(1).scale).toBeLessThan(1);
    expect(field.current(1).scale).toBeGreaterThan(0.5);
    for (let i = 0; i < 200; i += 1) field.step(0.05);
    expect(field.current(1).scale).toBeCloseTo(0.5, 2);
    expect(field.current(2).visible).toBe(false);
    field.setTarget(2, 0.8, 1, true);
    field.step(0);
    expect(field.current(2).scale).toBeCloseTo(0.8, 5);
    expect(field.current(2).visible).toBe(true);
    expect(field.texture.image.data[2 * 4 + 2]).toBe(1);
    const geo = tagGrowth(new THREE.BoxGeometry(1, 1, 1), 2, 0.5);
    expect(Array.from(geo.getAttribute("aGrow").array.slice(0, 2))).toEqual([2, 0.5]);
    field.dispose();
  });

  it("builds shaped slots from a foundation, takes them down, and settles fast after a jump", () => {
    const field = createGrowthField(3);
    field.setShape(1, { rise: 4, floor: 0.8 });
    field.setShape(2, { extend: { x: 0, z: 0, dirX: 1, dirZ: 0, length: 6 } });
    field.setTarget(1, 0.6, 1, false);
    field.setTarget(2, 1, 1, false);
    field.snap();
    expect(field.current(1)).toMatchObject({ visible: false, build: 0 });
    field.setTarget(1, 0.6, 1, true);
    field.step(0.3);
    // Up at once at its size, but only partly built.
    expect(field.current(1).visible).toBe(true);
    expect(field.current(1).scale).toBeCloseTo(0.6, 5);
    expect(field.current(1).build).toBeCloseTo(0.2, 5);
    for (let i = 0; i < 30; i += 1) field.step(0.05);
    expect(field.current(1).build).toBe(1);
    // Going back takes it down floor by floor before it hides.
    field.setTarget(1, 0.6, 1, false);
    field.step(0.3);
    expect(field.current(1).visible).toBe(true);
    expect(field.current(1).build).toBeLessThan(1);
    for (let i = 0; i < 30; i += 1) field.step(0.05);
    expect(field.current(1).visible).toBe(false);
    // A jump: the road is laid within the settle time.
    field.setTarget(2, 1, 1, true);
    field.settle();
    expect(field.settling()).toBe(true);
    for (let i = 0; i < 6; i += 1) field.step(0.05);
    expect(field.current(2).build).toBe(1);
    field.step(0.1);
    expect(field.settling()).toBe(false);
    // The shape sits in the texture's second half.
    expect(field.texture.image.data[(256 + 2) * 4 + 3]).toBe(6);
    field.dispose();
  });
});

function stubKit() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 1280 / 800, 0.1, 450);
  const renderer = {
    scene,
    camera,
    reducedMotion: true,
    needsRender: false,
    renderer: null,
    controls: {
      target: new THREE.Vector3(),
      maxDistance: 85,
      update() {},
      addEventListener() {},
      removeEventListener() {},
    },
    callback: null,
    clearScene() {
      while (scene.children.length) scene.remove(scene.children[0]);
      scene.fog = null;
    },
    setBloomOptions() {},
    registerShadowLight() {},
    setRenderCallback(fn) { this.callback = fn; },
    start() {},
    getStats: () => ({ drawCalls: 0, triangles: 0, geometries: 0, textures: 0 }),
  };
  return {
    renderer,
    builders,
    selectRepo() {},
    hoverRepo() {},
    notifyHintUsed() {},
  };
}

describe("zoning world over time", () => {
  let atlas;
  let answers;
  let tl;
  beforeAll(async () => {
    HTMLCanvasElement.prototype.getContext = () => null;
    const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
    atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
    atlas.generatedAt = REF;
    answers = buildAnswers(atlas, { referenceDate: REF, repos });
    tl = buildTimeline(atlas, [], null, { answers });
  });

  it("stands fewer buildings in early years, links related repos on select", async () => {
    const kit = stubKit();
    zoning.init(atlas, 42, kit);
    zoning.setAnswers(answers);
    await Promise.resolve();
    const today = zoning.pickables();
    expect(today).toHaveLength(atlas.nodes.length);
    kit.renderer.callback(0);
    const lifeToday = zoning.getStats().life;
    expect(lifeToday.landGrowth).toBe(1);
    expect(today[0]).toMatchObject({ kind: "repo" });

    const first = tl.years[0];
    zoning.setYear(first);
    kit.renderer.callback(0);
    const early = zoning.pickables().map((p) => p.id);
    const expected = [...tl.repos].filter(([, r]) => r.state(first) !== "none").map(([n]) => n);
    expect(early.sort()).toEqual(expected.sort());
    expect(early.length).toBeLessThan(atlas.nodes.length);
    // Rails, lamps, buses and boats grow with the city too.
    const lifeEarly = zoning.getStats().life;
    expect(lifeEarly.landGrowth).toBeLessThan(1);
    expect(lifeEarly.litLamps).toBeLessThan(lifeToday.litLamps);
    expect(lifeEarly.railSegments).toBeLessThanOrEqual(lifeToday.railSegments);
    expect(lifeEarly.trainsRunning).toBeLessThanOrEqual(lifeToday.trainsRunning);
    expect(lifeEarly.busesRunning).toBeLessThanOrEqual(lifeToday.busesRunning);

    zoning.setYear(null);
    kit.renderer.callback(0);
    expect(zoning.pickables()).toHaveLength(atlas.nodes.length);
    expect(zoning.getStats().life).toMatchObject({
      landGrowth: 1,
      litLamps: lifeToday.litLamps,
      railSegments: lifeToday.railSegments,
      trainsRunning: lifeToday.trainsRunning,
      busesRunning: lifeToday.busesRunning,
    });

    const links = kit.renderer.scene.getObjectByName("zoning-relation-links");
    zoning.onSelect(today[0].id);
    zoning.onSelect(null);
    expect(links.children).toHaveLength(0);
    const linked = atlas.nodes.map((n) => n.repoName).find((name) => {
      zoning.onSelect(name);
      return links.children.length > 0;
    });
    expect(linked).toBeTruthy();
    kit.renderer.callback(0);
    zoning.dispose();
    expect(kit.renderer.scene.children).toHaveLength(0);
  });
});

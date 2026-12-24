// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import * as builders from "../../src/worlds/kit/builders.js";
import { CharacterController } from "../../src/worlds/kit/character-controller.js";
import {
  cityRadius,
  fitIsoDistance,
  lookForRepo,
  signText,
  startHereHeight,
  zoneAtlasByArea,
} from "../../src/worlds/zoning/answer-look.js";
import zoning from "../../src/worlds/zoning/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let atlas;
let answers;

beforeAll(async () => {
  // jsdom has no 2D canvas; signs fall back to a plain sprite.
  HTMLCanvasElement.prototype.getContext = () => null;
  const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
  atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
  answers = buildAnswers(atlas, { referenceDate: "2026-12-24T00:00:00Z", repos });
});

describe("building looks", () => {
  it("maps start-here, activity and tidy to marks", () => {
    expect(lookForRepo({ isStartHere: true, activity: "active", tidyCount: 0 }, {})).toEqual({
      startHere: true, activity: "active", dormant: false, crane: true, shutters: false, scaffold: false, lit: true,
    });
    const dormant = lookForRepo({ isStartHere: false, activity: "dormant", tidyCount: 2 }, {});
    expect(dormant).toMatchObject({ activity: "dormant", dormant: true, crane: false, shutters: true, scaffold: true });
    expect(lookForRepo({ activity: "slowing" }, {})).toMatchObject({ activity: "slowing", crane: false, shutters: false });
    expect(lookForRepo(undefined, { archived: true })).toMatchObject({ dormant: true, shutters: true });
    expect(lookForRepo({ activity: null }, {}).activity).toBe("slowing");
  });

  it("makes landmarks taller than the rest of the district", () => {
    expect(startHereHeight(3, 6)).toBeCloseTo(7.4);
    expect(startHereHeight(9, 4)).toBeCloseTo(10.8);
    expect(startHereHeight(11, 12)).toBe(12.5);
  });
});

describe("districts are areas", () => {
  it("regroups every repo into one district per area without touching the atlas", () => {
    const before = JSON.stringify(atlas.nodes.map((n) => n.clusterId));
    const zoned = zoneAtlasByArea(atlas, answers);
    expect(JSON.stringify(atlas.nodes.map((n) => n.clusterId))).toBe(before);
    expect(zoned.clusters.map((c) => c.label)).toEqual(answers.areas.map((a) => a.name));
    for (const [idx, area] of answers.areas.entries()) {
      const names = zoned.nodes.filter((n) => n.clusterId === idx).map((n) => n.repoName).sort();
      expect(names).toEqual([...area.repos].sort());
    }
    for (const br of zoned.bridgeRepos) {
      expect(br.primaryClusterId).not.toBe(br.secondaryClusterId);
    }
    expect(zoneAtlasByArea(atlas, null)).toBeNull();
  });

  it("merges clusters of one area and drops bridges inside it", () => {
    const small = {
      nodes: [
        { repoName: "a", clusterId: 0 },
        { repoName: "b", clusterId: 1 },
        { repoName: "c", clusterId: 2 },
      ],
      clusters: [
        { id: 0, label: "x · y", centroid: { x: 0, y: 0 } },
        { id: 1, label: "z · w", centroid: { x: 1, y: 1 } },
        { id: 2, label: "q · r", centroid: { x: 2, y: 2 } },
      ],
      bridgeRepos: [
        { repoName: "a", primaryClusterId: 0, secondaryClusterId: 1 },
        { repoName: "b", primaryClusterId: 1, secondaryClusterId: 2 },
      ],
    };
    const zoned = zoneAtlasByArea(small, {
      areas: [
        { id: "radio", name: "Radio", repos: ["a", "b"], clusterIds: [0, 1] },
        { id: "web", name: "Websites", repos: ["c"], clusterIds: [2] },
      ],
      activity: { repos: [{ repo: "a", state: "dormant" }, { repo: "b", state: "dormant" }] },
    });
    expect(zoned.clusters).toHaveLength(2);
    expect(zoned.clusters[0]).toMatchObject({ areaId: "radio", label: "Radio", isDormant: true, centroid: { x: 0.5, y: 0.5 } });
    expect(zoned.clusters[1].isDormant).toBe(false);
    expect(zoned.bridgeRepos).toEqual([{ repoName: "b", primaryClusterId: 0, secondaryClusterId: 1 }]);
  });

  it("signs show plain names and repo counts only", () => {
    expect(signText({ id: 0, areaId: "radio", label: "Radio tracking" }, 4)).toEqual({ title: "Radio tracking", subtitle: "4 repos" });
    expect(signText({ id: 2, label: "kalman · filter" }, 1)).toEqual({ title: "Area 3", subtitle: "1 repo" });
    expect(signText({ id: -1 }, 2).title).toBe("Outskirts");
  });
});

describe("camera fit", () => {
  it("pulls back on narrow screens so every district fits", () => {
    const wide = fitIsoDistance(20, 1280 / 800);
    const phone = fitIsoDistance(20, 390 / 844);
    expect(phone).toBeGreaterThan(wide * 1.8);
    const halfWidth = phone * Math.tan((24 * Math.PI) / 180) * (390 / 844);
    expect(halfWidth).toBeGreaterThanOrEqual(20);
    expect(cityRadius([{ x: 10, z: 0, padWidth: 8, padDepth: 6 }])).toBeGreaterThan(10);
  });
});

function stubKit() {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, 390 / 844, 0.1, 450);
  const listeners = new Set();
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
      addEventListener: (_t, fn) => listeners.add(fn),
      removeEventListener: (_t, fn) => listeners.delete(fn),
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
    setQualityTier(tier) { this.tier = tier; },
    getStats: () => ({ drawCalls: 0, triangles: 0, geometries: 0, textures: 0, tier: "low" }),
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

describe("zoning world with answers", () => {
  it("builds once with the answers, signs each area, and focuses and highlights", async () => {
    const kit = stubKit();
    zoning.init(atlas, 42, kit);
    zoning.updateQuality("low");
    zoning.setAnswers(answers);
    await Promise.resolve();

    const signs = [];
    kit.renderer.scene.traverse((o) => {
      if (o.userData?.builder === "district-sign") signs.push(o.userData.title);
    });
    expect(signs.sort()).toEqual(answers.areas.map((a) => a.name).sort());
    expect(signs.join(" ")).not.toMatch(/%|·/);
    expect(kit.renderer.tier).toBe("low");
    expect(zoning.getStats().repoCount).toBe(atlas.nodes.length);
    expect(kit.renderer.controls.maxDistance).toBeGreaterThanOrEqual(85);
    expect(kit.renderer.scene.getObjectByName("zoning-landmark-beacons").children).toHaveLength(1);

    const area = answers.areas[0];
    zoning.focusArea(area.id);
    expect(kit.renderer.controls.target.x).not.toBe(0);

    const before = kit.renderer.camera.position.clone();
    zoning.highlightRepo(area.repos[0], { moveCamera: false });
    expect(kit.renderer.camera.position.equals(before)).toBe(true);
    expect(kit.renderer.scene.getObjectByName("zoning-highlight").children.length).toBeGreaterThan(0);
    zoning.highlightRepo(null);
    expect(kit.renderer.scene.getObjectByName("zoning-highlight").children).toHaveLength(0);

    kit.renderer.callback?.(0.016);
    zoning.dispose();
    expect(kit.renderer.controls.maxDistance).toBe(85);
  });

  it("drops a queued build when disposed before it runs", async () => {
    const kit = stubKit();
    zoning.init(atlas, 42, kit);
    zoning.dispose();
    await Promise.resolve();
    expect(kit.renderer.scene.children).toHaveLength(0);
  });
});

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import * as builders from "../../src/worlds/kit/builders.js";
import { disposeObject3D } from "../../src/worlds/kit/renderer.js";
import {
  ACTIVITY_LOOKS,
  START_HERE_LOOK,
  areaView,
  constellationsFor,
  starLook,
  starLooks,
  tidyMarkOffset,
} from "../../src/worlds/observatory/answer-look.js";
import * as observatory from "../../src/worlds/observatory/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

const SMALL = {
  areas: [
    { id: "a1", name: "Radio tracking", repos: ["mot", "radar", "gone"] },
    { id: "a2", name: "Websites", repos: ["site"] },
    { id: "a3", name: "Empty", repos: ["missing"] },
  ],
  startHere: [{ repo: "mot", kind: "stars", areaId: "a1" }],
  activity: { repos: [
    { repo: "mot", state: "active" },
    { repo: "radar", state: "dormant" },
    { repo: "site", state: "slowing" },
  ] },
  tidy: [{ repo: "radar", issue: "no-readme" }],
};

describe("observatory answer looks", () => {
  it("twinkles active stars, keeps slowing ones steady and dims dormant ones", () => {
    const active = starLook({ activity: "active" });
    const slowing = starLook({ activity: "slowing" });
    const dormant = starLook({ activity: "dormant" });
    expect(active.twinkle).toBeGreaterThan(0);
    expect(slowing.twinkle).toBe(0);
    expect(dormant.twinkle).toBe(0);
    expect(dormant.intensity).toBeLessThan(slowing.intensity);
    expect(slowing.intensity).toBeLessThan(active.intensity);
    expect(starLook(undefined)).toMatchObject({ activity: "unknown", startHere: false, tidy: false });
  });

  it("makes start-here picks the brightest and biggest stars", () => {
    const pick = starLook({ activity: "dormant", isStartHere: true });
    expect(pick.intensity).toBe(START_HERE_LOOK.intensity);
    for (const look of Object.values(ACTIVITY_LOOKS)) expect(pick.intensity).toBeGreaterThan(look.intensity * 2);
    expect(pick.scale).toBeGreaterThan(1);
    expect(pick.twinkle).toBe(0);
  });

  it("reads looks through the shared hints", () => {
    const looks = starLooks(SMALL, ["mot", "radar", "site", "other"]);
    expect(looks.get("mot")).toMatchObject({ startHere: true, activity: "active", tidy: false });
    expect(looks.get("radar")).toMatchObject({ activity: "dormant", tidy: true });
    expect(looks.get("site").activity).toBe("slowing");
    expect(looks.get("other").activity).toBe("unknown");
  });

  it("names one constellation per area with stars in the world", () => {
    const groups = constellationsFor(SMALL, new Set(["mot", "radar", "site"]));
    expect(groups).toEqual([
      { areaId: "a1", name: "Radio tracking", repos: ["mot", "radar"] },
      { areaId: "a2", name: "Websites", repos: ["site"] },
    ]);
    expect(constellationsFor(null, ["mot"])).toEqual([]);
  });

  it("frames an area from outside, looking at its centre", () => {
    const view = areaView([{ x: 8, y: 4, z: 0 }, { x: 10, y: 6, z: 0 }]);
    expect(view.target).toEqual({ x: 9, y: 5, z: 0 });
    expect(view.camera.x).toBeGreaterThan(view.target.x);
    expect(view.camera.y).toBeGreaterThan(view.target.y);
    expect(view.camera.z).toBeCloseTo(0);
    const centre = areaView([{ x: 0, y: 3, z: 0 }]);
    expect(centre.camera.z).toBeGreaterThan(0);
    expect(areaView([])).toBeNull();
  });

  it("keeps the tidy mark small and next to its star", () => {
    const off = tidyMarkOffset(1);
    expect(Math.hypot(off.x, off.y, off.z)).toBeLessThan(1);
    expect(tidyMarkOffset(2).x).toBeCloseTo(off.x * 2);
  });
});

function fakeKit() {
  const scene = new THREE.Scene();
  return {
    builders,
    renderer: {
      scene,
      camera: new THREE.PerspectiveCamera(),
      controls: { target: new THREE.Vector3(), update() {}, maxDistance: 100, maxPolarAngle: Math.PI },
      renderer: null,
      reducedMotion: true,
      needsRender: false,
      callback: null,
      clearScene() {
        while (scene.children.length > 0) {
          const child = scene.children[0];
          scene.remove(child);
          disposeObject3D(child);
        }
      },
      setBloomOptions() {},
      registerShadowLight() {},
      setRenderCallback(fn) { this.callback = fn; },
      start() {},
      setQualityTier() {},
      getStats: () => ({}),
    },
    createCharacterController: () => ({
      walkTo() {}, update() {}, dispose() {}, getPosition: () => ({ x: 0, z: 0 }),
    }),
    hoverRepo() {},
    selectRepo() {},
    notifyHintUsed() {},
  };
}

describe("observatory world with real answers", () => {
  let atlas;
  let answers;
  beforeAll(async () => {
    const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
    atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
    answers = buildAnswers(atlas, { referenceDate: "2026-12-24T00:00:00Z", repos });
  });

  it("names constellations in plain words, rings one star and stays flat on repeats", () => {
    const kit = fakeKit();
    observatory.init(atlas, "42", kit);
    const scene = kit.renderer.scene;
    const titles = () => {
      const out = [];
      scene.traverse((o) => { if (o.userData?.builder === "label") out.push(o.userData); });
      return out;
    };
    expect(titles()).toEqual([]);

    observatory.setAnswers(answers);
    const labels = titles();
    expect(labels.map((l) => l.title)).toEqual(answers.areas.map((a) => a.name));
    for (const l of labels) {
      expect(l.subtitle).toBe("");
      expect(l.title).not.toMatch(/confidence|·|%/i);
    }
    const tidy = scene.getObjectByName("observatory-tidy-marks");
    expect(tidy.count).toBe(new Set(answers.tidy.map((t) => t.repo).filter((r) => atlas.nodes.some((n) => n.repoName === r))).size);

    const pick = answers.startHere[0].repo;
    observatory.highlightRepo(pick, { moveCamera: false });
    const ring = scene.getObjectByName("observatory-highlight-ring");
    expect(ring.visible).toBe(true);
    expect(kit.renderer.camera.position.length()).toBeGreaterThan(0);
    const camBefore = kit.renderer.camera.position.clone();
    observatory.highlightRepo(pick, { moveCamera: false });
    expect(kit.renderer.camera.position.equals(camBefore)).toBe(true);

    const area = answers.areas[0];
    observatory.focusArea(area.id);
    expect(kit.renderer.controls.target.length()).toBeGreaterThan(0);
    const arcs = scene.getObjectByName("observatory-constellations");
    expect(arcs.material.uniforms.uFocus.value).toBe(0);

    const count = scene.children.length;
    observatory.setAnswers(answers);
    observatory.setAnswers(answers);
    expect(scene.children.length).toBe(count);
    expect(ring.visible).toBe(true);

    observatory.highlightRepo(null);
    expect(ring.visible).toBe(false);
    kit.renderer.callback?.(0.016, 1);
    observatory.dispose();
    expect(scene.children.length).toBe(0);
  });
});

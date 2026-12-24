// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import { OPTIONAL_MODULE_METHODS, sendAnswersToWorld, validateWorldModule } from "../../src/worlds/contract.js";
import { areaNameOf, buildRepoHints } from "../../src/worlds/kit/answer-hints.js";
import { buildTourSteps, createTour, moveFocus } from "../../src/ui/tour.js";
import { OverlayController } from "../../src/ui/overlay.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let atlas;
let answers;

beforeAll(async () => {
  const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
  atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
  answers = buildAnswers(atlas, { referenceDate: "2026-12-24T00:00:00Z", repos });
});

const SMALL = {
  areas: [
    { id: "a1", name: "Radio tracking", repos: ["mot", "radar"] },
    { id: "a2", name: "Websites", repos: ["site"] },
  ],
  startHere: [{ repo: "mot", kind: "stars", areaId: "a1" }],
  activity: { repos: [
    { repo: "mot", state: "active" },
    { repo: "radar", state: "dormant" },
    { repo: "site", state: "unknown" },
  ] },
  tidy: [{ repo: "radar", issue: "no-readme" }, { repo: "radar", issue: "no-licence" }],
};

describe("world contract", () => {
  it("still accepts worlds without the optional answer methods", () => {
    expect(validateWorldModule({ init() {}, dispose() {} })).toEqual({ ok: true, missing: [] });
    expect(validateWorldModule({ init() {} })).toEqual({ ok: false, missing: ["dispose"] });
    expect(OPTIONAL_MODULE_METHODS).toEqual(expect.arrayContaining(["setAnswers", "focusArea", "highlightRepo", "setYear"]));
  });

  it("hands answers to worlds that take them and skips the rest", () => {
    const world = { init() {}, dispose() {}, setAnswers: vi.fn() };
    expect(sendAnswersToWorld(world, answers)).toBe(true);
    expect(world.setAnswers).toHaveBeenCalledWith(answers);
    expect(sendAnswersToWorld({ init() {}, dispose() {} }, answers)).toBe(false);
    expect(sendAnswersToWorld(world, null)).toBe(false);
    expect(sendAnswersToWorld({ setAnswers: () => { throw new Error("x"); } }, answers)).toBe(false);
  });
});

describe("answer hints", () => {
  it("maps areas, start-here, activity and tidy per repo", () => {
    const hints = buildRepoHints(SMALL);
    expect(hints.get("mot")).toEqual({ areaId: "a1", areaName: "Radio tracking", isStartHere: true, activity: "active", tidyCount: 0 });
    expect(hints.get("radar")).toEqual({ areaId: "a1", areaName: "Radio tracking", isStartHere: false, activity: "dormant", tidyCount: 2 });
    expect(hints.get("site").activity).toBeNull();
    expect(buildRepoHints(null).size).toBe(0);
    expect(areaNameOf(SMALL, "site")).toBe("Websites");
    expect(areaNameOf(SMALL, "nope")).toBeNull();
  });

  it("covers every repo of a real profile with one area", () => {
    const hints = buildRepoHints(answers);
    for (const area of answers.areas) {
      for (const repo of area.repos) expect(hints.get(repo).areaName).toBe(area.name);
    }
    for (const pick of answers.startHere) expect(hints.get(pick.repo).isStartHere).toBe(true);
    for (const h of hints.values()) expect([null, "active", "slowing", "dormant"]).toContain(h.activity);
  });
});

describe("tour focus", () => {
  it("shows the first area with focusArea and only highlights its repo", () => {
    const steps = buildTourSteps(answers);
    expect(steps[0].areaId).toBe(answers.areas[0].id);
    const world = { focusArea: vi.fn(), highlightRepo: vi.fn(), focusRepo: vi.fn() };
    moveFocus(world, steps[0], true);
    expect(world.focusArea).toHaveBeenCalledWith(steps[0].areaId);
    expect(world.highlightRepo).toHaveBeenCalledWith(steps[0].focus, { moveCamera: false });
    expect(world.focusRepo).not.toHaveBeenCalled();
  });

  it("uses highlightRepo without camera moves under reduced motion", () => {
    const steps = buildTourSteps(answers);
    const world = { focusArea: vi.fn(), highlightRepo: vi.fn(), highlightFollowPath: vi.fn() };
    const tour = createTour({ steps, world: () => world, reducedMotion: true, doc: document, setTimer: () => 1, clearTimer: () => {} });
    tour.start();
    expect(world.focusArea).not.toHaveBeenCalled();
    expect(world.highlightRepo).toHaveBeenCalledWith(steps[0].focus, { moveCamera: false });
    tour.stop();
  });

  it("falls back to focusRepo for older worlds", () => {
    const world = { focusRepo: vi.fn() };
    moveFocus(world, { focus: "mot", areaId: "a1" }, true);
    expect(world.focusRepo).toHaveBeenCalledWith("mot");
    moveFocus(world, { focus: "mot", areaId: null }, false);
    expect(world.focusRepo).toHaveBeenCalledTimes(1);
  });
});

describe("inspector", () => {
  it("shows the plain area name and no confidence meter", () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const overlay = OverlayController(root, {});
    const repo = answers.areas[0].repos[0];
    overlay.update({ atlas, answers, profile: "DoHaiSon", selectedRepo: repo });
    overlay.openRepo(repo, "read");
    const card = root.querySelector(".evidence-card");
    expect(card.textContent).toContain(answers.areas[0].name);
    expect(card.querySelector(".confidence-meter")).toBeNull();
    expect(card.textContent).not.toMatch(/confidence/i);
    root.remove();
  });
});

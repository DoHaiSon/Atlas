import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import {
  MAX_OPEN_BOOKS,
  answersFitAtlas,
  hasCobweb,
  openBookSlots,
  planShelves,
  plaqueTitle,
  spineLabel,
  spineLook,
} from "../../src/worlds/library/answers.js";
import { createWorldKit } from "../../src/worlds/kit/index.js";
import library from "../../src/worlds/library/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
let atlas;
let answers;

beforeAll(async () => {
  const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures/DoHaiSon.json")));
  atlas = await buildAtlasFromRaw("DoHaiSon", repos, { disableEmbeddings: true, seed: 42 });
  answers = buildAnswers(atlas, { referenceDate: "2026-12-24T00:00:00Z", repos });
});

const ATLAS = {
  nodes: ["mot", "radar", "site", "old"].map((repoName) => ({ repoName })),
  clusters: [
    { id: 1, repoNames: ["mot", "radar"], keywords: ["mot", "radar"], confidence: 0.8, isDormant: true },
    { id: 2, repoNames: ["site"], isUncertain: false },
    { id: 3, repoNames: ["old"], isUncertain: true },
  ],
};
const ANSWERS = {
  areas: [
    { id: "a1", name: "Radio tracking", repos: ["mot", "radar"] },
    { id: "a2", name: "Websites", repos: ["site", "old"] },
  ],
  startHere: [{ repo: "mot", kind: "stars", areaId: "a1" }],
  activity: { repos: [{ repo: "radar", state: "dormant" }] },
  tidy: [{ repo: "site", issue: "no-readme" }],
};

describe("library shelf plan", () => {
  it("uses areas as shelves and moves start-here books to the tables", () => {
    const plan = planShelves(ATLAS, ANSWERS);
    expect(plan.usesAnswers).toBe(true);
    expect(plan.openBooks).toEqual(["mot"]);
    expect(plan.shelves).toEqual([
      { areaId: "a1", title: "Radio tracking", repoNames: ["radar"], isDormant: false },
      { areaId: "a2", title: "Websites", repoNames: ["site", "old"], isDormant: false },
    ]);
    expect(plan.unsorted).toEqual([]);
    expect(plan.hints.get("site").tidyCount).toBe(1);
  });

  it("falls back to plain shelf numbers without matching answers", () => {
    const plan = planShelves(ATLAS, { areas: [{ id: "x", name: "X", repos: ["other"] }] });
    expect(plan.usesAnswers).toBe(false);
    expect(plan.shelves.map((s) => s.title)).toEqual(["Shelf 1", "Shelf 2"]);
    expect(plan.shelves[0].isDormant).toBe(true);
    expect(plan.unsorted).toEqual(["old"]);
    for (const s of plan.shelves) expect(s.title).not.toMatch(/%|conf|mot/);
  });

  it("only takes answers that cover the same repos", () => {
    expect(answersFitAtlas(ATLAS, ANSWERS)).toBe(true);
    expect(answersFitAtlas(ATLAS, { areas: [{ id: "a", repos: ["mot"] }] })).toBe(false);
    expect(answersFitAtlas(ATLAS, null)).toBe(false);
  });

  it("caps open books and spreads them over both tables", () => {
    const many = { ...ANSWERS, startHere: "mot radar site old mot".split(" ").map((repo) => ({ repo })) };
    expect(planShelves(ATLAS, many).openBooks).toEqual(["mot", "radar", "site", "old"]);
    const slots = openBookSlots(MAX_OPEN_BOOKS + 2);
    expect(slots).toHaveLength(MAX_OPEN_BOOKS);
    expect(slots.filter((s) => s.desk === 0)).toHaveLength(3);
    expect(slots.filter((s) => s.desk === 1).map((s) => s.offset)).toEqual([-0.43, 0.43]);
    expect(openBookSlots(0)).toEqual([]);
  });

  it("gives each activity state its own look and tidy repos a torn label", () => {
    expect(spineLook("active").lightness).toBeGreaterThan(0);
    expect(spineLook("slowing")).toEqual(spineLook(null));
    expect(spineLook("dormant")).toMatchObject({ faded: true, dust: true });
    expect(spineLabel(0)).toBe("label");
    expect(spineLabel(2)).toBe("torn");
    expect(hasCobweb("radar")).toBe(hasCobweb("radar"));
    expect(plaqueTitle("A very long area name that does not fit")).toHaveLength(24);
  });
});

describe("library world with answers", () => {
  it("builds shelves per area, opens start-here books and cleans up", () => {
    const kit = createWorldKit(null);
    library.init(atlas, 42, kit);
    library.setAnswers(answers);
    const scene = kit.renderer.scene;
    const plaques = [];
    scene.traverse((o) => {
      if (o.userData?.builder === "label") plaques.push(o.userData.title);
    });
    expect(plaques).toEqual(expect.arrayContaining(answers.areas.map((a) => a.name)));
    for (const t of plaques) expect(t).not.toMatch(/%|confidence|vol\./);

    const open = answers.startHere.map((p) => p.repo);
    const pages = scene.getObjectByName("books-pages");
    expect(pages.count).toBe(atlas.nodes.length + open.length);
    const tidyRepos = new Set(answers.tidy.map((t) => t.repo).filter((r) => !open.includes(r)));
    expect(scene.getObjectByName("books-labels").count).toBe(atlas.nodes.length - open.length);
    const dormant = answers.activity.repos.filter((r) => r.state === "dormant" && !open.includes(r.repo));
    expect(scene.getObjectByName("books-dust-caps").count).toBe(dormant.length);
    expect(tidyRepos.size).toBeGreaterThan(0);

    library.focusArea(answers.areas[0].id);
    library.highlightRepo(open[0], { moveCamera: false });
    expect(scene.getObjectByName("book-focus-halo").visible).toBe(true);
    expect(scene.getObjectByName("books-matched").count).toBe(1);
    library.highlightRepo(null);
    expect(scene.getObjectByName("book-focus-halo").visible).toBe(false);

    const before = scene.children.length;
    library.setAnswers(answers);
    expect(scene.children.length).toBe(before);

    library.dispose();
    expect(scene.children.length).toBe(0);
    kit.dispose?.();
  });
});

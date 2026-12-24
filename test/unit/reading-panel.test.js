// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildAtlasFromRaw } from "../../src/semantic/index.js";
import { buildAnswers } from "../../src/semantic/answers.js";
import { setLang, t } from "../../src/i18n/index.js";
import { ReadingPanel, SECTION_IDS, renderReadingSections } from "../../src/ui/reading-panel.js";
import { TourCaption, buildTourSteps, createTour } from "../../src/ui/tour.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const REF = "2026-12-24T00:00:00Z";
const PROFILES = ["DoHaiSon", "karpathy", "simonw", "jgm", "BurntSushi"];
const answersBy = {};

beforeAll(async () => {
  for (const name of PROFILES) {
    const { repos } = JSON.parse(readFileSync(join(ROOT, "benchmarks/fixtures", `${name}.json`)));
    const atlas = await buildAtlasFromRaw(name, repos, { disableEmbeddings: true, seed: 42 });
    answersBy[name] = buildAnswers(atlas, { referenceDate: REF, repos });
  }
  const published = JSON.parse(readFileSync(join(ROOT, "public/data/karpathy.atlas.json")));
  answersBy.karpathyPublished = buildAnswers(published);
});

afterEach(async () => {
  document.body.replaceChildren();
  await setLang("en");
});

describe("area names", () => {
  it("never repeat, and karpathy gets one Neural networks area", () => {
    for (const key of Object.keys(answersBy)) {
      const names = answersBy[key].areas.map((a) => a.name);
      expect(new Set(names).size, key).toBe(names.length);
    }
    for (const key of ["karpathy", "karpathyPublished"]) {
      const neural = answersBy[key].areas.filter((a) => a.name.startsWith("Neural networks"));
      expect(neural.map((a) => a.name)).toEqual(["Neural networks"]);
    }
  });
});

describe("reading panel", () => {
  for (const name of ["DoHaiSon", "karpathy"]) {
    it(`renders the five sections for ${name} with repo links`, () => {
      const answers = answersBy[name];
      const root = renderReadingSections(answers, document);
      const sections = [...root.querySelectorAll(":scope > section")];
      expect(sections.map((s) => s.dataset.section)).toEqual(SECTION_IDS);
      for (const s of sections) {
        const h = s.querySelector("h3");
        expect(s.getAttribute("aria-labelledby")).toBe(h.id);
        expect(h.textContent.length).toBeGreaterThan(0);
      }
      const areaItems = root.querySelectorAll('[data-section="areas"] li');
      expect(areaItems.length).toBe(answers.areas.length);
      const links = [...root.querySelectorAll("a")];
      expect(links.length).toBeGreaterThan(5);
      for (const a of links) {
        expect(a.href).toMatch(/^https:\/\/github\.com\//);
        expect(a.rel).toBe("noopener");
      }
      const picks = root.querySelectorAll('[data-section="start"] li a');
      expect([...picks].map((a) => a.dataset.repo)).toEqual(answers.startHere.map((p) => p.repo));

      const groups = [...root.querySelectorAll('[data-section="tidy"] details')];
      expect(groups.length).toBe(new Set(answers.tidy.map((i) => i.issue)).size);
      for (const d of groups) {
        expect(d.open).toBe(false);
        const n = answers.tidy.filter((i) => i.issue === d.dataset.issue).length;
        expect(d.querySelector("summary").textContent).toContain(`(${n})`);
      }
      const text = root.textContent;
      expect(text).not.toMatch(/cluster|confidence|tf-?idf/i);
    });
  }

  it("shows Vietnamese headings and keeps area names as they are", async () => {
    await setLang("vi");
    const answers = answersBy.DoHaiSon;
    const root = renderReadingSections(answers, document);
    expect(root.querySelector('[data-section="areas"] h3').textContent).toBe(t("rp.areas.title"));
    expect(t("rp.areas.title")).not.toBe("What they work on");
    const names = [...root.querySelectorAll('[data-section="areas"] .rp-name')].map((n) => n.textContent);
    expect(names).toEqual(answers.areas.map((a) => a.name));
  });

  it("opens, closes on Esc and gives focus back", () => {
    const trigger = document.createElement("button");
    const host = document.createElement("div");
    document.body.append(trigger, host);
    const onStartTour = vi.fn();
    const panel = ReadingPanel(host, { onStartTour });
    panel.setAnswers(answersBy.DoHaiSon);
    panel.open(trigger);
    expect(panel.isOpen()).toBe(true);
    expect(document.activeElement.id).toBe("rp-title");
    host.querySelector(".rp-tour-btn").click();
    expect(onStartTour).toHaveBeenCalledOnce();
    document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(panel.isOpen()).toBe(false);
    expect(document.activeElement).toBe(trigger);
    panel.destroy();
  });
});

describe("guided tour", () => {
  const fakeTimers = () => {
    const queue = [];
    return {
      queue,
      setTimer: (fn) => {
        queue.push(fn);
        return queue.length;
      },
      clearTimer: () => {},
      fire: () => queue.shift()?.(),
    };
  };

  it("builds one step per answer, in order", () => {
    const steps = buildTourSteps(answersBy.DoHaiSon);
    expect(steps.map((s) => s.id)).toEqual(SECTION_IDS);
    for (const s of steps) expect(s.caption.length).toBeGreaterThan(0);
    expect(steps[1].focus).toBe(answersBy.DoHaiSon.startHere[0].repo);
  });

  it("visits the steps in order, then ends", () => {
    const steps = buildTourSteps(answersBy.DoHaiSon);
    const world = { focusRepo: vi.fn(), highlightFollowPath: vi.fn() };
    const timers = fakeTimers();
    const seen = [];
    const onEnd = vi.fn();
    const tour = createTour({ steps, world: () => world, onStep: (s) => seen.push(s.id), onEnd, doc: document, ...timers });
    tour.start();
    for (let i = 0; i < steps.length; i += 1) timers.fire();
    expect(seen).toEqual(SECTION_IDS);
    expect(onEnd).toHaveBeenCalledWith("done");
    expect(world.focusRepo).toHaveBeenCalledWith(steps[0].focus);
    expect(world.highlightFollowPath).toHaveBeenLastCalledWith([]);
  });

  it("stops on Esc and on any other input, but not on its own Stop button", () => {
    const steps = buildTourSteps(answersBy.karpathy);
    const host = document.createElement("div");
    document.body.appendChild(host);
    let tour;
    const caption = TourCaption(host, () => tour.stop("stop"));
    const onEnd = vi.fn();
    tour = createTour({ steps, onEnd, doc: document, ignore: caption.element, onStep: caption.show, ...fakeTimers() });
    tour.start();
    expect(caption.element.hidden).toBe(false);
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(onEnd).toHaveBeenLastCalledWith("esc");
    expect(tour.running()).toBe(false);

    tour = createTour({ steps, onEnd, doc: document, ignore: caption.element, onStep: caption.show, ...fakeTimers() });
    tour.start();
    caption.element.querySelector(".tour-stop").dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(tour.running()).toBe(true);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(onEnd).toHaveBeenLastCalledWith("input");
  });

  it("keeps the camera still with reduced motion", () => {
    const steps = buildTourSteps(answersBy.DoHaiSon);
    const world = { focusRepo: vi.fn(), highlightFollowPath: vi.fn() };
    const timers = fakeTimers();
    const tour = createTour({ steps, world: () => world, reducedMotion: true, doc: document, ...timers });
    tour.start();
    timers.fire();
    expect(world.focusRepo).not.toHaveBeenCalled();
    expect(world.highlightFollowPath).toHaveBeenCalledWith(steps[0].repos);
    tour.stop();
  });
});

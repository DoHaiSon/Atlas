// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { buildAnswers } from "../../src/semantic/answers.js";
import { HoverTip, RepoCard, cardData, oneLine, tipData } from "../../src/ui/repo-card.js";

const atlas = JSON.parse(readFileSync(join(process.cwd(), "public/data/DoHaiSon.atlas.json"), "utf8"));
const answers = buildAnswers(atlas, { referenceDate: atlas.generatedAt });

describe("item card data", () => {
  it("shows a repo's area, activity, start-here mark, one line and links", () => {
    const pick = answers.startHere[0].repo;
    const data = cardData({ id: pick, kind: "repo" }, atlas, answers);
    expect(data.title).toBe(pick);
    expect(data.startHere).toBe(true);
    expect(data.area).toBeTruthy();
    expect(["active", "slowing", "dormant", null]).toContain(data.activity);
    expect(data.links[0]).toMatchObject({ key: "card.repo" });
    expect(data.links[0].href).toMatch(/^https:\/\/github\.com\//);
  });

  it("adds a homepage link only when it is a web address", () => {
    const node = { ...atlas.nodes[0], homepage: "https://example.org/x" };
    const one = { ...atlas, nodes: [node] };
    expect(cardData({ id: node.repoName, kind: "repo" }, one, answers).links.map((l) => l.key)).toContain("card.homepage");
    const bad = { ...atlas, nodes: [{ ...node, homepage: "javascript:alert(1)" }] };
    expect(cardData({ id: node.repoName, kind: "repo" }, bad, answers).links.map((l) => l.key)).not.toContain("card.homepage");
  });

  it("shows an area with its count and best repo", () => {
    const area = answers.areas[0];
    const data = cardData({ id: area.id, kind: "area" }, atlas, answers);
    expect(data).toMatchObject({ kind: "area", title: area.name, count: area.repoCount });
    expect(data.links[0]).toMatchObject({ key: "card.best", label: area.bestRepo });
  });

  it("returns null for unknown items and keeps tooltips to one line", () => {
    expect(cardData({ id: "nope", kind: "repo" }, atlas, answers)).toBeNull();
    expect(cardData({ id: "nope", kind: "area" }, atlas, answers)).toBeNull();
    expect(oneLine("First sentence. Second one.")).toBe("First sentence.");
    expect(oneLine("x".repeat(200), 20)).toHaveLength(20);
    const tip = tipData({ id: answers.areas[0].id, kind: "area" }, atlas, answers);
    expect(tip.title).toBe(answers.areas[0].name);
  });
});

describe("related repos on the card", () => {
  it("keeps up to five known repos with their first reason and opens one on click", () => {
    const names = atlas.nodes.map((n) => n.repoName);
    const self = names[0];
    const related = [
      { repo: self, reasons: ["self"] },
      { repo: "not-a-repo", reasons: ["x"] },
      ...names.slice(1, 8).map((repo, i) => ({ repo, reasons: [`reason ${i}`, "more"] })),
    ];
    const data = cardData({ id: self, kind: "repo" }, atlas, answers, { related });
    expect(data.related).toHaveLength(5);
    expect(data.related[0]).toEqual({ repo: names[1], reason: "reason 0" });
    expect(cardData({ id: self, kind: "repo" }, atlas, answers).related).toEqual([]);

    const host = document.createElement("div");
    const onPickRelated = vi.fn();
    const card = RepoCard(host, { onPickRelated });
    card.show(data);
    const buttons = host.querySelectorAll(".item-card-rel");
    expect(buttons).toHaveLength(5);
    expect(buttons[0].textContent).toBe(`${names[1]}: reason 0`);
    buttons[1].click();
    expect(onPickRelated).toHaveBeenCalledWith(names[2]);
  });
});

describe("item card and tooltip", () => {
  it("renders, opens details and closes", () => {
    const host = document.createElement("div");
    const onDetails = vi.fn();
    const onClose = vi.fn();
    const card = RepoCard(host, { onDetails, onClose });
    const pick = answers.startHere[0].repo;
    card.show(cardData({ id: pick, kind: "repo" }, atlas, answers));
    expect(card.isOpen()).toBe(true);
    expect(host.querySelector(".item-card-title").textContent).toBe(pick);
    expect(host.querySelector(".item-card-link").target).toBe("_blank");
    host.querySelector(".item-card-more").click();
    expect(onDetails).toHaveBeenCalledWith(pick);
    host.querySelector(".item-card-close").click();
    expect(onClose).toHaveBeenCalled();
    expect(card.isOpen()).toBe(false);

    const tip = HoverTip(host);
    tip.show({ title: "A", line: "" }, { x: 10, y: 10 });
    expect(tip.element.hidden).toBe(false);
    tip.show(null);
    expect(tip.element.hidden).toBe(true);
  });
});

describe("homepage through the pipeline", () => {
  it("keeps a repo's homepage on its node for the card", async () => {
    const { buildAtlasFromRaw } = await import("../../src/semantic/index.js");
    const repos = [
      { name: "site", description: "My site", homepage: "https://example.org", topics: ["blog"], pushedAt: "2026-01-01T00:00:00Z", readme: "A blog site built with jekyll." },
      { name: "tool", description: "A tool", topics: ["cli"], pushedAt: "2026-01-01T00:00:00Z", readme: "Command line tool in rust." },
    ];
    const built = await buildAtlasFromRaw("someone", repos, { disableEmbeddings: true });
    const node = built.nodes.find((n) => n.repoName === "site");
    expect(node.homepage).toBe("https://example.org");
    expect(built.nodes.find((n) => n.repoName === "tool").homepage).toBeNull();
    const data = cardData({ id: "site", kind: "repo" }, built, null);
    expect(data.links.map((l) => l.key)).toEqual(["card.repo", "card.homepage"]);
  });
});

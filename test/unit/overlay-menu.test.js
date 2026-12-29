// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverlayController } from "../../src/ui/overlay.js";

let root;
let overlay;

beforeEach(() => {
  localStorage.clear();
  root = document.createElement("div");
  document.body.appendChild(root);
});

afterEach(() => {
  overlay?.destroy();
  root.remove();
  vi.useRealTimers();
});

const key = (k, target = document.body) => target.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));

describe("world overlay menu", () => {
  it("has no top bar, only one round menu button", () => {
    overlay = OverlayController(root, {});
    expect(root.querySelector(".hud-top, .hud-actions, .hud-brand-stack")).toBeNull();
    const btn = root.querySelector("button.hud-menu-btn");
    expect(btn.getAttribute("aria-label")).toBe("Menu");
    expect(btn.getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector("#hud-menu").hidden).toBe(true);
  });

  it("lists every action and opens, closes with the button, M and Esc", () => {
    overlay = OverlayController(root, {});
    const btn = root.querySelector(".hud-menu-btn");
    const menu = root.querySelector("#hud-menu");
    btn.click();
    expect(menu.hidden).toBe(false);
    expect(btn.getAttribute("aria-expanded")).toBe("true");
    const labels = [...menu.querySelectorAll(".menu-item-label")].map((s) => s.textContent);
    for (const label of ["Public username", "Token", "Drop file", "Copy link", "Save image"]) {
      expect(labels).toContain(label);
    }
    for (const label of ["Read", "List view", "Journal", "What the signs mean"]) {
      expect(labels).not.toContain(label);
    }
    expect(menu.querySelector("#lang")).toBeTruthy();
    for (const id of ["hud-world-select", "hud-quality-select"]) expect(menu.querySelector(`#${id}`)).toBeNull();
    expect(menu.querySelector(".theme-btn")).toBeTruthy();
    key("Escape");
    expect(menu.hidden).toBe(true);
    expect(document.activeElement).toBe(btn);
    key("m");
    expect(menu.hidden).toBe(false);
    key("M");
    expect(menu.hidden).toBe(true);
  });

  it("ignores M while typing", () => {
    overlay = OverlayController(root, {});
    const input = document.createElement("input");
    root.appendChild(input);
    key("m", input);
    expect(root.querySelector("#hud-menu").hidden).toBe(true);
  });

  it("runs an action and closes the sheet", () => {
    const onSaveImage = vi.fn(async () => true);
    overlay = OverlayController(root, { onSaveImage });
    const btn = root.querySelector(".hud-menu-btn");
    const item = (label) => [...root.querySelectorAll(".menu-item")].find((b) => b.textContent === label);
    btn.click();
    expect(item("New world")).toBeUndefined();
    item("Save image").click();
    expect(onSaveImage).toHaveBeenCalled();
    expect(root.querySelector("#hud-menu").hidden).toBe(true);
    expect(item("Copy link")).toBeTruthy();
    btn.click();
    item("Drop file").click();
    expect(root.querySelector("#hud-menu").hidden).toBe(true);
    expect(root.querySelector('.drawer input[type="file"]')).toBeTruthy();
  });
});

describe("world footer", () => {
  it("is one line with the profile and a few links", () => {
    overlay = OverlayController(root, {});
    overlay.update({ profile: "DoHaiSon" });
    const foot = root.querySelector("footer.world-foot");
    expect(foot.querySelector(".foot-app").textContent).toBe("Atlas");
    expect(foot.querySelector(".foot-where").textContent).toBe("@DoHaiSon");
    const links = [...foot.querySelectorAll("a")].map((a) => a.textContent);
    expect(links).toEqual(["How it works", "About", "Disclaimer", "© 2026 Do Hai Son"]);
    expect(foot.querySelector(".foot-author").getAttribute("href")).toBe("https://dohaison.github.io/");
  });
});

describe("hint", () => {
  it("shows on the first visit, fades by itself, and stays away after", () => {
    vi.useFakeTimers();
    overlay = OverlayController(root, {});
    const hint = root.querySelector(".hud-hint");
    expect(hint.classList.contains("is-hidden")).toBe(false);
    vi.advanceTimersByTime(8000);
    expect(hint.classList.contains("is-hidden")).toBe(true);
    overlay.destroy();
    root.replaceChildren();
    overlay = OverlayController(root, {});
    expect(root.querySelector(".hud-hint").hidden).toBe(true);
  });
});

describe("inspector and group analysis drawers", () => {
  const sampleAtlas = {
    profile: "demo",
    usedEmbeddings: true,
    clusters: [
      {
        id: 0,
        areaId: "area-1",
        label: "Core tools",
        keywords: ["cli", "parser"],
        confidence: 0.82,
        repoNames: ["alpha", "beta"],
        bridgeRepos: ["beta"],
      },
    ],
    nodes: [
      {
        repoName: "alpha",
        clusterId: 0,
        stars: 42,
        forks: 7,
        language: "Rust",
        size: 512,
        commitCount: 18,
        openIssues: 3,
        createdAt: "2023-02-10T00:00:00Z",
        pushedAt: "2025-11-01T00:00:00Z",
        license: "MIT",
        typeLabel: "cli",
      },
      {
        repoName: "beta",
        clusterId: 0,
        stars: 10,
        forks: 2,
        language: "JavaScript",
        size: 2048,
        commitCount: 5,
        openIssues: 1,
        createdAt: "2024-06-15T00:00:00Z",
        pushedAt: "2026-01-20T00:00:00Z",
        typeLabel: "library",
        isBridge: true,
      },
    ],
    stats: {
      totalStars: { value: 9999, source: "github", complete: true },
      totalForks: { value: 888, source: "github", complete: true },
      followers: { value: 777, source: "github", complete: true },
      publicRepos: { value: 50, source: "github", complete: true },
      rank: { available: true, level: "S" },
      topLanguages: [],
    },
  };

  const sampleAnswers = {
    areas: [
      {
        id: "area-1",
        name: "Core tools",
        summary: "CLI utilities and parsers.",
        repos: ["alpha", "beta"],
        repoCount: 2,
        clusterIds: [0],
        bestRepo: "alpha",
      },
    ],
    urls: {
      alpha: "https://github.com/demo/alpha",
      beta: "https://github.com/demo/beta",
    },
  };

  it("shows only single-repo stats when opening a repo in read mode", () => {
    overlay = OverlayController(root, {});
    overlay.update({ profile: "demo", atlas: sampleAtlas, answers: sampleAnswers });
    overlay.openRepo("alpha", "read");

    const text = root.querySelector(".drawer").textContent;
    expect(text).toContain("Repository stats");
    expect(text).toContain("42");
    expect(text).toContain("7");
    expect(text).toContain("Rust");
    expect(text).toContain("512 KB");
    expect(text).not.toContain("Profile snapshot");
    expect(text).not.toContain("Followers");
    expect(text).not.toContain("9,999");
    expect(text).not.toContain("777");
  });

  it("renders the full Group Analysis drawer when opening an area", () => {
    overlay = OverlayController(root, {});
    overlay.update({ profile: "demo", atlas: sampleAtlas, answers: sampleAnswers });
    overlay.openArea("area-1");

    const drawer = root.querySelector(".drawer");
    const text = drawer.textContent;
    expect(text).toContain("Core tools");
    expect(text).toContain("Method:");
    expect(text).toContain("Confidence:");
    expect(text).toContain("82%");
    expect(text).toContain("cli");
    expect(text).toContain("parser");
    expect(text).toContain("52");
    expect(text).toContain("9");
    expect(text).toContain("Timeline");
    expect(text).toContain("alpha");
    expect(text).toContain("beta");
  });
});

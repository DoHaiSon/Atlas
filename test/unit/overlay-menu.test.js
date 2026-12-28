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

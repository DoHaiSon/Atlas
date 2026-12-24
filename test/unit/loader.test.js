// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loaderHtml } from "../../src/shell.js";
import { loaderArtSvg } from "../../src/ui/loader-art.js";
import { LoaderController } from "../../src/ui/loader.js";

function mount() {
  document.body.innerHTML = loaderHtml();
  const root = document.getElementById("atlas-loader");
  return { root, loader: LoaderController(root) };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("Loader animation markup", () => {
  it("ships the animation in the static loader, hidden from screen readers", () => {
    const { root } = mount();
    const art = root.querySelector(".loader-art");
    expect(art.getAttribute("aria-hidden")).toBe("true");
    expect(art.querySelector("svg.loader-art-svg")).toBeTruthy();
    expect(root.querySelectorAll("[data-stage]").length).toBe(4);
  });

  it("needs no inline style or script, so the private page CSP allows it", () => {
    const svg = loaderArtSvg();
    expect(svg).not.toMatch(/style=|<style|<script|on[a-z]+=|https?:\/\/(?!www\.w3\.org)/i);
    expect(svg.length).toBeLessThan(8000);
  });

  it("has a still version for reduced motion in the stylesheet", () => {
    const css = readFileSync("src/ui/style.css", "utf8");
    const reduce = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduce).toContain(".loader-art-svg * { animation: none !important;");
  });
});

describe("LoaderController stage wiring", () => {
  it("points the animation at the stage in progress and fills the bar from real progress", () => {
    const { root, loader } = mount();
    const progress = root.querySelector('[data-role="progress"]');
    loader.show({ username: "octocat" });
    expect(root.dataset.stage).toBe("repos");
    expect(progress.value).toBe(8);

    loader.setStage("repos", "running", { progress: 0.5 });
    expect(root.dataset.stage).toBe("repos");
    expect(progress.value).toBe(13);

    loader.setStage("repos", "done", { count: 12 });
    loader.setStage("readmes", "running", { progress: 0.4 });
    expect(root.dataset.stage).toBe("readmes");
    expect(progress.value).toBe(35);
    expect(root.querySelector('[data-stage="repos"] [data-role="detail"]').textContent).toBe("12");

    loader.setStage("readmes", "done");
    loader.setStage("grouping", "running");
    expect(root.dataset.stage).toBe("grouping");

    loader.setStage("grouping", "done", { clusters: 4 });
    loader.setStage("world", "running");
    expect(root.dataset.stage).toBe("world");

    loader.setStage("world", "done");
    expect(root.dataset.stage).toBe("done");
    expect(progress.value).toBe(100);
    expect(root.querySelector('[data-role="pct"]').textContent).toBe("100%");
  });

  it("marks a failed stage and resets on show", () => {
    const { root, loader } = mount();
    loader.show();
    loader.setStage("repos", "failed");
    expect(root.dataset.stage).toBe("repos");
    expect(root.querySelector('[data-stage="repos"]').dataset.status).toBe("failed");
    loader.show();
    expect(root.querySelector('[data-stage="repos"]').dataset.status).toBe("pending");
    expect(root.dataset.stage).toBe("repos");
  });

  it("keeps Cancel and the rate-limit fallback buttons working", () => {
    const { root, loader } = mount();
    const onCancel = vi.fn();
    loader.show({ onCancel });
    root.querySelector('[data-role="cancel"]').click();
    expect(onCancel).toHaveBeenCalledOnce();

    const onDropFile = vi.fn();
    const onUseToken = vi.fn();
    loader.showError({ kind: "rate_limit", rateLimit: { remaining: 0, limit: 60 } }, { onRetry() {}, onUseToken, onDropFile });
    expect(root.dataset.state).toBe("error");
    expect(root.querySelector('[data-role="rate"]').textContent).toContain("0/60");
    const buttons = [...root.querySelectorAll(".loader-error .btn")];
    buttons.find((b) => /Drop a file/.test(b.textContent)).click();
    buttons.find((b) => /Use a token/.test(b.textContent)).click();
    expect(onDropFile).toHaveBeenCalledOnce();
    expect(onUseToken).toHaveBeenCalledOnce();
  });
});

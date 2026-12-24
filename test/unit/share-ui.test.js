// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildSnapshot } from "../../src/share/snapshot.js";
import { loadProfileInput, markPrivateRepos, parseProfileFile, validateExportJson } from "../../src/semantic/input-loader.js";
import { OverlayController } from "../../src/ui/overlay.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const sample = (name) => JSON.parse(readFileSync(join(ROOT, "public/data", `${name}.atlas.json`), "utf8"));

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
  vi.unstubAllGlobals();
});

const labels = () => [...root.querySelectorAll("#hud-menu .menu-item:not([hidden]) span")].map((s) => s.textContent);

describe("share snapshot loading", () => {
  it("opens a snapshot object and a dropped snapshot file without any network", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("no network")));
    vi.stubGlobal("fetch", fetchSpy);
    const snap = buildSnapshot(sample("DoHaiSon"), { view: { year: 2023 }, play: true, sharedAt: "2026-12-24T00:00:00Z" });
    const a = await loadProfileInput({ mode: "snapshot", snapshotData: snap, fetchImpl: fetchSpy });
    expect(a.source).toBe("snapshot");
    expect(a.atlas.nodes.length).toBe(26);
    expect(a.snapshot).toMatchObject({ username: "DoHaiSon", play: true, view: { year: 2023 } });
    expect(parseProfileFile(snap)).toMatchObject({ ok: true, format: "snapshot" });
    const b = await loadProfileInput({ mode: "file", fileData: snap, fetchImpl: fetchSpy });
    expect(b.source).toBe("snapshot");
    expect(fetchSpy).not.toHaveBeenCalled();
    await expect(loadProfileInput({ mode: "snapshot", snapshotData: { atlasSnapshot: 1, u: "x" } }))
      .rejects.toMatchObject({ kind: "invalid_file" });
  });

  it("marks private repos from token and file data", () => {
    const atlas = { nodes: [{ repoName: "open" }, { repoName: "secret" }] };
    markPrivateRepos(atlas, [{ name: "open" }, { name: "secret", private: true }]);
    expect(atlas.nodes.map((n) => Boolean(n.private))).toEqual([false, true]);
    const file = validateExportJson({ username: "me", repos: [{ name: "x", private: true }] });
    expect(file.normalized.repos[0].private).toBe(true);
  });
});

describe("share menu", () => {
  it("shows snapshot options only for loaded profiles, private names only when there are private repos", () => {
    overlay = OverlayController(root, {});
    overlay.update({ source: "sample", profile: "DoHaiSon" });
    expect(labels()).not.toContain("Play on open");
    expect(labels()).not.toContain("Download snapshot");
    overlay.update({ source: "token", hasPrivate: false, atlas: {} });
    expect(labels()).toContain("Play on open");
    expect(labels()).toContain("Download snapshot");
    expect(labels()).not.toContain("Include private repo names");
    overlay.update({ hasPrivate: true });
    expect(labels()).toContain("Include private repo names");
  });

  it("passes the options to Share, and says when the link is too long", async () => {
    const onShare = vi.fn(async () => ({ url: null, tooLong: true, snapshot: true }));
    const onDownloadSnapshot = vi.fn(() => true);
    overlay = OverlayController(root, { onShare, onDownloadSnapshot });
    overlay.update({ source: "token", hasPrivate: true, atlas: {} });
    const rows = [...root.querySelectorAll(".check-row")];
    rows.find((r) => r.textContent === "Play on open").querySelector("input").click();
    const copy = [...root.querySelectorAll(".menu-item")].find((b) => b.textContent === "Copy link");
    copy.click();
    await new Promise((r) => setTimeout(r, 0));
    expect(onShare).toHaveBeenCalledWith({ play: true, includePrivate: false });
    const note = root.querySelector(".share-note");
    expect(note.hidden).toBe(false);
    expect(note.textContent).toMatch(/Too long/);
    [...root.querySelectorAll(".menu-item")].find((b) => b.textContent === "Download snapshot").click();
    expect(onDownloadSnapshot).toHaveBeenCalledWith({ play: true, includePrivate: false });

    // A new profile turns private names off again.
    const priv = rows.find((r) => r.textContent === "Include private repo names").querySelector("input");
    priv.checked = true;
    overlay.update({ atlas: { other: true } });
    expect(priv.checked).toBe(false);
  });

  it("shows the snapshot line and a live profile link in the footer", () => {
    overlay = OverlayController(root, {});
    overlay.update({ source: "snapshot", profile: "DoHaiSon", snapshot: { sharedAt: "2026-12-24T00:00:00Z" }, liveUrl: "https://x.test/Atlas/#profile=DoHaiSon" });
    const foot = root.querySelector(".world-foot");
    expect(foot.querySelector(".foot-where").textContent).toMatch(/^Snapshot of @DoHaiSon, /);
    expect(foot.querySelector(".foot-live").getAttribute("href")).toBe("https://x.test/Atlas/#profile=DoHaiSon");
    overlay.update({ source: "public", snapshot: null, liveUrl: null });
    expect(foot.querySelector(".foot-live")).toBeNull();
  });
});

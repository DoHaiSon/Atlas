// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadProfileInput, parseProfileFile, readProfileFile } from "../../src/semantic/input-loader.js";
import { EXPORT_CMD, OverlayController } from "../../src/ui/overlay.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixtureText = (name) => readFileSync(join(ROOT, "test/fixtures", name), "utf8");
const fixture = (name) => JSON.parse(fixtureText(name));
const OLD_FORMAT = {
  username: "offline-tester",
  repos: [
    { name: "alpha-cli", description: "CLI utility", readme: "Command line tool usage" },
    { name: "beta-web", description: "Web dashboard", readme: "Interactive web app" },
  ],
};

let fetchSpy;
beforeEach(() => {
  fetchSpy = vi.fn(() => Promise.reject(new Error("network not allowed")));
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("parseProfileFile", () => {
  it("accepts one swarm.json page and a --slurp array", () => {
    const single = parseProfileFile(fixture("swarm-single.json"));
    expect(single).toMatchObject({ ok: true, format: "swarm", warnings: [] });
    const pages = parseProfileFile(fixture("swarm-pages.json"));
    expect(pages.ok).toBe(true);
    expect(pages.normalized.repos).toHaveLength(7);
  });

  it("still accepts the old atlas-input.json", () => {
    expect(parseProfileFile(OLD_FORMAT)).toMatchObject({ ok: true, format: "export" });
  });

  it("passes on warnings when pages are missing", () => {
    const data = fixture("swarm-single.json");
    data.data.viewer.repositories.pageInfo = { hasNextPage: true, endCursor: "x" };
    const res = parseProfileFile(data);
    expect(res.ok).toBe(true);
    expect(res.warnings.join(" ")).toMatch(/More repositories/);
  });

  it("reports bad files", () => {
    expect(readProfileFile("{not json").errors).toEqual(["File is not valid JSON."]);
    expect(parseProfileFile([1, 2]).ok).toBe(false);
    expect(parseProfileFile({ hello: "world" }).errors[0]).toMatch(/GraphQL/);
    expect(parseProfileFile({ username: "x" }).errors.join(" ")).toMatch(/repos/);
  });
});

describe("file mode loading", () => {
  it("builds from swarm.json with zero network calls", async () => {
    const res = await loadProfileInput({
      mode: "file",
      fileData: fixture("swarm-pages.json"),
      includeForks: true,
      fetchImpl: fetchSpy,
    });
    expect(res.source).toBe("file");
    expect(res.atlas.repoCount).toBe(7);
    expect(res.atlas.stats.topLanguages.length).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects a bad file with invalid_file", async () => {
    await expect(loadProfileInput({ mode: "file", fileData: { hello: 1 }, fetchImpl: fetchSpy }))
      .rejects.toMatchObject({ kind: "invalid_file" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("File tab", () => {
  function openFileTab() {
    const root = document.createElement("div");
    document.body.appendChild(root);
    const onLoadProfile = vi.fn();
    const overlay = OverlayController(root, { onLoadProfile });
    overlay.openLoadDrawer("file");
    const form = root.querySelector("form.drawer-form");
    const input = form.querySelector('input[type="file"]');
    const drop = async (name, text) => {
      // jsdom's File has no text(); a browser File does.
      const file = { name, type: "application/json", text: async () => text };
      Object.defineProperty(input, "files", { value: [file], configurable: true });
      input.dispatchEvent(new Event("change"));
      await vi.waitFor(() => {
        const box = form.querySelector(".validation-box");
        const submit = form.querySelector('button[type="submit"]');
        if (submit.disabled && box.hidden) throw new Error("not read yet");
      });
    };
    return { root, form, drop, onLoadProfile, overlay };
  }

  it("shows the gh command with a Copy button", () => {
    const { form, overlay } = openFileTab();
    const lines = [...form.querySelectorAll(".export-cmd")].map((c) => c.textContent);
    expect(lines.join("\n")).toBe(EXPORT_CMD);
    expect(EXPORT_CMD).toContain("https://dohaison.github.io/Atlas/swarm.graphql");
    expect(EXPORT_CMD).toContain("gh api graphql --paginate --slurp -F query=@swarm.graphql > swarm.json");
    expect(form.querySelector(".export-box button")).toBeTruthy();
    overlay.destroy();
  });

  it.each(["swarm-single.json", "swarm-pages.json"])("loads %s from a drop", async (name) => {
    const { form, drop, onLoadProfile, overlay } = openFileTab();
    await drop(name, fixtureText(name));
    const submit = form.querySelector('button[type="submit"]');
    expect(submit.disabled).toBe(false);
    form.dispatchEvent(new Event("submit", { cancelable: true }));
    expect(onLoadProfile).toHaveBeenCalledWith(expect.objectContaining({ mode: "file", fileData: fixture(name) }));
    expect(fetchSpy).not.toHaveBeenCalled();
    overlay.destroy();
  });

  it("loads the old format and shows errors for a bad file", async () => {
    const { form, drop, overlay } = openFileTab();
    await drop("atlas-input.json", JSON.stringify(OLD_FORMAT));
    expect(form.querySelector('button[type="submit"]').disabled).toBe(false);

    await drop("bad.json", "{oops");
    expect(form.querySelector('button[type="submit"]').disabled).toBe(true);
    expect(form.querySelector(".validation-list").textContent).toMatch(/not valid JSON/);
    expect(fetchSpy).not.toHaveBeenCalled();
    overlay.destroy();
  });

  it("shows normaliser warnings in one line", async () => {
    const { form, drop, overlay } = openFileTab();
    const data = fixture("swarm-single.json");
    data.data.viewer.repositories.pageInfo = { hasNextPage: true, endCursor: "x" };
    await drop("swarm.json", JSON.stringify(data));
    const note = form.querySelector(".validation-box .muted-note");
    expect(note.textContent).toMatch(/More repositories/);
    expect(form.querySelector('button[type="submit"]').disabled).toBe(false);
    overlay.destroy();
  });
});

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME,
  THEME_KEY,
  THEMES,
  applyTheme,
  isDark,
  nextTheme,
  storedTheme,
  themeColors,
} from "../../src/theme.js";

/**
 * In-memory stand-in for localStorage.
 *
 * Parameters
 * ----------
 * initial
 *     Starting key/value pairs.
 *
 * Returns
 * -------
 * Object with getItem, setItem and removeItem.
 */
function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => { data[key] = String(value); },
    removeItem: (key) => { delete data[key]; },
  };
}

/**
 * Create a lightweight fake document with theme-color meta tags.
 *
 * Returns
 * -------
 * Object mimicking documentElement attributes and theme-color meta elements.
 */
function fakeDocument() {
  const rootAttrs = new Map();
  const metas = [
    { content: "#f2f2f7", setAttribute(name, val) { this[name] = val; } },
    { content: "#000000", setAttribute(name, val) { this[name] = val; } },
  ];
  return {
    rootAttrs,
    metas,
    documentElement: {
      setAttribute: (name, value) => rootAttrs.set(name, value),
      removeAttribute: (name) => rootAttrs.delete(name),
    },
    querySelectorAll: (selector) => (selector === 'meta[name="theme-color"]' ? metas : []),
  };
}

describe("theme", () => {
  it("uses atlas.theme as storage key and lists system, light, dark", () => {
    expect(THEME_KEY).toBe("atlas.theme");
    expect(THEMES).toEqual(["system", "light", "dark"]);
  });

  it("cycles system, light, dark", () => {
    expect(nextTheme("system")).toBe("light");
    expect(nextTheme("light")).toBe("dark");
    expect(nextTheme("dark")).toBe("system");
  });

  it("defaults to light and reads only valid stored themes", () => {
    expect(DEFAULT_THEME).toBe("light");
    expect(storedTheme(memoryStorage())).toBe("light");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "system" }))).toBe("system");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "dark" }))).toBe("dark");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "light" }))).toBe("light");
    expect(storedTheme(memoryStorage({ [THEME_KEY]: "purple" }))).toBe("light");
    expect(storedTheme({ getItem() { throw new Error("blocked"); } })).toBe("light");
  });

  it("follows the device only in system mode", () => {
    expect(isDark("system", true)).toBe(true);
    expect(isDark("system", false)).toBe(false);
    expect(isDark("light", true)).toBe(false);
    expect(isDark("dark", false)).toBe(true);
  });

  it("matches the colors that public/theme.js applies before paint", () => {
    const early = readFileSync(new URL("../../public/theme.js", import.meta.url), "utf8");
    const [light] = themeColors("light");
    const [dark] = themeColors("dark");
    expect(themeColors("light")).toEqual([light, light]);
    expect(themeColors("dark")).toEqual([dark, dark]);
    expect(themeColors("system")).toEqual([light, dark]);
    expect(early).toContain(`'${light}'`);
    expect(early).toContain(`'${dark}'`);
    expect(early).toContain(`'${THEME_KEY}'`);
  });

  it("applies data-theme, updates theme-color meta tags, and persists valid themes", () => {
    const doc = fakeDocument();
    const storage = memoryStorage();
    const [light] = themeColors("light");
    const [dark] = themeColors("dark");

    applyTheme("dark", doc, storage);
    expect(doc.rootAttrs.get("data-theme")).toBe("dark");
    expect(doc.metas.map((meta) => meta.content)).toEqual([dark, dark]);
    expect(storage.getItem(THEME_KEY)).toBe("dark");

    applyTheme("light", doc, storage);
    expect(doc.rootAttrs.get("data-theme")).toBe("light");
    expect(doc.metas.map((meta) => meta.content)).toEqual([light, light]);
    expect(storage.getItem(THEME_KEY)).toBe("light");

    applyTheme("system", doc, storage);
    expect(doc.rootAttrs.has("data-theme")).toBe(false);
    expect(doc.metas.map((meta) => meta.content)).toEqual([light, dark]);
    expect(storage.getItem(THEME_KEY)).toBe("system");
  });

  it("sets light before paint when nothing is saved, and leaves system to the device", () => {
    const early = readFileSync(new URL("../../public/theme.js", import.meta.url), "utf8");
    const run = (saved) => {
      const doc = fakeDocument();
      const storage = memoryStorage(saved === undefined ? {} : { [THEME_KEY]: saved });
      new Function("localStorage", "document", early)(storage, doc);
      return doc.rootAttrs.get("data-theme") ?? null;
    };
    expect(run()).toBe("light");
    expect(run("purple")).toBe("light");
    expect(run("dark")).toBe("dark");
    expect(run("system")).toBeNull();
  });

  it("applies theme cleanly when storage is null or throws", () => {
    const doc = fakeDocument();
    expect(() => applyTheme("dark", doc, null)).not.toThrow();
    expect(doc.rootAttrs.get("data-theme")).toBe("dark");
    expect(() =>
      applyTheme("light", doc, {
        setItem() { throw new Error("blocked"); },
        removeItem() { throw new Error("blocked"); },
      }),
    ).not.toThrow();
    expect(doc.rootAttrs.get("data-theme")).toBe("light");
  });
});

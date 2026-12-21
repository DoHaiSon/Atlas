import { afterEach, describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import en from "../../src/i18n/en.js";
import vi from "../../src/i18n/vi.js";
import {
  LANGUAGES,
  LANG_KEY,
  bind,
  bindAll,
  currentLang,
  detectLang,
  dirOf,
  isSupported,
  onLangChange,
  setLang,
  t,
} from "../../src/i18n/index.js";

// Languages that ship a translation file now. The others are listed for future additions.
const SHIPPED = LANGUAGES.filter(([code]) => isSupported(code));

/**
 * Placeholders in a text, sorted, as one string.
 *
 * Parameters
 * ----------
 * text
 *     A translation.
 *
 * Returns
 * -------
 * The ``{name}`` placeholders joined by commas.
 */
const placeholders = (text) => (String(text).match(/\{\w+\}/g) || []).sort().join(",");

const originalDocument = globalThis.document;

afterEach(async () => {
  globalThis.document = originalDocument;
  await setLang("en");
});

describe("translations", () => {
  for (const [code] of SHIPPED.filter(([item]) => item !== "en")) {
    it(`${code} has every key, the same placeholders, and nothing extra`, async () => {
      const dict = (await import(`../../src/i18n/${code}.js`)).default;
      expect(Object.keys(dict).sort()).toEqual(Object.keys(en).sort());
      for (const key of Object.keys(en)) {
        expect(placeholders(dict[key]), `${code} ${key}`).toBe(placeholders(en[key]));
        expect(dict[key].trim().length, `${code} ${key}`).toBeGreaterThan(0);
      }
    });
  }

  it("verifies vi.js has every key in en.js with matching placeholders", () => {
    expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(placeholders(vi[key]), `vi ${key}`).toBe(placeholders(en[key]));
      expect(vi[key].trim().length, `vi ${key}`).toBeGreaterThan(0);
    }
  });

  it("has no semicolons in any text", async () => {
    for (const [code] of SHIPPED) {
      const dict = (await import(`../../src/i18n/${code}.js`)).default;
      for (const [key, text] of Object.entries(dict)) expect(text, `${code} ${key}`).not.toContain(";");
    }
  });

  it("uses atlas.lang and lists eight languages with English and Vietnamese shipped", () => {
    expect(LANG_KEY).toBe("atlas.lang");
    expect(LANGUAGES.map(([code]) => code)).toEqual(["en", "vi", "zh", "hi", "es", "ar", "fr", "bn"]);
    expect(SHIPPED.map(([code]) => code)).toEqual(["en", "vi"]);
    expect(dirOf("ar")).toBe("rtl");
    expect(dirOf("vi")).toBe("ltr");
    expect(dirOf("xx")).toBe("ltr");
  });

  it("prefers the saved choice, then the first supported browser language", () => {
    const saved = { getItem: (key) => (key === LANG_KEY ? "vi" : null) };
    const none = { getItem: () => null };
    const bogus = { getItem: () => "xx" };
    const blocked = { getItem() { throw new Error("blocked"); } };
    expect(detectLang(["en-US"], saved)).toBe("vi");
    expect(detectLang(["vi-VN", "en"], none)).toBe("vi");
    expect(detectLang(["nl-NL", "en-GB"], bogus)).toBe("en");
    expect(detectLang(["nl-NL"], blocked)).toBe("en");
  });

  it("defaults to English, lazily loads Vietnamese, and formats placeholders", async () => {
    expect(currentLang()).toBe("en");
    expect(t("about.lead")).toContain("Do Hai Son");
    expect(t("theme.button", { mode: () => t("theme.dark") })).toBe("Theme: Dark");
    expect(t("overview.summary", { repos: 12, clusters: 3 })).toBe("12 repositories organized into 3 topic clusters");
    expect(t("overview.heading")).toBe("Atlas overview for @");

    await setLang("vi");
    expect(currentLang()).toBe("vi");
    expect(t("nav.atlas")).toBe("Atlas");
    expect(t("nav.how")).toBe("Cách hoạt động");
    expect(t("theme.button", { mode: () => t("theme.dark") })).toBe("Giao diện: Tối");
    expect(t("no.such.key")).toBe("no.such.key");

    await setLang("xx");
    expect(currentLang()).toBe("en");
    for (const key of [
      "nav.atlas", "nav.how", "nav.about", "theme.button",
      "footer.source", "footer.disclaimer", "footer.top",
      "overview.title", "overview.heading", "overview.summary",
      "clusters.title", "clusters.confidence", "clusters.coverage",
      "how.steps.title", "about.links.title",
    ]) {
      expect(t(key), key).not.toBe(key);
    }
  });

  it("updates bound DOM elements in place on setLang without reloading", async () => {
    const dom = new JSDOM(
      '<!DOCTYPE html><html lang="en" dir="ltr"><body>'
      + '<a id="nav-how" data-i18n="nav.how">How it works</a>'
      + '<button id="theme-btn" aria-label="Theme: System"></button>'
      + '<a id="top" data-i18n-attr="aria-label=footer.top title=footer.top"></a>'
      + "</body></html>",
    );
    globalThis.document = dom.window.document;

    await setLang("en");
    const count = bindAll(document);
    expect(count).toBe(3);

    const themeBtn = document.getElementById("theme-btn");
    bind(themeBtn, "theme.button", { mode: () => t("theme.dark") }, "aria-label");
    expect(themeBtn.getAttribute("aria-label")).toBe("Theme: Dark");

    const seen = [];
    const unsubscribe = onLangChange((code) => seen.push(code));

    await setLang("vi");
    expect(document.documentElement.lang).toBe("vi");
    expect(document.documentElement.dir).toBe("ltr");
    expect(document.getElementById("nav-how").textContent).toBe(vi["nav.how"]);
    expect(themeBtn.getAttribute("aria-label")).toBe("Giao diện: Tối");
    expect(document.getElementById("top").getAttribute("title")).toBe(vi["footer.top"]);

    await setLang("en");
    expect(document.documentElement.lang).toBe("en");
    expect(document.getElementById("nav-how").textContent).toBe(en["nav.how"]);
    expect(themeBtn.getAttribute("aria-label")).toBe("Theme: Dark");
    expect(seen).toEqual(["vi", "en"]);
    unsubscribe();
  });
});

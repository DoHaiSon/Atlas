import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.js";
import {
  AUTHOR_NAME,
  AUTHOR_URL,
  DISCLAIMER_URL,
  PAGES,
  REPO_URL,
  renderShell,
} from "../../src/shell.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

/**
 * Render an HTML template file through ``renderShell`` and parse with JSDOM.
 *
 * Parameters
 * ----------
 * file
 *     Template filename in the repository root.
 *
 * Returns
 * -------
 * Parsed JSDOM ``document`` instance.
 */
function renderTemplate(file) {
  const raw = readFileSync(join(ROOT, file), "utf8");
  const html = renderShell(raw);
  return new JSDOM(html).window.document;
}

describe("page shell", () => {
  it("renders the header with brand, 3 nav links, theme button, and language picker", () => {
    expect(PAGES.map(([, href]) => href)).toEqual(["./", "how.html", "about.html"]);

    const doc = renderTemplate("index.html");
    const header = doc.getElementById("site-header");
    expect(header).not.toBeNull();

    const brand = header.querySelector("a.brand");
    expect(brand?.getAttribute("href")).toBe("./");
    expect(brand?.textContent).toContain("Atlas");

    const navLinks = Array.from(header.querySelectorAll("nav.mainnav a.navlink"));
    expect(navLinks.map((a) => a.getAttribute("href"))).toEqual(["./", "how.html", "about.html"]);
    expect(navLinks.map((a) => a.textContent.trim())).toEqual([en["nav.atlas"], en["nav.how"], en["nav.about"]]);
    expect(navLinks[0].classList.contains("active")).toBe(true);
    expect(navLinks[0].getAttribute("aria-current")).toBe("page");
    expect(navLinks[1].getAttribute("aria-current")).toBeNull();

    const themeBtn = header.querySelector("button.theme-btn");
    expect(themeBtn?.getAttribute("aria-label")).toBe("Theme: System");
    expect(themeBtn?.getAttribute("title")).toBe("Theme: System");

    const langSelect = header.querySelector("select#lang");
    const optionValues = Array.from(langSelect?.querySelectorAll("option") || []).map((o) => o.value);
    expect(optionValues).toEqual(["en", "vi"]);
  });

  it("renders footer pills with 2026 Do Hai Son, Source, Disclaimer, and back-to-top #site-header", () => {
    const doc = renderTemplate("index.html");
    const footer = doc.getElementById("site-footer");
    expect(footer).not.toBeNull();

    const pills = Array.from(footer.querySelectorAll("a.foot-link"));
    expect(pills).toHaveLength(3);
    expect(pills[0].getAttribute("href")).toBe(AUTHOR_URL);
    expect(pills[0].textContent.trim()).toBe(`2026 ${AUTHOR_NAME}`);
    expect(pills[1].getAttribute("href")).toBe(REPO_URL);
    expect(pills[1].textContent.trim()).toBe("Source");
    expect(pills[2].getAttribute("href")).toBe(DISCLAIMER_URL);
    expect(pills[2].textContent.trim()).toBe("Disclaimer");

    const topLink = footer.querySelector("a.foot-top");
    expect(topLink?.getAttribute("href")).toBe("#site-header");
    expect(topLink?.getAttribute("aria-label")).toBe(en["footer.top"]);
    expect(topLink?.getAttribute("title")).toBe(en["footer.top"]);
  });

  it("renders the phone tabbar with 3 links and marks the active page on each template", () => {
    const expected = [
      ["index.html", "./"],
      ["how.html", "how.html"],
      ["about.html", "about.html"],
    ];

    for (const [file, activeHref] of expected) {
      const doc = renderTemplate(file);
      const tabbar = doc.getElementById("tabbar");
      expect(tabbar).not.toBeNull();
      const tabs = Array.from(tabbar.querySelectorAll("a.tab"));
      expect(tabs.map((a) => a.getAttribute("href"))).toEqual(["./", "how.html", "about.html"]);
      expect(tabs.map((a) => a.textContent.trim())).toEqual([en["nav.atlas"], en["nav.how"], en["nav.about"]]);

      for (const tab of tabs) {
        const isActive = tab.getAttribute("href") === activeHref;
        expect(tab.classList.contains("active")).toBe(isActive);
        expect(tab.getAttribute("aria-current")).toBe(isActive ? "page" : null);
        expect(tab.querySelector("svg.icon")).not.toBeNull();
      }
    }
  });

  it("defaults every data-i18n node and data-i18n-attr attribute to English text", () => {
    for (const file of ["index.html", "how.html", "about.html"]) {
      const doc = renderTemplate(file);
      expect(doc.documentElement.lang).toBe("en");
      expect(doc.querySelector("a.skip-link")?.textContent).toBe(en.skip);

      for (const el of doc.querySelectorAll("[data-i18n]")) {
        const key = el.getAttribute("data-i18n");
        expect(en[key], `missing en key ${key}`).toBeDefined();
        expect(el.textContent).toBe(en[key]);
      }

      for (const el of doc.querySelectorAll("[data-i18n-attr]")) {
        for (const pair of el.getAttribute("data-i18n-attr").split(" ").filter(Boolean)) {
          const [attr, key] = pair.split("=");
          expect(en[key], `missing en attr key ${key}`).toBeDefined();
          expect(el.getAttribute(attr)).toBe(en[key]);
        }
      }
    }
  });

  it("includes overview section and sprite on index.html and page content on how.html and about.html", () => {
    const atlasDoc = renderTemplate("index.html");
    expect(atlasDoc.querySelector('#main [data-section="overview"]')).not.toBeNull();
    expect(atlasDoc.querySelector("svg.sprite #i-sparkles")).not.toBeNull();

    const howDoc = renderTemplate("how.html");
    expect(howDoc.querySelector("svg.how-pipeline-svg")).not.toBeNull();
    expect(howDoc.querySelector("svg.sprite")).toBeNull();

    const aboutDoc = renderTemplate("about.html");
    expect(aboutDoc.querySelector("svg.about-privacy-svg")).not.toBeNull();
    expect(aboutDoc.querySelector("svg.sprite")).toBeNull();
  });
});

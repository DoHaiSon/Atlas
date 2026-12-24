import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { renderShell } from "../../src/shell.js";
import { AUTHOR_URL, DISCLAIMER_URL } from "../../src/config.js";

const INDEX_HTML = readFileSync("index.html", "utf8");
const HOW_HTML = readFileSync("how.html", "utf8");
const ABOUT_HTML = readFileSync("about.html", "utf8");

describe("Static page shell", () => {
  it("renders full-bleed world stage and staged loader on index.html with no hero or footer", () => {
    const out = renderShell(INDEX_HTML);
    const doc = new JSDOM(out).window.document;
    expect(doc.documentElement.lang).toBe("en");
    expect(doc.getElementById("world-stage")).toBeTruthy();
    expect(doc.getElementById("world-overlay")).toBeTruthy();
    expect(doc.getElementById("atlas-loader")).toBeTruthy();
    expect(doc.querySelectorAll("#atlas-loader [data-stage]").length).toBe(4);
    expect(out).toContain("<noscript>");
    expect(doc.getElementById("site-header")).toBeNull();
    expect(doc.getElementById("site-footer")).toBeNull();
    expect(doc.getElementById("tabbar")).toBeNull();
    expect(doc.querySelector("svg.sprite #i-menu")).toBeTruthy();
  });

  it("renders no header or tab bar and one lean footer on how.html and about.html", () => {
    for (const [raw, page] of [[HOW_HTML, "how.html"], [ABOUT_HTML, "about.html"]]) {
      const out = renderShell(raw);
      const doc = new JSDOM(out).window.document;
      expect(doc.getElementById("site-header")).toBeNull();
      expect(doc.getElementById("tabbar")).toBeNull();
      expect(doc.querySelector("nav.mainnav")).toBeNull();
      const foot = doc.getElementById("site-footer");
      expect(foot.querySelector('a.brand[href="./"]')).toBeTruthy();
      const links = [...foot.querySelectorAll(".foot-link")].map((a) => a.getAttribute("href"));
      expect(links).toEqual(["how.html", "about.html", DISCLAIMER_URL, AUTHOR_URL]);
      expect(foot.querySelector(`a[href="${page}"]`).getAttribute("aria-current")).toBe("page");
      expect(foot.textContent).toContain("© 2026 Do Hai Son".slice(2));
      expect(foot.querySelector(".theme-btn")).toBeTruthy();
      expect(foot.querySelector("select#lang")).toBeTruthy();
      expect(foot.querySelector(".foot-top")).toBeNull();
    }
  });

  it("keeps the disclaimer on the site, in About", () => {
    expect(DISCLAIMER_URL).toBe("about.html#disclaimer");
    const doc = new JSDOM(renderShell(ABOUT_HTML)).window.document;
    expect(doc.querySelector("section#disclaimer h2")).toBeTruthy();
    expect(doc.querySelector(`#site-footer a[href="${DISCLAIMER_URL}"]`).getAttribute("target")).toBeNull();
    expect(doc.body.innerHTML).not.toContain("DISCLAIMER.md");
  });
});

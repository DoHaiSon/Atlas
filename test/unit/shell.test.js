import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import { renderShell } from "../../src/shell.js";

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
  });

  it("renders header, footer pills, back-to-top, and tabbar on how.html and about.html", () => {
    for (const raw of [HOW_HTML, ABOUT_HTML]) {
      const out = renderShell(raw);
      const doc = new JSDOM(out).window.document;
      expect(doc.getElementById("site-header")).toBeTruthy();
      expect(doc.getElementById("site-footer")).toBeTruthy();
      expect(doc.getElementById("tabbar")).toBeTruthy();
      expect(doc.querySelectorAll("#site-footer .foot-link").length).toBe(3);
      expect(doc.querySelector("#site-footer .foot-top")?.getAttribute("href")).toBe("#site-header");
    }
  });

  it("marks the active link on how.html and about.html", () => {
    const howDoc = new JSDOM(renderShell(HOW_HTML)).window.document;
    expect(howDoc.querySelector('#site-header .navlink.active')?.getAttribute("href")).toBe("how.html");
    const aboutDoc = new JSDOM(renderShell(ABOUT_HTML)).window.document;
    expect(aboutDoc.querySelector('#site-header .navlink.active')?.getAttribute("href")).toBe("about.html");
  });
});

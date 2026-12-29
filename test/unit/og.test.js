import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AUTHOR_NAME,
  AUTHOR_URL,
  LICENSE_URL,
  OG_HEIGHT,
  OG_WIDTH,
  PAGES,
  SITE,
  SITE_NAME,
  headTags,
  previewSvg,
  seo,
} from "../../tools/og/plugin.js";
import { CSP } from "../../vite.config.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGE_FILES = ["index.html", "how.html", "about.html"];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Extract the ``content`` or ``href`` attribute of a matching HTML tag.
 *
 * Parameters
 * ----------
 * html
 *     HTML markup to search.
 * pattern
 *     Regular expression with the attribute value in capture group 1.
 *
 * Returns
 * -------
 * The matched attribute value, or ``null`` when absent.
 */
function pick(html, pattern) {
  const match = pattern.exec(html);
  return match ? match[1] : null;
}

/**
 * Check that a string is a valid absolute HTTPS URL under the site origin.
 *
 * Parameters
 * ----------
 * value
 *     URL candidate string.
 * prefix
 *     Required leading URL prefix.
 */
function expectSiteUrl(value, prefix = SITE) {
  expect(value).toBeTruthy();
  const parsed = new URL(value);
  expect(parsed.protocol).toBe("https:");
  expect(value.startsWith(prefix)).toBe(true);
}

/**
 * Read pixel width and height from a PNG buffer's IHDR chunk.
 *
 * Parameters
 * ----------
 * buffer
 *     Raw PNG file bytes.
 *
 * Returns
 * -------
 * Object containing ``width`` and ``height``.
 */
function pngSize(buffer) {
  expect(buffer.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * Assert all required Open Graph, Twitter Card, canonical, image and JSON-LD
 * metadata tags exist and agree in an HTML string.
 *
 * Parameters
 * ----------
 * html
 *     HTML head markup for one page.
 * file
 *     Page file name (``index.html``, ``how.html``, or ``about.html``).
 */
function assertPageHead(html, file) {
  const page = PAGES[file];
  const expectedUrl = `${SITE}${page.path}`;
  const expectedImagePrefix = `${SITE}${page.image}?v=`;

  expect(pick(html, /<link rel="canonical" href="([^"]+)">/)).toBe(expectedUrl);
  expect(pick(html, /<link rel="alternate" type="text\/plain" href="([^"]+)" title="LLMs\.txt">/)).toBe(`${SITE}llms.txt`);
  expect(pick(html, /<meta name="author" content="([^"]+)">/)).toBe(AUTHOR_NAME);
  expect(pick(html, /<meta property="og:type" content="([^"]+)">/)).toBe("website");
  expect(pick(html, /<meta property="og:site_name" content="([^"]+)">/)).toBe(SITE_NAME);
  expect(pick(html, /<meta property="og:title" content="([^"]+)">/)).toBe(page.title);
  expect(pick(html, /<meta property="og:description" content="([^"]+)">/)).toBeTruthy();
  expect(pick(html, /<meta property="og:url" content="([^"]+)">/)).toBe(expectedUrl);
  expect(pick(html, /<meta property="og:locale" content="([^"]+)">/)).toBe("en_US");
  expect(pick(html, /<meta property="og:image:type" content="([^"]+)">/)).toBe("image/png");
  expect(pick(html, /<meta property="og:image:width" content="([^"]+)">/)).toBe(String(OG_WIDTH));
  expect(pick(html, /<meta property="og:image:height" content="([^"]+)">/)).toBe(String(OG_HEIGHT));
  expect(pick(html, /<meta property="og:image:alt" content="([^"]+)">/)).toBe(page.alt);

  expect(pick(html, /<meta name="twitter:card" content="([^"]+)">/)).toBe("summary_large_image");
  expect(pick(html, /<meta name="twitter:title" content="([^"]+)">/)).toBe(page.title);
  expect(pick(html, /<meta name="twitter:description" content="([^"]+)">/)).toBeTruthy();
  expect(pick(html, /<meta name="twitter:image:alt" content="([^"]+)">/)).toBe(page.alt);

  const ogImage = pick(html, /<meta property="og:image" content="([^"]+)">/);
  const secureImage = pick(html, /<meta property="og:image:secure_url" content="([^"]+)">/);
  const twitterImage = pick(html, /<meta name="twitter:image" content="([^"]+)">/);
  const imageSrc = pick(html, /<link rel="image_src" href="([^"]+)">/);

  for (const img of [ogImage, secureImage, twitterImage, imageSrc]) {
    expectSiteUrl(img, expectedImagePrefix);
    expect(new URL(img).searchParams.get("v")).toMatch(/^[0-9a-f]{10}$/);
  }
  expect(secureImage).toBe(ogImage);
  expect(twitterImage).toBe(ogImage);
  expect(imageSrc).toBe(ogImage);

  const ldRaw = pick(html, /<script type="application\/ld\+json">([^<]+)<\/script>/);
  expect(ldRaw).toBeTruthy();
  const ld = JSON.parse(ldRaw);
  expect(ld["@context"]).toBe("https://schema.org");
  expect(ld["@type"]).toBe("WebApplication");
  expect(ld.name).toBe(page.title);
  expect(ld.url).toBe(expectedUrl);
  expect(ld.description).toBe(page.description);
  expect(ld.license).toBe(LICENSE_URL);
  expect(ld.isAccessibleForFree).toBe(true);
  expect(ld.offers).toEqual({ "@type": "Offer", price: "0", priceCurrency: "USD" });
  expect(ld.author).toEqual({ "@type": "Person", name: AUTHOR_NAME, url: AUTHOR_URL });
  expect(ld.image).toBe(ogImage);
}

describe("OG metadata tags", () => {
  it("generates complete metadata for all three pages", () => {
    for (const file of PAGE_FILES) {
      assertPageHead(headTags(file).join("\n"), file);
    }
  });

  it("embeds the Atlas logo, site label, and 3D city badges in every preview SVG", () => {
    for (const file of PAGE_FILES) {
      const page = PAGES[file];
      const svg = previewSvg(page, "dohaison.github.io/Atlas");
      expect(svg).toContain('width="1200" height="630"');
      expect(svg).toContain("dohaison.github.io/Atlas");
      expect(svg).toContain(SITE_NAME);
      expect(svg).toContain("#161b24");
      expect(svg).toContain("#34d399");
      expect(svg).toContain("#0060d0");
      expect(svg).toContain("3D CITY");
      expect(svg).toContain("3D WebGL");
      expect(svg).toContain("No server");
      expect(svg).not.toContain("3 worlds");
      expect(svg).not.toContain("3D WORLDS");
      expect(page.description).not.toContain("three 3D worlds");
    }
  });

  it("returns no tags for an unknown HTML file", () => {
    expect(headTags("missing.html")).toEqual([]);
  });
});

describe("OG Vite plugin", () => {
  it("transforms index, how, and about HTML templates with per-page title, description, and head tags", () => {
    const plugin = seo();
    for (const file of PAGE_FILES) {
      const rawHtml = readFileSync(join(ROOT, file), "utf8");
      const out = plugin.transformIndexHtml(rawHtml, { filename: join(ROOT, file) });
      expect(out).toContain(`<title>${PAGES[file].title}</title>`);
      expect(out).toContain(`<meta name="description" content="${PAGES[file].description}">`);
      assertPageHead(out, file);
    }
    const untouched = plugin.transformIndexHtml("<html><head></head></html>", { filename: "missing.html" });
    expect(untouched).toBe("<html><head></head></html>");
    expect(CSP).not.toContain("unsafe-inline");
  });

  it("emits 1200 x 630 PNGs for og/index.png, og/how.png, og/about.png plus robots.txt and sitemap.xml", async () => {
    const plugin = seo();
    const emitted = new Map();
    await plugin.generateBundle.call({
      emitFile(asset) {
        emitted.set(asset.fileName, asset.source);
      },
    });

    for (const file of PAGE_FILES) {
      const imgName = PAGES[file].image;
      expect(emitted.has(imgName), imgName).toBe(true);
      const buffer = Buffer.from(emitted.get(imgName));
      expect(pngSize(buffer)).toEqual({ width: OG_WIDTH, height: OG_HEIGHT });
    }

    expect(emitted.has("robots.txt")).toBe(true);
    const robots = String(emitted.get("robots.txt"));
    expect(robots).toContain(`Sitemap: ${SITE}sitemap.xml`);

    expect(emitted.has("sitemap.xml")).toBe(true);
    const sitemap = String(emitted.get("sitemap.xml"));
    for (const file of PAGE_FILES) {
      expect(sitemap).toContain(`<loc>${SITE}${PAGES[file].path}</loc>`);
    }

    const llmsPath = join(ROOT, "public", "llms.txt");
    expect(existsSync(llmsPath), llmsPath).toBe(true);
    const llms = readFileSync(llmsPath, "utf8");
    expect(llms).toContain("# Atlas");
    expect(llms).not.toContain(";");
  }, 30000);
});

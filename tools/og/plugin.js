// Build-time SEO and social preview cards for Atlas: description,
// canonical link, Open Graph and Twitter Card tags, JSON-LD WebApplication
// structured data, robots.txt, sitemap.xml, and 1200 x 630 PNG preview images
// rendered from SVG with the bundled Inter font (SIL Open Font License 1.1,
// see fonts/LICENSE-Inter.txt).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_NAME, AUTHOR_NAME, AUTHOR_URL, LICENSE_URL, SITE_URL } from "../../src/config.js";

export const SITE = SITE_URL;
export const SITE_NAME = APP_NAME;
export { AUTHOR_NAME, AUTHOR_URL, LICENSE_URL };
export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

export const PAGES = {
  "index.html": {
    key: "index",
    path: "",
    image: "og/index.png",
    title: "Atlas",
    description:
      "Turn any GitHub profile into a living 3D city right in your browser. Watch repositories grow from forest to skyline with no backend.",
    heading: "Your GitHub profile as a 3D city",
    sub: "Living 3D city · Growth timeline · Runs in your browser",
    alt: "Atlas: turn any GitHub profile into a living 3D city",
  },
  "how.html": {
    key: "how",
    path: "how.html",
    image: "og/how.png",
    title: "How it works — Atlas",
    description:
      "How Atlas fetches public GitHub data in your browser, groups repositories by meaning and links, and grows them into a living 3D city.",
    heading: "How Atlas builds your 3D city",
    sub: "GitHub REST, raw & jsDelivr · Forest-to-city timeline · Client-side",
    alt: "How Atlas turns a GitHub profile into a living 3D city",
  },
  "about.html": {
    key: "about",
    path: "about.html",
    image: "og/about.png",
    title: "About — Atlas",
    description:
      "About Atlas: a free, open source, browser-only 3D GitHub city generator by Do Hai Son. GPL-3.0, zero backend servers, no tracking.",
    heading: "About Atlas",
    sub: "Free, open source & 100% in your browser · GPL-3.0",
    alt: "About Atlas: free and open source 3D GitHub city generator",
  },
};

const OG_DIR = import.meta.url.startsWith("file:")
  ? dirname(fileURLToPath(import.meta.url))
  : join(process.cwd(), "tools", "og");

const FONTS = ["Inter-Bold.otf", "Inter-Medium.otf"].map((file) => join(OG_DIR, "fonts", file));
const FAVICON_PATH = join(OG_DIR, "..", "..", "public", "favicon.svg");

const FALLBACK_LOGO = {
  viewSize: 32,
  inner: [
    '<rect width="32" height="32" rx="8" fill="#161b24"/>',
    '<rect x=".5" y=".5" width="31" height="31" rx="7.5" fill="none" stroke="#ffffff" stroke-opacity=".16" stroke-width="1"/>',
    '<circle cx="16" cy="16" r="9.5" fill="none" stroke="#4da3ff" stroke-opacity=".4" stroke-width="1.5"/>',
    '<line x1="9.5" y1="21.5" x2="16" y2="9.5" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/>',
    '<line x1="16" y1="9.5" x2="23" y2="19.5" stroke="#4da3ff" stroke-width="2" stroke-linecap="round"/>',
    '<circle cx="9.5" cy="21.5" r="2.7" fill="#4da3ff"/>',
    '<circle cx="16" cy="9.5" r="3" fill="#ffffff"/>',
    '<circle cx="23" cy="19.5" r="2.7" fill="#34d399"/>',
  ].join(""),
};

let cachedLogo = null;

/**
 * Load the inner SVG markup and viewBox width from ``public/favicon.svg``.
 *
 * Loading lazily avoids filesystem reads when ``vite.config.js`` is imported
 * inside unit tests solely to inspect ``CSP``. Falls back cleanly to a
 * built-in Atlas mark if ``public/favicon.svg`` is absent or unreadable.
 *
 * Returns
 * -------
 * Object containing ``inner`` SVG markup and numeric ``viewSize``.
 */
function loadLogo() {
  if (cachedLogo !== null) return cachedLogo;
  if (!existsSync(FAVICON_PATH)) return FALLBACK_LOGO;
  try {
    const raw = readFileSync(FAVICON_PATH, "utf8");
    const vbMatch = raw.match(/viewBox=["']\s*[\d.-]+\s+[\d.-]+\s+([\d.]+)\s+([\d.]+)\s*["']/i);
    const viewSize = vbMatch ? Math.max(Number(vbMatch[1]) || 32, Number(vbMatch[2]) || 32) : 32;
    const inner = raw
      .replace(/<\?xml[^>]*\?>/i, "")
      .replace(/<svg[^>]*>/i, "")
      .replace(/<\/svg>\s*$/i, "")
      .trim();
    if (inner) {
      cachedLogo = { viewSize, inner };
      return cachedLogo;
    }
  } catch {
    return FALLBACK_LOGO;
  }
  return FALLBACK_LOGO;
}

/**
 * Return the inner SVG markup for the Atlas emblem.
 *
 * Returns
 * -------
 * Inner SVG markup string without the outer ``<svg>`` element.
 */
function logoSvg() {
  return loadLogo().inner;
}

const hashOf = (text) => createHash("sha256").update(text).digest("hex").slice(0, 10);

const esc = (text) =>
  String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Split text into lines of at most ``max`` characters at word boundaries.
 *
 * Parameters
 * ----------
 * text
 *     Text to wrap.
 * max
 *     Maximum line length in characters.
 *
 * Returns
 * -------
 * Array of wrapped lines.
 */
function wrap(text, max) {
  const lines = [];
  let line = "";
  for (const word of text.split(" ")) {
    if (line && `${line} ${word}`.length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Stylized 3D city skyline card placed outside the center square crop.
 *
 * Parameters
 * ----------
 * x
 *     Left coordinate inside the SVG viewBox.
 * y
 *     Top coordinate inside the SVG viewBox.
 *
 * Returns
 * -------
 * SVG markup string.
 */
function citySketch(x, y) {
  const towers = [
    { tx: 14, ty: 108, w: 28, h: 72, fill: "#7a3fd1" },
    { tx: 46, ty: 82, w: 30, h: 98, fill: "#0060d0" },
    { tx: 80, ty: 56, w: 36, h: 124, fill: "#34d399" },
    { tx: 120, ty: 90, w: 28, h: 90, fill: "#4da3ff" },
    { tx: 152, ty: 122, w: 22, h: 58, fill: "#f59e0b" },
  ];
  const parts = [
    `<g transform="translate(${x} ${y})">`,
    `<rect width="196" height="236" rx="18" fill="#ffffff" stroke="#d1d1d6" stroke-width="2"/>`,
    `<rect x="16" y="16" width="94" height="10" rx="5" fill="#1c1c1e"/>`,
    `<rect x="12" y="38" width="172" height="182" rx="12" fill="#161b24"/>`,
    `<circle cx="150" cy="64" r="14" fill="#fde68a" fill-opacity="0.22"/>`,
    `<circle cx="150" cy="64" r="8" fill="#fde68a"/>`,
  ];
  for (const t of towers) {
    parts.push(`<rect x="${t.tx}" y="${t.ty}" width="${t.w}" height="${t.h}" rx="3" fill="${t.fill}"/>`);
    const cols = t.w >= 32 ? 3 : 2;
    const rows = Math.floor((t.h - 14) / 14);
    const gapX = t.w / (cols + 1);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        if ((r + c + t.tx) % 3 === 0) continue;
        const wx = (t.tx + gapX * (c + 1) - 2).toFixed(1);
        const wy = t.ty + 10 + r * 14;
        parts.push(`<rect x="${wx}" y="${wy}" width="4" height="6" rx="1" fill="#ffffff" fill-opacity="0.72"/>`);
      }
    }
  }
  parts.push(`<rect x="12" y="180" width="172" height="40" rx="0" fill="#242830"/>`);
  parts.push(`<line x1="22" y1="200" x2="174" y2="200" stroke="#eceae2" stroke-width="2.5" stroke-dasharray="12 10" stroke-linecap="round"/>`);
  parts.push(`<rect x="12" y="178" width="172" height="3" fill="#a8a39b"/>`);
  parts.push("</g>");
  return parts.join("");
}

/**
 * Summary metric card and runtime pills placed outside the center square crop.
 *
 * Parameters
 * ----------
 * x
 *     Left coordinate inside the SVG viewBox.
 * y
 *     Top coordinate inside the SVG viewBox.
 *
 * Returns
 * -------
 * SVG markup string.
 */
function cityMetricsSketch(x, y) {
  return `<g transform="translate(${x} ${y})">
    <rect width="196" height="132" rx="18" fill="#ffffff" stroke="#d1d1d6" stroke-width="2"/>
    <text x="20" y="38" font-family="Inter" font-weight="500" font-size="16" fill="#5f6368">3D CITY</text>
    <text x="20" y="88" font-family="Inter" font-weight="700" font-size="44" fill="#161b24">Live</text>
    <text x="20" y="114" font-family="Inter" font-weight="500" font-size="15" fill="#55555c">Forest to skyline</text>
  </g>
  <g transform="translate(${x} ${y + 152})">
    <rect width="98" height="38" rx="19" fill="#eff6ff" stroke="#0060d0" stroke-width="2"/>
    <text x="49" y="25" text-anchor="middle" font-family="Inter" font-weight="700" font-size="14" fill="#0060d0">3D WebGL</text>
  </g>
  <g transform="translate(${x + 108} ${y + 152})">
    <rect width="88" height="38" rx="19" fill="#f1f5f9" stroke="#161b24" stroke-width="2"/>
    <text x="44" y="25" text-anchor="middle" font-family="Inter" font-weight="700" font-size="14" fill="#161b24">No server</text>
  </g>`;
}

const renderLines = (rows, x, y, step, attrs) =>
  rows
    .map((row, index) => `<text x="${x}" y="${y + index * step}" text-anchor="middle" ${attrs}>${esc(row)}</text>`)
    .join("");

/**
 * Render the 1200 x 630 SVG social preview card for one page.
 *
 * Everything essential sits inside the center square (x 300 to 900) so chat
 * apps that crop to a square keep the logo, title, heading and subtitle intact.
 *
 * Parameters
 * ----------
 * page
 *     Page descriptor from ``PAGES``.
 * siteLabel
 *     Display host and path shown at the bottom of the card.
 *
 * Returns
 * -------
 * SVG markup string.
 */
export function previewSvg(page, siteLabel) {
  const head = wrap(page.heading, 20);
  const sub = wrap(page.sub, 34);
  const headSize = head.length >= 3 ? 44 : 50;
  const headStep = head.length >= 3 ? 54 : 60;
  const headY = head.length === 1 ? 330 : 322 - (head.length - 1) * (headStep / 2);
  const subY = headY + (head.length - 1) * headStep + 56;
  const { viewSize } = loadLogo();
  const logoScale = (80 / viewSize).toFixed(4);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">
  <rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="#f2f2f7"/>
  <rect x="40" y="40" width="1120" height="550" rx="44" fill="#ffffff" fill-opacity="0.82" stroke="#d1d1d6" stroke-width="2"/>
  <g transform="translate(560 78) scale(${logoScale})">${logoSvg()}</g>
  <text x="600" y="206" text-anchor="middle" font-family="Inter" font-weight="700" font-size="34" fill="#0060d0">${esc(SITE_NAME)}</text>
  ${renderLines(head, 600, headY, headStep, `font-family="Inter" font-weight="700" font-size="${headSize}" fill="#1c1c1e"`)}
  ${renderLines(sub, 600, subY, 36, 'font-family="Inter" font-weight="500" font-size="25" fill="#55555c"')}
  <text x="600" y="548" text-anchor="middle" font-family="Inter" font-weight="500" font-size="22" fill="#5f6368">${esc(siteLabel)}</text>
  ${citySketch(76, 197)}
  ${cityMetricsSketch(928, 218)}
</svg>`;
}

/**
 * Normalize a site base URL so it ends with a trailing slash.
 *
 * Parameters
 * ----------
 * site
 *     Public site URL.
 *
 * Returns
 * -------
 * URL ending with ``/``.
 */
function normalizeBase(site) {
  return site.endsWith("/") ? site : `${site}/`;
}

/**
 * Build the HTML head metadata tags for one page.
 *
 * Parameters
 * ----------
 * file
 *     HTML file name (``index.html``, ``how.html``, or ``about.html``).
 * base
 *     Public address of the site, ending in a slash.
 *
 * Returns
 * -------
 * Array of HTML tag lines to inject into ``<head>``.
 */
export function headTags(file = "index.html", base = SITE) {
  const page = PAGES[file];
  if (!page) return [];
  const root = normalizeBase(base);
  const label = root.replace(/^https?:\/\//, "").replace(/\/$/, "");
  const url = `${root}${page.path}`;
  const hash = hashOf(previewSvg(page, label));
  const image = `${root}${page.image}?v=${hash}`;
  const data = {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: page.title,
    url,
    description: page.description,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any (web browser)",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    isAccessibleForFree: true,
    license: LICENSE_URL,
    image,
    author: { "@type": "Person", name: AUTHOR_NAME, url: AUTHOR_URL },
  };
  return [
    `<link rel="canonical" href="${url}">`,
    `<link rel="alternate" type="text/plain" href="${root}llms.txt" title="LLMs.txt">`,
    `<meta name="robots" content="index, follow">`,
    `<meta name="author" content="${esc(AUTHOR_NAME)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(SITE_NAME)}">`,
    `<meta property="og:title" content="${esc(page.title)}">`,
    `<meta property="og:description" content="${esc(page.description)}">`,
    `<meta property="og:url" content="${url}">`,
    `<meta property="og:locale" content="en_US">`,
    `<meta property="og:image" content="${image}">`,
    `<meta property="og:image:secure_url" content="${image}">`,
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="${OG_WIDTH}">`,
    `<meta property="og:image:height" content="${OG_HEIGHT}">`,
    `<meta property="og:image:alt" content="${esc(page.alt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(page.title)}">`,
    `<meta name="twitter:description" content="${esc(page.description)}">`,
    `<meta name="twitter:image" content="${image}">`,
    `<meta name="twitter:image:alt" content="${esc(page.alt)}">`,
    `<link rel="image_src" href="${image}">`,
    `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`,
  ];
}

/**
 * Render an SVG string to PNG bytes at the given width.
 *
 * Parameters
 * ----------
 * svg
 *     SVG markup string.
 * width
 *     Target pixel width.
 *
 * Returns
 * -------
 * Promise resolving to PNG bytes.
 */
async function renderPng(svg, width) {
  const { Resvg } = await import("@resvg/resvg-js");
  const resvg = new Resvg(svg, {
    font: { fontFiles: FONTS, loadSystemFonts: false, defaultFontFamily: "Inter" },
    fitTo: { mode: "width", value: width },
  });
  return resvg.render().asPng();
}

/**
 * Vite plugin that injects per-page SEO/social tags and emits PNG preview
 * images, ``robots.txt`` and ``sitemap.xml`` into the build output.
 *
 * Parameters
 * ----------
 * options
 *     Optional configuration object with ``site`` base URL.
 *
 * Returns
 * -------
 * Vite plugin object.
 */
export function seo({ site = SITE } = {}) {
  const base = normalizeBase(site);
  const label = base.replace(/^https?:\/\//, "").replace(/\/$/, "");
  return {
    name: "seo",
    transformIndexHtml(html, ctx) {
      const file = basename(ctx?.filename || ctx?.path || "index.html");
      const page = PAGES[file];
      if (!page) return html;
      const out = html
        .replace(/<title>[^<]*<\/title>/, `<title>${esc(page.title)}</title>`)
        .replace(
          /<meta name="description" content="[^"]*"\s*\/?>/,
          `<meta name="description" content="${esc(page.description)}">`,
        );
      return out.replace("</head>", `  ${headTags(file, base).join("\n  ")}\n</head>`);
    },
    async generateBundle() {
      for (const page of Object.values(PAGES)) {
        const png = await renderPng(previewSvg(page, label), OG_WIDTH);
        this.emitFile({ type: "asset", fileName: page.image, source: png });
      }
      const today = new Date().toISOString().slice(0, 10);
      const urls = Object.values(PAGES)
        .map((page) => `  <url><loc>${base}${page.path}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>${page.path === "" ? "1.0" : "0.7"}</priority></url>`)
        .join("\n");
      this.emitFile({
        type: "asset",
        fileName: "robots.txt",
        source: `User-agent: *\nAllow: /\n\nSitemap: ${base}sitemap.xml\n`,
      });
      this.emitFile({
        type: "asset",
        fileName: "sitemap.xml",
        source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
      });
    },
  };
}

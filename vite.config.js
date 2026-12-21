import { defineConfig } from "vite";
import { renderShell } from "./src/shell.js";
import { seo } from "./tools/og/plugin.js";

const BASE = "/Atlas/";

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://www.googletagmanager.com",
  "style-src 'self'",
  "img-src 'self' data: blob: https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https://api.github.com https://raw.githubusercontent.com https://data.jsdelivr.com https://huggingface.co https://*.hf.co https://*.google-analytics.com https://*.googletagmanager.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const PAGES = ["index.html", "how.html", "about.html"];

export default defineConfig({
  base: BASE,
  build: {
    target: "es2022",
    sourcemap: false,
    rollupOptions: {
      input: PAGES.map((file) => new URL("./" + file, import.meta.url).pathname),
    },
  },
  plugins: [
    {
      name: "shell",
      transformIndexHtml: { order: "pre", handler: (html) => renderShell(html) },
    },
    seo(),
    {
      name: "csp",
      apply: "build",
      transformIndexHtml: (html) =>
        html.replace(
          '<meta charset="utf-8">',
          `<meta charset="utf-8">\n  <meta http-equiv="Content-Security-Policy" content="${CSP}">`,
        ),
    },
  ],
  test: {
    include: ["test/unit/**/*.test.js"],
    environment: "node",
  },
});

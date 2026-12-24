import { defineConfig } from "vite";
import { renderShell } from "./src/shell.js";
import { CSP, PRIVATE_CSP, injectCsp } from "./tools/csp.js";
import { seo } from "./tools/og/plugin.js";

const BASE = "/Atlas/";

export { CSP, PRIVATE_CSP };

const PAGES = ["index.html", "how.html", "about.html", "private.html"];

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
      transformIndexHtml: injectCsp,
    },
  ],
  test: {
    include: ["test/unit/**/*.test.js"],
    environment: "node",
  },
});

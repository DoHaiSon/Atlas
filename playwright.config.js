import fs from "node:fs";
import { defineConfig } from "@playwright/test";

// ATLAS_CHROME overrides; else system Chrome if present; else Playwright's own Chromium.
const chromePath = [process.env.ATLAS_CHROME, "/usr/bin/google-chrome"].find((p) => p && fs.existsSync(p));

export default defineConfig({
  testDir: "./test/e2e",
  timeout: 45_000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:4173/Atlas/",
    headless: true,
    launchOptions: {
      ...(chromePath ? { executablePath: chromePath } : {}),
      args: [
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--use-gl=angle",
        "--use-angle=swiftshader",
        "--enable-webgl",
        "--ignore-gpu-blocklist",
      ],
    },
  },
  webServer: {
    command: "npx vite preview --port 4173 --strictPort",
    url: "http://localhost:4173/Atlas/",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});

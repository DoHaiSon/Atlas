import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const WORLDS = ["observatory", "library", "zoning"];
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const THEMES = ["light", "dark"];
const SCREENS_DIR = path.resolve("docs/screens");

test.describe("World gallery screenshots and responsive checks", () => {
  for (const world of WORLDS) {
    test(`captures ${world} across four viewports and two themes`, async ({ page }) => {
      test.setTimeout(120_000);
      fs.mkdirSync(SCREENS_DIR, { recursive: true });

      const metricsPath = path.join(SCREENS_DIR, "metrics.json");
      let existing = { measuredAt: new Date().toISOString(), metrics: [] };
      if (fs.existsSync(metricsPath)) {
        try {
          existing = JSON.parse(fs.readFileSync(metricsPath, "utf8"));
        } catch {
          // Reset malformed metrics file
        }
      }
      existing.metrics = existing.metrics.filter((m) => m.world !== world);

      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        await page.addInitScript((t) => {
          try {
            localStorage.setItem("atlas.theme", t);
          } catch {
            // Ignore storage errors in restricted contexts
          }
        }, theme);

        for (const vp of VIEWPORTS) {
          await page.setViewportSize(vp);

          const errors = [];
          const onErr = (err) => errors.push(err.message);
          page.on("pageerror", onErr);

          const t0 = Date.now();
          await page.goto(`./#profile=DoHaiSon&world=${world}&seed=1a2b3c`);
          await page.waitForFunction(
            (w) =>
              window.__atlasDebug?.getState()?.activeWorldLoaded &&
              window.__atlasDebug?.getState()?.world === w,
            world,
            { timeout: 15_000 },
          );
          await page.evaluate((t) => {
            try {
              localStorage.setItem("atlas.theme", t);
            } catch {
              // Ignore
            }
            document.documentElement.setAttribute("data-theme", t);
          }, theme);
          await page.waitForTimeout(250);
          const loadMs = Date.now() - t0;

          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          );
          expect(overflow).toBe(false);
          expect(errors).toEqual([]);

          const stats = await page.evaluate(() => window.__atlasDebug.getMemoryStats());
          if (vp.width === 1280 && theme === "dark") {
            existing.metrics.push({ world, loadMs, ...stats });
          }

          const outPath = path.join(SCREENS_DIR, `${world}-${vp.width}-${theme}.png`);
          await page.screenshot({ path: outPath });
          page.off("pageerror", onErr);
        }
      }

      existing.measuredAt = new Date().toISOString();
      fs.writeFileSync(metricsPath, JSON.stringify(existing, null, 2), "utf8");
    });
  }
});

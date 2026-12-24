import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { makeBigAtlas } from "../fixtures/big-atlas.js";

const WORLDS = ["zoning"];
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
];
const THEMES = ["light", "dark"];
const SCREENS_DIR = path.resolve("docs/screens");

test.describe("Gallery screenshots and responsive checks", () => {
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
      existing.metrics = existing.metrics.filter((m) => WORLDS.includes(m.world) && m.world !== world);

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
          await page.goto("./#profile=DoHaiSon");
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

  // The city follows the size of the profile: a 3-repo hamlet and a 300-repo metropolis.
  test("captures zoning as a hamlet and as a metropolis", async ({ page }) => {
    test.setTimeout(240_000);
    const scales = [
      { name: "hamlet", body: fs.readFileSync("test/fixtures/atlas-hamlet.json", "utf8") },
      { name: "metropolis", body: JSON.stringify(makeBigAtlas(300)) },
    ];
    const metricsPath = path.join(SCREENS_DIR, "metrics.json");
    const extra = [];
    for (const scale of scales) {
      await page.unroute("**/data/DoHaiSon.atlas.json").catch(() => {});
      await page.route("**/data/DoHaiSon.atlas.json", (r) =>
        r.fulfill({ status: 200, contentType: "application/json", body: scale.body }),
      );
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        for (const vp of [VIEWPORTS[1], VIEWPORTS[3]]) {
          await page.setViewportSize(vp);
          const errors = [];
          const onErr = (err) => errors.push(err.message);
          page.on("pageerror", onErr);
          await page.goto("about:blank");
          await page.goto("./#profile=DoHaiSon");
          await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded, null, { timeout: 30_000 });
          await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
          await page.waitForTimeout(1200);
          const stats = await page.evaluate(() => window.__atlasDebug.getMemoryStats());
          expect(stats.tier).toBe(scale.name);
          expect(errors).toEqual([]);
          if (scale.name === "metropolis" && theme === "dark") {
            // Median frame time over 40 frames (software GL here, so only for comparing runs).
            const frameMs = await page.evaluate(
              () =>
                new Promise((resolve) => {
                  const times = [];
                  let last = performance.now();
                  const tick = () => {
                    const now = performance.now();
                    times.push(now - last);
                    last = now;
                    if (times.length < 40) requestAnimationFrame(tick);
                    else resolve(times.sort((a, b) => a - b)[20]);
                  };
                  requestAnimationFrame(tick);
                }),
            );
            const { drawCalls, triangles, geometries, repoCount, clusterCount, tier } = stats;
            extra.push({ world: "zoning", profile: "metropolis-300", width: vp.width, frameMs: Math.round(frameMs), drawCalls, triangles, geometries, repoCount, clusterCount, tier });
          }
          await page.screenshot({ path: path.join(SCREENS_DIR, `zoning-${scale.name}-${vp.width}-${theme}.png`) });
          page.off("pageerror", onErr);
        }
      }
    }
    if (fs.existsSync(metricsPath)) {
      const data = JSON.parse(fs.readFileSync(metricsPath, "utf8"));
      data.metrics = [...data.metrics.filter((m) => !m.profile), ...extra];
      fs.writeFileSync(metricsPath, JSON.stringify(data, null, 2), "utf8");
    }
  });
});

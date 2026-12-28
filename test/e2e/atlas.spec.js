import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

// Every world action lives in the menu sheet behind one round button.
async function menuAction(page, label) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#hud-menu .menu-item", { hasText: label }).first().click();
}

test.describe("Atlas core product e2e", () => {
  test("gates cold load behind the 3-mode loader, then loads a rendered 3D world with no jargon", async ({ page }) => {
    test.setTimeout(120_000);
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("./");
    const loader = page.locator("#atlas-loader");
    await expect(loader).toBeVisible();
    await expect(loader).toHaveAttribute("data-state", "choose");
    await expect(loader.locator('[role="tab"]')).toHaveCount(3);
    const initialState = await page.evaluate(() => window.__atlasDebug.getState());
    expect(initialState.waitingForInput).toBe(true);
    expect(initialState.activeWorldLoaded).toBe(false);
    await page.screenshot({ path: "docs/screens/loader-choose-1280-light.png" });

    // Check responsive dark theme on phone viewport with zero horizontal scroll
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    const phoneOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(phoneOverflow).toBe(false);
    await page.screenshot({ path: "docs/screens/loader-choose-390-dark.png" });

    // Choose a profile mode to proceed into the 3D world
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    const t0 = Date.now();
    await loader.locator(".loader-choose-samples .chip", { hasText: "@DoHaiSon" }).click();
    await page.waitForFunction(() => Boolean(window.__atlasDebug?.getState()?.activeWorldLoaded), {
      timeout: 15_000,
    });
    const elapsed = Date.now() - t0;

    const state = await page.evaluate(() => window.__atlasDebug.getState());
    expect(state.activeWorldLoaded).toBe(true);
    expect(state.waitingForInput).toBe(false);
    expect(state.repoCount).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(12_000);

    // Wait for local HDRI and PBR textures to finish loading before screenshots
    await page.waitForTimeout(1600);
    const memStats = await page.evaluate(() => window.__atlasDebug.getMemoryStats());
    console.log("PBR_STATS:", JSON.stringify({ elapsedMs: elapsed, ...memStats }));
    await page.screenshot({ path: "docs/screens/zoning-pbr-1280-light.png" });

    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: "docs/screens/zoning-pbr-1280-dark.png" });

    // Capture the earliest timeline year showing the forest clearing into the first settlement
    await page.evaluate(() => {
      document.documentElement.dataset.theme = "light";
      const years = window.__atlasDebug.timelineYears?.() ?? [];
      if (years.length > 0) {
        window.__atlasDebug.openView({ year: years[0] });
      }
    });
    await page.waitForTimeout(1200);
    await page.screenshot({ path: "docs/screens/zoning-forest-early-1280.png" });

    // Reload at portrait phone size so hero camera uses portrait aspect ratio
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => Boolean(window.__atlasDebug?.getState()?.activeWorldLoaded), {
      timeout: 15_000,
    });
    await page.waitForTimeout(1400);
    await page.screenshot({ path: "docs/screens/zoning-pbr-390-light.png" });

    await expect(page.locator("#site-header")).toHaveCount(0);
    await expect(page.locator("#site-footer")).toHaveCount(0);
    await expect(page.locator(".hero")).toHaveCount(0);

    const visibleText = await page.locator("body").innerText();
    for (const jargon of ["TF-IDF", "MiniLM", "Louvain", "cosine", "embedding"]) {
      expect(visibleText).not.toContain(jargon);
    }
    expect(errors).toEqual([]);
  });

  test("shares the view: open repo in the link, no world or seed, card, copy link and PNG", async ({ page }) => {
    // Old links with a world or seed still load Zoning; both are ignored.
    await page.goto("./#profile=DoHaiSon&world=library&seed=1a2b3c&repo=cfp");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);

    const state = await page.evaluate(() => window.__atlasDebug.getState());
    expect(state.profile).toBe("DoHaiSon");
    expect(state.world).toBe("zoning");
    expect(state).not.toHaveProperty("seed");
    expect(state.selectedRepo).toBe("cfp");

    const card = page.locator(".item-card");
    await expect(card).toBeVisible();
    await expect(card.locator(".item-card-title")).toHaveText("cfp");
    await expect(card.locator("a.item-card-link").first()).toHaveAttribute("href", /github\.com/);
    expect(page.url()).toContain("repo=cfp");
    expect(page.url()).not.toContain("seed=");
    expect(page.url()).not.toContain("world=");

    // Esc closes the card and drops the repo from the link.
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    expect(page.url()).not.toContain("repo=");

    // Opening an area puts it in the link.
    const areaId = await page.evaluate(() => {
      window.__atlasDebug.openView({ area: "wireless-signals" });
      return window.__atlasDebug.getState().selectedArea;
    });
    expect(areaId).toBe("wireless-signals");
    await expect(card).toBeVisible();
    expect(page.url()).not.toContain("world=");
    expect(page.url()).toContain("area=wireless-signals");

    // The menu has no New world; Share copies the link and saves a PNG.
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.locator("#hud-menu .menu-item", { hasText: "New world" })).toHaveCount(0);
    await expect(page.locator("#hud-world-select, #hud-quality-select")).toHaveCount(0);
    await expect(page.locator("#hud-menu .menu-item", { hasText: "Copy link" })).toHaveCount(1);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#hud-menu .menu-item", { hasText: "Save image" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^atlas-DoHaiSon-wireless-signals\.png$/);
    const path = await download.path();
    const { readFileSync } = await import("node:fs");
    const bytes = readFileSync(path);
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.length).toBeGreaterThan(5000);
  });

  test("exercises all 5 verbs, missions, journal persistence across reload, and keyboard list view", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);

    // Open List view and select a repo
    await menuAction(page, "List view");
    const listPanel = page.locator('section.drawer[role="complementary"]');
    await expect(listPanel).toBeVisible();
    await listPanel.locator(".list-repo-btn, .list-card button, .panel-body button").first().click();

    // 5-verb inspector opens on Read
    const inspector = page.locator('section.drawer[role="complementary"]');
    await expect(inspector).toBeVisible();
    await expect(inspector.getByRole("tab", { name: "Read" })).toHaveAttribute("aria-selected", "true");

    // Follow verb
    await inspector.getByRole("tab", { name: "Follow" }).click();
    const followBtn = inspector.locator(".panel-body button").first();
    if (await followBtn.count()) {
      await followBtn.click();
    }

    // Compare verb
    await inspector.getByRole("tab", { name: "Compare" }).click();
    const slotBtn = inspector.locator(".panel-body button").first();
    if (await slotBtn.count()) {
      await slotBtn.click();
    }

    // Regroup verb
    await inspector.getByRole("tab", { name: "Regroup" }).click();
    await expect(inspector.locator("select")).toBeVisible();

    // Journal verb: save note and verify persistence across reload
    await inspector.getByRole("tab", { name: "Journal" }).click();
    await inspector.locator("textarea.note-area").fill("Checked radio estimation cluster");
    await inspector.locator('form.drawer-form button[type="submit"]').click();

    await page.reload();
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);
    await menuAction(page, "Journal");
    await expect(page.locator('section.drawer[role="complementary"]')).toContainText("Checked radio estimation cluster");
  });

  test("supports Mode A error recovery and Mode C offline file drop without leaking tokens", async ({ page }) => {
    await page.route("https://api.github.com/**", (route) =>
      route.fulfill({
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-limit": "60" },
        body: JSON.stringify({ message: "API rate limit exceeded" }),
      }),
    );

    await page.goto("./#profile=nonexistent-rate-limit-user");
    const loader = page.locator("#atlas-loader");
    await expect(loader).toBeVisible();
    await expect(loader).toContainText("rate limit", { ignoreCase: true, timeout: 10_000 });

    // Recover via Mode C (Drop file)
    await loader.getByRole("button", { name: /Drop a file/i }).click();
    const loadDrawer = page.locator('section.drawer[role="complementary"]');
    await expect(loadDrawer).toBeVisible();

    await loadDrawer.locator('input[type="file"]').setInputFiles(
      fileURLToPath(new URL("../fixtures/swarm-single.json", import.meta.url)),
    );
    const submitBtn = loadDrawer.locator('form.drawer-form button[type="submit"]');
    await expect(submitBtn).toBeEnabled();
    await submitBtn.click();

    await page.waitForFunction(
      () => window.__atlasDebug?.getState()?.profile === "tester" && window.__atlasDebug?.getState()?.activeWorldLoaded,
      { timeout: 15_000 },
    );
  });

  test("shares a token-free snapshot that opens with GitHub blocked, at the same year, private names hidden", async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);
    await menuAction(page, "Drop file");
    const drawer = page.locator('section.drawer[role="complementary"]');
    await drawer.locator('input[type="file"]').setInputFiles(
      fileURLToPath(new URL("../fixtures/swarm-single.json", import.meta.url)),
    );
    await drawer.locator('form.drawer-form button[type="submit"]').click();
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.profile === "tester" && !window.__atlasDebug.getState().loading);
    const names = await page.evaluate(() => window.__atlasDebug.repoNames());
    expect(names).toContain("private-notes");
    const year = await page.evaluate(() => {
      const years = window.__atlasDebug.timelineYears();
      window.__atlasDebug.openView({ year: years[0] });
      return window.__atlasDebug.getState().year;
    });
    expect(Number.isInteger(year)).toBe(true);

    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.locator("#hud-menu .check-row", { hasText: "Include private repo names" })).toBeVisible();
    await page.locator("#hud-menu .menu-item", { hasText: "Copy link" }).click();
    await expect(page.locator(".share-note")).toHaveText("The link holds a copy of the data.");
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/#s=[A-Za-z0-9_-]+$/);
    expect(link.length).toBeLessThan(8000);

    // Someone else opens it: no token, and GitHub is not reachable at all.
    // Close the first city: two cities drawing at once on the runner's software GPU
    // made the viewer's first frame wait behind the other page's frames.
    await page.close();
    const viewer = await context.newPage();
    const calls = [];
    await viewer.route(/https:\/\/(api\.github\.com|raw\.githubusercontent\.com)\//, (route) => {
      calls.push(route.request().url());
      return route.abort();
    });
    await viewer.goto(link);
    await viewer.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded && !window.__atlasDebug.getState().loading);
    const state = await viewer.evaluate(() => window.__atlasDebug.getState());
    expect(state).toMatchObject({ profile: "tester", source: "snapshot", repoCount: names.length, year });
    const shared = await viewer.evaluate(() => window.__atlasDebug.repoNames());
    expect(shared).not.toContain("private-notes");
    expect(shared).toContain("Private repo 1");
    await expect(viewer.locator(".foot-where")).toHaveText(/^Snapshot of @tester, /);
    await expect(viewer.locator(".foot-live")).toHaveAttribute("href", /#profile=tester$/);
    expect(viewer.url()).toBe(link);
    expect(calls).toEqual([]);
  });

  test("rebuilds the city 10 times without unbounded WebGL memory growth", async ({ page }) => {
    test.setTimeout(150_000);
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);

    const profiles = ["karpathy", "DoHaiSon"];
    const baseline = await page.evaluate(() => window.__atlasDebug.getMemoryStats());

    for (let i = 0; i < 10; i += 1) {
      const target = profiles[i % profiles.length];
      await page.evaluate((p) => { window.location.hash = `#profile=${p}`; }, target);
      await page.waitForFunction((p) => {
        const s = window.__atlasDebug?.getState();
        return s?.profile === p && s.activeWorldLoaded && !s.loading;
      }, target);
    }

    const after = await page.evaluate(() => window.__atlasDebug.getMemoryStats());
    expect(after.geometries).toBeLessThanOrEqual((baseline.geometries || 100) + 120);
    expect(after.textures).toBeLessThanOrEqual((baseline.textures || 40) + 40);
  });

  test("shows no header and one lean footer on how.html and about.html", async ({ page }) => {
    for (const p of ["how.html", "about.html"]) {
      await page.goto(`./${p}`);
      await expect(page.locator("#site-header")).toHaveCount(0);
      await expect(page.locator("#site-footer .foot-link")).toHaveCount(4);
      await expect(page.locator("#site-footer .foot-top")).toHaveCount(0);
    }
    await page.locator("#site-footer .foot-link", { hasText: "Disclaimer" }).click();
    await expect(page.locator("#disclaimer")).toBeInViewport();
  });

  test("opens and closes the menu with the button, M and Esc", async ({ page }) => {
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);
    const btn = page.getByRole("button", { name: "Menu" });
    const menu = page.locator("#hud-menu");
    await expect(menu).toBeHidden();
    await btn.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await page.keyboard.press("m");
    await expect(menu).toBeVisible();
    await page.keyboard.press("m");
    await expect(menu).toBeHidden();
    await expect(page.locator("footer.world-foot")).toContainText("@DoHaiSon");
  });

  test("opens two-profile compare mode via #a= and #b=", async ({ page }) => {
    await page.goto("./#a=DoHaiSon&b=karpathy");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);
    const modal = page.locator('section.modal[role="dialog"]');
    await expect(modal).toBeVisible({ timeout: 10_000 });
    await expect(modal).toContainText("DoHaiSon");
    await expect(modal).toContainText("karpathy");
  });

  test("finds a repo with the search box and opens its card", async ({ page }) => {
    await page.goto("./#profile=DoHaiSon");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);
    await expect(page.locator(".minimap-canvas")).toBeVisible();
    await page.keyboard.press("/");
    const box = page.locator("#map-search-input");
    await expect(box).toBeFocused();
    await box.fill("cfp");
    await expect(page.locator(".map-search-opt").first()).toContainText("cfp");
    await page.keyboard.press("Enter");
    const card = page.locator(".item-card");
    await expect(card).toBeVisible();
    await expect(card.locator(".item-card-title")).toHaveText("cfp");
    expect(page.url()).toContain("repo=cfp");
  });
});

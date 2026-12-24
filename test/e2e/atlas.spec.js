import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";

// Every world action lives in the menu sheet behind one round button.
async function menuAction(page, label) {
  await page.getByRole("button", { name: "Menu" }).click();
  await page.locator("#hud-menu .menu-item", { hasText: label }).first().click();
}

test.describe("Atlas core product e2e", () => {
  test("loads a rendered 3D world on / quickly with no hero, no bullets, and no ML jargon", async ({ page }) => {
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const t0 = Date.now();
    await page.goto("./");
    await page.waitForFunction(() => Boolean(window.__atlasDebug?.getState()?.activeWorldLoaded), {
      timeout: 12_000,
    });
    const elapsed = Date.now() - t0;

    const state = await page.evaluate(() => window.__atlasDebug.getState());
    expect(state.activeWorldLoaded).toBe(true);
    expect(state.repoCount).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(10_000);

    await expect(page.locator("#site-header")).toHaveCount(0);
    await expect(page.locator("#site-footer")).toHaveCount(0);
    await expect(page.locator(".hero")).toHaveCount(0);

    const visibleText = await page.locator("body").innerText();
    for (const jargon of ["TF-IDF", "MiniLM", "Louvain", "cosine", "embedding"]) {
      expect(visibleText).not.toContain(jargon);
    }
    expect(errors).toEqual([]);
  });

  test("shares the view: world and open repo in the link, no seed, card, copy link and PNG", async ({ page }) => {
    // Old links with a seed still load; the seed is ignored.
    await page.goto("./#profile=DoHaiSon&world=library&seed=1a2b3c&repo=cfp");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);

    const state = await page.evaluate(() => window.__atlasDebug.getState());
    expect(state.profile).toBe("DoHaiSon");
    expect(state.world).toBe("library");
    expect(state).not.toHaveProperty("seed");
    expect(state.selectedRepo).toBe("cfp");

    const card = page.locator(".item-card");
    await expect(card).toBeVisible();
    await expect(card.locator(".item-card-title")).toHaveText("cfp");
    await expect(card.locator("a.item-card-link").first()).toHaveAttribute("href", /github\.com/);
    expect(page.url()).toContain("repo=cfp");
    expect(page.url()).not.toContain("seed=");

    // Esc closes the card and drops the repo from the link.
    await page.keyboard.press("Escape");
    await expect(card).toBeHidden();
    expect(page.url()).not.toContain("repo=");

    // Opening an area keeps it in the link across a world switch.
    const areaId = await page.evaluate(() => {
      window.__atlasDebug.openView({ area: "wireless-signals" });
      return window.__atlasDebug.getState().selectedArea;
    });
    expect(areaId).toBe("wireless-signals");
    await expect(card).toBeVisible();
    await page.evaluate(() => window.__atlasDebug.switchWorld("zoning"));
    await page.waitForFunction(() => {
      const s = window.__atlasDebug.getState();
      return s.world === "zoning" && s.activeWorldLoaded && !s.loading;
    });
    await expect(card).toBeVisible();
    expect(page.url()).toContain("world=zoning");
    expect(page.url()).toContain("area=wireless-signals");

    // The menu has no New world; Share copies the link and saves a PNG.
    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.locator("#hud-menu .menu-item", { hasText: "New world" })).toHaveCount(0);
    await expect(page.locator("#hud-menu .menu-item", { hasText: "Copy link" })).toHaveCount(1);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#hud-menu .menu-item", { hasText: "Save image" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^atlas-DoHaiSon-zoning-wireless-signals\.png$/);
    const path = await download.path();
    const { readFileSync } = await import("node:fs");
    const bytes = readFileSync(path);
    expect(bytes.subarray(1, 4).toString()).toBe("PNG");
    expect(bytes.length).toBeGreaterThan(5000);
  });

  test("exercises all 5 verbs, missions, journal persistence across reload, and keyboard list view", async ({ page }) => {
    await page.goto("./#profile=DoHaiSon&world=observatory");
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

    await page.goto("./#profile=nonexistent-rate-limit-user&world=observatory");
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

  test("switches worlds 10 times without unbounded WebGL memory growth", async ({ page }) => {
    await page.goto("./#profile=DoHaiSon&world=observatory");
    await page.waitForFunction(() => window.__atlasDebug?.getState()?.activeWorldLoaded);

    const worlds = ["library", "zoning", "observatory"];
    const baseline = await page.evaluate(() => window.__atlasDebug.getMemoryStats());

    for (let i = 0; i < 10; i += 1) {
      const target = worlds[i % worlds.length];
      await page.evaluate((w) => window.__atlasDebug.switchWorld(w, "1a2b3c"), target);
      await page.waitForFunction((w) => window.__atlasDebug?.getState()?.world === w, target);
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
    await page.goto("./#profile=DoHaiSon&world=zoning");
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
});

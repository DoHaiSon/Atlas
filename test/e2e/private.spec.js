import { expect, test } from "@playwright/test";

test("private.html shows the Token tab, hides Public, and calls no other host", async ({ page, baseURL }) => {
  const site = new URL(baseURL).host;
  const hosts = new Set();
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith("http")) hosts.add(url.host);
  });

  await page.goto("./private.html");
  // The token page opens the Load drawer by itself.
  const drawer = page.locator('section.drawer[role="complementary"]');
  // CI runners are slow; the drawer opens at start but give it room.
  await expect(drawer).toBeVisible({ timeout: 20_000 });
  await expect(drawer.getByRole("tab", { name: /token/i })).toHaveAttribute("aria-selected", "true");
  await expect(drawer.getByRole("tab", { name: /public/i })).toHaveCount(0);
  await page.waitForTimeout(1500);

  const others = [...hosts].filter((h) => h !== site && h !== "api.github.com");
  expect(others).toEqual([]);
});

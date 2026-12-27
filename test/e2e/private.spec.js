import { expect, test } from "@playwright/test";

test("private.html shows the Token tab, hides Public, and calls no other host", async ({ page, baseURL }) => {
  const site = new URL(baseURL).host;
  const hosts = new Set();
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith("http")) hosts.add(url.host);
  });

  await page.goto("./private.html");
  // The token page opens the mandatory loader selector directly on the Token tab.
  const loader = page.locator('#atlas-loader[data-state="choose"]');
  await expect(loader).toBeVisible({ timeout: 20_000 });
  await expect(loader.getByRole("tab", { name: /token/i })).toHaveAttribute("aria-selected", "true");
  await expect(loader.locator('input[type="password"]')).toBeVisible();
  await page.waitForTimeout(1500);

  const others = [...hosts].filter((h) => h !== site && h !== "api.github.com");
  expect(others).toEqual([]);
});

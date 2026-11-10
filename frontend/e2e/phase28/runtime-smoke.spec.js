import { expect, test } from "@playwright/test";

test("bundled Chromium opens the public buyer registration page", async ({ page }) => {
  await page.goto("/auth/buyer-register");
  await expect(page.getByRole("heading", { name: "Create a buyer account" })).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

test("Staff Reports page fits a mobile viewport and its export menu opens by keyboard", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/auth/buyer-login/${fixtures.organization.slug}`);
  await page.getByPlaceholder("Email Address").fill(fixtures.buyerStaff.email);
  await page.getByPlaceholder("Password").fill(fixtures.buyerStaff.password);
  const loginPromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login"),
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  expect((await loginPromise).status()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);

  await page.goto("/buyer/reports");
  await expect(page.getByRole("heading", { name: "Procurement Reporting & Analytics" })).toBeVisible();
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);

  const exportButton = page.getByRole("button", { name: /Export/ }).first();
  await expect(exportButton).toBeVisible();
  await exportButton.focus();
  await expect(exportButton).toBeFocused();
  await exportButton.press("Space");
  const exportMenu = page.getByText("Export procurement report", { exact: true });
  await expect(exportMenu).toBeVisible();
  const menuBox = await page.locator(".ant-popover:visible").boundingBox();
  expect(menuBox).toBeTruthy();
  expect(menuBox.x).toBeGreaterThanOrEqual(0);
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(dimensions.viewport);
});

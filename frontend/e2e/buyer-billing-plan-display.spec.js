import { expect, test } from "@playwright/test";
import path from "node:path";
import { mkdir } from "node:fs/promises";

const stateDirectory = process.env.PHASE2_STORAGE_STATE_DIRECTORY;
const apiBase = process.env.BIDMI_E2E_BACKEND_URL;
if (!stateDirectory || !apiBase) throw new Error("Isolated synthetic Buyer state and API URL are required");
test.use({ storageState: path.join(stateDirectory, "buyer-admin.json") });

test("Buyer sees six synthetic plan interval prices with checkout disabled and Enterprise contact-sales-only", async ({ page }) => {
  const sizes = [
    { label: "desktop", width: 1440, height: 960 },
    { label: "tablet", width: 768, height: 1024 },
    { label: "mobile", width: 390, height: 844 },
  ];
  const appPlanResponsePromise = page.waitForResponse((response) => response.url().includes("/api/v1/billing/plans") && response.request().method() === "GET");
  const response = await page.goto("/buyer/billing", { waitUntil: "domcontentloaded" });
  expect(response?.status()).toBe(200);
  const appPlanResponse = await appPlanResponsePromise;
  const appPlanPayload = await appPlanResponse.json();
  const appPlans = appPlanPayload.data ?? appPlanPayload;
  expect(appPlans.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSales).toBe(true);
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();

  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
    const auth = typeof root.auth === "string" ? JSON.parse(root.auth) : root.auth;
    return auth?.accessToken;
  });
  const plansResponse = await page.request.get(`${apiBase.replace(/\/$/, "")}/api/v1/billing/plans`, { headers: { Authorization: `Bearer ${token}` } });
  expect(plansResponse.status()).toBe(200);
  const planPayload = await plansResponse.json();
  const billing = planPayload.data ?? planPayload;
  expect(billing.checkoutAvailable).toBe(false);
  const amounts = new Map(billing.plans.map((plan) => [plan.code, plan.prices.map((price) => `${price.interval}:${price.amountMinor}:${price.currency}`).sort()]));
  expect(amounts.get("BASIC")).toEqual(["MONTH:1180000:INR", "YEAR:14160000:INR"]);
  expect(amounts.get("BUSINESS")).toEqual(["MONTH:2360000:INR", "YEAR:28320000:INR"]);
  expect(amounts.get("ENTERPRISE")).toEqual(["MONTH:3540000:INR", "YEAR:42480000:INR"]);
  expect(billing.plans.find((plan) => plan.code === "ENTERPRISE")?.contactSales).toBe(true);

  const monthlyCardAmounts = ["11,800", "23,600"];
  const yearlyCardAmounts = ["141,600", "283,200"];
  await mkdir(process.env.PLAYWRIGHT_OUTPUT_DIR, { recursive: true });
  for (const size of sizes) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.locator("label.ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
    for (const amount of monthlyCardAmounts) await expect(page.locator("#root")).toContainText(amount);
    const enterpriseCard = page.locator(".ant-row > .ant-col").filter({ hasText: "Built for enterprises requiring complete procurement automation." });
    await expect(enterpriseCard.getByRole("button", { name: "Contact sales", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: /checkout unavailable|continue to checkout/i })).toHaveCount(0);

    await page.locator("label.ant-radio-button-wrapper").filter({ hasText: "Annual" }).click();
    for (const amount of yearlyCardAmounts) await expect(page.locator("#root")).toContainText(amount);
    const overflow = await page.evaluate(() => ({ document: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    expect(overflow.document, `${size.label} page should not overflow horizontally`).toBeLessThanOrEqual(overflow.viewport);
    await page.screenshot({ path: path.join(process.env.PLAYWRIGHT_OUTPUT_DIR, `buyer-billing-${size.label}.png`), fullPage: true });
  }

  await page.setViewportSize({ width: 1440, height: 960 });
  await page.locator('input[type="radio"][value="MONTH"]').focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("radio", { name: "Annual" })).toBeChecked();
  await expect(page.getByRole("button", { name: /checkout unavailable|continue to checkout/i })).toHaveCount(0);
});

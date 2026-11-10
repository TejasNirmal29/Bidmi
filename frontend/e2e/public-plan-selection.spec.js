import { expect, test } from "@playwright/test";

const catalog = {
  plans: [
    {
      code: "BASIC", name: "Basic", description: "Starter plan", supportTier: null,
      features: { featureRfq: true, featureBidSubmission: true, featurePurchaseOrders: false },
      limits: { maxVendors: 25, maxSuperAdmins: 1, maxEmployees: 3, storageMb: null },
      procurement: { enabled: true, tier: "SILVER", offerTiers: ["L1"] },
      isDefault: true, prices: [], contactSales: false,
    },
    {
      code: "TEAM_PLUS", name: "Team Plus", description: "A custom database plan", supportTier: "24h",
      features: { featureRfq: true, featurePurchaseOrders: true },
      limits: { maxVendors: 250, maxSuperAdmins: 3, maxEmployees: 30, storageMb: 102400 },
      procurement: { enabled: false, tier: "TRIAL", offerTiers: [] },
      isDefault: false, prices: [], contactSales: false,
    },
  ],
  availableIntervals: [],
  trial: null,
  checkoutReady: false,
  policyBlockers: ["Checkout is unavailable while billing setup is being finalized."],
};

test("public plans use the database catalog and direct new buyers to create a profile", async ({ page }) => {
  await page.route("**/api/v1/billing/catalog", (route) => route.fulfill({ json: { success: true, data: catalog } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/plans");

  await expect(page.getByRole("heading", { name: "Choose a plan for your team" })).toBeVisible();
  const basic = page.locator(".ant-card").filter({ has: page.getByRole("heading", { name: "Basic" }) }).first();
  const custom = page.locator(".ant-card").filter({ has: page.getByRole("heading", { name: "Team Plus" }) }).first();
  await expect(basic.getByText("Default", { exact: true })).toBeVisible();
  await expect(custom.getByText("A custom database plan")).toBeVisible();
  await expect(page.getByText("₹1,999")).toHaveCount(0);
  await expect(page.getByText("₹5,999")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Create buyer profile to view plans" })).toHaveCount(2);
  await basic.getByRole("button", { name: "Create buyer profile to view plans" }).click();
  await expect(page).toHaveURL(/\/auth\/buyer-register$/);
  await expect(page.getByRole("heading", { name: "Create a buyer profile" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

import { expect, test } from "@playwright/test";

const apiBase = () => `${process.env.BIDMI_E2E_BACKEND_URL}/api/v1`;

async function token(page) {
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

test("Platform Admin creates and edits a database plan while draft pricing stays private", async ({ browser }) => {
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state, "Requires the authenticated synthetic Platform Admin from the guarded isolated runner");
  const context = await browser.newContext({ storageState: state });
  const page = await context.newPage();
  const code = `E2E_${Date.now().toString(36).toUpperCase()}`;
  const headers = async () => ({ Authorization: `Bearer ${await token(page)}` });

  await page.goto("/platform/plans");
  await expect(page.getByRole("heading", { name: "Plans" })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("platform-plan-entitlement-configuration.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Create Plan" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("Code").fill(code);
  await modal.getByLabel("Plan name").fill("Phase 43 Synthetic Draft");
  await modal.getByLabel("Trial duration (days)").fill("14");
  await modal.getByLabel("Include Iravya Procurement in this plan").click();
  const tier = modal.getByRole("combobox", { name: "Included Procurement tier" });
  await tier.click();
  await tier.press("ArrowDown");
  await tier.press("ArrowDown");
  await tier.press("Enter");
  const offers = modal.getByRole("combobox", { name: "Available offer tiers" });
  await offers.fill("L1");
  await expect(page.locator(".ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option").filter({ hasText: /^L1$/ })).toBeVisible();
  await offers.press("Enter");
  await offers.press("Escape");
  const offerField = modal.locator(".ant-form-item").filter({ hasText: "Available offer tiers" });
  await expect(offerField.locator(".ant-select-selection-item")).toHaveText(["L1"]);
  await modal.getByRole("button", { name: "OK" }).click();
  await expect(modal).toBeHidden();

  let response = await page.request.get(`${apiBase()}/platform/plans`, { headers: await headers() });
  expect(response.status()).toBe(200);
  let plan = (await response.json()).data.find((item) => item.code === code);
  expect(plan).toMatchObject({ name: "Phase 43 Synthetic Draft", publicationStatus: "DRAFT", trialDurationDays: 14 });
  expect(plan.procurement).toMatchObject({ enabled: true, tier: "GOLD" });
  expect(plan.procurementOfferTiers).toContain("L1");

  response = await page.request.get(`${apiBase()}/billing/catalog`);
  expect(response.status()).toBe(200);
  expect((await response.json()).data.plans.some((item) => item.code === code)).toBe(false);

  await page.reload();
  const row = page.getByRole("row").filter({ hasText: code });
  await expect(row).toContainText("Phase 43 Synthetic Draft");
  await expect(row.getByRole("button", { name: "View Phase 43 Synthetic Draft plan details" })).toBeVisible();
  await row.getByRole("button", { name: "Edit Phase 43 Synthetic Draft plan" }).click();
  const edit = page.getByRole("dialog");
  await edit.getByLabel("Plan name").fill("Phase 43 Synthetic Published");
  await edit.getByLabel("Trial duration (days)").fill("7");
  const publication = edit.getByRole("combobox", { name: "Publication status" });
  await publication.click();
  await publication.press("ArrowDown");
  await publication.press("Enter");
  await edit.getByRole("button", { name: "OK" }).click();
  await expect(edit).toBeHidden();

  const draft = await page.request.post(`${apiBase()}/platform/billing/prices/drafts`, {
    headers: { ...(await headers()), "Content-Type": "application/json" },
    data: { planCode: code, interval: "MONTH", amountMinor: 123456 },
  });
  expect(draft.status()).toBe(200);
  const draftBody = (await draft.json()).data;
  expect(draftBody.id).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: code })).toContainText("Phase 43 Synthetic Published");
  response = await page.request.get(`${apiBase()}/platform/plans`, { headers: await headers() });
  plan = (await response.json()).data.find((item) => item.code === code);
  expect(plan).toMatchObject({ publicationStatus: "PUBLIC", trialDurationDays: 7 });
  expect(plan.prices.some((price) => price.id === draftBody.id && !price.isApproved)).toBe(true);

  response = await page.request.get(`${apiBase()}/billing/catalog`);
  const publicPlan = (await response.json()).data.plans.find((item) => item.code === code);
  expect(publicPlan).toBeTruthy();
  expect(publicPlan.prices).toEqual([]);
  expect(JSON.stringify(publicPlan)).not.toContain("1234.56");

  const buyerState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  const vendorState = process.env.PLAYWRIGHT_BILLING_VENDOR_STATE;
  for (const [role, roleState] of [["Buyer", buyerState], ["Vendor", vendorState]]) {
    if (!roleState) continue;
    const roleContext = await browser.newContext({ storageState: roleState });
    const rolePage = await roleContext.newPage();
    await rolePage.goto("/");
    const roleToken = await token(rolePage);
    expect(roleToken, `${role} synthetic access token`).toBeTruthy();
    await rolePage.goto("/platform/plans");
    await expect(rolePage).not.toHaveURL(/\/platform\/plans/);
    const denied = await rolePage.request.get(`${apiBase()}/platform/plans`, { headers: { Authorization: `Bearer ${roleToken}` } });
    const deniedBody = await denied.json().catch(() => null);
    expect([401, 402, 403], `${role} is denied platform plan management`).toContain(denied.status());
    expect(deniedBody?.success).not.toBe(true);
    expect(deniedBody?.data).toBeUndefined();
    await roleContext.close();
  }
  await context.close();
});

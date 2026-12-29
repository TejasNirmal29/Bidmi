import { expect, test } from "@playwright/test";

async function token(page) {
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function buyerGet(page, pathname, accessToken) {
  const response = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1${pathname}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(response.ok(), `${pathname} returned HTTP ${response.status()}`).toBeTruthy();
  return (await response.json()).data;
}

test("Buyer can start a paid checkout during a card-free trial without ending the trial or charging", async ({ browser }) => {
  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_TRIAL_STATE;
  test.skip(!statePath || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL, "Requires the isolated local trial fixture");
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;
  const providerStateBefore = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
  try {
    await page.goto("/buyer/billing");
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const accessToken = await token(page);
    const plans = await buyerGet(page, "/billing/plans", accessToken);
    expect(plans.trial).toMatchObject({ approved: true, durationDays: 30, paymentMethodRequired: false });
    const basic = plans.plans.find((plan) => plan.code === "BASIC");
    expect(basic).toMatchObject({ trialAvailable: true, trialDurationDays: 30 });
    await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
    const card = page.locator(".ant-card").filter({ hasText: /^Basic/ }).first();
    await card.getByRole("button", { name: "Start 30-day free trial" }).click();
    await expect(page.getByText("Trial active", { exact: true })).toBeVisible();
    await expect(page.getByText("Subscription Renewal & Cancellation Policy", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Cancellation effective timing", { exact: true })).toHaveCount(0);

    const state = await buyerGet(page, "/billing/subscription?limit=10&offset=0", accessToken);
    expect(state.subscription).toMatchObject({ status: "TRIALING", trialActive: true, planCode: "BASIC", paidAccessActive: false });
    expect(state.subscription.providerSubscriptionId).toBeFalsy();
    expect(state.subscription.trialCatalogEntryId).toBeTruthy();
    expect(state.subscription.interval).toBeNull();
    expect(state.subscription.amountMinor).toBeNull();
    expect(state.subscription.currency).toBeNull();
    expect(state.subscription.trialEndsAt).toBeTruthy();
    const remaining = new Date(state.subscription.trialEndsAt).getTime() - Date.now();
    expect(remaining).toBeGreaterThan(29 * 86_400_000);
    expect(remaining).toBeLessThanOrEqual(30 * 86_400_000 + 10_000);
    const [payments, invoices] = await Promise.all([
      buyerGet(page, "/billing/payments?limit=10&offset=0", accessToken),
      buyerGet(page, "/billing/invoices?limit=10&offset=0", accessToken),
    ]);
    expect(payments.total).toBe(0);
    expect(invoices.total).toBe(0);

    const rejectedCheckout = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/checkout`, {
      headers: { Authorization: `Bearer ${accessToken}`, "Idempotency-Key": `trial-conversion-${Date.now()}` },
      data: { planCode: "BASIC", interval: "MONTH" },
    });
    expect(rejectedCheckout.status()).toBe(201);
    const fakeState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    expect(fakeState.subscriptions).toHaveLength(providerStateBefore.subscriptions.length + 1);
    expect(fakeState.payments).toHaveLength(providerStateBefore.payments.length);
    expect(fakeState.mutationCounts.subscriptionCreate).toBe(providerStateBefore.mutationCounts.subscriptionCreate + 1);
    const pendingCheckout = await buyerGet(page, "/billing/subscription?limit=10&offset=0", accessToken);
    expect(pendingCheckout.subscription).toMatchObject({ status: "TRIALING", trialActive: true, paidAccessActive: false });
    expect(pendingCheckout.pendingCheckout).toMatchObject({ planCode: "BASIC", interval: "MONTH" });
  } finally { await context.close(); }
});

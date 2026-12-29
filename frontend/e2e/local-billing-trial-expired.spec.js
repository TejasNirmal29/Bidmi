import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

async function token(page) {
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function apiGet(page, pathname, accessToken) {
  const response = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1${pathname}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(response.ok(), `${pathname} returned HTTP ${response.status()}`).toBeTruthy();
  return (await response.json()).data;
}

test("expired trial has no paid access, repeat enrollment is rejected, and no provider charge exists", async ({ browser }) => {
  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_TRIAL_STATE;
  test.skip(!statePath || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL, "Requires the controlled local trial-expiry fixture");
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;
  try {
    await page.goto("/buyer/billing");
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const accessToken = await token(page);
    const providerBefore = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    const state = await apiGet(page, "/billing/subscription?limit=10&offset=0", accessToken);
    expect(state.subscription).toMatchObject({ status: "PENDING_AUTHORIZATION", paidAccessActive: false });
    expect(state.pendingCheckout).toMatchObject({ planCode: "BASIC", interval: "MONTH" });
    const retry = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/trial`, {
      headers: { Authorization: `Bearer ${accessToken}`, "Idempotency-Key": `trial-repeat-${randomUUID()}` },
      data: { planCode: "BASIC", interval: "MONTH" },
    });
    expect(retry.status()).toBe(409);
    const [payments, invoices, provider] = await Promise.all([
      apiGet(page, "/billing/payments?limit=10&offset=0", accessToken),
      apiGet(page, "/billing/invoices?limit=10&offset=0", accessToken),
      (await page.request.get(`${fakeUrl}/__test__/state`)).json(),
    ]);
    expect(payments.total).toBe(0);
    expect(invoices.total).toBe(0);
    expect(provider.subscriptions).toHaveLength(providerBefore.subscriptions.length);
    expect(provider.payments).toHaveLength(providerBefore.payments.length);
  } finally { await context.close(); }
});

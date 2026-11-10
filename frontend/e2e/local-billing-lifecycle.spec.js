import { createHmac, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

async function accessToken(page) {
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function apiGet(page, pathname) {
  const response = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1${pathname}`, {
    headers: { Authorization: `Bearer ${await accessToken(page)}` },
  });
  expect(response.ok(), `${pathname} returned HTTP ${response.status()}`).toBeTruthy();
  return (await response.json()).data;
}

test("failed payment stays unpaid, shows a clear status and has no invoice or activation message", async ({ browser }) => {
  test.skip(!process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL || !process.env.PLAYWRIGHT_LOCAL_BILLING_WEBHOOK_SECRET,
    "Requires the isolated local fake-provider lifecycle fixture");
  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_LIFECYCLE_STATE;
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;
  const webhookSecret = process.env.PLAYWRIGHT_LOCAL_BILLING_WEBHOOK_SECRET;
  await page.addInitScript(({ fakeOrigin }) => {
    class LocalFakeCheckout {
      constructor(options) { this.options = options; }
      on() { return this; }
      open() {
        const button = document.createElement("button");
        button.type = "button";
        button.id = "local-failed-payment-button";
        button.textContent = "Simulate failed local payment";
        button.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;padding:14px;background:#7f1d1d;color:white;border:0;border-radius:8px";
        button.addEventListener("click", async () => {
          const response = await fetch(`${fakeOrigin}/__test__/fail`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscriptionId: this.options.subscription_id }) });
          if (!response.ok) throw new Error("Local fake failure could not be created");
          button.textContent = "Local payment failed";
        });
        document.body.append(button);
      }
    }
    window.Razorpay = LocalFakeCheckout;
  }, { fakeOrigin: fakeUrl });

  try {
    await page.goto("/buyer/billing");
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const plans = await apiGet(page, "/billing/plans");
    expect(plans.checkoutAvailable).toBe(true);
    await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
    const card = page.locator(".ant-card").filter({ hasText: /^Basic/ }).first();
    await card.getByRole("button", { name: "Review and continue" }).click();
    const checkoutPromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/billing/checkout"));
    await page.getByRole("button", { name: "Continue to Razorpay test checkout" }).click();
    expect((await checkoutPromise).status()).toBe(201);
    const providerState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    const providerSubscription = providerState.subscriptions.at(-1);
    expect(providerSubscription?.plan_id).toBe("plan_Tvc4oiPXLmRGAv");

    await page.getByRole("button", { name: "Simulate failed local payment" }).click();
    await expect(page.getByRole("button", { name: "Local payment failed" })).toBeVisible();
    const failedPayment = (await (await page.request.get(`${fakeUrl}/__test__/state`)).json()).payments.at(-1);
    expect(failedPayment).toMatchObject({ status: "failed", amount: 1_180_000, currency: "INR", subscription_id: providerSubscription.id });

    const eventId = `evt_failed_${randomUUID().replaceAll("-", "")}`;
    const payload = {
      entity: "event", account_id: "acc_localsynthetic", event: "payment.failed", contains: ["payment"], created_at: failedPayment.created_at,
      payload: { payment: { entity: failedPayment } },
    };
    const rawBody = JSON.stringify(payload);
    const signature = createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
    const webhook = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/webhooks/razorpay`, {
      headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": eventId }, data: rawBody,
    });
    expect(webhook.status()).toBe(202);
    const duplicate = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/webhooks/razorpay`, {
      headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": eventId }, data: rawBody,
    });
    expect(duplicate.status()).toBe(200);

    let current;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      current = await apiGet(page, "/billing/subscription?limit=10&offset=0");
      if (current.subscription?.paymentStatus === "FAILED") break;
      await page.waitForTimeout(100);
    }
    expect(current.subscription).toMatchObject({ status: "PAST_DUE", paidAccessActive: false, paymentStatus: "FAILED" });
    await page.reload();
    await expect(page.getByText("Payment failed", { exact: true })).toBeVisible();
    const [payments, invoices] = await Promise.all([apiGet(page, "/billing/payments?limit=10&offset=0"), apiGet(page, "/billing/invoices?limit=10&offset=0")]);
    expect(payments.items.some((row) => row.status === "FAILED")).toBe(true);
    expect(invoices.total).toBe(0);
    await context.close();
  } finally {
    await context.close().catch(() => {});
  }
});

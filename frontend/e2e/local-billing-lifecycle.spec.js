import { createHmac, randomUUID } from "node:crypto";
import path from "node:path";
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
    await card.getByRole("button", { name: "Activate Basic", exact: true }).click();
    const checkoutPromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/billing/checkout"));
    await page.getByRole("button", { name: /Continue to (?:Razorpay )?(?:test )?checkout/ }).click();
    expect((await checkoutPromise).status()).toBe(201);
    const providerState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    const providerSubscription = providerState.subscriptions.at(-1);
    expect(providerSubscription?.plan).toMatchObject({ code: "BASIC", interval: "MONTH", amount: 1_180_000, currency: "INR" });

    await page.mouse.move(8, 8);
    await expect(page.locator(".ant-notification-notice")).toHaveCount(0);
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
    await expect(page.getByText("Payment unsuccessful", { exact: true }).first()).toBeVisible();
    const [payments, invoices] = await Promise.all([apiGet(page, "/billing/payments?limit=10&offset=0"), apiGet(page, "/billing/invoices?limit=10&offset=0")]);
    expect(payments.items.some((row) => row.status === "FAILED")).toBe(true);
    expect(invoices.total).toBe(0);
    await context.close();
  } finally {
    await context.close().catch(() => {});
  }
});

test("Buyer authorizes a replacement subscription and the plan change remains scheduled for renewal", async ({ browser }) => {
  test.skip(!process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL,
    "Requires isolated local fake-provider");

  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_PLAN_CHANGE_STATE || path.join(process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR, "buyer-plan-change.json");
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;

  await page.addInitScript(({ fakeOrigin }) => {
    class LocalFakeCheckout {
      constructor(options) { this.options = options; }
      on() { return this; }
      open() {
        const button = document.createElement("button");
        button.type = "button";
        button.id = "local-plan-change-payment-button";
        button.textContent = "Complete plan change fake payment";
        button.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;padding:14px;background:#14532d;color:white;border:0;border-radius:8px";
        button.addEventListener("click", async () => {
          button.disabled = true;
          const body = this.options.order_id
            ? { orderId: this.options.order_id, amount: this.options.amount }
            : { subscriptionId: this.options.subscription_id };
          const response = await fetch(`${fakeOrigin}/__test__/capture`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          });
          if (!response.ok) throw new Error("Local fake payment capture failed");
          const result = await response.json();
          await this.options.handler({
            razorpay_payment_id: result.paymentId,
            razorpay_subscription_id: result.subscriptionId,
            razorpay_order_id: result.orderId,
            razorpay_signature: result.signature,
          });
          button.textContent = "Plan change payment verified";
        });
        document.body.append(button);
      }
    }
    window.Razorpay = LocalFakeCheckout;
  }, { fakeOrigin: fakeUrl });

  try {
    await page.goto("/buyer/billing");
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();

    const token = await accessToken(page);
    const currentBilling = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(currentBilling.subscription, `Plan change fixture must start with paid access: ${JSON.stringify(currentBilling.subscription)}`).toMatchObject({
      status: "ACTIVE", paidAccessActive: true, planCode: "BASIC", interval: "MONTH",
    });

    // Request the provider-confirmed period-end replacement used by the current billing flow.
    const idempotencyKey = `plan-change-${randomUUID()}`;
    const changeRes = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/change`, {
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey },
      data: { planCode: "BUSINESS", interval: "MONTH" },
    });
    expect(changeRes.ok(), `Request plan change returned ${changeRes.status()}: ${(await changeRes.text()).slice(0, 500)}`).toBeTruthy();
    const changeData = (await changeRes.json()).data;
    expect(changeData).toMatchObject({ status: "AWAITING_AUTHORIZATION", replacementRequired: true, planCode: "BUSINESS", interval: "MONTH", kind: "PLAN_CHANGE" });
    expect(changeData.subscriptionId).toBeTruthy();
    const beforeAuthorization = await apiGet(page, "/billing/subscription/change/scheduled");
    expect(beforeAuthorization).toMatchObject({ replacementAuthorizationPending: true, target: { code: "BUSINESS", interval: "MONTH" }, replacementCheckout: { subscriptionId: changeData.subscriptionId } });
    const stillBasic = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(stillBasic.subscription).toMatchObject({ planCode: "BASIC", paidAccessActive: true });

    await page.reload();
    const authButton = page.getByRole("button", { name: "Authorize with Razorpay" });
    await expect(authButton).toBeVisible();
    await authButton.click();
    const fakePayBtn = page.locator("#local-plan-change-payment-button");
    await expect(fakePayBtn).toBeVisible({ timeout: 10_000 });
    const verifyResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/api/v1/billing/subscription/change/replacement/verify"), { timeout: 15_000 });
    await fakePayBtn.click();
    const verifyResponse = await verifyResponsePromise;
    const verifyBody = await verifyResponse.json().catch(() => ({}));
    expect(verifyResponse.status(), `Replacement verification failed: ${verifyBody.message ?? JSON.stringify(verifyBody)}`).toBe(200);
    await expect(page.getByText("Plan change scheduled", { exact: true })).toBeVisible({ timeout: 10_000 });

    let scheduled;
    let current;
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      [scheduled, current] = await Promise.all([
        apiGet(page, "/billing/subscription/change/scheduled"),
        apiGet(page, "/billing/subscription?limit=10&offset=0"),
      ]);
      if (scheduled.hasScheduledChanges === true && scheduled.replacementAuthorizationPending === false) break;
      await page.waitForTimeout(150);
    }
    expect(scheduled).toMatchObject({ hasScheduledChanges: true, replacementAuthorizationPending: false, target: { code: "BUSINESS", interval: "MONTH" } });
    expect(current.subscription).toMatchObject({ planCode: "BASIC", paidAccessActive: true, cancelAtPeriodEnd: true });
    await page.reload();
    await expect(page.getByText("Plan change scheduled for renewal", { exact: true })).toBeVisible();
    const providerState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    const replacement = providerState.subscriptions.find((item) => item.id === changeData.subscriptionId);
    expect(replacement).toMatchObject({ status: "created", plan: { code: "BUSINESS", interval: "MONTH" } });
    expect(providerState.mutationCounts.cancellation).toBeGreaterThan(0);
  } finally {
    await context.close().catch(() => {});
  }
});

test("Dismissing replacement checkout cancels it and allows a fresh plan-change request", async ({ browser }) => {
  test.skip(!process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL,
    "Requires isolated local fake-provider");

  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_PLAN_CHANGE_DISMISS_STATE || path.join(process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR, "buyer-plan-change-dismiss.json");
  const context = await browser.newContext({ storageState: statePath });
  const page = await context.newPage();
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;

  await page.addInitScript(({ fakeOrigin }) => {
    class LocalDismissFakeCheckout {
      constructor(options) { this.options = options; }
      on() { return this; }
      open() {
        const dismissBtn = document.createElement("button");
        dismissBtn.type = "button";
        dismissBtn.id = "local-dismiss-payment-button";
        dismissBtn.textContent = "Simulate user dismissing modal";
        dismissBtn.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;padding:14px;background:#b91c1c;color:white;border:0;border-radius:8px";
        dismissBtn.addEventListener("click", () => {
          if (this.options.modal?.ondismiss) {
            this.options.modal.ondismiss();
          }
          dismissBtn.remove();
        });
        document.body.append(dismissBtn);
      }
    }
    window.Razorpay = LocalDismissFakeCheckout;
  }, { fakeOrigin: fakeUrl });

  try {
    await page.goto("/buyer/billing");
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();

    const token = await accessToken(page);

    // Start a scheduled replacement and dismiss its provider authorization.
    const idempotencyKey = `dismiss-test-${randomUUID()}`;
    const changeRes = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/change`, {
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey },
      data: { planCode: "BUSINESS", interval: "MONTH" },
    });
    expect(changeRes.ok(), `Request plan change returned ${changeRes.status()}: ${(await changeRes.text()).slice(0, 500)}`).toBeTruthy();
    const changeData = (await changeRes.json()).data;
    expect(changeData).toMatchObject({ status: "AWAITING_AUTHORIZATION", replacementRequired: true, planCode: "BUSINESS", interval: "MONTH", kind: "PLAN_CHANGE" });

    await page.reload();
    const authButton = page.getByRole("button", { name: "Authorize with Razorpay" });
    await expect(authButton).toBeVisible();
    await authButton.click();
    const dismissBtn = page.locator("#local-dismiss-payment-button");
    await expect(dismissBtn).toBeVisible({ timeout: 5_000 });
    const cancellationResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/api/v1/billing/subscription/change/scheduled/cancel"), { timeout: 15_000 });
    await dismissBtn.click();
    const cancellationResponse = await cancellationResponsePromise;
    const cancellationBody = await cancellationResponse.json().catch(() => ({}));
    expect(cancellationResponse.status(), `Replacement cancellation failed: ${cancellationBody.message ?? JSON.stringify(cancellationBody)}`).toBe(200);

    await expect(page.getByText("Authorize the plan change", { exact: true })).toHaveCount(0, { timeout: 15_000 });
    const afterDismissal = await apiGet(page, "/billing/subscription/change/scheduled");
    const current = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(afterDismissal).toMatchObject({ available: true, hasScheduledChanges: false });
    expect(current.subscription).toMatchObject({ planCode: "BASIC", paidAccessActive: true, cancelAtPeriodEnd: false });
    const providerState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    expect(providerState.subscriptions.find((item) => item.id === changeData.subscriptionId)?.testStatus).toBe("cancelled");

    const retry = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/change`, {
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": `dismiss-retry-${randomUUID()}` },
      data: { planCode: "BUSINESS", interval: "MONTH" },
    });
    expect(retry.ok(), `Fresh plan-change retry returned ${retry.status()}: ${(await retry.text()).slice(0, 500)}`).toBeTruthy();
    const retryData = (await retry.json()).data;
    expect(retryData).toMatchObject({ status: "AWAITING_AUTHORIZATION", replacementRequired: true, planCode: "BUSINESS", interval: "MONTH" });
    expect(retryData.subscriptionId).not.toBe(changeData.subscriptionId);
    const pendingRetry = await apiGet(page, "/billing/subscription/change/scheduled");
    expect(pendingRetry).toMatchObject({ replacementAuthorizationPending: true, target: { code: "BUSINESS", interval: "MONTH" } });
  } finally {
    await context.close().catch(() => {});
  }
});

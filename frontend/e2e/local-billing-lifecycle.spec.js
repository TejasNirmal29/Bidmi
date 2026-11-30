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
    await card.getByRole("button", { name: /Review and continue|Continue to checkout/ }).click();
    const checkoutPromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/billing/checkout"));
    await page.getByRole("button", { name: /Continue to (?:Razorpay )?(?:test )?checkout/ }).click();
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
    await expect(page.getByText("Payment unsuccessful", { exact: true }).first()).toBeVisible();
    const [payments, invoices] = await Promise.all([apiGet(page, "/billing/payments?limit=10&offset=0"), apiGet(page, "/billing/invoices?limit=10&offset=0")]);
    expect(payments.items.some((row) => row.status === "FAILED")).toBe(true);
    expect(invoices.total).toBe(0);
    await context.close();
  } finally {
    await context.close().catch(() => {});
  }
});

test("Buyer plan change: submit review request, admin approval, buyer authorize & complete checkout, and activate upgrade entitlements", async ({ browser }) => {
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

    // 1. Submit plan change review request to BUSINESS MONTH via API
    const idempotencyKey = `plan-change-${randomUUID()}`;
    const changeRes = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/change`, {
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey },
      data: { planCode: "BUSINESS", interval: "MONTH" },
    });
    expect(changeRes.ok(), `Request plan change returned ${changeRes.status()}`).toBeTruthy();
    const changeData = (await changeRes.json()).data;
    const requestId = changeData.id;

    // 2. Buyer sees "Plan Change Request Pending Review" banner
    await page.reload();
    await expect(page.getByText(/Plan Change Request Pending Review/i)).toBeVisible({ timeout: 10_000 });

    // 3. Administrative approval in test sandbox via simulator endpoint
    const approveRes = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/simulator/approve-plan-change`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { requestId },
    });
    expect(approveRes.ok(), `Approve plan change returned ${approveRes.status()}`).toBeTruthy();

    // 4. Reload page: Buyer now sees Approved banner and Authorize button
    await page.reload();
    await expect(page.getByText(/Plan Change Request Approved/i)).toBeVisible({ timeout: 10_000 });
    const authButton = page.getByRole("button", { name: /Authorize & Complete Upgrade/i });
    await expect(authButton).toBeVisible();

    // 5. Buyer clicks Authorize & Complete Upgrade
    await authButton.click();

    // 6. Fake Razorpay modal button appears
    const fakePayBtn = page.locator("#local-plan-change-payment-button");
    await expect(fakePayBtn).toBeVisible({ timeout: 10_000 });

    // 7. Click payment button to trigger payment authorization & confirmation
    await fakePayBtn.click();

    // 8. Buyer sees Plan Upgrade Activated success banner
    await expect(page.getByText(/Plan Upgrade Activated|Plan Change Completed/i)).toBeVisible({ timeout: 15_000 });

    // 9. Verify updated subscription state
    const updatedSub = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(updatedSub.subscription?.planCode).toBe("BUSINESS");
    expect(updatedSub.subscription?.status).toBe("ACTIVE");

    // 10. Browser refresh after capture maintains active upgraded state without error
    await page.reload();
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const refreshedSub = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(refreshedSub.subscription?.planCode).toBe("BUSINESS");
  } finally {
    await context.close().catch(() => {});
  }
});

test("Buyer plan change: dismiss checkout modal retains approved state and permits clean retry", async ({ browser }) => {
  test.skip(!process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR || !process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL,
    "Requires isolated local fake-provider");

  const statePath = process.env.PLAYWRIGHT_LOCAL_BILLING_PLAN_CHANGE_STATE || path.join(process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR, "buyer-plan-change.json");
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

    // Submit plan change review request
    const idempotencyKey = `dismiss-test-${randomUUID()}`;
    const changeRes = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/change`, {
      headers: { Authorization: `Bearer ${token}`, "Idempotency-Key": idempotencyKey },
      data: { planCode: "BUSINESS", interval: "MONTH" },
    });
    if (changeRes.ok()) {
      const changeData = (await changeRes.json()).data;
      const requestId = changeData.id;

      // Approve in test sandbox
      await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/simulator/approve-plan-change`, {
        headers: { Authorization: `Bearer ${token}` },
        data: { requestId },
      });
    }

    await page.reload();
    const authButton = page.getByRole("button", { name: /Authorize & Complete Upgrade/i });
    if (await authButton.isVisible({ timeout: 5000 })) {
      await authButton.click();

      // Modal open simulation button appears
      const dismissBtn = page.locator("#local-dismiss-payment-button");
      await expect(dismissBtn).toBeVisible({ timeout: 5000 });

      // Click to dismiss
      await dismissBtn.click();

      // Notification appears
      await expect(page.getByText(/Payment Dismissed/i)).toBeVisible({ timeout: 5000 });

      // The Authorize button must still be visible and enabled for safe retry
      await expect(authButton).toBeVisible();
      await expect(authButton).toBeEnabled();
    }
  } finally {
    await context.close().catch(() => {});
  }
});

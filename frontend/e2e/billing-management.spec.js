import { expect, test } from "@playwright/test";

async function billingToken(page) {
  return page.evaluate(() => {
    const root = JSON.parse(globalThis.localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function apiGet(page, path) {
  const apiBase = process.env.PLAYWRIGHT_BILLING_API_BASE ?? `${process.env.BIDMI_E2E_BACKEND_URL ?? ""}/api/v1`;
  if (!apiBase) throw new Error("PLAYWRIGHT_BILLING_API_BASE is required for authenticated API assertions");
  return page.request.get(`${apiBase}${path}`, {
    headers: { Authorization: `Bearer ${await billingToken(page)}` },
  });
}

test("authenticated buyer billing administrator can review Core subscription management", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires an explicitly supplied authenticated synthetic Buyer admin state and isolated test backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const unauthorized = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/v1/billing/") && response.status() === 401) unauthorized.push(response.url());
  });
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await expect(page.getByText(/Current (?:paid subscription|organization plan)/).first()).toBeVisible();
  await expect(page.getByRole("heading", { name: "3. Available plans and pricing" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "4. Billing history" })).toBeVisible();
  await expect(page.getByText("Paid invoice history is unavailable", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("buyer-billing-empty-and-available-plans.png"), fullPage: true, animations: "disabled" });
  const subscriptionResponse = await apiGet(page, "/billing/subscription");
  expect(subscriptionResponse.status()).toBe(200);
  const subscriptionData = (await subscriptionResponse.json()).data;
  // The isolated baseline organization has no trial or paid subscription.
  // Billing review must not create access or a provider operation by itself.
  expect(subscriptionData.subscription).toBeNull();
  expect(await page.getByRole("button", { name: "Continue to checkout" }).count()).toBe(0);
  expect(unauthorized).toEqual([]);
  await context.close();
});

test("reconciled BASIC Buyer sees paid-plan mapping and BASIC entitlements over the preserved BUSINESS record", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_RECONCILED_BUYER_STATE;
  test.skip(!storageState, "Requires the existing authenticated reconciled Buyer in the isolated Test Mode database");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();

  const subscriptionResponse = await apiGet(page, "/billing/subscription");
  const usageResponse = await apiGet(page, "/billing/usage");
  const paymentsResponse = await apiGet(page, "/billing/payments");
  expect(subscriptionResponse.status()).toBe(200);
  expect(usageResponse.status()).toBe(200);
  expect(paymentsResponse.status()).toBe(200);
  const subscriptionData = (await subscriptionResponse.json()).data;
  const usageData = (await usageResponse.json()).data;
  const paymentsData = (await paymentsResponse.json()).data;
  expect(subscriptionData.subscription.paidAccessActive).toBe(true);
  expect(subscriptionData.subscription.planCode).toBe("BASIC");
  expect(subscriptionData.subscription.paymentStatus).toBe("SUCCEEDED");
  expect(subscriptionData.subscription.status).toBe("ACTIVE");
  expect(subscriptionData.organizationPlan.code).toBe("BUSINESS");
  expect(subscriptionData.subscription.amountMinor).toBe(1180000);
  expect(subscriptionData.subscription.currency).toBe("INR");
  expect(subscriptionData.subscription.currentPeriodEnd).toBeTruthy();
  expect(subscriptionData.subscription.cancelAtPeriodEnd).toBe(false);
  expect(subscriptionData.pendingOperations.some((operation) => operation.operationType === "SUBSCRIPTION_CANCEL" && operation.state === "RECONCILIATION_REQUIRED")).toBe(true);
  expect(usageData.plan.code).toBe("BASIC");
  expect(usageData.plan.limits.maxVendors).toBe(null);
  expect(usageData.plan.limits.maxEmployees).toBe(2);
  expect(usageData.plan.limits.monthlyBidLimit).toBe(250);
  expect(usageData.plan.features.purchaseOrders).toBe(true);
  expect(paymentsData.items.some((payment) => payment.status === "SUCCEEDED" && payment.amountMinor === 1180000 && payment.currency === "INR")).toBe(true);
  await expect(page.getByRole("heading", { name: /Current subscription overview Current paid subscription/ })).toBeVisible();
  await expect(page.getByText("Basic (BASIC)", { exact: true }).first()).toBeVisible();
  await expect(page.getByText(/SILVER|GOLD|DIAMOND/)).toHaveCount(0);
  await expect(page.getByText(/Business base plan record/)).toHaveCount(0);
  const basicPlanCard = page.getByText("Starter plan for small procurement teams.", { exact: true })
    .locator("xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' ant-card ')][1]");
  await expect(basicPlanCard.locator(".ant-descriptions-row").filter({ hasText: "Organization Super Admins" })).toContainText("1");
  await expect(basicPlanCard.locator(".ant-descriptions-row").filter({ hasText: "Employees" })).toContainText("2");
  await expect(basicPlanCard.locator(".ant-descriptions-row").filter({ hasText: "Published Buyer RFQs per month" })).toContainText("250");
  await expect(basicPlanCard.getByText("Purchase Orders", { exact: true })).toBeVisible();
  const expectedRenewalDate = await page.evaluate((value) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(value)), subscriptionData.subscription.currentPeriodEnd);
  await expect(page.locator(".ant-descriptions-row").filter({ hasText: "Next scheduled charge" })).toContainText(expectedRenewalDate);
  await expect(page.getByText("SUBSCRIPTION CANCEL: RECONCILIATION REQUIRED", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Pending billing actions", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath("buyer-basic-paid-entitlements-and-usage.png"), fullPage: true, animations: "disabled" });
  await context.close();
});

test("paid BASIC subscription shows upgrade timing without starting a checkout", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_RECONCILED_BUYER_STATE;
  test.skip(!storageState, "Requires the existing authenticated reconciled Buyer in the isolated Test Mode database");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  const planChangeWrites = [];
  const chargeActions = [];
  page.on("request", (request) => {
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
    if (request.method() === "POST" && /\/billing\/subscription\/change(?:\?|$)/.test(request.url())) planChangeWrites.push(request.url());
    if (request.method() === "POST" && /\/billing\/(?:checkout|authorize|confirm|reconcile|subscription\/cancel)(?:\/|\?|$)/i.test(new URL(request.url()).pathname)) chargeActions.push(request.url());
  });
  await page.goto("/buyer/billing?interval=MONTH");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  const cardRoot = "xpath=ancestor::div[contains(concat(' ', normalize-space(@class), ' '), ' ant-card ')][1]";
  const basicCard = page.getByText("Starter plan for small procurement teams.", { exact: true }).locator(cardRoot);
  const businessCard = page.getByText("Designed for growing organizations managing multiple vendors & tenders.", { exact: true }).locator(cardRoot);
  await expect(basicCard.getByText("Current paid subscription", { exact: true })).toBeVisible();
  await expect(basicCard.getByRole("button", { name: "Active subscription" })).toBeDisabled();
  await expect(basicCard.getByText(/Current paid plan · Renews/)).toBeVisible();
  await expect(businessCard.getByText("Current paid subscription", { exact: true })).toHaveCount(0);
  await expect(businessCard.getByRole("button", { name: "Upgrade to Business" })).toBeVisible();
  await expect(businessCard.getByRole("button", { name: "Continue to checkout" })).toHaveCount(0);
  await businessCard.getByRole("button", { name: "Upgrade to Business" }).click();
  const changeDialog = page.getByRole("dialog", { name: "Change subscription plan" });
  await expect(changeDialog).toBeVisible();
  await expect(changeDialog.getByText("Upgrade now", { exact: true })).toBeVisible();
  await expect(changeDialog.getByText("At renewal", { exact: true })).toBeVisible();
  await changeDialog.getByText("At renewal", { exact: true }).click();
  await expect(changeDialog.getByText("Authorize the new plan to schedule it for renewal")).toBeVisible();
  // Ant Design exposes both the modal close icon and the footer Close button.
  await changeDialog.getByRole("button", { name: "Close" }).first().click();
  await page.getByText("Yearly", { exact: true }).click();
  await expect(basicCard.getByText("Current paid plan · Monthly", { exact: true })).toBeVisible();
  await expect(businessCard.getByRole("button", { name: "Continue to checkout" })).toHaveCount(0);
  expect(providerRequests).toEqual([]);
  expect(planChangeWrites).toEqual([]);
  expect(chargeActions).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("buyer-basic-plan-comparison-monthly.png"), fullPage: true, animations: "disabled" });
  await context.close();
});

test("synthetic approved trial state and expiry are persisted in Billing Settings", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_TRIAL_BUYER_STATE;
  test.skip(!storageState, "Requires the isolated synthetic trial organization and authenticated Buyer admin state");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  const checkoutRequests = [];
  page.on("request", (request) => {
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
    if (request.method() === "POST" && /\/api\/v1\/billing\/checkout(?:\?|$)/.test(request.url())) checkoutRequests.push(request.url());
  });
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await expect(page.getByText("Trial active", { exact: true })).toBeVisible();
  await expect(page.getByText("Trial ends", { exact: true })).toBeVisible();
  await expect(page.getByText("Subscription Renewal & Cancellation Policy", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Cancellation effective timing", { exact: true })).toHaveCount(0);
  const response = await apiGet(page, "/billing/subscription");
  const invoicesResponse = await apiGet(page, "/billing/invoices");
  expect(response.status()).toBe(200);
  expect(invoicesResponse.status()).toBe(200);
  const invoices = await invoicesResponse.json();
  expect(Array.isArray(invoices.data.items)).toBe(true);
  expect(invoices.data.items.every((invoice) => invoice.documentAvailable === false)).toBe(true);
  const result = await response.json();
  expect(result.data.subscription.status).toBe("TRIALING");
  expect(result.data.subscription.trialActive).toBe(true);
  expect(result.data.subscription.planCode).toBe("BASIC");
  expect(result.data.subscription.paidAccessActive).toBe(false);
  expect(result.data.subscription.providerSubscriptionId).toBeFalsy();
  expect(result.data.subscription.trialCatalogEntryId).toBeTruthy();
  expect(new Date(result.data.subscription.trialEndsAt).getTime()).toBeGreaterThan(Date.now());
  expect(result.data.subscription.interval).toBeNull();
  expect(result.data.subscription.amountMinor).toBeNull();
  expect(result.data.subscription.currency).toBeNull();
  const plansResponse = await apiGet(page, "/billing/plans");
  expect(plansResponse.status()).toBe(200);
  expect((await plansResponse.json()).data.checkoutAvailable).toBe(false);
  await expect(page.getByRole("button", { name: /Review and continue|Checkout unavailable|Ask an organization admin|Continue to checkout/ })).toHaveCount(0);
  expect(checkoutRequests).toEqual([]);
  expect(providerRequests).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("buyer-trial-entitlement-and-restrictions.png"), fullPage: true, animations: "disabled" });
  await context.close();
});

test("expired Basic trial Billing hides paid subscription and legacy procurement fields", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_EXPIRED_TRIAL_BUYER_STATE;
  test.skip(!storageState, "Requires an authenticated Buyer admin for an isolated expired Basic trial");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await expect(page.getByText("Basic free trial expired", { exact: true })).toBeVisible();
  await expect(page.getByText("Trial Expired", { exact: true })).toBeVisible();
  await expect(page.getByText("Basic — Free Trial", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Suspended after trial expiry", { exact: true })).toBeVisible();
  await expect(page.getByText("No payment required", { exact: true })).toBeVisible();
  await expect(page.getByText("None. No automatic charges.", { exact: true })).toBeVisible();
  await expect(page.getByText("Subscription Renewal & Cancellation Policy", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Paid entitlement status", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Authorized billing cycles", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Next scheduled charge", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Procurement mapping", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/SILVER|GOLD|DIAMOND/)).toHaveCount(0);
  const response = await apiGet(page, "/billing/subscription");
  expect(response.status()).toBe(200);
  const result = await response.json();
  const subscription = result.data.subscription;
  expect(subscription.status).toBe("EXPIRED");
  expect(subscription.planCode).toBe("BASIC");
  expect(subscription.trialCatalogEntryId).toBeTruthy();
  expect(subscription.paidAccessActive).toBe(false);
  expect(subscription.providerSubscriptionId).toBeFalsy();
  expect(subscription.interval).toBeNull();
  expect(subscription.amountMinor).toBeNull();
  await page.screenshot({ path: test.info().outputPath("buyer-basic-trial-expired-billing.png"), fullPage: true, animations: "disabled" });
  await context.close();
});

test("Buyer billing layout and keyboard focus work at desktop, tablet, and mobile widths", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires an authenticated synthetic Buyer admin and isolated backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await page.keyboard.press("Tab");
  const keyboardFocus = await page.evaluate(() => {
    const active = document.activeElement;
    return {
      isBody: active === document.body,
      accessibleName: active?.getAttribute("aria-label") || active?.innerText || active?.getAttribute("title") || "",
    };
  });
  expect(keyboardFocus.isBody).toBe(false);
  expect(keyboardFocus.accessibleName.trim().length).toBeGreaterThan(0);

  for (const viewport of [
    { name: "desktop", width: 1440, height: 900 },
    { name: "tablet", width: 768, height: 1024 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const width = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth }));
    expect(width.document, `${viewport.name} billing page horizontal overflow`).toBeLessThanOrEqual(width.viewport);
  }
  await context.close();
});

test("verified paid Razorpay invoice history exposes the provider invoice link", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires an authenticated synthetic Buyer admin and isolated backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.route("**/api/v1/billing/subscription/provider-history", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ success: true, data: { available: true, partial: false, subscriptions: [], invoices: [
        {
        id: "inv_phase63_verified_paid",
        subscriptionId: "sub_phase63_verified_paid",
        invoiceNumber: "RZP-TEST-000001",
        createdAt: "2026-11-03T00:00:00.000Z",
        paidAt: "2026-11-03T00:00:00.000Z",
        amountMinor: 11800,
        amountPaidMinor: 11800,
        currency: "INR",
        status: "paid",
        paymentId: "pay_phase63_verified_paid",
        url: "https://razorpay.com/invoices/inv_phase63_verified_paid",
        },
        {
          id: "inv_phase63_unpaid",
          subscriptionId: "sub_phase63_verified_paid",
          invoiceNumber: "RZP-TEST-UNPAID",
          amountMinor: 11800,
          amountPaidMinor: 0,
          currency: "INR",
          status: "issued",
          paymentId: null,
          url: "https://razorpay.com/invoices/inv_phase63_unpaid",
        },
      ] } }),
    });
  });
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  const paidInvoice = page.getByRole("row").filter({ hasText: "RZP-TEST-000001" });
  await expect(paidInvoice).toBeVisible();
  await expect(paidInvoice.getByRole("link", { name: "Open Razorpay invoice" })).toHaveAttribute("href", "https://razorpay.com/invoices/inv_phase63_verified_paid");
  await expect(page.getByText("RZP-TEST-UNPAID", { exact: true })).toHaveCount(0);
  await context.close();
});

test("authenticated platform super administrator can review Core billing operations", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!storageState, "Requires an explicitly supplied authenticated Platform admin state and isolated test backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const unauthorized = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/v1/platform/billing/") && response.status() === 401) unauthorized.push(response.url());
  });
  await page.goto("/platform/billing");
  await expect(page.getByRole("heading", { name: "Core billing operations" })).toBeVisible();
  await expect(page.getByText("Commercial and integration readiness")).toBeVisible();
  await expect(page.getByRole("tab", { name: "Provider operations" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Plan change requests" })).toBeVisible();
  const reviewQueue = await apiGet(page, "/platform/billing/plan-change-requests");
  expect(reviewQueue.status()).toBe(200);
  await page.getByRole("tab", { name: "Plan change requests" }).click();
  await expect(page.getByText("Plan change requests", { exact: true }).first()).toBeVisible();
  expect(unauthorized).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("platform-admin-billing-operations.png"), fullPage: true, animations: "disabled" });
  await context.close();
});

test("Platform Billing Test Mode controls stay fail-closed and persist a manual disable audit", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!storageState, "Requires the authenticated synthetic Platform admin and isolated disposable backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  page.on("request", (request) => { if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url()); });
  await page.goto("/platform/billing");
  await page.getByRole("tab", { name: "Razorpay Test Mode" }).click();
  await expect(page.getByText("Check Configuration is status only")).toBeVisible();
  await expect(page.getByText("phase31-disposable", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enable Test Checkout" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Verify Provider Connection" })).toBeDisabled();

  const before = await apiGet(page, "/platform/billing/test-mode");
  expect(before.status()).toBe(200);
  const beforeData = (await before.json()).data;
  expect(beforeData.environment).toBe("phase31-disposable");
  expect(beforeData.enabled).toBe(false);
  expect(beforeData.provider.mode).toBe("disabled");
  expect(beforeData.enableAllowed).toBe(false);
  expect(JSON.stringify(beforeData)).not.toContain("phase31-synthetic-provider-secret");
  expect(JSON.stringify(beforeData)).not.toContain("phase31-synthetic-webhook-secret");
  expect(Object.keys(beforeData.provider).some((key) => /(^|_)keySecret|webhookSecret$/i.test(key))).toBe(false);

  await page.getByRole("button", { name: "Check Configuration" }).click();
  const mappings = await apiGet(page, "/platform/billing/test-mode/mappings");
  expect(mappings.status()).toBe(200);
  const mappingKeys = (await mappings.json()).data.mappings.map((mapping) => mapping.key);
  expect(mappingKeys).toEqual([
    "BASIC_MONTH", "BASIC_YEAR", "BUSINESS_MONTH", "BUSINESS_YEAR", "ENTERPRISE_MONTH", "ENTERPRISE_YEAR",
  ]);
  const blockedEnable = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/platform/billing/test-mode/enable`, {
    headers: { Authorization: `Bearer ${await billingToken(page)}` },
    data: { confirmation: "ENABLE RAZORPAY TEST CHECKOUT" },
  });
  expect(blockedEnable.status()).toBe(409);

  const disabled = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/platform/billing/test-mode/disable`, {
    headers: { Authorization: `Bearer ${await billingToken(page)}` },
    data: { confirmation: "DISABLE RAZORPAY TEST CHECKOUT" },
  });
  expect(disabled.status()).toBe(200);
  await page.reload();
  await page.getByRole("tab", { name: "Razorpay Test Mode" }).click();
  const after = await apiGet(page, "/platform/billing/test-mode");
  expect(after.status()).toBe(200);
  const afterData = (await after.json()).data;
  expect(afterData.enabled).toBe(false);
  expect(afterData.auditHistory[0].action).toBe("PlatformBilling.RazorpayTestCheckoutDisabled");
  expect(afterData.auditHistory[0].operatorId).toBeTruthy();
  expect(afterData.auditHistory[0].occurredAt).toBeTruthy();
  expect(providerRequests).toEqual([]);
  await context.close();
});

test("Buyer and Vendor cannot use Platform Billing Test Mode controls", async ({ browser }) => {
  for (const statePath of [process.env.PLAYWRIGHT_BILLING_BUYER_STATE, process.env.PLAYWRIGHT_BILLING_VENDOR_STATE]) {
    test.skip(!statePath, "Requires synthetic Buyer and Vendor identities on the isolated backend");
    const context = await browser.newContext({ storageState: statePath });
    const page = await context.newPage();
    await page.goto("/buyer/billing");
    const response = await apiGet(page, "/platform/billing/test-mode");
    expect(response.status()).toBe(403);
    const mutation = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/platform/billing/test-mode/enable`, {
      headers: { Authorization: `Bearer ${await billingToken(page)}` },
      data: { confirmation: "ENABLE RAZORPAY TEST CHECKOUT" },
    });
    expect(mutation.status()).toBe(403);
    await context.close();
  }
});

test("Buyer cannot access the platform plan-change review queue", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires an authenticated synthetic Buyer and isolated backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("/buyer/billing");
  const response = await apiGet(page, "/platform/billing/plan-change-requests");
  expect(response.status()).toBe(403);
  await context.close();
});

test("Buyer selection of an unconfigured plan is explained and exposes no unavailable checkout action", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires the synthetic Buyer administrator state and isolated test backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  page.on("request", (request) => {
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
  });
  await page.goto("/buyer/billing?planCode=PHASE43_UNPUBLISHED");
  await expect(page.getByText("Selected plan is no longer available", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Not available for checkout|Continue to checkout/ })).toHaveCount(0);
  expect(providerRequests).toEqual([]);
  await context.close();
});

test("billing permissions and cross-tenant checkout operation access are enforced", async ({ browser }) => {
  const staffState = process.env.PLAYWRIGHT_BILLING_BUYER_STAFF_STATE;
  const buyerState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  const operationId = process.env.PLAYWRIGHT_BILLING_FOREIGN_OPERATION_ID;
  test.skip(!staffState || !buyerState || !operationId, "Requires synthetic Buyer admin/staff states and a foreign-tenant fixture on the isolated backend");

  const staffContext = await browser.newContext({ storageState: staffState });
  const staffPage = await staffContext.newPage();
  await staffPage.goto("/buyer/billing");
  // Billing is admin-only in the buyer UI. Staff are redirected to their own
  // dashboard before the billing component renders; API checks below verify
  // the corresponding server-side denial independently.
  await expect(staffPage).toHaveURL(/\/buyer\/home\/?(?:\?.*)?$/);
  const staffResponse = await apiGet(staffPage, "/billing/subscription");
  expect(staffResponse.status()).toBe(403);
  const platformResponse = await apiGet(staffPage, "/platform/billing/summary");
  expect(platformResponse.status()).toBe(403);
  await staffContext.close();

  const buyerContext = await browser.newContext({ storageState: buyerState });
  const buyerPage = await buyerContext.newPage();
  await buyerPage.goto("/buyer/billing");
  const foreignOperationResponse = await apiGet(buyerPage, `/billing/checkout/${operationId}`);
  expect(foreignOperationResponse.status()).toBe(404);
  await buyerContext.close();
});

test("billing portal hides unsupported cancellation and plan-change actions", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
  test.skip(!storageState, "Requires an authenticated synthetic Buyer billing administrator and isolated backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  page.on("request", (request) => {
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
  });
  await page.goto("/buyer/billing");
  await expect(page.getByText("Some billing actions are not enabled", { exact: true })).toHaveCount(0);
  await expect(page.getByText("This submits a review request only", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /request plan change|upgrade|downgrade|review cancellation|cancel pending/i })).toHaveCount(0);
  const beforeSubscription = await apiGet(page, "/billing/subscription");
  const beforePayments = await apiGet(page, "/billing/payments");
  expect(beforeSubscription.status()).toBe(200);
  expect(beforePayments.status()).toBe(200);
  expect(providerRequests).toEqual([]);
  await context.close();
});

test("free Iravya Procurement access remains available without a paid Core subscription", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_LEGACY_BUYER_STATE;
  test.skip(!storageState, "Requires a synthetic Buyer and legacy Procurement fixture in the isolated backend");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  await page.goto("/buyer/billing");
  const coreResponse = await apiGet(page, "/billing/subscription");
  expect(coreResponse.status()).toBe(200);
  const core = await coreResponse.json();
  expect(core.data.organizationPlan.code).toMatch(/^PHASE31_LEGACY_/);
  expect(core.data.subscription).toBeNull();

  const legacyPath = "/bid/iravya-procurement/subscription/summary";
  const legacyFirst = await apiGet(page, legacyPath);
  const legacySecond = await apiGet(page, legacyPath);
  expect(legacyFirst.status()).toBe(200);
  expect(legacySecond.status()).toBe(200);
  const before = await legacyFirst.json();
  const after = await legacySecond.json();
  expect(before.data.status).toBe("ACTIVE");
  expect(before.data.tier).toBe("UNIVERSAL");
  expect(before.data.monthlyRequestLimit).toBeNull();
  expect(after.data).toEqual(before.data);
  await context.close();
});

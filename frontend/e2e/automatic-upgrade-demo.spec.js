import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const apiBase = process.env.BIDMI_E2E_BACKEND_URL;

async function login(page, account) {
  await page.goto("/");
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().clearCookies();
  // Clear both persisted and in-memory Redux auth state before switching
  // synthetic Buyer organizations within the same browser test.
  await page.reload();
  await page.goto(`/auth/buyer-login/${account.slug}`);
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(account.account.email);
  await form.getByPlaceholder("Password").fill(account.account.password);
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/buyer\/(?:home|billing)/);
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

test("authenticated Buyer can prepare and recover only non-chargeable upgrade demonstrations", async ({ page }, testInfo) => {
  const buyers = fixtures.automaticUpgradeBuyers;
  expect(buyers).toHaveLength(4);
  const [basicMonth, basicYear, businessMonth, businessYear] = buyers;
  const buyerTokens = new Map();

  const postPaths = [];
  const providerRequests = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname.startsWith("/api/v1/billing/")) postPaths.push(url.pathname);
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
  });

  const transitions = [
    [basicMonth, "BUSINESS", "MONTH"],
    [basicMonth, "ENTERPRISE", "MONTH"],
    [businessMonth, "ENTERPRISE", "MONTH"],
    [basicYear, "BUSINESS", "YEAR"],
    [basicYear, "ENTERPRISE", "YEAR"],
    [businessYear, "ENTERPRISE", "YEAR"],
  ];
  const quoteRows = [];
  for (const [buyer, planCode, interval] of transitions) {
    const buyerToken = await login(page, buyer);
    expect(buyerToken).toBeTruthy();
    buyerTokens.set(buyer.organizationId, buyerToken);
    const response = await page.request.post(`${apiBase}/api/v1/billing/subscription/upgrade/demo/quote`, {
      headers: { Authorization: `Bearer ${buyerToken}`, "Idempotency-Key": `browser-demo-${planCode}-${interval}-${buyer.organizationId}` },
      data: { planCode, interval },
    });
    const responseBody = await response.json();
    let diagnostics = "";
    if (response.status() !== 200) {
      const subscriptionResponse = await page.request.get(`${apiBase}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${buyerToken}` } });
      diagnostics = ` subscription=${JSON.stringify((await subscriptionResponse.json()).data?.subscription ?? {})}`;
    }
    expect(response.status(), `${buyer.sourcePlanCode} to ${planCode} ${interval}: ${responseBody.message ?? JSON.stringify(responseBody)}${diagnostics}`).toBe(200);
    const quote = responseBody.data;
    expect(quote).toMatchObject({ demonstrationOnly: true, authoritative: false, chargeable: false, paymentAuthorizationAvailable: false, providerMutationAvailable: false, entitlementActivationAvailable: false });
    quoteRows.push({ buyer, planCode, interval, quote, token: buyerToken });
  }

  for (const [buyer, body] of [
    [basicMonth, { planCode: "BUSINESS", interval: "YEAR" }],
    [businessMonth, { planCode: "BASIC", interval: "MONTH" }],
  ]) {
    const response = await page.request.post(`${apiBase}/api/v1/billing/subscription/upgrade/demo/quote`, {
      headers: { Authorization: `Bearer ${buyerTokens.get(buyer.organizationId)}`, "Idempotency-Key": `invalid-demo-${buyer.organizationId}-${body.interval}-${body.planCode}` }, data: body,
    });
    expect(response.status()).toBe(409);
  }
  const noCard = fixtures.automaticUpgradeNoCardBuyer;
  const noCardToken = await login(page, noCard);
  const ineligible = await page.request.post(`${apiBase}/api/v1/billing/subscription/upgrade/demo/quote`, {
    headers: { Authorization: `Bearer ${noCardToken}`, "Idempotency-Key": "browser-demo-no-card" }, data: { planCode: "BUSINESS", interval: "MONTH" },
  });
  expect(ineligible.status()).toBe(409);
  expect((await ineligible.json()).message).toMatch(/card-authorized/i);

  // Unauthorized and cross-tenant status reads are denied by the authenticated
  // API. Quote IDs and operation IDs stay bound to their creating organization.
  const unauthorized = await page.request.get(`${apiBase}/api/v1/billing/subscription/upgrade/availability`);
  expect([401, 403]).toContain(unauthorized.status());
  const foreignQuoteRead = await page.request.post(`${apiBase}/api/v1/billing/subscription/upgrade/demo/consent`, {
    headers: { Authorization: `Bearer ${noCardToken}`, "Idempotency-Key": "foreign-quote-consent" },
    data: { quoteId: quoteRows[0].quote.id, fingerprint: quoteRows[0].quote.fingerprint, acknowledgmentVersion: "upgrade-demo-ack-v1" },
  });
  expect(foreignQuoteRead.status()).toBe(409);

  // Real UI interaction for one eligible Buyer: the modal shows a demonstration
  // quote, records only acknowledgment, survives refresh, and never offers checkout.
  const token = await login(page, basicMonth);
  await page.goto("/buyer/billing");
  await expect(page.getByText("2. Available plans and pricing", { exact: true })).toBeVisible();
  const baselinePaymentsResponse = await page.request.get(`${apiBase}/api/v1/billing/payments`, { headers: { Authorization: `Bearer ${token}` } });
  const baselineInvoicesResponse = await page.request.get(`${apiBase}/api/v1/billing/invoices`, { headers: { Authorization: `Bearer ${token}` } });
  const baselineSubscriptionResponse = await page.request.get(`${apiBase}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${token}` } });
  expect(baselinePaymentsResponse.status()).toBe(200);
  expect(baselineInvoicesResponse.status()).toBe(200);
  expect(baselineSubscriptionResponse.status()).toBe(200);
  const baselinePaymentHistory = (await baselinePaymentsResponse.json()).data;
  const baselineInvoiceHistory = (await baselineInvoicesResponse.json()).data;
  const baselineSubscription = (await baselineSubscriptionResponse.json()).data.subscription;
  await page.getByRole("button", { name: "Upgrade to Business", exact: true }).click();
  await expect(page.getByTestId("automatic-upgrade-demo-review")).toBeVisible();
  await expect(page.getByText("Demonstration only — no payment or plan change")).toBeVisible();
  await expect(page.getByRole("button", { name: "Record demonstration acknowledgment" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /does not authorize a charge or subscription change/i }).check();
  const consentRequest = page.waitForRequest((request) => request.method() === "POST" && request.url().includes("/subscription/upgrade/demo/consent"));
  await page.getByRole("button", { name: "Record demonstration acknowledgment" }).click();
  const request = await consentRequest;
  await expect(page.getByTestId("upgrade-preparation-status")).toContainText("PREPARATION_ONLY");
  const duplicateConsent = await page.request.post(request.url(), { headers: {
    Authorization: `Bearer ${token}`, "Idempotency-Key": request.headers()["idempotency-key"],
  }, data: request.postDataJSON() });
  expect(duplicateConsent.status()).toBe(201);
  expect((await duplicateConsent.json()).data.replayed).toBe(true);
  const buyerHeaders = { Authorization: `Bearer ${token}` };
  const beforeReloadStatus = await page.request.get(`${apiBase}/api/v1/billing/subscription/upgrade/demo/operations/latest`, { headers: buyerHeaders });
  expect((await beforeReloadStatus.json()).data.status).toBe("PREPARATION_ONLY");
  await page.screenshot({ path: testInfo.outputPath("upgrade-demo-success.png"), fullPage: true });
  await page.reload();
  const afterReloadStatus = await page.request.get(`${apiBase}/api/v1/billing/subscription/upgrade/demo/operations/latest`, { headers: buyerHeaders });
  expect((await afterReloadStatus.json()).data.operationId).toBe((await beforeReloadStatus.json()).data.operationId);
  const [afterPaymentsResponse, afterInvoicesResponse, afterSubscriptionResponse] = await Promise.all([
    page.request.get(`${apiBase}/api/v1/billing/payments`, { headers: buyerHeaders }),
    page.request.get(`${apiBase}/api/v1/billing/invoices`, { headers: buyerHeaders }),
    page.request.get(`${apiBase}/api/v1/billing/subscription`, { headers: buyerHeaders }),
  ]);
  expect(afterPaymentsResponse.status()).toBe(200);
  expect(afterInvoicesResponse.status()).toBe(200);
  expect(afterSubscriptionResponse.status()).toBe(200);
  const afterPaymentHistory = (await afterPaymentsResponse.json()).data;
  const afterInvoiceHistory = (await afterInvoicesResponse.json()).data;
  const afterSubscription = (await afterSubscriptionResponse.json()).data.subscription;
  expect(afterPaymentHistory.total).toBe(baselinePaymentHistory.total);
  expect(afterInvoiceHistory.total).toBe(baselineInvoiceHistory.total);
  expect(afterSubscription).toMatchObject({
    id: baselineSubscription.id,
    planCode: baselineSubscription.planCode,
    status: baselineSubscription.status,
    currentPeriodStart: baselineSubscription.currentPeriodStart,
    currentPeriodEnd: baselineSubscription.currentPeriodEnd,
  });

  expect(postPaths.some((pathname) =>
    pathname === "/api/v1/billing/subscription/change" || /checkout|authorize|reconcile|confirm|plan-change\/requests/i.test(pathname),
  )).toBe(false);
  expect(providerRequests).toEqual([]);
});

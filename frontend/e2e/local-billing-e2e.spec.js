import { createHash, createHmac, randomUUID } from "node:crypto";
import { inflateSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PLAN_FEATURE_DEFS } from "../src/config/planFeatures.js";

const plans = [
  { code: "BASIC", interval: "MONTH", amount: 1_180_000, base: 1_000_000, tax: 180_000, id: "plan_Tvc4oiPXLmRGAv" },
  { code: "BASIC", interval: "YEAR", amount: 14_160_000, base: 12_000_000, tax: 2_160_000, id: "plan_Tvc75n4yVR7qjF" },
  { code: "BUSINESS", interval: "MONTH", amount: 2_360_000, base: 2_000_000, tax: 360_000, id: "plan_Tvc97TN170jln4" },
  { code: "BUSINESS", interval: "YEAR", amount: 28_320_000, base: 24_000_000, tax: 4_320_000, id: "plan_TvcBEI2cTJOFAs" },
  { code: "ENTERPRISE", interval: "MONTH", amount: 3_540_000, base: 3_000_000, tax: 540_000, id: "plan_TvcE02k1frJswL" },
  { code: "ENTERPRISE", interval: "YEAR", amount: 42_480_000, base: 36_000_000, tax: 6_480_000, id: "plan_TvcGQZNV9Ss9Nc" },
];
const money = (paise) => new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
async function token(page) {
  return page.evaluate(() => { const root = JSON.parse(localStorage.getItem("persist:root") || "{}"); return JSON.parse(root.auth || "{}").accessToken; });
}
async function apiGet(page, pathname) {
  const response = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1${pathname}`, { headers: { Authorization: `Bearer ${await token(page)}` } });
  expect(response.ok(), `${pathname} persisted-state response returned HTTP ${response.status()}: ${(await response.text()).slice(0, 300)}`).toBeTruthy();
  return (await response.json()).data;
}

async function postSignedWebhook(page, eventId, payload) {
  const rawBody = JSON.stringify(payload);
  const signature = createHmac("sha256", process.env.PLAYWRIGHT_LOCAL_BILLING_WEBHOOK_SECRET).update(rawBody).digest("hex");
  return page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/webhooks/razorpay`, {
    headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": eventId },
    data: rawBody,
  });
}

for (const plan of plans) test(plan.code === "ENTERPRISE"
  ? `${plan.code} ${plan.interval}: Contact Sales only; checkout is rejected`
  : `${plan.code} ${plan.interval}: local checkout to signed webhook, entitlement and invoice PDF`, async ({ browser }) => {
  const stem = `${plan.code}-${plan.interval}`;
  const storageState = path.join(process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR ?? "", `buyer-${stem}.json`);
  const fakeUrl = process.env.PLAYWRIGHT_LOCAL_BILLING_FAKE_URL;
  const webhookSecret = process.env.PLAYWRIGHT_LOCAL_BILLING_WEBHOOK_SECRET;
  test.skip(!process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR || !fakeUrl || !webhookSecret, "Requires isolated disposable PostgreSQL and local fake provider");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const apiFailures = [];
  page.on("response", (response) => { if (response.url().includes("/api/v1/billing/") && response.status() >= 500) apiFailures.push(`${response.status()} ${new URL(response.url()).pathname}`); });
  await page.addInitScript(({ fakeOrigin }) => {
    class LocalFakeCheckout {
      constructor(options) { this.options = options; }
      on() { return this; }
      open() {
        const button = document.createElement("button"); button.type = "button"; button.id = "local-fake-payment-button"; button.textContent = "Complete local fake payment";
        button.style.cssText = "position:fixed;z-index:2147483647;right:20px;bottom:20px;padding:14px;background:#14532d;color:white;border:0;border-radius:8px";
        button.addEventListener("click", async () => {
          button.disabled = true;
          const response = await fetch(`${fakeOrigin}/__test__/capture`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscriptionId: this.options.subscription_id }) });
          if (!response.ok) throw new Error("Local fake payment capture failed");
          const result = await response.json();
          await this.options.handler({ razorpay_payment_id: result.paymentId, razorpay_subscription_id: result.subscriptionId, razorpay_signature: result.signature });
          button.textContent = "Local payment verified";
        });
        document.body.append(button);
      }
    }
    window.Razorpay = LocalFakeCheckout;
  }, { fakeOrigin: fakeUrl });

  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await expect(page.getByText("Current Procurement access follows its existing authorization record")).toBeVisible();
  await expect(page.getByText("The bundled tier is a plan mapping only. It does not replace legacy Procurement access or activate a new entitlement; no automatic transition is applied.")).toBeVisible();
  const planResponse = await apiGet(page, "/billing/plans");
  expect(planResponse.checkoutAvailable).toBe(true);
  if (plan.code === "BASIC" && plan.interval === "MONTH") {
    const catalog = [
      { code: "BASIC", name: "Basic", month: 1_180_000, year: 14_160_000, tier: "SILVER", requests: 15, offerTiers: ["L1"] },
      { code: "BUSINESS", name: "Business", month: 2_360_000, year: 28_320_000, tier: "GOLD", requests: 25, offerTiers: ["L1", "L2"] },
      { code: "ENTERPRISE", name: "Enterprise", month: 3_540_000, year: 42_480_000, tier: "DIAMOND", requests: 50, offerTiers: ["L1", "L2", "L3"] },
    ];
    const catalogCodes = catalog.map((item) => item.code);
    const displayedCatalog = planResponse.plans.filter((item) => catalogCodes.includes(item.code));
    expect(displayedCatalog.map((item) => item.code).sort()).toEqual([...catalogCodes].sort());
    // The harness also publishes one isolated trial fixture. It must remain
    // visibly synthetic and must never be mistaken for a commercial plan.
    const syntheticPlans = planResponse.plans.filter((item) => !catalogCodes.includes(item.code));
    expect(syntheticPlans).toHaveLength(1);
    expect(syntheticPlans[0].code).toMatch(/^PHASE31_[A-F0-9]+$/);
    expect(syntheticPlans[0].priceApprovalStatus).toBe("PENDING_APPROVAL");
    expect(syntheticPlans[0].prices).toEqual([]);
    for (const expected of catalog) {
      const item = planResponse.plans.find((candidate) => candidate.code === expected.code);
      expect(item.prices).toEqual(expect.arrayContaining([
        expect.objectContaining({ interval: "MONTH", amountMinor: expected.month, currency: "INR", checkoutAvailable: expected.code !== "ENTERPRISE" }),
        expect.objectContaining({ interval: "YEAR", amountMinor: expected.year, currency: "INR", checkoutAvailable: expected.code !== "ENTERPRISE" }),
      ]));
      expect(Object.keys(item.features).sort()).toEqual(PLAN_FEATURE_DEFS.map((feature) => feature.key).sort());
      expect(item.procurement).toMatchObject({ enabled: true, tier: expected.tier, monthlyRequestLimit: expected.requests, offerTiers: expected.offerTiers });

      const planCard = page.locator(".ant-card").filter({ hasText: new RegExp(`^${expected.name}`) }).first();
      await expect(planCard).toBeVisible();
      const featureRegion = planCard.locator(`[aria-label="${expected.name} included features"]`);
      const renderedFeatureStates = await featureRegion.locator(":scope > div").evaluateAll((rows) => Object.fromEntries(
        rows.map((row) => [row.innerText.replace(/^—\s*/, "").replace(/\s+/g, " ").trim(), Boolean(row.querySelector("svg"))]),
      ));
      expect(renderedFeatureStates).toEqual(Object.fromEntries(
        PLAN_FEATURE_DEFS.map((feature) => [feature.label, item.features[feature.key] === true]),
      ));
    }
    for (const interval of ["MONTH", "YEAR"]) {
      await page.locator(".ant-radio-button-wrapper").filter({ hasText: interval === "MONTH" ? "Monthly" : "Annual" }).click();
      for (const expected of catalog) {
        const price = interval === "MONTH" ? expected.month : expected.year;
        const planCard = page.locator(".ant-card").filter({ hasText: new RegExp(`^${expected.name}`) }).first();
        await expect(planCard.getByText(new RegExp(money(price)))).toBeVisible();
      }
    }
    await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
  }
  const mappedPlan = planResponse.plans.find((row) => row.code === plan.code);
  expect(mappedPlan?.priceApprovalStatus).toBe("APPROVED");
  const mappedPrice = mappedPlan?.prices.find((row) => row.interval === plan.interval);
  expect(mappedPrice).toMatchObject({ amountMinor: plan.amount, currency: "INR" });
  if (plan.code === "ENTERPRISE") {
    expect(mappedPlan?.contactSales).toBe(true);
    expect(mappedPrice?.checkoutAvailable).toBe(false);
    const publicPage = await context.newPage();
    await publicPage.goto("/plans");
    await expect(publicPage.getByRole("heading", { name: "Choose a plan for your team" })).toBeVisible();
    const publicEnterpriseCard = publicPage.locator(".ant-card").filter({ hasText: /^Enterprise/ }).first();
    await expect(publicEnterpriseCard.getByRole("button", { name: "Contact sales" })).toBeVisible();
    await expect(publicEnterpriseCard.getByRole("button", { name: "Select plan" })).toHaveCount(0);
    await expect(publicEnterpriseCard.getByRole("button", { name: "Create buyer profile to view plans" })).toHaveCount(0);
    if (plan.interval === "YEAR") await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Annual" }).click();
    else await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
    const enterpriseCard = page.locator(".ant-card").filter({ hasText: /^Enterprise/ }).first();
    await expect(enterpriseCard.getByText(new RegExp(money(plan.amount)))).toBeVisible();
    await expect(enterpriseCard.getByRole("button", { name: "Contact sales" })).toBeVisible();
    await expect(enterpriseCard.getByRole("button", { name: "Review and continue" })).toHaveCount(0);

    const providerStateBefore = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    const directAttempt = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/checkout`, {
      headers: { Authorization: `Bearer ${await token(page)}` },
      data: { planCode: "ENTERPRISE", interval: plan.interval },
    });
    expect(directAttempt.status()).toBe(409);
    expect((await directAttempt.text()).toLowerCase()).toContain("contact sales only");
    const fakeState = await (await page.request.get(`${fakeUrl}/__test__/state`)).json();
    expect(fakeState.subscriptions).toHaveLength(providerStateBefore.subscriptions.length);
    await context.close();
    return;
  }
  if (plan.interval === "YEAR") await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Annual" }).click();
  else await page.locator(".ant-radio-button-wrapper").filter({ hasText: "Monthly" }).click();
  const cardTitle = plan.code === "BASIC" ? "Basic" : plan.code === "BUSINESS" ? "Business" : "Enterprise";
  const card = page.locator(".ant-card").filter({ hasText: new RegExp(`^${cardTitle}`) }).first();
  await expect(card.getByText(new RegExp(money(plan.amount)))).toBeVisible();
  await card.getByRole("button", { name: "Review and continue" }).click();
  await expect(page.getByRole("heading", { name: `₹${money(plan.amount)}` })).toBeVisible();
  const period = plan.interval === "YEAR" ? "year" : "month";
  await expect(page.getByText(`₹${money(plan.amount)} per ${period}`)).toBeVisible();
  const checkoutPromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/billing/checkout"));
  await page.getByRole("button", { name: "Continue to Razorpay test checkout" }).click();
  const checkout = await checkoutPromise;
  expect(checkout.status()).toBe(201);
  expect((await checkout.json()).data).toBeTruthy();
  await page.getByRole("button", { name: "Complete local fake payment" }).click();
  await expect(page.getByRole("button", { name: "Local payment verified" })).toBeVisible();

  const fakeStateResponse = await page.request.get(`${fakeUrl}/__test__/state`);
  expect(fakeStateResponse.ok()).toBeTruthy();
  const fakeState = await fakeStateResponse.json();
  const providerSubscription = fakeState.subscriptions.find((row) => row.plan_id === plan.id);
  expect(providerSubscription?.plan_id).toBe(plan.id);
  const providerPayment = fakeState.payments.find((row) => row.subscription_id === providerSubscription.id);
  expect(providerPayment).toMatchObject({ amount: plan.amount, currency: "INR", status: "captured" });

  const eventId = `evt_local_${plan.code}_${plan.interval}`.toLowerCase();
  const webhookPayload = { entity: "event", account_id: "acc_localsynthetic", event: "subscription.charged", contains: ["subscription", "payment"], created_at: providerPayment.created_at,
    payload: { subscription: { entity: { id: providerSubscription.id, plan_id: providerSubscription.plan_id, status: "active", current_start: providerPayment.created_at - 60, current_end: providerPayment.created_at + (plan.interval === "YEAR" ? 365 : 30) * 86400 } }, payment: { entity: providerPayment } } };
  expect((await postSignedWebhook(page, "evt_wrong_account_" + stem.toLowerCase(), { ...webhookPayload, account_id: "acc_wrongtest" })).status()).toBe(400);
  const rawWebhook = JSON.stringify(webhookPayload);
  const webhookSignature = createHmac("sha256", webhookSecret).update(rawWebhook).digest("hex");
  const webhookHeaders = { "content-type": "application/json", "x-razorpay-signature": webhookSignature, "x-razorpay-event-id": eventId };
  const webhookUrl = `${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/webhooks/razorpay`;
  expect((await page.request.post(webhookUrl, { headers: webhookHeaders, data: rawWebhook })).status()).toBe(202);
  expect((await page.request.post(webhookUrl, { headers: webhookHeaders, data: rawWebhook })).status()).toBe(200);

  const deadline = Date.now() + 20_000; let billingState; let invoice;
  while (Date.now() < deadline) {
    const [subscription, payments, invoices] = await Promise.all([apiGet(page, "/billing/subscription?limit=10&offset=0"), apiGet(page, "/billing/payments?limit=10&offset=0"), apiGet(page, "/billing/invoices?limit=10&offset=0")]);
    billingState = { subscription, payments };
    invoice = invoices.items.find((row) => row.status === "ISSUED" && row.documentAvailable);
    if (subscription.subscription?.status === "ACTIVE" && subscription.subscription?.paidAccessActive === true && payments.items.some((row) => row.status === "SUCCEEDED") && invoice) break;
    await page.waitForTimeout(200);
  }
  expect(billingState.subscription.subscription).toMatchObject({ status: "ACTIVE", paidAccessActive: true, interval: plan.interval, amountMinor: plan.amount });
  expect(billingState.payments.total).toBe(1);
  expect(billingState.payments.items[0].status).toBe("SUCCEEDED");
  expect(invoice).toMatchObject({ subtotalMinor: plan.base, taxMinor: plan.tax, totalMinor: plan.amount });
  await page.reload();
  await expect(page.getByText("PAID ACCESS ACTIVE", { exact: false })).toBeVisible();
  await expect(page.getByText(invoice.invoiceNumber)).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toContain(invoice.invoiceNumber.replaceAll("/", "_"));
  const pdf = await readFile(await download.path());
  expect(pdf.subarray(0, 4).toString("ascii")).toBe("%PDF");
  const decodedStreams = [];
  for (const match of pdf.toString("latin1").matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) { try { decodedStreams.push(inflateSync(Buffer.from(match[1], "latin1")).toString("latin1")); } catch { /* non-Flate stream */ } }
  const pdfText = decodedStreams.flatMap((stream) => [...stream.matchAll(/<([0-9A-Fa-f]+)>/g)].map((match) => Buffer.from(match[1], "hex").toString("latin1"))).join("");
  const pdfMoney = (paise) => new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
  expect(pdfText).toContain(`Invoice No: ${invoice.invoiceNumber}`);
  expect(pdfText).toContain(`${plan.code} / ${plan.interval}`);
  expect(pdfText).toContain(`INR ${pdfMoney(plan.base)}`);
  expect(pdfText).toContain(`CGST: INR ${pdfMoney(plan.tax / 2)}`);
  expect(pdfText).toContain(`SGST: INR ${pdfMoney(plan.tax / 2)}`);
  expect(pdfText).toContain(`INR ${pdfMoney(plan.amount)}`);
  const artifactPath = path.resolve(process.env.LOCAL_BILLING_E2E_ARTIFACT_DIR, `${stem.toLowerCase()}-buyer-downloaded-invoice.pdf`);
  await mkdir(path.dirname(artifactPath), { recursive: true });
  await writeFile(artifactPath, pdf);
  expect(createHash("sha256").update(pdf).digest("hex")).toMatch(/^[a-f0-9]{64}$/);

  let renewedStart;
  let renewedEnd;
  if (plan.code === "BASIC" && plan.interval === "MONTH") {
    const beforeRenewal = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    const previousStart = new Date(beforeRenewal.subscription.currentPeriodStart).getTime();
    const previousEnd = new Date(beforeRenewal.subscription.currentPeriodEnd).getTime();
    renewedStart = Math.max(Date.now() - 5_000, previousStart + 1_000);
    renewedEnd = Math.max(Date.now() + 60 * 86_400_000, previousEnd + 1_000);
    const renewalPaymentResponse = await page.request.post(`${fakeUrl}/__test__/capture`, { data: { subscriptionId: providerSubscription.id } });
    expect(renewalPaymentResponse.status()).toBe(201);
    const renewalPayment = (await renewalPaymentResponse.json()).payment;
    expect(renewalPayment).toMatchObject({ status: "captured", amount: plan.amount, currency: "INR", subscription_id: providerSubscription.id });
    const providerPeriod = await page.request.post(`${fakeUrl}/__test__/subscription-state`, {
      data: { subscriptionId: providerSubscription.id, status: "active", currentStart: Math.floor(renewedStart / 1000), currentEnd: Math.floor(renewedEnd / 1000) },
    });
    expect(providerPeriod.status()).toBe(200);
    const renewalEventId = "evt_local_renewal_basic_month";
    const renewalEvent = { entity: "event", account_id: "acc_localsynthetic", event: "subscription.charged", contains: ["subscription", "payment"], created_at: renewalPayment.created_at + 10,
      payload: { subscription: { entity: { id: providerSubscription.id, plan_id: plan.id, status: "active" } }, payment: { entity: renewalPayment } } };
    expect((await postSignedWebhook(page, renewalEventId, renewalEvent)).status()).toBe(202);
    expect((await postSignedWebhook(page, renewalEventId, renewalEvent)).status()).toBe(200);
    let renewalSnapshot;
    const renewalDeadline = Date.now() + 20_000;
    while (Date.now() < renewalDeadline) {
      const [subscription, payments, invoices] = await Promise.all([
        apiGet(page, "/billing/subscription?limit=10&offset=0"),
        apiGet(page, "/billing/payments?limit=10&offset=0"),
        apiGet(page, "/billing/invoices?limit=10&offset=0"),
      ]);
      renewalSnapshot = { subscription: subscription.subscription, payments, invoices };
      if (payments.total === 2 && invoices.total === 2 && subscription.subscription?.currentPeriodEnd &&
        new Date(subscription.subscription.currentPeriodEnd).getTime() >= renewedEnd - 2_000) break;
      await page.waitForTimeout(200);
    }
    expect(renewalSnapshot.subscription).toMatchObject({ status: "ACTIVE", paidAccessActive: true, amountMinor: plan.amount });
    expect(new Date(renewalSnapshot.subscription.currentPeriodStart).getTime()).toBeGreaterThan(previousStart);
    expect(new Date(renewalSnapshot.subscription.currentPeriodEnd).getTime()).toBeGreaterThan(previousEnd);
    expect(renewalSnapshot.payments.total).toBe(2);
    expect(renewalSnapshot.payments.items.filter((row) => row.status === "SUCCEEDED")).toHaveLength(2);
    expect(renewalSnapshot.invoices.total).toBe(2);
    expect(renewalSnapshot.invoices.items.filter((row) => row.status === "ISSUED" && row.totalMinor === plan.amount)).toHaveLength(2);
    await page.reload();
    await expect(page.getByText("PAID ACCESS ACTIVE", { exact: false })).toBeVisible();
    await expect(page.getByText("Current period ends")).toBeVisible();
    await expect(page.getByText("Payment history")).toBeVisible();
    await expect(page.getByText("Invoice history")).toBeVisible();
    await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(2);
  }

  if (plan.code === "BUSINESS" && plan.interval === "MONTH") {
    const providerCompleted = await page.request.post(`${fakeUrl}/__test__/subscription-state`, {
      data: { subscriptionId: providerSubscription.id, status: "completed" },
    });
    expect(providerCompleted.status()).toBe(200);
    const completionEvent = { entity: "event", account_id: "acc_localsynthetic", event: "subscription.completed", contains: ["subscription"], created_at: providerPayment.created_at + 20,
      payload: { subscription: { entity: { id: providerSubscription.id, plan_id: plan.id, status: "completed" } } } };
    expect((await postSignedWebhook(page, "evt_local_completed_business_month", completionEvent)).status()).toBe(202);
    expect((await postSignedWebhook(page, "evt_local_completed_business_month", completionEvent)).status()).toBe(200);
    let completed;
    const completionDeadline = Date.now() + 20_000;
    while (Date.now() < completionDeadline) {
      completed = await apiGet(page, "/billing/subscription?limit=10&offset=0");
      if (completed.subscription?.status === "EXPIRED") break;
      await page.waitForTimeout(200);
    }
    expect(completed.subscription).toMatchObject({ status: "EXPIRED", paidAccessActive: false });
    await page.reload();
    await expect(page.getByText("EXPIRED", { exact: true })).toBeVisible();
    await expect(page.getByText("PAID ACCESS ACTIVE", { exact: false })).toHaveCount(0);
    const [paymentsAfterCompletion, invoicesAfterCompletion] = await Promise.all([
      apiGet(page, "/billing/payments?limit=10&offset=0"), apiGet(page, "/billing/invoices?limit=10&offset=0"),
    ]);
    expect(paymentsAfterCompletion.total).toBe(1);
    expect(invoicesAfterCompletion.total).toBe(1);
  }
  const outsiderPlan = plans.find((candidate) => candidate.code !== plan.code || candidate.interval !== plan.interval);
  const outsiderState = path.join(process.env.PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR, `buyer-${outsiderPlan.code}-${outsiderPlan.interval}.json`);
  const outsiderContext = await browser.newContext({ storageState: outsiderState });
  try {
    const outsiderPage = await outsiderContext.newPage();
    await outsiderPage.goto("/buyer/billing");
    const outsiderToken = await token(outsiderPage);
    const foreignDownload = await outsiderPage.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/invoices/${invoice.id}/download`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
    expect(foreignDownload.status()).toBe(404);
    const unknownDownload = await outsiderPage.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/invoices/${randomUUID()}/download`, { headers: { Authorization: `Bearer ${outsiderToken}` } });
    expect(unknownDownload.status()).toBe(404);
    expect(await foreignDownload.text()).not.toMatch(/storageKey|documentStorageKey|private-invoices/i);
  } finally { await outsiderContext.close(); }
  if (plan.code === "BASIC" && plan.interval === "MONTH") {
    await expect(page.getByRole("button", { name: /cancellation/i })).toHaveCount(0);
    const cancellationResponse = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription/cancellation`, {
      headers: { Authorization: `Bearer ${await token(page)}`, "Idempotency-Key": `local-billing-cancel-${randomUUID()}` },
    });
    expect(cancellationResponse.status()).toBe(200);
    const scheduled = await apiGet(page, "/billing/subscription?limit=10&offset=0");
    expect(scheduled.subscription).toMatchObject({ status: "SCHEDULED_CANCELLATION", cancelAtPeriodEnd: true, paidAccessActive: true });
    await expect(page.getByText("Cancellation is scheduled")).toBeVisible();

    const providerCancelled = await page.request.post(`${fakeUrl}/__test__/subscription-state`, {
      data: { subscriptionId: providerSubscription.id, status: "cancelled", currentStart: Math.floor(renewedStart / 1000), currentEnd: Math.floor(renewedEnd / 1000) },
    });
    expect(providerCancelled.status()).toBe(200);
    const cancellationEvent = { entity: "event", account_id: "acc_localsynthetic", event: "subscription.cancelled", contains: ["subscription"], created_at: Math.floor(renewedEnd / 1000) + 1,
      payload: { subscription: { entity: { id: providerSubscription.id, plan_id: plan.id, status: "cancelled" } } } };
    expect((await postSignedWebhook(page, "evt_local_cancelled_basic_month", cancellationEvent)).status()).toBe(202);
    expect((await postSignedWebhook(page, "evt_local_cancelled_basic_month", cancellationEvent)).status()).toBe(200);
    let canceled;
    const cancellationDeadline = Date.now() + 20_000;
    while (Date.now() < cancellationDeadline) {
      canceled = await apiGet(page, "/billing/subscription?limit=10&offset=0");
      if (canceled.subscription?.status === "CANCELED") break;
      await page.waitForTimeout(200);
    }
    expect(canceled.subscription).toMatchObject({ status: "CANCELED", paidAccessActive: false });
    await page.reload();
    await expect(page.getByText("Cancelled", { exact: true })).toBeVisible();
    await expect(page.getByText("PAID ACCESS ACTIVE", { exact: false })).toHaveCount(0);
  }
  expect(apiFailures).toEqual([]);
  await page.screenshot({ path: path.join(path.dirname(artifactPath), `${stem.toLowerCase()}-buyer-billing-issued-invoice.png`), fullPage: true });
  await context.close();
});

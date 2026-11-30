import { expect, test } from "@playwright/test";

const submitterState = process.env.PLAYWRIGHT_BILLING_SUBMITTER_STATE;
const reviewerState = process.env.PLAYWRIGHT_BILLING_REVIEWER_STATE;
const buyerState = process.env.PLAYWRIGHT_BILLING_BUYER_STATE;
const apiBase = process.env.PHASE14_API_BASE;
const commercialRef = "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md";
const externalVerificationRef = "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md";
const providerPlans = {
  BASIC: { MONTH: "plan_Tvc4oiPXLmRGAv", YEAR: "plan_Tvc75n4yVR7qjF" },
  BUSINESS: { MONTH: "plan_Tvc97TN170jln4", YEAR: "plan_TvcBEI2cTJOFAs" },
  ENTERPRISE: { MONTH: "plan_TvcE02k1frJswL", YEAR: "plan_TvcGQZNV9Ss9Nc" },
};

test.describe("isolated Platform Admin billing price workflow", () => {
  test.skip(process.env.PHASE5_BILLING_APPROVAL_E2E !== "1" || !submitterState || !reviewerState || !buyerState || !apiBase,
    "Requires the guarded Phase 5 isolated API, two MFA Platform Admin sessions, and a synthetic Buyer session");

  test("draft, maker-checker approval/rejection, provider linking, audit and authorization use the real API", async ({ browser }) => {
    // Measured full workflow exceeds the default 90 seconds; 150 seconds is bounded for six real UI/API mappings.
    test.setTimeout(150_000);
    const submitterContext = await browser.newContext({ storageState: submitterState });
    const reviewerContext = await browser.newContext({ storageState: reviewerState });
    const buyerContext = await browser.newContext({ storageState: buyerState });
    const providerRequests = [];
    const pages = [];
    for (const context of [submitterContext, reviewerContext, buyerContext]) {
      context.on("request", (request) => {
        if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
      });
    }
    const submitter = await submitterContext.newPage();
    const reviewer = await reviewerContext.newPage();
    const buyer = await buyerContext.newPage();
    pages.push(submitter, reviewer, buyer);

    async function openPricing(page, { refresh = false } = {}) {
      if (new URL(page.url()).pathname !== "/platform/billing") {
        await page.goto("/platform/billing", { waitUntil: "domcontentloaded" });
      }
      const pricingTab = page.getByRole("tab", { name: "Plan pricing" });
      await expect(pricingTab).toBeVisible();
      if (await pricingTab.getAttribute("aria-selected") !== "true") await pricingTab.click();
      if (refresh) await page.getByRole("button", { name: /Refresh/ }).click();
      await expect(page.getByText("Plan price drafts", { exact: true })).toBeVisible();
    }
    async function token(page) {
      const value = await page.evaluate(() => {
        const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
        return JSON.parse(root.auth || "{}").accessToken;
      });
      expect(value, "authenticated local state should contain the access token").toBeTruthy();
      return value;
    }
    async function priceProposal(page, planCode, interval) {
      const accessToken = await token(page);
      const response = await page.request.get(`${apiBase}/platform/billing/prices`, { headers: { Authorization: `Bearer ${accessToken}` } });
      expect(response.status()).toBe(200);
      const payload = await response.json();
      return payload.data.plans.find((plan) => plan.code === planCode)?.proposals.find((proposal) => proposal.interval === interval) ?? null;
    }
    async function approvedPrice(page, planCode, interval) {
      return (await priceProposal(page, planCode, interval))?.approved ?? null;
    }
    async function ensureSubmitted(page, planCode, interval, amountRupees) {
      const current = await priceProposal(page, planCode, interval);
      if (current?.draft?.status === "PENDING_APPROVAL" && current.draft.amountMinor === amountRupees * 100) return;
      await createAndSubmit(page, planCode, interval, amountRupees);
    }
    async function priceRow(page, planCode, interval) {
      const label = interval === "MONTH" ? "Monthly" : "Annual";
      return page.getByRole("row").filter({ hasText: planCode }).filter({ hasText: label });
    }
    async function createAndSubmit(page, planCode, interval, amountRupees) {
      const row = await priceRow(page, planCode, interval);
      await row.getByRole("button", { name: /Add price draft|Create revised draft/ }).click();
      const saveDialog = page.getByRole("dialog");
      await saveDialog.getByRole("spinbutton", { name: "Draft amount in rupees" }).fill(String(amountRupees));
      const saveResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/platform/billing/prices/drafts"));
      await saveDialog.getByRole("button", { name: "Save new draft version" }).click();
      const saveResponse = await saveResponsePromise;
      expect(saveResponse.status()).toBe(200);
      const saved = await saveResponse.json();
      expect(saved.success).toBeTruthy();

      await expect(row.getByRole("button", { name: /Submit for approval/ })).toBeVisible();
      await row.getByRole("button", { name: /Submit for approval/ }).click();
      const submitDialog = page.getByRole("dialog");
      await submitDialog.getByLabel("Approval submission reason").fill("Synthetic Phase 5 workflow verification only; no business decision is made.");
      const submitResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/prices/drafts/${saved.data.id}/submit`));
      await submitDialog.getByRole("button", { name: "Submit for approval" }).click();
      const submitResponse = await submitResponsePromise;
      expect(submitResponse.status()).toBe(200);
      return saved.data.id;
    }
    async function approve(page, planCode, interval) {
      const row = await priceRow(page, planCode, interval);
      await expect(row.getByRole("button", { name: /Review price/ })).toBeVisible();
      await row.getByRole("button", { name: /Review price/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Commercial approval reference")).toHaveValue(commercialRef);
      await dialog.getByLabel("Price review reason").fill("Synthetic Phase 5 workflow verification only; not an actual approval action.");
      const reviewResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.includes("/prices/drafts/") && new URL(response.url()).pathname.endsWith("/decision"));
      await dialog.getByRole("button", { name: "Approve price" }).click();
      const response = await reviewResponsePromise;
      expect(response.status()).toBe(200);
      expect((await response.json()).success).toBeTruthy();
      await expect(row.getByText("APPROVED UNLINKED")).toBeVisible();
    }
    async function link(page, planCode, interval, planId, expectSuccess = true) {
      const row = await priceRow(page, planCode, interval);
      await row.getByRole("button", { name: /Link Test Mode Plan/ }).click();
      const dialog = page.getByRole("dialog");
      await dialog.getByLabel("Razorpay Test Mode Plan ID").fill(planId);
      await dialog.getByLabel("External verification authorization reference").fill(externalVerificationRef);
      const linkResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/provider-link"));
      await dialog.getByRole("button", { name: "Save local mapping" }).click();
      const response = await linkResponsePromise;
      if (!expectSuccess) {
        expect(response.status()).toBe(409);
        await expect(page.getByText(/must match the approved BID MI Test Mode mapping exactly/i)).toBeVisible();
        return dialog;
      }
      expect(response.status()).toBe(200);
      expect((await response.json()).data.status).toBe("LINKED_UNVERIFIED");
      await expect(row.getByText("LINKED UNVERIFIED")).toBeVisible();
      await expect(row).toContainText(/provider verification separate/i);
      return null;
    }

    await openPricing(submitter);
    const submitterRow = await priceRow(submitter, "BASIC", "MONTH");
    const basicMonthlyAlreadyLinked = ["LINKED_UNVERIFIED", "ACTIVE"].includes((await approvedPrice(submitter, "BASIC", "MONTH"))?.status);
    if (!basicMonthlyAlreadyLinked) {
      await ensureSubmitted(submitter, "BASIC", "MONTH", 11800);
      await submitterRow.getByRole("button", { name: /Review price/ }).click();
      const selfReviewDialog = submitter.getByRole("dialog");
      await selfReviewDialog.getByLabel("Price review reason").fill("Synthetic self-review denial check; no business decision is made.");
      const selfReviewResponsePromise = submitter.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/decision"));
      await selfReviewDialog.getByRole("button", { name: "Approve price" }).click();
      const selfReviewResponse = await selfReviewResponsePromise;
      expect(selfReviewResponse.status()).toBe(403);
      await expect(submitter.getByText(/cannot approve or reject the same submission/i)).toBeVisible();
      await selfReviewDialog.getByRole("button", { name: "Cancel" }).click();

      await openPricing(reviewer, { refresh: true });
      await approve(reviewer, "BASIC", "MONTH");
      await link(reviewer, "BASIC", "MONTH", providerPlans.BASIC.MONTH);
    } else {
      await expect(submitterRow).toContainText(providerPlans.BASIC.MONTH);
      await expect(submitterRow).toContainText(/provider verification separate/i);
    }

    await openPricing(submitter);
    const basicYearAlreadyLinked = await approvedPrice(submitter, "BASIC", "YEAR");
    if (["LINKED_UNVERIFIED", "ACTIVE"].includes(basicYearAlreadyLinked?.status)) {
      expect(basicYearAlreadyLinked.amountMinor).toBe(14_160_000);
      expect(basicYearAlreadyLinked.currency).toBe("INR");
      expect(basicYearAlreadyLinked.razorpayPlanId).toBe(providerPlans.BASIC.YEAR);
    } else {
      await ensureSubmitted(submitter, "BASIC", "YEAR", 141600);
      await openPricing(reviewer, { refresh: true });
      await approve(reviewer, "BASIC", "YEAR");
      const duplicateDialog = await link(reviewer, "BASIC", "YEAR", providerPlans.BASIC.MONTH, false);
      await duplicateDialog.getByLabel("Razorpay Test Mode Plan ID").fill(providerPlans.BASIC.YEAR);
      const yearLinkResponsePromise = reviewer.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/provider-link"));
      await duplicateDialog.getByRole("button", { name: "Save local mapping" }).click();
      const yearLinkResponse = await yearLinkResponsePromise;
      expect(yearLinkResponse.status()).toBe(200);
      expect((await yearLinkResponse.json()).data.status).toBe("LINKED_UNVERIFIED");
    }

    const businessMonthAlreadyLinked = await approvedPrice(submitter, "BUSINESS", "MONTH");
    if (["LINKED_UNVERIFIED", "ACTIVE"].includes(businessMonthAlreadyLinked?.status)) {
      expect(businessMonthAlreadyLinked.amountMinor).toBe(2_360_000);
      expect(businessMonthAlreadyLinked.currency).toBe("INR");
      expect(businessMonthAlreadyLinked.razorpayPlanId).toBe(providerPlans.BUSINESS.MONTH);
    } else {
      await openPricing(submitter);
      await ensureSubmitted(submitter, "BUSINESS", "MONTH", 23601);
      await openPricing(reviewer, { refresh: true });
      const businessMonthRow = await priceRow(reviewer, "BUSINESS", "MONTH");
      await businessMonthRow.getByRole("button", { name: /Review price/ }).click();
      const mismatchDialog = reviewer.getByRole("dialog");
      await mismatchDialog.getByLabel("Commercial approval reference").fill(commercialRef);
      await mismatchDialog.getByLabel("Price review reason").fill("Synthetic mismatched-price rejection verification only.");
      const mismatchResponsePromise = reviewer.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/decision"));
      await mismatchDialog.getByRole("button", { name: "Approve price" }).click();
      const mismatchResponse = await mismatchResponsePromise;
      expect(mismatchResponse.status()).toBe(409);
      await expect(reviewer.getByText(/must exactly match one approved server-side commercial policy entry/i)).toBeVisible();
      await mismatchDialog.getByRole("button", { name: "Cancel" }).click();
      await businessMonthRow.getByRole("button", { name: /Reject/ }).click();
      const rejectDialog = reviewer.getByRole("dialog");
      await rejectDialog.getByLabel("Price review reason").fill("Synthetic Phase 5 rejection workflow verification only.");
      const rejectionResponsePromise = reviewer.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/decision"));
      await rejectDialog.getByRole("button", { name: "Reject price" }).click();
      const rejectionResponse = await rejectionResponsePromise;
      expect(rejectionResponse.status()).toBe(200);
      await expect(businessMonthRow.getByText("REJECTED", { exact: true })).toBeVisible();
    }

    const planAmounts = {
      BASIC: { MONTH: 11800, YEAR: 141600 },
      BUSINESS: { MONTH: 23600, YEAR: 283200 },
      ENTERPRISE: { MONTH: 35400, YEAR: 424800 },
    };
    for (const [planCode, intervals] of Object.entries(planAmounts)) {
      for (const [interval, amount] of Object.entries(intervals)) {
        if (planCode === "BASIC" || (planCode === "BUSINESS" && interval === "MONTH")) continue;
        const existing = await approvedPrice(submitter, planCode, interval);
        if (["LINKED_UNVERIFIED", "ACTIVE"].includes(existing?.status)) {
          expect(existing.amountMinor).toBe(amount * 100);
          expect(existing.currency).toBe("INR");
          expect(existing.razorpayPlanId).toBe(providerPlans[planCode][interval]);
          continue;
        }
        await openPricing(submitter);
        await ensureSubmitted(submitter, planCode, interval, amount);
        await openPricing(reviewer, { refresh: true });
        await approve(reviewer, planCode, interval);
        await link(reviewer, planCode, interval, providerPlans[planCode][interval]);
      }
    }
    if (!["LINKED_UNVERIFIED", "ACTIVE"].includes(businessMonthAlreadyLinked?.status)) {
      await openPricing(submitter);
      await ensureSubmitted(submitter, "BUSINESS", "MONTH", 23600);
      await openPricing(reviewer, { refresh: true });
      await approve(reviewer, "BUSINESS", "MONTH");
      await link(reviewer, "BUSINESS", "MONTH", providerPlans.BUSINESS.MONTH);
    }

    const buyerBase = new URL(apiBase).origin;
    await buyer.goto("/buyer/home");
    const buyerToken = await token(buyer);
    const denied = await buyer.request.get(`${buyerBase}/api/v1/platform/billing/prices`, { headers: { Authorization: `Bearer ${buyerToken}` } });
    // Billing entitlement middleware can deny first (402); otherwise the
    // platform role guard denies (403). Either path must not expose pricing data.
    expect([402, 403]).toContain(denied.status());
    expect((await denied.json()).success).toBe(false);

    await openPricing(reviewer);
    const overflowButton = reviewer.locator(".ant-tabs-nav-more");
    if (await overflowButton.isVisible()) {
      await overflowButton.click();
      await reviewer.getByRole("option", { name: "Billing audit" }).click();
    } else {
      await reviewer.getByRole("tab", { name: "Billing audit" }).click();
    }
    const auditTab = reviewer.getByRole("tab", { name: "Billing audit" });
    await expect(auditTab).toHaveAttribute("aria-selected", "true");
    await expect(reviewer.getByLabel("Search billing records")).toBeVisible();
    const auditSearch = reviewer.getByLabel("Search billing records");
    await auditSearch.fill("PLATFORM_BILLING_PRICE_APPROVED");
    await auditSearch.press("Enter");
    await expect(reviewer.getByText("PLATFORM_BILLING_PRICE_APPROVED", { exact: true }).first()).toBeVisible();
    await auditSearch.fill("PLATFORM_BILLING_PRICE_REJECTED");
    await auditSearch.press("Enter");
    await expect(reviewer.getByText("PLATFORM_BILLING_PRICE_REJECTED", { exact: true }).first()).toBeVisible();
    const reviewerToken = await token(reviewer);
    const pricesResponse = await reviewer.request.get(`${buyerBase}/api/v1/platform/billing/prices`, { headers: { Authorization: `Bearer ${reviewerToken}` } });
    expect(pricesResponse.status()).toBe(200);
    const prices = await pricesResponse.json();
    const mapped = prices.data.plans.flatMap((plan) => plan.proposals.map((price) => ({ planCode: plan.code, ...price })))
      .filter((price) => ["LINKED_UNVERIFIED", "ACTIVE"].includes(price.approved?.status) && providerPlans[price.planCode]?.[price.interval] === price.approved.razorpayPlanId);
    expect(mapped).toHaveLength(6);
    const expectedMinor = { BASIC: { MONTH: 1180000, YEAR: 14160000 }, BUSINESS: { MONTH: 2360000, YEAR: 28320000 }, ENTERPRISE: { MONTH: 3540000, YEAR: 42480000 } };
    for (const price of mapped) {
      expect(price.approved.razorpayPlanId).toBe(providerPlans[price.planCode][price.interval]);
      expect(price.approved.amountMinor).toBe(expectedMinor[price.planCode][price.interval]);
      expect(price.approved.currency).toBe("INR");
    }
    expect(prices.data.checkoutEnabledByThisWorkflow).toBe(false);
    const auditResponse = await reviewer.request.get(`${buyerBase}/api/v1/platform/billing/audit?limit=100&offset=0`, { headers: { Authorization: `Bearer ${reviewerToken}` } });
    expect(auditResponse.status()).toBe(200);
    const auditItems = (await auditResponse.json()).data.items;
    for (const action of ["PLATFORM_BILLING_PRICE_DRAFT_CREATED", "PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED", "PLATFORM_BILLING_PRICE_APPROVED", "PLATFORM_BILLING_PRICE_REJECTED", "PLATFORM_BILLING_PRICE_PROVIDER_LINKED"]) {
      expect(auditItems.some((entry) => entry.action === action), `persisted ${action} should be returned by Platform Billing audit`).toBeTruthy();
    }
    expect(providerRequests).toEqual([]);
    for (const page of pages) await page.close();
    await submitterContext.close();
    await reviewerContext.close();
    await buyerContext.close();
  });
});

import { expect, test } from "@playwright/test";

const storageState = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;

test.describe("Platform Admin price approval workflow", () => {
test.skip(!storageState, "Requires an authenticated synthetic Platform Admin browser state");

test("price review submits the explicit decision and approval reference", async ({ browser }) => {
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const decisions = [];
  const priceId = "e0a10b46-b773-4d72-a535-791df6c8855a";
  const pending = {
    id: priceId, version: 2, interval: "MONTH", currency: "INR", amountMinor: 1180000,
    status: "PENDING_APPROVAL", submittedByUserId: "synthetic-submitter", submittedAt: "2026-11-07T00:00:00Z",
    reviewedByUserId: null, reviewedAt: null, reviewReason: null, approvalRef: null,
    razorpayPlanId: null, providerPlanLinked: false, effectiveFrom: null, effectiveUntil: null, activeSubscriptionCount: 0,
  };
  const policyRef = "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md";

  await page.route("**/api/v1/platform/billing/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname.endsWith(`/prices/drafts/${priceId}/decision`)) {
      decisions.push(request.postDataJSON());
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: { id: priceId, status: "APPROVED_UNLINKED" } }) });
      return;
    }
    let data = { items: [], total: 0 };
    if (url.pathname.endsWith("/prices")) {
      data = { plans: [{
        code: "BASIC", label: "Basic", summary: "Synthetic billing fixture", configured: true,
        plan: { code: "BASIC", name: "Basic", description: "Synthetic billing fixture", features: {}, maxVendors: 25, maxSuperAdmins: 1, maxEmployees: 3, storageMb: 512, supportTier: null },
        proposals: [
          { interval: "MONTH", currency: "INR", expectedProviderPlanId: "plan_Tvc4oiPXLmRGAv", commercialApprovalRef: policyRef, draft: pending, approved: null, versions: [pending], status: "PENDING_APPROVAL" },
          { interval: "YEAR", currency: "INR", expectedProviderPlanId: null, commercialApprovalRef: null, draft: null, approved: null, versions: [], status: "NOT_SAVED" },
        ],
      }], checkoutEnabledByThisWorkflow: false, approvalNote: "Synthetic browser fixture" };
    } else if (url.pathname.endsWith("/readiness")) {
      data = { prices: { blockers: ["Synthetic fixture only"] }, provider: { blockers: ["Checkout disabled"] }, approvals: { checkoutBlockers: ["Checkout disabled"], missingApprovalReferences: [] } };
    } else if (url.pathname.endsWith("/summary")) {
      data = {};
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data }) });
  });

  await page.goto("/platform/billing");
  await page.getByRole("tab", { name: "Plan pricing" }).click();
  await expect(page.getByRole("button", { name: "Review price" })).toBeVisible();
  await page.getByRole("button", { name: "Review price" }).click();
  await expect(page.getByText("Separate Platform Admin review required")).toBeVisible();
  await expect(page.getByLabel("Commercial approval reference")).toHaveValue(policyRef);
  await page.getByLabel("Price review reason").fill("Reviewed against approved isolated Test Mode policy");
  await page.getByRole("button", { name: "Approve price" }).click();
  await expect.poll(() => decisions.length).toBe(1);
  expect(decisions[0]).toEqual({ decision: "APPROVE", reason: "Reviewed against approved isolated Test Mode policy", approvalRef: policyRef });
  await context.close();
});
});

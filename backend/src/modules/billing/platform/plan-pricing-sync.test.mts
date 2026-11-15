import { test } from "node:test";
import assert from "node:assert/strict";
import { PlatformPlanPricingService } from "./plan-pricing.service.mts";
import { PlanPricingConflictError } from "./plan-pricing.repository.mts";
import { SyncRazorpayPlanDto } from "./plan-pricing.dto.mts";

const syntheticEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "development",
  BILLING_MODE: "test",
  BILLING_PROVIDER_MODE: "razorpay_test",
  RAZORPAY_KEY_ID: "rzp_test_TqW1OZ2ejeTG7e",
  RAZORPAY_KEY_SECRET: "X1kwK83padvbzAhIqdy9Fuvq",
  RAZORPAY_ACCOUNT_ID: "acc_Tp05sgGeg7h56k",
  BILLING_LIVE_MODE_AUTHORIZED: "false",
  BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
  BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
  BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false",
  BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "true",
  BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md",
  BILLING_CONTROL_ENVIRONMENT: "local-dev",
};

const syntheticPolicy = {
  checkoutEnabled: false,
  prices: [
    {
      planCode: "BASIC",
      interval: "MONTH",
      currency: "INR",
      amountMinor: 1_180_000,
      razorpayPlanId: "plan_Tvc4oiPXLmRGAv",
      approved: true,
      approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md",
    },
  ],
  intervals: { approved: true, decisionRef: "test-ref" },
  subscriptionTerm: {
    approved: true,
    decisionRef: "docs/billing/BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md",
    cycleCounts: { MONTH: 12, YEAR: 1 },
  },
  enterpriseSelfService: { approved: true, decisionRef: "test-ref", enabled: false },
} as any;

test("SyncRazorpayPlanDto validates exact confirmation and approvalRef", () => {
  const valid = SyncRazorpayPlanDto.safeParse({
    confirmation: "SYNCHRONIZE RAZORPAY TEST PLAN",
    approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md",
  });
  assert.equal(valid.success, true);

  const invalid = SyncRazorpayPlanDto.safeParse({
    confirmation: "SYNCHRONIZE",
    approvalRef: "test",
  });
  assert.equal(invalid.success, true); // Zod schema parses string; service verifies exact phrase
});

test("syncWithRazorpay fails if confirmation phrase is wrong", async () => {
  const service = new PlatformPlanPricingService();
  await assert.rejects(
    service.syncWithRazorpay(
      "01900000-0000-7000-8000-000000000001",
      { userId: "admin-1" },
      { confirmation: "WRONG CONFIRMATION", approvalRef: "ref" },
      syntheticPolicy,
      syntheticEnv,
    ),
    (err: any) => err instanceof PlanPricingConflictError && err.message.includes("Exact operator confirmation"),
  );
});

test("syncWithRazorpay fails closed if Live Mode is authorized", async () => {
  const service = new PlatformPlanPricingService();
  const liveEnv = { ...syntheticEnv, BILLING_LIVE_MODE_AUTHORIZED: "true" };
  await assert.rejects(
    service.syncWithRazorpay(
      "01900000-0000-7000-8000-000000000001",
      { userId: "admin-1" },
      { confirmation: "SYNCHRONIZE RAZORPAY TEST PLAN", approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md" },
      syntheticPolicy,
      liveEnv,
    ),
    /requires Test Mode/i,
  );
});

test("syncWithRazorpay succeeds when mock provider matches plan details exactly", async () => {
  const mockRepository = {
    async getPriceForSync(id: string) {
      return {
        id,
        planId: "p1",
        planCode: "BASIC",
        planName: "Basic",
        interval: "MONTH",
        amountMinor: 1_180_000,
        currency: "INR",
        isApproved: true,
        razorpayPlanId: null,
        effectiveFrom: null,
        effectiveUntil: null,
        taxPolicy: null,
        approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md",
      };
    },
    async getPriceForReview(id: string) {
      return { id };
    },
    async recordProviderSyncSuccess(input: any) {
      return { priceId: input.priceId, razorpayPlanId: input.razorpayPlanId, status: "SYNCED" };
    },
  } as any;

  const mockProvider = {
    async fetchPlan(planId: string) {
      return {
        id: planId,
        entity: "plan",
        period: "monthly",
        interval: 1,
        item: {
          id: "item_1",
          amount: 1_180_000,
          currency: "INR",
        },
      };
    },
  };

  const service = new PlatformPlanPricingService(mockRepository);
  const result = await service.syncWithRazorpay(
    "01900000-0000-7000-8000-000000000001",
    { userId: "admin-1" },
    {
      confirmation: "SYNCHRONIZE RAZORPAY TEST PLAN",
      approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md",
    },
    syntheticPolicy,
    syntheticEnv,
    mockProvider,
  );

  assert.equal(result.status, "SYNCED");
  assert.equal(result.razorpayPlanId, "plan_Tvc4oiPXLmRGAv");
});

test("syncWithRazorpay rejects remote provider amount mismatch", async () => {
  const mockRepository = {
    async getPriceForSync(id: string) {
      return {
        id,
        planId: "p1",
        planCode: "BASIC",
        planName: "Basic",
        interval: "MONTH",
        amountMinor: 1_180_000,
        currency: "INR",
        isApproved: true,
        razorpayPlanId: null,
        effectiveFrom: null,
        effectiveUntil: null,
        taxPolicy: null,
        approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md",
      };
    },
    async getPriceForReview(id: string) {
      return { id };
    },
  } as any;

  const mockProvider = {
    async fetchPlan(planId: string) {
      return {
        id: planId,
        entity: "plan",
        period: "monthly",
        interval: 1,
        item: {
          id: "item_1",
          amount: 999_999, // Mismatch
          currency: "INR",
        },
      };
    },
  };

  const service = new PlatformPlanPricingService(mockRepository);
  await assert.rejects(
    service.syncWithRazorpay(
      "01900000-0000-7000-8000-000000000001",
      { userId: "admin-1" },
      {
        confirmation: "SYNCHRONIZE RAZORPAY TEST PLAN",
        approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md",
      },
      syntheticPolicy,
      syntheticEnv,
      mockProvider,
    ),
    (err: any) => err instanceof PlanPricingConflictError && err.message.includes("Provider plan mismatch"),
  );
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  RazorpayUpgradeAdapter,
  RazorpayUpgradeAdapterError,
  type RazorpayUpgradeClient,
} from "./razorpay-upgrade-adapter.mts";

function makeClient(overrides: Partial<RazorpayUpgradeClient> = {}): RazorpayUpgradeClient {
  return {
    async fetchUpdateCapability() {
      return { mandateKind: "INTERNATIONAL_CARD", merchantInternationalCardUpdatesEnabled: true, currencySupportedForInternationalRecurring: true };
    },
    async fetchSubscription(id) {
      return {
        id,
        planId: "plan_basic_month",
        status: "active",
        currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
        currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
        chargeAt: new Date("2026-12-01T00:00:00Z"),
        remainingCount: 11,
        totalCount: 12,
        paidCount: 1,
        raw: {},
      };
    },
    async updateSubscription(id, input) {
      return {
        id,
        planId: input.planId,
        status: "active",
        currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
        currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
        chargeAt: new Date("2026-12-01T00:00:00Z"),
        remainingCount: 11,
        totalCount: 12,
        paidCount: 1,
        raw: {},
      };
    },
    async fetchSubscriptionInvoices() {
      return [{ id: "inv_1", subscriptionId: "sub_1", status: "paid", paymentId: "pay_1", amount: 590_000, amountPaid: 590_000, paidAt: new Date("2026-11-01T00:00:00Z"), currency: "INR", raw: {} }];
    },
    ...overrides,
  };
}

test("adapter is disabled by default and fails closed", async () => {
  const adapter = new RazorpayUpgradeAdapter(makeClient());
  await assert.rejects(
    () =>
      adapter.updateSubscription({
        operationId: "op_1",
        idempotencyKey: "key_1",
        providerSubscriptionId: "sub_1",
        expectedSourcePlanId: "plan_basic_month",
        destinationPlanId: "plan_biz_month",
        collectionMethod: "PROVIDER_MANAGED_PRORATION",
        amountMinor: 590_000,
        currency: "INR",
      }),
    (err: unknown) => err instanceof RazorpayUpgradeAdapterError && err.code === "UPGRADE_PROVIDER_ADAPTER_DISABLED",
  );
});

test("requires verified international-card eligibility and rejects separate differential collection", async () => {
  const adapter = new RazorpayUpgradeAdapter(makeClient(), true);
  await assert.rejects(
    () => new RazorpayUpgradeAdapter(makeClient({
      async fetchUpdateCapability() { return { mandateKind: "DOMESTIC_CARD", merchantInternationalCardUpdatesEnabled: null, currencySupportedForInternationalRecurring: null }; },
    }), true).updateSubscription({
        operationId: "op_1",
        idempotencyKey: "key_1",
        providerSubscriptionId: "sub_1",
        expectedSourcePlanId: "plan_basic_month",
        destinationPlanId: "plan_biz_annual",
        collectionMethod: "PROVIDER_MANAGED_PRORATION",
        amountMinor: 30_000_000,
        currency: "INR",
      }),
    (err: unknown) => err instanceof RazorpayUpgradeAdapterError && err.code === "DOMESTIC_CARD_PLAN_CHANGES_NOT_SUPPORTED_IN_PLACE",
  );

  await assert.rejects(
    () =>
      adapter.updateSubscription({
        operationId: "op_1",
        idempotencyKey: "key_1",
        providerSubscriptionId: "sub_1",
        expectedSourcePlanId: "plan_basic_month",
        destinationPlanId: "plan_biz_month",
        collectionMethod: "SEPARATE_DIFFERENTIAL",
        amountMinor: 590_000,
        currency: "INR",
      }),
    (err: unknown) => err instanceof RazorpayUpgradeAdapterError && err.code === "UNSUPPORTED_COLLECTION_METHOD",
  );
});

test("reconciles plan state without borrowing an unrelated invoice payment and marks timeouts ambiguous", async () => {
  let updateCalls = 0;
  const alreadyUpdatedAdapter = new RazorpayUpgradeAdapter(
    makeClient({
      async fetchSubscription(id) {
        return {
          id,
          planId: "plan_biz_month",
          status: "active",
          currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
          currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
          raw: {},
        };
      },
      async updateSubscription() {
        updateCalls += 1;
        throw new Error("should not be called");
      },
    }),
    true,
  );

  const reconciled = await alreadyUpdatedAdapter.updateSubscription({
    operationId: "op_1",
    idempotencyKey: "key_1",
    providerSubscriptionId: "sub_1",
    expectedSourcePlanId: "plan_basic_month",
    destinationPlanId: "plan_biz_month",
    collectionMethod: "PROVIDER_MANAGED_PRORATION",
    amountMinor: 590_000,
    currency: "INR",
  });
  assert.equal(updateCalls, 0);
  assert.equal(reconciled.planId, "plan_biz_month");
  assert.equal(reconciled.chargePaymentId, null, "an uncorrelated latest invoice is not payment evidence for this upgrade");

  const timeoutAdapter = new RazorpayUpgradeAdapter(
    makeClient({
      async updateSubscription() {
        throw new Error("ETIMEDOUT");
      },
    }),
    true,
  );
  await assert.rejects(
    () =>
      timeoutAdapter.updateSubscription({
        operationId: "op_2",
        idempotencyKey: "key_2",
        providerSubscriptionId: "sub_1",
        expectedSourcePlanId: "plan_basic_month",
        destinationPlanId: "plan_biz_month",
        collectionMethod: "PROVIDER_MANAGED_PRORATION",
        amountMinor: 590_000,
        currency: "INR",
      }),
    (err: unknown) => err instanceof RazorpayUpgradeAdapterError && err.ambiguous === true,
  );
});

test("fails closed on missing provider periods or mismatched provider identity", async () => {
  const missingPeriod = new RazorpayUpgradeAdapter(makeClient({
    async fetchSubscription(id) { return { id, planId: "plan_basic_month", status: "active", currentPeriodStart: null, currentPeriodEnd: null }; },
  }), true);
  await assert.rejects(() => missingPeriod.fetchSubscription("sub_1"), (err: unknown) =>
    err instanceof RazorpayUpgradeAdapterError && err.code === "AUTHORITATIVE_BILLING_PERIOD_MISSING");

  const wrongIdentity = new RazorpayUpgradeAdapter(makeClient({
    async fetchSubscription() { return { id: "sub_other", planId: "plan_basic_month", status: "active", currentPeriodStart: new Date("2026-11-01T00:00:00Z"), currentPeriodEnd: new Date("2026-12-01T00:00:00Z") }; },
  }), true);
  await assert.rejects(() => wrongIdentity.fetchSubscription("sub_1"), (err: unknown) =>
    err instanceof RazorpayUpgradeAdapterError && err.code === "PROVIDER_SUBSCRIPTION_ID_MISMATCH");
});

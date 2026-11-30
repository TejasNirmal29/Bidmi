import test from "node:test";
import assert from "node:assert/strict";
import { AutomaticUpgradeExecutionService } from "./automatic-upgrade-execution.service.mts";
import {
  FailClosedUpgradePaymentEvidenceVerifier,
  UpgradeExecutionDisabledError,
  type AuthoritativeUpgradeQuote,
  type UpgradeBuyerConsent,
  type UpgradeOperationJournal,
  type UpgradeProviderMutationPort,
} from "./automatic-upgrade-preparation.mts";

const now = new Date("2026-11-16T00:00:00Z");
const expiresAt = new Date("2026-11-16T00:10:00Z");

const baseQuote: AuthoritativeUpgradeQuote = {
  id: "quote_1",
  organizationId: "org_1",
  subscriptionId: "sub_1",
  sourcePaymentTransactionIds: ["pay_tx_1"],
  sourcePlanCode: "BASIC",
  destinationPlanCode: "BUSINESS",
  interval: "MONTH",
  currency: "INR",
  payableMinor: 590_000,
  providerCollectionMethod: "PROVIDER_MANAGED_PRORATION",
  policyVersion: "V1",
  catalogVersion: "CAT_V1",
  fingerprint: "fp_1",
  expiresAt,
  authoritative: true,
  chargeable: true,
};

const baseConsent: UpgradeBuyerConsent = {
  organizationId: "org_1",
  actorUserId: "user_1",
  quoteId: "quote_1",
  quoteFingerprint: "fp_1",
  policyVersion: "V1",
  catalogVersion: "CAT_V1",
  currency: "INR",
  acceptedAmountMinor: 590_000,
  acceptedAt: now,
  quoteExpiresAt: expiresAt,
  idempotencyKey: "idem_1",
  consentVersion: "v1",
};

function makeHarness(opts: { enabled?: boolean; failProvider?: boolean; verifyPayment?: boolean } = {}) {
  let activated = false;
  let invoiceIssued = false;
  let consumed = false;
  let reconciliationCalled = false;

  const journal: UpgradeOperationJournal = {
    async commitIntent() {
      return { operationId: "op_1", state: "INTENT_COMMITTED", fencingGeneration: 1n };
    },
    async claimForDispatch() {
      return { leaseToken: "lease_1" };
    },
    async recordProviderEvidence() {
      return true;
    },
    async requireReconciliation() {
      reconciliationCalled = true;
      return true;
    },
  };

  const provider: UpgradeProviderMutationPort = {
    async updateSubscription() {
      if (opts.failProvider) throw new Error("PROVIDER_TIMEOUT");
      return {
        providerSubscriptionId: "sub_rzp_1",
        planId: "plan_biz_month",
        currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
        currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
        chargePaymentId: "pay_rzp_new",
      };
    },
    async fetchSubscription(id) {
      return {
        providerSubscriptionId: id,
        planId: "plan_biz_month",
        currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
        currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
      };
    },
  };

  const verifier = opts.verifyPayment
    ? {
        async verify(q: any) {
          return {
            ...q,
            provider: "RAZORPAY" as const,
            captured: true as const,
            capturedAt: now,
            refundedAmountMinor: 0,
            disputeStatus: "NONE" as const,
            signatureVerified: true as const,
            evidenceSource: "PROVIDER_API" as const,
            evidenceFingerprint: "ev_fp_1",
          };
        },
      }
    : new FailClosedUpgradePaymentEvidenceVerifier();

  const service = new AutomaticUpgradeExecutionService(
    journal,
    provider,
    verifier,
    {
      async reserve() {
        return { reservationId: "res_1" };
      },
      async consume() {
        consumed = true;
      },
      async release() {},
    },
    {
      async activateUpgrade() {
        activated = true;
      },
    },
    {
      async issueUpgradeDocument() {
        invoiceIssued = true;
        return { invoiceId: "inv_1" };
      },
    },
    opts.enabled ?? false,
  );

  return { service, state: () => ({ activated, invoiceIssued, consumed, reconciliationCalled }) };
}

test("execution service is disabled by default", async () => {
  const { service } = makeHarness({ enabled: false });
  await assert.rejects(
    () =>
      service.execute({
        actor: { organizationId: "org_1", userId: "user_1" },
        quote: baseQuote,
        consent: baseConsent,
        providerSubscriptionId: "sub_rzp_1",
        expectedSourceProviderPlanId: "plan_basic_month",
        destinationProviderPlanId: "plan_biz_month",
        now,
      }),
    UpgradeExecutionDisabledError,
  );
});

test("ambiguous provider failure routes to RECONCILIATION_REQUIRED without activating entitlements", async () => {
  const { service, state } = makeHarness({ enabled: true, failProvider: true, verifyPayment: true });
  const res = await service.execute({
    actor: { organizationId: "org_1", userId: "user_1" },
    quote: baseQuote,
    consent: baseConsent,
    providerSubscriptionId: "sub_rzp_1",
    expectedSourceProviderPlanId: "plan_basic_month",
    destinationProviderPlanId: "plan_biz_month",
    now,
  });
  assert.equal(res.status, "RECONCILIATION_REQUIRED");
  assert.equal(state().reconciliationCalled, true);
  assert.equal(state().activated, false);
  assert.equal(state().invoiceIssued, false);
  assert.equal(state().consumed, false);
});

test("fail-closed evidence verifier blocks entitlement activation even after provider mutation", async () => {
  const { service, state } = makeHarness({ enabled: true, failProvider: false, verifyPayment: false });
  const res = await service.execute({
    actor: { organizationId: "org_1", userId: "user_1" },
    quote: baseQuote,
    consent: baseConsent,
    providerSubscriptionId: "sub_rzp_1",
    expectedSourceProviderPlanId: "plan_basic_month",
    destinationProviderPlanId: "plan_biz_month",
    now,
  });
  assert.equal(res.status, "RECONCILIATION_REQUIRED");
  assert.equal(state().activated, false);
  assert.equal(state().consumed, false);
});

test("completes upgrade, consumes credit, issues invoice, and activates entitlement when verified", async () => {
  const { service, state } = makeHarness({ enabled: true, failProvider: false, verifyPayment: true });
  const res = await service.execute({
    actor: { organizationId: "org_1", userId: "user_1" },
    quote: baseQuote,
    consent: baseConsent,
    providerSubscriptionId: "sub_rzp_1",
    expectedSourceProviderPlanId: "plan_basic_month",
    destinationProviderPlanId: "plan_biz_month",
    now,
  });
  assert.equal(res.status, "COMPLETED");
  assert.equal(res.chargePaymentId, "pay_rzp_new");
  assert.equal(res.invoiceId, "inv_1");
  assert.equal(state().activated, true);
  assert.equal(state().invoiceIssued, true);
  assert.equal(state().consumed, true);
});

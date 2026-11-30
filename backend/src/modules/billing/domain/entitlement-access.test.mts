import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY } from "./commercial-policy.mts";
import { hasEffectiveBillingEntitlement, type EntitlementEvidence } from "./entitlement-access.mts";

const now = new Date("2026-01-10T00:00:00.000Z");
const start = new Date("2026-01-01T00:00:00.000Z");
const end = new Date("2026-02-01T00:00:00.000Z");
const approved = APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!;

function evidence(overrides: Partial<EntitlementEvidence> = {}): EntitlementEvidence {
  return {
    enforced: true,
    organizationStatus: "ACTIVE",
    subscription: {
      status: "ACTIVE",
      providerSubscriptionId: "sub_synthetic_verified",
      currentPeriodStart: start,
      currentPeriodEnd: end,
      trialEndsAt: null,
      createdAt: start,
      price: { planCode: approved.planCode, interval: approved.interval, amountMinor: approved.amountMinor, currency: approved.currency, razorpayPlanId: approved.razorpayPlanId, approved: true, effectiveFrom: start, effectiveUntil: null },
      successfulPayments: [{ amountMinor: approved.amountMinor, currency: approved.currency, providerCreatedAt: new Date("2026-01-02T00:00:00.000Z"), providerPaymentId: "pay_synthetic_verified" }],
    },
    ...overrides,
  };
}

test("legacy organizations retain existing entitlement behavior until explicitly enrolled", () => {
  assert.equal(hasEffectiveBillingEntitlement(evidence({ enforced: false, subscription: null }), PENDING_COMMERCIAL_POLICY, now), true);
});

test("enforced organizations require an approved effective plan and verified current-period payment", () => {
  assert.equal(hasEffectiveBillingEntitlement(evidence(), APPROVED_TEST_COMMERCIAL_POLICY, now), true);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: null }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...evidence().subscription!, successfulPayments: [] } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...evidence().subscription!, successfulPayments: [{ ...evidence().subscription!.successfulPayments[0]!, providerCreatedAt: new Date("2026-01-20T00:00:00.000Z") }] } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...evidence().subscription!, successfulPayments: [{ ...evidence().subscription!.successfulPayments[0]!, providerCreatedAt: null }] } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...evidence().subscription!, price: { ...evidence().subscription!.price!, approved: false } } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ organizationStatus: "SUSPENDED" }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
});

test("a completed, separately verified upgrade permits the destination paid period without misusing the differential as a full-price renewal", () => {
  const upgraded = { ...evidence().subscription!, syntheticUpgradeVerified: true, successfulPayments: [] };
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: upgraded }), APPROVED_TEST_COMMERCIAL_POLICY, now), true);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...upgraded, providerSubscriptionId: null } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...upgraded, currentPeriodEnd: now } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...upgraded, syntheticUpgradeVerified: false } }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
});

test("trials require complete approved policy, an unexpired term, and configured payment method rules", () => {
  const trialPolicy = { ...APPROVED_TEST_COMMERCIAL_POLICY, trial: { ...APPROVED_TEST_COMMERCIAL_POLICY.trial, enabled: true, durationDays: 14, perOrganizationLimit: 1, paymentMethodRequired: true, postExpiryBehavior: "SUSPEND" as const } };
  const activeTrial = { ...evidence().subscription!, status: "TRIALING" as const, trialEndsAt: new Date("2026-01-12T00:00:00.000Z"), successfulPayments: [] };
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...activeTrial, providerSubscriptionId: "sub_synthetic_verified" } }), trialPolicy, now), true);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...activeTrial, providerSubscriptionId: null } }), trialPolicy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...activeTrial, trialEndsAt: now } }), trialPolicy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...activeTrial, trialEndsAt: new Date("2026-03-01T00:00:00.000Z") } }), trialPolicy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: activeTrial }), PENDING_COMMERCIAL_POLICY, now), false);
});

test("independent BASIC trial catalog grants only time-bounded trial access without a paid price", () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    trial: { approved: true, decisionRef: "synthetic-trial", policyVersion: "trial-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" as const },
    entitlementActivation: { approved: true, decisionRef: "synthetic-entitlement", enabled: true },
    trialCatalog: { approved: true, decisionRef: "synthetic-catalog", enabled: true, code: "BASIC_FREE_TRIAL", version: 1, planCode: "BASIC" as const, decoupledFromPaidPricing: true, decouplingDecisionRef: "synthetic-decoupling" },
  };
  const expiresAt = new Date(start.getTime() + 30 * 86_400_000);
  const trialSubscription = {
    ...evidence().subscription!, status: "TRIALING" as const, providerSubscriptionId: null,
    currentPeriodStart: start, currentPeriodEnd: expiresAt, trialEndsAt: expiresAt,
    price: null, successfulPayments: [], entitlementBridgeEnabled: true, trialCatalogRuntimeEnabled: true,
    trialCatalog: {
      enabled: true, code: "BASIC_FREE_TRIAL", version: 1, durationDays: 30, perOrganizationLimit: 1,
      paymentMethodRequired: false, postExpiryBehavior: "SUSPEND", policyVersion: "trial-v1",
      trialDecisionRef: "synthetic-trial", entitlementDecisionRef: "synthetic-entitlement", catalogDecisionRef: "synthetic-catalog",
      decouplingDecisionRef: "synthetic-decoupling", effectiveFrom: start, effectiveUntil: null,
    },
  };
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: trialSubscription }), policy, now), true);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...trialSubscription, trialEndsAt: now, currentPeriodEnd: now } }), policy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...trialSubscription, entitlementBridgeEnabled: false } }), policy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: { ...trialSubscription, trialCatalog: { ...trialSubscription.trialCatalog, decouplingDecisionRef: "wrong" } } }), policy, now), false);
});

test("past-due access preserves only a verified paid-through period and adds no grace", () => {
  const renewalPolicy = { ...APPROVED_TEST_COMMERCIAL_POLICY, renewal: { ...APPROVED_TEST_COMMERCIAL_POLICY.renewal, retryAfterDays: [], gracePeriodDays: 0, restriction: "NONE" as const } };
  const paidThrough = { ...evidence().subscription!, status: "PAST_DUE" as const, currentPeriodEnd: new Date("2026-01-11T00:00:00.000Z") };
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: paidThrough }), renewalPolicy, now), true);
  const expiredPeriod = { ...paidThrough, currentPeriodEnd: new Date("2026-01-10T00:00:00.000Z") };
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: expiredPeriod }), renewalPolicy, now), false);
  assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription: paidThrough }), PENDING_COMMERCIAL_POLICY, now), false);
});

test("failed, expired, and canceled subscriptions never grant paid entitlement", () => {
  const base = evidence().subscription!;
  const failedPayment = { ...base, status: "PAST_DUE" as const, successfulPayments: [] };
  const expired = { ...base, status: "EXPIRED" as const };
  const canceled = { ...base, status: "CANCELED" as const };
  const elapsedPeriod = { ...base, currentPeriodEnd: now };
  for (const subscription of [failedPayment, expired, canceled, elapsedPeriod]) {
    assert.equal(hasEffectiveBillingEntitlement(evidence({ subscription }), APPROVED_TEST_COMMERCIAL_POLICY, now), false);
  }
});

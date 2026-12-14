import assert from "node:assert/strict";
import test from "node:test";
import {
  CommercialPolicySchema,
  PENDING_COMMERCIAL_POLICY,
  assertCommercialPolicyReady,
  cancellationPolicyBlockers,
  commercialPolicyBlockers,
  financeTaxInvoicePolicyBlockers,
  planChangePolicyBlockers,
  renewalEntitlementRecoveryBlockers,
} from "./commercial-policy.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import { readCommercialPolicy } from "./commercial-policy-runtime.mts";

test("default commercial policy is non-chargeable and lists approval blockers", () => {
  assert.equal(PENDING_COMMERCIAL_POLICY.checkoutEnabled, false);
  assert.deepEqual(PENDING_COMMERCIAL_POLICY.prices, []);
  const blockers = commercialPolicyBlockers(PENDING_COMMERCIAL_POLICY);
  assert.ok(blockers.includes("checkout is disabled"));
  assert.equal(blockers.some((blocker) => blocker.includes("plan price")), false);
  assert.throws(() => assertCommercialPolicyReady(PENDING_COMMERCIAL_POLICY), /Billing checkout is blocked/);
});

test("renewal entitlement recovery requires current Finance approvals and a ready invoice path", () => {
  assert.deepEqual(renewalEntitlementRecoveryBlockers(PENDING_COMMERCIAL_POLICY, true), [
    "renewal policy approval is pending", "tax approval is pending", "invoice approval is pending",
  ]);
  assert.deepEqual(renewalEntitlementRecoveryBlockers(APPROVED_TEST_COMMERCIAL_POLICY, true), []);
  assert.deepEqual(renewalEntitlementRecoveryBlockers(APPROVED_TEST_COMMERCIAL_POLICY, false), [
    "approved invoice issuance path is not ready",
  ]);

  const revoked = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    tax: { ...APPROVED_TEST_COMMERCIAL_POLICY.tax, approved: false },
  };
  assert.ok(financeTaxInvoicePolicyBlockers(revoked).includes("tax approval is pending"));

  const missingReference = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    invoice: { ...APPROVED_TEST_COMMERCIAL_POLICY.invoice, decisionRef: null },
  };
  assert.ok(financeTaxInvoicePolicyBlockers(missingReference).includes("invoice approval is pending"));

  const unsupportedIssuer = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    invoice: { ...APPROVED_TEST_COMMERCIAL_POLICY.invoice, authoritativeDocument: "RAZORPAY" as const },
  };
  assert.ok(financeTaxInvoicePolicyBlockers(unsupportedIssuer).includes("invoice configuration is incomplete or unsupported"));
});

test("commercial policy parser rejects unsafe or malformed prices", () => {
  assert.throws(() => CommercialPolicySchema.parse({
    ...PENDING_COMMERCIAL_POLICY,
    prices: [{ planCode: "BASIC", interval: "MONTH", currency: "INR", amountMinor: -1, razorpayPlanId: "", approved: true, approvalRef: null }],
  }));
});

test("commercial policy parser rejects placeholder trial approval references", () => {
  const validTrialPolicy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    checkoutEnabled: false,
    prices: [],
    trial: {
      ...APPROVED_TEST_COMMERCIAL_POLICY.trial,
      approved: true,
      decisionRef: "synthetic-test-trial-approval",
      policyVersion: "BASIC_FREE_TRIAL_V1",
      enabled: true,
      durationDays: 30,
      perOrganizationLimit: 1,
      paymentMethodRequired: false,
      postExpiryBehavior: "SUSPEND" as const,
    },
    entitlementActivation: {
      approved: true,
      decisionRef: "synthetic-test-entitlement-approval",
      enabled: true,
    },
    trialCatalog: {
      approved: true,
      decisionRef: "synthetic-test-catalog-approval",
      enabled: true,
      code: "BASIC_FREE_TRIAL",
      version: 1,
      planCode: "BASIC" as const,
      decoupledFromPaidPricing: true,
      decouplingDecisionRef: "synthetic-test-decoupling-approval",
    },
  };

  assert.doesNotThrow(() => CommercialPolicySchema.parse(validTrialPolicy));
  for (const [section, field] of [
    ["trial", "decisionRef"],
    ["entitlementActivation", "decisionRef"],
    ["trialCatalog", "decisionRef"],
    ["trialCatalog", "decouplingDecisionRef"],
    ["trial", "policyVersion"],
    ["trialCatalog", "code"],
  ]) {
    const policy = structuredClone(validTrialPolicy);
    (policy[section as keyof typeof policy] as Record<string, unknown>)[field] = "REPLACE_WITH_APPROVAL_REF";
    assert.throws(() => CommercialPolicySchema.parse(policy), `${section}.${field} must reject a placeholder`);
  }
  for (const placeholder of [" PLACEHOLDER ", "example-reference", "TODO-123", "TBD", "<approved ref>"]) {
    assert.throws(() => CommercialPolicySchema.parse({
      ...validTrialPolicy,
      trial: { ...validTrialPolicy.trial, decisionRef: placeholder },
    }));
  }
});

test("trial cannot be enabled without approved, complete trial rules", () => {
  const draft = CommercialPolicySchema.parse({
    ...PENDING_COMMERCIAL_POLICY,
    trial: { ...PENDING_COMMERCIAL_POLICY.trial, enabled: true },
  });
  assert.ok(commercialPolicyBlockers(draft).includes("trial configuration is incomplete"));
});

test("complete test-only policy passes the approval gate", () => {
  assert.deepEqual(commercialPolicyBlockers(APPROVED_TEST_COMMERCIAL_POLICY), []);
  assert.doesNotThrow(() => assertCommercialPolicyReady(APPROVED_TEST_COMMERCIAL_POLICY));
});

test("deferred plan changes need no provider timing or proration policy", () => {
  const deferred = { ...APPROVED_TEST_COMMERCIAL_POLICY, planChanges: { ...APPROVED_TEST_COMMERCIAL_POLICY.planChanges, enabled: false, effectiveTiming: null, prorationTreatment: null } };
  assert.deepEqual(planChangePolicyBlockers(deferred), []);
});

test("cancellation can defer retention duration to a separate policy without inventing days", () => {
  const cancellation = { ...APPROVED_TEST_COMMERCIAL_POLICY.cancellation, retentionDays: null, retentionMode: "SEPARATE_POLICY" as const, retentionPolicyRef: null };
  assert.deepEqual(cancellationPolicyBlockers({ ...APPROVED_TEST_COMMERCIAL_POLICY, cancellation }), []);
  assert.deepEqual(cancellationPolicyBlockers({ ...APPROVED_TEST_COMMERCIAL_POLICY, cancellation: { ...cancellation, retentionMode: null } }), ["cancellation retention policy is incomplete"]);
});

test("subscription term is required and validated when a selected interval is checked at checkout", () => {
  const { subscriptionTerm: _term, ...missingTerm } = APPROVED_TEST_COMMERCIAL_POLICY;
  assert.throws(() => readCommercialPolicy({ BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(missingTerm) } as NodeJS.ProcessEnv));
  const missingMonth = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    subscriptionTerm: { ...APPROVED_TEST_COMMERCIAL_POLICY.subscriptionTerm, cycleCounts: { MONTH: null, YEAR: 1 } },
  };
  assert.equal(commercialPolicyBlockers(missingMonth).includes("approved recurring cycle count is missing for a priced interval"), false);
  assert.throws(() => CommercialPolicySchema.parse({
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    subscriptionTerm: { ...APPROVED_TEST_COMMERCIAL_POLICY.subscriptionTerm, cycleCounts: { MONTH: 12, YEAR: 101 } },
  }));
  assert.deepEqual(APPROVED_TEST_COMMERCIAL_POLICY.subscriptionTerm.cycleCounts, { MONTH: 1200, YEAR: 100 });
});

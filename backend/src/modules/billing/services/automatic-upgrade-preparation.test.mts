import assert from "node:assert/strict";
import test from "node:test";
import {
  assertUpgradeBuyerConsentMatches,
  assertUpgradeOperationTransition,
  DISABLED_AUTOMATIC_UPGRADE_EXECUTION,
  FailClosedUpgradePaymentEvidenceVerifier,
  getAutomaticUpgradeAvailability,
  UpgradeExecutionDisabledError,
  type AuthoritativeUpgradeQuote,
  type UpgradeBuyerConsent,
  type UpgradeOperationState,
} from "./automatic-upgrade-preparation.mts";

const actor = { organizationId: "org-a", userId: "buyer-a" };
const quote: AuthoritativeUpgradeQuote = {
  id: "quote-a", organizationId: "org-a", subscriptionId: "sub-a", sourcePaymentTransactionIds: ["payment-a"],
  sourcePlanCode: "BASIC", destinationPlanCode: "BUSINESS", interval: "MONTH", currency: "INR",
  payableMinor: 5_900_00, providerCollectionMethod: "SEPARATE_DIFFERENTIAL", policyVersion: "pending", catalogVersion: "pending",
  fingerprint: "f".repeat(64), expiresAt: new Date("2026-11-23T12:00:00Z"), authoritative: true, chargeable: true,
};
const consent: UpgradeBuyerConsent = {
  organizationId: "org-a", actorUserId: "buyer-a", quoteId: "quote-a", quoteFingerprint: "f".repeat(64),
  policyVersion: "pending", catalogVersion: "pending", currency: "INR", acceptedAmountMinor: 5_900_00,
  acceptedAt: new Date("2026-11-23T11:00:00Z"), quoteExpiresAt: quote.expiresAt,
  idempotencyKey: "buyer-upgrade-request-unique-1", consentVersion: "upgrade-consent-v1",
};

test("default upgrade execution gate is fail-closed and has no payment/provider/invoice capability", () => {
  assert.deepEqual(DISABLED_AUTOMATIC_UPGRADE_EXECUTION, {
    quoteApi: false, paymentEvidence: false, paymentCreation: false, providerMutation: false,
    entitlementActivation: false, invoiceIssuance: false,
  });
  assert.throws(() => { throw new UpgradeExecutionDisabledError(); }, /AUTOMATIC_UPGRADE_EXECUTION_DISABLED/);
  const availability = getAutomaticUpgradeAvailability();
  assert.equal(availability.enabled, false);
  assert.equal(availability.collectionMethod, null);
  assert.equal(availability.platformApprovalForStandardUpgrade, false);
  assert.equal(availability.eligibleTransitions.length, 3);
});

test("Buyer consent binds the immutable quote, tenant, actor, amount, versions and expiry", () => {
  assert.equal(assertUpgradeBuyerConsentMatches({ actor, quote, consent, now: new Date("2026-11-23T11:30:00Z") }), true);
  assert.throws(() => assertUpgradeBuyerConsentMatches({ actor: { ...actor, organizationId: "org-b" }, quote, consent, now: new Date("2026-11-23T11:30:00Z") }), /TENANT_MISMATCH/);
  assert.throws(() => assertUpgradeBuyerConsentMatches({ actor, quote, consent: { ...consent, acceptedAmountMinor: 1 }, now: new Date("2026-11-23T11:30:00Z") }), /CONSENT_QUOTE_MISMATCH/);
  assert.throws(() => assertUpgradeBuyerConsentMatches({ actor, quote, consent: { ...consent, quoteFingerprint: "0".repeat(64) }, now: new Date("2026-11-23T11:30:00Z") }), /CONSENT_QUOTE_MISMATCH/);
  assert.throws(() => assertUpgradeBuyerConsentMatches({ actor, quote, consent, now: new Date("2026-11-23T12:00:01Z") }), /QUOTE_EXPIRED/);
});

test("payment evidence verifier denies by default and requires exact operation binding", async () => {
  const verifier = new FailClosedUpgradePaymentEvidenceVerifier();
  const result = await verifier.verify({
    organizationId: "org-a", quoteId: quote.id, operationId: "operation-a", subscriptionId: quote.subscriptionId,
    paymentId: "pay-a", orderId: "order-a", amountMinor: quote.payableMinor, currency: "INR",
  });
  assert.equal(result, null);
});

test("upgrade operation state machine never retries an ambiguous provider dispatch", () => {
  const allowed: Array<[UpgradeOperationState, UpgradeOperationState]> = [
    ["INTENT_COMMITTED", "MUTATION_DISPATCHED"],
    ["MUTATION_DISPATCHED", "PROVIDER_CONFIRMED"],
    ["MUTATION_DISPATCHED", "RECONCILIATION_REQUIRED"],
    ["PROVIDER_CONFIRMED", "COMPLETED"],
  ];
  for (const [from, to] of allowed) assert.doesNotThrow(() => assertUpgradeOperationTransition(from, to));
  for (const [from, to] of [["RECONCILIATION_REQUIRED", "MUTATION_DISPATCHED"], ["COMPLETED", "MUTATION_DISPATCHED"], ["FAILED", "PROVIDER_CONFIRMED"]] as Array<[UpgradeOperationState, UpgradeOperationState]>) {
    assert.throws(() => assertUpgradeOperationTransition(from, to), /INVALID_UPGRADE_OPERATION_TRANSITION/);
  }
});

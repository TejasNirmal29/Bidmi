import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import {
  validatePlanChangeEvidence,
  validatePaymentEvidence,
  validateSubscriptionEvidence,
  type PlanChangeValidationInput,
} from "./plan-change-evidence-validator.mts";
import type { RazorpayPayment } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";

function createValidInput(overrides: Partial<PlanChangeValidationInput> = {}): PlanChangeValidationInput {
  const now = Date.now();
  return {
    organizationId: "org-1",
    subscriptionOrganizationId: "org-1",
    requestId: "req-1",
    requestStatus: "APPROVED",
    operationId: "op-1",
    operationStatus: "AUTHORIZATION_PENDING",
    operationExpiresAt: new Date(now + 15 * 60_000), // 15 mins in future
    subscriptionId: "sub-org-1",
    subscriptionStatus: "ACTIVE",
    razorpaySubscriptionId: "sub_rzp_123",
    toPlanPriceId: "price-dest",
    toPlanCode: "BUSINESS",
    toInterval: "MONTH",
    toAmountMinor: 100_000,
    toCurrency: "INR",
    toRazorpayPlanId: "plan_rzp_business",
    destinationPriceApproved: true,
    providerOrderId: "order_rzp_123",
    providerSubscriptionId: "sub_rzp_123",
    paymentId: "pay_rzp_123",
    source: "CHECKOUT_SIGNATURE",
    signature: "valid_signature",
    keySecret: "test_secret",
    ...overrides,
  };
}

function createValidPayment(overrides: Partial<RazorpayPayment> = {}): RazorpayPayment {
  return {
    id: "pay_rzp_123",
    status: "captured",
    amount: 100_000,
    currency: "INR",
    order_id: "order_rzp_123",
    captured: true,
    createdAt: new Date(),
    capturedAt: null, // Default documented Razorpay Payment entity does not have captured_at
    refund_status: null,
    amount_refunded: 0,
    ...overrides,
  };
}

function createValidSnapshot(overrides: Partial<RazorpaySubscriptionSnapshot> = {}): RazorpaySubscriptionSnapshot {
  return {
    subscriptionId: "sub_rzp_123",
    planId: "plan_rzp_business",
    status: "active",
    currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
    currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
    hasScheduledChanges: false,
    changeScheduledAt: null,
    ...overrides,
  };
}

test("evidence validator: documented Razorpay Payment entity with in-window capture succeeds", () => {
  const input = createValidInput();
  // Valid checkout signature: HMAC SHA256 of order_rzp_123 + "|" + pay_rzp_123
  const signature = crypto.createHmac("sha256", "test_secret").update("order_rzp_123|pay_rzp_123").digest("hex");
  input.signature = signature;

  const payment = createValidPayment(); // standard documented entity: status 'captured', createdAt now, capturedAt null
  const snapshot = createValidSnapshot();

  const outcome = validatePlanChangeEvidence(input, payment, snapshot);
  assert.equal(outcome.providerPayment.id, "pay_rzp_123");
  assert.equal(outcome.providerPayment.status, "captured");
});

test("evidence validator: timely capture with explicit capture timestamp succeeds", () => {
  const expiresAt = new Date(Date.now() + 600_000);
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() - 300_000),
    capturedAt: new Date(expiresAt.getTime() - 200_000), // captured 200s before expiry
  });
  const snapshot = createValidSnapshot();

  const outcome = validatePlanChangeEvidence(input, payment, snapshot);
  assert.ok(outcome);
});

test("evidence validator: late capture with explicit capture timestamp fails closed (409)", () => {
  const expiresAt = new Date(Date.now() - 60_000); // expired 1 minute ago
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() - 10_000), // created in window
    capturedAt: new Date(expiresAt.getTime() + 10_000), // captured 10s after expiry
  });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) => err.statusCode === 409 && /captured at.*after operation authorization expired/i.test(err.message)
  );
});

test("evidence validator: payment created after operation expiry fails closed (409)", () => {
  const expiresAt = new Date(Date.now() - 60_000);
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() + 5_000), // created 5s after expiry
  });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) => err.statusCode === 409 && /created at.*after operation authorization expired/i.test(err.message)
  );
});

test("evidence validator: unknown capture timing on expired AUTHORIZATION_PENDING operation fails closed (409)", () => {
  const expiresAt = new Date(Date.now() - 60_000); // expired
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    operationStatus: "AUTHORIZATION_PENDING",
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() - 10_000),
    capturedAt: null, // unknown capture timing from standard provider entity
  });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) =>
      err.statusCode === 409 &&
      /Payment capture timestamp is unavailable from provider and authorization window has expired/i.test(err.message)
  );
});

test("evidence validator: unknown capture timing on expired operation fails closed even if PROVIDER_UPDATE_PENDING without persisted provenance (409)", () => {
  const expiresAt = new Date(Date.now() - 60_000); // expired
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    operationStatus: "PROVIDER_UPDATE_PENDING", // workflow status alone MUST NOT prove timely capture
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() - 10_000),
    capturedAt: null,
  });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) =>
      err.statusCode === 409 &&
      /Payment capture timestamp is unavailable from provider and authorization window has expired/i.test(err.message)
  );
});

test("evidence validator: unknown capture timing on expired operation with durable in-window capture provenance succeeds", () => {
  const expiresAt = new Date(Date.now() - 60_000); // expired
  const input = createValidInput({
    operationExpiresAt: expiresAt,
    operationStatus: "PROVIDER_UPDATE_PENDING",
    captureProvenAt: new Date(expiresAt.getTime() - 10_000), // proven in-window during initial observation
    captureEvidenceSource: "IN_WINDOW_OBSERVATION",
    source: "RECONCILIATION",
  });
  const payment = createValidPayment({
    createdAt: new Date(expiresAt.getTime() - 20_000),
    capturedAt: null,
  });
  const snapshot = createValidSnapshot();

  const outcome = validatePlanChangeEvidence(input, payment, snapshot);
  assert.ok(outcome);
  assert.equal(outcome.captureEvidenceSource, "IN_WINDOW_OBSERVATION");
});

test("evidence validator: validatePaymentEvidence verifies payment independently before subscription mutation", () => {
  const input = createValidInput({ source: "RECONCILIATION" });
  const payment = createValidPayment();
  const outcome = validatePaymentEvidence(input, payment);
  assert.equal(outcome.providerPayment.id, "pay_rzp_123");
  assert.equal(outcome.timelyCaptureProven, true);
  assert.equal(outcome.captureEvidenceSource, "IN_WINDOW_OBSERVATION");
});

test("evidence validator: fails closed on missing or malformed operation expiry", () => {
  const input = createValidInput({ operationExpiresAt: null });
  const payment = createValidPayment();
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) => err.statusCode === 409 && /lacks a valid persisted expiry timestamp/i.test(err.message)
  );
});

test("evidence validator: fails closed on missing provider payment creation time", () => {
  const input = createValidInput();
  const payment = createValidPayment({ createdAt: null });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) => err.statusCode === 409 && /Provider payment creation timestamp is missing/i.test(err.message)
  );
});

test("evidence validator: timely capture with delayed confirmation (captured within window, confirmed after window expiry) succeeds", () => {
  const opExpiresAt = new Date(Date.now() - 120_000); // Operation authorization expired 2 minutes ago
  const input = createValidInput({
    operationExpiresAt: opExpiresAt,
    operationStatus: "AUTHORIZATION_PENDING",
    source: "CHECKOUT_SIGNATURE",
  });
  // Valid checkout signature: HMAC SHA256 of order_rzp_123 + "|" + pay_rzp_123
  const signature = crypto.createHmac("sha256", "test_secret").update("order_rzp_123|pay_rzp_123").digest("hex");
  input.signature = signature;

  const payment = createValidPayment({
    createdAt: new Date(opExpiresAt.getTime() - 60_000), // created 1 min before expiry
    capturedAt: new Date(opExpiresAt.getTime() - 10_000), // captured 10s before expiry (timely capture!)
  });
  const snapshot = createValidSnapshot();

  // Must succeed: capture occurred within authorization window, even though confirmation occurs post-expiry
  const outcome = validatePlanChangeEvidence(input, payment, snapshot);
  assert.equal(outcome.providerPayment.id, "pay_rzp_123");
  assert.equal(outcome.providerPayment.status, "captured");
});

test("evidence validator: zero-tolerance rejection on refunded or partially refunded payment", () => {
  const input = createValidInput();
  const signature = crypto.createHmac("sha256", "test_secret").update("order_rzp_123|pay_rzp_123").digest("hex");
  input.signature = signature;

  const refundedPayment = createValidPayment({
    refund_status: "full",
    amount_refunded: 100_000,
  });
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, refundedPayment, snapshot),
    (err: any) => err.statusCode === 409 && /refunded or reversed/i.test(err.message)
  );
});

test("evidence validator: stale isExpired=false snapshot MUST NOT manufacture timely capture provenance when evaluated after expiry", () => {
  const expiredAt = new Date(Date.now() - 60_000); // 60s in the past
  const input = createValidInput({
    operationExpiresAt: expiredAt,
    isExpired: false, // STALE snapshot from pre-fetch SQL read!
    source: "RECONCILIATION",
    signature: undefined,
  });

  const payment = createValidPayment({
    createdAt: new Date(expiredAt.getTime() - 120_000), // created 2 min before expiry
    capturedAt: null, // No explicit capture timestamp from Razorpay
  });

  // Stale pre-fetch isExpired=false MUST NOT override current evaluation time!
  // Evaluation time is after expiredAt, so this must fail closed with 409!
  assert.throws(
    () => validatePaymentEvidence(input, payment),
    (err: any) =>
      err.statusCode === 409 &&
      /cannot verify timely capture/i.test(err.message)
  );
});

test("evidence validator: checkout signature failure rejects with 400", () => {
  const input = createValidInput({
    source: "CHECKOUT_SIGNATURE",
    signature: "invalid_tampered_signature_hex",
  });
  const payment = createValidPayment();
  const snapshot = createValidSnapshot();

  assert.throws(
    () => validatePlanChangeEvidence(input, payment, snapshot),
    (err: any) => err.statusCode === 400 && /Payment signature verification failed/i.test(err.message)
  );
});

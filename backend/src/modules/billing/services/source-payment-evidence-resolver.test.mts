import test from "node:test";
import assert from "node:assert/strict";
import {
  SourcePaymentEvidenceResolver,
  type SourcePaymentEvidenceQueryPort,
  type SourcePaymentEvidenceRow,
} from "./source-payment-evidence-resolver.mts";

function baseRow(overrides: Partial<SourcePaymentEvidenceRow> = {}): SourcePaymentEvidenceRow {
  return {
    paymentTransactionId: "pay_tx_1",
    organizationId: "org_1",
    subscriptionId: "sub_1",
    razorpayPaymentId: "pay_rzp_1",
    amountMinor: 1180000,
    currency: "INR",
    status: "SUCCEEDED",
    providerCreatedAt: new Date("2026-11-01T00:00:00Z"),
    providerCapturedAt: new Date("2026-11-02T00:00:00Z"),
    providerPayload: {
      id: "pay_rzp_1",
      status: "captured",
      amount: 1180000,
      currency: "INR",
      method: "card",
      subscription_id: "sub_rzp_1",
      subscription_plan_id: "plan_rzp_1",
      captured_at: "2026-11-02T00:00:00.000Z",
      amount_refunded: 0,
      dispute_status: "NONE",
      subscription_current_start: "2026-11-01T00:00:00.000Z",
      subscription_current_end: "2026-12-01T00:00:00.000Z",
    },
    razorpaySubscriptionId: "sub_rzp_1",
    razorpayPlanId: "plan_rzp_1",
    currentPeriodStart: new Date("2026-11-01T00:00:00Z"),
    currentPeriodEnd: new Date("2026-12-01T00:00:00Z"),
    alreadyReservedOrConsumed: false,
    ...overrides,
  };
}

function makeResolver(row: SourcePaymentEvidenceRow | null): SourcePaymentEvidenceResolver {
  const port: SourcePaymentEvidenceQueryPort = {
    async findLatestCapturedSubscriptionPayment() {
      return row;
    },
  };
  return new SourcePaymentEvidenceResolver(port);
}

test("resolves valid captured card payment with actual paid amount", async () => {
  const resolver = makeResolver(baseRow());
  const evidence = await resolver.verify({
    actor: { organizationId: "org_1", userId: "user_1" },
    quoteId: "quote_1",
    paymentTransactionId: "pay_tx_1",
  });
  assert.ok(evidence);
  assert.equal(evidence.eligibleAmountMinor, 1180000);
  assert.equal(evidence.refundStatus, "NONE");
  assert.equal(evidence.disputeStatus, "NONE");
  assert.equal(evidence.evidenceSnapshot.refundsDeductedExactlyOnce, true);
  assert.equal(evidence.evidenceSnapshot.discountsDeductedSeparately, false);
});

test("accepts captured UPI and eMandate-origin payments as credit evidence for a fresh replacement mandate", async () => {
  for (const method of ["upi", "netbanking"]) {
    const row = baseRow({ providerPayload: { ...baseRow().providerPayload!, method } });
    const evidence = await makeResolver(row).verify({
      actor: { organizationId: "org_1", userId: "user_1" },
      quoteId: "quote_1",
      paymentTransactionId: "pay_tx_1",
    });
    assert.ok(evidence, `${method} should be eligible as source credit when exact payment provenance verifies`);
    assert.equal(evidence.evidenceSnapshot.sourcePaymentMethodEligibility, "KNOWN_RECURRING_METHOD_FRESH_DESTINATION_MANDATE_REQUIRED");
  }
});

test("deducts partial refund from eligible paid amount", async () => {
  const resolver = makeResolver(
    baseRow({
      providerPayload: {
        id: "pay_rzp_1",
        status: "captured",
        amount: 1180000,
        currency: "INR",
        method: "card",
        subscription_id: "sub_rzp_1",
        subscription_plan_id: "plan_rzp_1",
        captured_at: "2026-11-02T00:00:00.000Z",
        amount_refunded: 180000,
        dispute_status: "NONE",
        subscription_current_start: "2026-11-01T00:00:00.000Z",
        subscription_current_end: "2026-12-01T00:00:00.000Z",
      },
    }),
  );
  const evidence = await resolver.verify({
    actor: { organizationId: "org_1", userId: "user_1" },
    quoteId: "quote_1",
    paymentTransactionId: "pay_tx_1",
  });
  assert.ok(evidence);
  assert.equal(evidence.eligibleAmountMinor, 1000000);
  assert.equal(evidence.refundStatus, "PARTIAL");
});

test("fails closed when provider capture time is absent, invalid, or outside the authoritative paid period", async () => {
  for (const providerCapturedAt of [null, new Date(Number.NaN), new Date("2026-12-01T00:00:00Z")]) {
    const evidence = await makeResolver(baseRow({ providerCapturedAt })).verify({
      actor: { organizationId: "org_1", userId: "user_1" }, quoteId: "quote_1", paymentTransactionId: "pay_tx_1",
    });
    assert.equal(evidence, null);
  }
});

test("rejects already reserved/consumed credit, unknown methods, open disputes, and cross-tenant rows", async () => {
  const cases: Array<Partial<SourcePaymentEvidenceRow>> = [
    { alreadyReservedOrConsumed: true },
    { organizationId: "org_other" },
    { providerPayload: { ...baseRow().providerPayload!, method: "wallet" } },
    { providerPayload: { status: "captured", method: "card", subscription_id: "sub_rzp_1", captured_at: "2026-11-02T00:00:00.000Z", amount_refunded: 0, dispute_status: "OPEN" } },
    { providerPayload: { status: "captured", method: "card", subscription_id: "sub_rzp_1", captured_at: "2026-11-02T00:00:00.000Z", amount_refunded: 1180000, dispute_status: "NONE" } },
    { providerPayload: { status: "captured", method: "card", subscription_id: "other_sub", captured_at: "2026-11-02T00:00:00.000Z", amount_refunded: 0, dispute_status: "NONE" } },
    { providerPayload: { status: "captured", method: "card", subscription_id: "sub_rzp_1", captured_at: "2026-11-02T00:00:00.000Z", amount_refunded: 0 } },
    { providerPayload: { status: "captured", method: "card", subscription_id: "sub_rzp_1", amount_refunded: 0, dispute_status: "NONE" } },
    { currentPeriodEnd: new Date("2026-10-01T00:00:00Z") },
  ];

  for (const override of cases) {
    const resolver = makeResolver(baseRow(override));
    const evidence = await resolver.verify({
      actor: { organizationId: "org_1", userId: "user_1" },
      quoteId: "quote_1",
      paymentTransactionId: "pay_tx_1",
    });
    assert.equal(evidence, null);
  }
});

test("rejects provider payment identity, amount, currency, refund and dispute ambiguity", async () => {
  const valid = baseRow().providerPayload!;
  const cases: Array<Record<string, unknown>> = [
    { ...valid, id: "pay_other" },
    { ...valid, amount: 1180001 },
    { ...valid, currency: "USD" },
    { ...valid, subscription_current_end: "2027-01-01T00:00:00.000Z" },
    { ...valid, refund_status: "unknown" },
    { ...valid, amount_refunded: 0, refund_status: "pending" },
    { ...valid, amount_refunded: 0, refund_status: "partial" },
    { ...valid, amount_refunded: 0, refund_status: "full" },
    { ...valid, dispute_status: "PENDING_REVIEW" },
  ];
  for (const providerPayload of cases) {
    const evidence = await makeResolver(baseRow({ providerPayload })).verify({
      actor: { organizationId: "org_1", userId: "user_1" }, quoteId: "quote_1", paymentTransactionId: "pay_tx_1",
    });
    assert.equal(evidence, null);
  }
});

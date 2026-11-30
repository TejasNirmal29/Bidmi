import assert from "node:assert/strict";
import test from "node:test";
import {
  DISABLED_UPGRADE_LEDGER_GATES,
  UpgradeLedgerDisabledError,
  UpgradeQuoteLedgerService,
  type AuthenticatedBillingActor,
  type DemonstrationQuoteInput,
  type UpgradeLedgerGates,
  type UpgradeQuoteLedgerRepository,
  type VerifiedSourcePaymentEvidence,
} from "./upgrade-quote-ledger.service.mts";

const allEnabledForUnitTest: UpgradeLedgerGates = {
  demonstrationQuotePersistence: true, verifiedPaymentAttribution: true, creditReservation: true,
  authoritativeQuote: false, paymentCreation: false, providerMutation: false, invoiceIssuance: false,
};
const actor: AuthenticatedBillingActor = { userId: "buyer-1", organizationId: "org-1" };
const quoteInput: DemonstrationQuoteInput = {
  syntheticFixtureId: "synthetic-basic-business-month", subscriptionId: "sub-local-1",
  sourcePlanPriceId: "price-basic-month", destinationPlanPriceId: "price-business-month",
  quoteIdempotencyKey: "quote-k1", quoteInstant: new Date("2026-11-16T00:00:00.000Z"),
  expiresAt: new Date("2026-11-17T00:00:00.000Z"), catalogVersion: "synthetic-v1",
  sourcePeriodStart: new Date("2026-11-01T00:00:00.000Z"), sourcePeriodEnd: new Date("2026-12-01T00:00:00.000Z"),
  eligibleSourcePaidMinor: 1_180_000, destinationPeriodPriceMinor: 2_360_000,
};

class MemoryRepo implements UpgradeQuoteLedgerRepository {
  quotes = new Map<string, { id: string; organizationId: string; result: { id: string; status: "DEMONSTRATION"; authoritative: false; chargeable: false } }>();
  attributions = new Map<string, { organizationId: string; quoteId: string; evidence: VerifiedSourcePaymentEvidence }>();
  reservations = new Map<string, { id: string; organizationId: string; quoteId: string; attributionId: string; amountMinor: number; status: "RESERVED" | "CONSUMED" | "RELEASED"; idempotencyKey: string }>();
  async createDemonstrationQuote(input: Parameters<UpgradeQuoteLedgerRepository["createDemonstrationQuote"]>[0]) {
    const prior = this.quotes.get(`${input.actor.organizationId}:${input.quote.quoteIdempotencyKey}`);
    if (prior) {
      if (prior.organizationId !== input.actor.organizationId) throw new Error("TENANT_MISMATCH");
      return prior.result;
    }
    if (input.actor.organizationId !== "org-1" || input.quote.subscriptionId !== "sub-local-1") throw new Error("TENANT_SCOPED_DEMONSTRATION_QUOTE_NOT_CREATED");
    const result = { id: input.id, status: "DEMONSTRATION" as const, authoritative: false as const, chargeable: false as const };
    this.quotes.set(`${input.actor.organizationId}:${input.quote.quoteIdempotencyKey}`, { id: input.id, organizationId: input.actor.organizationId, result });
    return result;
  }
  async insertVerifiedAttribution(input: Parameters<UpgradeQuoteLedgerRepository["insertVerifiedAttribution"]>[0]) {
    if (input.actor.organizationId !== input.evidence.organizationId || !this.quotes.has(`${input.actor.organizationId}:quote-k1`)) throw new Error("TENANT_MISMATCH");
    if ([...this.attributions.values()].some((row) => row.evidence.paymentTransactionId === input.evidence.paymentTransactionId)) throw new Error("PAYMENT_ALREADY_ATTRIBUTED");
    this.attributions.set(input.id, { organizationId: input.actor.organizationId, quoteId: input.quoteId, evidence: input.evidence });
  }
  async reserveCredit(input: Parameters<UpgradeQuoteLedgerRepository["reserveCredit"]>[0]) {
    const prior = [...this.reservations.values()].find((row) => row.organizationId === input.actor.organizationId && row.idempotencyKey === input.idempotencyKey);
    if (prior) {
      if (prior.quoteId !== input.quoteId || prior.attributionId !== input.attributionId || prior.amountMinor !== input.amountMinor) throw new Error("CREDIT_IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_INPUT");
      return { id: prior.id, status: prior.status };
    }
    const attribution = this.attributions.get(input.attributionId);
    if (!attribution || attribution.organizationId !== input.actor.organizationId || attribution.quoteId !== input.quoteId || attribution.evidence.currency !== input.currency || input.amountMinor > attribution.evidence.eligibleAmountMinor) throw new Error("CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH");
    if ([...this.reservations.values()].some((row) => row.attributionId === input.attributionId && ["RESERVED", "CONSUMED"].includes(row.status))) throw new Error("CREDIT_ALREADY_RESERVED_OR_CONSUMED");
    this.reservations.set(input.id, { id: input.id, organizationId: input.actor.organizationId, quoteId: input.quoteId, attributionId: input.attributionId, amountMinor: input.amountMinor, status: "RESERVED", idempotencyKey: input.idempotencyKey });
    return { id: input.id, status: "RESERVED" as const };
  }
  async transitionReservation(input: Parameters<UpgradeQuoteLedgerRepository["transitionReservation"]>[0]) {
    const row = this.reservations.get(input.reservationId);
    if (!row || row.organizationId !== input.actor.organizationId || row.status !== "RESERVED") return false;
    row.status = input.to;
    return true;
  }
}

const makeEvidence = (overrides: Partial<VerifiedSourcePaymentEvidence> = {}): VerifiedSourcePaymentEvidence => ({
  provider: "RAZORPAY", organizationId: "org-1", subscriptionId: "sub-local-1", paymentTransactionId: "pay-local-1",
  paymentStatus: "CAPTURED", refundStatus: "NONE", disputeStatus: "NONE",
  eligibleAmountMinor: 1_180_000, currency: "INR", capturedAt: new Date("2026-11-01T00:00:00Z"),
  evidenceSource: "SYNTHETIC_TEST_VERIFIER", evidenceSnapshot: { synthetic: true }, ...overrides,
});

test("default production-facing gates deny quote persistence, payment attribution and credit reservations", async () => {
  const repo = new MemoryRepo();
  const service = new UpgradeQuoteLedgerService(repo, { async verify() { return makeEvidence(); } });
  await assert.rejects(service.createDemonstrationQuote(actor, quoteInput), UpgradeLedgerDisabledError);
  await assert.rejects(service.attributeVerifiedPayment(actor, "q", "p"), UpgradeLedgerDisabledError);
  await assert.rejects(service.reserveCredit(actor, { quoteId: "q", attributionId: "a", amountMinor: 10, currency: "INR", idempotencyKey: "r" }), UpgradeLedgerDisabledError);
  assert.equal(repo.quotes.size, 0);
  assert.deepEqual(Object.values(DISABLED_UPGRADE_LEDGER_GATES), Array(7).fill(false));
});

test("demo quotes are tenant scoped, idempotent and expire before calculation/persistence", async () => {
  const repo = new MemoryRepo();
  const service = new UpgradeQuoteLedgerService(repo, { async verify() { return null; } }, allEnabledForUnitTest, () => new Date("2026-11-16T01:00:00Z"));
  const first = await service.createDemonstrationQuote(actor, quoteInput);
  const replay = await service.createDemonstrationQuote(actor, quoteInput);
  assert.equal(first.status, "DEMONSTRATION");
  assert.equal(first.authoritative, false);
  assert.equal(first.chargeable, false);
  assert.equal(first.customerVisible, false);
  assert.equal(first.calculation.proposedPayableMinor, 590_000);
  assert.equal(replay.id, first.id);
  await assert.rejects(service.createDemonstrationQuote({ ...actor, organizationId: "org-other" }, quoteInput), /TENANT_SCOPED_DEMONSTRATION_QUOTE_NOT_CREATED/);
  await assert.rejects(service.createDemonstrationQuote(actor, { ...quoteInput, expiresAt: new Date("2026-11-16T00:30:00Z") }), /QUOTE_TIME_WINDOW_INVALID/);
  await assert.rejects(service.createDemonstrationQuote(actor, { ...quoteInput, quoteInstant: new Date("2026-11-18T00:00:00Z") }), /QUOTE_TIME_WINDOW_INVALID/);
});

test("source payment refunds, disputes and cross-tenant verifier results cannot be attributed", async () => {
  const repo = new MemoryRepo();
  const excludedEvidence = [
    null,
    makeEvidence({ refundStatus: "PARTIAL" }),
    makeEvidence({ refundStatus: "FULL" }),
    makeEvidence({ disputeStatus: "OPEN" }),
    makeEvidence({ organizationId: "org-other" }),
  ];
  for (const evidence of excludedEvidence) {
    const service = new UpgradeQuoteLedgerService(repo, { async verify() { return evidence; } }, allEnabledForUnitTest);
    await assert.rejects(service.attributeVerifiedPayment(actor, "quote-not-present", "pay-local-1"), /SOURCE_PAYMENT_EVIDENCE_REJECTED/);
  }
  assert.equal(repo.attributions.size, 0);
});

test("credit reservation is idempotent, tenant scoped and single-use under concurrent requests", async () => {
  const repo = new MemoryRepo();
  const service = new UpgradeQuoteLedgerService(repo, { async verify() { return makeEvidence(); } }, allEnabledForUnitTest, () => new Date("2026-11-16T01:00:00Z"));
  const quote = await service.createDemonstrationQuote(actor, quoteInput);
  await service.attributeVerifiedPayment(actor, quote.id, "pay-local-1");
  const attributionId = [...repo.attributions.keys()][0]!;
  const reservation = { quoteId: quote.id, attributionId, amountMinor: 590_000, currency: "INR", idempotencyKey: "credit-once" };
  const results = await Promise.allSettled([
    service.reserveCredit(actor, reservation),
    service.reserveCredit(actor, { ...reservation, idempotencyKey: "credit-race-other-key" }),
  ]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  const replay = await service.reserveCredit(actor, reservation);
  assert.equal(replay.status, "RESERVED");
  await assert.rejects(service.reserveCredit({ ...actor, organizationId: "org-other" }, { ...reservation, idempotencyKey: "other-org" }), /CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH/);
  await assert.rejects(service.reserveCredit(actor, { ...reservation, amountMinor: 600_000, idempotencyKey: "too-much" }), /CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH|CREDIT_ALREADY_RESERVED_OR_CONSUMED/);
  assert.equal(await service.finalizeReservation(actor, replay.id, "CONSUMED"), true);
  assert.equal(await service.finalizeReservation(actor, replay.id, "RELEASED"), false);
  await assert.rejects(service.reserveCredit(actor, { ...reservation, idempotencyKey: "second-credit" }), /CREDIT_ALREADY_RESERVED_OR_CONSUMED/);
});

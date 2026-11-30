import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateProvisionalUpgradeQuote,
  PROVISIONAL_UPGRADE_QUOTE_POLICY,
} from "./provisional-upgrade-quote.mts";

const dayMs = 24 * 60 * 60 * 1000;

test("provisional same-interval example calculates half unused value and positive difference in paise", () => {
  const quote = calculateProvisionalUpgradeQuote({
    sourcePaidAmountMinor: 1_180_000,
    destinationPeriodAmountMinor: 2_360_000,
    providerPeriodStart: "2026-11-01T00:00:00.000Z",
    providerPeriodEnd: "2026-12-01T00:00:00.000Z",
    quotedAt: "2026-11-16T00:00:00.000Z",
  });

  assert.equal(quote.policy, PROVISIONAL_UPGRADE_QUOTE_POLICY);
  assert.equal(quote.sourceUnusedValueMinor, 590_000);
  assert.equal(quote.destinationRemainderValueMinor, 1_180_000);
  assert.equal(quote.positiveDifferenceMinor, 590_000);
});

test("uses the exact 31-day provider period rather than assuming a 30-day month", () => {
  const quote = calculateProvisionalUpgradeQuote({
    sourcePaidAmountMinor: 3_100,
    destinationPeriodAmountMinor: 6_200,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-02-01T00:00:00.000Z",
    quotedAt: "2026-01-16T12:00:00.000Z",
  });

  assert.equal(quote.periodDurationMs, 31 * dayMs);
  assert.equal(quote.remainingDurationMs, 15.5 * dayMs);
  assert.equal(quote.sourceUnusedValueMinor, 1_550);
  assert.equal(quote.destinationRemainderValueMinor, 3_100);
  assert.equal(quote.positiveDifferenceMinor, 1_550);
});

test("uses actual leap-year annual duration supplied by the provider", () => {
  const quote = calculateProvisionalUpgradeQuote({
    sourcePaidAmountMinor: 1_000_000,
    destinationPeriodAmountMinor: 2_000_000,
    providerPeriodStart: "2024-01-01T00:00:00.000Z",
    providerPeriodEnd: "2025-01-01T00:00:00.000Z",
    quotedAt: "2024-07-02T00:00:00.000Z",
  });

  assert.equal(quote.periodDurationMs, 366 * dayMs);
  assert.equal(quote.remainingDurationMs, 183 * dayMs);
  assert.equal(quote.sourceUnusedValueMinor, 500_000);
  assert.equal(quote.destinationRemainderValueMinor, 1_000_000);
  assert.equal(quote.positiveDifferenceMinor, 500_000);
});

test("rounds half a paise upward and does not turn excess source value into a negative charge", () => {
  const quote = calculateProvisionalUpgradeQuote({
    sourcePaidAmountMinor: 3,
    destinationPeriodAmountMinor: 1,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-01-03T00:00:00.000Z",
    quotedAt: "2026-01-02T00:00:00.000Z",
  });

  assert.equal(quote.sourceUnusedValueMinor, 2);
  assert.equal(quote.destinationRemainderValueMinor, 1);
  assert.equal(quote.rawDifferenceMinor, -1);
  assert.equal(quote.positiveDifferenceMinor, 0);
  assert.equal(quote.excessSourceValueMinor, 1);
});

test("marks quote as non-authoritative and unable to authorize a charge or invoice", () => {
  const quote = calculateProvisionalUpgradeQuote({
    sourcePaidAmountMinor: 100,
    destinationPeriodAmountMinor: 200,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-02-01T00:00:00.000Z",
    quotedAt: "2026-01-16T12:00:00.000Z",
  });

  assert.equal(quote.previewOnly, true);
  assert.equal(quote.authoritative, false);
  assert.equal(quote.chargeable, false);
  assert.equal(quote.paymentCreationAllowed, false);
  assert.equal(quote.invoiceIssuable, false);
  assert.equal(quote.evidenceValidated, false);
  assert.equal(quote.currencyBasis, "UNRESOLVED");
  assert.equal(quote.taxBasis, "UNRESOLVED");
});

test("rejects unsafe paise values, invalid periods and quote instants outside the active interval", () => {
  const base = {
    sourcePaidAmountMinor: 100,
    destinationPeriodAmountMinor: 200,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-02-01T00:00:00.000Z",
    quotedAt: "2026-01-16T12:00:00.000Z",
  };
  assert.throws(() => calculateProvisionalUpgradeQuote({ ...base, sourcePaidAmountMinor: 1.25 }), /safe integer/);
  assert.throws(() => calculateProvisionalUpgradeQuote({ ...base, sourcePaidAmountMinor: -1 }), /non-negative/);
  assert.throws(() => calculateProvisionalUpgradeQuote({ ...base, providerPeriodEnd: "2026-01-01T00:00:00.000Z" }), /after/);
  assert.throws(() => calculateProvisionalUpgradeQuote({ ...base, quotedAt: "2026-02-01T00:00:00.000Z" }), /inside/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { calculateProposedUpgradeProration, PROPOSED_UPGRADE_PRORATION_POLICY, PROPOSED_UPGRADE_PRORATION_POLICY_VERSION } from "./upgrade-proration-engine.mts";

const prices = {
  BASIC: { MONTH: 1_180_000, YEAR: 14_160_000 },
  BUSINESS: { MONTH: 2_360_000, YEAR: 28_320_000 },
  ENTERPRISE: { MONTH: 3_540_000, YEAR: 42_480_000 },
} as const;
const transitions = [["BASIC", "BUSINESS"], ["BASIC", "ENTERPRISE"], ["BUSINESS", "ENTERPRISE"]] as const;
const intervals = ["MONTH", "YEAR"] as const;

for (const interval of intervals) {
  for (const [source, destination] of transitions) {
    test(`proposed engine ${source} to ${destination} ${interval} at half period uses integer paise`, () => {
      const result = calculateProposedUpgradeProration({
        eligibleSourcePaidMinor: prices[source][interval],
        destinationPeriodPriceMinor: prices[destination][interval],
        providerPeriodStart: interval === "MONTH" ? "2026-01-01T00:00:00.000Z" : "2024-01-01T00:00:00.000Z",
        providerPeriodEnd: interval === "MONTH" ? "2026-02-01T00:00:00.000Z" : "2025-01-01T00:00:00.000Z",
        quoteInstant: interval === "MONTH" ? "2026-01-16T12:00:00.000Z" : "2024-07-02T00:00:00.000Z",
      });
      assert.equal(result.unusedSourceMinor, prices[source][interval] / 2);
      assert.equal(result.destinationRemainderMinor, prices[destination][interval] / 2);
      assert.equal(result.proposedPayableMinor, (prices[destination][interval] - prices[source][interval]) / 2);
      assert.equal(result.authoritative, false);
      assert.equal(result.chargeable, false);
      assert.equal(result.taxBreakdown, null);
      assert.equal(result.invoiceIssuable, false);
      assert.equal(result.policy.approvalStatus, "PROPOSED_NOT_APPROVED");
    });
  }
}

test("uses exact provider timestamps for unequal month duration and half-up paise rounding", () => {
  const result = calculateProposedUpgradeProration({
    eligibleSourcePaidMinor: 3,
    destinationPeriodPriceMinor: 1,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-02-01T00:00:00.000Z",
    quoteInstant: "2026-01-16T12:00:00.000Z",
  });
  assert.equal(result.periodDurationMs, 31 * 24 * 60 * 60 * 1000);
  assert.equal(result.unusedSourceMinor, 2);
  assert.equal(result.destinationRemainderMinor, 1);
  assert.equal(result.proposedPayableMinor, 0);
  assert.equal(result.excessSourceValueMinor, 1);
});

test("accepts only the exact versioned provisional policy and rejects invalid or stale periods", () => {
  const input = {
    eligibleSourcePaidMinor: 100,
    destinationPeriodPriceMinor: 200,
    providerPeriodStart: "2026-01-01T00:00:00.000Z",
    providerPeriodEnd: "2026-02-01T00:00:00.000Z",
    quoteInstant: "2026-01-16T00:00:00.000Z",
  };
  assert.equal(PROPOSED_UPGRADE_PRORATION_POLICY.version, PROPOSED_UPGRADE_PRORATION_POLICY_VERSION);
  assert.throws(() => calculateProposedUpgradeProration(input, { ...PROPOSED_UPGRADE_PRORATION_POLICY, approvalStatus: "APPROVED" } as never), /only the explicitly non-approved/);
  assert.throws(() => calculateProposedUpgradeProration({ ...input, quoteInstant: "2026-02-01T00:00:00.000Z" }), /inside the paid period/);
  assert.throws(() => calculateProposedUpgradeProration({ ...input, eligibleSourcePaidMinor: 1.5 }), /integer paise/);
});

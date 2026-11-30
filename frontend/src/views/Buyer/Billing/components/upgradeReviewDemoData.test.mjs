import assert from "node:assert/strict";
import test from "node:test";
import { getSyntheticUpgradeReview } from "./upgradeReviewDemoData.mjs";

const expected = [
  ["BASIC", "BUSINESS", "MONTH", 590_000],
  ["BASIC", "ENTERPRISE", "MONTH", 1_180_000],
  ["BUSINESS", "ENTERPRISE", "MONTH", 590_000],
  ["BASIC", "BUSINESS", "YEAR", 7_080_000],
  ["BASIC", "ENTERPRISE", "YEAR", 14_160_000],
  ["BUSINESS", "ENTERPRISE", "YEAR", 7_080_000],
];

for (const [source, destination, interval, payable] of expected) {
  test(`Buyer demonstration fixture ${source} to ${destination} ${interval} is isolated and non-chargeable`, () => {
    const review = getSyntheticUpgradeReview(source, destination, interval);
    assert.equal(review.proposedPayableMinor, payable);
    assert.equal(review.synthetic, true);
    assert.equal(review.authoritative, false);
    assert.equal(review.chargeable, false);
    assert.equal(review.taxBreakdown, null);
    assert.equal(review.nextRenewal, null);
  });
}

test("demo fixture rejects cross-interval and non-upgrade selections", () => {
  assert.equal(getSyntheticUpgradeReview("BASIC", "BUSINESS", "QUARTER"), null);
  assert.equal(getSyntheticUpgradeReview("ENTERPRISE", "BUSINESS", "MONTH"), null);
});

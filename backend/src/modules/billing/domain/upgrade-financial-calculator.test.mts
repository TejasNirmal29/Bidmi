import test from "node:test";
import assert from "node:assert/strict";
import { calculateProvisionalUpgradeFinancials } from "./upgrade-financial-calculator.mts";

test("calculates half-period Basic Monthly to Business Monthly with tax-inclusive 18% GST", () => {
  const result = calculateProvisionalUpgradeFinancials({
    actualSourcePaidMinor: 1_180_000, // ₹11,800
    destinationPeriodPriceMinor: 2_360_000, // ₹23,600
    providerPeriodStart: "2026-11-01T00:00:00Z",
    providerPeriodEnd: "2026-12-01T00:00:00Z",
    quoteInstant: "2026-11-16T00:00:00Z",
    taxTreatment: "TAX_INCLUSIVE_18_GST",
    interval: "MONTH",
  });

  assert.equal(result.approvalStatus, "PROPOSED_NOT_APPROVED");
  assert.equal(result.authoritative, false);
  assert.equal(result.chargeable, false);
  assert.equal(result.unusedSourceCreditMinor, 590_000);
  assert.equal(result.destinationRemainderMinor, 1_180_000);
  assert.equal(result.payableMinor, 590_000);
  assert.equal(result.taxableValueMinor, 500_000);
  assert.equal(result.gstAmountMinor, 90_000);
  assert.equal(result.totalWithGstMinor, 590_000);
  assert.equal(result.providerLimitAssessment, "UNVERIFIED_ACCOUNT_AND_PAYMENT_METHOD_SPECIFIC");
});

test("handles previous refunds, discounts, and zero/negative payable amounts safely", () => {
  const result = calculateProvisionalUpgradeFinancials({
    actualSourcePaidMinor: 1_180_000,
    previousRefundsMinor: 100_000,
    appliedDiscountMinor: 80_000,
    destinationPeriodPriceMinor: 900_000, // lower than eligible 1,000,000
    providerPeriodStart: "2026-11-01T00:00:00Z",
    providerPeriodEnd: "2026-12-01T00:00:00Z",
    quoteInstant: "2026-11-16T00:00:00Z",
    taxTreatment: "TAX_EXCLUSIVE_18_GST",
    interval: "MONTH",
  });

  assert.equal(result.eligibleSourcePaidMinor, 1_000_000);
  assert.equal(result.unusedSourceCreditMinor, 500_000);
  assert.equal(result.destinationRemainderMinor, 450_000);
  assert.equal(result.netUpgradeDifferenceMinor, -50_000);
  assert.equal(result.payableMinor, 0);
  assert.equal(result.excessSourceCreditMinor, 50_000);
  assert.equal(result.totalWithGstMinor, 0);
});

test("keeps Business Annual and Enterprise Annual provider limits unverified rather than hardcoded", () => {
  const businessAnnual = calculateProvisionalUpgradeFinancials({
    actualSourcePaidMinor: 14_160_000, // ₹141,600
    destinationPeriodPriceMinor: 28_320_000, // ₹283,200
    providerPeriodStart: "2026-01-01T00:00:00Z",
    providerPeriodEnd: "2027-01-01T00:00:00Z",
    quoteInstant: "2026-07-02T00:00:00Z",
    interval: "YEAR",
  });
  assert.equal(businessAnnual.providerLimitAssessment, "UNVERIFIED_ACCOUNT_AND_PAYMENT_METHOD_SPECIFIC");

  const enterpriseAnnual = calculateProvisionalUpgradeFinancials({
    actualSourcePaidMinor: 28_320_000,
    destinationPeriodPriceMinor: 42_480_000, // ₹424,800
    providerPeriodStart: "2026-01-01T00:00:00Z",
    providerPeriodEnd: "2027-01-01T00:00:00Z",
    quoteInstant: "2026-07-02T00:00:00Z",
    interval: "YEAR",
  });
  assert.equal(enterpriseAnnual.providerLimitAssessment, "UNVERIFIED_ACCOUNT_AND_PAYMENT_METHOD_SPECIFIC");
});

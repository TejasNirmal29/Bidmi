import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigureSubscriptionDto, PlatformSaveOffersDto } from "./validation.mts";

const validOffer = (unitPrice: string | number) => ({
  expectedUpdatedAt: "2026-11-03T00:00:00.000Z",
  items: [{
    itemId: "00000000-0000-4000-8000-000000000001",
    productDetails: "Synthetic item",
    offers: [{ tier: "L1", unitPrice, vendorId: "00000000-0000-4000-8000-000000000002", gstInclusive: true }],
  }],
});

test("Procurement Unit Price accepts INR values at two decimal places and the supported maximum", () => {
  for (const value of ["0.01", "1.23", "9999999999999.99"]) {
    assert.equal(PlatformSaveOffersDto.safeParse(validOffer(value)).success, true, value);
  }
});

test("Procurement Unit Price rejects zero, negative, excess precision, malformed and over-limit values", () => {
  for (const value of ["0", "-1", "1.234", "10000000000000.00", "1e2", "NaN"]) {
    assert.equal(PlatformSaveOffersDto.safeParse(validOffer(value)).success, false, value);
  }
});

test("incomplete offers may be saved but an unavailable or missing tier cannot be selected", async () => {
  const { hasSelectableBuyerOfferTier } = await import("./offer-selection-readiness.mts");
  const incomplete = [{ tierOffers: [{ tier: "L1", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-1" }] }];
  assert.equal(hasSelectableBuyerOfferTier(incomplete, "L1"), true);
  assert.equal(hasSelectableBuyerOfferTier(incomplete, "L2"), false);
  assert.equal(hasSelectableBuyerOfferTier([{ tierOffers: [] }], "L1"), false);
});

test("universal Iravya configuration rejects legacy tiers and monthly request limits", () => {
  const config = {
    status: "ACTIVE",
    tier: "UNIVERSAL",
    monthlyRequestLimit: null,
    catalogIndustries: ["Manufacturing"],
    defaultIndustry: "Manufacturing",
    allowVendorNameVisibility: false,
  };
  assert.equal(ConfigureSubscriptionDto.safeParse(config).success, true);
  assert.equal(ConfigureSubscriptionDto.safeParse({ ...config, monthlyRequestLimit: 50 }).success, false);
  assert.equal(ConfigureSubscriptionDto.safeParse({ ...config, tier: "DIAMOND" }).success, false);
});

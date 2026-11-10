import assert from "node:assert/strict";
import { test } from "node:test";
import { hasSelectableBuyerOfferTier } from "./offer-selection-readiness.mts";

const item = (tierOffers: Array<{ tier: string; sourceSourcingId?: string | null; financialModel: string; vendorId?: string | null }>) => ({ tierOffers });

test("a complete tier is selectable when every item has a current customer-visible vendor offer", () => {
  assert.equal(hasSelectableBuyerOfferTier([
    item([{ tier: "L1", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-1" }]),
    item([{ tier: "L1", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-2" }]),
  ], "L1"), true);
});

test("a complete tier is selectable when every item links a sourcing quote", () => {
  assert.equal(hasSelectableBuyerOfferTier([
    item([{ tier: "L2", financialModel: "LEGACY_SEPARATE_COST", sourceSourcingId: "quote-1" }]),
    item([{ tier: "L2", financialModel: "LEGACY_SEPARATE_COST", sourceSourcingId: "quote-2" }]),
  ], "L2"), true);
});

test("legacy prices without a vendor quote or current vendor mapping cannot be accepted", () => {
  assert.equal(hasSelectableBuyerOfferTier([
    item([{ tier: "L1", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-1" }]),
    item([{ tier: "L1", financialModel: "LEGACY_SEPARATE_COST", vendorId: null }]),
  ], "L1"), false);
});

test("an empty request or a missing item tier is not selectable", () => {
  assert.equal(hasSelectableBuyerOfferTier([], "L1"), false);
  assert.equal(hasSelectableBuyerOfferTier([
    item([{ tier: "L1", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-1" }]),
    item([{ tier: "L2", financialModel: "SHARED_UNIT_PRICE", vendorId: "vendor-2" }]),
  ], "L1"), false);
});

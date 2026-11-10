import test from "node:test";
import assert from "node:assert/strict";
import {
  assertPriceRevisionMustBeFinal,
  assertVendorMayAccessQuotationRfq,
} from "./quotation-guards.mts";

const privateRfq = {
  organizationId: "buyer-org",
  status: "OPEN",
  rfqType: "PRIVATE",
  vendorSelectionMode: "SPECIFIC",
  invitedVendors: [{ vendorId: "invited-vendor" }],
};

test("vendor quotation access requires same buyer organization and invitation", () => {
  assert.doesNotThrow(() =>
    assertVendorMayAccessQuotationRfq(
      privateRfq,
      "invited-vendor",
      "buyer-org",
    ),
  );
  assert.throws(
    () =>
      assertVendorMayAccessQuotationRfq(
        privateRfq,
        "other-vendor",
        "buyer-org",
      ),
    (error: unknown) =>
      (error as { statusCode?: number }).statusCode === 403,
  );
  assert.throws(
    () =>
      assertVendorMayAccessQuotationRfq(
        { ...privateRfq, rfqType: "PUBLIC", vendorSelectionMode: "OPEN" },
        "some-vendor",
        "other-org",
      ),
    (error: unknown) =>
      (error as { statusCode?: number }).statusCode === 403,
  );
});

test("a pending price revision cannot be saved as a draft", () => {
  assert.doesNotThrow(() => assertPriceRevisionMustBeFinal("price_revision", false));
  assert.throws(
    () => assertPriceRevisionMustBeFinal("price_revision", true),
    /Submit revised pricing in one step/,
  );
  assert.doesNotThrow(() => assertPriceRevisionMustBeFinal("open", true));
});

import test from "node:test";
import assert from "node:assert/strict";

import {
  assertVendorInvited,
  isVendorInvited,
} from "./vendor-invitation.mts";

const rfq = {
  invitedVendors: [{ vendorId: "vendor-1" }, { vendorId: "vendor-2" }],
};

test("isVendorInvited matches only invited vendors", () => {
  assert.equal(isVendorInvited(rfq, "vendor-1"), true);
  assert.equal(isVendorInvited(rfq, "vendor-2"), true);
  assert.equal(isVendorInvited(rfq, "vendor-foreign"), false);
  assert.equal(isVendorInvited({ invitedVendors: [] }, "vendor-1"), false);
});

test("assertVendorInvited allows an invited vendor", () => {
  assert.doesNotThrow(() => assertVendorInvited(rfq, "vendor-1"));
});

test("assertVendorInvited rejects an uninvited vendor with 400", () => {
  assert.throws(
    () => assertVendorInvited(rfq, "vendor-foreign"),
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 400);
      assert.match(String(e.message), /not invited to this RFQ/);
      return true;
    },
  );
});

test("assertVendorInvited rejects when the RFQ has no invited vendors", () => {
  assert.throws(
    () => assertVendorInvited({ invitedVendors: [] }, "vendor-1"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 400,
  );
});

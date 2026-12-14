import assert from "node:assert/strict";
import test from "node:test";
import { isBillingOnlyBuyerPath } from "./billingOnlyBuyerPath.mjs";

test("billing-only buyer routes include Billing and Help only", () => {
  assert.equal(isBillingOnlyBuyerPath("/buyer/billing"), true);
  assert.equal(isBillingOnlyBuyerPath("/buyer/help"), true);
  assert.equal(isBillingOnlyBuyerPath("/buyer/home"), false);
  assert.equal(isBillingOnlyBuyerPath("/buyer/settings"), false);
  assert.equal(isBillingOnlyBuyerPath("/buyer/create-bid"), false);
  assert.equal(isBillingOnlyBuyerPath("/buyer/help/other"), false);
});

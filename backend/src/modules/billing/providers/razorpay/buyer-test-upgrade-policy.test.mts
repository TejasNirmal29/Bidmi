import assert from "node:assert/strict";
import test from "node:test";
import { isBuyerRazorpayTestUpgradeEnabled } from "./buyer-test-upgrade-policy.mts";

const eligible: NodeJS.ProcessEnv = {
  NODE_ENV: "development",
  BILLING_MODE: "test",
  BILLING_PROVIDER_MODE: "razorpay_test",
  BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
  RAZORPAY_KEY_ID: "rzp_test_fixture",
  RAZORPAY_KEY_SECRET: "fixture-secret",
};

test("buyer upgrades use ordinary Razorpay Test Mode without an admin experiment manifest", () => {
  assert.equal(isBuyerRazorpayTestUpgradeEnabled(eligible), true);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, BILLING_PROVIDER_MODE: undefined }), true);
});

test("buyer Test Mode upgrades remain unavailable in production, live mode, or without test credentials", () => {
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, NODE_ENV: "production" }), false);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, BILLING_MODE: "live" }), false);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, BILLING_PROVIDER_MODE: "razorpay_live" }), false);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, RAZORPAY_KEY_ID: "rzp_live_fixture" }), false);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, RAZORPAY_KEY_SECRET: undefined }), false);
  assert.equal(isBuyerRazorpayTestUpgradeEnabled({ ...eligible, BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false" }), false);
});

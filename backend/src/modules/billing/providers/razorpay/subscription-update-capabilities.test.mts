import assert from "node:assert/strict";
import test from "node:test";
import { assessRazorpaySubscriptionUpdate } from "./subscription-update-capabilities.mts";

test("only verified eligible international card subscriptions can use immediate proration", () => {
  assert.deepEqual(assessRazorpaySubscriptionUpdate({ mandateKind: "INTERNATIONAL_CARD", subscriptionStatus: "active", merchantInternationalCardUpdatesEnabled: true, currencySupportedForInternationalRecurring: true }), {
    eligible: true, mode: "IMMEDIATE_PRORATED", evidence: "ACCOUNT_AND_PAYMENT_METHOD_CONFIRMED",
  });
});

test("domestic cards, UPI AutoPay, eMandate and unknown mandate types fail closed into explicit strategies", () => {
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "DOMESTIC_CARD", subscriptionStatus: "active" }).mode, "END_OF_CYCLE_OFFER_ONLY");
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "UPI_AUTOPAY", subscriptionStatus: "active" }).mode, "REPLACEMENT_REQUIRED");
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "EMANDATE", subscriptionStatus: "authenticated" }).mode, "REPLACEMENT_REQUIRED");
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "UNKNOWN", subscriptionStatus: "active" }).mode, "UNVERIFIED");
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "INTERNATIONAL_CARD", subscriptionStatus: "active", merchantInternationalCardUpdatesEnabled: true }).eligible, false);
});

test("inactive subscriptions cannot use immediate updates even with otherwise eligible international card evidence", () => {
  assert.equal(assessRazorpaySubscriptionUpdate({ mandateKind: "INTERNATIONAL_CARD", subscriptionStatus: "created", merchantInternationalCardUpdatesEnabled: true, currencySupportedForInternationalRecurring: true }).eligible, false);
});

import assert from "node:assert/strict";
import test from "node:test";
import { CoreCheckoutDto } from "./checkout.dto.mts";

test("Core checkout accepts only internal plan code and interval", () => {
  assert.deepEqual(CoreCheckoutDto.parse({ planCode: "STANDARD", interval: "MONTH" }), {
    planCode: "STANDARD",
    interval: "MONTH",
  });
});

test("Core checkout rejects browser-supplied amount, provider plan, or organization identifiers", () => {
  for (const extra of [
    { amountMinor: 100 },
    { razorpayPlanId: "plan_untrusted" },
    { organizationId: "other-tenant" },
    { planPriceId: "untrusted-price-id" },
  ]) {
    assert.equal(CoreCheckoutDto.safeParse({ planCode: "STANDARD", interval: "MONTH", ...extra }).success, false);
  }
});

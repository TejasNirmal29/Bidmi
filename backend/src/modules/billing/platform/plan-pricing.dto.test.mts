import assert from "node:assert/strict";
import { test } from "node:test";
import { LinkPlanPriceProviderDto, ReviewPlanPriceDto } from "./plan-pricing.dto.mts";

test("price review requires a reason and an actual reference for approval", () => {
  assert.equal(ReviewPlanPriceDto.parse({ decision: "APPROVE", reason: "Owner approved price", approvalRef: "approval.md" }).decision, "APPROVE");
  assert.equal(ReviewPlanPriceDto.parse({ decision: "REJECT", reason: "Price needs correction" }).decision, "REJECT");
  assert.throws(() => ReviewPlanPriceDto.parse({ decision: "APPROVE", reason: "Owner approved price" }));
  assert.throws(() => ReviewPlanPriceDto.parse({ decision: "REJECT", reason: "short" }));
  assert.throws(() => ReviewPlanPriceDto.parse({ decision: "APPROVE", reason: "Owner approved price", approvalRef: "ref", extra: true }));
});

test("provider link accepts only Razorpay Plan ID-shaped values and an explicit reference", () => {
  assert.equal(LinkPlanPriceProviderDto.parse({ razorpayPlanId: "plan_candidate_1", approvalRef: "owner-auth.md" }).razorpayPlanId, "plan_candidate_1");
  assert.throws(() => LinkPlanPriceProviderDto.parse({ razorpayPlanId: "sub_candidate_1", approvalRef: "owner-auth.md" }));
  assert.throws(() => LinkPlanPriceProviderDto.parse({ razorpayPlanId: `plan_${"x".repeat(124)}`, approvalRef: "owner-auth.md" }));
  assert.throws(() => LinkPlanPriceProviderDto.parse({ razorpayPlanId: "plan_candidate_1" }));
});

import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { EntitlementActivationBlockedError, EntitlementActivationBridgeService } from "./entitlement-activation-bridge.service.mts";

const input = {
  organizationId: "org-a", subscriptionId: "sub-a", paymentTransactionId: "payment-a", actorUserId: "actor-a",
  expectedCurrentPlanId: "legacy-plan", idempotencyKey: "activate-once", reason: "approved activation",
  source: "VERIFIED_CHECKOUT" as const, approvalRef: "test-fixture-only",
};

test("entitlement bridge is disabled unless both code gate and policy approval are present", async () => {
  let writes = 0;
  const service = new EntitlementActivationBridgeService({ applyVerifiedActivation: async () => { writes += 1; return { previousPlanId: "a", newPlanId: "b", replayed: false }; } }, APPROVED_TEST_COMMERCIAL_POLICY, false);
  await assert.rejects(() => service.activate(input), EntitlementActivationBlockedError);
  assert.equal(writes, 0);
});

test("entitlement bridge delegates once with approved evidence and idempotency", async () => {
  let writes = 0;
  const service = new EntitlementActivationBridgeService({ applyVerifiedActivation: async (value) => { writes += 1; assert.equal(value.paymentTransactionId, "payment-a"); return { previousPlanId: "legacy-plan", newPlanId: "plan-paid", replayed: false }; } }, APPROVED_TEST_COMMERCIAL_POLICY, true);
  assert.deepEqual(await service.activate(input), { previousPlanId: "legacy-plan", newPlanId: "plan-paid", replayed: false });
  assert.equal(writes, 1);
});

test("pending entitlement approval blocks activation", async () => {
  const service = new EntitlementActivationBridgeService({ applyVerifiedActivation: async () => { throw new Error("must not be reached"); } }, PENDING_COMMERCIAL_POLICY, true);
  await assert.rejects(() => service.activate({ ...input, approvalRef: "" }), EntitlementActivationBlockedError);
});

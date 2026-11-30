import test from "node:test";
import assert from "node:assert/strict";
import { RazorpayLifecycleExperimentGuard } from "./razorpay-lifecycle-experiment-guard.mts";
import { RazorpayLifecycleExperimentRunner, type LifecycleExperimentPort } from "./razorpay-lifecycle-experiment.mts";

const enabledEnv = {
  NODE_ENV: "test",
  BILLING_MODE: "test",
  BILLING_RAZORPAY_LIFECYCLE_EXPERIMENT_ENABLED: "true",
  BILLING_RAZORPAY_LIFECYCLE_EXPERIMENT_APPROVAL_REF: "separate-experiment-approval",
} as NodeJS.ProcessEnv;

function port(overrides: Partial<LifecycleExperimentPort> = {}): LifecycleExperimentPort {
  let created = 0;
  return {
    async createPlan(input) { return { id: input.amountMinor === 10_000 ? "plan_source" : "plan_dest" }; },
    async createSubscription(input) {
      created += 1;
      return {
        id: created === 1 ? "sub_source" : "sub_dest",
        hostedCheckoutUrl: `https://rzp.io/i/sub_${created}`,
        periodEnd: new Date(Date.now() + 30 * 86_400_000),
        startAt: input.startAt,
      };
    },
    async authorizeHostedSubscription({ subscriptionId }) {
      return { authorized: true, capturedAmountMinor: subscriptionId === "sub_source" ? 10_000 : 0, capturedPaymentVerified: subscriptionId === "sub_source" };
    },
    async cancelSubscription() { return { cancellationConfirmed: true, renewalsPrevented: true }; },
    ...overrides,
  };
}

test("disabled lifecycle experiment performs no provider operations", async () => {
  let calls = 0;
  const runner = new RazorpayLifecycleExperimentRunner(port({ async createPlan() { calls += 1; return { id: "plan_x" }; } }));
  const result = await runner.run({ operationRef: "op", approvalRef: "ref", env: enabledEnv });
  assert.equal(result.status, "STOPPED");
  assert.equal(calls, 0);
});

test("lifecycle experiment bounds operations, creates future start, and cancels both before renewal", async () => {
  const plans: number[] = [];
  const starts: Array<Date | null> = [];
  const cancels: Array<[string, boolean]> = [];
  const runner = new RazorpayLifecycleExperimentRunner(port({
    async createPlan(input) { plans.push(input.amountMinor); return { id: input.amountMinor === 10_000 ? "plan_source" : "plan_dest" }; },
    async createSubscription(input) {
      starts.push(input.startAt);
      return { id: input.planId === "plan_source" ? "sub_source" : "sub_dest", hostedCheckoutUrl: "https://rzp.io/i/test", periodEnd: new Date(Date.now() + 30 * 86_400_000), startAt: input.startAt };
    },
    async cancelSubscription(input) { cancels.push([input.subscriptionId, input.atPeriodEnd]); return { cancellationConfirmed: true, renewalsPrevented: true }; },
  }), true);
  const result = await runner.run({ operationRef: "op_1", approvalRef: "approved", env: enabledEnv });
  assert.equal(result.status, "COMPLETED", result.reason);
  assert.deepEqual(plans, [10_000, 20_000]);
  assert.equal(starts[0], null);
  assert.ok(starts[1] instanceof Date);
  assert.deepEqual(cancels, [["sub_source", true], ["sub_dest", false]]);
  assert.equal(result.counters.planCreates, 2);
  assert.equal(result.counters.subscriptionCreates, 2);
  assert.equal(result.counters.authorizationAttempts, 2);
  assert.equal(result.counters.capturedCollections, 2);
  assert.equal(result.counters.reservedOrObservedDebitMinor, 31_000);
});

test("unexpected full destination collection halts and cleanup is attempted once per subscription", async () => {
  const cancelCalls: string[] = [];
  const runner = new RazorpayLifecycleExperimentRunner(port({
    async authorizeHostedSubscription({ subscriptionId }) { return { authorized: true, capturedAmountMinor: subscriptionId === "sub_source" ? 10_000 : 20_000, capturedPaymentVerified: true }; },
    async cancelSubscription({ subscriptionId }) { cancelCalls.push(subscriptionId); return { cancellationConfirmed: true, renewalsPrevented: true }; },
  }), true);
  const result = await runner.run({ operationRef: "op_2", approvalRef: "approved", env: enabledEnv });
  assert.equal(result.status, "STOPPED");
  assert.match(result.reason ?? "", /UNEXPECTED_FULL_DESTINATION_COLLECTION_STOP/);
  assert.deepEqual(cancelCalls, ["sub_source", "sub_dest"]);
});

test("process-local guard rejects disabled, over-count, oversized collection and excess refund exposure", () => {
  assert.throws(() => new RazorpayLifecycleExperimentGuard().reserve("PLAN_CREATE"), /DISABLED/);
  const guard = new RazorpayLifecycleExperimentGuard(true);
  guard.reserve("PLAN_CREATE");
  guard.reserve("PLAN_CREATE");
  assert.throws(() => guard.reserve("PLAN_CREATE"), /PLAN_CREATE_LIMIT/);
  assert.throws(() => guard.reserve("CAPTURED_COLLECTION", 20_000), /UNEXPECTED_COLLECTION_AMOUNT/);
  guard.reserve("CAPTURED_COLLECTION", 10_000);
  guard.observeCapturedCollection(10_000);
  assert.throws(() => guard.observeRefundOrCredit(31_001), /REFUND_OR_CREDIT_CEILING/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { FakeUpgradeProviderContract, type FakeProviderState } from "./fake-upgrade-provider.mts";

function fixture(): FakeProviderState {
  return {
    subscriptionId: "sub_synthetic_1", planId: "plan_basic_month", currentPeriodStart: 1_000,
    currentPeriodEnd: 2_000, nextChargeAt: 2_000, remainingCount: 7,
    updatesByKey: new Map(), paymentsByKey: new Map(), updateMutationCount: 0, paymentMutationCount: 0,
  };
}

test("provider-managed approach uses one update/proration path and forbids separate order", async () => {
  const state = fixture();
  const provider = new FakeUpgradeProviderContract("PROVIDER_MANAGED_PRORATION", state);
  const command = { idempotencyKey: "upgrade-1", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month", proposedDifferentialMinor: 500, buyerAuthorized: true };
  const first = await provider.execute(command);
  const replay = await provider.execute(command);
  assert.equal(first.providerChargeMinor, 500);
  assert.equal(replay.replayed, true);
  assert.equal(state.updateMutationCount, 1);
  assert.equal(state.paymentMutationCount, 0);
  await assert.rejects(provider.createSeparateDifferential({ ...command, buyerAuthorized: true }), /SEPARATE_DIFFERENTIAL_DISABLED_FOR_PROVIDER_MANAGED_MODE/);
});

test("separate differential approach requires Buyer consent and reuses payment after simulated crash", async () => {
  const state = fixture();
  const command = { idempotencyKey: "upgrade-separate-1", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month", proposedDifferentialMinor: 1_250, buyerAuthorized: true };
  const processA = new FakeUpgradeProviderContract("SEPARATE_DIFFERENTIAL", state);
  await assert.rejects(processA.createSeparateDifferential({ ...command, buyerAuthorized: false }), /BUYER_AUTHORIZATION_REQUIRED/);
  const payment = await processA.createSeparateDifferential(command);
  assert.equal(payment.amountMinor, command.proposedDifferentialMinor);
  // Simulate a process restart: only the provider-owned state object persists.
  const processB = new FakeUpgradeProviderContract("SEPARATE_DIFFERENTIAL", state);
  const replayedPayment = await processB.createSeparateDifferential(command);
  assert.equal(replayedPayment.id, payment.id);
  const update = await processB.applySubscriptionUpdateAfterPayment(command);
  assert.equal(update.toPlanId, command.destinationPlanId);
  assert.equal(state.paymentMutationCount, 1);
  assert.equal(state.updateMutationCount, 1);
  assert.equal(state.remainingCount, 7);
  assert.equal(state.currentPeriodEnd, 2_000);
});

test("provider-managed collection cannot be combined with differential collection and wrong source plan fails closed", async () => {
  const state = fixture();
  const managed = new FakeUpgradeProviderContract("PROVIDER_MANAGED_PRORATION", state);
  await assert.rejects(managed.execute({
    idempotencyKey: "no-consent", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month",
    proposedDifferentialMinor: 500, buyerAuthorized: false,
  }), /BUYER_UPGRADE_CONSENT_REQUIRED/);
  await assert.rejects(managed.createSeparateDifferential({
    idempotencyKey: "bad-combo", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month",
    proposedDifferentialMinor: 500, buyerAuthorized: true,
  }), /SEPARATE_DIFFERENTIAL_DISABLED_FOR_PROVIDER_MANAGED_MODE/);
  const separate = new FakeUpgradeProviderContract("SEPARATE_DIFFERENTIAL", state);
  await assert.rejects(separate.execute({
    idempotencyKey: "wrong-source", expectedSourcePlanId: "plan_other", destinationPlanId: "plan_business_month",
    proposedDifferentialMinor: 500, buyerAuthorized: true,
  }), /PROVIDER_SOURCE_PLAN_MISMATCH/);
  assert.equal(state.updateMutationCount, 0);
  assert.equal(state.paymentMutationCount, 0);
});

test("lost provider response is recovered by durable lookup without repeating the subscription mutation", async () => {
  const state = fixture();
  state.loseNextUpdateResponse = true;
  const command = { idempotencyKey: "upgrade-lost-response", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month", proposedDifferentialMinor: 500, buyerAuthorized: true };
  const workerA = new FakeUpgradeProviderContract("PROVIDER_MANAGED_PRORATION", state);
  await assert.rejects(workerA.execute(command), /FAKE_PROVIDER_RESPONSE_LOST_AFTER_MUTATION/);
  assert.equal(state.updateMutationCount, 1);

  // A fresh worker instance reads persistent provider state before it decides what to do.
  const workerB = new FakeUpgradeProviderContract("PROVIDER_MANAGED_PRORATION", state);
  const recovered = await workerB.lookupUpdate(command.idempotencyKey);
  assert.equal(recovered?.toPlanId, command.destinationPlanId);
  assert.equal(state.updateMutationCount, 1);
  assert.equal((await workerB.execute(command)).replayed, true);
  assert.equal(state.updateMutationCount, 1);
});

test("provider failure before mutation leaves source plan unchanged and requires read before retry", async () => {
  const state = fixture();
  state.failBeforeNextUpdate = true;
  const command = { idempotencyKey: "upgrade-pre-mutation-failure", expectedSourcePlanId: state.planId, destinationPlanId: "plan_business_month", proposedDifferentialMinor: 500, buyerAuthorized: true };
  const provider = new FakeUpgradeProviderContract("PROVIDER_MANAGED_PRORATION", state);
  await assert.rejects(provider.execute(command), /FAKE_PROVIDER_FAILED_BEFORE_MUTATION/);
  assert.equal(await provider.lookupUpdate(command.idempotencyKey), null);
  assert.equal(provider.snapshot().planId, command.expectedSourcePlanId);
  assert.equal(state.updateMutationCount, 0);
});

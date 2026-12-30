import assert from "node:assert/strict";
import test from "node:test";
import { ProviderOperationReconciliationRequiredError } from "./provider-operation-store.mts";
import { RazorpaySubscriptionOperationService } from "./provider-operation-service.mts";
import { RazorpayProviderError } from "./razorpay-provider.mts";

test("a definite subscription rejection can recover on an idempotent retry without repeating ambiguous writes", async () => {
  const rows = new Map<string, any>();
  let nextId = 0;
  const store = {
    reserve: async (input: any) => {
      const key = `${input.organizationId}:${input.operationType}:${input.idempotencyKey}`;
      let operation = rows.get(key);
      let created = false;
      if (!operation) {
        operation = {
          id: `op-${++nextId}`, organizationId: input.organizationId, product: input.product,
          operationType: input.operationType, idempotencyKey: input.idempotencyKey,
          providerMode: input.providerMode, providerObjectId: null, targetProviderObjectId: null,
          requestFingerprint: input.requestFingerprint, state: "PENDING", attemptCount: 0,
          reconciliationStatus: "NOT_REQUIRED",
        };
        rows.set(key, operation);
        created = true;
      }
      return { operation, created };
    },
    markSubmitted: async (id: string) => {
      const row = [...rows.values()].find((candidate) => candidate.id === id);
      row.state = "SUBMITTED";
      row.attemptCount += 1;
    },
    markSucceeded: async (id: string, providerObjectId: string) => {
      const row = [...rows.values()].find((candidate) => candidate.id === id);
      row.state = "SUCCEEDED";
      row.providerObjectId = providerObjectId;
    },
    markFailed: async (id: string) => {
      const row = [...rows.values()].find((candidate) => candidate.id === id);
      row.state = "FAILED";
    },
    markAmbiguous: async (id: string) => {
      const row = [...rows.values()].find((candidate) => candidate.id === id);
      row.state = "AMBIGUOUS";
    },
  };
  let providerCalls = 0;
  const provider = {
    createSubscription: async () => {
      providerCalls += 1;
      if (providerCalls === 1) throw new RazorpayProviderError("Rejected", 400);
      if (providerCalls === 3) throw new RazorpayProviderError("Timeout", undefined, undefined, true);
      return { subscriptionId: "sub_created_once", status: "created" };
    },
    fetchSubscription: async (subscriptionId: string) => ({ subscriptionId, status: "created" }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", razorpayPlanId: "plan-a", totalCount: 12, idempotencyKey: "checkout-a" };

  await assert.rejects(service.createSubscription(input), RazorpayProviderError);
  const recovered = await service.createSubscription(input);
  assert.equal(recovered.subscriptionId, "sub_created_once");
  assert.equal(recovered.replayed, false);
  const replay = await service.createSubscription(input);
  assert.equal(replay.subscriptionId, "sub_created_once");
  assert.equal(replay.replayed, true);
  assert.equal(providerCalls, 2);

  const timeoutInput = { ...input, idempotencyKey: "checkout-timeout" };
  await assert.rejects(service.createSubscription(timeoutInput), RazorpayProviderError);
  await assert.rejects(service.createSubscription(timeoutInput), ProviderOperationReconciliationRequiredError);
  assert.equal(providerCalls, 3, "an ambiguous provider timeout is never posted again automatically");
});

test("a cancellation POST is not marked successful unless provider read-back confirms it", async () => {
  const operation = {
    id: "cancel-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: "cancel-a", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "a".repeat(64), state: "PENDING",
    attemptCount: 0, reconciliationStatus: "NOT_REQUIRED",
  };
  const store = {
    reserve: async () => ({ operation, created: true }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async () => { operation.state = "SUCCEEDED"; },
    markAmbiguous: async (_id: string, category: string) => {
      operation.state = "AMBIGUOUS";
      assert.equal(category, "PROVIDER_STATE_NOT_CONFIRMED");
    },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  let cancelCalls = 0;
  const provider = {
    cancelSubscription: async () => { cancelCalls += 1; return { subscriptionId: "sub_a" }; },
    fetchSubscription: async () => ({
      subscriptionId: "sub_a", status: "active", planId: "plan_a", currentPeriodStart: null,
      currentPeriodEnd: new Date("2026-12-10T00:00:00.000Z"), hasScheduledChanges: false, changeScheduledAt: null,
    }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  await assert.rejects(service.cancelSubscription({
    organizationId: "org-a", subscriptionId: "sub_a", atPeriodEnd: true, idempotencyKey: "cancel-a",
  }), ProviderOperationReconciliationRequiredError);
  assert.equal(operation.state, "AMBIGUOUS");
  assert.equal(cancelCalls, 1);
});

test("period-end cancellation accepts Razorpay's successful response when active read-back has the same period", async () => {
  const operation = {
    id: "cancel-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: "cancel-a", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "a".repeat(64), state: "PENDING",
    attemptCount: 0, reconciliationStatus: "NOT_REQUIRED",
  };
  const store = {
    reserve: async () => ({ operation, created: true }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async (_id: string, _objectId: null, target: string) => {
      operation.state = "SUCCEEDED";
      assert.equal(target, "sub_a");
    },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  const periodEnd = new Date("2026-12-10T00:00:00.000Z");
  const provider = {
    cancelSubscription: async () => ({
      subscriptionId: "sub_a", status: "active", planId: "plan_a", currentPeriodStart: null,
      currentPeriodEnd: periodEnd, hasScheduledChanges: false, changeScheduledAt: null,
    }),
    fetchSubscription: async () => ({
      subscriptionId: "sub_a", status: "active", planId: "plan_a", currentPeriodStart: null,
      currentPeriodEnd: periodEnd, hasScheduledChanges: false, changeScheduledAt: null,
    }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const result = await service.cancelSubscription({
    organizationId: "org-a", subscriptionId: "sub_a", atPeriodEnd: true, idempotencyKey: "cancel-a",
  });
  assert.equal(result.snapshot.hasScheduledChanges, false);
  assert.equal(operation.state, "SUCCEEDED");
});

test("a repeated period-end cancellation reuses confirmed provider evidence without another POST", async () => {
  const operation = {
    id: "cancel-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: "cancel-a", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "b".repeat(64), state: "PENDING",
    attemptCount: 0, reconciliationStatus: "NOT_REQUIRED",
  };
  let first = true;
  let cancelCalls = 0;
  const store = {
    reserve: async () => { const created = first; first = false; return { operation, created }; },
    markSubmitted: async () => { operation.state = "SUBMITTED"; operation.attemptCount += 1; },
    markSucceeded: async () => { operation.state = "SUCCEEDED"; operation.reconciliationStatus = "RECONCILED"; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  const periodEnd = new Date("2026-12-10T00:00:00.000Z");
  const provider = {
    cancelSubscription: async () => { cancelCalls += 1; return {
      subscriptionId: "sub_a", status: "active", planId: "plan_a", currentPeriodStart: null,
      currentPeriodEnd: periodEnd, hasScheduledChanges: false, changeScheduledAt: null,
    }; },
    fetchSubscription: async () => ({
      subscriptionId: "sub_a", status: "active", planId: "plan_a", currentPeriodStart: null,
      currentPeriodEnd: periodEnd, hasScheduledChanges: false, changeScheduledAt: null,
    }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_a", atPeriodEnd: true, idempotencyKey: "cancel-a" };
  assert.equal((await service.cancelSubscription(input)).replayed, false);
  assert.equal((await service.cancelSubscription(input)).replayed, true);
  assert.equal(cancelCalls, 1);
});

test("a cancellation timeout remains ambiguous and is not automatically posted again", async () => {
  const operation = {
    id: "cancel-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: "cancel-a", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "c".repeat(64), state: "PENDING",
    attemptCount: 0, reconciliationStatus: "NOT_REQUIRED",
  };
  let cancelCalls = 0;
  const store = {
    reserve: async () => ({ operation, created: operation.state === "PENDING" }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async () => { operation.state = "SUCCEEDED"; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  const provider = {
    cancelSubscription: async () => { cancelCalls += 1; throw new RazorpayProviderError("Timeout", undefined, undefined, true); },
    fetchSubscription: async () => ({ subscriptionId: "sub_a", status: "active", planId: "plan_a" }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_a", atPeriodEnd: true, idempotencyKey: "cancel-a" };
  await assert.rejects(service.cancelSubscription(input), RazorpayProviderError);
  await assert.rejects(service.cancelSubscription(input), ProviderOperationReconciliationRequiredError);
  assert.equal(operation.state, "AMBIGUOUS");
  assert.equal(cancelCalls, 1);
});

test("a definite cancellation rejection is retried with a new durable attempt", async () => {
  const rows = new Map<string, any>();
  let nextId = 0;
  const store = {
    reserve: async (input: any) => {
      const key = input.idempotencyKey;
      let operation = rows.get(key);
      if (!operation && input.deduplicateFingerprint) {
        operation = [...rows.values()].find((row) => row.requestFingerprint === input.requestFingerprint && row.state !== "FAILED");
      }
      const created = !operation;
      if (!operation) {
        operation = { id: `cancel-${++nextId}`, ...input, state: "PENDING", attemptCount: 0 };
        rows.set(key, operation);
      }
      return { operation, created };
    },
    markSubmitted: async (id: string) => { const op = [...rows.values()].find((row) => row.id === id); op.state = "SUBMITTED"; op.attemptCount += 1; },
    markSucceeded: async (id: string) => { const op = [...rows.values()].find((row) => row.id === id); op.state = "SUCCEEDED"; },
    markFailed: async (id: string) => { const op = [...rows.values()].find((row) => row.id === id); op.state = "FAILED"; },
    markAmbiguous: async (id: string) => { const op = [...rows.values()].find((row) => row.id === id); op.state = "AMBIGUOUS"; },
  };
  let cancelCalls = 0;
  let status = "active";
  const provider = {
    fetchSubscription: async () => ({ subscriptionId: "sub_retry", status, planId: "plan_a", currentPeriodEnd: new Date("2027-01-01T00:00:00Z") }),
    cancelSubscription: async () => {
      cancelCalls += 1;
      if (cancelCalls === 1) throw new RazorpayProviderError("Rejected", 400);
      status = "cancelled";
      return { subscriptionId: "sub_retry", status };
    },
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_retry", atPeriodEnd: false, idempotencyKey: "retry-cancel" };
  await assert.rejects(service.cancelSubscription(input), RazorpayProviderError);
  const result = await service.cancelSubscription(input);
  assert.equal(result.snapshot.status, "cancelled");
  assert.equal(cancelCalls, 2);
  assert.equal(rows.size, 2, "the failed attempt remains auditable and the retry gets its own operation row");
});

test("an ambiguous cancellation is reconciled by terminal provider read-back without a duplicate POST", async () => {
  const operation = {
    id: "cancel-ambiguous", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_CANCEL",
    idempotencyKey: "cancel-ambiguous", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_ambiguous", requestFingerprint: "e".repeat(64), state: "PENDING",
    attemptCount: 0, reconciliationStatus: "NOT_REQUIRED",
  };
  const store = {
    reserve: async () => ({ operation, created: operation.state === "PENDING" }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async () => { operation.state = "SUCCEEDED"; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
    markReconciliation: async (_id: string, result: { status: string }) => { operation.state = result.status === "RECONCILED" ? "SUCCEEDED" : "RECONCILIATION_REQUIRED"; },
  };
  let cancelCalls = 0;
  let status = "active";
  const provider = {
    fetchSubscription: async () => ({ subscriptionId: "sub_ambiguous", status, planId: "plan_a" }),
    cancelSubscription: async () => {
      cancelCalls += 1;
      status = "cancelled";
      throw new RazorpayProviderError("Timed out after provider accepted cancellation", undefined, undefined, true);
    },
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_ambiguous", atPeriodEnd: false, idempotencyKey: "cancel-ambiguous" };
  await assert.rejects(service.cancelSubscription(input), RazorpayProviderError);
  const result = await service.cancelSubscription(input);
  assert.equal(result.snapshot.status, "cancelled");
  assert.equal(operation.state, "SUCCEEDED");
  assert.equal(cancelCalls, 1);
});

test("a plan change is journaled, verified by Razorpay read-back, and safely replayed", async () => {
  const operation: any = {
    id: "update-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_UPDATE",
    idempotencyKey: "plan-change-a", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "d".repeat(64), state: "PENDING", attemptCount: 0,
    reconciliationStatus: "NOT_REQUIRED",
  };
  let created = true;
  let updateCalls = 0;
  let scheduledChangeFetches = 0;
  let state: any = { subscriptionId: "sub_a", status: "active", planId: "plan_old", hasScheduledChanges: false, changeScheduledAt: null };
  const store = {
    reserve: async () => { const wasCreated = created; created = false; return { operation, created: wasCreated }; },
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async (_id: string, _providerId: null, targetId: string) => { operation.state = "SUCCEEDED"; operation.targetProviderObjectId = targetId; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
    markSucceededMismatch: async () => { operation.state = "RECONCILIATION_REQUIRED"; },
  };
  const provider = {
    updateSubscription: async (_id: string, input: { planId: string; scheduleChangeAt: "now" | "cycle_end" }) => {
      updateCalls += 1;
      state = input.scheduleChangeAt === "now"
        ? { ...state, planId: input.planId }
        : { ...state, hasScheduledChanges: true, changeScheduledAt: new Date("2027-01-01T00:00:00Z") };
      return state;
    },
    fetchSubscription: async () => state,
    // Razorpay returns retrieve_scheduled_changes as a collection, not a single change object.
    fetchScheduledSubscriptionChanges: async () => { scheduledChangeFetches += 1; return { entity: "collection", count: 1, items: [{ plan_id: "plan_new", entity: "subscription" }] }; },
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_a", planId: "plan_new", scheduleChangeAt: "cycle_end" as const, idempotencyKey: "plan-change-a" };
  const result = await service.updateSubscription(input);
  assert.equal(result.snapshot.hasScheduledChanges, true);
  assert.equal(scheduledChangeFetches, 1, "the exact target plan is confirmed from Razorpay scheduled changes");
  assert.equal(operation.state, "SUCCEEDED");
  const replay = await service.updateSubscription(input);
  assert.equal(replay.replayed, true);
  assert.equal(scheduledChangeFetches, 2, "an idempotent replay verifies the scheduled target again");
  assert.equal(updateCalls, 1);
});

test("a period-end plan update is not reported scheduled when Razorpay has a different target plan", async () => {
  const operation: any = {
    id: "update-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_UPDATE",
    idempotencyKey: "plan-change-wrong-target", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "f".repeat(64), state: "PENDING", attemptCount: 0,
    reconciliationStatus: "NOT_REQUIRED",
  };
  const store = {
    reserve: async () => ({ operation, created: true }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markSucceeded: async () => { operation.state = "SUCCEEDED"; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  const provider = {
    updateSubscription: async () => undefined,
    fetchSubscription: async () => ({ subscriptionId: "sub_a", status: "active", planId: "plan_old", hasScheduledChanges: true, changeScheduledAt: new Date("2027-01-01T00:00:00Z") }),
    fetchScheduledSubscriptionChanges: async () => ({ plan_id: "plan_other", entity: "subscription" }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  await assert.rejects(service.updateSubscription({
    organizationId: "org-a", subscriptionId: "sub_a", planId: "plan_new", scheduleChangeAt: "cycle_end", idempotencyKey: "plan-change-wrong-target",
  }), ProviderOperationReconciliationRequiredError);
  assert.equal(operation.state, "AMBIGUOUS", "provider change is preserved for reconciliation instead of claiming success");
});

test("an ambiguous plan change is not sent to Razorpay a second time", async () => {
  const operation: any = {
    id: "update-op", organizationId: "org-a", product: "BIDMI_CORE", operationType: "SUBSCRIPTION_UPDATE",
    idempotencyKey: "plan-change-timeout", providerMode: "RAZORPAY_TEST", providerObjectId: null,
    targetProviderObjectId: "sub_a", requestFingerprint: "e".repeat(64), state: "PENDING", attemptCount: 0,
    reconciliationStatus: "NOT_REQUIRED",
  };
  let calls = 0;
  const store = {
    reserve: async () => ({ operation, created: operation.state === "PENDING" }),
    markSubmitted: async () => { operation.state = "SUBMITTED"; },
    markAmbiguous: async () => { operation.state = "AMBIGUOUS"; },
    markFailed: async () => { operation.state = "FAILED"; },
  };
  const provider = {
    updateSubscription: async () => { calls += 1; throw new RazorpayProviderError("timeout", undefined, undefined, true); },
    fetchSubscription: async () => ({ subscriptionId: "sub_a", status: "active" }),
  };
  const service = new RazorpaySubscriptionOperationService(store as any, provider as any, "razorpay_test");
  const input = { organizationId: "org-a", subscriptionId: "sub_a", planId: "plan_new", scheduleChangeAt: "now" as const, idempotencyKey: "plan-change-timeout" };
  await assert.rejects(service.updateSubscription(input), RazorpayProviderError);
  await assert.rejects(service.updateSubscription(input), ProviderOperationReconciliationRequiredError);
  assert.equal(calls, 1);
});

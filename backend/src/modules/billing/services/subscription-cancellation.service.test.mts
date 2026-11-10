import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { ProviderOperationReconciliationRequiredError } from "../providers/razorpay/provider-operation-store.mts";
import type { CancellationTarget } from "./subscription-cancellation.service.mts";
import { SubscriptionCancellationError, SubscriptionCancellationService } from "./subscription-cancellation.service.mts";

const periodEnd = new Date("2027-01-01T00:00:00.000Z");
const target: CancellationTarget = {
  id: "sub-internal", organizationId: "org-a", status: "ACTIVE", version: 4,
  razorpaySubscriptionId: "sub_provider", currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false,
};

function fixture(options: { approved?: boolean; testMode?: boolean; confirmed?: boolean; pending?: boolean; localPeriodMissing?: boolean; effectiveTiming?: "PERIOD_END" | "IMMEDIATE"; providerStatus?: string; scheduledDateMismatch?: boolean; reconciliationRequired?: boolean } = {}) {
  let applied = 0;
  let providerCalls = 0;
  let providerAtPeriodEnd: boolean | null = null;
  const policy = options.effectiveTiming ? {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    cancellation: { ...APPROVED_TEST_COMMERCIAL_POLICY.cancellation, effectiveTiming: options.effectiveTiming },
  } : APPROVED_TEST_COMMERCIAL_POLICY;
  const service = new SubscriptionCancellationService({
    find: async () => ({ ...target, ...(options.pending ? { status: "PENDING_AUTHORIZATION" as const } : {}), ...(options.localPeriodMissing ? { currentPeriodEnd: null } : {}) }),
    applyVerified: async (input) => { applied += 1; return { status: input.status, effectiveAt: input.effectiveAt, replayed: false }; },
  }, {
    cancelSubscription: async (input) => {
      if (options.reconciliationRequired) throw new ProviderOperationReconciliationRequiredError("operation-1");
      providerCalls += 1;
      providerAtPeriodEnd = input.atPeriodEnd;
      return { operationId: "operation-1", replayed: false, snapshot: {
        subscriptionId: input.subscriptionId,
        status: options.providerStatus ?? "active",
        currentPeriodStart: new Date("2026-12-01T00:00:00Z"), currentPeriodEnd: periodEnd,
        hasScheduledChanges: options.confirmed !== false && options.providerStatus !== "cancelled",
        changeScheduledAt: options.confirmed === false ? null : options.scheduledDateMismatch ? new Date(periodEnd.getTime() - 120_000) : periodEnd,
      } };
    },
  }, options.approved ? policy : PENDING_COMMERCIAL_POLICY, options.testMode ?? true);
  return { service, counts: () => ({ applied, providerCalls, providerAtPeriodEnd }) };
}

test("cancellation preview and request remain blocked until explicit policy approval", async () => {
  const { service, counts } = fixture();
  const preview = await service.preview("org-a");
  assert.equal(preview.allowed, false);
  assert.ok(preview.blockers.includes("cancellation approval is pending"));
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" }), SubscriptionCancellationError);
  assert.deepEqual(counts(), { applied: 0, providerCalls: 0, providerAtPeriodEnd: null });
});

test("approved period-end cancellation persists only after matching provider confirmation", async () => {
  const { service, counts } = fixture({ approved: true });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" });
  assert.deepEqual(result, { status: "SCHEDULED_CANCELLATION", effectiveAt: periodEnd, replayed: false, operationId: "operation-1" });
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("a pending local subscription can be canceled at provider period end after provider confirms its active period", async () => {
  const { service, counts } = fixture({ approved: true, pending: true, localPeriodMissing: true });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-pending-1" });
  assert.deepEqual(result, { status: "SCHEDULED_CANCELLATION", effectiveAt: periodEnd, replayed: false, operationId: "operation-1" });
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("unconfirmed provider cancellation leaves internal subscription unchanged", async () => {
  const { service, counts } = fixture({ approved: true, confirmed: false });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("no scheduled cancellation"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 1, providerAtPeriodEnd: true });
});

test("a mismatched provider cancellation date is actionable and does not update local state", async () => {
  const { service, counts } = fixture({ approved: true, scheduledDateMismatch: true });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-date-mismatch" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("different from the verified billing period end"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 1, providerAtPeriodEnd: true });
});

test("explicitly approved immediate cancellation is sent as immediate and persists only after provider status is canceled", async () => {
  const { service, counts } = fixture({ approved: true, effectiveTiming: "IMMEDIATE", providerStatus: "cancelled" });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-immediate-confirmed" });
  assert.equal(result.status, "CANCELED");
  assert.equal(result.effectiveAt, null);
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: false });
});

test("immediate cancellation is not persisted if Razorpay still reports active", async () => {
  const { service, counts } = fixture({ approved: true, effectiveTiming: "IMMEDIATE", providerStatus: "active" });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-immediate-pending" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("immediate cancellation is not confirmed"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 1, providerAtPeriodEnd: false });
});

test("an unresolved previous cancellation returns an actionable conflict without another provider request", async () => {
  const { service, counts } = fixture({ approved: true, reconciliationRequired: true });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-after-unresolved" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("must be reconciled with Razorpay"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 0, providerAtPeriodEnd: null });
});

test("cancellation requires explicitly approved provider test mode", async () => {
  const { service, counts } = fixture({ approved: true, testMode: false });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" }), SubscriptionCancellationError);
  assert.deepEqual(counts(), { applied: 0, providerCalls: 0, providerAtPeriodEnd: null });
});

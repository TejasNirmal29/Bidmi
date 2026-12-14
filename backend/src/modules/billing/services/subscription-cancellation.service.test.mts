import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { ProviderOperationReconciliationRequiredError } from "../providers/razorpay/provider-operation-store.mts";
import type { CancellationTarget } from "./subscription-cancellation.service.mts";
import { SubscriptionCancellationError, SubscriptionCancellationService } from "./subscription-cancellation.service.mts";

const periodEnd = new Date(Date.now() + 30 * 86_400_000);
const target: CancellationTarget = {
  id: "sub-internal", organizationId: "org-a", status: "ACTIVE", version: 4,
  razorpaySubscriptionId: "sub_provider", currentPeriodEnd: periodEnd, cancelAtPeriodEnd: false,
};

function fixture(options: { approved?: boolean; testMode?: boolean; confirmed?: boolean; pending?: boolean; localPeriodMissing?: boolean; effectiveTiming?: "PERIOD_END" | "IMMEDIATE"; providerStatus?: string; scheduledDateMismatch?: boolean; reconciliationRequired?: boolean } = {}) {
  let applied = 0;
  let providerCalls = 0;
  let providerAtPeriodEnd: boolean | null = null;
  let persistedCancellation: { source?: string; reason?: string } | null = null;
  const policy = options.effectiveTiming ? {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    cancellation: { ...APPROVED_TEST_COMMERCIAL_POLICY.cancellation, effectiveTiming: options.effectiveTiming },
  } : APPROVED_TEST_COMMERCIAL_POLICY;
  const service = new SubscriptionCancellationService({
    find: async () => ({ ...target, ...(options.pending ? { status: "PENDING_AUTHORIZATION" as const } : {}), ...(options.localPeriodMissing ? { currentPeriodEnd: null } : {}) }),
    applyVerified: async (input) => { applied += 1; persistedCancellation = input; return { status: input.status, effectiveAt: input.effectiveAt, replayed: false }; },
  }, {
    cancelSubscription: async (input) => {
      if (options.reconciliationRequired) throw new ProviderOperationReconciliationRequiredError("operation-1");
      providerCalls += 1;
      providerAtPeriodEnd = input.atPeriodEnd;
      return { operationId: "operation-1", replayed: false, snapshot: {
        subscriptionId: input.subscriptionId,
        status: options.providerStatus ?? "active",
        currentPeriodStart: new Date(periodEnd.getTime() - 31 * 86_400_000), currentPeriodEnd: options.confirmed === false ? null : options.scheduledDateMismatch ? new Date(periodEnd.getTime() - 120_000) : periodEnd,
        hasScheduledChanges: false,
        changeScheduledAt: options.confirmed === false ? null : options.scheduledDateMismatch ? new Date(periodEnd.getTime() - 120_000) : periodEnd,
      } };
    },
  }, options.approved ? policy : PENDING_COMMERCIAL_POLICY, options.testMode ?? true);
  return { service, counts: () => ({ applied, providerCalls, providerAtPeriodEnd }), persistedCancellation: () => persistedCancellation };
}

test("buyer period-end cancellation works without a separate policy review when the provider is configured", async () => {
  const { service, counts } = fixture();
  const preview = await service.preview("org-a");
  assert.equal(preview.allowed, true);
  assert.equal(preview.effectiveTiming, "PERIOD_END");
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" });
  assert.equal(result.status, "SCHEDULED_CANCELLATION");
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("approved period-end cancellation persists only after matching provider confirmation", async () => {
  const { service, counts } = fixture({ approved: true });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" });
  assert.deepEqual(result, { status: "SCHEDULED_CANCELLATION", effectiveAt: periodEnd, replayed: false, operationId: "operation-1" });
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("a terminal provider response keeps verified prepaid access until the requested period end", async () => {
  const { service, counts } = fixture({ approved: true, providerStatus: "cancelled" });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-terminal-period-end" });
  assert.equal(result.status, "SCHEDULED_CANCELLATION");
  assert.equal(result.effectiveAt?.getTime(), periodEnd.getTime());
  assert.equal(counts().providerAtPeriodEnd, true);
});

test("platform override cancels immediately and records the administrator reason", async () => {
  const { service, counts, persistedCancellation } = fixture({ approved: true, providerStatus: "cancelled" });
  const result = await service.request({
    organizationId: "org-a",
    idempotencyKey: "platform-override-1",
    atPeriodEnd: false,
    source: "PLATFORM_ADMIN_OVERRIDE",
    reason: "Organization moved to an offline enterprise contract",
  });
  assert.equal(result.status, "CANCELED");
  assert.equal(counts().providerAtPeriodEnd, false);
  assert.equal(counts().applied, 1);
  assert.equal(persistedCancellation()?.source, "PLATFORM_ADMIN_OVERRIDE");
  assert.equal(persistedCancellation()?.reason, "Organization moved to an offline enterprise contract");
});

test("platform override keeps local plan state untouched unless immediate Razorpay cancellation is confirmed", async () => {
  const { service, counts } = fixture({ approved: true, providerStatus: "active" });
  await assert.rejects(() => service.request({
    organizationId: "org-a",
    idempotencyKey: "platform-override-unconfirmed",
    atPeriodEnd: false,
    source: "PLATFORM_ADMIN_OVERRIDE",
    reason: "Move to an offline enterprise contract",
  }), /immediate cancellation is not confirmed/);
  assert.equal(counts().providerAtPeriodEnd, false);
  assert.equal(counts().applied, 0);
});

test("a pending local subscription can be canceled at provider period end after provider confirms its active period", async () => {
  const { service, counts } = fixture({ approved: true, pending: true, localPeriodMissing: true });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-pending-1" });
  assert.deepEqual(result, { status: "SCHEDULED_CANCELLATION", effectiveAt: periodEnd, replayed: false, operationId: "operation-1" });
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("a provider response without a verified billing period leaves internal subscription unchanged", async () => {
  const { service, counts } = fixture({ approved: true, confirmed: false });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("verified current billing period end"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 1, providerAtPeriodEnd: true });
});

test("a mismatched provider billing period is actionable and does not update local state", async () => {
  const { service, counts } = fixture({ approved: true, scheduledDateMismatch: true });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-date-mismatch" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("billing period differs"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 1, providerAtPeriodEnd: true });
});

test("paid cancellation stays period-end even if an older policy config requests immediate timing", async () => {
  const { service, counts } = fixture({ approved: true, effectiveTiming: "IMMEDIATE", providerStatus: "active" });
  const result = await service.request({ organizationId: "org-a", idempotencyKey: "cancel-immediate-confirmed" });
  assert.equal(result.status, "SCHEDULED_CANCELLATION");
  assert.equal(result.effectiveAt, periodEnd);
  assert.deepEqual(counts(), { applied: 1, providerCalls: 1, providerAtPeriodEnd: true });
});

test("an unresolved previous cancellation returns an actionable conflict without another provider request", async () => {
  const { service, counts } = fixture({ approved: true, reconciliationRequired: true });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-after-unresolved" }), (error: unknown) =>
    error instanceof SubscriptionCancellationError && error.statusCode === 409 && error.message.includes("must be reconciled with Razorpay"));
  assert.deepEqual(counts(), { applied: 0, providerCalls: 0, providerAtPeriodEnd: null });
});

test("cancellation remains unavailable when the provider is not configured", async () => {
  const { service, counts } = fixture({ approved: true, testMode: false });
  await assert.rejects(() => service.request({ organizationId: "org-a", idempotencyKey: "cancel-1" }), SubscriptionCancellationError);
  assert.deepEqual(counts(), { applied: 0, providerCalls: 0, providerAtPeriodEnd: null });
});

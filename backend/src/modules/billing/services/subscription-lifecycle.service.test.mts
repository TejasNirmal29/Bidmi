import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import type { BillingSubscriptionStatus } from "../domain/subscription-state.mts";
import type { SubscriptionLifecycleStore } from "../ports/billing-ports.mts";
import { SubscriptionConcurrencyError, SubscriptionLifecycleService, SubscriptionNotFoundError } from "./subscription-lifecycle.service.mts";

function memoryStore(): SubscriptionLifecycleStore & { writes: number } {
  let status: BillingSubscriptionStatus = "PENDING_AUTHORIZATION";
  let version = 1;
  const events = new Set<string>();
  return {
    writes: 0,
    async findTransitionReplay(organizationId, subscriptionId, idempotencyKey) {
      if (organizationId !== "org-a" || subscriptionId !== "sub-a" || !events.has(idempotencyKey)) return null;
      return { status, version };
    },
    async findForOrganization(organizationId, subscriptionId) {
      if (organizationId !== "org-a" || subscriptionId !== "sub-a") return null;
      return { id: subscriptionId, organizationId, status, version };
    },
    async commitTransition(input) {
      if (events.has(input.idempotencyKey)) return { status, version, replayed: true };
      if (input.expectedStatus !== status || input.expectedVersion !== version) throw new SubscriptionConcurrencyError();
      events.add(input.idempotencyKey);
      status = input.nextStatus;
      version += 1;
      this.writes += 1;
      return { status, version, replayed: false };
    },
  };
}

test("lifecycle service scopes subscription lookup by organization", async () => {
  const store = memoryStore();
  const service = new SubscriptionLifecycleService(store);
  await assert.rejects(() => service.transition({
    organizationId: "org-b", subscriptionId: "sub-a", targetStatus: "ACTIVE",
    expectedVersion: 1, idempotencyKey: "event-1",
    context: { source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY },
  }), SubscriptionNotFoundError);
  assert.equal(store.writes, 0);
});

test("lifecycle service commits verified state transitions once", async () => {
  const store = memoryStore();
  const service = new SubscriptionLifecycleService(store);
  const input = {
    organizationId: "org-a", subscriptionId: "sub-a", targetStatus: "ACTIVE" as const,
    expectedVersion: 1, idempotencyKey: "event-1",
    context: { source: "PROVIDER_WEBHOOK" as const, providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY },
  };
  assert.deepEqual(await service.transition(input), { status: "ACTIVE", version: 2, replayed: false });
  assert.deepEqual(await service.transition(input), { status: "ACTIVE", version: 2, replayed: true });
  assert.equal(store.writes, 1);
});

test("lifecycle service rejects stale optimistic versions", async () => {
  const service = new SubscriptionLifecycleService(memoryStore());
  await assert.rejects(() => service.transition({
    organizationId: "org-a", subscriptionId: "sub-a", targetStatus: "ACTIVE",
    expectedVersion: 2, idempotencyKey: "event-1",
    context: { source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY },
  }), SubscriptionConcurrencyError);
});

test("lifecycle service requires a non-empty idempotency key", async () => {
  const service = new SubscriptionLifecycleService(memoryStore());
  await assert.rejects(() => service.transition({
    organizationId: "org-a", subscriptionId: "sub-a", targetStatus: "ACTIVE",
    expectedVersion: 1, idempotencyKey: " ",
    context: { source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY },
  }), /idempotency key/);
});

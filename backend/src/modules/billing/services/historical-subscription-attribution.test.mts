import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { RazorpayAdapterMockUpgradeService } from "./razorpay-adapter-mock-upgrade.service.mts";

function fixture() {
  const statements: string[] = [];
  const client = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("FROM billing_upgrade_synthetic_operations o")) return { rows: [{
        organizationId: "org-a", operationId: "operation-a", replacementSubscriptionId: "sub_replacement",
        sourcePlanId: "plan_source", replacementStatus: "ACTIVE", executionClass: "RAZORPAY_ADAPTER_MOCK",
      }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  } as unknown as PoolClient;
  const service = new RazorpayAdapterMockUpgradeService({} as Pool, {} as never, true);
  return { service, client, statements };
}

test("late source cancellation is durably attributed without changing replacement entitlement", async () => {
  const { service, client, statements } = fixture();
  const handled = await service.handleHistoricalSubscriptionEvent(client, {
    providerEventId: "event-source-cancel", eventType: "subscription.cancelled", providerCreatedAt: new Date("2026-11-29T10:00:00Z"),
  }, { subscriptionId: "sub_source", status: "cancelled", planId: "plan_source" });

  assert.equal(handled, true);
  assert.equal(statements.length, 3);
  assert.match(statements[0]!, /SOURCE_CANCELLATION/);
  assert.match(statements[1]!, /UPDATE billing_upgrade_synthetic_provider_steps/);
  assert.match(statements[2]!, /HISTORICAL_SOURCE_CANCELLATION_ATTRIBUTED/);
  assert.ok(statements.every((sql) => !/UPDATE organization_subscriptions|UPDATE organizations/i.test(sql)));
});

test("unknown, non-cancellation, and unverified source state are not attributed", async () => {
  const { service, client, statements } = fixture();
  assert.equal(await service.handleHistoricalSubscriptionEvent(client, {
    providerEventId: "event-unknown", eventType: "subscription.cancelled", providerCreatedAt: new Date(),
  }, { subscriptionId: "sub_source", status: "active", planId: "plan_source" }), false);
  assert.equal(await service.handleHistoricalSubscriptionEvent(client, {
    providerEventId: "event-other", eventType: "subscription.paused", providerCreatedAt: new Date(),
  }, { subscriptionId: "sub_source", status: "cancelled", planId: "plan_source" }), false);
  assert.equal(statements.length, 0);
});

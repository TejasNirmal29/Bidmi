import assert from "node:assert/strict";
import test from "node:test";
import { PlatformBillingRepository } from "./platform-billing.repository.mts";

function createRecordingPool() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  return {
    calls,
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql: String(sql), values });
      return { rows: [], rowCount: 0 };
    },
  };
}

test("platform operations list is bounded, Core-only, and omits provider identifiers", async () => {
  const database = createRecordingPool();
  const repository = new PlatformBillingRepository(database as never);
  const result = await repository.listOperations({ limit: 25, offset: 50, search: "Acme", status: "AMBIGUOUS" });
  assert.deepEqual(result, { items: [], total: 0, limit: 25, offset: 50 });
  assert.equal(database.calls.length, 2);
  for (const call of database.calls) {
    assert.match(call.sql, /b\.product='BIDMI_CORE'/);
    assert.doesNotMatch(call.sql, /providerObjectId|targetProviderObjectId|idempotencyKey|requestFingerprint/i);
    assert.deepEqual(call.values, ["AMBIGUOUS", "%Acme%", 25, 50].slice(0, call.values.length));
  }
});

test("webhook platform view selects safe processing metadata without request payloads", async () => {
  const database = createRecordingPool();
  const repository = new PlatformBillingRepository(database as never);
  await repository.listWebhooks({ limit: 10, offset: 0 });
  assert.equal(database.calls.length, 2);
  for (const call of database.calls) {
    assert.match(call.sql, /eventType/);
    assert.doesNotMatch(call.sql, /payload|rawBodySha256|providerEventId/i);
  }
});

test("manual operation detail never selects provider IDs or raw payload", async () => {
  const database = createRecordingPool();
  const repository = new PlatformBillingRepository(database as never);
  await repository.getOperationDetail("00000000-0000-4000-8000-000000000001");
  const selectedFields = database.calls[0]!.sql.split("FROM")[0] ?? "";
  assert.doesNotMatch(selectedFields, /providerObjectId|targetProviderObjectId|requestFingerprint|idempotencyKey/i);
  assert.match(database.calls[0]!.sql, /b\.product='BIDMI_CORE'/);
});

test("Platform Billing separates local subscription state from matching stored provider snapshot", async () => {
  const database = createRecordingPool();
  const repository = new PlatformBillingRepository(database as never);
  await repository.listSubscriptions({ limit: 20, offset: 0 });
  await repository.getSubscriptionDetail("subscription-id");
  const queries = [database.calls[0]!.sql, database.calls[2]!.sql];
  for (const sql of queries) {
    assert.match(sql, /AS "providerStatus"/);
    assert.match(sql, /AS "providerChargeAt"/);
    assert.match(sql, /AS "providerSnapshotVerifiedAt"/);
    assert.match(sql, /providerSnapshotSubscriptionId"=s\."razorpaySubscriptionId"/);
  }
  assert.doesNotMatch(database.calls[0]!.sql, /providerSnapshotSubscriptionId"<>/);
});

test("Platform Billing audit includes global plan pricing decisions without exposing audit payloads", async () => {
  const database = createRecordingPool();
  const repository = new PlatformBillingRepository(database as never);
  const result = await repository.listAudit({ limit: 30, offset: 10, search: "PlanPrice" });
  assert.deepEqual(result, { items: [], total: 0, limit: 30, offset: 10 });
  assert.equal(database.calls.length, 2);
  for (const call of database.calls) {
    assert.match(call.sql, /FROM audit_logs a/);
    assert.match(call.sql, /a\."organizationId" IS NULL AND a\."entityType"='PlanPrice'/);
    assert.match(call.sql, /PLATFORM_BILLING_PRICE_APPROVED/);
    assert.match(call.sql, /PLATFORM_BILLING_PRICE_REJECTED/);
    assert.doesNotMatch(call.sql, /changePayload|description|ipAddress|userAgent/i);
  }
  assert.deepEqual(database.calls[0]!.values, ["%PlanPrice%", 30, 10]);
});

import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { assertBillingWebhookPersistenceReady } from "./webhook-persistence-readiness.mts";

test("webhook persistence readiness checks inbox schema and quarantine status before mounting", async () => {
  const statements: string[] = [];
  const pool = { query: async (sql: string) => {
    statements.push(sql);
    return { rows: statements.length <= 2 ? [{ exists: true }] : [] };
  } };
  await assertBillingWebhookPersistenceReady(pool as unknown as Pick<Pool, "query">);
  assert.equal(statements.length, 4);
  assert.match(statements[2]!, /"leaseToken"/);
  assert.match(statements[3]!, /QUARANTINED/);
});

test("webhook persistence readiness fails closed if the inbox migration is absent", async () => {
  let callCount = 0;
  const pool = { query: async () => { callCount += 1; return { rows: [{ exists: false }] }; } };
  await assert.rejects(assertBillingWebhookPersistenceReady(pool as unknown as Pick<Pool, "query">), /inbox migration is not installed/);
  assert.equal(callCount, 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { PostgresTrialEnrollmentRepository } from "./trial-enrollment.repository.mts";

test("a signup-created historical trial consumes the organization's single-trial allowance", async () => {
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      statements.push(sql);
      if (sql.includes('SELECT id FROM users')) return { rowCount: 1, rows: [{ id: "buyer-admin" }] };
      if (sql.includes('SELECT s.id,p.code')) return { rowCount: 0, rows: [] };
      if (sql.includes('SELECT o.id,o."planId"')) return { rowCount: 1, rows: [{ id: "org-test", planId: "onboarding-plan" }] };
      if (sql.includes('SELECT p.id AS "planId",tc.id AS "catalogId"')) return { rowCount: 1, rows: [{ planId: "basic-plan", catalogId: "basic-trial-v1" }] };
      if (sql.includes('SELECT id FROM billing_customers')) return { rowCount: 1, rows: [{ id: "billing-customer" }] };
      if (sql.includes('INSERT INTO organization_subscriptions')) return { rowCount: 1, rows: [{ trialEndsAt: new Date("2026-12-10T00:00:00.000Z") }] };
      if (sql.includes('UPDATE organizations SET')) return { rowCount: 1, rows: [] };
      if (sql.includes('SELECT count(*)::int AS count')) return { rowCount: 1, rows: [{ count: 2 }] };
      return { rowCount: 1, rows: [] };
    },
    release() {},
  };
  const database = { connect: async () => client } as unknown as Pool;
  const repository = new PostgresTrialEnrollmentRepository(database);

  await assert.rejects(() => repository.enrollTrial({
    organizationId: "org-test",
    actorUserId: "buyer-admin",
    planCode: "BASIC",
    interval: "MONTH",
    idempotencyKey: "trial-second-attempt",
    catalog: { code: "BASIC_FREE_TRIAL", version: 1, policyVersion: "v1", trialDecisionRef: "trial-ref", entitlementDecisionRef: "entitlement-ref", catalogDecisionRef: "catalog-ref", decouplingDecisionRef: "decouple-ref", durationDays: 30, perOrganizationLimit: 1 },
  }), /reached the approved trial limit/);

  const usageQuery = statements.find((sql) => sql.includes('SELECT count(*)::int AS count'));
  assert.match(usageQuery ?? "", /s\."trialEndsAt" IS NOT NULL/);
  assert.ok(!/subscription_history|h\.source/.test(usageQuery ?? ""));
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.includes("COMMIT"));
});

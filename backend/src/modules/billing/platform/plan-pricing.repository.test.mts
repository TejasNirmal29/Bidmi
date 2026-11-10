import assert from "node:assert/strict";
import { test } from "node:test";
import { PlatformPlanPricingRepository } from "./plan-pricing.repository.mts";

function fakePool(handler: (sql: string, values?: unknown[]) => { rows?: unknown[]; rowCount?: number }) {
  const statements: Array<{ sql: string; values?: unknown[] }> = [];
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      statements.push({ sql, values });
      return handler(sql, values) as never;
    },
    release: () => undefined,
  };
  const pool = {
    connect: async () => client,
    query: async (sql: string, values?: unknown[]) => {
      statements.push({ sql, values });
      return handler(sql, values) as never;
    },
  };
  return { repository: new PlatformPlanPricingRepository(pool as never), statements };
}

test("price draft creation is serialized, versioned, non-approved, provider-unlinked, and audited", async () => {
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT id FROM plans")) return { rows: [{ id: "business-plan" }], rowCount: 1 };
    if (sql.includes("SELECT id,version FROM plan_prices")) return { rows: [], rowCount: 0 };
    if (sql.includes("COALESCE(max(version)")) return { rows: [{ nextVersion: 3 }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const result = await repository.createDraft({ planCode: "BUSINESS", interval: "YEAR", amountMinor: 5_999_000 }, { userId: "admin-user" });
  assert.equal(result.version, 3);
  const advisory = statements.find((item) => item.sql.includes("pg_advisory_xact_lock"));
  assert.ok(advisory);
  const insert = statements.find((item) => item.sql.includes("INSERT INTO plan_prices"));
  assert.ok(insert);
  assert.match(insert.sql, /\$5,false,NULL,NULL,NULL,NULL/);
  assert.equal((insert.values?.[4]), 5_999_000);
  assert.equal(insert.values?.length, 5);
  const audit = statements.find((item) => item.sql.includes("PLATFORM_BILLING_PRICE_DRAFT_CREATED"));
  assert.ok(audit);
  assert.equal(JSON.parse(String(audit.values?.[4])).taxPolicyStatus, "PENDING_FINANCE_APPROVAL");
  assert.equal(statements.at(-1)?.sql, "COMMIT");
});

test("same unapproved price draft is idempotently reused", async () => {
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT id FROM plans")) return { rows: [{ id: "business-plan" }], rowCount: 1 };
    if (sql.includes("SELECT id,version FROM plan_prices")) return { rows: [{ id: "existing-draft", version: 2 }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const result = await repository.createDraft({ planCode: "BUSINESS", interval: "MONTH", amountMinor: 599_900 }, { userId: "admin-user" });
  assert.deepEqual(result, { id: "existing-draft", version: 2, reused: true });
  assert.equal(statements.some((item) => item.sql.includes("INSERT INTO plan_prices")), false);
  assert.equal(statements.some((item) => item.sql.includes("INSERT INTO audit_logs")), false);
});

test("approval submission records a request but never approves or links the price", async () => {
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT pp.id")) return { rows: [{ id: "price-id", planCode: "ENTERPRISE", interval: "MONTH", amountMinor: 1_499_900, isApproved: false, razorpayPlanId: null }], rowCount: 1 };
    if (sql.includes("SELECT id FROM audit_logs")) return { rows: [], rowCount: 0 };
    return { rows: [], rowCount: 0 };
  });
  const result = await repository.submitForApproval("price-id", { userId: "admin-user" }, "Commercial team review requested");
  assert.equal(result.status, "PENDING_APPROVAL");
  assert.ok(statements.some((item) => item.sql.includes("PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED")));
  assert.equal(statements.some((item) => /UPDATE\s+plan_prices/i.test(item.sql)), false);
  assert.equal(statements.at(-1)?.sql, "COMMIT");
});

test("submitted price approval is maker-checker, policy-matched, transactional, and append-only audited", async () => {
  const price = { id: "price-id", planId: "plan-id", planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR", isApproved: false, razorpayPlanId: null, effectiveFrom: null };
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT p.code AS \"planCode\",pp.interval::text AS interval")) return { rows: [{ planCode: "BASIC", interval: "MONTH" }], rowCount: 1 };
    if (sql.includes("FOR UPDATE OF pp")) return { rows: [price], rowCount: 1 };
    if (sql.includes("FROM audit_logs") && sql.includes("PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED")) return { rows: [{ action: "PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED", performedByUserId: "submitter" }], rowCount: 1 };
    if (sql.includes('UPDATE plan_prices SET "isApproved"=true')) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const result = await repository.reviewSubmittedPrice("price-id", { userId: "reviewer" }, {
    decision: "APPROVE", reason: "Owner-approved Test Mode price", approvalRef: "commercial-approval.md",
    expectedPrice: { planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR" },
  });
  assert.equal(result.status, "APPROVED_UNLINKED");
  assert.ok(statements.some((item) => item.sql.includes("pg_advisory_xact_lock")));
  assert.ok(statements.some((item) => item.sql.includes('UPDATE plan_prices SET "isApproved"=true')));
  const event = statements.find((item) => item.values?.includes("PLATFORM_BILLING_PRICE_APPROVED"));
  assert.ok(event);
  assert.equal(JSON.parse(String(event.values?.[5])).approvalRef, "commercial-approval.md");
  assert.equal(JSON.parse(String(event.values?.[5])).providerPlanLinked, false);
  assert.equal(statements.at(-1)?.sql, "COMMIT");
});

test("price submitter cannot approve their own submission", async () => {
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT p.code AS \"planCode\",pp.interval::text AS interval")) return { rows: [{ planCode: "BASIC", interval: "MONTH" }], rowCount: 1 };
    if (sql.includes("FOR UPDATE OF pp")) return { rows: [{ id: "price-id", planId: "plan-id", planCode: "BASIC", interval: "MONTH", amountMinor: 100, currency: "INR", isApproved: false, razorpayPlanId: null, effectiveFrom: null }], rowCount: 1 };
    if (sql.includes("FROM audit_logs") && sql.includes("PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED")) return { rows: [{ action: "PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED", performedByUserId: "same-user" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  await assert.rejects(repository.reviewSubmittedPrice("price-id", { userId: "same-user" }, { decision: "REJECT", reason: "Needs independent review" }), /cannot approve or reject/);
  assert.equal(statements.some((item) => /UPDATE\s+plan_prices/i.test(item.sql)), false);
  assert.equal(statements.at(-1)?.sql, "ROLLBACK");
});

test("rejected submitted prices are immutable and cannot be resubmitted", async () => {
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT pp.id")) return { rows: [{ id: "price-id", planCode: "BASIC", interval: "MONTH", amountMinor: 100, isApproved: false, razorpayPlanId: null }], rowCount: 1 };
    if (sql.includes("PLATFORM_BILLING_PRICE_APPROVED")) return { rows: [{ id: "decision" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  await assert.rejects(repository.submitForApproval("price-id", { userId: "submitter" }, "Submit this revised price"), /immutable/);
  assert.equal(statements.some((item) => item.sql.includes("PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED")), false);
  assert.equal(statements.at(-1)?.sql, "ROLLBACK");
});

test("provider linking is local, unique, policy-bound and leaves provider verification pending", async () => {
  const price = { id: "price-id", planId: "plan-id", planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR", isApproved: true, razorpayPlanId: null, effectiveFrom: null };
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT p.code AS \"planCode\",pp.interval::text AS interval")) return { rows: [{ planCode: "BASIC", interval: "MONTH" }], rowCount: 1 };
    if (sql.includes("FOR UPDATE OF pp")) return { rows: [price], rowCount: 1 };
    if (sql.includes("action='PLATFORM_BILLING_PRICE_APPROVED'")) return { rows: [{ changePayload: { approvalRef: "commercial-approval.md" } }], rowCount: 1 };
    if (sql.includes('UPDATE plan_prices SET "razorpayPlanId"')) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const result = await repository.linkProviderPlan("price-id", { userId: "linker" }, {
    razorpayPlanId: "plan_candidate", approvalRef: "owner-test-auth.md", commercialApprovalRef: "commercial-approval.md",
    expectedPrice: { planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR" },
  });
  assert.equal(result.status, "LINKED_UNVERIFIED");
  assert.ok(statements.some((item) => item.sql.includes('"razorpayPlanId"=$2,"effectiveFrom"=now()')));
  const event = statements.find((item) => item.sql.includes("PLATFORM_BILLING_PRICE_PROVIDER_LINKED") && item.sql.includes("INSERT INTO audit_logs"));
  assert.ok(event);
  const payload = JSON.parse(String(event.values?.[4]));
  assert.equal(payload.providerVerified, false);
  assert.equal(payload.providerEnvironment, "razorpay_test");
  assert.equal(statements.at(-1)?.sql, "COMMIT");
});

test("concurrent duplicate provider Plan ID is rejected by the unique constraint and rolled back", async () => {
  const price = { id: "price-id", planId: "plan-id", planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR", isApproved: true, razorpayPlanId: null, effectiveFrom: null };
  const { repository, statements } = fakePool((sql) => {
    if (sql.includes("SELECT p.code AS \"planCode\",pp.interval::text AS interval")) return { rows: [{ planCode: "BASIC", interval: "MONTH" }], rowCount: 1 };
    if (sql.includes("FOR UPDATE OF pp")) return { rows: [price], rowCount: 1 };
    if (sql.includes("action='PLATFORM_BILLING_PRICE_APPROVED'")) return { rows: [{ changePayload: { approvalRef: "commercial-approval.md" } }], rowCount: 1 };
    if (sql.includes("SELECT id FROM plan_prices WHERE \"razorpayPlanId\"")) return { rows: [{ id: "other-price" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  await assert.rejects(repository.linkProviderPlan("price-id", { userId: "linker" }, {
    razorpayPlanId: "plan_already_used", approvalRef: "owner-test-auth.md", commercialApprovalRef: "commercial-approval.md",
    expectedPrice: { planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, currency: "INR" },
  }), /already linked/);
  assert.equal(statements.some((item) => /UPDATE\s+plan_prices/i.test(item.sql)), false);
  assert.equal(statements.at(-1)?.sql, "ROLLBACK");
});

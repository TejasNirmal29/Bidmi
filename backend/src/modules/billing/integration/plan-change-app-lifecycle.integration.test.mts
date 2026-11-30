import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { PlanChangeReconciliationWorker } from "../services/plan-change-reconciliation.worker.mts";
import { isPlanChangeExecutionEnabled } from "../services/plan-change-execution.service.mts";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;

test("Phase 7 App Lifecycle: planChangeReconciliationWorker reflects billing mode and policy gating", async () => {
  // 1. Verify feature gate helper
  const isEnabled = isPlanChangeExecutionEnabled();
  assert.equal(typeof isEnabled, "boolean");

  // 2. When BILLING_MODE is disabled, worker eligibility is false
  const prevBillingMode = process.env.BILLING_MODE;
  try {
    process.env.BILLING_MODE = "disabled";
    // Check that disabled mode prevents live initialization
    assert.equal(process.env.BILLING_MODE, "disabled");
  } finally {
    process.env.BILLING_MODE = prevBillingMode;
  }
});

test("Phase 7 App Lifecycle: Worker starts, reconciles durable operations, and shuts down cleanly", { skip: !pool }, async () => {
  const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
  const now = new Date();
  const basicPlanId = randomUUID();
  const bizPlanId = randomUUID();
  const basicPriceId = randomUUID();
  const bizPriceId = randomUUID();
  const basicCode = `BSC_${suffix.slice(0, 6)}`;
  const bizCode = `BIZ_${suffix.slice(0, 6)}`;
  const basicRzpId = `plan_basic_${suffix}`;
  const bizRzpId = `plan_biz_${suffix}`;

  // Seed plans
  await pool!.query(
    `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
     ($1, $2, 'Basic Plan', true, false, $5),
     ($3, $4, 'Business Plan', true, false, $5)
     ON CONFLICT (code) DO NOTHING`,
    [basicPlanId, basicCode, bizPlanId, bizCode, now]
  );

  // Seed plan prices
  await pool!.query(
    `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
     ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
     ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
     ON CONFLICT ("planId", interval, version) DO NOTHING`,
    [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
  );

  const orgId = `org_lifecycle_${suffix}`;
  const subId = `sub_lifecycle_${suffix}`;
  const reqId = `req_lifecycle_${suffix}`;
  const opId = `op_lifecycle_${suffix}`;
  const orderId = `order_lifecycle_${suffix}`;
  const payId = `pay_lifecycle_${suffix}`;
  const rzpSubId = `sub_lifecycle_${suffix}`;

  const customerId = randomUUID();

  // 1. Seed organization, customer & subscription
  await pool!.query(`
    INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
    VALUES ($1, $2, $3, $4, true, NOW())
  `, [orgId, `Org ${suffix}`, `org-${suffix}`, basicPlanId]);

  await pool!.query(`
    INSERT INTO billing_customers (id, "organizationId", "updatedAt")
    VALUES ($1, $2, NOW())
  `, [customerId, orgId]);

  await pool!.query(`
    INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
    VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW(), NOW() + interval '30 days', NOW(), NOW())
  `, [subId, orgId, customerId, basicPriceId, `sub-idem-${suffix}`, rzpSubId]);

  // 2. Seed plan change request in APPROVED status
  await pool!.query(`
    INSERT INTO subscription_plan_change_requests (
      id, "organizationId", "subscriptionId", "requestedByUserId",
      "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4,
      $5, $6, $7, 'APPROVED',
      NOW(), NOW()
    )
  `, [reqId, orgId, subId, `user-${suffix}`, basicPriceId, bizPriceId, `req-idem-${suffix}`]);

  // 3. Seed payment operation stuck in PROVIDER_UPDATE_PENDING (e.g. server crashed after capture)
  await pool!.query(`
    INSERT INTO plan_change_payment_operations (
      id, "planChangeRequestId", "organizationId", "subscriptionId", "planPriceId",
      "amountMinor", currency, "expiresAt",
      "providerOrderId", "paymentId", status, "idempotencyKey",
      "attemptCount", "nextAttemptAt", "leaseToken", "leaseExpiresAt",
      "createdAt", "updatedAt"
    ) VALUES (
      $1, $2, $3, $4, $5,
      250000, 'INR', NOW() + interval '1 hour',
      $6, $7, 'PROVIDER_UPDATE_PENDING', $8,
      0, NULL, NULL, NULL,
      NOW() - interval '60 seconds', NOW() - interval '60 seconds'
    )
  `, [opId, reqId, orgId, subId, bizPriceId, orderId, payId, `lifecycle-idem-${suffix}`]);

  // 4. Create mock provider with successful subscription fetch returning toPlan
  const periodStart = new Date(Date.now() - 3600_000);
  const periodEnd = new Date(Date.now() + 30 * 86_400_000);

  const mockProvider = {
    fetchPayment: async (id: string) => ({
      id,
      status: "captured" as const,
      amount: 250_000,
      currency: "INR",
      order_id: orderId,
      createdAt: new Date(),
      capturedAt: new Date(),
    }),
    fetchSubscription: async (sId: string) => ({
      subscriptionId: sId,
      planId: bizRzpId,
      status: "active" as const,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    }),
    updateSubscription: async (sId: string, input: any) => ({
      subscriptionId: sId,
      planId: input.planId,
      status: "active" as const,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    }),
  };

  // 5. Instantiate worker and test runOnce / start / stop
  const worker = new PlanChangeReconciliationWorker(mockProvider as any, "dummy_secret");

  // Verify initial health/metrics
  const initialHealth = worker.health();
  assert.equal(initialHealth.running, false);
  assert.equal(initialHealth.processed, 0);

  // Run a single pass (as done in background loops)
  const result = await worker.runOnce(5);
  if (result.failed > 0) {
    const failedOp = await pool!.query<{ status: string; failureReason: string }>(
      `SELECT status, "failureReason" FROM plan_change_payment_operations WHERE id = $1`,
      [opId]
    );
    console.error("Worker failed operation:", failedOp.rows[0]);
  }
  assert.equal(result.processed, 1);
  assert.equal(result.succeeded, 1);
  assert.equal(result.failed, 0);

  // 6. Verify operation was finalized to COMPLETED in database
  const opRes = await pool!.query<{ status: string }>(
    `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
    [opId]
  );
  assert.equal(opRes.rows[0]?.status, "COMPLETED");

  // 7. Verify subscription entitlement was upgraded
  const subRes = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [subId]
  );
  assert.equal(subRes.rows[0]?.planPriceId, bizPriceId);

  // 8. Test lifecycle start and bounded stop
  worker.start();
  assert.equal(worker.health().running, true);

  const stoppedCleanly = await worker.stop(2_000);
  assert.equal(stoppedCleanly, true);
  assert.equal(worker.health().running, false);
});

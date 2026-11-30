import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import { UpgradeReconciliationWorker } from "../services/upgrade-reconciliation.worker.mts";
import { PostgresUpgradeExecutionJournalRepository } from "../services/upgrade-execution-journal.repository.mts";

test("Tenant-scoped reconciliation rejects cross-tenant operationId and reconciles own-org operation", async (t) => {
  t.after(async () => {
    await shutdownDb();
  });

  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  const subId = randomUUID();
  const quoteId = randomUUID();
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);
  const expiresAt = new Date(now.getTime() + 10 * 60_000);

  const basicPlanId = randomUUID();
  const bizPlanId = randomUUID();
  const basicPriceId = randomUUID();
  const bizPriceId = randomUUID();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BASIC',$3,$5),($2,'BUSINESS',$4,$5)
    ON CONFLICT (code) DO NOTHING`, [basicPlanId, bizPlanId, `Reconcile Basic ${orgId.slice(0, 6)}`, `Reconcile Business ${orgId.slice(0, 6)}`, now]);
  const plans = await pool.query<{ id: string; code: string }>(`SELECT id,code FROM plans WHERE code IN ('BASIC','BUSINESS')`);
  const basicId = plans.rows.find((item) => item.code === "BASIC")!.id;
  const businessId = plans.rows.find((item) => item.code === "BUSINESS")!.id;
  await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES
    ($1,$2,990001,'MONTH','INR',1180000,TRUE,$3,$4,$4),($5,$6,990001,'MONTH','INR',2360000,TRUE,$7,$4,$4)`,
  [basicPriceId, basicId, `plan_rec_basic_${orgId.slice(0, 8)}`, new Date(now.getTime() - 86_400_000), bizPriceId, businessId, `plan_rec_biz_${orgId.slice(0, 8)}`]);

  await pool.query(
    `INSERT INTO organizations (id, name, slug, "planId", "updatedAt") VALUES ($1, $2, $3, $4, $5)`,
    [orgId, `Rec QA ${orgId.slice(0, 6)}`, `rec-qa-${orgId.slice(0, 8)}`, basicId, now],
  );
  const bcId = randomUUID();
  await pool.query(
    `INSERT INTO billing_customers (id, "organizationId", "contactEmail", "updatedAt") VALUES ($1, $2, 'rec@example.com', $3)`,
    [bcId, orgId, now],
  );
  await pool.query(
    `INSERT INTO organization_subscriptions (
      id, "organizationId", "billingCustomerId", "planPriceId", status, "idempotencyKey",
      "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "updatedAt"
    ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7, $8, $9)`,
    [subId, orgId, bcId, basicPriceId, `sub-${subId}`, `sub_rzp_${subId.slice(0, 8)}`, now, periodEnd, now],
  );
  await pool.query(
    `INSERT INTO billing_upgrade_quotes (
      id, "organizationId", "subscriptionId", "sourcePlanPriceId", "destinationPlanPriceId",
      "idempotencyKey", "requestFingerprint", "policyVersion", "catalogVersion", currency,
      "sourcePeriodStart", "sourcePeriodEnd", "quotedAt", "expiresAt",
      "sourcePaidAmountMinor", "sourceUnusedValueMinor", "destinationPeriodMinor",
      "destinationRemainderMinor", "proposedDifferenceMinor", "proposedPayableMinor",
      snapshot, authoritative, chargeable, status
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, 'V1', 'CAT_V1', 'INR',
      $8, $9, $8, $10, 1180000, 590000, 2360000, 1180000, 590000, 590000,
      '{}'::jsonb, FALSE, FALSE, 'DEMONSTRATION'
    )`,
    [quoteId, orgId, subId, basicPriceId, bizPriceId, `q-${quoteId}`, `fp-${quoteId}`, now, periodEnd, expiresAt],
  );

  const journal = new PostgresUpgradeExecutionJournalRepository(pool, true);
  const prep = await journal.createPreparation({
    organizationId: orgId,
    subscriptionId: subId,
    quoteId,
    idempotencyKey: `idem-${randomUUID()}`,
    sourceProviderSubscriptionId: `sub_rzp_${subId.slice(0, 8)}`,
    sourcePlanId: "BASIC",
    destinationPlanId: "plan_biz_month",
    paymentMethod: "card",
    consentVersion: "v1",
    policyVersion: "V1",
    consent: {},
  });

  const requestedProviderIds: string[] = [];
  const worker = new UpgradeReconciliationWorker(
    pool,
    {
      async fetchSubscription(id) {
        requestedProviderIds.push(id);
        return { providerSubscriptionId: id, planId: "plan_biz_month", status: "active" };
      },
    },
    true,
  );

  // Cross-tenant rejection
  const crossTenant = await worker.reconcileSingleOperation(otherOrgId, prep.id);
  assert.deepEqual(crossTenant, { inspected: false, status: "NOT_FOUND" });
  assert.deepEqual(requestedProviderIds, [], "cross-tenant lookup must not call the provider");

  // Own-tenant reconciliation
  const ownTenant = await worker.reconcileSingleOperation(orgId, prep.id);
  assert.deepEqual(ownTenant, { inspected: true, status: "active" });
  assert.deepEqual(requestedProviderIds, [`sub_rzp_${subId.slice(0, 8)}`], "reconciliation must fetch the provider subscription ID, not the local DB UUID");

  // The batch worker uses the same provider ID fields and is explicitly an
  // inspection pass: a subscription GET alone cannot finalize the operation.
  await pool.query(`UPDATE billing_upgrade_execution_operations SET status='PREPARED' WHERE id=$1 AND "organizationId"=$2`, [prep.id, orgId]);
  await pool.query(`UPDATE billing_upgrade_execution_operations SET status='REPLACEMENT_CREATE_PENDING' WHERE id=$1 AND "organizationId"=$2`, [prep.id, orgId]);
  await pool.query(`UPDATE billing_upgrade_execution_operations SET status='RECONCILIATION_REQUIRED' WHERE id=$1 AND "organizationId"=$2`, [prep.id, orgId]);
  const batch = await worker.runOnce(10);
  assert.deepEqual(batch, { scanned: 1, inspected: 1, skipped: 0 });
  assert.deepEqual(requestedProviderIds, [`sub_rzp_${subId.slice(0, 8)}`, `sub_rzp_${subId.slice(0, 8)}`]);
  const persisted = await pool.query<{ status: string }>(`SELECT status FROM billing_upgrade_execution_operations WHERE id=$1 AND "organizationId"=$2`, [prep.id, orgId]);
  assert.equal(persisted.rows[0]?.status, "RECONCILIATION_REQUIRED", "read-only provider inspection must not claim financial finalization");
});

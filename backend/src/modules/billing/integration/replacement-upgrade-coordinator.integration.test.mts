import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import { ReplacementUpgradeCoordinatorService } from "../services/replacement-upgrade-coordinator.service.mts";
import { UpgradeReconciliationWorker } from "../services/upgrade-reconciliation.worker.mts";
import {
  PostgresUpgradeCreditReservationAdapter,
  PostgresUpgradeEntitlementActivationAdapter,
  PostgresUpgradeInvoiceAdapter,
} from "../repositories/upgrade-financial-execution.repository.mts";

async function seedUpgradeFixture() {
  const orgId = randomUUID();
  const userId = randomUUID();
  const subId = randomUUID();
  const quoteId = randomUUID();
  const attrId = randomUUID();
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);
  const expiresAt = new Date(now.getTime() + 10 * 60_000);

  // A fresh migration deploy intentionally does not seed commercial catalog
  // rows. Keep this integration fixture self-contained and synthetic instead
  // of relying on catalog data left by a developer database or another suite.
  await pool.query(
    `INSERT INTO plans (id, code, name, "updatedAt") VALUES
      ($1, 'BASIC', 'Synthetic Basic', $3),
      ($2, 'BUSINESS', 'Synthetic Business', $3)
     ON CONFLICT (code) DO NOTHING`,
    [randomUUID(), randomUUID(), now],
  );
  const basicPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BASIC' LIMIT 1`);
  const bizPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BUSINESS' LIMIT 1`);
  assert.ok(basicPlan.rows[0], "Synthetic BASIC catalog plan must exist");
  assert.ok(bizPlan.rows[0], "Synthetic BUSINESS catalog plan must exist");

  await pool.query(
    `INSERT INTO organizations (id, name, slug, "planId", "updatedAt") VALUES ($1, $2, $3, $4, $5)`,
    [orgId, `Repl QA ${orgId.slice(0, 6)}`, `repl-qa-${orgId.slice(0, 8)}`, basicPlan.rows[0]!.id, now],
  );
  await pool.query(
    `INSERT INTO users (id, email, name, "passwordHash", role, "buyerPermission", "organizationId", "updatedAt")
     VALUES ($1, $2, 'QA Admin', 'hash', 'BUYER', 'PROCUREMENT_ADMIN', $3, $4)`,
    [userId, `qa-${userId.slice(0, 8)}@example.com`, orgId, now],
  );
  await pool.query(
    `INSERT INTO plan_prices (id, "planId", version, interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", "updatedAt")
     VALUES ($1, $2, 910001, 'MONTH'::"BillingInterval", 'INR', 1180000, TRUE, $4, $3, $3)
     ON CONFLICT ("planId", interval, version) DO NOTHING`,
    [randomUUID(), basicPlan.rows[0]!.id, now, `plan_synthetic_basic_${randomUUID()}`],
  );
  await pool.query(
    `INSERT INTO plan_prices (id, "planId", version, interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", "updatedAt")
     VALUES ($1, $2, 910001, 'MONTH'::"BillingInterval", 'INR', 2360000, TRUE, $4, $3, $3)
     ON CONFLICT ("planId", interval, version) DO NOTHING`,
    [randomUUID(), bizPlan.rows[0]!.id, now, `plan_synthetic_biz_${randomUUID()}`],
  );
  const basicPrice = await pool.query<{ id: string }>(
    `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' AND "isApproved" = TRUE LIMIT 1`,
    [basicPlan.rows[0]!.id],
  );
  const bizPrice = await pool.query<{ id: string }>(
    `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' AND "isApproved" = TRUE ORDER BY "effectiveFrom" DESC LIMIT 1`,
    [bizPlan.rows[0]!.id],
  );
  assert.ok(basicPrice.rows[0], "Synthetic approved BASIC monthly price must exist");
  assert.ok(bizPrice.rows[0], "Synthetic approved BUSINESS monthly price must exist");

  const bcId = randomUUID();
  await pool.query(
    `INSERT INTO billing_customers (id, "organizationId", "contactEmail", "updatedAt") VALUES ($1, $2, 'qa@example.com', $3)`,
    [bcId, orgId, now],
  );
  await pool.query(
    `INSERT INTO organization_subscriptions (
      id, "organizationId", "billingCustomerId", "planPriceId", status, "idempotencyKey",
      "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "updatedAt"
    ) VALUES ($1, $2, $3, $4, 'ACTIVE', $5, $6, $7, $8, $9)`,
    [subId, orgId, bcId, basicPrice.rows[0]!.id, `sub-${subId}`, `sub_rzp_${subId.slice(0, 8)}`, now, periodEnd, now],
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
    [quoteId, orgId, subId, basicPrice.rows[0]!.id, bizPrice.rows[0]!.id, `q-${quoteId}`, `fp-${quoteId}`, now, periodEnd, expiresAt],
  );

  const payTxId = randomUUID();
  await pool.query(
    `INSERT INTO payment_transactions (
      id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId",
      "amountMinor", currency, status, "providerCreatedAt", "providerPayload", "updatedAt"
    ) VALUES ($1, $2, $3, $4, $5, 1180000, 'INR', 'SUCCEEDED', $6, '{"status":"captured","method":"card"}'::jsonb, clock_timestamp())`,
    [payTxId, orgId, subId, `ptx-${payTxId}`, `pay_rzp_${payTxId.slice(0, 8)}`, now],
  );

  await pool.query(
    `INSERT INTO billing_upgrade_source_attributions (
      id, "organizationId", "quoteId", "paymentTransactionId", "eligibleAmountMinor",
      currency, "capturedAt", "evidenceSource", "evidenceSnapshot"
    ) VALUES ($1, $2, $3, $4, 1180000, 'INR', $5, 'PROVIDER_API', '{}'::jsonb)`,
    [attrId, orgId, quoteId, payTxId, now],
  );

  return { orgId, userId, subId, quoteId, bizPriceId: bizPrice.rows[0]!.id };
}

test("ReplacementUpgradeCoordinatorService rejects non-authoritative demo quotes before any mutation", async (t) => {
  t.after(async () => {
    await shutdownDb();
  });

  const fixture = await seedUpgradeFixture();
  const creditPort = new PostgresUpgradeCreditReservationAdapter(pool);
  const entitlementPort = new PostgresUpgradeEntitlementActivationAdapter(pool, true);
  const invoicePort = new PostgresUpgradeInvoiceAdapter(pool, true);
  let providerCalls = 0;

  const coordinator = new ReplacementUpgradeCoordinatorService(
    pool,
    {
      async createReplacementSubscription() {
        providerCalls += 1;
        return { replacementSubscriptionId: `sub_repl_${randomUUID().slice(0, 8)}`, shortUrl: null };
      },
      async verifyMandateAuthorization() {
        providerCalls += 1;
        return { authorized: true, paymentId: `pay_repl_${randomUUID().slice(0, 8)}` };
      },
      async cancelOldSubscription() {
        providerCalls += 1;
        return { cancelled: true };
      },
    },
    creditPort,
    entitlementPort,
    invoicePort,
    true,
  );

  await assert.rejects(
    coordinator.executeFromPersistedQuote({
      organizationId: fixture.orgId,
      actorUserId: fixture.userId,
      quoteId: fixture.quoteId,
      idempotencyKey: `idem-${randomUUID()}`,
      expectedQuoteFingerprint: `fp-${fixture.quoteId}`,
      totalCount: 12,
    }),
    /UPGRADE_QUOTE_NOT_AUTHORITATIVE_OR_CHARGEABLE/,
  );
  assert.equal(providerCalls, 0, "non-chargeable demonstration quotes cannot reach a provider mutation");
  const operation = await pool.query(`SELECT id FROM billing_upgrade_execution_operations WHERE "organizationId"=$1`, [fixture.orgId]);
  assert.equal(operation.rowCount, 0, "a rejected demonstration cannot create an execution operation");
  const reservation = await pool.query(`SELECT id FROM billing_upgrade_credit_reservations WHERE "organizationId"=$1`, [fixture.orgId]);
  assert.equal(reservation.rowCount, 0, "a rejected demonstration cannot reserve verified credit");
});

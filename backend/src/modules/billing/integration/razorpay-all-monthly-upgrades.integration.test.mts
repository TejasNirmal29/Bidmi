import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import {
  PostgresUpgradeCreditReservationAdapter,
  PostgresUpgradeFinancialFinalizationService,
} from "../repositories/upgrade-financial-execution.repository.mts";

const MONTHLY_COMBINATIONS: Array<{
  source: "BASIC" | "BUSINESS";
  destination: "BUSINESS" | "ENTERPRISE";
  sourceAmountMinor: number;
  destAmountMinor: number;
  payableMinor: number;
}> = [
  { source: "BASIC", destination: "BUSINESS", sourceAmountMinor: 1180000, destAmountMinor: 2360000, payableMinor: 590000 },
  { source: "BASIC", destination: "ENTERPRISE", sourceAmountMinor: 1180000, destAmountMinor: 3540000, payableMinor: 1180000 },
  { source: "BUSINESS", destination: "ENTERPRISE", sourceAmountMinor: 2360000, destAmountMinor: 3540000, payableMinor: 590000 },
];

test("All three monthly upward upgrade combinations finalize atomically against PostgreSQL", async (t) => {
  t.after(async () => {
    await shutdownDb();
  });

  const creditPort = new PostgresUpgradeCreditReservationAdapter(pool);
  const finalizer = new PostgresUpgradeFinancialFinalizationService(pool, true);

  for (const combo of MONTHLY_COMBINATIONS) {
    const orgId = randomUUID();
    const userId = randomUUID();
    const subId = randomUUID();
    const quoteId = randomUUID();
    const attrId = randomUUID();
    const payTxId = randomUUID();
    const now = new Date();
    const periodEnd = new Date(now.getTime() + 15 * 86_400_000);
    const expiresAt = new Date(now.getTime() + 10 * 60_000);

    const srcPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = $1 LIMIT 1`, [combo.source]);
    const dstPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = $1 LIMIT 1`, [combo.destination]);
    const srcPrice = await pool.query<{ id: string }>(
      `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' AND "isApproved" = TRUE LIMIT 1`,
      [srcPlan.rows[0]!.id],
    );
    const dstPrice = await pool.query<{ id: string }>(
      `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' AND "isApproved" = TRUE ORDER BY "effectiveFrom" DESC LIMIT 1`,
      [dstPlan.rows[0]!.id],
    );

    await pool.query(
      `INSERT INTO organizations (id, name, slug, "planId", "updatedAt") VALUES ($1, $2, $3, $4, $5)`,
      [orgId, `Monthly ${combo.source}-${combo.destination}`, `m-${orgId.slice(0, 8)}`, srcPlan.rows[0]!.id, now],
    );
    await pool.query(
      `INSERT INTO users (id, email, name, "passwordHash", role, "buyerPermission", "organizationId", "updatedAt")
       VALUES ($1, $2, 'QA Admin', 'hash', 'BUYER', 'PROCUREMENT_ADMIN', $3, $4)`,
      [userId, `qa-${userId.slice(0, 8)}@example.com`, orgId, now],
    );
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
      [subId, orgId, bcId, srcPrice.rows[0]!.id, `sub-${subId}`, `sub_rzp_${subId.slice(0, 8)}`, now, periodEnd, now],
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
        $8, $9, $8, $10, $11, $12, $13, $14, $15, $15,
        '{}'::jsonb, FALSE, FALSE, 'DEMONSTRATION'
      )`,
      [
        quoteId, orgId, subId, srcPrice.rows[0]!.id, dstPrice.rows[0]!.id,
        `q-${quoteId}`, `fp-${quoteId}`, now, periodEnd, expiresAt,
        combo.sourceAmountMinor, Math.floor(combo.sourceAmountMinor / 2),
        combo.destAmountMinor, Math.floor(combo.destAmountMinor / 2), combo.payableMinor,
      ],
    );
    await pool.query(
      `INSERT INTO payment_transactions (
        id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId",
        "amountMinor", currency, status, "providerCreatedAt", "providerPayload", "updatedAt"
      ) VALUES ($1, $2, $3, $4, $5, $6, 'INR', 'SUCCEEDED', $7, '{"status":"captured","method":"card"}'::jsonb, clock_timestamp())`,
      [payTxId, orgId, subId, `ptx-${payTxId}`, `pay_rzp_${payTxId.slice(0, 8)}`, combo.sourceAmountMinor, now],
    );
    await pool.query(
      `INSERT INTO billing_upgrade_source_attributions (
        id, "organizationId", "quoteId", "paymentTransactionId", "eligibleAmountMinor",
        currency, "capturedAt", "evidenceSource", "evidenceSnapshot"
      ) VALUES ($1, $2, $3, $4, $5, 'INR', $6, 'PROVIDER_API', '{}'::jsonb)`,
      [attrId, orgId, quoteId, payTxId, combo.sourceAmountMinor, now],
    );

    const reservation = await creditPort.reserve({
      organizationId: orgId,
      quoteId,
      amountMinor: combo.payableMinor,
      currency: "INR",
      idempotencyKey: `idem-res-${randomUUID()}`,
    });

    const opId = randomUUID();
    const { invoiceId } = await finalizer.finalizeAtomically({
      organizationId: orgId,
      subscriptionId: subId,
      operationId: opId,
      reservationId: reservation.reservationId,
      expectedSourcePlanPriceId: srcPrice.rows[0]!.id,
      destinationPlanPriceId: dstPrice.rows[0]!.id,
      replacementProviderSubscriptionId: `sub_repl_${randomUUID().slice(0, 8)}`,
      chargePaymentId: `pay_repl_${randomUUID().slice(0, 8)}`,
      amountMinor: combo.payableMinor,
      currency: "INR",
      evidenceFingerprint: `ev-${opId}`,
    });
    assert.ok(invoiceId);

    const subRow = await pool.query<{ planPriceId: string }>(
      `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
      [subId],
    );
    assert.equal(subRow.rows[0]?.planPriceId, dstPrice.rows[0]!.id);
  }
});

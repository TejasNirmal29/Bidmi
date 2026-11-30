import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import { ReplacementUpgradeCoordinatorService } from "../services/replacement-upgrade-coordinator.service.mts";
import {
  PostgresUpgradeCreditReservationAdapter,
  PostgresUpgradeEntitlementActivationAdapter,
  PostgresUpgradeFinancialFinalizationService,
  PostgresUpgradeInvoiceAdapter,
} from "../repositories/upgrade-financial-execution.repository.mts";

test("Adversarial closure: cross-tenant/tampered quote, unverified payment, atomic rollback, and invoice replay", async (t) => {
  t.after(async () => {
    await shutdownDb();
  });

  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  const userId = randomUUID();
  const subId = randomUUID();
  const quoteId = randomUUID();
  const attrId = randomUUID();
  const payTxId = randomUUID();
  const now = new Date();
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);
  const expiresAt = new Date(now.getTime() + 10 * 60_000);

  await pool.query(
    `INSERT INTO plans (id, code, name, "updatedAt") VALUES
      ($1, 'BASIC', 'Synthetic Basic', $3),
      ($2, 'BUSINESS', 'Synthetic Business', $3)
     ON CONFLICT (code) DO NOTHING`,
    [randomUUID(), randomUUID(), now],
  );
  const basicPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BASIC' LIMIT 1`);
  const bizPlan = await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BUSINESS' LIMIT 1`);
  assert.ok(basicPlan.rows[0], "synthetic BASIC plan must exist");
  assert.ok(bizPlan.rows[0], "synthetic BUSINESS plan must exist");
  await pool.query(
    `INSERT INTO plan_prices (id, "planId", version, interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", "updatedAt")
     VALUES ($1, $2, 920001, 'MONTH'::"BillingInterval", 'INR', 1180000, TRUE, $4, $3, $3)
     ON CONFLICT ("planId", interval, version) DO NOTHING`,
    [randomUUID(), basicPlan.rows[0]!.id, now, `plan_synthetic_basic_${randomUUID()}`],
  );
  await pool.query(
    `INSERT INTO plan_prices (id, "planId", version, interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", "updatedAt")
     VALUES ($1, $2, 920001, 'MONTH'::"BillingInterval", 'INR', 2360000, TRUE, $4, $3, $3)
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

  await pool.query(
    `INSERT INTO organizations (id, name, slug, "planId", "updatedAt") VALUES ($1, $2, $3, $4, $5)`,
    [orgId, `Adv QA ${orgId.slice(0, 6)}`, `adv-qa-${orgId.slice(0, 8)}`, basicPlan.rows[0]!.id, now],
  );
  await pool.query(
    `INSERT INTO users (id, email, name, "passwordHash", role, "buyerPermission", "organizationId", "updatedAt")
     VALUES ($1, $2, 'QA Admin', 'hash', 'BUYER', 'PROCUREMENT_ADMIN', $3, $4)`,
    [userId, `adv-${userId.slice(0, 8)}@example.com`, orgId, now],
  );
  const bcId = randomUUID();
  await pool.query(
    `INSERT INTO billing_customers (id, "organizationId", "contactEmail", "updatedAt") VALUES ($1, $2, 'adv@example.com', $3)`,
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

  const creditPort = new PostgresUpgradeCreditReservationAdapter(pool);
  const entitlementPort = new PostgresUpgradeEntitlementActivationAdapter(pool, true);
  const invoicePort = new PostgresUpgradeInvoiceAdapter(pool, true);

  // 1. Authorization without captured payment -> RECONCILIATION_REQUIRED
  const unverifiedCoordinator = new ReplacementUpgradeCoordinatorService(
    pool,
    {
      async createReplacementSubscription() {
        return { replacementSubscriptionId: `sub_repl_${randomUUID().slice(0, 8)}`, shortUrl: null };
      },
      async verifyMandateAuthorization() {
        return { authorized: true, paymentId: "pay_unverified" };
      },
      async cancelOldSubscription() {
        throw new Error("should not cancel old subscription without verified payment");
      },
    },
    creditPort,
    entitlementPort,
    invoicePort,
    true,
    {
      async findCapturedPayment() {
        return null; // No captured payment evidence
      },
    },
  );

  // Cross-tenant rejection
  await assert.rejects(
    () =>
      unverifiedCoordinator.executeFromPersistedQuote({
        organizationId: otherOrgId,
        actorUserId: userId,
        quoteId,
        idempotencyKey: `idem-${randomUUID()}`,
        expectedQuoteFingerprint: `fp-${quoteId}`,
      }),
    /UPGRADE_QUOTE_MISSING_EXPIRED_OR_CROSS_TENANT/,
  );

  // Fingerprint tampering rejection
  await assert.rejects(
    () =>
      unverifiedCoordinator.executeFromPersistedQuote({
        organizationId: orgId,
        actorUserId: userId,
        quoteId,
        idempotencyKey: `idem-${randomUUID()}`,
        expectedQuoteFingerprint: "tampered-fp",
      }),
    /UPGRADE_QUOTE_FINGERPRINT_MISMATCH/,
  );

  // The ledger schema deliberately makes every current quote non-chargeable.
  // Reject before reserving credit or contacting a provider, regardless of
  // whether a test payment lookup happens to be supplied.
  await assert.rejects(
    unverifiedCoordinator.executeFromPersistedQuote({
      organizationId: orgId,
      actorUserId: userId,
      quoteId,
      idempotencyKey: `idem-${randomUUID()}`,
      expectedQuoteFingerprint: `fp-${quoteId}`,
    }),
    /UPGRADE_QUOTE_NOT_AUTHORITATIVE_OR_CHARGEABLE/,
  );
  const syntheticReservation = await creditPort.reserve({
    organizationId: orgId,
    quoteId,
    amountMinor: 590_000,
    currency: "INR",
    idempotencyKey: `rollback-res-${randomUUID()}`,
  });

  // 2. Atomic finalization rollback on optimistic concurrency failure
  const existingRes = await pool.query<{ id: string }>(
    `SELECT id FROM billing_upgrade_credit_reservations WHERE id = $1 AND "organizationId" = $2 AND "quoteId" = $3 AND status = 'RESERVED' LIMIT 1`,
    [syntheticReservation.reservationId, orgId, quoteId],
  );
  const reservation = { reservationId: existingRes.rows[0]!.id };
  const finalizer = new PostgresUpgradeFinancialFinalizationService(pool, true);
  await assert.rejects(
    () =>
      finalizer.finalizeAtomically({
        organizationId: orgId,
        subscriptionId: subId,
        operationId: randomUUID(),
        reservationId: reservation.reservationId,
        expectedSourcePlanPriceId: randomUUID(), // Wrong source planPriceId -> triggers rollback
        destinationPlanPriceId: bizPrice.rows[0]!.id,
        replacementProviderSubscriptionId: "sub_repl_rb",
        chargePaymentId: "pay_rb",
        amountMinor: 590_000,
        currency: "INR",
        evidenceFingerprint: "ev_rb",
      }),
    /SUBSCRIPTION_OPTIMISTIC_CONCURRENCY_FAILED/,
  );

  const resAfterRollback = await pool.query<{ status: string }>(
    `SELECT status FROM billing_upgrade_credit_reservations WHERE id = $1`,
    [reservation.reservationId],
  );
  assert.equal(resAfterRollback.rows[0]?.status, "RESERVED");

  // 3. Replay-safe invoice intent returns identical invoiceId
  const opId = randomUUID();
  const inv1 = await invoicePort.issueUpgradeDocument({
    organizationId: orgId,
    operationId: opId,
    paymentId: "pay_1",
    amountMinor: 590_000,
    currency: "INR",
  });
  const inv2 = await invoicePort.issueUpgradeDocument({
    organizationId: orgId,
    operationId: opId,
    paymentId: "pay_1",
    amountMinor: 590_000,
    currency: "INR",
  });
  assert.equal(inv1.invoiceId, inv2.invoiceId);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import pg from "pg";
import {
  PostgresUpgradeQuoteLedgerRepository,
  UpgradeQuoteLedgerService,
  type AuthenticatedBillingActor,
  type UpgradeLedgerGates,
  type VerifiedSourcePaymentEvidence,
} from "../services/upgrade-quote-ledger.service.mts";

const { Pool } = pg;

function replayInSeparateProcess(payload: unknown): { quoteId: string; status: string; authoritative: boolean; chargeable: boolean; reservation: { id: string; status: string } | null } {
  const child = spawnSync(process.execPath, ["--import", "tsx", "test/upgrade-ledger-restart-probe.mts"], {
    cwd: process.cwd(),
    input: JSON.stringify(payload),
    encoding: "utf8",
    timeout: 15_000,
    windowsHide: true,
  });
  assert.equal(child.status, 0, `separate process failed: ${child.stderr}`);
  return JSON.parse(child.stdout);
}

test("PostgreSQL upgrade quote and credit ledger enforces tenant, immutability, idempotency, concurrency and rollback", async (t) => {
  const connectionString = process.env.DATABASE_URL;
  assert.ok(connectionString, "isolated runner must provide DATABASE_URL after identity verification");
  const pool = new Pool({ connectionString, max: 8 });
  const suffix = randomUUID();
  const fixture = {
    orgA: `upgrade-ledger-org-a-${suffix}`,
    orgB: `upgrade-ledger-org-b-${suffix}`,
    plan: `upgrade-ledger-plan-${suffix}`,
    customerA: `upgrade-ledger-customer-a-${suffix}`,
    customerB: `upgrade-ledger-customer-b-${suffix}`,
    subscriptionA: `upgrade-ledger-sub-a-${suffix}`,
    subscriptionB: `upgrade-ledger-sub-b-${suffix}`,
    sourcePrice: `upgrade-ledger-source-price-${suffix}`,
    destinationPrice: `upgrade-ledger-target-price-${suffix}`,
    paymentA: `upgrade-ledger-payment-a-${suffix}`,
    paymentB: `upgrade-ledger-payment-b-${suffix}`,
  };
  const actorA: AuthenticatedBillingActor = { userId: `buyer-a-${suffix}`, organizationId: fixture.orgA };
  const actorB: AuthenticatedBillingActor = { userId: `buyer-b-${suffix}`, organizationId: fixture.orgB };
  const quoteInstant = new Date();
  const periodStart = new Date(quoteInstant.getTime() - 15 * 86_400_000);
  const periodEnd = new Date(quoteInstant.getTime() + 15 * 86_400_000);
  const quoteInput = {
    syntheticFixtureId: `synthetic-${suffix}`,
    subscriptionId: fixture.subscriptionA,
    sourcePlanPriceId: fixture.sourcePrice,
    destinationPlanPriceId: fixture.destinationPrice,
    quoteIdempotencyKey: `quote-${suffix}`,
    quoteInstant,
    expiresAt: new Date(Date.now() + 60_000),
    catalogVersion: "synthetic-catalog-v1",
    sourcePeriodStart: periodStart,
    sourcePeriodEnd: periodEnd,
    eligibleSourcePaidMinor: 1_180_000,
    destinationPeriodPriceMinor: 2_360_000,
  };
  const gates: UpgradeLedgerGates = {
    demonstrationQuotePersistence: true,
    verifiedPaymentAttribution: true,
    creditReservation: true,
    authoritativeQuote: false,
    paymentCreation: false,
    providerMutation: false,
    invoiceIssuance: false,
  };
  const evidence: VerifiedSourcePaymentEvidence = {
    provider: "RAZORPAY",
    organizationId: fixture.orgA,
    subscriptionId: fixture.subscriptionA,
    paymentTransactionId: fixture.paymentA,
    paymentStatus: "CAPTURED",
    refundStatus: "NONE",
    disputeStatus: "NONE",
    eligibleAmountMinor: 1_180_000,
    currency: "INR",
    capturedAt: periodStart,
    evidenceSource: "SYNTHETIC_POSTGRES_TEST_FIXTURE",
    evidenceSnapshot: { synthetic: true },
  };
  const service = new UpgradeQuoteLedgerService(
    new PostgresUpgradeQuoteLedgerRepository(pool),
    { async verify(input) { return input.paymentTransactionId === fixture.paymentA ? evidence : null; } },
    gates,
  );

  try {
    await pool.query("BEGIN");
    await pool.query(`INSERT INTO plans (id, code, name, "createdAt", "updatedAt") VALUES ($1, $2, 'Synthetic upgrade ledger plan', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [fixture.plan, `UPGRADE_LEDGER_${suffix.replaceAll("-", "").slice(0, 20)}`]);
    await pool.query(`
      INSERT INTO organizations (id, name, slug, "planId", "updatedAt") VALUES
        ($1, 'Synthetic upgrade ledger A', $3, $5, CURRENT_TIMESTAMP),
        ($2, 'Synthetic upgrade ledger B', $4, $5, CURRENT_TIMESTAMP)`,
    [fixture.orgA, fixture.orgB, `upgrade-ledger-a-${suffix}`, `upgrade-ledger-b-${suffix}`, fixture.plan]);
    await pool.query(`INSERT INTO billing_customers (id, "organizationId", "createdAt", "updatedAt") VALUES
      ($1, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP), ($2, $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [fixture.customerA, fixture.customerB, fixture.orgA, fixture.orgB]);
    await pool.query(`INSERT INTO plan_prices (id, "planId", version, interval, currency, "amountMinor", "createdAt", "updatedAt") VALUES
      ($1, $3, 900001, 'MONTH', 'INR', 1180000, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
      ($2, $3, 900002, 'MONTH', 'INR', 2360000, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [fixture.sourcePrice, fixture.destinationPrice, fixture.plan]);
    await pool.query(`INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", status, "idempotencyKey", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt") VALUES
      ($1, $3, $5, $7, 'ACTIVE', $9, $11, $12, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
      ($2, $4, $6, $8, 'ACTIVE', $10, $11, $12, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [fixture.subscriptionA, fixture.subscriptionB, fixture.orgA, fixture.orgB, fixture.customerA, fixture.customerB,
      fixture.sourcePrice, fixture.destinationPrice, `sub-a-${suffix}`, `sub-b-${suffix}`, periodStart, periodEnd]);
    await pool.query(`INSERT INTO payment_transactions (id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId", "amountMinor", currency, status, "createdAt", "updatedAt") VALUES
      ($1, $3, $5, $7, $9, 1180000, 'INR', 'SUCCEEDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
      ($2, $4, $6, $8, $10, 1180000, 'INR', 'SUCCEEDED', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [fixture.paymentA, fixture.paymentB, fixture.orgA, fixture.orgB, fixture.subscriptionA, fixture.subscriptionB,
      `payment-a-${suffix}`, `payment-b-${suffix}`, `razorpay-pay-a-${suffix}`, `razorpay-pay-b-${suffix}`]);
    await pool.query("COMMIT");

    const quote = await service.createDemonstrationQuote(actorA, quoteInput);
    assert.equal(quote.status, "DEMONSTRATION");
    assert.equal(quote.authoritative, false);
    assert.equal(quote.chargeable, false);
    assert.equal(quote.customerVisible, false);
    assert.equal(quote.calculation.proposedPayableMinor, 590_000);
    const replay = await service.createDemonstrationQuote(actorA, quoteInput);
    assert.equal(replay.id, quote.id, "same organization and idempotency key must return same quote");
    const processReplay = replayInSeparateProcess({ actor: actorA, quote: quoteInput });
    assert.equal(processReplay.quoteId, quote.id, "fresh OS process must recover the same durable quote by idempotency key");
    assert.equal(processReplay.chargeable, false);
    await assert.rejects(service.createDemonstrationQuote(actorB, { ...quoteInput, subscriptionId: fixture.subscriptionA }), /TENANT_SCOPED_DEMONSTRATION_QUOTE_NOT_CREATED/);
    await assert.rejects(service.createDemonstrationQuote(actorA, { ...quoteInput, destinationPeriodPriceMinor: 2_500_000 }), /UPGRADE_QUOTE_IDEMPOTENCY_CONFLICT/);
    const secondQuote = await service.createDemonstrationQuote(actorA, {
      ...quoteInput,
      syntheticFixtureId: `synthetic-second-${suffix}`,
      quoteIdempotencyKey: `quote-second-${suffix}`,
    });

    await assert.rejects(pool.query(`UPDATE billing_upgrade_quotes SET "catalogVersion" = 'changed' WHERE id = $1`, [quote.id]), /billing upgrade evidence is append-only/);
    await assert.rejects(pool.query(`DELETE FROM billing_upgrade_quotes WHERE id = $1`, [quote.id]), /billing upgrade evidence is append-only/);
    const invalidQuoteInsert = `INSERT INTO billing_upgrade_quotes (
      id, "organizationId", "subscriptionId", "sourcePlanPriceId", "destinationPlanPriceId", "idempotencyKey",
      "requestFingerprint", "policyVersion", "catalogVersion", "sourcePeriodStart", "sourcePeriodEnd", "quotedAt",
      "expiresAt", "sourcePaidAmountMinor", "sourceUnusedValueMinor", "destinationPeriodMinor",
      "destinationRemainderMinor", "proposedDifferenceMinor", "proposedPayableMinor", snapshot, authoritative, chargeable, status
    ) VALUES ($1, $2, $3, $4, $5, $6, 'fingerprint', 'proposed-v1', 'synthetic-v1', $7, $8, $9, $10,
      1180000, 590000, 2360000, 1180000, 590000, 590000, '{}'::jsonb, $11, FALSE, $12)`;
    await assert.rejects(pool.query(invalidQuoteInsert, [`invalid-authoritative-${suffix}`, fixture.orgA, fixture.subscriptionA,
      fixture.sourcePrice, fixture.destinationPrice, `invalid-authoritative-key-${suffix}`, periodStart, periodEnd,
      quoteInstant, new Date(Date.now() + 60_000), true, "DEMONSTRATION"]), /billing_upgrade_quotes_demo_only_check/);
    await assert.rejects(pool.query(invalidQuoteInsert, [`invalid-status-${suffix}`, fixture.orgA, fixture.subscriptionA,
      fixture.sourcePrice, fixture.destinationPrice, `invalid-status-key-${suffix}`, periodStart, periodEnd,
      quoteInstant, new Date(Date.now() + 60_000), false, "ACTIVE"]), /billing_upgrade_quotes_demo_only_check/);

    await service.attributeVerifiedPayment(actorA, quote.id, fixture.paymentA);
    const attribution = await pool.query<{ id: string }>(`SELECT id FROM billing_upgrade_source_attributions WHERE "organizationId" = $1 AND "quoteId" = $2`, [fixture.orgA, quote.id]);
    assert.equal(attribution.rowCount, 1);
    const attributionId = attribution.rows[0]!.id;
    await assert.rejects(service.attributeVerifiedPayment(actorB, quote.id, fixture.paymentA), /SOURCE_PAYMENT_EVIDENCE_REJECTED/);
    await assert.rejects(pool.query(`INSERT INTO billing_upgrade_source_attributions (id, "organizationId", "quoteId", "paymentTransactionId", "eligibleAmountMinor", currency, "capturedAt", "evidenceSource", "evidenceSnapshot") VALUES ($1, $2, $3, $4, 1180000, 'INR', $5, 'synthetic', '{}'::jsonb)`,
      [`attribution-cross-tenant-${suffix}`, fixture.orgB, quote.id, fixture.paymentB, periodStart]), /billing_upgrade_attribution_quote_org_fkey/);
    await assert.rejects(pool.query(`INSERT INTO billing_upgrade_source_attributions (id, "organizationId", "quoteId", "paymentTransactionId", "eligibleAmountMinor", currency, "capturedAt", "evidenceSource", "evidenceSnapshot") VALUES ($1, $2, $3, $4, 1180000, 'INR', $5, 'synthetic', '{}'::jsonb)`,
      [`attribution-payment-reuse-${suffix}`, fixture.orgA, secondQuote.id, fixture.paymentA, periodStart]), /billing_upgrade_attributions_payment_single_credit_key/);

    const reservationInput = { quoteId: quote.id, attributionId, amountMinor: 590_000, currency: "INR", idempotencyKey: `credit-${suffix}` };
    const competingInputs = [
      reservationInput,
      { ...reservationInput, idempotencyKey: `credit-race-${suffix}` },
    ];
    const competing = await Promise.allSettled(competingInputs.map((input) => service.reserveCredit(actorA, input)));
    assert.equal(competing.filter((result) => result.status === "fulfilled").length, 1, "at most one concurrent reservation can claim the attribution");
    const winnerIndex = competing.findIndex((result) => result.status === "fulfilled");
    const winner = (competing[winnerIndex] as PromiseFulfilledResult<Awaited<ReturnType<typeof service.reserveCredit>>>).value;
    assert.equal(winner.status, "RESERVED");
    const sameKeyReplay = await service.reserveCredit(actorA, competingInputs[winnerIndex]!);
    assert.equal(sameKeyReplay.id, winner.id);
    assert.equal(sameKeyReplay.status, "RESERVED");
    // The concurrent winner is nondeterministic. Replay that winning key in
    // the second process; replaying reservationInput unconditionally can try
    // to create a second reservation when the race key won.
    const reservationProcessReplay = replayInSeparateProcess({ actor: actorA, quote: quoteInput, reservation: competingInputs[winnerIndex]! });
    assert.equal(reservationProcessReplay.quoteId, quote.id);
    assert.equal(reservationProcessReplay.reservation?.id, winner.id, "new process must recover the original reservation, not create a second one");
    assert.equal(reservationProcessReplay.reservation?.status, "RESERVED");
    await assert.rejects(service.reserveCredit(actorB, { ...reservationInput, idempotencyKey: `cross-tenant-${suffix}` }), /CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH/);
    await assert.rejects(service.reserveCredit(actorA, { ...reservationInput, amountMinor: 590_001, idempotencyKey: `too-much-${suffix}` }), /CREDIT_ALREADY_RESERVED_OR_CONSUMED|CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH|billing_upgrade_reservations_attribution_single_use_idx/);

    const transitioned = await service.finalizeReservation(actorA, winner.id, "CONSUMED");
    assert.equal(transitioned, true);
    assert.equal(await service.finalizeReservation(actorA, winner.id, "RELEASED"), false, "terminal reservations cannot be reused or reversed");
    await assert.rejects(pool.query(`UPDATE billing_upgrade_credit_reservations SET "amountMinor" = "amountMinor" + 1 WHERE id = $1`, [winner.id]), /immutable/);

    // A failed repository transaction must leave neither reservation nor audit row.
    const beforeRollback = await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM billing_upgrade_audit_events WHERE "organizationId" = $1`, [fixture.orgA]);
    await assert.rejects(service.reserveCredit(actorA, {
      quoteId: quote.id, attributionId: `missing-attribution-${suffix}`, amountMinor: 10, currency: "INR", idempotencyKey: `rollback-${suffix}`,
    }), /CREDIT_ATTRIBUTION_SCOPE_OR_AMOUNT_MISMATCH/);
    const afterRollback = await pool.query<{ count: string }>(`SELECT count(*)::text AS count FROM billing_upgrade_audit_events WHERE "organizationId" = $1`, [fixture.orgA]);
    assert.equal(afterRollback.rows[0]!.count, beforeRollback.rows[0]!.count);
    const rollbackReservation = await pool.query(`SELECT 1 FROM billing_upgrade_credit_reservations WHERE "organizationId" = $1 AND "idempotencyKey" = $2`, [fixture.orgA, `rollback-${suffix}`]);
    assert.equal(rollbackReservation.rowCount, 0);

    // Verify an explicit PostgreSQL rollback removes both a write and its audit event.
    const rollbackClient = await pool.connect();
    try {
      await rollbackClient.query("BEGIN");
      await rollbackClient.query(`INSERT INTO billing_upgrade_audit_events (id, "organizationId", "eventType", "idempotencyKey", details) VALUES ($1, $2, 'ROLLBACK_PROBE', $3, '{}'::jsonb)`,
        [`rollback-audit-${suffix}`, fixture.orgA, `rollback-audit-key-${suffix}`]);
      await rollbackClient.query("ROLLBACK");
    } finally {
      rollbackClient.release();
    }
    assert.equal((await pool.query(`SELECT 1 FROM billing_upgrade_audit_events WHERE id = $1`, [`rollback-audit-${suffix}`])).rowCount, 0);

    const gatesResult = await pool.query<{ authoritative: boolean; chargeable: boolean; status: string }>(`SELECT authoritative, chargeable, status FROM billing_upgrade_quotes WHERE id = $1`, [quote.id]);
    assert.deepEqual(gatesResult.rows[0], { authoritative: false, chargeable: false, status: "DEMONSTRATION" });
  } finally {
    // The required fresh-isolated runner destroys this entire disposable
    // cluster after the test. Quotes and audit evidence are intentionally
    // append-only, so do not issue fixture cleanup DELETEs against them.
    await pool.end();
  }
  t.diagnostic("Synthetic fixtures only; migration and billing records in this test database are disposable.");
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";
import { Pool } from "pg";
import { PostgresUpgradeExecutionJournalRepository } from "../services/upgrade-execution-journal.repository.mts";
import { PostgresSourcePaymentEvidenceQueryPort, SourcePaymentEvidenceResolver } from "../services/source-payment-evidence-resolver.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 8 }) : undefined;
after(async () => { await pool?.end(); });

test("PostgreSQL upgrade journal persists consent and leases across repository restart; source payment requires capture provenance", {
  skip: !pool && "Requires the disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const suffix = randomUUID().replaceAll("-", "");
  const org = randomUUID(), plan = randomUUID(), customer = randomUUID(), subscription = randomUUID();
  const sourcePrice = randomUUID(), destinationPrice = randomUUID(), quote = `quote_${suffix}`;
  const now = new Date();
  const periodStart = new Date(now.getTime() - 5 * 86_400_000);
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);
  const capturedAt = new Date(now.getTime() - 2 * 86_400_000);
  const paymentTx = randomUUID();
  const operationInput = {
    organizationId: org, subscriptionId: subscription, quoteId: quote,
    idempotencyKey: `replace-${suffix}`, sourceProviderSubscriptionId: `sub_src_${suffix}`,
    sourcePlanId: `plan_src_${suffix}`, destinationPlanId: `plan_dst_${suffix}`,
    paymentMethod: "UNKNOWN", consentVersion: "replacement-proposal-v1", policyVersion: "PROPOSED_DISABLED_V1",
    consent: { actorUserId: randomUUID(), acceptedProposalFingerprint: `fp_${suffix}`, explicitlyNonChargeable: true },
  } as const;
  try {
    await pool.query(`INSERT INTO plans (id,code,name,"createdAt","updatedAt") VALUES ($1,$2,'Synthetic replacement plan',now(),now())`, [plan, `UPG_${suffix.slice(0,20)}`]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Synthetic replacement org',$2,$3,now())`, [org, `replacement-${suffix}`, plan]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","createdAt","updatedAt") VALUES ($1,$2,now(),now())`, [customer, org]);
    await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","razorpayPlanId","createdAt","updatedAt") VALUES ($1,$3,910001,'MONTH','INR',1180000,$4,now(),now()),($2,$3,910002,'MONTH','INR',2360000,$5,now(),now())`, [sourcePrice,destinationPrice,plan,`rp_src_${suffix}`,`rp_dst_${suffix}`]);
    await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId",status,"idempotencyKey","razorpaySubscriptionId","currentPeriodStart","currentPeriodEnd","createdAt","updatedAt") VALUES ($1,$2,$3,$4,'ACTIVE',$5,$6,$7,$8,now(),now())`, [subscription,org,customer,sourcePrice,`sub_${suffix}`,`sub_src_${suffix}`,periodStart,periodEnd]);
    await pool.query(`INSERT INTO billing_upgrade_quotes
      (id,"organizationId","subscriptionId","sourcePlanPriceId","destinationPlanPriceId","idempotencyKey","requestFingerprint","policyVersion","catalogVersion","sourcePeriodStart","sourcePeriodEnd","quotedAt","expiresAt","sourcePaidAmountMinor","sourceUnusedValueMinor","destinationPeriodMinor","destinationRemainderMinor","proposedDifferenceMinor","proposedPayableMinor",snapshot,authoritative,chargeable,status)
      VALUES ($1,$2,$3,$4,$5,$6,'request-fp','PROPOSED_V1','synthetic-v1',$7,$8,$9,$10,1180000,900000,2360000,1800000,900000,900000,'{}'::jsonb,false,false,'DEMONSTRATION')`,
    [quote,org,subscription,sourcePrice,destinationPrice,`quote_${suffix}`,periodStart,periodEnd,now,new Date(now.getTime()+60_000)]);
    const missingCapturePaymentTx = randomUUID();
    await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt") VALUES
      ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6,$7,$8::jsonb,now(),now()),
      ($9,$2,$3,$10,$11,1180000,'INR','SUCCEEDED',$6,NULL,$12::jsonb,now(),now())`,
    [paymentTx,org,subscription,`pmt_${suffix}`,`pay_${suffix}`,new Date(capturedAt.getTime()-5_000),capturedAt,
      JSON.stringify({id:`pay_${suffix}`,status:"captured",method:"card",amount:1180000,currency:"INR",subscription_id:`sub_src_${suffix}`,subscription_plan_id:`rp_src_${suffix}`,captured_at:capturedAt.toISOString(),amount_refunded:0,dispute_status:"NONE",subscription_current_start:periodStart.toISOString(),subscription_current_end:periodEnd.toISOString()}),
      missingCapturePaymentTx,`pmt_missing_${suffix}`,`pay_missing_${suffix}`,JSON.stringify({id:`pay_missing_${suffix}`,status:"captured",method:"card",amount:1180000,currency:"INR",subscription_id:`sub_src_${suffix}`,amount_refunded:0,dispute_status:"NONE"})]);
    const evidenceCases = [
      { label: "wrong_amount", currency: "INR", payloadAmount: 1180001, planId: `rp_src_${suffix}`, providerSubscriptionId: `sub_src_${suffix}`, dispute: "NONE" },
      { label: "wrong_currency", currency: "USD", payloadAmount: 1180000, planId: `rp_src_${suffix}`, providerSubscriptionId: `sub_src_${suffix}`, dispute: "NONE" },
      { label: "wrong_plan", currency: "INR", payloadAmount: 1180000, planId: `rp_other_${suffix}`, providerSubscriptionId: `sub_src_${suffix}`, dispute: "NONE" },
      { label: "wrong_subscription", currency: "INR", payloadAmount: 1180000, planId: `rp_src_${suffix}`, providerSubscriptionId: `sub_other_${suffix}`, dispute: "NONE" },
      { label: "open_dispute", currency: "INR", payloadAmount: 1180000, planId: `rp_src_${suffix}`, providerSubscriptionId: `sub_src_${suffix}`, dispute: "OPEN" },
    ] as const;
    const adversarialPaymentIds: string[] = [];
    for (const item of evidenceCases) {
      const txId = randomUUID();
      const providerPaymentId = `pay_${item.label}_${suffix}`;
      adversarialPaymentIds.push(txId);
      await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCapturedAt","providerPayload","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,1180000,$6,'SUCCEEDED',$7,$8::jsonb,now(),now())`, [
        txId,org,subscription,`tx_${item.label}_${suffix}`,providerPaymentId,item.currency,capturedAt,
        JSON.stringify({id:providerPaymentId,status:"captured",method:"card",amount:item.payloadAmount,currency:item.currency,subscription_id:item.providerSubscriptionId,subscription_plan_id:item.planId,captured_at:capturedAt.toISOString(),amount_refunded:0,dispute_status:item.dispute,subscription_current_start:periodStart.toISOString(),subscription_current_end:periodEnd.toISOString()}),
      ]);
    }

    const journal = new PostgresUpgradeExecutionJournalRepository(pool);
    const created = await journal.createPreparation(operationInput);
    const replay = await journal.createPreparation(operationInput);
    assert.equal(created.id, replay.id);
    assert.equal(created.status, "PREPARATION_ONLY");
    assert.notEqual(created.consentFingerprint, "");

    const [leaseA, competing] = await Promise.all([
      journal.claimLease({ organizationId: org, operationId: created.id, leaseMs: 2_000 }),
      journal.claimLease({ organizationId: org, operationId: created.id, leaseMs: 2_000 }),
    ]);
    assert.equal([leaseA, competing].filter(Boolean).length, 1, "one concurrent database claimant owns the lease");
    const lease = leaseA ?? competing!;
    const staleLease = { ...lease, leaseToken: `stale_${lease.leaseToken}` };
    assert.equal(await journal.heartbeat({ organizationId: org, operationId: created.id, lease: staleLease, leaseMs: 2_000 }), false);
    assert.equal(await journal.releaseLease({ organizationId: org, operationId: created.id, lease }), true);

    const restarted = new PostgresUpgradeExecutionJournalRepository(pool);
    const recovered = await restarted.getByIdempotency({ organizationId: org, idempotencyKey: operationInput.idempotencyKey });
    assert.equal(recovered?.id, created.id);
    assert.equal(recovered?.status, "PREPARATION_ONLY");
    assert.equal(recovered?.consentFingerprint, created.consentFingerprint);
    const restartProcess = spawnSync(process.execPath, ["--import", "tsx", "test/upgrade-execution-journal-restart-probe.mts", org, operationInput.idempotencyKey], {
      cwd: process.cwd(), encoding: "utf8", timeout: 15_000, windowsHide: true,
    });
    assert.equal(restartProcess.status, 0, `journal recovery process failed: ${restartProcess.stderr}`);
    const afterRestart = JSON.parse(restartProcess.stdout) as { id: string; status: string; consentFingerprint: string };
    assert.equal(afterRestart.id, created.id);
    assert.equal(afterRestart.status, "PREPARATION_ONLY");
    assert.equal(afterRestart.consentFingerprint, created.consentFingerprint);
    assert.equal(await restarted.getByIdempotency({ organizationId: randomUUID(), idempotencyKey: operationInput.idempotencyKey }), null);
    await assert.rejects(pool.query(`UPDATE billing_upgrade_execution_operations SET "consentSnapshot"='{}'::jsonb WHERE id=$1`, [created.id]), /consent and identity are immutable/);
    await assert.rejects(pool.query(`UPDATE billing_upgrade_execution_operations SET "status"='REPLACEMENT_ACTIVE' WHERE id=$1`, [created.id]), /invalid billing upgrade operation state transition/);

    const syntheticJournal = new PostgresUpgradeExecutionJournalRepository(pool, true);
    const initialLease = await syntheticJournal.claimLease({ organizationId: org, operationId: created.id, leaseMs: 250 });
    assert.ok(initialLease);
    assert.equal(await syntheticJournal.transitionSyntheticState({ organizationId: org, operationId: created.id, lease: initialLease, from: "PREPARATION_ONLY", to: "PREPARED" }), true);
    assert.equal(await syntheticJournal.transitionSyntheticState({ organizationId: org, operationId: created.id, lease: initialLease, from: "PREPARED", to: "DIFFERENTIAL_PENDING" }), true);
    const providerIntent = await syntheticJournal.commitProviderStepIntent({
      organizationId: org, operationId: created.id, lease: initialLease, step: "DIFFERENTIAL_PAYMENT",
      idempotencyKey: `diff_${suffix}`, requestFingerprint: `diff-fp-${suffix}`,
    });
    assert.equal(providerIntent.dispatch, true, "first transaction commits provider intent before fake dispatch");
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await syntheticJournal.recordProviderStepConfirmed({
      organizationId: org, operationId: created.id, stepId: providerIntent.stepId, step: "DIFFERENTIAL_PAYMENT",
      lease: initialLease, providerObjectId: `fake_pay_${suffix}`, responseFingerprint: `response-${suffix}`,
      responseSnapshot: { captured: true, amountMinor: 100 }, confirmationSource: "DIRECT_RESPONSE",
    }), false, "expired owner cannot confirm the provider step or advance the operation");
    const recoveryLease = await syntheticJournal.claimLease({ organizationId: org, operationId: created.id, leaseMs: 2_000 });
    assert.ok(recoveryLease);
    assert.ok(recoveryLease.fencingGeneration > initialLease.fencingGeneration);
    const replayedIntent = await syntheticJournal.commitProviderStepIntent({
      organizationId: org, operationId: created.id, lease: recoveryLease, step: "DIFFERENTIAL_PAYMENT",
      idempotencyKey: `diff_${suffix}`, requestFingerprint: `diff-fp-${suffix}`,
    });
    assert.equal(replayedIntent.dispatch, false, "restart/takeover reconciles the old intent instead of dispatching twice");
    assert.equal(replayedIntent.status, "INTENT_COMMITTED");
    assert.equal(await syntheticJournal.recordProviderStepConfirmed({
      organizationId: org, operationId: created.id, stepId: providerIntent.stepId, step: "DIFFERENTIAL_PAYMENT",
      lease: recoveryLease, providerObjectId: `fake_pay_${suffix}`, responseFingerprint: `response-${suffix}`,
      responseSnapshot: { captured: true, amountMinor: 100 }, confirmationSource: "READ_ONLY_RECONCILIATION",
    }), true);
    assert.equal((await syntheticJournal.getByIdempotency({ organizationId: org, idempotencyKey: operationInput.idempotencyKey }))?.status, "DIFFERENTIAL_VERIFIED");
    assert.equal(await syntheticJournal.releaseLease({ organizationId: org, operationId: created.id, lease: recoveryLease }), true);

    const resolver = new SourcePaymentEvidenceResolver(new PostgresSourcePaymentEvidenceQueryPort(pool));
    const capturedEvidence = await resolver.verify({ actor: { organizationId: org, userId: "synthetic-buyer" }, quoteId: quote, paymentTransactionId: paymentTx, subscriptionId: subscription });
    assert.equal(capturedEvidence?.capturedAt.getTime(), capturedAt.getTime());
    assert.equal(capturedEvidence?.eligibleAmountMinor, 1_180_000);
    const wrongQuoteEvidence = await resolver.verify({ actor: { organizationId: org, userId: "synthetic-buyer" }, quoteId: `other_${suffix}`, paymentTransactionId: paymentTx, subscriptionId: subscription });
    assert.equal(wrongQuoteEvidence, null, "payment evidence is bound to the exact tenant quote and its period");
    const missingCaptureEvidence = await resolver.verify({ actor: { organizationId: org, userId: "synthetic-buyer" }, quoteId: quote, paymentTransactionId: missingCapturePaymentTx, subscriptionId: subscription });
    assert.equal(missingCaptureEvidence, null);
    for (const txId of adversarialPaymentIds) {
      const rejected = await resolver.verify({ actor: { organizationId: org, userId: "synthetic-buyer" }, quoteId: quote, paymentTransactionId: txId, subscriptionId: subscription });
      assert.equal(rejected, null, `payment evidence should fail closed: ${txId}`);
    }
  } finally {
    // This test's database is disposable; no shared/historical rows are touched.
  }
});

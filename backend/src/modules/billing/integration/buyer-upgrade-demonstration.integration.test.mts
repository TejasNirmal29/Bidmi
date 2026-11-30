import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { shutdownDb } from "@/lib/prisma.mts";
import { BuyerUpgradeDemonstrationService, BuyerUpgradePreparationError } from "../services/buyer-upgrade-demonstration.service.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => { await pool?.end(); if (databaseUrl) await shutdownDb(); });

test("authenticated demo upgrade quote, immutable acknowledgment, tenant-scoped status and no financial side effects", {
  skip: !pool && "Requires the disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  const org = randomUUID();
  const foreignOrg = randomUUID();
  const buyer = randomUUID();
  const sourcePrice = randomUUID();
  const targetPrice = randomUUID();
  const customer = randomUUID();
  const subscription = randomUUID();
  const payment = randomUUID();
  const sourceCode = "BASIC";
  const targetCode = "BUSINESS";
  const providerSubscriptionId = `sub_${suffix.slice(0, 20)}`;
  const service = new BuyerUpgradeDemonstrationService(pool, true);
  const periodStart = new Date(now.getTime() - 15 * 86_400_000);
  const periodEnd = new Date(now.getTime() + 15 * 86_400_000);

  const catalog = await pool.query<{ sourcePlanId: string; targetPlanId: string }>(`SELECT
    (SELECT id FROM plans WHERE code='BASIC') AS "sourcePlanId",
    (SELECT id FROM plans WHERE code='BUSINESS') AS "targetPlanId"`);
  const sourcePlan = catalog.rows[0]?.sourcePlanId;
  const targetPlan = catalog.rows[0]?.targetPlanId;
  assert.ok(sourcePlan && targetPlan);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEnforced","updatedAt") VALUES ($1,'Upgrade demo fixture',$2,$3,true,$4),($5,'Upgrade demo foreign fixture',$6,$3,true,$4)`,
    [org, `upgrade-demo-${suffix}`, sourcePlan, now, foreignOrg, `upgrade-demo-foreign-${suffix}`]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId",version,"effectiveFrom","updatedAt") VALUES
    ($1,$2,'MONTH','INR',1180000,true,$3,(SELECT COALESCE(MAX(version),0)+1 FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'),$4,$4),
    ($5,$6,'MONTH','INR',2360000,true,$7,(SELECT COALESCE(MAX(version),0)+1 FROM plan_prices WHERE "planId"=$6 AND interval='MONTH'),$4,$4)`,
  [sourcePrice, sourcePlan, `plan_source_${suffix.slice(0, 18)}`, new Date(now.getTime() - 86_400_000), targetPrice, targetPlan, `plan_target_${suffix.slice(0, 18)}`]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,"razorpaySubscriptionId","currentPeriodStart","currentPeriodEnd",version,"updatedAt")
    VALUES ($1,$2,$3,$4,$5,'ACTIVE',$6,$7,$8,1,$9)`,
  [subscription, org, customer, sourcePrice, `upgrade-demo-sub-${suffix}`, providerSubscriptionId, periodStart, periodEnd, now]);
  // Deterministic test evidence only: no provider request or payment collection occurs.
  await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerPayload","createdAt","updatedAt")
    VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6::jsonb,$7,$7)`,
  [payment, org, subscription, `upgrade-demo-payment-${suffix}`, `pay_${suffix.slice(0, 20)}`,
    JSON.stringify({ status: "captured", method: "card", subscription_id: providerSubscriptionId }), now]);

  try {
    const actor = { organizationId: org, userId: buyer };
    const input = { destinationPlanCode: targetCode, interval: "MONTH" as const, idempotencyKey: `quote-${suffix}` };
    const [quote, concurrentReplay] = await Promise.all([service.createQuote(actor, input), service.createQuote(actor, input)]);
    assert.equal(quote.id, concurrentReplay.id);
    assert.equal(quote.demonstrationOnly, true);
    assert.equal(quote.authoritative, false);
    assert.equal(quote.chargeable, false);
    assert.equal(quote.creditVerified, false);
    assert.equal(quote.paymentAuthorizationAvailable, false);
    assert.equal(quote.providerMutationAvailable, false);
    assert.match(quote.sourceValueBasis, /NOT_PAYMENT_EVIDENCE/);
    const quoteRow = await pool.query<{ status: string; authoritative: boolean; chargeable: boolean; snapshot: { creditVerified: boolean } }>(
      `SELECT status,authoritative,chargeable,snapshot FROM billing_upgrade_quotes WHERE id=$1 AND "organizationId"=$2`, [quote.id, org]);
    assert.equal(quoteRow.rows[0]?.status, "DEMONSTRATION");
    assert.equal(quoteRow.rows[0]?.authoritative, false);
    assert.equal(quoteRow.rows[0]?.chargeable, false);
    assert.equal(quoteRow.rows[0]?.snapshot.creditVerified, false);

    const consentInput = { quoteId: quote.id, fingerprint: quote.fingerprint, acknowledgmentVersion: "upgrade-demo-ack-v1", idempotencyKey: `consent-${suffix}` };
    const [intent, replay] = await Promise.all([
      service.recordDemonstrationConsent(actor, consentInput),
      service.recordDemonstrationConsent(actor, consentInput),
    ]);
    assert.equal(intent.operationId, replay.operationId);
    assert.equal(intent.status, "PREPARATION_ONLY");
    assert.equal(intent.paymentAvailable, false);
    const replayAfterUiRefresh = await service.recordDemonstrationConsent(actor, { ...consentInput, idempotencyKey: `consent-refresh-${suffix}` });
    assert.equal(replayAfterUiRefresh.operationId, intent.operationId, "refresh/retry must not create a second operation for the same immutable quote");
    const restartedService = new BuyerUpgradeDemonstrationService(pool, true);
    assert.equal((await restartedService.getOperationStatus(actor, intent.operationId)).status, "PREPARATION_ONLY");
    assert.equal((await restartedService.getLatestOperationStatus(actor))?.operationId, intent.operationId, "status is reconstructable from the immutable journal after service reconstruction");
    await assert.rejects(() => service.getOperationStatus({ organizationId: foreignOrg, userId: `foreign-${buyer}` }, intent.operationId),
      (error: unknown) => error instanceof BuyerUpgradePreparationError && error.statusCode === 404);
    await assert.rejects(() => service.recordDemonstrationConsent({ organizationId: foreignOrg, userId: `foreign-${buyer}` }, consentInput),
      (error: unknown) => error instanceof BuyerUpgradePreparationError && error.statusCode === 409);
    const before = await pool.query<{ status: string; planPriceId: string; payments: string; invoices: string }>(`
      SELECT s.status::text AS status,s."planPriceId",
        (SELECT count(*)::text FROM payment_transactions WHERE "subscriptionId"=s.id) AS payments,
        (SELECT count(*)::text FROM billing_invoices WHERE "subscriptionId"=s.id) AS invoices
      FROM organization_subscriptions s WHERE s.id=$1 AND s."organizationId"=$2`, [subscription, org]);
    assert.deepEqual(before.rows[0], { status: "ACTIVE", planPriceId: sourcePrice, payments: "1", invoices: "0" });
  } finally {
    // Immutable quote and audit rows deliberately remain; the isolated test
    // runner discards this entire disposable cluster after the test.
  }
});

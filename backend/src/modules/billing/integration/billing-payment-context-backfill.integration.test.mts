import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { after, test } from "node:test";
import { Pool } from "pg";

const pool = process.env.BILLING_TEST_DATABASE_URL ? new Pool({ connectionString: process.env.BILLING_TEST_DATABASE_URL, max: 2 }) : undefined;
after(async () => { await pool?.end(); });

test("legacy payment context backfill prefers historical provider facts and fails closed on unverified profile", {
  skip: !pool && "Run with the guarded fresh disposable PostgreSQL runner",
}, async () => {
  assert.ok(pool);
  assert.equal(process.env.BIDMI_TEST_TARGET_KIND, "DISPOSABLE_POSTGRES_CLUSTER");
  const now = new Date("2026-11-29T10:00:00.000Z");
  const orgId = randomUUID(), basicPlanId = randomUUID(), businessPlanId = randomUUID();
  const basicPriceId = randomUUID(), businessPriceId = randomUUID(), customerId = randomUUID(), subscriptionId = randomUUID();
  const paymentId = randomUUID(), providerPaymentId = `pay_legacy_${randomUUID().replaceAll("-", "")}`;
  const oldProviderSubscriptionId = `sub_legacy_${randomUUID().replaceAll("-", "")}`;
  const currentProviderSubscriptionId = `sub_enterprise_${randomUUID().replaceAll("-", "")}`;
  const basicProviderPlanId = `plan_basic_${randomUUID().replaceAll("-", "")}`;

  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'LEGACY_BASIC','Basic',$3),($2,'LEGACY_BUSINESS','Business',$3)`, [basicPlanId,businessPlanId,now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt")
    VALUES ($1,$2,1,'MONTH','INR',1180000,true,$3,$7,$7),($4,$5,1,'MONTH','INR',2360000,true,$6,$7,$7)`,
  [basicPriceId,basicPlanId,basicProviderPlanId,businessPriceId,businessPlanId,`plan_business_${randomUUID().replaceAll("-", "")}`,now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode","updatedAt")
    VALUES ($1,'Legacy Context Org',$2,$3,'Legacy Buyer Ltd','Old Buyer Street','Bengaluru','Karnataka','560001',$4)`, [orgId,`legacy-${orgId.slice(0,8)}`,businessPlanId,now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","updatedAt") VALUES ($1,$2,'legacy@example.invalid',$3)`,[customerId,orgId,now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,version,"currentPeriodStart","currentPeriodEnd","updatedAt")
    VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',4,'2026-11-01T00:00:00Z','2026-12-01T00:00:00Z',$7)`,
  [subscriptionId,orgId,customerId,businessPriceId,`current-${subscriptionId}`,currentProviderSubscriptionId,now]);
  await pool.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt")
    VALUES ($1,$2,'SYNTHETIC-HISTORICAL-TAX','SYNTHETIC_SERVICE','29','CGST_SGST',true,'2026-01-01T00:00:00Z',$3,$3)`,[randomUUID(),orgId,now]);
  await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED','2026-11-10T12:00:00Z','2026-11-10T12:00:00Z',$6::jsonb,$7,$7)`,
  [paymentId,orgId,subscriptionId,`legacy-payment-${paymentId}`,providerPaymentId,JSON.stringify({id:providerPaymentId,status:"captured",subscription_id:oldProviderSubscriptionId,subscription_plan_id:basicProviderPlanId}),now]);

  // Emulate applying the migration to a populated pre-migration schema. This
  // destructive setup is confined to the guarded disposable test database.
  await pool.query(`DROP TABLE billing_payment_contexts; DROP FUNCTION prevent_billing_payment_context_mutation()`);
  const migration = await readFile(new URL("../../../../prisma/migrations/20261129150000_immutable_billing_payment_context/migration.sql", import.meta.url), "utf8");
  await pool.query(migration);

  const result = await pool.query<{ purpose: string; executionClass: string; providerSubscriptionId: string; providerPlanId: string; planPriceId: string; snapshotFingerprint: string; snapshot: Record<string, any> }>(
    `SELECT purpose,"executionClass","providerSubscriptionId","providerPlanId","planPriceId","snapshotFingerprint",snapshot FROM billing_payment_contexts WHERE "paymentId"=$1`,[paymentId]);
  assert.equal(result.rowCount,1);
  assert.equal(result.rows[0]!.purpose,"PURCHASE");
  assert.equal(result.rows[0]!.providerSubscriptionId,oldProviderSubscriptionId,"legacy provider subscription is taken from immutable payment payload, not the upgraded subscription row");
  assert.equal(result.rows[0]!.providerPlanId,basicProviderPlanId);
  assert.match(result.rows[0]!.snapshotFingerprint,/^sha256:[a-f0-9]{64}$/);
  assert.equal(result.rows[0]!.planPriceId,basicPriceId);
  assert.equal(result.rows[0]!.snapshot.subscription.planCode,"LEGACY_BASIC");
  assert.equal(result.rows[0]!.snapshot.payment.capturedAmountMinor,1180000);
  assert.equal(result.rows[0]!.snapshot.taxContext.approvalRef,"SYNTHETIC-HISTORICAL-TAX");
  assert.equal(result.rows[0]!.snapshot.organization.historicalProfileVerified,false,"legacy profile facts are not promoted to verified approval by backfill");
  assert.ok(result.rows[0]!.snapshot.missingFacts.includes("HISTORICAL_CUSTOMER_PROFILE"));
  await assert.rejects(pool.query(`UPDATE billing_payment_contexts SET snapshot='{}'::jsonb WHERE "paymentId"=$1`,[paymentId]),/append-only/);
});

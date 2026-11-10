import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 8 }) : undefined;
after(async () => { await pool?.end(); });

test("Phase 1 billing migration constraints and transactional tenant lifecycle", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const tableCount = await pool.query<{ count: string }>(`
    SELECT count(*)::text AS count FROM information_schema.tables
    WHERE table_schema='public' AND table_name = ANY($1::text[])
  `, [["billing_customers", "plan_prices", "organization_subscriptions", "subscription_history", "payment_transactions", "billing_invoices", "billing_webhook_events", "billing_audit_logs", "reconciliation_runs"]]);
  assert.equal(Number(tableCount.rows[0]?.count), 9);

  const catalog = await pool.query<{ name: string }>(`
    SELECT conname AS name FROM pg_constraint WHERE connamespace='public'::regnamespace
    UNION ALL SELECT indexname AS name FROM pg_indexes WHERE schemaname='public'
  `);
  const names = new Set(catalog.rows.map((row) => row.name));
  const billingProducts = await pool.query<{ enumlabel: string }>(`SELECT enumlabel FROM pg_enum WHERE enumtypid='"BillingProduct"'::regtype ORDER BY enumsortorder`);
  assert.deepEqual(billingProducts.rows.map((row) => row.enumlabel), ["BIDMI_CORE", "IRAVYA_PROCUREMENT"]);
  for (const constraint of [
    "billing_customers_razorpayCustomerId_key",
    "organization_subscriptions_razorpaySubscriptionId_key",
    "payment_transactions_razorpayPaymentId_key",
    "billing_webhook_events_providerEventId_key",
    "organization_subscriptions_customer_org_fkey",
    "payment_transactions_subscriptionId_organizationId_fkey",
    "organization_subscriptions_one_current_per_org",
    "plan_prices_approved_requires_configuration_check",
    "organization_subscriptions_version_check",
    "payment_transactions_amount_check",
    "billing_provider_operations_org_product_type_idempotency_key",
  ]) assert.ok(names.has(constraint), `missing ${constraint}`);
  const partialIndex = await pool.query<{ indexdef: string }>(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='organization_subscriptions_one_current_per_org'`);
  assert.match(partialIndex.rows[0]?.indexdef ?? "", /WHERE/i);

  const planId = randomUUID();
  const orgA = randomUUID();
  const orgB = randomUUID();
  const customerA = randomUUID();
  const customerB = randomUUID();
  const priceId = randomUUID();
  const subId = randomUUID();
  const razorpaySubId = `sub_${randomUUID().replaceAll("-", "")}`;
  const now = new Date();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Billing test plan',$3)`, [planId, `BT_${planId}`, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Billing test A',$2,$3,$4),($5,'Billing test B',$6,$3,$4)`, [orgA, `billing-a-${orgA}`, planId, now, orgB, `billing-b-${orgB}`]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerA, orgA, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerB, orgB, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [priceId, planId, now]);

  await assert.rejects(
    pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","updatedAt") VALUES ($1,$2,$3,$4,$5,$6)`, [randomUUID(), orgB, customerA, priceId, randomUUID(), now]),
    (error: unknown) => (error as { code?: string }).code === "23503",
  );

  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,'create-one',$5,$6)`, [subId, orgA, customerA, priceId, razorpaySubId, now]);
  await assert.rejects(
    pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","updatedAt") VALUES ($1,$2,$3,$4,'create-two',$5)`, [randomUUID(), orgA, customerA, priceId, now]),
    (error: unknown) => (error as { code?: string }).code === "23505",
  );
  await assert.rejects(
    pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId","updatedAt") VALUES ($1,$2,$3,$4,'duplicate-provider-id',$5,$6)`, [randomUUID(), orgB, customerB, priceId, razorpaySubId, now]),
    (error: unknown) => (error as { code?: string }).code === "23505",
  );

  const tenantScoped = await pool.query(`SELECT id FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [subId, orgB]);
  assert.equal(tenantScoped.rowCount, 0);

  const concurrencyOrg = randomUUID();
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Billing concurrent',$2,$3,$4)`, [concurrencyOrg, `billing-concurrent-${concurrencyOrg}`, planId, now]);
  const concurrencyCustomer = randomUUID();
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [concurrencyCustomer, concurrencyOrg, now]);
  const insertCurrent = () => pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","updatedAt") VALUES ($1,$2,$3,$4,$5,$6)`, [randomUUID(), concurrencyOrg, concurrencyCustomer, priceId, randomUUID(), now]);
  const creates = await Promise.allSettled([insertCurrent(), insertCurrent()]);
  assert.equal(creates.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal(creates.filter((result) => result.status === "rejected" && (result.reason as { code?: string }).code === "23505").length, 1);

  const casResults = await Promise.all([
    pool.query(`UPDATE organization_subscriptions SET version=version+1 WHERE id=$1 AND version=1 RETURNING id`, [subId]),
    pool.query(`UPDATE organization_subscriptions SET version=version+1 WHERE id=$1 AND version=1 RETURNING id`, [subId]),
  ]);
  assert.equal(casResults.reduce((sum, result) => sum + (result.rowCount ?? 0), 0), 1);

  const rolledBackId = randomUUID();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","updatedAt") VALUES ($1,$2,$3,$4,$5,$6)`, [rolledBackId, orgB, customerB, priceId, randomUUID(), now]);
    await client.query("INSERT INTO subscription_history (id,\"subscriptionId\",\"idempotencyKey\",\"toStatus\",source,\"occurredAt\") VALUES ($1,$2,'rollback','PENDING_AUTHORIZATION','SYSTEM',$3)", [randomUUID(), rolledBackId, now]);
    await client.query("ROLLBACK");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const absentAfterRollback = await pool.query(`SELECT id FROM organization_subscriptions WHERE id=$1`, [rolledBackId]);
  assert.equal(absentAfterRollback.rowCount, 0);
  const historyAfterRollback = await pool.query(`SELECT id FROM subscription_history WHERE "subscriptionId"=$1`, [rolledBackId]);
  assert.equal(historyAfterRollback.rowCount, 0);
});

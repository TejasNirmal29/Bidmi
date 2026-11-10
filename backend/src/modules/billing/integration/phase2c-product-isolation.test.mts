import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { PENDING_COMMERCIAL_POLICY } from "../domain/commercial-policy.mts";
import { SubscriptionLifecycleService } from "../services/subscription-lifecycle.service.mts";
import { PostgresTransactionLifecycleStore } from "../services/razorpay-webhook-synchronizer.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => { await pool?.end(); });

test("Core lifecycle does not implicitly mutate legacy Procurement compatibility records", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable migrated billing database" }, async () => {
  assert.ok(pool);
  const now = new Date();
  const planId = randomUUID();
  const orgId = randomUUID();
  const customerId = randomUUID();
  const priceId = randomUUID();
  const coreSubscriptionId = randomUUID();
  const legacySubscriptionId = randomUUID();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,'Phase 2C isolation test',$3)`, [planId, `P2C_${planId}`, now]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Phase 2C isolation',$2,$3,$4)`, [orgId, `phase2c-${orgId}`, planId, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customerId, orgId, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,"updatedAt") VALUES ($1,$2,'MONTH',$3)`, [priceId, planId, now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","updatedAt") VALUES ($1,$2,$3,$4,'phase2c-core',$5)`, [coreSubscriptionId, orgId, customerId, priceId, now]);
  await pool.query(`INSERT INTO iravya_procurement_subscriptions (id,"organizationId",status,tier,"monthlyRequestLimit","catalogIndustries","defaultIndustry","startsAt","updatedAt") VALUES ($1,$2,'ACTIVE','GOLD',25,ARRAY['Manufacturing'],'Manufacturing',$3,$3)`, [legacySubscriptionId, orgId, now]);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lifecycle = new SubscriptionLifecycleService(new PostgresTransactionLifecycleStore(client));
    await lifecycle.transition({
      organizationId: orgId,
      subscriptionId: coreSubscriptionId,
      targetStatus: "CANCELED",
      expectedVersion: 1,
      idempotencyKey: "phase2c-core-cancel",
      context: { source: "PLATFORM_ADMIN", providerAuthorizationVerified: false, commercialPolicy: PENDING_COMMERCIAL_POLICY },
    });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const [coreAfterCancel, legacyAfterCoreCancel] = await Promise.all([
    pool.query<{ status: string }>(`SELECT status FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [coreSubscriptionId, orgId]),
    pool.query<{ status: string; tier: string; "monthlyRequestLimit": number }>(`SELECT status,tier,"monthlyRequestLimit" FROM iravya_procurement_subscriptions WHERE id=$1 AND "organizationId"=$2`, [legacySubscriptionId, orgId]),
  ]);
  assert.equal(coreAfterCancel.rows[0]?.status, "CANCELED");
  assert.deepEqual(legacyAfterCoreCancel.rows[0], { status: "ACTIVE", tier: "GOLD", monthlyRequestLimit: 25 });
});

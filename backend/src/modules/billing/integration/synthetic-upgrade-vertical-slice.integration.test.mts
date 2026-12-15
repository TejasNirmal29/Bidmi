import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import { SyntheticUpgradeVerticalSliceService, isSyntheticUpgradeTransitionAllowed } from "../services/synthetic-upgrade-vertical-slice.service.mts";
import { hasCompletedSyntheticUpgradeEntitlement } from "../services/synthetic-upgrade-vertical-slice.service.mts";

test("authenticated tenant-scoped Basic Monthly to Business Monthly synthetic upgrade finalizes persisted records exactly once", async (t) => {
  for (const [source, destination, interval] of [
    ["BASIC", "BUSINESS", "MONTH"], ["BASIC", "ENTERPRISE", "MONTH"], ["BUSINESS", "ENTERPRISE", "MONTH"],
    ["BASIC", "BUSINESS", "YEAR"], ["BASIC", "ENTERPRISE", "YEAR"], ["BUSINESS", "ENTERPRISE", "YEAR"],
  ]) assert.equal(isSyntheticUpgradeTransitionAllowed(source, destination, interval), true);
  assert.equal(isSyntheticUpgradeTransitionAllowed("BASIC", "BUSINESS", "MONTH", "YEAR"), true);
  assert.equal(isSyntheticUpgradeTransitionAllowed("BASIC", "BUSINESS", "YEAR", "MONTH"), false);
  for (const [source, destination, interval] of [
    ["BASIC", "BUSINESS", "YEAR_TO_MONTH"], ["BUSINESS", "BASIC", "MONTH"], ["ENTERPRISE", "BUSINESS", "YEAR"],
    ["BUSINESS", "BASIC", "YEAR"], ["ENTERPRISE", "BASIC", "MONTH"],
  ]) assert.equal(isSyntheticUpgradeTransitionAllowed(source, destination, interval), false);
  let httpServer: import("node:http").Server | null = null;
  t.after(async () => {
    if (httpServer) await new Promise<void>((resolve) => httpServer!.close(() => resolve()));
    await shutdownDb();
  });
  assert.equal(process.env.BIDMI_TEST_TARGET_KIND, "DISPOSABLE_POSTGRES_CLUSTER");
  const service = new SyntheticUpgradeVerticalSliceService(pool, true);
  const orgId = randomUUID(); const userId = randomUUID(); const subId = randomUUID(); const customerId = randomUUID();
  const basicPlanId = randomUUID(); const businessPlanId = randomUUID(); const basicPriceId = randomUUID(); const businessPriceId = randomUUID();
  const sourcePaymentId = randomUUID(); const annualDestinationPriceId = randomUUID(); const now = new Date(); const periodStart = new Date(now.getTime() - 15 * 86_400_000);
  const periodEnd = new Date(now.getTime() + 15 * 86_400_000); const sourceProviderSubId = `syn_src_${randomUUID().replaceAll("-", "")}`;
  const actor = { organizationId: orgId, userId };
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BASIC','Synthetic Basic',$3),($2,'BUSINESS','Synthetic Business',$3)
    ON CONFLICT (code) DO NOTHING`, [basicPlanId, businessPlanId, now]);
  const plans = await pool.query<{ id: string; code: string }>(`SELECT id,code FROM plans WHERE code IN ('BASIC','BUSINESS')`);
  const basicId = plans.rows.find((x) => x.code === "BASIC")!.id; const businessId = plans.rows.find((x) => x.code === "BUSINESS")!.id;
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Synthetic Upgrade Test',$2,$3,$4)`, [orgId, `synthetic-up-${orgId.slice(0,8)}`, basicId, now]);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
    VALUES ($1,$2,'Synthetic Buyer','local-test-hash','BUYER','PROCUREMENT_ADMIN',$3,$4)`, [userId, `synthetic-${userId.slice(0,8)}@example.invalid`, orgId, now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","updatedAt") VALUES ($1,$2,'synthetic@example.invalid',$3)`, [customerId, orgId, now]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","taxPolicy","effectiveFrom","updatedAt") VALUES
    ($1,$2,930001,'MONTH','INR',1180000,TRUE,$3,'{"pricingMode":"INCLUSIVE","taxRateBps":1800}'::jsonb,$4,$4),($5,$6,930001,'MONTH','INR',2360000,TRUE,$7,'{"pricingMode":"INCLUSIVE","taxRateBps":1800}'::jsonb,$4,$4),
    ($8,$6,930001,'YEAR','INR',28320000,TRUE,$9,'{"pricingMode":"INCLUSIVE","taxRateBps":1800}'::jsonb,$4,$4)`,
  [basicPriceId, basicId, `plan_syn_basic_${orgId.slice(0,8)}`, new Date(now.getTime()-86_400_000), businessPriceId, businessId,
    `plan_syn_business_${orgId.slice(0,8)}`, annualDestinationPriceId, `plan_syn_business_year_${orgId.slice(0,8)}`]);
  await pool.query(`INSERT INTO organization_subscriptions
    (id,"organizationId","billingCustomerId","planPriceId",status,"idempotencyKey","razorpaySubscriptionId","currentPeriodStart","currentPeriodEnd",version,"updatedAt")
    VALUES ($1,$2,$3,$4,'ACTIVE',$5,$6,$7,$8,7,$9)`, [subId, orgId, customerId, basicPriceId, `synthetic-sub-${subId}`, sourceProviderSubId, periodStart, periodEnd, now]);
  const capturedAt = new Date(now.getTime()-5*86_400_000);
  await pool.query(`INSERT INTO payment_transactions
    (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES ($1,$2,$3,$4,$5,1180000,'INR','SUCCEEDED',$6,$7,$8::jsonb,$9,$9)`,
  [sourcePaymentId, orgId, subId, `synthetic-source-${sourcePaymentId}`, `pay_synsource${orgId.slice(0,8)}`, capturedAt, capturedAt,
    JSON.stringify({ syntheticOnly: true, status: "captured", captured_at: capturedAt.toISOString(), subscription_id: sourceProviderSubId, method: "synthetic_source" }), now]);

  // Mount the production billing router and its real authenticate/Buyer/permission middleware
  // on a loopback port. The runner has already network-isolated this disposable test process.
  const original = { JWT_SECRET: process.env.JWT_SECRET, SYNTHETIC: process.env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED };
  process.env.JWT_SECRET = `synthetic-test-${randomUUID()}-secret`;
  process.env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED = "true";
  const express = (await import("express")).default;
  const billingRouter = (await import("../api/routes.mts")).default;
  const httpApp = express(); httpApp.use(express.json()); httpApp.use("/api/v1/billing", billingRouter);
  httpServer = httpApp.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => { httpServer!.once("listening", resolve); httpServer!.once("error", reject); });
  const address = httpServer.address(); assert.ok(address && typeof address !== "string");
  const JWTService = (await import("@/lib/jwt.mts")).default;
  const token = JWTService.signAccessToken({ sub: userId, email: `synthetic-${userId.slice(0,8)}@example.invalid`, name: "Synthetic Buyer",
    actorType: "BUYER", tokenVersion: 0, role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", isSystemAdmin: false,
    sessionId: randomUUID(), organizationId: orgId, planCode: "BASIC", features: null });
  const annualQuote = await service.createQuote(actor, { destinationPlanCode: "BUSINESS", destinationInterval: "YEAR", idempotencyKey: `annual-${randomUUID()}` });
  assert.equal(annualQuote.snapshot.sourceInterval, "MONTH");
  assert.equal(annualQuote.snapshot.destinationInterval, "YEAR");
  assert.equal(annualQuote.snapshot.destinationPriceMinor, 28_320_000);
  const annualDestinationRemainderMinor = Number(annualQuote.snapshot.destinationRemainderMinor);
  const annualPayableMinor = Number(annualQuote.snapshot.payableMinor);
  assert.ok(annualDestinationRemainderMinor > 1_170_000 && annualDestinationRemainderMinor < 1_190_000,
    "half of a monthly period is valued using one month of the annual plan, not half of its annual price");
  assert.ok(annualPayableMinor > 580_000 && annualPayableMinor < 600_000,
    "proration subtracts the verified unused monthly source value from the annual plan's monthly equivalent");
  assert.ok(Number.isSafeInteger(annualQuote.snapshot.payableMinor));
  const annualDestination = await pool.query<{ id: string; interval: string }>(
    `SELECT id,interval::text FROM plan_prices WHERE id=$1 AND "planId"=$2`, [annualDestinationPriceId, businessId]);
  assert.equal(annualDestination.rows[0]?.interval, "YEAR");
  const api = async (path: string, method = "GET", body?: unknown, idempotencyKey?: string) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}), ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json() as { success: boolean; data?: any; message?: string };
    assert.equal(response.ok, true, `${method} ${path} failed: ${payload.message || response.status}`);
    return payload.data;
  };
  const apiStatus = async (path: string, body: unknown, idempotencyKey: string) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${path}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify(body),
    });
    return response.status;
  };
  assert.equal((await api("/subscription/upgrade/synthetic/availability")).supported, true);
  const quote = await api("/subscription/upgrade/synthetic/quote", "POST", { destinationPlanCode: "BUSINESS" }, `quote-${randomUUID()}`);
  assert.equal(quote.executionClass, "SYNTHETIC_ONLY");
  assert.equal((quote.snapshot as any).sourcePlanCode, "BASIC");
  assert.equal((quote.snapshot as any).destinationPlanCode, "BUSINESS");
  assert.ok(Number.isSafeInteger((quote.snapshot as any).payableMinor));
  const quotedDestination = await pool.query<{ id: string; code: string; interval: string; currency: string; amountMinor: number; isApproved: boolean }>(
    `SELECT price.id,plan.code,price.interval::text AS interval,price.currency,price."amountMinor",price."isApproved"
     FROM billing_upgrade_synthetic_quotes quote
     JOIN plan_prices price ON price.id=quote."destinationPlanPriceId"
     JOIN plans plan ON plan.id=price."planId"
     WHERE quote.id=$1 AND quote."organizationId"=$2`, [quote.id, orgId]);
  assert.equal(quotedDestination.rowCount, 1);
  assert.equal(quotedDestination.rows[0]!.code, "BUSINESS");
  assert.equal(quotedDestination.rows[0]!.interval, "MONTH");
  assert.equal(quotedDestination.rows[0]!.currency, "INR");
  assert.equal(quotedDestination.rows[0]!.isApproved, true);
  assert.equal(Number(quotedDestination.rows[0]!.amountMinor), Number((quote.snapshot as any).destinationPriceMinor));
  const quoteKey = `bound-${orgId}`;
  const boundQuote = await api("/subscription/upgrade/synthetic/quote", "POST", { destinationPlanCode: "BUSINESS" }, quoteKey);
  assert.equal(await apiStatus("/subscription/upgrade/synthetic/quote", { destinationPlanCode: "ENTERPRISE" }, quoteKey), 409,
    "an idempotency key cannot be replayed with a different destination plan");
  assert.equal(boundQuote.snapshot.destinationPlanCode, "BUSINESS");
  await api("/subscription/upgrade/synthetic/consent", "POST", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint, consentVersion: "synthetic-upgrade-consent-v1" }, `consent-${quote.id}`);
  await pool.query(`UPDATE payment_transactions SET "providerPayload"=jsonb_set("providerPayload",'{amount_refunded}','1'::jsonb),"updatedAt"=clock_timestamp() WHERE id=$1`, [sourcePaymentId]);
  const staleEvidenceResponse = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/subscription/upgrade/synthetic/execute`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": `stale-${quote.id}` },
    body: JSON.stringify({ quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }),
  });
  assert.equal(staleEvidenceResponse.status, 409, "newly observed refund evidence invalidates the persisted quote");
  const noPrematureOperation = await pool.query(`SELECT count(*)::int AS n FROM billing_upgrade_synthetic_operations WHERE "quoteId"=$1`, [quote.id]);
  assert.equal(noPrematureOperation.rows[0].n, 0, "stale payment evidence cannot reserve credit or begin execution");
  await pool.query(`UPDATE payment_transactions SET "providerPayload"=$2::jsonb,"updatedAt"=clock_timestamp() WHERE id=$1`, [sourcePaymentId,
    JSON.stringify({ syntheticOnly: true, status: "captured", captured_at: capturedAt.toISOString(), subscription_id: sourceProviderSubId, method: "synthetic_source" })]);
  await pool.query(`CREATE FUNCTION bidmi_test_fail_synthetic_invoice() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'synthetic invoice failure injection' USING ERRCODE='P0001'; END; $$ LANGUAGE plpgsql`);
  await pool.query(`CREATE TRIGGER bidmi_test_fail_synthetic_invoice_trigger BEFORE INSERT ON billing_upgrade_synthetic_invoice_ledger FOR EACH ROW EXECUTE FUNCTION bidmi_test_fail_synthetic_invoice()`);
  const failedInvoiceAttempt = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/subscription/upgrade/synthetic/execute`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Idempotency-Key": `execute-${quote.id}` },
    body: JSON.stringify({ quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }),
  });
  assert.equal(failedInvoiceAttempt.status, 500, "invoice failure is surfaced after committed upgrade state without redispatching mutations");
  const awaitingInvoice = await pool.query(`SELECT o.status,j.status AS "invoiceStatus",j.attempts FROM billing_upgrade_synthetic_operations o
    JOIN billing_upgrade_synthetic_invoice_outbox j ON j."operationId"=o.id WHERE o."organizationId"=$1 AND o."quoteId"=$2`, [orgId, quote.id]);
  assert.deepEqual(awaitingInvoice.rows[0], { status: "SOURCE_CANCELLED", invoiceStatus: "FAILED", attempts: 1 });
  await pool.query(`DROP TRIGGER bidmi_test_fail_synthetic_invoice_trigger ON billing_upgrade_synthetic_invoice_ledger`);
  await pool.query(`DROP FUNCTION bidmi_test_fail_synthetic_invoice()`);
  await pool.query(`UPDATE billing_upgrade_synthetic_invoice_outbox SET "nextAttemptAt"=clock_timestamp() WHERE "organizationId"=$1
    AND "operationId"=(SELECT id FROM billing_upgrade_synthetic_operations WHERE "organizationId"=$1 AND "quoteId"=$2)`, [orgId, quote.id]);
  const first = await api("/subscription/upgrade/synthetic/execute", "POST", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `execute-${quote.id}`);
  const concurrentReplay = await Promise.all([
    api("/subscription/upgrade/synthetic/execute", "POST", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `execute-${quote.id}`),
    api("/subscription/upgrade/synthetic/execute", "POST", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `execute-${quote.id}`),
  ]).then((items) => items[0]);
  assert.equal(first.operationId, concurrentReplay.operationId);
  assert.equal(first.status, "COMPLETED");
  assert.equal(first.executionClass, "SYNTHETIC_ONLY");
  assert.ok(first.paymentId);
  const replayAfterServiceRestart = await api("/subscription/upgrade/synthetic/execute", "POST", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `execute-${quote.id}`);
  assert.equal(replayAfterServiceRestart.operationId, first.operationId);
  assert.equal(replayAfterServiceRestart.replayed, true);

  const persisted = await pool.query<any>(`SELECT o.status,o."replacementSubscriptionId",o."paymentId",o."invoiceId",o."executionClass",
    s."planPriceId",s."razorpaySubscriptionId",s."currentPeriodStart",s."currentPeriodEnd",s.version,
    (SELECT count(*)::int FROM billing_upgrade_synthetic_operations WHERE "organizationId"=$1) AS "operations",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_payments WHERE "organizationId"=$1) AS "syntheticPayments",
    (SELECT count(*)::int FROM payment_transactions WHERE "organizationId"=$1 AND "providerPayload"->>'syntheticOnly'='true' AND "providerPayload"->>'operationId' IS NOT NULL) AS "paymentTransactions",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_credit_reservations WHERE "organizationId"=$1 AND status='CONSUMED') AS "consumedCredits",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_provider_steps WHERE "organizationId"=$1 AND step='COLLECTION' AND status='CONFIRMED') AS "collectionSteps",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_invoice_ledger WHERE "organizationId"=$1) AS "invoices",
    (SELECT count(*)::int FROM subscription_history WHERE "subscriptionId"=s.id AND source='SYNTHETIC_UPGRADE') AS "history",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_invoice_outbox WHERE "organizationId"=$1 AND status='COMPLETED') AS "invoiceJobs"
    FROM billing_upgrade_synthetic_operations o JOIN organization_subscriptions s ON s.id=o."subscriptionId"
    WHERE o.id=$2 AND o."organizationId"=$1`, [orgId, first.operationId]);
  const row = persisted.rows[0];
  assert.equal(row.operations, 1); assert.equal(row.syntheticPayments, 1); assert.equal(row.paymentTransactions, 1);
  assert.equal(row.consumedCredits, 1); assert.equal(row.collectionSteps, 1); assert.equal(row.invoices, 1); assert.equal(row.history, 1); assert.equal(row.invoiceJobs, 1);
  assert.equal(row.status, "COMPLETED"); assert.equal(row.executionClass, "SYNTHETIC_ONLY");
  assert.equal(row.planPriceId, quotedDestination.rows[0]!.id,
    "the completed subscription must use the exact approved destination price captured by its immutable quote");
  assert.equal(row.razorpaySubscriptionId, first.replacementSubscriptionId); assert.equal(row.version, 8);
  assert.equal(new Date(row.currentPeriodStart).getTime(), periodStart.getTime()); assert.equal(new Date(row.currentPeriodEnd).getTime(), periodEnd.getTime());
  await assert.rejects(pool.query(`UPDATE billing_upgrade_synthetic_consents SET "consentVersion"='tampered' WHERE "quoteId"=$1`, [quote.id]), /immutable/);
  await assert.rejects(pool.query(`DELETE FROM billing_upgrade_synthetic_invoice_ledger WHERE "operationId"=$1`, [first.operationId]), /immutable/);
  await assert.rejects(pool.query(`UPDATE subscription_history SET reason='tampered' WHERE "subscriptionId"=$1 AND source='SYNTHETIC_UPGRADE'`, [subId]), /immutable/);
  assert.equal(await hasCompletedSyntheticUpgradeEntitlement(pool, orgId, subId, quotedDestination.rows[0]!.id), true,
    "only the completed synthetic operation, exact destination price, captured differential and consumed credit prove synthetic entitlement");

  const foreignOrgId = randomUUID(); const foreignUserId = randomUUID();
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Foreign Synthetic Tenant',$2,$3,$4)`, [foreignOrgId, `synthetic-foreign-${foreignOrgId.slice(0,8)}`, basicId, now]);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Foreign Synthetic Buyer','local-test-hash','BUYER','PROCUREMENT_ADMIN',$3,$4)`, [foreignUserId, `foreign-${foreignUserId.slice(0,8)}@example.invalid`, foreignOrgId, now]);
  const foreignToken = JWTService.signAccessToken({ sub: foreignUserId, email: `foreign-${foreignUserId.slice(0,8)}@example.invalid`, name: "Foreign Buyer",
    actorType: "BUYER", tokenVersion: 0, role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", isSystemAdmin: false,
    sessionId: randomUUID(), organizationId: foreignOrgId, planCode: "BASIC", features: null });
  const foreignResponse = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/subscription/upgrade/synthetic/operations/${first.operationId}`, { headers: { Authorization: `Bearer ${foreignToken}` } });
  assert.equal(foreignResponse.status, 404, "cross-tenant Buyer cannot read an operation");
  if (original.JWT_SECRET === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = original.JWT_SECRET;
  if (original.SYNTHETIC === undefined) delete process.env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED; else process.env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED = original.SYNTHETIC;
});

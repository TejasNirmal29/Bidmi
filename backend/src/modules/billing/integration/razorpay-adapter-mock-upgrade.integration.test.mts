import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { pool, shutdownDb } from "@/lib/prisma.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { hasCompletedSyntheticUpgradeEntitlement } from "../services/synthetic-upgrade-vertical-slice.service.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { BillingWebhookReplayError, PostgresBillingWebhookProcessor } from "../services/durable-webhook-processor.mts";
import { SyntheticUpgradeVerticalSliceService } from "../services/synthetic-upgrade-vertical-slice.service.mts";
import { RazorpayReplacementUpgradeError } from "../providers/razorpay/razorpay-replacement-upgrade-provider.mts";

test("authenticated HTTP Razorpay-adapter mock replacement upgrade persists and finalizes one differential payment across all monthly combinations", async (parentT) => {
  assert.equal(process.env.BIDMI_TEST_TARGET_KIND, "DISPOSABLE_POSTGRES_CLUSTER");
  const secret = `test-secret-${randomUUID()}`;
  const webhookSecret = `webhook-secret-${randomUUID()}`;
  const original = Object.fromEntries(["JWT_SECRET", "BILLING_MODE", "BILLING_PROVIDER_MODE", "BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED",
    "BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED", "BILLING_PLAN_CHANGE_EXECUTION_ENABLED", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET",
    "BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED", "BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL", "BIDMI_RAZORPAY_ADAPTER_MOCK_WEBHOOK_SECRET"]
    .map((key) => [key, process.env[key]]));
  let providerServer: Server | undefined;
  const counts = { createSubscription: 0, createOrder: 0, cancel: 0 };
  const subscriptions = new Map<string, any>();
  const orders = new Map<string, any>(); const payments = new Map<string, any>();
  const loseNextCancellationResponse = { value: false };
  const readBody = async (req: import("node:http").IncomingMessage) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  };
  providerServer = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1"); const method = req.method ?? "GET";
      const send = (status: number, value: unknown) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(value)); };
      if (method === "POST" && url.pathname === "/v1/subscriptions") {
        counts.createSubscription++; const body = await readBody(req); const id = `sub_${randomUUID().replaceAll("-", "")}`;
        const subscription = { id, plan_id: body.plan_id, status: "created", start_at: body.start_at, current_end: body.start_at,
          current_start: body.start_at, remaining_count: body.total_count, short_url: "https://checkout.razorpay.com/mock", notes: body.notes };
        subscriptions.set(id, subscription); return send(200, subscription);
      }
      const subMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[A-Za-z0-9]+)(?:\/(cancel))?$/);
      if (subMatch && method === "GET") return send(200, subscriptions.get(subMatch[1]) ?? { error: "not_found" });
      if (subMatch && method === "POST" && subMatch[2] === "cancel") {
        counts.cancel++; const body = await readBody(req); const old = subscriptions.get(subMatch[1]);
        old.status = "active"; old.cancel_at_cycle_end = Boolean(body.cancel_at_cycle_end); old.has_scheduled_changes = Boolean(body.cancel_at_cycle_end);
        if (loseNextCancellationResponse.value) { loseNextCancellationResponse.value = false; res.destroy(); return; }
        return send(200, old);
      }
      if (method === "GET" && url.pathname === "/v1/invoices") return send(200, { items: [] });
      if (method === "POST" && url.pathname === "/v1/orders") {
        counts.createOrder++; const body = await readBody(req); const order = { id: `order_${randomUUID().replaceAll("-", "")}`,
          amount: body.amount, currency: body.currency, status: "created", receipt: body.receipt, notes: body.notes };
        orders.set(order.id, order); return send(200, order);
      }
      const orderMatch = url.pathname.match(/^\/v1\/orders\/(order_[A-Za-z0-9]+)(?:\/(payments))?$/);
      if (orderMatch && method === "GET" && !orderMatch[2]) {
        const order = orders.get(orderMatch[1]); if (order && payments.size) order.status = "paid"; return send(200, order ?? {});
      }
      if (orderMatch && method === "GET" && orderMatch[2]) {
        return send(200, { items: [...payments.values()].filter((p) => p.order_id === orderMatch[1]) });
      }
      const payMatch = url.pathname.match(/^\/v1\/payments\/(pay_[A-Za-z0-9]+)$/);
      if (payMatch && method === "GET") return send(200, payments.get(payMatch[1]) ?? {});
      return send(404, { error: { description: `unhandled mock endpoint ${method} ${url.pathname}` } });
    } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: { description: String(error) } })); }
  });
  providerServer.listen(0, "127.0.0.1"); await new Promise<void>((r) => providerServer!.once("listening", r));
  const providerAddress = providerServer.address(); assert.ok(providerAddress && typeof providerAddress !== "string");
  Object.assign(process.env, { NODE_ENV: "test", JWT_SECRET: `jwt-${randomUUID()}-secret`, BILLING_MODE: "mock", RAZORPAY_KEY_ID: "rzp_test_local_mock",
    RAZORPAY_KEY_SECRET: secret, BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED: "true", BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL: `http://127.0.0.1:${providerAddress.port}/v1`,
    BIDMI_RAZORPAY_ADAPTER_MOCK_WEBHOOK_SECRET: webhookSecret });
  for (const key of ["BILLING_PROVIDER_MODE", "BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED", "BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED", "BILLING_PLAN_CHANGE_EXECUTION_ENABLED"]) delete process.env[key];
  parentT.after(async () => {
    if (providerServer) await new Promise<void>((r) => providerServer!.close(() => r()));
    for (const [key, value] of Object.entries(original)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  });

  for (const scenario of [
    { sourcePlanCode: "BASIC", sourceName: "Basic", interval: "MONTH" as const, sourceAmountMinor: 1180000, destinationPlanCode: "BUSINESS", destinationName: "Business", destinationAmountMinor: 2360000 },
    { sourcePlanCode: "BASIC", sourceName: "Basic", interval: "MONTH" as const, sourceAmountMinor: 1180000, destinationPlanCode: "ENTERPRISE", destinationName: "Enterprise", destinationAmountMinor: 4720000 },
    { sourcePlanCode: "BUSINESS", sourceName: "Business", interval: "MONTH" as const, sourceAmountMinor: 2360000, destinationPlanCode: "ENTERPRISE", destinationName: "Enterprise", destinationAmountMinor: 4720000 },
    { sourcePlanCode: "BASIC", sourceName: "Basic", interval: "YEAR" as const, sourceAmountMinor: 11800000, destinationPlanCode: "BUSINESS", destinationName: "Business", destinationAmountMinor: 23600000 },
    { sourcePlanCode: "BASIC", sourceName: "Basic", interval: "YEAR" as const, sourceAmountMinor: 11800000, destinationPlanCode: "ENTERPRISE", destinationName: "Enterprise", destinationAmountMinor: 47200000 },
    { sourcePlanCode: "BUSINESS", sourceName: "Business", interval: "YEAR" as const, sourceAmountMinor: 23600000, destinationPlanCode: "ENTERPRISE", destinationName: "Enterprise", destinationAmountMinor: 47200000 },
  ]) {
  await parentT.test(`${scenario.sourcePlanCode} -> ${scenario.destinationPlanCode} ${scenario.interval}`, async (t) => {
    let httpServer: Server | undefined;
    let disposablePriceIds: string[] = [];
    counts.createSubscription = 0; counts.createOrder = 0; counts.cancel = 0;
    const sourceProviderId = `sub_${randomUUID().replaceAll("-", "")}`;
    subscriptions.set(sourceProviderId, { id: sourceProviderId, plan_id: "plan_source", status: "active", current_end: Math.floor(Date.now()/1000)+86400,
      current_start: Math.floor(Date.now()/1000)-86400, start_at: Math.floor(Date.now()/1000)-86400, remaining_count: 11, notes: {} });
    t.after(async () => {
      if (httpServer) await new Promise<void>((r) => httpServer!.close(() => r()));
      if (disposablePriceIds.length) {
        const closedPrices = await pool.query(`UPDATE plan_prices SET "isApproved"=FALSE,"effectiveUntil"=clock_timestamp(),"updatedAt"=clock_timestamp()
          WHERE id=ANY($1::text[])`, [disposablePriceIds]);
        assert.equal(closedPrices.rowCount, disposablePriceIds.length, "test-only price rows are closed before other billing integration tests run");
      }
    });

  const now = new Date(); const periodStart = new Date(now.getTime()-15*86400000); const periodEnd = new Date(Math.floor((now.getTime()+15*86400000)/1000)*1000);
  subscriptions.get(sourceProviderId).current_end = Math.floor(periodEnd.getTime()/1000);
  const orgId = randomUUID(), userId = randomUUID(), customerId = randomUUID(), subId = randomUUID(), sourcePaymentId = randomUUID();
  const priceSource = randomUUID(), priceDestination = randomUUID();
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,$2,$3,$6),($4,$5,$7,$6) ON CONFLICT(code) DO NOTHING`,
    [randomUUID(),scenario.sourcePlanCode,scenario.sourceName,randomUUID(),scenario.destinationPlanCode,now,scenario.destinationName]);
  const planRows = await pool.query<{id:string;code:string}>(`SELECT id,code FROM plans WHERE code IN ($1,$2)`, [scenario.sourcePlanCode, scenario.destinationPlanCode]);
  const sourcePlanId = planRows.rows.find((p) => p.code === scenario.sourcePlanCode)!.id, destinationPlanId = planRows.rows.find((p) => p.code === scenario.destinationPlanCode)!.id;
  const priceVersions = await pool.query<{ sourceVersion: number; destinationVersion: number }>(`SELECT
    COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$1 AND interval=$3),0)::int AS "sourceVersion",
    COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$2 AND interval=$3),0)::int AS "destinationVersion"`, [sourcePlanId,destinationPlanId,scenario.interval]);
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Razorpay Mock Upgrade',$2,$3,$4)`, [orgId,`rzp-mock-${orgId.slice(0,8)}`,sourcePlanId,now]);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Mock Buyer','test','BUYER','PROCUREMENT_ADMIN',$3,$4)`,[userId,`rzpm-${userId.slice(0,8)}@example.invalid`,orgId,now]);
  await pool.query(`INSERT INTO billing_customers(id,"organizationId","contactEmail","updatedAt") VALUES ($1,$2,'mock@example.invalid',$3)`,[customerId,orgId,now]);
  const sourceRazorpayPlanId = `plan_source${orgId.slice(0, 8)}`, destinationRazorpayPlanId = `plan_dest${orgId.slice(0, 8)}`;
  subscriptions.get(sourceProviderId).plan_id = sourceRazorpayPlanId;
  await pool.query(`INSERT INTO plan_prices(id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES
    ($1,$2,$6,$12,'INR',$8,TRUE,$10,clock_timestamp(),$5),($3,$4,$7,$12,'INR',$9,TRUE,$11,clock_timestamp(),$5)`,
    [priceSource,sourcePlanId,priceDestination,destinationPlanId,now,priceVersions.rows[0]!.sourceVersion+1,priceVersions.rows[0]!.destinationVersion+1,scenario.sourceAmountMinor,scenario.destinationAmountMinor,sourceRazorpayPlanId,destinationRazorpayPlanId,scenario.interval]);
  disposablePriceIds = [priceSource, priceDestination];
  await pool.query(`INSERT INTO organization_subscriptions(id,"organizationId","billingCustomerId","planPriceId",status,"idempotencyKey","razorpaySubscriptionId","currentPeriodStart","currentPeriodEnd",version,"updatedAt")
    VALUES($1,$2,$3,$4,'ACTIVE',$5,$6,$7,$8,4,$9)`,[subId,orgId,customerId,priceSource,`mock-sub-${subId}`,sourceProviderId,periodStart,periodEnd,now]);
  const capturedAt = new Date(now.getTime()-10*86400000);
  await pool.query(`INSERT INTO payment_transactions(id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES($1,$2,$3,$4,$9,$8,'INR','SUCCEEDED',$5,$5,$6::jsonb,$7,$7)`,[sourcePaymentId,orgId,subId,`mock-source-${sourcePaymentId}`,capturedAt,
      JSON.stringify({syntheticOnly:true,status:"captured",captured_at:capturedAt.toISOString(),subscription_id:sourceProviderId,method:"synthetic_source"}),now,scenario.sourceAmountMinor,`pay_source_mock_${orgId.slice(0,8)}`]);

  const express = (await import("express")).default; const router = (await import("../api/routes.mts")).default;
  const { mountRazorpayAdapterMockWebhook } = await import("../providers/razorpay/razorpay-adapter-mock-webhook.mts");
  const { globalErrorHandler } = await import("@/middlewares/error.middleware.mts");
  const JWTService = (await import("@/lib/jwt.mts")).default;
  const app = express(); mountRazorpayAdapterMockWebhook(app); app.use(express.json()); app.use("/api/v1/billing",router); app.use(globalErrorHandler); httpServer = app.listen(0,"127.0.0.1");
  await new Promise<void>((r) => httpServer!.once("listening",r)); const address = httpServer.address(); assert.ok(address && typeof address !== "string");
  const token = JWTService.signAccessToken({sub:userId,email:`rzpm-${userId.slice(0,8)}@example.invalid`,name:"Mock Buyer",actorType:"BUYER",tokenVersion:0,role:"BUYER",
    buyerPermission:"PROCUREMENT_ADMIN",isSystemAdmin:false,sessionId:randomUUID(),organizationId:orgId,planCode:scenario.sourcePlanCode,features:null});
  const call = async (path:string, method="GET", body?:any, idem?:string) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${path}`,{method,headers:{Authorization:`Bearer ${token}`,...(body?{"Content-Type":"application/json"}:{}),...(idem?{"Idempotency-Key":idem}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const text=await response.text(); let payload:any; try { payload=JSON.parse(text); } catch { payload={raw:text.slice(0,1000)}; }
    assert.ok(response.ok,`${method} ${path}: ${response.status} ${JSON.stringify(payload)}`); return payload.data;
  };
  const availabilityPath = "/subscription/upgrade/availability";
  const availability = async () => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${availabilityPath}`, { headers: { Authorization: `Bearer ${token}` } });
    const payload = await response.json() as { data?: { razorpayMockUpgradeAvailable?: boolean } };
    assert.equal(response.status, 200);
    assert.equal(typeof payload.data?.razorpayMockUpgradeAvailable, "boolean", "new availability field is present without removing the existing response");
    return payload.data!.razorpayMockUpgradeAvailable!;
  };
  assert.equal(await availability(), true, "authorized Buyer in the verified isolated runtime sees the dedicated availability flag");
  assert.deepEqual(counts, { createSubscription: 0, createOrder: 0, cancel: 0 }, "availability performs no provider mutations");
  const availabilityEnv = Object.fromEntries(["NODE_ENV", "BILLING_MODE", "BILLING_PROVIDER_MODE", "BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED", "BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL",
    "BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED", "BIDMI_TEST_EXPECTED_DATABASE"].map((key) => [key, process.env[key]]));
  const withEnv = async (changes: Record<string, string | undefined>) => {
    for (const [key, value] of Object.entries(changes)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    try { return await availability(); }
    finally { for (const [key, value] of Object.entries(availabilityEnv)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } }
  };
  assert.equal(await withEnv({ BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED: "false" }), false, "dedicated policy disabled fails closed");
  assert.equal(await withEnv({ NODE_ENV: "development" }), false, "ordinary development fails closed");
  assert.equal(await withEnv({ BILLING_MODE: "test" }), false, "ordinary provider Test Mode fails closed");
  assert.equal(await withEnv({ BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true" }), false, "ordinary Test Checkout is not mock-upgrade authorization");
  assert.equal(await withEnv({ BILLING_PROVIDER_MODE: "razorpay_live" }), false, "external provider configuration fails closed");
  assert.equal(await withEnv({ NODE_ENV: "production" }), false, "production fails closed");
  assert.equal(await withEnv({ BIDMI_TEST_EXPECTED_DATABASE: "bidmi_dev" }), false, "database identity mismatch fails closed");
  assert.equal(await withEnv({ BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL: "http://192.0.2.1:12345/v1" }), false, "non-loopback provider fails closed");
  const unauthorizedToken = JWTService.signAccessToken({sub:userId,email:`rzpm-${userId.slice(0,8)}@example.invalid`,name:"Mock Buyer",actorType:"BUYER",tokenVersion:0,role:"BUYER",
    buyerPermission:"PROCUREMENT_STAFF",isSystemAdmin:false,sessionId:randomUUID(),organizationId:orgId,planCode:"BASIC",features:null});
  const unauthorizedAvailability = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${availabilityPath}`, { headers: { Authorization: `Bearer ${unauthorizedToken}` } });
  assert.equal(unauthorizedAvailability.status, 403, "non-admin Buyer cannot use the availability endpoint");
  const postStatus = async (path:string, body:any, idem?:string) => (await fetch(`http://127.0.0.1:${address.port}/api/v1/billing${path}`,
    {method:"POST",headers:{Authorization:`Bearer ${token}`,"Content-Type":"application/json",...(idem?{"Idempotency-Key":idem}:{})},body:JSON.stringify(body)})).status;
  // Keep this classification-only Test Mode operation on its own synthetic
  // organization so it cannot reserve the actual scenario's source credit.
  const classOrgId=randomUUID(),classUserId=randomUUID(),classCustomerId=randomUUID(),classSubscriptionId=randomUUID(),classPaymentId=randomUUID();
  const classProviderSubscriptionId=`sub_class${classOrgId.replaceAll("-","")}`;
  const classCapturedAt=new Date(now.getTime()-9*86400000);
  await pool.query(`INSERT INTO organizations(id,name,slug,"planId","updatedAt") VALUES($1,'Test Mode Classification',$2,$3,$4)`,[classOrgId,`test-class-${classOrgId.slice(0,8)}`,sourcePlanId,now]);
  await pool.query(`INSERT INTO users(id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES($1,$2,'Test Mode Buyer','test','BUYER','PROCUREMENT_ADMIN',$3,$4)`,[classUserId,`test-class-${classUserId.slice(0,8)}@example.invalid`,classOrgId,now]);
  await pool.query(`INSERT INTO billing_customers(id,"organizationId","contactEmail","updatedAt") VALUES($1,$2,'test-class@example.invalid',$3)`,[classCustomerId,classOrgId,now]);
  await pool.query(`INSERT INTO organization_subscriptions(id,"organizationId","billingCustomerId","planPriceId",status,"idempotencyKey","razorpaySubscriptionId","currentPeriodStart","currentPeriodEnd",version,"updatedAt")
    VALUES($1,$2,$3,$4,'ACTIVE',$5,$6,$7,$8,1,$9)`,[classSubscriptionId,classOrgId,classCustomerId,priceSource,`test-class-sub-${classSubscriptionId}`,classProviderSubscriptionId,periodStart,periodEnd,now]);
  await pool.query(`INSERT INTO payment_transactions(id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES($1,$2,$3,$4,$5,$6,'INR','SUCCEEDED',$7,$7,$8::jsonb,$9,$9)`,[classPaymentId,classOrgId,classSubscriptionId,`test-class-pay-${classPaymentId}`,`pay_class${classOrgId.replaceAll("-","")}`,
      scenario.sourceAmountMinor,classCapturedAt,JSON.stringify({syntheticOnly:false,status:"captured",captured_at:classCapturedAt.toISOString(),subscription_id:classProviderSubscriptionId,amount_refunded:0}),now]);
  const classificationQuotes = new SyntheticUpgradeVerticalSliceService(pool,true);
  const testModeQuote = await classificationQuotes.createQuote({organizationId:classOrgId,userId:classUserId},{
    destinationPlanCode:scenario.destinationPlanCode,idempotencyKey:`test-mode-class-${orgId}`,executionClass:"RAZORPAY_TEST_MODE",
  });
  assert.equal(testModeQuote.executionClass,"RAZORPAY_TEST_MODE");
  await classificationQuotes.consent({organizationId:classOrgId,userId:classUserId},{quoteId:testModeQuote.id,quoteFingerprint:testModeQuote.quoteFingerprint,
    consentVersion:"razorpay-test-mode-consent-v1",idempotencyKey:`test-mode-consent-${classOrgId}`});
  const testModeConsent = await pool.query<{consentVersion:string;consentSnapshot:Record<string,unknown>}>(
    `SELECT "consentVersion","consentSnapshot" FROM billing_upgrade_synthetic_consents WHERE "quoteId"=$1`,[testModeQuote.id]);
  assert.equal(testModeConsent.rows[0]?.consentVersion,"razorpay-test-mode-consent-v1");
  assert.equal(testModeConsent.rows[0]?.consentSnapshot.noRealPayment,false,"consent does not mislabel Test Mode collection as synthetic-only");
  const { RazorpayAdapterMockUpgradeService: TestModeClassificationService } = await import("../services/razorpay-adapter-mock-upgrade.service.mts");
  const testModeDispatches: string[] = [];
  let replacementCreateDispatches = 0;
  const classificationService = new TestModeClassificationService(pool, {
    createReplacementSubscription: async () => {
      replacementCreateDispatches++;
      if (scenario.interval === "MONTH") throw new RazorpayReplacementUpgradeError("SOURCE_PERIOD_MISMATCH", "source time differs before POST", "PRE_DISPATCH_FAILURE");
      return { replacementSubscriptionId: `sub_testclass_${orgId.replaceAll("-", "")}`, shortUrl: "http://127.0.0.1/test-checkout" };
    },
    createDifferentialOrder: async (input: { operationId: string; amountMinor: number; currency: string }) => {
      if (scenario.interval === "YEAR") throw new RazorpayReplacementUpgradeError("CHECKOUT_KEY_UNAVAILABLE", "invalid key before Order POST", "PRE_DISPATCH_FAILURE");
      return { orderId: `order_class_${input.operationId.replaceAll("-", "")}`, amountMinor: input.amountMinor, currency: input.currency,
        checkout: { order_id: `order_class_${input.operationId.replaceAll("-", "")}`, amount: input.amountMinor, currency: input.currency } };
    },
  } as any, true, {
    reserveSourceSubscription: async (input: { idempotencyKey: string }) => { testModeDispatches.push(`SUBSCRIPTION:${input.idempotencyKey}`); },
    reserveDifferentialOrder: async (input: { idempotencyKey: string }) => { testModeDispatches.push(`ORDER:${input.idempotencyKey}`); },
    recordCheckoutAttempt: async (input: { idempotencyKey: string }) => { testModeDispatches.push(`CHECKOUT:${input.idempotencyKey}`); },
  }, "RAZORPAY_TEST_MODE");
  const classifiedOperation = await classificationService.begin({ organizationId: classOrgId, userId: classUserId }, {
    quoteId: testModeQuote.id, quoteFingerprint: testModeQuote.quoteFingerprint, idempotencyKey: `test-mode-operation-${classOrgId}`,
  });
  const persistedTestOperation = await pool.query<{ executionClass: string }>(
    `SELECT "executionClass" FROM billing_upgrade_synthetic_operations WHERE id=$1 AND "organizationId"=$2`, [classifiedOperation.operationId,classOrgId]);
  assert.equal(persistedTestOperation.rows[0]?.executionClass, "RAZORPAY_TEST_MODE", "new Test Mode operation preserves the runtime provider class");
  if (["MONTH", "YEAR"].includes(scenario.interval)) {
    assert.equal(classifiedOperation.status, "RECONCILIATION_REQUIRED");
    const failedStep = await pool.query<any>(`SELECT status,response FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND step=$2`,
      [classifiedOperation.operationId, scenario.interval === "MONTH" ? "REPLACEMENT_CREATE" : "DIFFERENTIAL_ORDER_CREATE"]);
    assert.equal(failedStep.rows[0]?.status, "FAILED");
    assert.equal(failedStep.rows[0]?.response?.outcome, "PRE_DISPATCH_FAILURE");
    const recovered = await classificationService.reconcile({ organizationId: classOrgId, userId: classUserId }, classifiedOperation.operationId);
    assert.equal(recovered.status, "FAILED", "pre-dispatch failure is resolved through the guarded reconciliation service");
    const recoveredCredit = await pool.query<any>(`SELECT r.status,r."releasedAt",o.status AS "operationStatus",
        (SELECT count(*)::int FROM billing_upgrade_audit_events a WHERE a."idempotencyKey"=$2) AS "auditCount"
      FROM billing_upgrade_synthetic_credit_reservations r JOIN billing_upgrade_synthetic_operations o ON o.id=r."operationId"
      WHERE o.id=$1`, [classifiedOperation.operationId, `pre-dispatch-credit-release:${classifiedOperation.operationId}`]);
    assert.equal(recoveredCredit.rows[0]?.status, "RELEASED");
    assert.ok(recoveredCredit.rows[0]?.releasedAt instanceof Date);
    assert.equal(recoveredCredit.rows[0]?.operationStatus, "FAILED");
    assert.equal(recoveredCredit.rows[0]?.auditCount, 1);
    const duplicateRecovery = await classificationService.reconcile({ organizationId: classOrgId, userId: classUserId }, classifiedOperation.operationId);
    assert.equal(duplicateRecovery.status, "FAILED");
    assert.equal(replacementCreateDispatches, scenario.interval === "MONTH" ? 1 : 0, "duplicate recovery does not redispatch provider subscription creation");
  }
  assert.deepEqual(testModeDispatches, scenario.interval === "MONTH"
    ? [`SUBSCRIPTION:upgrade-replacement:${classifiedOperation.operationId}`]
    : [`ORDER:${classifiedOperation.operationId}:differential-order`]);
  const quote=await call("/subscription/upgrade/razorpay/mock/quote","POST",{destinationPlanCode:scenario.destinationPlanCode},`q-${orgId}`);
  assert.equal(quote.executionClass,"RAZORPAY_ADAPTER_MOCK");
  const mockProviderUrl = process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL;
  process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL = "http://192.0.2.1:12345/v1";
  assert.equal(await postStatus("/subscription/upgrade/razorpay/mock/execute", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `e-${quote.id}`), 404,
    "direct execution independently rejects a non-loopback provider even when no UI availability check is used");
  process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL = mockProviderUrl!;
  process.env.BIDMI_TEST_EXPECTED_DATABASE = "bidmi_dev";
  assert.equal(await postStatus("/subscription/upgrade/razorpay/mock/execute", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `e-${quote.id}`), 404,
    "direct execution independently rejects an invalid live database identity");
  process.env.BIDMI_TEST_EXPECTED_DATABASE = availabilityEnv.BIDMI_TEST_EXPECTED_DATABASE!;
  await call("/subscription/upgrade/razorpay/mock/consent","POST",{quoteId:quote.id,quoteFingerprint:quote.quoteFingerprint},`c-${quote.id}`);
  process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED = "false";
  assert.equal(await availability(), false, "availability becomes false when execution policy is disabled");
  assert.equal(await postStatus("/subscription/upgrade/razorpay/mock/execute", { quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint }, `e-${quote.id}`), 404,
    "direct execution independently rejects while availability requirements fail");
  process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED = "true";
  const begun=await call("/subscription/upgrade/razorpay/mock/execute","POST",{quoteId:quote.id,quoteFingerprint:quote.quoteFingerprint},`e-${quote.id}`);
  let replacementId: string | null = null;
  let authorizationPaymentId: string | null = null;
  let orderId: string;
  if (scenario.interval === "YEAR") {
    assert.equal(begun.status,"AWAITING_PAYMENT",JSON.stringify(begun));
    assert.equal(begun.replacementSubscriptionId,null);
    assert.equal(counts.createSubscription,0);
    assert.equal(counts.createOrder,1);
    orderId = begun.orderId;
  } else {
    assert.equal(begun.status,"REPLACEMENT_CREATED",JSON.stringify(begun)); assert.equal(counts.createSubscription,1);
    replacementId=begun.replacementSubscriptionId!; const replacement=subscriptions.get(replacementId!); replacement.status="authenticated";
    assert.equal(begun.authorizationUrl,"https://checkout.razorpay.com/mock");
    const authPaymentId=`pay_auth${randomUUID().replaceAll("-","")}`;
    authorizationPaymentId = authPaymentId;
    // A ₹5 authorization fully reversed by the provider is not captured
    // subscription revenue and must never become a differential ledger row.
    payments.set(authPaymentId,{id:authPaymentId,subscription_id:replacementId,status:"refunded",amount:500,currency:"INR",captured:false,
      amount_refunded:500,refund_status:"full",method:"card"});
    const authSignature=createHmac("sha256",secret).update(`${authPaymentId}|${replacementId}`).digest("hex");
    const authPath=`/subscription/upgrade/razorpay/mock/operations/${begun.operationId}/authorization/complete`;
    assert.equal(await postStatus(authPath,{razorpay_payment_id:authPaymentId,razorpay_subscription_id:replacementId,razorpay_signature:"0".repeat(64)}),400,
      "invalid mandate callback does not poison the valid authorization attempt");
    const authorized=await call(authPath,"POST",{razorpay_payment_id:authPaymentId,razorpay_subscription_id:replacementId,razorpay_signature:authSignature});
    assert.equal(authorized.status,"AWAITING_PAYMENT"); assert.ok(authorized.checkout?.order_id); assert.equal(counts.createOrder,1);
    orderId = authorized.checkout.order_id;
  }
  const paymentId=`pay_${randomUUID().replaceAll("-","")}`;
  const paidOrder=orders.get(orderId); paidOrder.status="paid";
  const providerEventAt=Math.floor(Date.now()/1000);
  const payment={id:paymentId,order_id:orderId,status:"captured",captured:true,amount:paidOrder.amount,currency:"INR",created_at:providerEventAt-10,
    amount_refunded:0,refund_status:"none",method:"card"}; payments.set(paymentId,payment);
  const signature=createHmac("sha256",secret).update(`${orderId}|${paymentId}`).digest("hex");
  const paymentPath=`/subscription/upgrade/razorpay/mock/operations/${begun.operationId}/checkout/complete`;
  assert.equal(await postStatus(paymentPath,{razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:"0".repeat(64)}),400,
    "invalid differential callback is rejected before the payment verification intent is persisted");
  assert.equal(await postStatus(paymentPath,{razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:signature}),409,
    "a provider Payment response without authoritative capture time waits for signed webhook evidence");
  const webhookBody=Buffer.from(JSON.stringify({event:"payment.captured",created_at:providerEventAt,payload:{payment:{entity:payment}}}));
  const webhookSignature=createHmac("sha256",webhookSecret).update(webhookBody).digest("hex");
  const providerEventId=`evt_${randomUUID().replaceAll("-","")}`;
  const invalidWebhook=await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay-upgrade-mock`,
    {method:"POST",headers:{"Content-Type":"application/json","X-Razorpay-Signature":"0".repeat(64),"X-Razorpay-Event-Id":providerEventId},body:webhookBody});
  assert.equal(invalidWebhook.status,401,"invalid raw-body webhook signatures are rejected");
  const webhookResponse=await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay-upgrade-mock`,
    {method:"POST",headers:{"Content-Type":"application/json","X-Razorpay-Signature":webhookSignature,"X-Razorpay-Event-Id":providerEventId},body:webhookBody});
  assert.equal(webhookResponse.status,202,"signed webhook is durably accepted before the worker processes it");
  const { createRazorpayAdapterMockProvider } = await import("../providers/razorpay/razorpay-replacement-upgrade-runtime.mts");
  const { RazorpayAdapterMockUpgradeService } = await import("../services/razorpay-adapter-mock-upgrade.service.mts");
  const { createRazorpayAdapterMockUpgradeWorker } = await import("../services/razorpay-adapter-mock-upgrade.worker.mts");
  const service=new RazorpayAdapterMockUpgradeService(pool,createRazorpayAdapterMockProvider(),true);
  const reconcileCancellationByReadback = scenario.sourcePlanCode === "BASIC" && scenario.destinationPlanCode === "BUSINESS" && scenario.interval === "MONTH";
  if (reconcileCancellationByReadback) loseNextCancellationResponse.value = true;
  const recovery=await createRazorpayAdapterMockUpgradeWorker(service,true).runOnce() as { webhooksProcessed: number };
  const webhookDiagnostic=await pool.query(`SELECT e.status,e."lastErrorCode",o.status AS "opStatus",o."lastErrorCode" AS "opLastError" FROM billing_upgrade_razorpay_mock_webhook_events e JOIN billing_upgrade_synthetic_operations o ON o.id=$2 WHERE e."providerEventId"=$1`,[providerEventId,begun.operationId]);
  assert.equal(recovery.webhooksProcessed,1,JSON.stringify({recovery,event:webhookDiagnostic.rows[0]}));
  if (reconcileCancellationByReadback) assert.equal(loseNextCancellationResponse.value,false,"test provider applied the cancellation but dropped its response");
  const duplicateWebhook=await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay-upgrade-mock`,
    {method:"POST",headers:{"Content-Type":"application/json","X-Razorpay-Signature":webhookSignature,"X-Razorpay-Event-Id":providerEventId},body:webhookBody});
  assert.equal(duplicateWebhook.status,200,"duplicate provider webhook event is acknowledged without replaying collection");
  const expectedCancel = scenario.interval === "YEAR" ? 0 : 1;
  const completed=await call(`/subscription/upgrade/razorpay/mock/operations/${begun.operationId}`);
  assert.equal(completed.status,"COMPLETED"); assert.equal(counts.createOrder,1); assert.equal(counts.cancel,expectedCancel);
  if (scenario.interval === "MONTH") {
    await pool.query(`UPDATE organization_subscriptions SET "providerStatus"='active',"providerSnapshotSubscriptionId"=$2,
      "providerSnapshotVerifiedAt"=clock_timestamp(),"providerStartAt"=NULL WHERE id=$1`,[subId,sourceProviderId]);
    const refreshed = await service.reconcile({ organizationId:orgId,userId },begun.operationId);
    assert.equal(refreshed.providerSnapshot?.status,"authenticated","completed operation readback stores the actual future-start provider status");
    const correctedSnapshot = await pool.query<any>(`SELECT status::text AS access_status,"providerStatus","razorpaySubscriptionId",
      "providerSnapshotSubscriptionId","providerSnapshotVerifiedAt","providerStartAt" FROM organization_subscriptions WHERE id=$1`,[subId]);
    assert.equal(correctedSnapshot.rows[0]?.access_status,"ACTIVE","provider snapshot correction does not revoke customer access");
    assert.equal(correctedSnapshot.rows[0]?.providerStatus,"authenticated");
    assert.equal(correctedSnapshot.rows[0]?.providerSnapshotSubscriptionId,replacementId);
    assert.ok(correctedSnapshot.rows[0]?.providerSnapshotVerifiedAt instanceof Date);
    assert.ok(correctedSnapshot.rows[0]?.providerStartAt instanceof Date);
  }
  if (scenario.interval === "MONTH") {
    const cancellationStep = await pool.query<{ status: string; response: Record<string, unknown> }>(
      `SELECT status,response FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND step='SOURCE_CANCELLATION'`, [begun.operationId]);
    assert.equal(cancellationStep.rows[0]?.status,"CONFIRMED","completed monthly replacement upgrade cannot retain an ambiguous cancellation step");
    assert.equal(cancellationStep.rows[0]?.response?.confirmed === true || cancellationStep.rows[0]?.response?.providerReadbackVerified === true,true,
      "source cancellation confirmation includes provider response or readback evidence");
    if (reconcileCancellationByReadback) {
      assert.equal(cancellationStep.rows[0]?.response?.providerReadbackVerified,true,
        "lost cancellation response is completed only after provider readback verifies the scheduled cancellation");
      assert.equal(counts.cancel,1,"readback recovery does not issue a second cancellation POST");

      // Reproduce a legacy operation that says COMPLETED while its mandatory
      // cancellation step is ambiguous. Readback must repair the step or lower
      // the operation to an explicit reconciliation state.
      await pool.query(`UPDATE billing_upgrade_synthetic_provider_steps SET status='AMBIGUOUS',response=NULL,"confirmedAt"=NULL
        WHERE "operationId"=$1 AND step='SOURCE_CANCELLATION'`,[begun.operationId]);
      const sourceState = subscriptions.get(sourceProviderId);
      sourceState.cancel_at_cycle_end = false; sourceState.has_scheduled_changes = false;
      const unresolvedLegacy = await service.reconcile({ organizationId:orgId,userId },begun.operationId);
      assert.equal(unresolvedLegacy.status,"RECONCILIATION_REQUIRED","completed legacy operation is downgraded while cancellation remains unverified");
      assert.equal(counts.cancel,1,"reconciliation readback never retries the cancellation POST");
      sourceState.cancel_at_cycle_end = true; sourceState.has_scheduled_changes = true;
      const recoveredLegacy = await service.reconcile({ organizationId:orgId,userId },begun.operationId);
      assert.equal(recoveredLegacy.status,"COMPLETED",`RECOVERY_JSON=${JSON.stringify(recoveredLegacy)}`);
      const repairedStep = await pool.query(`SELECT status,response FROM billing_upgrade_synthetic_provider_steps WHERE "operationId"=$1 AND step='SOURCE_CANCELLATION'`,[begun.operationId]);
      assert.equal(repairedStep.rows[0]?.status,"CONFIRMED");
      assert.equal(repairedStep.rows[0]?.response?.providerReadbackVerified,true);
    }
  }
  const persisted=await pool.query<any>(`SELECT o.status,o."executionClass",o."replacementSubscriptionId",o."orderId",o."paymentId",o."invoiceId",
    org."billingEnforced" AS "billingEnforced",
    s."planPriceId",s."razorpaySubscriptionId",s."providerStatus",s."providerSnapshotSubscriptionId",s."providerSnapshotVerifiedAt",
    s."providerStartAt",s."providerPaidCount",s."providerTotalCount",s.version,s."currentPeriodStart",s."currentPeriodEnd",
    (SELECT status FROM billing_upgrade_synthetic_credit_reservations WHERE "operationId"=o.id) AS "creditStatus",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_payments WHERE "operationId"=o.id) AS "paymentRows",
    (SELECT count(*)::int FROM payment_transactions WHERE "organizationId"=o."organizationId" AND "providerPayload"->>'operationId'=o.id::text) AS "providerPayments",
    (SELECT count(*)::int FROM billing_upgrade_synthetic_invoice_ledger WHERE "operationId"=o.id) AS "invoiceRows",
    (SELECT "invoiceId" FROM billing_upgrade_synthetic_invoice_ledger WHERE "operationId"=o.id) AS "ledgerInvoiceId",
    (SELECT "invoiceId" FROM billing_upgrade_synthetic_invoice_outbox WHERE "operationId"=o.id) AS "outboxInvoiceId",
    (SELECT status FROM billing_upgrade_synthetic_invoice_outbox WHERE "operationId"=o.id) AS "invoiceOutboxStatus",
    (SELECT count(*)::int FROM billing_invoices bi JOIN payment_transactions pt ON pt.id=bi."paymentId"
      WHERE pt."organizationId"=o."organizationId" AND pt."providerPayload"->>'operationId'=o.id::text) AS "legalInvoiceRows",
    (SELECT count(*)::int FROM subscription_history WHERE "subscriptionId"=s.id AND source='RAZORPAY_MOCK_UPGRADE') AS "historyRows"
    FROM billing_upgrade_synthetic_operations o JOIN organization_subscriptions s ON s.id=o."subscriptionId"
    JOIN organizations org ON org.id=o."organizationId" WHERE o.id=$1 AND o."organizationId"=$2`,[begun.operationId,orgId]);
  const row=persisted.rows[0]; assert.equal(row.status,"COMPLETED"); assert.equal(row.executionClass,"RAZORPAY_ADAPTER_MOCK");
  assert.equal(row.billingEnforced,true,"a completed paid upgrade enables backend subscription entitlement enforcement");
  assert.equal(row.replacementSubscriptionId,replacementId); assert.equal(row.razorpaySubscriptionId,scenario.interval === "YEAR" ? sourceProviderId : replacementId); assert.equal(row.orderId,orderId); assert.equal(row.paymentId,paymentId);
  assert.equal(row.planPriceId,priceDestination); assert.equal(row.creditStatus,"CONSUMED"); assert.equal(row.paymentRows,1); assert.equal(row.providerPayments,1);
  if (scenario.interval === "MONTH") {
    assert.equal(row.status,"COMPLETED");
    const providerSnapshot = await pool.query<any>(`SELECT status::text AS "accessStatus","providerStatus","providerSnapshotSubscriptionId","providerSnapshotVerifiedAt","providerStartAt"
      FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`,[subId,orgId]);
    assert.equal(providerSnapshot.rows[0]?.accessStatus,"ACTIVE","paid customer access remains active independently of provider mandate status");
    assert.equal(providerSnapshot.rows[0]?.providerStatus,"authenticated","a future-start replacement is not prematurely marked provider-active");
    assert.equal(providerSnapshot.rows[0]?.providerSnapshotSubscriptionId,replacementId);
    assert.ok(providerSnapshot.rows[0]?.providerSnapshotVerifiedAt instanceof Date,"finalization records a verified provider snapshot timestamp");
  }
  assert.equal(row.invoiceRows,1); assert.equal(row.historyRows,1); assert.equal(Number(row.version),5);
  const immutableUpgradePayment = await pool.query<{ purpose: string; executionClass: string; providerOrderId: string; providerSubscriptionId: string | null; planPriceId: string; amountMinor: number; snapshot: Record<string, any> }>(`
    SELECT c.purpose,c."executionClass",c."providerOrderId",c."providerSubscriptionId",c."planPriceId",p."amountMinor",c.snapshot
    FROM billing_payment_contexts c JOIN payment_transactions p ON p.id=c."paymentId"
    WHERE p."organizationId"=$1 AND p."razorpayPaymentId"=$2`,[orgId,paymentId]);
  assert.equal(immutableUpgradePayment.rowCount,1,"captured upgrade differential has one immutable billing context");
  assert.equal(immutableUpgradePayment.rows[0]!.purpose,"UPGRADE");
  assert.equal(immutableUpgradePayment.rows[0]!.executionClass,"RAZORPAY_ADAPTER_MOCK");
  assert.equal(immutableUpgradePayment.rows[0]!.providerOrderId,orderId);
  assert.equal(immutableUpgradePayment.rows[0]!.planPriceId,priceDestination);
  assert.equal(immutableUpgradePayment.rows[0]!.snapshot.upgrade.sourcePlanPriceId,priceSource);
  assert.equal(immutableUpgradePayment.rows[0]!.snapshot.upgrade.destinationPlanPriceId,priceDestination);
  assert.equal(immutableUpgradePayment.rows[0]!.snapshot.upgrade.differentialMinor,immutableUpgradePayment.rows[0]!.amountMinor);
  assert.equal(immutableUpgradePayment.rows[0]!.snapshot.payment.capturedAmountMinor,immutableUpgradePayment.rows[0]!.amountMinor);
  assert.ok(Number.isSafeInteger(immutableUpgradePayment.rows[0]!.snapshot.upgrade.reservedCreditMinor));
  assert.equal(row.ledgerInvoiceId,row.invoiceId,"operation and synthetic invoice ledger references must match");
  assert.equal(row.outboxInvoiceId,row.invoiceId,"operation and invoice outbox references must match");
  assert.equal(row.invoiceOutboxStatus,"COMPLETED");
  assert.equal(row.legalInvoiceRows,0,"synthetic/Test Mode upgrade must not create a legal tax invoice");
  if (authorizationPaymentId) {
    const authorizationLedger = await pool.query(`SELECT count(*)::int AS count FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2`, [orgId, authorizationPaymentId]);
    assert.equal(authorizationLedger.rows[0]?.count,0,"fully reversed ₹5 authorization is excluded from captured revenue and payment ledger");
    assert.equal(row.paymentRows,1,"only the captured differential payment is represented in the upgrade payment ledger");
    assert.equal(row.providerPayments,1,"authorization reversal does not create a duplicate financial payment record");
  }
  assert.equal(new Date(row.currentPeriodStart).getTime(),periodStart.getTime()); assert.equal(new Date(row.currentPeriodEnd).getTime(),periodEnd.getTime());
  if (scenario.interval === "MONTH") {
    const priorEnv = Object.fromEntries(["NODE_ENV","BILLING_MODE","BILLING_PROVIDER_MODE","RAZORPAY_KEY_ID","BILLING_COMMERCIAL_POLICY_JSON"].map((key) => [key,process.env[key]]));
    process.env.NODE_ENV = "test"; process.env.BILLING_MODE = "test"; process.env.BILLING_PROVIDER_MODE = "razorpay_test"; process.env.RAZORPAY_KEY_ID = "rzp_test_integration";
    try {
      assert.equal(await hasCompletedSyntheticUpgradeEntitlement(pool,orgId,subId,priceDestination),true,
        "a completed captured adapter-backed upgrade grants its exact destination entitlement only in the disposable Test Mode runtime");
      process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify({ ...APPROVED_TEST_COMMERCIAL_POLICY, prices: [{
        planCode: scenario.destinationPlanCode, interval: scenario.interval, currency: "INR", amountMinor: scenario.destinationAmountMinor,
        razorpayPlanId: destinationRazorpayPlanId, approved: true, approvalRef: "isolated-integration-fixture",
      }] });
      const entitlement = await resolveOrgPlanContext(orgId);
      assert.equal(entitlement.billingEnforced,true);
      assert.equal(entitlement.hasBillingAccess,true,"the authoritative backend plan resolver recognizes the completed upgrade proof");
      assert.equal(entitlement.planCode,scenario.destinationPlanCode);
    } finally { for (const [key,value] of Object.entries(priorEnv)) value === undefined ? delete process.env[key] : process.env[key] = value; }

    const historicalEventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const dbClient = await pool.connect();
    try {
      await dbClient.query("BEGIN");
      assert.equal(await service.handleHistoricalSubscriptionEvent(dbClient, {
        providerEventId: historicalEventId, eventType: "subscription.cancelled", providerCreatedAt: new Date(),
      }, { subscriptionId: sourceProviderId, status: "cancelled", planId: sourceRazorpayPlanId }), true);
      await dbClient.query("COMMIT");
    } catch (error) { await dbClient.query("ROLLBACK"); throw error; }
    finally { dbClient.release(); }
    const afterAttribution = await pool.query(`SELECT s.status::text AS status,
      step.response->>'confirmedByProviderEventId' AS event_id,
      (SELECT count(*)::int FROM billing_upgrade_audit_events a WHERE a."idempotencyKey"=$2) AS audit_count
      FROM organization_subscriptions s JOIN billing_upgrade_synthetic_operations o
        ON o."replacementSubscriptionId"=s."razorpaySubscriptionId"
      JOIN billing_upgrade_synthetic_provider_steps step ON step."operationId"=o.id AND step.step='SOURCE_CANCELLATION'
      WHERE o.id=$1`, [begun.operationId, `historical-source-event:${historicalEventId}`]);
    assert.equal(afterAttribution.rows[0]?.status, "ACTIVE", "a historical source cancellation cannot overwrite replacement access");
    assert.equal(afterAttribution.rows[0]?.event_id, historicalEventId);
    assert.equal(afterAttribution.rows[0]?.audit_count, 1);

    const replayEventId = `evt_${randomUUID().replaceAll("-", "")}`;
    const durableWebhook = new PostgresBillingWebhookProcessor(pool);
    await durableWebhook.enqueueVerifiedEvent({
      providerEventId: replayEventId,eventType:"subscription.cancelled",rawBodySha256:"a".repeat(64),
      payload:{event:"subscription.cancelled",created_at:Math.floor(Date.now()/1000),payload:{subscription:{entity:{id:sourceProviderId,status:"cancelled"}}}},
      quarantineCode:"INTERNAL_SUBSCRIPTION_NOT_FOUND",
    });
    const quarantinedEvent = await pool.query(`SELECT status::text AS status,"attemptCount" FROM billing_webhook_events WHERE "providerEventId"=$1`,[replayEventId]);
    assert.deepEqual(quarantinedEvent.rows[0],{status:"QUARANTINED",attemptCount:0});
    const requeued = await durableWebhook.requeueHistoricalSourceCancellation({eventId:(await pool.query<{id:string}>(
      `SELECT id FROM billing_webhook_events WHERE "providerEventId"=$1`,[replayEventId])).rows[0]!.id,actorUserId:userId,reason:"Reprocess verified late cancellation against completed upgrade"});
    assert.equal(requeued.status,"RECEIVED");
    const requeuedEvent = await pool.query(`SELECT id,status::text AS status,"attemptCount","lastErrorCode","diagnosticsCode" FROM billing_webhook_events WHERE "providerEventId"=$1`,[replayEventId]);
    assert.deepEqual({status:requeuedEvent.rows[0]?.status,attemptCount:requeuedEvent.rows[0]?.attemptCount,
      lastErrorCode:requeuedEvent.rows[0]?.lastErrorCode,diagnosticsCode:requeuedEvent.rows[0]?.diagnosticsCode},
      {status:"RECEIVED",attemptCount:0,lastErrorCode:null,diagnosticsCode:null},
      "requeue preserves the attempt counter and returns to the normal worker queue; it does not mark the event processed");
    await assert.rejects(durableWebhook.requeueHistoricalSourceCancellation({eventId:requeuedEvent.rows[0].id,actorUserId:userId,reason:"Repeat replay should be rejected"}),BillingWebhookReplayError);
  }
  const replay=await call(paymentPath,"POST",{razorpay_order_id:orderId,razorpay_payment_id:paymentId,razorpay_signature:signature});
  assert.equal(replay.status,"COMPLETED"); assert.equal(counts.createOrder,1); assert.equal(counts.cancel,expectedCancel);
  assert.equal((await call(`/subscription/upgrade/razorpay/mock/operations/${begun.operationId}`)).status,"COMPLETED");
  const foreignOrgId=randomUUID(),foreignUserId=randomUUID();
  await pool.query(`INSERT INTO organizations(id,name,slug,"planId","updatedAt") VALUES($1,'Foreign Upgrade Tenant',$2,$3,$4)`,
    [foreignOrgId,`rzp-mock-foreign-${foreignOrgId.slice(0,8)}`,sourcePlanId,now]);
  await pool.query(`INSERT INTO users(id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES($1,$2,'Foreign Buyer','test','BUYER','PROCUREMENT_ADMIN',$3,$4)`,
    [foreignUserId,`foreign-rzpm-${foreignUserId.slice(0,8)}@example.invalid`,foreignOrgId,now]);
  const foreignToken=JWTService.signAccessToken({sub:foreignUserId,email:`foreign-rzpm-${foreignUserId.slice(0,8)}@example.invalid`,name:"Foreign Buyer",actorType:"BUYER",tokenVersion:0,
    role:"BUYER",buyerPermission:"PROCUREMENT_ADMIN",isSystemAdmin:false,sessionId:randomUUID(),organizationId:foreignOrgId,planCode:"BASIC",features:null});
  const foreignRead=await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/subscription/upgrade/razorpay/mock/operations/${begun.operationId}`,
    {headers:{Authorization:`Bearer ${foreignToken}`}});
  assert.equal(foreignRead.status,404,"another tenant's authenticated Buyer cannot read the operation");
});
}

// Security guard tests: execution strategy bypass and processInvoiceOutbox ACCEPTED guard
await parentT.test("collectionStrategy bypass guard rejects monthly operation with null replacementSubscriptionId", async (t) => {
  // This test verifies that begin() with collectionStrategy=AFTER_MANDATE and remainingCycles=0
  // is rejected (would indicate a corrupted/race monthly operation trying to bypass mandate auth).
  // We simulate by directly inserting a quote with collectionStrategy=AFTER_MANDATE and remainingCycles=0,
  // then calling the execute endpoint and verifying it is rejected before any provider mutation.
  const orgId = randomUUID(), userId = randomUUID(), subId = randomUUID();
  const now = new Date(); const periodStart = new Date(now.getTime()-15*86400000); const periodEnd = new Date(Math.floor((now.getTime()+15*86400000)/1000)*1000);
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BASIC','Basic',$2) ON CONFLICT(code) DO NOTHING`, [randomUUID(),now]);
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BUSINESS','Business',$2) ON CONFLICT(code) DO NOTHING`, [randomUUID(),now]);
  const planRows = await pool.query<{id:string;code:string}>(`SELECT id,code FROM plans WHERE code IN ('BASIC','BUSINESS')`);
  const srcPlanId = planRows.rows.find((p)=>p.code==='BASIC')!.id, dstPlanId = planRows.rows.find((p)=>p.code==='BUSINESS')!.id;
  const srcPriceId = randomUUID(), dstPriceId = randomUUID();
  const pv1 = await pool.query<{ sv: number; dv: number }>(`SELECT COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$1 AND interval='MONTH'),0)::int AS sv, COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'),0)::int AS dv`, [srcPlanId, dstPlanId]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","razorpayPlanId","isApproved","effectiveFrom","updatedAt",version)
    VALUES ($1,$2,'MONTH','INR',1180000,'plan_bypass_src',TRUE,'2020-01-01T00:00:00Z',$3,$6), ($4,$5,'MONTH','INR',2360000,'plan_bypass_dst',TRUE,'2020-01-01T00:00:00Z',$3,$7)`,
    [srcPriceId,srcPlanId,now,dstPriceId,dstPlanId,pv1.rows[0]!.sv+1,pv1.rows[0]!.dv+1]);
  const sourceProviderId = `sub_bypass${randomUUID().replaceAll("-","")}`;
  subscriptions.set(sourceProviderId, { id:sourceProviderId,plan_id:"plan_bypass_src",status:"active",current_end:Math.floor(periodEnd.getTime()/1000),
    current_start:Math.floor(periodStart.getTime()/1000),start_at:Math.floor(periodStart.getTime()/1000),remaining_count:0,notes:{} });
  const customerId=randomUUID(), billingCustomerRowId=randomUUID(), sourcePaymentId=randomUUID();
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Bypass Guard Org',$2,$3,$4)`, [orgId,`bypass-${orgId.slice(0,8)}`,srcPlanId,now]);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Bypass Buyer','test','BUYER','PROCUREMENT_ADMIN',$3,$4)`,
    [userId,`bypass-${userId.slice(0,8)}@example.invalid`,orgId,now]);
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","razorpayCustomerId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$4)`, [billingCustomerRowId,orgId,customerId,now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,"currentPeriodStart","currentPeriodEnd","updatedAt",version)
    VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8,$9,1)`, [subId,orgId,billingCustomerRowId,srcPriceId,`bypass-sub-${subId}`,sourceProviderId,periodStart,periodEnd,now]);
  await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES ($1,$2,$3,'bypass-pay','pay_bypass',1180000,'INR','SUCCEEDED',$4,$4,$5::jsonb,now(),now())`,
    [randomUUID(),orgId,subId,periodStart,JSON.stringify({status:"captured",subscription_id:sourceProviderId,amount:1180000,currency:"INR",
      amount_refunded:0,refund_status:"none",dispute_status:"none",captured_at:periodStart.toISOString()})]);
  // Insert a quote with collectionStrategy=AFTER_MANDATE (monthly) but remainingCycles=0 (tampered/corrupted)
  const quoteId = randomUUID(), quoteFingerprint = createHash("sha256").update(`bypass-${randomUUID()}`).digest("hex");
  const corruptedSnapshot = { executionClass:"RAZORPAY_ADAPTER_MOCK",policyVersion:"RAZORPAY_ADAPTER_MOCK_V1",
    collectionStrategy:"ONE_RAZORPAY_DIFFERENTIAL_ORDER_AFTER_MANDATE",
    sourcePlanCode:"BASIC",sourceInterval:"MONTH",destinationPlanCode:"BUSINESS",destinationInterval:"MONTH",
    actorUserId:userId,sourceSubscriptionVersion:1,sourcePaidMinor:1180000 };
  const srcCreditMinor = Math.floor(1180000 * 15 / 30);
  const dstRemainderMinor = Math.floor(2360000 * 15 / 30);
  await pool.query(`INSERT INTO billing_upgrade_synthetic_quotes
    (id,"organizationId","subscriptionId","sourcePlanPriceId","destinationPlanPriceId","sourcePaymentTransactionId","sourcePaymentProviderId",
     "sourcePaidMinor","sourceCreditMinor","destinationPriceMinor","destinationRemainderMinor","payableMinor","currency",
     "periodStart","periodEnd","renewalAt","remainingCycles","snapshot","quoteFingerprint","executionClass","policyVersion","idempotencyKey","expiresAt","sourceCapturedAt")
    VALUES ($1,$2,$3,$4,$5,(SELECT id FROM payment_transactions WHERE "organizationId"=$2 ORDER BY "createdAt" DESC LIMIT 1),'pay_bypass',
      1180000,$6,$7,$8,$9,'INR',$10,$11,$11,0,$12::jsonb,$13,'RAZORPAY_ADAPTER_MOCK','RAZORPAY_ADAPTER_MOCK_V1',$14,
      clock_timestamp()+interval '20 minutes',$10)`,
    [quoteId,orgId,subId,srcPriceId,dstPriceId,srcCreditMinor,2360000,dstRemainderMinor,Math.max(0,dstRemainderMinor-srcCreditMinor),
     periodStart,periodEnd,JSON.stringify(corruptedSnapshot),quoteFingerprint,`bypass-q-${quoteId}`]);
  await pool.query(`INSERT INTO billing_upgrade_synthetic_consents (id,"organizationId","quoteId","actorUserId","quoteFingerprint","consentVersion","consentSnapshot","consentedAt","idempotencyKey")
    VALUES ($1,$2,$3,$4,$5,'razorpay-adapter-mock-consent-v1',$6::jsonb,now(),$7)`,
    [randomUUID(),orgId,quoteId,userId,quoteFingerprint,JSON.stringify({acceptedQuoteFingerprint:quoteFingerprint,executionClass:"RAZORPAY_ADAPTER_MOCK",noRealPayment:true}),`bypass-c-${quoteId}`]);
  let httpServer2: import("node:http").Server | undefined;
  t.after(async () => { if (httpServer2) await new Promise<void>((r) => httpServer2!.close(() => r()));
    await pool.query(`UPDATE plan_prices SET "isApproved"=FALSE,"effectiveUntil"=clock_timestamp(),"updatedAt"=clock_timestamp() WHERE id IN ($1,$2)`,[srcPriceId,dstPriceId]).catch(()=>undefined); });
  const express2 = (await import("express")).default; const router2 = (await import("../api/routes.mts")).default;
  const { mountRazorpayAdapterMockWebhook: mountWebhook2 } = await import("../providers/razorpay/razorpay-adapter-mock-webhook.mts");
  const { globalErrorHandler: geh2 } = await import("@/middlewares/error.middleware.mts");
  const JWTService2 = (await import("@/lib/jwt.mts")).default;
  const app2 = express2(); mountWebhook2(app2); app2.use(express2.json()); app2.use("/api/v1/billing",router2); app2.use(geh2);
  httpServer2 = app2.listen(0,"127.0.0.1"); await new Promise<void>((r) => httpServer2!.once("listening",r));
  const addr2 = httpServer2.address(); assert.ok(addr2 && typeof addr2 !== "string");
  const tok2 = JWTService2.signAccessToken({sub:userId,email:`bypass-${userId.slice(0,8)}@example.invalid`,name:"Bypass Buyer",actorType:"BUYER",tokenVersion:0,role:"BUYER",
    buyerPermission:"PROCUREMENT_ADMIN",isSystemAdmin:false,sessionId:randomUUID(),organizationId:orgId,planCode:"BASIC",features:null});
  const prevCounts = { ...counts };
  const executeRes = await fetch(`http://127.0.0.1:${addr2.port}/api/v1/billing/subscription/upgrade/razorpay/mock/execute`,
    {method:"POST",headers:{Authorization:`Bearer ${tok2}`,"Content-Type":"application/json","Idempotency-Key":`bypass-exec-${quoteId}`},
     body:JSON.stringify({quoteId,quoteFingerprint})});
  assert.equal(executeRes.status,409,"monthly operation with null replacementSubscriptionId must be rejected by collectionStrategy guard");
  const payload = await executeRes.json();
  assert.ok(JSON.stringify(payload).includes("MONTHLY_OPERATION_MISSING_REPLACEMENT_SUBSCRIPTION"), `explicit strategy code is returned: ${JSON.stringify(payload)}`);
  assert.deepEqual(counts, prevCounts, "strategy bypass guard performs no provider mutations");
});

await parentT.test("processInvoiceOutbox ACCEPTED guard does not complete an ACCEPTED operation with no payment", async (t) => {
  // Insert an ACCEPTED operation with an invoice outbox entry and verify it cannot be completed by processInvoiceOutbox.
  const orgId = randomUUID(), userId = randomUUID(), subId = randomUUID();
  const now = new Date();
  const periodStart = new Date(now.getTime()-5*86400000); const periodEnd = new Date(Math.floor((now.getTime()+25*86400000)/1000)*1000);
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BASIC','Basic',$2) ON CONFLICT(code) DO NOTHING`, [randomUUID(),now]);
  await pool.query(`INSERT INTO plans (id,code,name,"updatedAt") VALUES ($1,'BUSINESS','Business',$2) ON CONFLICT(code) DO NOTHING`, [randomUUID(),now]);
  const planRows2 = await pool.query<{id:string;code:string}>(`SELECT id,code FROM plans WHERE code IN ('BASIC','BUSINESS')`);
  const srcPlanId2 = planRows2.rows.find((p)=>p.code==='BASIC')!.id, dstPlanId2 = planRows2.rows.find((p)=>p.code==='BUSINESS')!.id;
  const srcPriceId2=randomUUID(), dstPriceId2=randomUUID();
  const pv2 = await pool.query<{ sv: number; dv: number }>(`SELECT COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$1 AND interval='MONTH'),0)::int AS sv, COALESCE((SELECT max(version) FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'),0)::int AS dv`, [srcPlanId2, dstPlanId2]);
  await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","razorpayPlanId","isApproved","effectiveFrom","updatedAt",version)
    VALUES ($1,$2,'MONTH','INR',1180000,'plan_outbox_src',TRUE,'2020-01-01T00:00:00Z',$3,$6),($4,$5,'MONTH','INR',2360000,'plan_outbox_dst',TRUE,'2020-01-01T00:00:00Z',$3,$7)`,
    [srcPriceId2,srcPlanId2,now,dstPriceId2,dstPlanId2,pv2.rows[0]!.sv+1,pv2.rows[0]!.dv+1]);
  const sourceProviderId2=`sub_outbox${randomUUID().replaceAll("-","")}`;
  subscriptions.set(sourceProviderId2,{id:sourceProviderId2,plan_id:"plan_outbox_src",status:"active",
    current_end:Math.floor(periodEnd.getTime()/1000),current_start:Math.floor(periodStart.getTime()/1000),
    start_at:Math.floor(periodStart.getTime()/1000),remaining_count:11,notes:{}});
  await pool.query(`INSERT INTO organizations (id,name,slug,"planId","updatedAt") VALUES ($1,'Outbox Guard Org',$2,$3,$4)`, [orgId,`outbox-${orgId.slice(0,8)}`,srcPlanId2,now]);
  await pool.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Outbox Buyer','test','BUYER','PROCUREMENT_ADMIN',$3,$4)`,
    [userId,`outbox-${userId.slice(0,8)}@example.invalid`,orgId,now]);
  const billingCustomerRowId2 = randomUUID();
  await pool.query(`INSERT INTO billing_customers (id,"organizationId","razorpayCustomerId","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$4)`, [billingCustomerRowId2,orgId,`cus_outbox_${orgId.slice(0,8)}`,now]);
  await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey","razorpaySubscriptionId",status,"currentPeriodStart","currentPeriodEnd","updatedAt",version)
    VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',$7,$8,$9,1)`, [subId,orgId,billingCustomerRowId2,srcPriceId2,`outbox-sub-${subId}`,sourceProviderId2,periodStart,periodEnd,now]);
  await pool.query(`INSERT INTO payment_transactions (id,"organizationId","subscriptionId","idempotencyKey","razorpayPaymentId","amountMinor",currency,status,"providerCreatedAt","providerCapturedAt","providerPayload","createdAt","updatedAt")
    VALUES ($1,$2,$3,'outbox-pay','pay_outbox',1180000,'INR','SUCCEEDED',$4,$4,$5::jsonb,now(),now())`,
    [randomUUID(),orgId,subId,periodStart,JSON.stringify({status:"captured",subscription_id:sourceProviderId2,amount:1180000,currency:"INR",
      amount_refunded:0,refund_status:"none",dispute_status:"none",captured_at:periodStart.toISOString()})]);
  const quoteId2=randomUUID(), qfp2=`fp-outbox-${randomUUID()}`;
  const qSnap2={executionClass:"RAZORPAY_ADAPTER_MOCK",policyVersion:"RAZORPAY_ADAPTER_MOCK_V1",
    collectionStrategy:"ONE_RAZORPAY_DIFFERENTIAL_ORDER_AFTER_MANDATE",sourcePlanCode:"BASIC",sourceInterval:"MONTH",
    destinationPlanCode:"BUSINESS",destinationInterval:"MONTH",actorUserId:userId,sourceSubscriptionVersion:1,sourcePaidMinor:1180000};
  const srcCred2=Math.floor(1180000*25/30); const dstRem2=Math.floor(2360000*25/30);
  await pool.query(`INSERT INTO billing_upgrade_synthetic_quotes
    (id,"organizationId","subscriptionId","sourcePlanPriceId","destinationPlanPriceId","sourcePaymentTransactionId","sourcePaymentProviderId",
     "sourcePaidMinor","sourceCreditMinor","destinationPriceMinor","destinationRemainderMinor","payableMinor","currency",
     "periodStart","periodEnd","renewalAt","remainingCycles","snapshot","quoteFingerprint","executionClass","policyVersion","idempotencyKey","expiresAt","sourceCapturedAt")
    VALUES ($1,$2,$3,$4,$5,(SELECT id FROM payment_transactions WHERE "organizationId"=$2 ORDER BY "createdAt" DESC LIMIT 1),'pay_outbox',
      1180000,$6,$7,$8,$9,'INR',$10,$11,$11,11,$12::jsonb,$13,'RAZORPAY_ADAPTER_MOCK','RAZORPAY_ADAPTER_MOCK_V1',$14,
      clock_timestamp()+interval '20 minutes',$10)`,
    [quoteId2,orgId,subId,srcPriceId2,dstPriceId2,srcCred2,2360000,dstRem2,Math.max(0,dstRem2-srcCred2),
     periodStart,periodEnd,JSON.stringify(qSnap2),qfp2,`outbox-q-${quoteId2}`]);
  // Insert an ACCEPTED operation (no payment) with an invoice outbox entry — simulates tampered state
  const opId2=randomUUID(); const invoiceId2=randomUUID();
  await pool.query(`INSERT INTO billing_upgrade_synthetic_operations
    (id,"organizationId","quoteId","subscriptionId","actorUserId",status,"executionClass","idempotencyKey","expectedSubscriptionVersion","invoiceId","fencingGeneration","updatedAt")
    VALUES ($1,$2,$3,$4,$5,'ACCEPTED','RAZORPAY_ADAPTER_MOCK','outbox-guard-idem',1,$6,1,$7)`,
    [opId2,orgId,quoteId2,subId,userId,invoiceId2,now]);
  await pool.query(`INSERT INTO billing_upgrade_synthetic_invoice_outbox
    (id,"organizationId","operationId","invoiceId","idempotencyKey","status","nextAttemptAt")
    VALUES ($1,$2,$3,$4,'outbox-guard-invoice','PENDING',now()-interval '1 minute')`,
    [randomUUID(),orgId,opId2,invoiceId2]);
  // Run processInvoiceOutbox — it must NOT complete the ACCEPTED operation
  const { SyntheticUpgradeVerticalSliceService: SUVSS } = await import("../services/synthetic-upgrade-vertical-slice.service.mts");
  const outboxService = new SUVSS(pool, true);
  await outboxService.processInvoiceOutbox(5);
  // The outbox entry may succeed processing (invoice is written) but the operation must NOT be COMPLETED
  const opStatus = await pool.query<{status:string}>(`SELECT status FROM billing_upgrade_synthetic_operations WHERE id=$1`,[opId2]);
  assert.notEqual(opStatus.rows[0]?.status,"COMPLETED","ACCEPTED operation must not be completed by processInvoiceOutbox");
  t.after(async () => {
    await pool.query(`UPDATE plan_prices SET "isApproved"=FALSE,"effectiveUntil"=clock_timestamp(),"updatedAt"=clock_timestamp() WHERE id IN ($1,$2)`,[srcPriceId2,dstPriceId2]).catch(()=>undefined);
  });
});
});
test.after(async () => { await shutdownDb(); });

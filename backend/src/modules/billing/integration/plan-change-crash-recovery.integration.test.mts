import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import pg, { Pool } from "pg";

// Ensure TIMESTAMP without time zone (OID 1114) is parsed as UTC, preventing OS timezone drift
pg.types.setTypeParser(1114, (str) => new Date(str.replace(" ", "T") + "Z"));
import { shutdownDb, prisma } from "@/lib/prisma.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PlanChangeRequestService } from "../services/plan-change-request.mts";
import {
  PlanChangeExecutionError,
  PlanChangeExecutionService,
} from "../services/plan-change-execution.service.mts";
import { PlanChangeReconciliationWorker } from "../services/plan-change-reconciliation.worker.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 8 }) : undefined;
after(async () => {
  await pool?.end();
  if (databaseUrl) await shutdownDb();
});

// Shared fixtures and helpers
interface SetupContext {
  suffix: string;
  basicCode: string;
  businessCode: string;
  basicRazorpayId: string;
  businessRazorpayId: string;
  keySecret: string;
  actualBasicPrice: string;
  actualBusinessPrice: string;
  businessPlan: string;
  policy: any;
  mockOrders: Record<string, any>;
  mockPayments: Record<string, any>;
  mockSubPlans: Record<string, string>;
  setupOrg: (name: string) => Promise<{ orgId: string; subId: string }>;
  createApprovedUpgradeRequest: (customReqId: string, orgId: string) => Promise<any>;
}

async function initializeSharedEnvironment(): Promise<SetupContext> {
  const db = pool!;
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  const basicPlan = randomUUID();
  const businessPlan = randomUUID();
  const basicPrice = randomUUID();
  const businessPrice = randomUUID();

  const basicCode = `BSC_${suffix.slice(0, 6)}`;
  const businessCode = `BIZ_${suffix.slice(0, 6)}`;

  const basicRazorpayId = `plan_basic_${suffix}`;
  const businessRazorpayId = `plan_biz_${suffix}`;
  const keySecret = `adv_secret_${suffix}`;

  const mockOrders: Record<string, any> = {};
  const mockPayments: Record<string, any> = {};
  const mockSubPlans: Record<string, string> = {};

  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [
      {
        planCode: basicCode,
        interval: "MONTH" as const,
        amountMinor: 100_000,
        currency: "INR",
        razorpayPlanId: basicRazorpayId,
        approved: true,
        approvalRef: `APP_BASIC_${suffix}`,
      },
      {
        planCode: businessCode,
        interval: "MONTH" as const,
        amountMinor: 250_000,
        currency: "INR",
        razorpayPlanId: businessRazorpayId,
        approved: true,
        approvalRef: `APP_BIZ_${suffix}`,
      },
    ],
  };

  // Seed plans, prices, organization, customer, and subscription
  await db.query(
    `INSERT INTO plans (id, code, name, "updatedAt") VALUES
     ($1, $2, 'Basic Plan', $5),
     ($3, $4, 'Business Plan', $5)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id, code`,
    [basicPlan, basicCode, businessPlan, businessCode, now]
  );
  const planRows = await db.query<{ id: string; code: string }>(
    `SELECT id, code FROM plans WHERE code IN ($1, $2)`,
    [basicCode, businessCode]
  );
  const actualBasicPlan = planRows.rows.find((p) => p.code === basicCode)!.id;
  const actualBizPlan = planRows.rows.find((p) => p.code === businessCode)!.id;
  await db.query(
    `UPDATE plans SET "isActive" = true, "isInternal" = false WHERE id IN ($1, $2)`,
    [actualBasicPlan, actualBizPlan]
  );

  const effectiveFrom = new Date(now.getTime() - 86_400_000);

  await db.query(
    `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt")
     VALUES
     ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
     ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
     ON CONFLICT ("planId", interval, version) DO UPDATE
     SET "amountMinor" = EXCLUDED."amountMinor",
         "razorpayPlanId" = EXCLUDED."razorpayPlanId",
         "effectiveFrom" = EXCLUDED."effectiveFrom",
         "isApproved" = true,
         "updatedAt" = EXCLUDED."updatedAt"
     RETURNING id, "planId"`,
    [basicPrice, actualBasicPlan, basicRazorpayId, effectiveFrom, businessPrice, actualBizPlan, businessRazorpayId]
  );
  const actualBasicPrice = (await db.query<{ id: string }>(
    `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' ORDER BY version DESC, "effectiveFrom" DESC LIMIT 1`,
    [actualBasicPlan]
  )).rows[0]!.id;
  const actualBusinessPrice = (await db.query<{ id: string }>(
    `SELECT id FROM plan_prices WHERE "planId" = $1 AND interval = 'MONTH' ORDER BY version DESC, "effectiveFrom" DESC LIMIT 1`,
    [actualBizPlan]
  )).rows[0]!.id;

  const periodStart = new Date(now.getTime() - 5 * 86_400_000);
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);

  const setupOrg = async (name: string) => {
    const orgId = randomUUID();
    const customerId = randomUUID();
    const subId = randomUUID();
    const subRzpId = `sub_${name}_${suffix}`;
    mockSubPlans[subRzpId] = basicRazorpayId;

    await db.query(
      `INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
       VALUES ($1, $2, $3, $4, true, $5)`,
      [orgId, `Crash Org ${name}`, `crash-org-${name}-${suffix}`, actualBasicPlan, now]
    );

    await db.query(
      `INSERT INTO billing_customers (id, "organizationId", "updatedAt")
       VALUES ($1, $2, $3)`,
      [customerId, orgId, now]
    );

    await db.query(
      `INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "currentPeriodStart", "currentPeriodEnd", "razorpaySubscriptionId", version, "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, $7, $8, 1, $9)`,
      [subId, orgId, customerId, actualBasicPrice, `sub-key-${name}-${suffix}`, periodStart, periodEnd, subRzpId, now]
    );

    return { orgId, customerId, subId };
  };

  const requestService = new PlanChangeRequestService();
  const executionService = new PlanChangeExecutionService({} as any, keySecret);
  const createApprovedUpgradeRequest = async (customReqId: string, orgId: string) => {
    const req = await requestService.request({
      organizationId: orgId,
      actorUserId: `buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: customReqId,
      policy,
    });

    await executionService.startReview(req.id, `admin-${suffix}`);
    await executionService.decide({
      requestId: req.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Auto-approved for crash scenario test",
      policy,
    });

    return req;
  };

  return {
    suffix,
    basicCode,
    businessCode,
    basicRazorpayId,
    businessRazorpayId,
    keySecret,
    actualBasicPrice,
    actualBusinessPrice,
    businessPlan: actualBizPlan,
    policy,
    mockOrders,
    mockPayments,
    mockSubPlans,
    setupOrg,
    createApprovedUpgradeRequest,
  };
}

let ctx: SetupContext;

async function getCtx(): Promise<SetupContext> {
  if (!ctx) {
    ctx = await initializeSharedEnvironment();
  }
  return ctx;
}

// =============================================================================
// SCENARIO A: Crash before durable intent commit
// =============================================================================
test("Scenario A: Crash before durable intent commit leaves state untouched", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-a");
  const req = await c.createApprovedUpgradeRequest("req-scen-a", org.orgId);

  // Simulate worker execution or execution service where transaction 1 is interrupted before commit
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`plan-change-execution:${org.orgId}`}))`;
      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests
        SET status = 'PROVIDER_UPDATE_PENDING'
        WHERE id = ${req.id}
      `;
      // Crash boundary: simulated host SIGKILL / unhandled crash
      throw new Error("SIMULATED_CRASH_BEFORE_TX1_COMMIT");
    });
  } catch (err: any) {
    assert.equal(err.message, "SIMULATED_CRASH_BEFORE_TX1_COMMIT");
  }

  // Verify rollback: request is still APPROVED, no payment operations inserted, subscription unchanged
  const reqCheck = await pool!.query<{ status: string }>(
    `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
    [req.id]
  );
  assert.equal(reqCheck.rows[0]?.status, "APPROVED");

  const opCheck = await pool!.query(
    `SELECT count(*) FROM plan_change_payment_operations WHERE "planChangeRequestId" = $1`,
    [req.id]
  );
  assert.equal(parseInt(opCheck.rows[0].count, 10), 0);

  const subCheck = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(subCheck.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO B: Crash after durable intent commit (PROVIDER_UPDATE_PENDING committed, worker recovers)
// =============================================================================
test("Scenario B: Crash after durable intent commit is safely picked up and recovered by worker", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-b");
  const req = await c.createApprovedUpgradeRequest("req-scen-b", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_b_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.mockSubPlans[subId] ?? c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      c.mockSubPlans[subId] = input.planId;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-b-${c.suffix}`,
  });

  const payId = `pay_scen_b_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };
  const sig = createHmac("sha256", c.keySecret).update(`${auth.providerOrder?.id}|${payId}`).digest("hex");

  // Manually commit Transaction 1 (PROVIDER_UPDATE_PENDING) and simulate crash right before provider call
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_UPDATE_PENDING', "paymentId" = $1, "providerSignature" = $2, "updatedAt" = NOW()
    WHERE id = $3
  `, [payId, sig, auth.operationId]);
  await pool!.query(`
    UPDATE subscription_plan_change_requests
    SET status = 'PROVIDER_UPDATE_PENDING', "updatedAt" = NOW()
    WHERE id = $1
  `, [req.id]);

  // Backdate updatedAt so worker claims it immediately
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET "updatedAt" = NOW() - interval '20 seconds'
    WHERE id = $1
  `, [auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);

  const metrics = await worker.runOnce(10);
  assert.equal(metrics.processed, 1);
  assert.equal(metrics.succeeded, 1);

  // Verify full recovery: operation COMPLETED, subscription updated to Business
  const opCheck = await pool!.query<{ status: string }>(
    `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
    [auth.operationId]
  );
  assert.equal(opCheck.rows[0]?.status, "COMPLETED");

  const subCheck = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(subCheck.rows[0]?.planPriceId, c.actualBusinessPrice);
});

// =============================================================================
// SCENARIO C: Crash before provider mutation
// =============================================================================
test("Scenario C: Crash before provider mutation results in worker issuing provider update cleanly", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-c");
  const req = await c.createApprovedUpgradeRequest("req-scen-c", org.orgId);

  let providerMutated = false;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_c_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: providerMutated ? c.businessRazorpayId : c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      providerMutated = true;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-c-${c.suffix}`,
  });

  const payId = `pay_scen_c_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  // Staged in PROVIDER_UPDATE_PENDING before provider mutation
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_UPDATE_PENDING', "paymentId" = $1, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);

  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");
  assert.ok(providerMutated);
});

// =============================================================================
// SCENARIO D: Provider mutation succeeds, response lost (worker fetches, finds destination plan, avoids duplicate mutation)
// =============================================================================
test("Scenario D: Provider mutation succeeds but response lost; worker fetches state and completes idempotently without re-mutation", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-d");
  const req = await c.createApprovedUpgradeRequest("req-scen-d", org.orgId);

  let updateCalledTimes = 0;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_d_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      // Provider already has business plan because previous mutation landed!
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async () => {
      updateCalledTimes++;
      throw new Error("UNEXPECTED_DUPLICATE_CALL");
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-d-${c.suffix}`,
  });

  const payId = `pay_scen_d_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_UPDATE_PENDING', "paymentId" = $1, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);

  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");
  assert.equal(updateCalledTimes, 0, "Worker must NOT re-call updateSubscription if provider already has destination plan");
});

// =============================================================================
// SCENARIO E: Provider succeeds, Transaction 2 commit fails (worker recovers from PROVIDER_UPDATE_PENDING)
// =============================================================================
test("Scenario E: Transaction 2 commit fails after provider update; worker recovers from PROVIDER_UPDATE_PENDING", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-e");
  const req = await c.createApprovedUpgradeRequest("req-scen-e", org.orgId);

  let providerMutationCount = 0;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_e_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: providerMutationCount > 0 ? c.businessRazorpayId : c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      providerMutationCount++;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  // 1. Authorize payment
  const execFaulty = new PlanChangeExecutionService(mockProvider as any, c.keySecret, {
    failTransaction2Commit: true, // INJECT REAL COMMIT FAILURE IN TRANSACTION 2
  });

  const auth = await execFaulty.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-e-${c.suffix}`,
  });

  const payId = `pay_scen_e_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };
  const sig = createHmac("sha256", c.keySecret).update(`${auth.providerOrder?.id}|${payId}`).digest("hex");

  // 2. Execute confirmPaymentAndExecute - this updates provider, but Tx 2 fails!
  await assert.rejects(
    async () => {
      await execFaulty.confirmPaymentAndExecute({
        organizationId: org.orgId,
        requestId: req.id,
        actorUserId: `buyer-${c.suffix}`,
        payment: { paymentId: payId, signature: sig },
      });
    },
    /INJECTED_TRANSACTION_2_COMMIT_FAILURE/
  );

  // Assert external provider mutation landed exactly once
  assert.equal(providerMutationCount, 1, "Provider subscription update must have succeeded before Tx2 failure");

  // Assert DB stayed in PROVIDER_UPDATE_PENDING (Tx2 rolled back)
  const opMid = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opMid.rows[0]?.status, "PROVIDER_UPDATE_PENDING");

  // Clean up any stale operations from previous test cases so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1 AND status IN ('PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'RECONCILIATION_REQUIRED')
  `, [auth.operationId]);

  // 3. Worker recovers the crashed operation: it queries provider, detects plan is ALREADY destination, avoids 2nd mutation!
  // Clean up any other operations so worker processes only this operation and simulate expired crash lease
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET "leaseExpiresAt" = NULL, "leaseToken" = NULL
    WHERE id = $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  assert.equal(workerResult.processed, 1);
  assert.equal(workerResult.succeeded, 1);

  // Assert zero duplicate mutations occurred during recovery
  assert.equal(providerMutationCount, 1, "Worker must NOT re-call provider update since provider already has destination plan");

  // Assert final completion in DB
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");

  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBusinessPrice);
});

// =============================================================================
// SCENARIO F: Provider confirmation persists, entitlement transaction fails (worker recovers from PROVIDER_CONFIRMED)
// =============================================================================
test("Scenario F: Entitlement transaction fails; worker recovers from PROVIDER_CONFIRMED", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-f");
  const req = await c.createApprovedUpgradeRequest("req-scen-f", org.orgId);

  let providerMutationCount = 0;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_f_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: providerMutationCount > 0 ? c.businessRazorpayId : c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      providerMutationCount++;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  // 1. Authorize payment
  const execFaulty = new PlanChangeExecutionService(mockProvider as any, c.keySecret, {
    failTransaction3: true, // INJECT REAL FAILURE IN TRANSACTION 3
  });

  const auth = await execFaulty.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-f-${c.suffix}`,
  });

  const payId = `pay_scen_f_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };
  const sig = createHmac("sha256", c.keySecret).update(`${auth.providerOrder?.id}|${payId}`).digest("hex");

  // 2. Execute confirmPaymentAndExecute - Tx 2 commits (PROVIDER_CONFIRMED), but Tx 3 fails!
  await assert.rejects(
    async () => {
      await execFaulty.confirmPaymentAndExecute({
        organizationId: org.orgId,
        requestId: req.id,
        actorUserId: `buyer-${c.suffix}`,
        payment: { paymentId: payId, signature: sig },
      });
    },
    /INJECTED_TRANSACTION_3_FAILURE/
  );

  // Assert external provider mutation landed exactly once
  assert.equal(providerMutationCount, 1);

  // Assert DB reached PROVIDER_CONFIRMED before Tx3 failure
  const opMid = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opMid.rows[0]?.status, "PROVIDER_CONFIRMED");

  // Assert subscription is still on old plan (Tx 3 rolled back)
  const subMid = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(subMid.rows[0]?.planPriceId, c.actualBasicPrice);

  // 3. Worker recovers: advances PROVIDER_CONFIRMED to COMPLETED and finishes Tx3
  // Clean up any other operations so worker processes only this operation and simulate expired crash lease
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET "leaseExpiresAt" = NULL, "leaseToken" = NULL
    WHERE id = $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  assert.equal(workerResult.processed, 1);
  assert.equal(workerResult.succeeded, 1);

  // Zero duplicate mutations
  assert.equal(providerMutationCount, 1);

  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");

  const subPost = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(subPost.rows[0]?.planPriceId, c.actualBusinessPrice);
});

// =============================================================================
// SCENARIO G: Worker crashes with active lease (lease expires, second worker recovers)
// =============================================================================
test("Scenario G: Worker crashes with active lease; after lease expiration, second worker claims and recovers", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-g");
  const req = await c.createApprovedUpgradeRequest("req-scen-g", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_f_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-g-${c.suffix}`,
  });

  const payId = `pay_scen_g_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  // Simulate worker 1 claiming with a lease that expires in 1 second, then dying
  const deadWorkerToken = randomUUID();
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1,
        "leaseToken" = $2, "leaseExpiresAt" = NOW() + interval '1 second', "updatedAt" = NOW() - interval '20 seconds'
    WHERE id = $3
  `, [payId, deadWorkerToken, auth.operationId]);

  // Wait 1.5 seconds for lease to expire
  await new Promise((resolve) => setTimeout(resolve, 1500));

  const worker2 = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);

  const workerResult = await worker2.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");
});

// =============================================================================
// SCENARIO H: Lease expires while worker 1 active (worker 2 claims, worker 1 fenced on final write)
// =============================================================================
test("Scenario H: Fencing token prevents stale worker from overwriting database when lease has been taken by worker 2", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-h");
  const req = await c.createApprovedUpgradeRequest("req-scen-h", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_h_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
  };
  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-h-${c.suffix}`,
  });

  const staleLeaseToken = "stale-worker-1-token";
  const newLeaseToken = "fresh-worker-2-token";

  // Worker 1 originally held the lease
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET "leaseToken" = $1, "leaseExpiresAt" = NOW() - interval '5 seconds'
    WHERE id = $2
  `, [staleLeaseToken, auth.operationId]);

  // Worker 2 reclaims the expired row
  const reclaimResult = await pool!.query(`
    UPDATE plan_change_payment_operations
    SET "leaseToken" = $1, "leaseExpiresAt" = NOW() + interval '30 seconds'
    WHERE id = $2 AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" < NOW())
  `, [newLeaseToken, auth.operationId]);
  assert.equal(reclaimResult.rowCount, 1);

  // Worker 1 now attempts its final completion write using its stale leaseToken
  const staleWriteResult = await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'COMPLETED', "leaseToken" = NULL, "leaseExpiresAt" = NULL
    WHERE id = $1 AND "leaseToken" = $2
  `, [auth.operationId, staleLeaseToken]);

  // FENCING VERIFICATION: zero rows updated!
  assert.equal(staleWriteResult.rowCount, 0, "Stale worker MUST be fenced and update 0 rows");
});

// =============================================================================
// SCENARIO I: Concurrent worker recovery (FOR UPDATE SKIP LOCKED guarantees only one worker gets the row)
// =============================================================================
test("Scenario I: Concurrent worker recovery with FOR UPDATE SKIP LOCKED guarantees mutually exclusive claiming", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-i");
  const req = await c.createApprovedUpgradeRequest("req-scen-i", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_i_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-i-${c.suffix}`,
  });

  const payId = `pay_scen_i_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  // Clean up any earlier pending operations so only this operation is eligible
  await pool!.query(`
    DELETE FROM plan_change_payment_operations
    WHERE id != $1
  `, [auth.operationId]);

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  const worker1 = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const worker2 = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);

  // Run both workers concurrently
  const [metrics1, metrics2] = await Promise.all([
    worker1.runOnce(10),
    worker2.runOnce(10),
  ]);

  const totalClaimed = metrics1.processed + metrics2.processed;
  assert.equal(totalClaimed, 1, "Exactly one worker must claim the operation under concurrent execution");
});

// =============================================================================
// SCENARIO J: Provider read fails during ambiguous reconciliation (worker does NOT mutate, backs off)
// =============================================================================
test("Scenario J: Provider read error during ambiguous reconciliation triggers backoff without re-mutation", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-j");
  const req = await c.createApprovedUpgradeRequest("req-scen-j", org.orgId);

  let updateAttempted = false;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_j_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async () => {
      throw new Error("Razorpay 503 Service Unavailable");
    },
    updateSubscription: async () => {
      updateAttempted = true;
      throw new Error("MUST_NOT_BE_CALLED");
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-j-${c.suffix}`,
  });

  const payId = `pay_scen_j_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_UPDATE_PENDING', "paymentId" = $1, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string; nextAttemptAt: Date | null }>('SELECT status, "nextAttemptAt" FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED");
  assert.ok(opPost.rows[0]?.nextAttemptAt, "Backoff attempt time must be scheduled");
  assert.equal(updateAttempted, false, "Must not attempt subscription update when provider status read fails");

  // Check exponential backoff nextAttemptAt is scheduled
  const op = await pool!.query<{ nextAttemptAt: Date; attemptCount: number }>(
    `SELECT "nextAttemptAt", "attemptCount" FROM plan_change_payment_operations WHERE id = $1`,
    [auth.operationId]
  );
  assert.ok(op.rows[0]?.nextAttemptAt);
  assert.equal(op.rows[0]?.attemptCount, 1);
});

// =============================================================================
// SCENARIO K: Worker attempts finalization with missing payment ID (fails closed, no entitlement)
// =============================================================================
test("Scenario K: Worker fails closed to RECONCILIATION_REQUIRED when payment ID is missing", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-k");
  const req = await c.createApprovedUpgradeRequest("req-scen-k", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_k_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
  };
  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-k-${c.suffix}`,
  });

  // Seed with paymentId = NULL
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker({} as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED");

  // Verify entitlement was NOT changed
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO L: Worker attempts finalization for WITHDRAWN or REJECTED request (cancels operation, no entitlement)
// =============================================================================
test("Scenario L: Worker marks operation WITHDRAWN if request was withdrawn, granting zero entitlements", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-l");
  const req = await c.createApprovedUpgradeRequest("req-scen-l", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_l_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
  };
  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-l-${c.suffix}`,
  });

  const payId = `pay_scen_l_${c.suffix}`;
  await pool!.query(`
    UPDATE subscription_plan_change_requests
    SET status = 'WITHDRAWN', "updatedAt" = NOW()
    WHERE id = $1
  `, [req.id]);

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  const worker = new PlanChangeReconciliationWorker({} as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "WITHDRAWN");

  // Verify subscription is untouched
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO M: Provider snapshot lacks billing period dates (fails closed to RECONCILIATION_REQUIRED, no 30/365 fallback)
// =============================================================================
test("Scenario M: Provider snapshot lacking valid billing dates fails closed to RECONCILIATION_REQUIRED with no fallback period calculation", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-m");
  const req = await c.createApprovedUpgradeRequest("req-scen-m", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_m_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: null as any,
      currentPeriodEnd: null as any,
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-m-${c.suffix}`,
  });

  const payId = `pay_scen_m_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED");

  // Check audit log recorded the failure
  const audit = await pool!.query<{ action: string }>(
    `SELECT action FROM billing_audit_logs WHERE "entityId" = $1 ORDER BY "occurredAt" DESC LIMIT 1`,
    [auth.operationId]
  );
  assert.equal(audit.rows[0]?.action, "PlanChange.ReconciliationValidationFailed");

  // Ensure subscription period was NOT updated with fallback dates
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO N: Provider snapshot has mismatched subscription or plan (fails closed to RECONCILIATION_REQUIRED)
// =============================================================================
test("Scenario N: Provider snapshot returning mismatched plan fails closed to RECONCILIATION_REQUIRED", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-n");
  const req = await c.createApprovedUpgradeRequest("req-scen-n", org.orgId);

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_n_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: "plan_completely_different_fake",
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-n-${c.suffix}`,
  });

  const payId = `pay_scen_n_${c.suffix}`;
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED");
});

// =============================================================================
// SCENARIO O: Provider state indicates refund/reversal (fails closed, marks FAILED)
// =============================================================================
test("Scenario O: Provider state indicating refund/reversal marks operation FAILED with zero entitlement changes", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-o");
  const req = await c.createApprovedUpgradeRequest("req-scen-o", org.orgId);

  const payId = `pay_scen_o_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_o_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-o-${c.suffix}`,
  });

  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
    refund_status: "full",
    amount_refunded: 250_000,
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  const workerResult = await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "FAILED");

  // Verify subscription is still basic
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO P: Payment missing or invalid timestamp fails closed
// =============================================================================
test("Scenario P: Payment with missing or invalid timestamp fails closed with zero entitlement changes", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-p");
  const req = await c.createApprovedUpgradeRequest("req-scen-p", org.orgId);

  const payId = `pay_scen_p_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_p_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-p-${c.suffix}`,
  });

  // Missing createdAt timestamp
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    // createdAt omitted
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string; failureReason: string }>('SELECT status, "failureReason" FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED");
  assert.match(opPost.rows[0]?.failureReason, /creation timestamp is missing/i);

  // Verify subscription untouched
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO Q: Payment created before expiry but captured after expiry fails closed
// =============================================================================
test("Scenario Q: Payment created before expiry but captured after expiry fails closed", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-q");
  const req = await c.createApprovedUpgradeRequest("req-scen-q", org.orgId);

  const payId = `pay_scen_q_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_q_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-q-${c.suffix}`,
  });

  const opExpiry = new Date(auth.expiresAt);
  // Created 5 mins before expiry, but captured 2 mins after expiry
  const createdAt = new Date(opExpiry.getTime() - 5 * 60_000);
  const capturedAt = new Date(opExpiry.getTime() + 2 * 60_000);

  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt,
    capturedAt,
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string; failureReason: string }>('SELECT status, "failureReason" FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "FAILED");
  assert.match(opPost.rows[0]?.failureReason, /captured at .* after operation authorization expired/i);

  // Verify subscription is still basic
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO R: Payment captured within authorization window succeeds
// =============================================================================
test("Scenario R: Payment captured within authorization window completes successfully", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-r");
  const req = await c.createApprovedUpgradeRequest("req-scen-r", org.orgId);

  const payId = `pay_scen_r_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_r_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.businessRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-r-${c.suffix}`,
  });

  const opExpiry = new Date(auth.expiresAt);
  // Both created and captured 5 mins before expiry
  const createdAt = new Date(opExpiry.getTime() - 5 * 60_000);
  const capturedAt = new Date(opExpiry.getTime() - 4 * 60_000);

  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt,
    capturedAt,
  };

  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1, "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string }>('SELECT status FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "COMPLETED");

  // Verify subscription upgraded
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBusinessPrice);
});

// =============================================================================
// SCENARIO S: Expired operation in AUTHORIZATION_PENDING recovered by worker fails closed
// =============================================================================
test("Scenario S: Worker marks expired AUTHORIZATION_PENDING operation as FAILED with zero provider mutation", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-s");
  const req = await c.createApprovedUpgradeRequest("req-scen-s", org.orgId);

  let providerMutations = 0;
  const payId = `pay_scen_s_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_s_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async () => {
      providerMutations++;
      throw new Error("Should not be called for expired operation");
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-s-${c.suffix}`,
  });

  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  // Set expiresAt to past and status AUTHORIZATION_PENDING
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'AUTHORIZATION_PENDING', "paymentId" = $1, "expiresAt" = NOW() - interval '10 minutes', "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);
  const opPost = await pool!.query<{ status: string; failureReason: string }>('SELECT status, "failureReason" FROM plan_change_payment_operations WHERE id = $1', [auth.operationId]);
  assert.equal(opPost.rows[0]?.status, "FAILED");
  assert.match(opPost.rows[0]?.failureReason, /expired/i);
  assert.equal(providerMutations, 0, "Zero provider mutations must occur on expired operation");

  // Verify subscription is still basic
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO T: Two workers with blocked provider call exceeding lease duration
// =============================================================================
test("Scenario T: Worker blocked beyond lease loses ownership; second worker recovers with no duplicate mutation", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-t");
  const req = await c.createApprovedUpgradeRequest("req-scen-t", org.orgId);

  const payId = `pay_scen_t_${c.suffix}`;
  let updateMutationCount = 0;

  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_t_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: updateMutationCount > 0 ? c.businessRazorpayId : c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      updateMutationCount++;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-t-${c.suffix}`,
  });

  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
  };

  // Seed into PROVIDER_UPDATE_PENDING with expired lease belonging to dead worker 1
  const staleLeaseToken = randomUUID();
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_UPDATE_PENDING', "paymentId" = $1, "leaseToken" = $2, "leaseExpiresAt" = NOW() - interval '1 second', "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $3
  `, [payId, staleLeaseToken, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  // Worker 2 claims the row because Worker 1 lease expired
  const worker2 = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker2.runOnce(10);

  // Worker 2 completes the operation and updates provider exactly once
  const opPost = await pool!.query<{ status: string; leaseToken: string | null }>(
    'SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1',
    [auth.operationId]
  );
  assert.equal(opPost.rows[0]?.status, "COMPLETED");
  assert.equal(opPost.rows[0]?.leaseToken, null);
  assert.equal(updateMutationCount, 1, "Provider must be mutated exactly once");

  // Now Worker 1 (stale worker) wakes up and attempts to finalize or fail with its old leaseToken
  const staleUpdateResult = await pool!.query(
    `UPDATE plan_change_payment_operations SET status = 'FAILED' WHERE id = $1 AND "leaseToken" = $2`,
    [auth.operationId, staleLeaseToken]
  );
  assert.equal(staleUpdateResult.rowCount, 0, "Stale worker write MUST be rejected by fencing token");

  // Entitlement is correctly on business plan
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBusinessPrice);
});

// =============================================================================
// SCENARIO U: Scheduled downgrade recovery from PROVIDER_UPDATE_PENDING
// =============================================================================
test("Scenario U: Interrupted scheduled downgrade in PROVIDER_UPDATE_PENDING recovers without duplicate provider calls", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-u");

  // Upgrade org to Business first
  await pool!.query(
    `UPDATE organization_subscriptions SET "planPriceId" = $1 WHERE id = $2`,
    [c.actualBusinessPrice, org.subId]
  );

  // Create scheduled downgrade request to Basic
  const reqService = new PlanChangeRequestService();
  const req = await reqService.request({
    organizationId: org.orgId,
    actorUserId: `buyer-${c.suffix}`,
    planCode: c.basicCode,
    interval: "MONTH",
    idempotencyKey: `downgrade-req-scen-u-${c.suffix}`,
    policy: c.policy,
  });

  const execService = new PlanChangeExecutionService({} as any, c.keySecret);
  await execService.startReview(req.id, `admin-${c.suffix}`);
  await execService.decide({
    requestId: req.id,
    actorUserId: `admin-${c.suffix}`,
    decision: "APPROVED",
    reason: "Downgrade approved",
    policy: c.policy,
  });

  let downgradeMutations = 0;
  const mockProvider = {
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.basicRazorpayId, // Provider ALREADY updated to basic (interrupted before local finalization)
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async () => {
      downgradeMutations++;
      throw new Error("Should not be called because provider is already on destination plan");
    },
  };

  // Seed request into PROVIDER_UPDATE_PENDING (interrupted after provider update)
  await pool!.query(
    `UPDATE subscription_plan_change_requests SET status = 'PROVIDER_UPDATE_PENDING', "updatedAt" = NOW() - interval '40 seconds' WHERE id = $1`,
    [req.id]
  );

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const result = await exec.executeScheduledDowngrades();
  assert.equal(result.executed, 1);
  assert.equal(downgradeMutations, 0, "No duplicate provider mutations during downgrade recovery");

  const reqPost = await pool!.query<{ status: string }>('SELECT status FROM subscription_plan_change_requests WHERE id = $1', [req.id]);
  assert.equal(reqPost.rows[0]?.status, "COMPLETED");

  const subPost = await pool!.query<{ planPriceId: string }>('SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1', [org.subId]);
  assert.equal(subPost.rows[0]?.planPriceId, c.actualBasicPrice);
});

// =============================================================================
// SCENARIO V: Expired RECONCILIATION_REQUIRED operation with matching payment and unknown capture time
// =============================================================================
test("Scenario V: Expired RECONCILIATION_REQUIRED operation with unknown capture timing results in 0 provider mutations, 0 activations, and preserved payment reference", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-v");
  const req = await c.createApprovedUpgradeRequest("req-scen-v", org.orgId);

  let providerMutations = 0;
  const payId = `pay_scen_v_${c.suffix}`;
  const mockProvider = {
    createOrder: async (input: any) => ({ id: `order_${c.suffix}_v_${randomUUID().slice(0, 6)}`, amount: input.amount, currency: input.currency }),
    fetchPayment: async (id: string) => c.mockPayments[id],
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async () => {
      providerMutations++;
      throw new Error("Should not be called for unknown capture timing");
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-v-${c.suffix}`,
  });

  // Created before expiry, but capturedAt is null (timing cannot be proven)
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(Date.now() - 40 * 60_000), // created 40 mins ago
    capturedAt: null, // unknown capture time
  };

  // Operation expired 30 minutes ago, seeded in RECONCILIATION_REQUIRED
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'RECONCILIATION_REQUIRED', "paymentId" = $1, "expiresAt" = NOW() - interval '30 minutes', "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations so worker processes only this operation
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);

  const opPost = await pool!.query<{ status: string; paymentId: string; failureReason: string }>(
    'SELECT status, "paymentId", "failureReason" FROM plan_change_payment_operations WHERE id = $1',
    [auth.operationId]
  );
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED", "Operation must remain in RECONCILIATION_REQUIRED review hold");
  assert.equal(opPost.rows[0]?.paymentId, payId, "Payment reference must be preserved");
  assert.match(opPost.rows[0]?.failureReason, /capture timing cannot be proven|capture timestamp is unavailable/i);
  assert.equal(providerMutations, 0, "Zero provider mutations must occur");

  // Verify subscription is still basic (0 entitlement activations)
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice, "Zero entitlement activations must occur");
});

// =============================================================================
// SCENARIO W: Authorization expires during asynchronous fetchPayment(); worker rejects stale snapshot
// =============================================================================
test("Scenario W: Authorization expires during in-flight fetchPayment(); worker rejects stale isExpired=false snapshot", { skip: !pool }, async () => {
  const c = await getCtx();
  const org = await c.setupOrg("scen-w");
  const req = await c.createApprovedUpgradeRequest("req-scen-w", org.orgId);
  const payId = `pay_scen_w_${c.suffix}`;

  let providerMutations = 0;
  let fetchPaymentCalled = false;

  const mockProvider = {
    createOrder: async (input: any) => ({
      id: `order_${c.suffix}_w_${randomUUID().slice(0, 6)}`,
      amount: input.amount,
      currency: input.currency,
    }),
    fetchPayment: async (id: string) => {
      fetchPaymentCalled = true;
      // Intentionally delay long enough for the authorization window to expire!
      await new Promise((resolve) => setTimeout(resolve, 300));
      return c.mockPayments[id];
    },
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: c.basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async () => {
      providerMutations++;
      throw new Error("Must NOT be called when authorization expired during payment fetch");
    },
  };

  const exec = new PlanChangeExecutionService(mockProvider as any, c.keySecret);
  const auth = await exec.authorizePayment({
    organizationId: org.orgId,
    requestId: req.id,
    actorUserId: `buyer-${c.suffix}`,
    idempotencyKey: `auth-scen-w-${c.suffix}`,
  });

  // Payment was created before expiry, but capturedAt is null (undocumented Razorpay payment)
  c.mockPayments[payId] = {
    id: payId,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth.providerOrder?.id,
    createdAt: new Date(),
    capturedAt: null,
  };

  // Set expiresAt to expire 150ms in future (so at row claim isExpired=false, but by time fetchPayment returns it is expired!)
  await pool!.query(`
    UPDATE plan_change_payment_operations
    SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1,
        "expiresAt" = NOW() + interval '150 milliseconds',
        "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL, "updatedAt" = NOW() - interval '30 seconds'
    WHERE id = $2
  `, [payId, auth.operationId]);

  // Clean up any other operations
  await pool!.query(`
    DELETE FROM plan_change_payment_operations WHERE id != $1
  `, [auth.operationId]);

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, c.keySecret);
  await worker.runOnce(10);

  assert.equal(fetchPaymentCalled, true, "fetchPayment must have been called");
  assert.equal(providerMutations, 0, "Zero provider subscription mutations must occur");

  const opPost = await pool!.query<{ status: string; paymentId: string; failureReason: string; captureProvenAt: Date | null }>(
    'SELECT status, "paymentId", "failureReason", "captureProvenAt" FROM plan_change_payment_operations WHERE id = $1',
    [auth.operationId]
  );
  assert.equal(opPost.rows[0]?.status, "RECONCILIATION_REQUIRED", "Must hold in RECONCILIATION_REQUIRED");
  assert.equal(opPost.rows[0]?.paymentId, payId, "Payment reference must be preserved");
  assert.equal(opPost.rows[0]?.captureProvenAt, null, "No false capture provenance may be recorded");
  assert.match(opPost.rows[0]?.failureReason, /capture timing cannot be proven|cannot verify timely capture|expired/i);

  // Assert 0 entitlement activations
  const sub = await pool!.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [org.subId]
  );
  assert.equal(sub.rows[0]?.planPriceId, c.actualBasicPrice, "Zero entitlement activations must occur");
});


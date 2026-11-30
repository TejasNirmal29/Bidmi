import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { shutdownDb } from "@/lib/prisma.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PlanChangeRequestService } from "../services/plan-change-request.mts";
import {
  PlanChangeExecutionError,
  PlanChangeExecutionService,
} from "../services/plan-change-execution.service.mts";
import { PlanChangeReconciliationWorker } from "../services/plan-change-reconciliation.worker.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => {
  await pool?.end();
  if (databaseUrl) await shutdownDb();
});

test("Plan change adversarial security regression suite: P0 verification matrix", {
  skip: !pool && "Requires disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const db = pool;
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  const basicPlan = randomUUID();
  const businessPlan = randomUUID();
  const basicPrice = randomUUID();
  const businessPrice = randomUUID();

  const basicCode = "BASIC";
  const businessCode = "BUSINESS";

  const basicRazorpayId = `plan_basic_${suffix}`;
  const businessRazorpayId = `plan_biz_${suffix}`;
  const keySecret = `adv_secret_${suffix}`;

  let orderSequence = 0;
  const mockOrders: Record<string, any> = {};
  const mockPayments: Record<string, any> = {};
  const mockSubPlans: Record<string, string> = {};
  let updateSubscriptionShouldFail = false;
  let updateSubscriptionCallCount = 0;
  let fetchPaymentShouldTimeout = false;

  const mockProvider = {
    createOrder: async (input: { amount: number; currency: string; receipt: string; notes?: any; idempotencyKey?: string }) => {
      orderSequence += 1;
      const id = `order_adv_${suffix}_${orderSequence}`;
      const order = { id, amount: input.amount, currency: input.currency, status: "created", receipt: input.receipt };
      mockOrders[id] = order;
      return order;
    },
    fetchOrder: async (orderId: string) => mockOrders[orderId],
    fetchPayment: async (paymentId: string) => {
      if (fetchPaymentShouldTimeout) {
        throw new Error("Razorpay request timed out after 8000ms");
      }
      const p = mockPayments[paymentId];
      if (!p) throw new Error(`Payment ${paymentId} not found`);
      return p;
    },
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: mockSubPlans[subId] ?? basicRazorpayId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input: any) => {
      updateSubscriptionCallCount += 1;
      if (updateSubscriptionShouldFail) {
        throw new Error("Razorpay API subscription update 500 error: gateway timeout");
      }
      mockSubPlans[subId] = input.planId;
      return {
        subscriptionId: subId,
        planId: input.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
  };

  const executionService = new PlanChangeExecutionService(mockProvider as any, keySecret);
  const requestService = new PlanChangeRequestService();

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
  await pool.query(
    `INSERT INTO plans (id, code, name, "updatedAt") VALUES
     ($1, $2, 'Basic Plan', $5),
     ($3, $4, 'Business Plan', $5)
     ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name
     RETURNING id, code`,
    [basicPlan, basicCode, businessPlan, businessCode, now]
  );
  const planRows = await pool.query<{ id: string; code: string }>(
    `SELECT id, code FROM plans WHERE code IN ($1, $2)`,
    [basicCode, businessCode]
  );
  const actualBasicPlan = planRows.rows.find((p) => p.code === basicCode)!.id;
  const actualBizPlan = planRows.rows.find((p) => p.code === businessCode)!.id;
  await pool.query(
    `UPDATE plans SET "isActive" = true, "isInternal" = false WHERE id IN ($1, $2)`,
    [actualBasicPlan, actualBizPlan]
  );

  const effectiveFrom = new Date(now.getTime() - 86_400_000);

  const seededPrices = await pool.query<{ id: string; planId: string }>(
    `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt")
     VALUES
     ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4,
       (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'::"BillingInterval"), $4),
     ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4,
       (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$6 AND interval='MONTH'::"BillingInterval"), $4)
     RETURNING id, "planId"`,
    [basicPrice, actualBasicPlan, basicRazorpayId, effectiveFrom, businessPrice, actualBizPlan, businessRazorpayId]
  );
  const actualBasicPrice = seededPrices.rows.find((price) => price.planId === actualBasicPlan)!.id;
  const actualBizPrice = seededPrices.rows.find((price) => price.planId === actualBizPlan)!.id;

  const periodStart = new Date(now.getTime() - 5 * 86_400_000);
  const periodEnd = new Date(now.getTime() + 25 * 86_400_000);

  async function setupOrg(nameSuffix: string) {
    const oId = randomUUID();
    const cId = randomUUID();
    const sId = randomUUID();
    await db.query(
      `INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
       VALUES ($1, $2, $3, $4, true, $5)`,
      [oId, `Sec Org ${nameSuffix}`, `sec-org-${nameSuffix}-${suffix}`, actualBasicPlan, now]
    );
    await db.query(
      `INSERT INTO billing_customers (id, "organizationId", "updatedAt")
       VALUES ($1, $2, $3)`,
      [cId, oId, now]
    );
    await db.query(
      `INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "currentPeriodStart", "currentPeriodEnd", "razorpaySubscriptionId", version, "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, $7, $8, 1, $9)`,
      [sId, oId, cId, actualBasicPrice, `sub-key-${nameSuffix}-${suffix}`, periodStart, periodEnd, `sub_${nameSuffix}_${suffix}`, now]
    );
    return { orgId: oId, customerId: cId, subId: sId };
  }

  // Setup primary org for negative tests 1-12
  const primaryOrg = await setupOrg("primary");
  const org = primaryOrg.orgId;
  const customer = primaryOrg.customerId;
  const subscription = primaryOrg.subId;

  // Helper to create and approve an upgrade request
  async function createApprovedUpgradeRequest(reqKey: string, targetOrg: string = org) {
    const req = await requestService.request({
      organizationId: targetOrg,
      actorUserId: `buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: reqKey,
      policy,
    });
    await executionService.startReview(req.id, `admin-${suffix}`);
    await executionService.decide({
      requestId: req.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Security audit approved upgrade",
      policy,
    });
    return req;
  }

  // =========================================================================
  // NEGATIVE TEST 1: Fabricated Payment ID
  // =========================================================================
  const req1 = await createApprovedUpgradeRequest(`req-1-${suffix}`);
  const auth1 = await executionService.authorizePayment({
    organizationId: org,
    requestId: req1.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-1-${suffix}`,
  });
  assert.ok(auth1.providerOrder?.id);

  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: `pay_fabricated_${suffix}`,
        signature: "0000000000000000000000000000000000000000000000000000000000000000",
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
  );

  // =========================================================================
  // NEGATIVE TEST 2: Captured but unrelated payment (no order binding)
  // =========================================================================
  const payUnrelated = `pay_unrelated_${suffix}`;
  mockPayments[payUnrelated] = {
    id: payUnrelated,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    created_at: Math.floor(Date.now() / 1000),
  };
  const fakeSig = createHmac("sha256", keySecret).update(`${auth1.providerOrder.id}|${payUnrelated}`).digest("hex");
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payUnrelated,
        signature: fakeSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("belongs to another order or is not bound")
  );

  // =========================================================================
  // NEGATIVE TEST 3 & 4: Captured payment from another order / another tenant
  // =========================================================================
  const payOtherOrder = `pay_other_order_${suffix}`;
  mockPayments[payOtherOrder] = {
    id: payOtherOrder,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: `order_different_${suffix}`,
    created_at: Math.floor(Date.now() / 1000),
  };
  const otherOrderSig = createHmac("sha256", keySecret).update(`${auth1.providerOrder.id}|${payOtherOrder}`).digest("hex");
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payOtherOrder,
        signature: otherOrderSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("belongs to another order")
  );

  // =========================================================================
  // NEGATIVE TEST 5: Captured payment from another subscription
  // =========================================================================
  const payOtherSub = `pay_other_sub_${suffix}`;
  mockPayments[payOtherSub] = {
    id: payOtherSub,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    subscription_id: `sub_foreign_${suffix}`,
    created_at: Math.floor(Date.now() / 1000),
  };
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payOtherSub,
        signature: "0000000000000000000000000000000000000000000000000000000000000000",
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
  );

  // =========================================================================
  // NEGATIVE TEST 6: Correct amount but wrong operation / wrong order ID
  // =========================================================================
  const payWrongOp = `pay_wrong_op_${suffix}`;
  mockPayments[payWrongOp] = {
    id: payWrongOp,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: `order_unrelated_999_${suffix}`,
    created_at: Math.floor(Date.now() / 1000),
  };
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payWrongOp,
        orderId: `order_unrelated_999_${suffix}`, // Buyer trying to supply their own orderId!
        signature: createHmac("sha256", keySecret).update(`order_unrelated_999_${suffix}|${payWrongOp}`).digest("hex"),
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("belongs to another order")
  );

  // =========================================================================
  // NEGATIVE TEST 7: Missing required checkout signature
  // =========================================================================
  const payNoSig = `pay_nosig_${suffix}`;
  mockPayments[payNoSig] = {
    id: payNoSig,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth1.providerOrder.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoSig,
        // Missing signature!
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 400 && err.message.includes("Checkout signature is required")
  );

  // =========================================================================
  // NEGATIVE TEST 8: Invalid checkout signature
  // =========================================================================
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoSig,
        signature: "bad_signature_0000000000000000000000000000000000000000000000000000",
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 400 && err.message.includes("Payment signature verification failed")
  );

  // =========================================================================
  // NEGATIVE TEST 9: Provider fetch timeout
  // =========================================================================
  fetchPaymentShouldTimeout = true;
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoSig,
        signature: createHmac("sha256", keySecret).update(`${auth1.providerOrder?.id}|${payNoSig}`).digest("hex"),
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 504 && err.message.includes("timed out")
  );
  fetchPaymentShouldTimeout = false;

  // =========================================================================
  // NEGATIVE TEST 10: Refunded or reversed payment
  // =========================================================================
  const payRefunded = `pay_refunded_${suffix}`;
  mockPayments[payRefunded] = {
    id: payRefunded,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: auth1.providerOrder.id,
    refund_status: "full",
    amount_refunded: 250_000,
    created_at: Math.floor(Date.now() / 1000),
  };
  const refundSig = createHmac("sha256", keySecret).update(`${auth1.providerOrder.id}|${payRefunded}`).digest("hex");
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payRefunded,
        signature: refundSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("refunded or reversed")
  );

  // =========================================================================
  // NEGATIVE TEST 11: Missing provider credentials
  // =========================================================================
  const unconfiguredService = new PlanChangeExecutionService(mockProvider as any, undefined);
  await assert.rejects(
    () => unconfiguredService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoSig,
        signature: createHmac("sha256", keySecret).update(`${auth1.providerOrder?.id}|${payNoSig}`).digest("hex"),
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 503 && err.message.includes("provider credentials are missing")
  );

  // =========================================================================
  // NEGATIVE TEST 12: Expired payment operation
  // =========================================================================
  // Artificially expire the operation row in DB
  const updateRes = await pool.query(
    `UPDATE plan_change_payment_operations SET status = 'EXPIRED', "expiresAt" = CURRENT_TIMESTAMP - INTERVAL '1 hour' WHERE "planChangeRequestId" = $1`,
    [req1.id]
  );
  assert.equal(updateRes.rowCount, 1);
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: req1.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoSig,
        signature: createHmac("sha256", keySecret).update(`${auth1.providerOrder?.id}|${payNoSig}`).digest("hex"),
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.toLowerCase().includes("expired")
  );

  // =========================================================================
  // =========================================================================
  // NEGATIVE TEST 13: Provider update failure -> RECONCILIATION_REQUIRED, NO destination entitlement
  // =========================================================================
  const orgFail = await setupOrg("fail");
  const reqFail = await createApprovedUpgradeRequest(`req-fail-${suffix}`, orgFail.orgId);
  const authFail = await executionService.authorizePayment({
    organizationId: orgFail.orgId,
    requestId: reqFail.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-fail-${suffix}`,
  });
  assert.ok(authFail.providerOrder?.id);

  const payFail = `pay_fail_update_${suffix}`;
  mockPayments[payFail] = {
    id: payFail,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authFail.providerOrder.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const failSig = createHmac("sha256", keySecret).update(`${authFail.providerOrder.id}|${payFail}`).digest("hex");

  // Cause provider update to fail
  updateSubscriptionShouldFail = true;
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: orgFail.orgId,
      requestId: reqFail.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payFail,
        signature: failSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 502 && err.message.includes("reconciliation")
  );
  updateSubscriptionShouldFail = false;

  // Assert local subscription is STILL Basic plan! Entitlement NOT activated!
  const subAfterFail = await pool.query<{ planPriceId: string; planId: string }>(
    `SELECT os."planPriceId", o."planId" FROM organization_subscriptions os
     JOIN organizations o ON o.id = os."organizationId" WHERE os.id = $1`,
    [orgFail.subId]
  );
  assert.equal(subAfterFail.rows[0]?.planPriceId, actualBasicPrice);
  assert.equal(subAfterFail.rows[0]?.planId, actualBasicPlan);

  // Request & operation marked RECONCILIATION_REQUIRED
  const opCheck = await pool.query<{ status: string }>(
    `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
    [authFail.operationId]
  );
  assert.equal(opCheck.rows[0]?.status, "RECONCILIATION_REQUIRED");

  // =========================================================================
  // SUCCESSFUL UPGRADE FLOW & LEGITIMATE RETRY
  // =========================================================================
  const orgSuccess = await setupOrg("success");
  const reqSuccess = await createApprovedUpgradeRequest(`req-success-${suffix}`, orgSuccess.orgId);
  const authSuccess = await executionService.authorizePayment({
    organizationId: orgSuccess.orgId,
    requestId: reqSuccess.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-success-${suffix}`,
  });
  assert.ok(authSuccess.providerOrder?.id);

  const paySuccess = `pay_success_${suffix}`;
  mockPayments[paySuccess] = {
    id: paySuccess,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authSuccess.providerOrder.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const successSig = createHmac("sha256", keySecret).update(`${authSuccess.providerOrder.id}|${paySuccess}`).digest("hex");

  const successResult = await executionService.confirmPaymentAndExecute({
    organizationId: orgSuccess.orgId,
    requestId: reqSuccess.id,
    actorUserId: `buyer-${suffix}`,
    payment: {
      paymentId: paySuccess,
      signature: successSig,
    },
  });

  assert.equal(successResult.status, "COMPLETED");
  assert.equal(successResult.lifecycleStatus, "EXECUTED");
  assert.equal(successResult.entitlementChanged, true);
  assert.equal(successResult.newPlanCode, businessCode);

  // Check DB state: Business price and plan activated
  const subAfterSuccess = await pool.query<{ planPriceId: string; planId: string }>(
    `SELECT os."planPriceId", o."planId" FROM organization_subscriptions os
     JOIN organizations o ON o.id = os."organizationId" WHERE os.id = $1`,
    [orgSuccess.subId]
  );
  assert.equal(subAfterSuccess.rows[0]?.planPriceId, actualBizPrice);
  assert.equal(subAfterSuccess.rows[0]?.planId, actualBizPlan);

  // Legitimate idempotent retry
  const retryResult = await executionService.confirmPaymentAndExecute({
    organizationId: orgSuccess.orgId,
    requestId: reqSuccess.id,
    actorUserId: `buyer-${suffix}`,
    payment: {
      paymentId: paySuccess,
      signature: successSig,
    },
  });
  assert.equal(retryResult.status, "COMPLETED");
  assert.equal(retryResult.replayed, true);
  assert.equal(retryResult.providerUpdated, false);
  assert.equal(retryResult.entitlementChanged, false);

  // =========================================================================
  // NEGATIVE TEST 14: Payment Replay across two requests
  // =========================================================================
  // Now try to use paySuccess on a new request in a different organization
  const orgReplay = await setupOrg("replay");
  const reqReplay = await createApprovedUpgradeRequest(`req-replay-${suffix}`, orgReplay.orgId);
  const authReplay = await executionService.authorizePayment({
    organizationId: orgReplay.orgId,
    requestId: reqReplay.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-replay-${suffix}`,
  });
  const replaySig = createHmac("sha256", keySecret).update(`${authReplay.providerOrder?.id}|${paySuccess}`).digest("hex");

  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: orgReplay.orgId,
      requestId: reqReplay.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: paySuccess,
        signature: replaySig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
  );

  // =========================================================================
  // NEGATIVE TEST 15: Provider success followed by database failure (recovery)
  // =========================================================================
  // Test recovery: when op is in PROVIDER_CONFIRMED, calling confirmPaymentAndExecute
  // does not re-call provider update (no duplicate provider writes)
  const orgRecover = await setupOrg("recover");
  const reqRecover = await createApprovedUpgradeRequest(`req-recover-${suffix}`, orgRecover.orgId);
  const authRecover = await executionService.authorizePayment({
    organizationId: orgRecover.orgId,
    requestId: reqRecover.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-recover-${suffix}`,
  });

  const payRecover = `pay_recover_${suffix}`;
  mockPayments[payRecover] = {
    id: payRecover,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authRecover.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const recoverSig = createHmac("sha256", keySecret).update(`${authRecover.providerOrder?.id}|${payRecover}`).digest("hex");

  // Simulate state where provider was confirmed before database failed
  mockSubPlans[`sub_recover_${suffix}`] = businessRazorpayId;
  await pool.query(
    `UPDATE plan_change_payment_operations SET status = 'PROVIDER_CONFIRMED', "paymentId" = $1 WHERE id = $2`,
    [payRecover, authRecover.operationId]
  );
  // Transaction 2 commits the operation and request statuses atomically; model
  // that durable boundary in this recovery fixture instead of seeding only half
  // of the committed state.
  await pool.query(
    `UPDATE subscription_plan_change_requests SET status = 'PROVIDER_CONFIRMED' WHERE id = $1 AND "organizationId" = $2`,
    [reqRecover.id, orgRecover.orgId]
  );
  const providerCallCountBefore = updateSubscriptionCallCount;

  // Retry execution
  const recoverResult = await executionService.confirmPaymentAndExecute({
    organizationId: orgRecover.orgId,
    requestId: reqRecover.id,
    actorUserId: `buyer-${suffix}`,
    payment: {
      paymentId: payRecover,
      signature: recoverSig,
    },
  });
  assert.equal(recoverResult.status, "COMPLETED");
  // Asserts provider was NOT called again (deterministic recovery!)
  assert.equal(updateSubscriptionCallCount, providerCallCountBefore);

  // =========================================================================
  // NEGATIVE TEST 16: Concurrent confirmation
  // =========================================================================
  // Running two concurrent confirmations for the same request
  const orgConcurrent = await setupOrg("concurrent");
  const reqConcurrent = await createApprovedUpgradeRequest(`req-concurrent-${suffix}`, orgConcurrent.orgId);
  const authConcurrent = await executionService.authorizePayment({
    organizationId: orgConcurrent.orgId,
    requestId: reqConcurrent.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-concurrent-${suffix}`,
  });
  const payConcurrent = `pay_concurrent_${suffix}`;
  mockPayments[payConcurrent] = {
    id: payConcurrent,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authConcurrent.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const concurrentSig = createHmac("sha256", keySecret).update(`${authConcurrent.providerOrder?.id}|${payConcurrent}`).digest("hex");

  const providerCallsBeforeConcurrent = updateSubscriptionCallCount;
  const [resA, resB] = await Promise.allSettled([
    executionService.confirmPaymentAndExecute({
      organizationId: orgConcurrent.orgId,
      requestId: reqConcurrent.id,
      actorUserId: `buyer-${suffix}`,
      payment: { paymentId: payConcurrent, signature: concurrentSig },
    }),
    executionService.confirmPaymentAndExecute({
      organizationId: orgConcurrent.orgId,
      requestId: reqConcurrent.id,
      actorUserId: `buyer-${suffix}`,
      payment: { paymentId: payConcurrent, signature: concurrentSig },
    }),
  ]);

  // A concurrent caller may receive the explicit live-lease conflict while the
  // owning request completes. That is a safe outcome, not a lost payment: only
  // one provider update is allowed and the operation remains recoverable.
  const concurrentResults = [resA, resB];
  const successfulConcurrentResults = concurrentResults.filter((result) => result.status === "fulfilled") as PromiseFulfilledResult<any>[];
  const rejectedConcurrentResults = concurrentResults.filter((result) => result.status === "rejected") as PromiseRejectedResult[];
  const leaseConflictMessages = new Set([
    "Payment verification is already being processed; refresh status after reconciliation",
    "Payment confirmation lease could not be acquired",
  ]);
  if (successfulConcurrentResults.length === 0) {
    const outcomes = concurrentResults.map((result) => result.status === "fulfilled"
      ? { status: result.status, lifecycleStatus: result.value.status, replayed: result.value.replayed }
      : { status: result.status, error: result.reason?.message, statusCode: result.reason?.statusCode });
    assert.equal(rejectedConcurrentResults.length, 2, `Unexpected concurrent confirmation outcomes: ${JSON.stringify(outcomes)}`);
    assert.ok(rejectedConcurrentResults.every((result) => result.reason instanceof PlanChangeExecutionError
      && result.reason.statusCode === 409 && leaseConflictMessages.has(result.reason.message)),
    `Both callers may only lose the same short-lived lease race: ${JSON.stringify(outcomes)}`);

    // If scheduling lets both requests observe the transient lease conflict,
    // retry once after they have settled. The service must reconcile the same
    // captured payment idempotently and still perform at most one provider
    // update.
    const recovered = await executionService.confirmPaymentAndExecute({
      organizationId: orgConcurrent.orgId,
      requestId: reqConcurrent.id,
      actorUserId: `buyer-${suffix}`,
      payment: { paymentId: payConcurrent, signature: concurrentSig },
    });
    successfulConcurrentResults.push({ status: "fulfilled", value: recovered });
  }
  assert.ok(successfulConcurrentResults.every((result) => result.value.status === "COMPLETED"));
  assert.ok(rejectedConcurrentResults.every((result) => result.reason instanceof PlanChangeExecutionError
    && result.reason.statusCode === 409
    && leaseConflictMessages.has(result.reason.message)));
  if (successfulConcurrentResults.length === 2) {
    assert.ok(successfulConcurrentResults.some((result) => result.value.replayed));
  }
  assert.equal(updateSubscriptionCallCount, providerCallsBeforeConcurrent + 1,
    "concurrent confirmations must dispatch exactly one provider subscription update");
  const concurrentLedger = await db.query<{ requestStatus: string; operationStatus: string; paymentCount: number }>(
    `SELECT request.status AS "requestStatus", operation.status AS "operationStatus",
       (SELECT count(*)::int FROM payment_transactions WHERE "organizationId"=$1 AND "razorpayPaymentId"=$2) AS "paymentCount"
     FROM subscription_plan_change_requests request
     JOIN plan_change_payment_operations operation ON operation."planChangeRequestId"=request.id
     WHERE request.id=$3 AND request."organizationId"=$1 AND operation.id=$4`,
    [orgConcurrent.orgId, payConcurrent, reqConcurrent.id, authConcurrent.operationId],
  );
  assert.equal(concurrentLedger.rowCount, 1);
  assert.equal(concurrentLedger.rows[0]!.requestStatus, "COMPLETED");
  assert.equal(concurrentLedger.rows[0]!.operationStatus, "COMPLETED");
  assert.equal(concurrentLedger.rows[0]!.paymentCount, 1,
    "concurrent confirmations must persist exactly one successful payment transaction");

  // =========================================================================
  // NEGATIVE TEST 17: Withdrawn request execution rejection (Phase 1)
  // =========================================================================
  const orgWithdrawn = await setupOrg("withdrawn");
  const reqWithdrawn = await createApprovedUpgradeRequest(`req-withdrawn-${suffix}`, orgWithdrawn.orgId);
  const authWithdrawn = await executionService.authorizePayment({
    organizationId: orgWithdrawn.orgId,
    requestId: reqWithdrawn.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-withdrawn-${suffix}`,
  });
  // Withdraw the request
  const cancelRes = await executionService.cancel({
    organizationId: orgWithdrawn.orgId,
    requestId: reqWithdrawn.id,
    actorUserId: `buyer-${suffix}`,
    reason: "Buyer changed mind before payment",
  });
  assert.equal(cancelRes.status, "WITHDRAWN");

  const payWithdrawn = `pay_withdrawn_${suffix}`;
  mockPayments[payWithdrawn] = {
    id: payWithdrawn,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authWithdrawn.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const withdrawnSig = createHmac("sha256", keySecret).update(`${authWithdrawn.providerOrder?.id}|${payWithdrawn}`).digest("hex");

  // Attempting to execute a withdrawn request must be rejected with 409
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: orgWithdrawn.orgId,
      requestId: reqWithdrawn.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payWithdrawn,
        signature: withdrawnSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("withdrawn")
  );

  // =========================================================================
  // NEGATIVE TEST 18: Withdrawal after payment capture transitions to RECONCILIATION_REQUIRED (Phase 1)
  // =========================================================================
  const orgWithdrawCaptured = await setupOrg("withdraw-captured");
  const reqWithdrawCaptured = await createApprovedUpgradeRequest(`req-wcap-${suffix}`, orgWithdrawCaptured.orgId);
  const authWithdrawCaptured = await executionService.authorizePayment({
    organizationId: orgWithdrawCaptured.orgId,
    requestId: reqWithdrawCaptured.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-wcap-${suffix}`,
  });
  // Mark operation as PAYMENT_VERIFIED with a captured paymentId
  await pool.query(
    `UPDATE plan_change_payment_operations SET status = 'PAYMENT_VERIFIED', "paymentId" = $1 WHERE id = $2`,
    [`pay_captured_${suffix}`, authWithdrawCaptured.operationId]
  );
  // Attempt withdrawal
  await assert.rejects(
    () => executionService.cancel({
      organizationId: orgWithdrawCaptured.orgId,
      requestId: reqWithdrawCaptured.id,
      actorUserId: `buyer-${suffix}`,
      reason: "Buyer wants refund after payment",
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("reconciliation is required before withdrawal")
  );
  // Verify DB state is RECONCILIATION_REQUIRED
  const opWcapCheck = await pool.query<{ status: string }>(
    `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
    [authWithdrawCaptured.operationId]
  );
  assert.equal(opWcapCheck.rows[0]?.status, "RECONCILIATION_REQUIRED");

  // =========================================================================
  // NEGATIVE TEST 19: Completed payment replay with DIFFERENT payment ID (Phase 2)
  // =========================================================================
  const payWrongReplay = `pay_diff_replay_${suffix}`;
  const wrongReplaySig = createHmac("sha256", keySecret).update(`${authSuccess.providerOrder?.id}|${payWrongReplay}`).digest("hex");
  await assert.rejects(
    () => executionService.confirmPaymentAndExecute({
      organizationId: orgSuccess.orgId,
      requestId: reqSuccess.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payWrongReplay,
        signature: wrongReplaySig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("Payment identifier does not match")
  );

  // =========================================================================
  // NEGATIVE TEST 20: Missing provider update capability fails closed on upgrade (Phase 4)
  // =========================================================================
  const orgNoUpdate = await setupOrg("no-update");
  const reqNoUpdate = await createApprovedUpgradeRequest(`req-noupdate-${suffix}`, orgNoUpdate.orgId);
  const authNoUpdate = await executionService.authorizePayment({
    organizationId: orgNoUpdate.orgId,
    requestId: reqNoUpdate.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-noupdate-${suffix}`,
  });
  const payNoUpdate = `pay_noupdate_${suffix}`;
  mockPayments[payNoUpdate] = {
    id: payNoUpdate,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authNoUpdate.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const noUpdateSig = createHmac("sha256", keySecret).update(`${authNoUpdate.providerOrder?.id}|${payNoUpdate}`).digest("hex");

  // Create service with provider that does NOT have updateSubscription
  const providerWithoutUpdate = {
    fetchPayment: mockProvider.fetchPayment,
    createOrder: mockProvider.createOrder,
    fetchOrder: mockProvider.fetchOrder,
  };
  const serviceNoUpdate = new PlanChangeExecutionService(providerWithoutUpdate as any, keySecret);
  await assert.rejects(
    () => serviceNoUpdate.confirmPaymentAndExecute({
      organizationId: orgNoUpdate.orgId,
      requestId: reqNoUpdate.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: payNoUpdate,
        signature: noUpdateSig,
      },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 502 && err.message.includes("does not support subscription updates")
  );
  // Assert local subscription is STILL Basic
  const subNoUpdateCheck = await pool.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [orgNoUpdate.subId]
  );
  assert.equal(subNoUpdateCheck.rows[0]?.planPriceId, actualBasicPrice);

  // =========================================================================
  // NEGATIVE TEST 21: Missing provider capability fails closed on scheduled downgrade (Phase 4)
  // =========================================================================
  const orgDowngrade = await setupOrg("downgrade");
  // Set subscription to Business plan
  const pastDate = new Date(Date.now() - 3600_000);
  await pool.query(
    `UPDATE organization_subscriptions SET "planPriceId" = $1, "currentPeriodEnd" = $2 WHERE id = $3`,
    [actualBizPrice, pastDate, orgDowngrade.subId]
  );
  await pool.query(
    `UPDATE organizations SET "planId" = $1 WHERE id = $2`,
    [actualBizPlan, orgDowngrade.orgId]
  );

  const reqDowngrade = await requestService.request({
    organizationId: orgDowngrade.orgId,
    actorUserId: `buyer-${suffix}`,
    planCode: basicCode,
    interval: "MONTH",
    idempotencyKey: `down-req-${suffix}`,
    policy,
  });
  await executionService.startReview(reqDowngrade.id, `admin-${suffix}`);
  const decideRes = await executionService.decide({
    requestId: reqDowngrade.id,
    actorUserId: `admin-${suffix}`,
    decision: "APPROVED",
    reason: "Scheduled downgrade approved",
    policy,
  });
  assert.equal(decideRes.lifecycleStatus, "SCHEDULED");

  // Execute scheduled downgrade with provider without updateSubscription (using future date so past period is definitely concluded)
  const futureNow = new Date(Date.now() + 86_400_000 * 2);
  const downgradeCount = await serviceNoUpdate.executeScheduledDowngrades(futureNow);
  assert.equal(downgradeCount.executed, 0);

  // Assert request is marked RECONCILIATION_REQUIRED and subscription is STILL Business!
  const reqDownCheck = await pool.query<{ status: string }>(
    `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
    [reqDowngrade.id]
  );
  assert.equal(reqDownCheck.rows[0]?.status, "RECONCILIATION_REQUIRED");
  const subDownCheck = await pool.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [orgDowngrade.subId]
  );
  assert.equal(subDownCheck.rows[0]?.planPriceId, actualBizPrice);

  // =========================================================================
  // NEGATIVE TEST 22: Provider snapshot mismatch / invalid dates fail closed (Phase 5)
  // =========================================================================
  const orgSnapMismatch = await setupOrg("snap-mismatch");
  const reqSnapMismatch = await createApprovedUpgradeRequest(`req-snap-${suffix}`, orgSnapMismatch.orgId);
  const authSnapMismatch = await executionService.authorizePayment({
    organizationId: orgSnapMismatch.orgId,
    requestId: reqSnapMismatch.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-snap-${suffix}`,
  });
  const paySnapMismatch = `pay_snap_${suffix}`;
  mockPayments[paySnapMismatch] = {
    id: paySnapMismatch,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authSnapMismatch.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  const snapSig = createHmac("sha256", keySecret).update(`${authSnapMismatch.providerOrder?.id}|${paySnapMismatch}`).digest("hex");

  // Provider returns snapshot with invalid end date (end < start)
  const invalidDateProvider = {
    ...mockProvider,
    updateSubscription: async (subId: string, input: any) => ({
      subscriptionId: subId,
      planId: input.planId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() - 10000), // invalid end < start!
    }),
  };
  const serviceInvalidDate = new PlanChangeExecutionService(invalidDateProvider as any, keySecret);
  await assert.rejects(
    () => serviceInvalidDate.confirmPaymentAndExecute({
      organizationId: orgSnapMismatch.orgId,
      requestId: reqSnapMismatch.id,
      actorUserId: `buyer-${suffix}`,
      payment: { paymentId: paySnapMismatch, signature: snapSig },
    }),
    (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 502 && (
      err.message.includes("marked for reconciliation") || err.message.includes("must be after currentPeriodStart")
    )
  );
  // Assert local subscription is STILL Basic
  const subSnapCheck = await pool.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [orgSnapMismatch.subId]
  );
  assert.equal(subSnapCheck.rows[0]?.planPriceId, actualBasicPrice);

  // =========================================================================
  // TEST 23: Durable reconciliation worker recovery (Phase 6)
  // =========================================================================
  const orgWorker = await setupOrg("worker");
  const reqWorker = await createApprovedUpgradeRequest(`req-worker-${suffix}`, orgWorker.orgId);
  const authWorker = await executionService.authorizePayment({
    organizationId: orgWorker.orgId,
    requestId: reqWorker.id,
    actorUserId: `buyer-${suffix}`,
    idempotencyKey: `auth-worker-${suffix}`,
  });
  const payWorker = `pay_worker_${suffix}`;
  mockPayments[payWorker] = {
    id: payWorker,
    status: "captured",
    amount: 250_000,
    currency: "INR",
    order_id: authWorker.providerOrder?.id,
    created_at: Math.floor(Date.now() / 1000),
  };
  // Set operation to RECONCILIATION_REQUIRED with paymentId
  await pool.query(
    `UPDATE plan_change_payment_operations
     SET status = 'RECONCILIATION_REQUIRED', "paymentId" = $1, "attemptCount" = 0, "leaseToken" = NULL, "leaseExpiresAt" = NULL, "nextAttemptAt" = NULL
     WHERE id = $2`,
    [payWorker, authWorker.operationId]
  );

  const worker = new PlanChangeReconciliationWorker(mockProvider as any, keySecret);
  const workerResult = await worker.runOnce(10);
  assert.ok(workerResult.processed >= 1);
  assert.ok(workerResult.succeeded >= 1);

  // Check that operation and request are COMPLETED and local subscription is upgraded to Business!
  const opWorkerCheck = await pool.query<{ status: string }>(
    `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
    [authWorker.operationId]
  );
  assert.equal(opWorkerCheck.rows[0]?.status, "COMPLETED");

  const reqWorkerCheck = await pool.query<{ status: string }>(
    `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
    [reqWorker.id]
  );
  assert.equal(reqWorkerCheck.rows[0]?.status, "COMPLETED");

  const subWorkerCheck = await pool.query<{ planPriceId: string }>(
    `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
    [orgWorker.subId]
  );
  assert.equal(subWorkerCheck.rows[0]?.planPriceId, actualBizPrice);
});

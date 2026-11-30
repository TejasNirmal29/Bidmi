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

test("Plan change full lifecycle: upgrade execution requires payment capture and downgrade is safely scheduled", {
  skip: !pool && "Requires the disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  const org = randomUUID();
  const basicPlan = randomUUID();
  const businessPlan = randomUUID();
  const enterprisePlan = randomUUID();
  const basicPrice = randomUUID();
  const businessPrice = randomUUID();
  const enterprisePrice = randomUUID();
  const customer = randomUUID();
  const subscription = randomUUID();

  const basicCode = "BASIC";
  const businessCode = "BUSINESS";
  const enterpriseCode = "ENTERPRISE";

  const basicRazorpayId = `plan_basic_${suffix}`;
  const businessRazorpayId = `plan_biz_${suffix}`;
  const enterpriseRazorpayId = `plan_ent_${suffix}`;

  const requestService = new PlanChangeRequestService();
  const keySecret = `test_secret_${suffix}`;
  let orderCount = 0;
  const mockOrders: Record<string, any> = {};
  const mockPayments: Record<string, any> = {
    [`pay_verified_${suffix}`]: {
      id: `pay_verified_${suffix}`,
      entity: "payment",
      amount: 250_000,
      currency: "INR",
      status: "captured",
      created_at: Math.floor(Date.now() / 1000),
    },
    [`pay_tampered_${suffix}`]: {
      id: `pay_tampered_${suffix}`,
      entity: "payment",
      amount: 150_000,
      currency: "INR",
      status: "captured",
      created_at: Math.floor(Date.now() / 1000),
    },
    [`pay_uncaptured_${suffix}`]: {
      id: `pay_uncaptured_${suffix}`,
      entity: "payment",
      amount: 250_000,
      currency: "INR",
      status: "authorized",
      created_at: Math.floor(Date.now() / 1000),
    },
    [`pay_race_${suffix}`]: {
      id: `pay_race_${suffix}`,
      entity: "payment",
      amount: 500_000,
      currency: "INR",
      status: "captured",
      created_at: Math.floor(Date.now() / 1000),
    },
  };
  let providerPlanId = basicRazorpayId;
  let providerMutationCount = 0;
  let providerUpdateGate: Promise<void> | null = null;
  let providerUpdateStarted: (() => void) | undefined;
  const mockProvider = {
    fetchPayment: async (paymentId: string) => {
      const p = mockPayments[paymentId];
      if (!p) throw new Error(`Payment ${paymentId} not found`);
      return p;
    },
    fetchSubscription: async (subId: string) => ({
      subscriptionId: subId,
      planId: providerPlanId,
      status: "active" as const,
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
    }),
    updateSubscription: async (subId: string, input?: any) => {
      providerMutationCount += 1;
      providerUpdateStarted?.();
      if (providerUpdateGate) await providerUpdateGate;
      providerPlanId = input.planId;
      return {
        subscriptionId: subId,
        planId: input?.planId,
        status: "active" as const,
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
      };
    },
    createOrder: async (input: { amount: number; currency: string; receipt: string; notes?: any; idempotencyKey?: string }) => {
      orderCount++;
      const id = `order_test_${suffix}_${orderCount}`;
      const order = { id, amount: input.amount, currency: input.currency, status: "created", receipt: input.receipt };
      mockOrders[id] = order;
      return order;
    },
    fetchOrder: async (orderId: string) => mockOrders[orderId],
  };
  const executionService = new PlanChangeExecutionService(mockProvider as any, keySecret);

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
      {
        planCode: enterpriseCode,
        interval: "MONTH" as const,
        amountMinor: 500_000,
        currency: "INR",
        razorpayPlanId: enterpriseRazorpayId,
        approved: true,
        approvalRef: `APP_ENT_${suffix}`,
      },
    ],
  };

  try {
    // 1. Resolve or Seed Plans
    await pool.query(
      `INSERT INTO plans (id, code, name, "updatedAt") VALUES
       ($1, $2, 'Basic Plan', $7),
       ($3, $4, 'Business Plan', $7),
       ($5, $6, 'Enterprise Plan', $7)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlan, basicCode, businessPlan, businessCode, enterprisePlan, enterpriseCode, now]
    );

    const actualBasicPlan = (await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BASIC'`)).rows[0]!.id;
    const actualBizPlan = (await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'BUSINESS'`)).rows[0]!.id;
    const actualEntPlan = (await pool.query<{ id: string }>(`SELECT id FROM plans WHERE code = 'ENTERPRISE'`)).rows[0]!.id;

    await pool.query(
      `INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
       VALUES ($1, 'Plan Change Exec Org', $2, $3, true, $4)`,
      [org, `plan-exec-${suffix}`, actualBasicPlan, now]
    );

    await pool.query(
      `INSERT INTO billing_customers (id, "organizationId", "updatedAt")
       VALUES ($1, $2, $3)`,
      [customer, org, now]
    );

    const effectiveFrom = new Date(now.getTime() - 86_400_000);
    await pool.query(
      `UPDATE plans SET "isActive" = true, "isInternal" = false WHERE id IN ($1, $2, $3)`,
      [actualBasicPlan, actualBizPlan, actualEntPlan]
    );

    // The full isolated suite shares its disposable catalog across test files.
    // Insert a newer fixture version instead of overwriting version 1 or
    // selecting an unrelated pre-existing row by sort order.
    const seededPrices = await pool.query<{ id: string; planId: string }>(
      `INSERT INTO plan_prices (id, "planId", interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", version, "updatedAt")
       VALUES
       ($1, $2, 'MONTH', 'INR', 100000, true, $3, $4, (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'), $4),
       ($5, $6, 'MONTH', 'INR', 250000, true, $7, $4, (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$6 AND interval='MONTH'), $4),
       ($8, $9, 'MONTH', 'INR', 500000, true, $10, $4, (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$9 AND interval='MONTH'), $4)
       RETURNING id, "planId"`,
      [basicPrice, actualBasicPlan, basicRazorpayId, effectiveFrom, businessPrice, actualBizPlan, businessRazorpayId, enterprisePrice, actualEntPlan, enterpriseRazorpayId]
    );

    const actualBasicPrice = seededPrices.rows.find((price) => price.planId === actualBasicPlan)!.id;
    const actualBizPrice = seededPrices.rows.find((price) => price.planId === actualBizPlan)!.id;
    const actualEntPrice = seededPrices.rows.find((price) => price.planId === actualEntPlan)!.id;

    const periodStart = new Date(now.getTime() - 5 * 86_400_000);
    const periodEnd = new Date(now.getTime() + 25 * 86_400_000);

    await pool.query(
      `INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "currentPeriodStart", "currentPeriodEnd", "razorpaySubscriptionId", version, "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, $7, $8, 1, $9)`,
      [subscription, org, customer, actualBasicPrice, `sub-${suffix}`, periodStart, periodEnd, `sub_${suffix}`, now]
    );

    // Initial state check: org plan is BASIC, subscription price is BASIC
    const initialOrg = await pool.query<{ planId: string }>(`SELECT "planId" FROM organizations WHERE id = $1`, [org]);
    assert.equal(initialOrg.rows[0]?.planId, actualBasicPlan);

    // =========================================================================
    // STEP 1: Buyer requests UPGRADE from BASIC to BUSINESS
    // =========================================================================
    const req = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: `upgrade-req-${suffix}`,
      policy,
    });
    assert.equal(req.status, "REQUESTED");

    // =========================================================================
    // STEP 2: Administrative Review (REQUESTED -> UNDER_REVIEW)
    // =========================================================================
    const reviewResult = await executionService.startReview(req.id, `admin-${suffix}`);
    assert.equal(reviewResult.status, "PROCESSING");
    assert.equal(reviewResult.lifecycleStatus, "UNDER_REVIEW");

    // Cannot start review again
    await assert.rejects(
      () => executionService.startReview(req.id, `admin-${suffix}`),
      (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
    );

    // =========================================================================
    // STEP 3: Approval for UPGRADE -> AWAITING_AUTHORIZATION (Not Executed yet!)
    // =========================================================================
    const approvalResult = await executionService.decide({
      requestId: req.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Customer requested upgrade to Business tier for scaling",
      policy,
    });
    assert.equal(approvalResult.status, "APPROVED");
    assert.equal(approvalResult.lifecycleStatus, "AWAITING_AUTHORIZATION");
    assert.equal(approvalResult.entitlementChanged, false);

    // Verify subscription and org STILL HAVE BASIC PLAN (Approval does NOT grant entitlement)
    const afterApprovalSub = await pool.query<{ planPriceId: string; planId: string }>(
      `SELECT os."planPriceId", o."planId"
       FROM organization_subscriptions os
       JOIN organizations o ON o.id = os."organizationId"
       WHERE os.id = $1`,
      [subscription]
    );
    assert.equal(afterApprovalSub.rows[0]?.planPriceId, actualBasicPrice);
    assert.equal(afterApprovalSub.rows[0]?.planId, actualBasicPlan);

    // =========================================================================
    // STEP 4: Buyer Authorizes Payment -> AUTHORIZATION_PENDING
    // =========================================================================
    const authResult = await executionService.authorizePayment({
      organizationId: org,
      requestId: req.id,
      actorUserId: `buyer-${suffix}`,
      idempotencyKey: `pay-auth-${suffix}`,
    });
    assert.equal(authResult.status, "AUTHORIZATION_PENDING");
    assert.equal(authResult.lifecycleStatus, "AUTHORIZATION_PENDING");
    assert.equal(authResult.target.planCode, businessCode);
    assert.equal(authResult.target.amountMinor, 250_000);
    assert.ok(authResult.providerOrder?.id);

    const orderCountAfterFirstAuthorization = orderCount;
    const authorizationReplay = await executionService.authorizePayment({
      organizationId: org, requestId: req.id, actorUserId: `buyer-${suffix}`, idempotencyKey: `pay-auth-replay-${suffix}`,
    });
    assert.equal(authorizationReplay.providerOrder?.id, authResult.providerOrder?.id, "an active authorization must return its existing server-owned order");
    assert.equal(orderCount, orderCountAfterFirstAuthorization, "authorization replay must not create another provider order");

    await pool.query(`UPDATE plan_change_payment_operations SET status='RECONCILIATION_REQUIRED' WHERE "planChangeRequestId"=$1`, [req.id]);
    await assert.rejects(() => executionService.authorizePayment({
      organizationId: org, requestId: req.id, actorUserId: `buyer-${suffix}`, idempotencyKey: `pay-auth-uncertain-${suffix}`,
    }), (error: unknown) => error instanceof PlanChangeExecutionError && error.statusCode === 409);
    assert.equal(orderCount, orderCountAfterFirstAuthorization, "uncertain authorization must not create a replacement provider order");
    await pool.query(`UPDATE plan_change_payment_operations SET status='AUTHORIZATION_PENDING' WHERE "planChangeRequestId"=$1`, [req.id]);

    const firstOrderId = authResult.providerOrder.id;
    mockPayments[`pay_uncaptured_${suffix}`].order_id = firstOrderId;
    mockPayments[`pay_tampered_${suffix}`].order_id = firstOrderId;

    const uncapturedSig = createHmac("sha256", keySecret).update(`${firstOrderId}|pay_uncaptured_${suffix}`).digest("hex");
    const tamperedSig = createHmac("sha256", keySecret).update(`${firstOrderId}|pay_tampered_${suffix}`).digest("hex");

    // =========================================================================
    // STEP 5: Payment Validation Security Assertions
    // =========================================================================
    // 5a. Non-existent payment rejected
    await assert.rejects(
      () => executionService.confirmPaymentAndExecute({
        organizationId: org,
        requestId: req.id,
        actorUserId: `buyer-${suffix}`,
        payment: {
          paymentId: `pay_unknown_${suffix}`,
          signature: "0000000000000000000000000000000000000000000000000000000000000000",
        },
      }),
      (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
    );

    // 5b. Uncaptured payment rejected
    await assert.rejects(
      () => executionService.confirmPaymentAndExecute({
        organizationId: org,
        requestId: req.id,
        actorUserId: `buyer-${suffix}`,
        payment: {
          paymentId: `pay_uncaptured_${suffix}`,
          signature: uncapturedSig,
        },
      }),
      (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409 && err.message.includes("not in captured status")
    );

    // 5c. Payment Mismatch is REJECTED and Marks Request FAILED
    await assert.rejects(
      () => executionService.confirmPaymentAndExecute({
        organizationId: org,
        requestId: req.id,
        actorUserId: `buyer-${suffix}`,
        payment: {
          paymentId: `pay_tampered_${suffix}`,
          signature: tamperedSig,
        },
      }),
      (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
    );

    const failedCheck = await pool.query<{ status: string }>(
      `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
      [req.id]
    );
    assert.equal(failedCheck.rows[0]?.status, "FAILED");

    // =========================================================================
    // STEP 6: Clean Upgrade to BUSINESS with Verified Payment Capture -> EXECUTED
    // =========================================================================
    // Create a fresh request for the upgrade
    const freshReq = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: `upgrade-fresh-${suffix}`,
      policy,
    });
    await executionService.startReview(freshReq.id, `admin-${suffix}`);
    await executionService.decide({
      requestId: freshReq.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Approved customer upgrade retry with valid invoice authorization",
      policy,
    });
    const authResult2 = await executionService.authorizePayment({
      organizationId: org,
      requestId: freshReq.id,
      actorUserId: `buyer-${suffix}`,
      idempotencyKey: `pay-auth-2-${suffix}`,
    });
    assert.ok(authResult2.providerOrder?.id);
    const secondOrderId = authResult2.providerOrder.id;

    mockPayments[`pay_verified_${suffix}`].order_id = secondOrderId;
    const verifiedSig = createHmac("sha256", keySecret).update(`${secondOrderId}|pay_verified_${suffix}`).digest("hex");

    const execResult = await executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: freshReq.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: `pay_verified_${suffix}`,
        signature: verifiedSig,
      },
    });

    assert.equal(execResult.status, "COMPLETED");
    assert.equal(execResult.lifecycleStatus, "EXECUTED");
    assert.equal(execResult.entitlementChanged, true);
    assert.equal(execResult.newPlanCode, businessCode);

    // Verify DB state: subscription now has businessPrice and org has businessPlan
    const executedSub = await pool.query<{ planPriceId: string; planId: string }>(
      `SELECT os."planPriceId", o."planId"
       FROM organization_subscriptions os
       JOIN organizations o ON o.id = os."organizationId"
       WHERE os.id = $1`,
      [subscription]
    );
    assert.equal(executedSub.rows[0]?.planPriceId, actualBizPrice);
    assert.equal(executedSub.rows[0]?.planId, actualBizPlan);

    // Replay confirmPaymentAndExecute is idempotent
    const replayedExec = await executionService.confirmPaymentAndExecute({
      organizationId: org,
      requestId: freshReq.id,
      actorUserId: `buyer-${suffix}`,
      payment: {
        paymentId: `pay_verified_${suffix}`,
        signature: verifiedSig,
      },
    });
    assert.equal(replayedExec.status, "COMPLETED");
    assert.equal(replayedExec.replayed, true);

    // Cross-tenant payment reuse is strictly prevented
    const otherOrg = randomUUID();
    const otherCustomer = randomUUID();
    const otherSub = randomUUID();
    await pool.query(
      `INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
       VALUES ($1, 'Other Org', $2, $3, true, $4)`,
      [otherOrg, `other-${suffix}`, actualBasicPlan, now]
    );
    await pool.query(
      `INSERT INTO billing_customers (id, "organizationId", "updatedAt")
       VALUES ($1, $2, $3)`,
      [otherCustomer, otherOrg, now]
    );
    await pool.query(
      `INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "currentPeriodStart", "currentPeriodEnd", "razorpaySubscriptionId", version, "updatedAt")
       VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, $7, $8, 1, $9)`,
      [otherSub, otherOrg, otherCustomer, actualBasicPrice, `other-sub-${suffix}`, periodStart, periodEnd, `other_sub_${suffix}`, now]
    );
    const otherReq = await requestService.request({
      organizationId: otherOrg,
      actorUserId: `other-buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: `other-req-${suffix}`,
      policy,
    });
    await executionService.startReview(otherReq.id, `admin-${suffix}`);
    await executionService.decide({
      requestId: otherReq.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Approve for cross-tenant check",
      policy,
    });
    const otherAuth = await executionService.authorizePayment({
      organizationId: otherOrg,
      requestId: otherReq.id,
      actorUserId: `other-buyer-${suffix}`,
      idempotencyKey: `other-pay-auth-${suffix}`,
    });
    assert.ok(otherAuth.providerOrder?.id);
    const otherSig = createHmac("sha256", keySecret).update(`${otherAuth.providerOrder.id}|pay_verified_${suffix}`).digest("hex");

    await assert.rejects(
      () => executionService.confirmPaymentAndExecute({
        organizationId: otherOrg,
        requestId: otherReq.id,
        actorUserId: `other-buyer-${suffix}`,
        payment: {
          paymentId: `pay_verified_${suffix}`,
          signature: otherSig,
        },
      }),
      (err: unknown) => err instanceof PlanChangeExecutionError && err.statusCode === 409
    );

    // =========================================================================
    // STEP 7: Downgrade from BUSINESS to BASIC -> SCHEDULED for period end
    // =========================================================================
    const downReq = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: basicCode,
      interval: "MONTH",
      idempotencyKey: `downgrade-req-${suffix}`,
      policy,
    });
    assert.equal(downReq.status, "REQUESTED");

    await executionService.startReview(downReq.id, `admin-${suffix}`);
    const downApproval = await executionService.decide({
      requestId: downReq.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Buyer requested cost reduction at end of current paid billing cycle",
      policy,
    });
    assert.equal(downApproval.status, "APPROVED");
    assert.equal(downApproval.lifecycleStatus, "SCHEDULED");
    assert.equal(downApproval.isDowngrade, true);
    assert.equal(downApproval.entitlementChanged, false);

    // Crucial check: Entitlements remain BUSINESS during scheduled period!
    const midPeriodSub = await pool.query<{ planPriceId: string; planId: string }>(
      `SELECT os."planPriceId", o."planId"
       FROM organization_subscriptions os
       JOIN organizations o ON o.id = os."organizationId"
       WHERE os.id = $1`,
      [subscription]
    );
    assert.equal(midPeriodSub.rows[0]?.planPriceId, actualBizPrice);
    assert.equal(midPeriodSub.rows[0]?.planId, actualBizPlan);

    // Calling executeScheduledDowngrades BEFORE periodEnd changes nothing
    const earlyBatch = await executionService.executeScheduledDowngrades(now);
    assert.equal(earlyBatch.executed, 0);

    // Calling executeScheduledDowngrades AFTER periodEnd executes the downgrade (taking into account preserved mid-period time: 30 + 25 days)
    const futureDate = new Date(now.getTime() + 60 * 86_400_000);
    const matureBatch = await executionService.executeScheduledDowngrades(futureDate);
    assert.equal(matureBatch.executed, 1);
    assert.equal(providerPlanId, basicRazorpayId);

    // DB state after downgrade: subscription and org are back to BASIC
    const postDowngradeSub = await pool.query<{ planPriceId: string; planId: string }>(
      `SELECT os."planPriceId", o."planId"
       FROM organization_subscriptions os
       JOIN organizations o ON o.id = os."organizationId"
       WHERE os.id = $1`,
      [subscription]
    );
    assert.equal(postDowngradeSub.rows[0]?.planPriceId, actualBasicPrice);
    assert.equal(postDowngradeSub.rows[0]?.planId, actualBasicPlan);

    // =========================================================================
    // STEP 8: Rejection and Cancellation flows
    // =========================================================================
    // Create request and test rejection
    const rejectReq = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: enterpriseCode,
      interval: "MONTH",
      idempotencyKey: `reject-req-${suffix}`,
      policy,
    });
    const rejected = await executionService.decide({
      requestId: rejectReq.id,
      actorUserId: `admin-${suffix}`,
      decision: "REJECTED",
      reason: "Enterprise custom contract terms required before enterprise activation",
      policy,
    });
    assert.equal(rejected.status, "REJECTED");

    // Create request and test buyer cancellation / withdrawal
    const cancelReq = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: businessCode,
      interval: "MONTH",
      idempotencyKey: `cancel-req-${suffix}`,
      policy,
    });
    const cancelled = await executionService.cancel({
      organizationId: org,
      requestId: cancelReq.id,
      actorUserId: `buyer-${suffix}`,
      reason: "Buyer changed mind",
    });
    assert.equal(cancelled.status, "WITHDRAWN");

    // Regression: only one concurrent confirmation can own provider dispatch.
    const raceReq = await requestService.request({
      organizationId: org,
      actorUserId: `buyer-${suffix}`,
      planCode: enterpriseCode,
      interval: "MONTH",
      idempotencyKey: `upgrade-race-${suffix}`,
      policy,
    });
    await executionService.startReview(raceReq.id, `admin-${suffix}`);
    await executionService.decide({
      requestId: raceReq.id,
      actorUserId: `admin-${suffix}`,
      decision: "APPROVED",
      reason: "Approve concurrent confirmation regression fixture",
      policy,
    });
    const raceAuth = await executionService.authorizePayment({
      organizationId: org,
      requestId: raceReq.id,
      actorUserId: `buyer-${suffix}`,
      idempotencyKey: `payment-race-${suffix}`,
    });
    assert.ok(raceAuth.providerOrder?.id);
    mockPayments[`pay_race_${suffix}`].order_id = raceAuth.providerOrder.id;
    const raceSignature = createHmac("sha256", keySecret)
      .update(`${raceAuth.providerOrder.id}|pay_race_${suffix}`)
      .digest("hex");

    let releaseProviderMutation!: () => void;
    providerUpdateGate = new Promise<void>((resolve) => { releaseProviderMutation = resolve; });
    const providerStarted = new Promise<void>((resolve) => { providerUpdateStarted = resolve; });
    const initialMutationCount = providerMutationCount;
    const confirmationInput = {
      organizationId: org,
      requestId: raceReq.id,
      actorUserId: `buyer-${suffix}`,
      payment: { paymentId: `pay_race_${suffix}`, signature: raceSignature },
    };
    const firstConfirmation = executionService.confirmPaymentAndExecute(confirmationInput)
      .then((value) => ({ status: "fulfilled" as const, value }), (reason: unknown) => ({ status: "rejected" as const, reason }));
    await providerStarted;
    const secondConfirmation = executionService.confirmPaymentAndExecute(confirmationInput)
      .then((value) => ({ status: "fulfilled" as const, value }), (reason: unknown) => ({ status: "rejected" as const, reason }));
    const secondResult = await secondConfirmation;
    const mutationsBeforeRelease = providerMutationCount - initialMutationCount;

    assert.equal(secondResult.status, "rejected", "a second confirmation must not take over a live checkout lease");
    await assert.rejects(() => executionService.cancel({
      organizationId: org, requestId: raceReq.id, actorUserId: `buyer-${suffix}`, reason: "concurrent withdrawal test",
    }), (error: unknown) => error instanceof PlanChangeExecutionError && error.statusCode === 409);
    const duringLiveLease = await pool.query<{ status: string }>(`SELECT status FROM subscription_plan_change_requests WHERE id=$1`, [raceReq.id]);
    assert.equal(duringLiveLease.rows[0]?.status, "PROVIDER_UPDATE_PENDING", "withdrawal must not invalidate a live provider mutation owner");
    // Expire the first confirmation lease to model a process stall while its
    // provider request remains in flight, then let the real recovery worker
    // take ownership. It must observe the durable dispatch marker and hold
    // rather than sending a duplicate provider update.
    await pool.query(
      `UPDATE plan_change_payment_operations
       SET "leaseExpiresAt" = clock_timestamp() - interval '1 second'
       WHERE "planChangeRequestId" = $1`,
      [raceReq.id],
    );
    const recoveryWorker = new PlanChangeReconciliationWorker(mockProvider as any, keySecret);
    const takeoverResult = await recoveryWorker.runOnce(10);
    assert.ok(takeoverResult.processed >= 1, "reconciliation worker should claim recoverable operations in the disposable database");
    assert.equal(providerMutationCount - initialMutationCount, 1, "worker takeover must not duplicate an in-flight mutation");
    await assert.rejects(() => executionService.cancel({
      organizationId: org, requestId: raceReq.id, actorUserId: `buyer-${suffix}`, reason: "dispatched outcome withdrawal test",
    }), (error: unknown) => error instanceof PlanChangeExecutionError && error.statusCode === 409);

    releaseProviderMutation();
    providerUpdateGate = null;
    const firstResult = await firstConfirmation;

    assert.equal(mutationsBeforeRelease, 1, "only the lease owner may dispatch while the provider call is in flight");
    assert.equal(providerMutationCount - initialMutationCount, 1, "concurrent confirmation must not duplicate provider mutation");
    assert.equal(firstResult.status, "rejected", "stale owner must fail after the recovery worker takes its lease");
    const raceRows = await pool.query<{ status: string; paymentId: string | null; leaseToken: string | null; mutationDispatchedAt: Date | null }>(
      `SELECT op.status, op."paymentId", op."leaseToken", op."mutationDispatchedAt"
       FROM plan_change_payment_operations op WHERE op."planChangeRequestId" = $1`,
      [raceReq.id],
    );
    assert.equal(raceRows.rows[0]?.status, "RECONCILIATION_REQUIRED");
    assert.equal(raceRows.rows[0]?.paymentId, `pay_race_${suffix}`);
    assert.equal(raceRows.rows[0]?.leaseToken, null);
    assert.ok(raceRows.rows[0]?.mutationDispatchedAt, "target operation must retain its durable provider dispatch intent after takeover");
    const stalePaymentCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM payment_transactions WHERE "razorpayPaymentId" = $1`,
      [`pay_race_${suffix}`],
    );
    assert.equal(stalePaymentCount.rows[0]?.count, "0", "stale owner must not record a payment or activate entitlements");
    const staleSubscription = await pool.query<{ planPriceId: string; planId: string }>(
      `SELECT subscription."planPriceId", organization."planId"
       FROM organization_subscriptions subscription
       JOIN organizations organization ON organization.id = subscription."organizationId"
       WHERE subscription.id = $1`,
      [subscription],
    );
    assert.equal(staleSubscription.rows[0]?.planPriceId, actualBasicPrice);
    assert.equal(staleSubscription.rows[0]?.planId, actualBasicPlan);

    // A fresh worker verifies the provider's now-authoritative destination
    // snapshot and completes the same payment without another mutation.
    const recovered = await recoveryWorker.runOnce(10);
    assert.equal(recovered.succeeded, 1);
    assert.equal(providerMutationCount - initialMutationCount, 1);
    const raceCompleted = await pool.query<{ status: string; paymentId: string | null; leaseToken: string | null }>(
      `SELECT op.status, op."paymentId", op."leaseToken"
       FROM plan_change_payment_operations op WHERE op."planChangeRequestId" = $1`,
      [raceReq.id],
    );
    assert.equal(raceCompleted.rows[0]?.status, "COMPLETED");
    assert.equal(raceCompleted.rows[0]?.paymentId, `pay_race_${suffix}`);
    assert.equal(raceCompleted.rows[0]?.leaseToken, null);
    const racePaymentCount = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM payment_transactions WHERE "razorpayPaymentId" = $1`,
      [`pay_race_${suffix}`],
    );
    assert.equal(racePaymentCount.rows[0]?.count, "1", "recovery must record the captured payment once");
    const completedReplay = await executionService.confirmPaymentAndExecute(confirmationInput);
    assert.equal(completedReplay.replayed, true);
    assert.equal(providerMutationCount - initialMutationCount, 1, "completed replay must not mutate provider again");
    providerUpdateStarted = undefined;
    providerUpdateGate = null;

  } finally {
    // Cleanup
  }
});

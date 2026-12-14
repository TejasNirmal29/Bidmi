import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { shutdownDb } from "@/lib/prisma.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { PlanChangeRequestError, PlanChangeRequestService } from "../services/plan-change-request.mts";
import { PlanChangeReviewError, PlanChangeReviewService } from "../services/plan-change-review.mts";
import { PlatformBillingRepository } from "../platform/platform-billing.repository.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => { await pool?.end(); if (databaseUrl) await shutdownDb(); });

test("approved-price plan-change requests persist idempotently without changing subscription or organization entitlement", {
  skip: !pool && "Requires the disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();
  const org = randomUUID();
  const rejectionOrg = randomUUID();
  const sourcePlan = randomUUID();
  const targetPlan = randomUUID();
  const sourcePrice = randomUUID();
  const targetPrice = randomUUID();
  const customer = randomUUID();
  const subscription = randomUUID();
  const rejectionSubscription = randomUUID();
  const paymentOperationId = randomUUID();
  const rejectionCustomer = randomUUID();
  const providerPlanId = `plan_${suffix}`;
  const sourceProviderPlanId = `plan_source_${suffix}`;
  const sourceCode = `SOURCE_${suffix.slice(0, 12).toUpperCase()}`;
  const targetCode = `REQUEST_${suffix.slice(0, 12).toUpperCase()}`;
  const requestService = new PlanChangeRequestService();
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    prices: [
      ...APPROVED_TEST_COMMERCIAL_POLICY.prices.map((price) => ({ ...price, planCode: targetCode, razorpayPlanId: providerPlanId })),
      { ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: sourceCode, amountMinor: 100, razorpayPlanId: sourceProviderPlanId },
    ],
  };
  try {
    const effectiveFrom = new Date(now.getTime() - 86_400_000);
    await pool.query(`INSERT INTO plans (id,code,name,"isActive","isInternal","updatedAt") VALUES ($1,$2,'Current fixture plan',true,false,$3),($4,$5,'Target fixture plan',true,false,$3)`,
      [sourcePlan, sourceCode, now, targetPlan, targetCode]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEnforced","updatedAt") VALUES ($1,'Change request fixture',$2,$3,true,$4)`,
      [org, `change-request-${suffix}`, sourcePlan, now]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [customer, org, now]);
    await pool.query(`INSERT INTO plan_prices (id,"planId",interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","updatedAt") VALUES ($1,$2,'MONTH','INR',100,true,$3,$4,$4),($5,$6,'MONTH','INR',100,true,$7,$4,$4)`,
      [sourcePrice, sourcePlan, sourceProviderPlanId, effectiveFrom, targetPrice, targetPlan, providerPlanId]);
    await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"currentPeriodStart","currentPeriodEnd","updatedAt") VALUES ($1,$2,$3,$4,$5,'ACTIVE',1,$6::timestamptz - interval '1 day',$6::timestamptz + interval '30 days',$6)`,
      [subscription, org, customer, sourcePrice, `active-${suffix}`, now]);
    await pool.query(`INSERT INTO organizations (id,name,slug,"planId","billingEnforced","updatedAt") VALUES ($1,'Change rejection fixture',$2,$3,true,$4)`,
      [rejectionOrg, `change-rejection-${suffix}`, sourcePlan, now]);
    await pool.query(`INSERT INTO billing_customers (id,"organizationId","updatedAt") VALUES ($1,$2,$3)`, [rejectionCustomer, rejectionOrg, now]);
    await pool.query(`INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","idempotencyKey",status,version,"currentPeriodStart","currentPeriodEnd","updatedAt") VALUES ($1,$2,$3,$4,$5,'ACTIVE',1,$6::timestamptz - interval '1 day',$6::timestamptz + interval '30 days',$6)`,
      [rejectionSubscription, rejectionOrg, rejectionCustomer, sourcePrice, `active-rejection-${suffix}`, now]);

    const input = { organizationId: org, actorUserId: `synthetic-admin-${suffix}`, planCode: targetCode, interval: "MONTH" as const, idempotencyKey: `plan-change-${suffix}`, policy };
    await assert.rejects(() => requestService.request({ ...input, planCode: sourceCode, idempotencyKey: `noop-${suffix}` }),
      (error: unknown) => error instanceof PlanChangeRequestError && error.statusCode === 409 && error.message.includes("already has this plan and billing interval"));
    const [first, concurrentReplay] = await Promise.all([requestService.request(input), requestService.request(input)]);
    assert.equal(first.status, "REQUESTED");
    assert.equal(concurrentReplay.id, first.id);
    assert.equal([first.replayed, concurrentReplay.replayed].filter(Boolean).length, 1);
    await pool.query(`INSERT INTO plan_change_payment_operations
      (id,"organizationId","planChangeRequestId","subscriptionId","planPriceId","amountMinor",currency,"idempotencyKey",status,"expiresAt","attemptCount","nextAttemptAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5,100,'INR',$6,'AUTHORIZATION_PENDING',$7,3,$8,$9)`,
    [paymentOperationId, org, first.id, subscription, targetPrice, `operation-${suffix}`, new Date(now.getTime() + 60_000), new Date(now.getTime() + 30_000), now]);
    const pendingWithOperation = await requestService.getPending(org);
    assert.equal(pendingWithOperation?.id, first.id);
    assert.deepEqual(pendingWithOperation?.paymentOperation, {
      status: "AUTHORIZATION_PENDING",
      authorizationAvailable: true,
    });
    assert.deepEqual((await requestService.getLatest(org))?.paymentOperation, pendingWithOperation?.paymentOperation);
    assert.equal(await requestService.getPending(rejectionOrg), null, "another tenant cannot read this request or operation status");
    await pool.query(`UPDATE plan_change_payment_operations SET status='RECONCILIATION_REQUIRED' WHERE id=$1 AND "organizationId"=$2`, [paymentOperationId, org]);
    assert.deepEqual((await requestService.getPending(org))?.paymentOperation, {
      status: "RECONCILIATION_REQUIRED",
      authorizationAvailable: false,
    }, "a reconciliation state cannot be mistaken for a retryable payment authorization");
    await pool.query(`DELETE FROM plan_change_payment_operations WHERE id=$1 AND "organizationId"=$2`, [paymentOperationId, org]);
    await assert.rejects(() => requestService.request({ ...input, idempotencyKey: `different-${suffix}` }),
      (error: unknown) => error instanceof PlanChangeRequestError && error.statusCode === 409);

    const state = await pool.query<{ status: string; organizationPlanId: string; priceId: string; requestCount: string }>(`
      SELECT subscription.status,organization."planId" AS "organizationPlanId",subscription."planPriceId" AS "priceId",
        (SELECT count(*)::text FROM subscription_plan_change_requests WHERE "organizationId"=$1) AS "requestCount"
      FROM organization_subscriptions subscription JOIN organizations organization ON organization.id=subscription."organizationId"
      WHERE subscription.id=$2 AND organization.id=$1
    `, [org, subscription]);
    assert.deepEqual(state.rows[0], { status: "ACTIVE", organizationPlanId: sourcePlan, priceId: sourcePrice, requestCount: "1" });
    assert.equal(await requestService.getPending(randomUUID()), null);
    const mismatchedPolicy = {
      ...policy,
      prices: policy.prices.map((item) => ({ ...item, amountMinor: item.amountMinor + 1 })),
    };
    await assert.rejects(() => requestService.request({ ...input, idempotencyKey: `mismatch-${suffix}`, policy: mismatchedPolicy }),
      (error: unknown) => error instanceof PlanChangeRequestError && error.statusCode === 409);
    assert.equal((await pool.query(`SELECT count(*)::int AS count FROM subscription_plan_change_requests WHERE "organizationId"=$1`, [org])).rows[0]?.count, 1);
    assert.deepEqual(await requestService.withdraw(org, first.id), { id: first.id, withdrawn: true, replayed: false });
    assert.deepEqual(await requestService.withdraw(org, first.id), { id: first.id, withdrawn: true, replayed: true });
    assert.equal(await requestService.getPending(org), null);
    const replacement = await requestService.request({ ...input, idempotencyKey: `replacement-${suffix}` });
    assert.equal(replacement.status, "REQUESTED");
    assert.equal((await requestService.getPending(org))?.id, replacement.id);
    assert.equal((await pool.query(`SELECT count(*)::int AS count FROM subscription_plan_change_requests WHERE "organizationId"=$1`, [org])).rows[0]?.count, 2);
    const reviewService = new PlanChangeReviewService();
    const reviewEvidence = await pool.query(`SELECT request.status,subscription.status::text AS "subscriptionStatus",
      subscription."cancelAtPeriodEnd",subscription."planPriceId" AS "currentPriceId",request."fromPlanPriceId",
      to_plan.code AS "toPlanCode",to_price.interval::text AS "toInterval",to_price.currency,to_price."amountMinor",to_price."razorpayPlanId",
      to_price."isApproved" AS "destinationApproved",to_price."effectiveFrom",to_price."effectiveUntil",to_plan."isActive" AS "destinationActive"
      FROM subscription_plan_change_requests request JOIN organization_subscriptions subscription ON subscription.id=request."subscriptionId"
      JOIN plan_prices to_price ON to_price.id=request."toPlanPriceId" JOIN plans to_plan ON to_plan.id=to_price."planId" WHERE request.id=$1`, [replacement.id]);
    const evidence = reviewEvidence.rows[0];
    assert.ok(evidence, "review fixture must persist before policy review");
    assert.equal(evidence.status, "REQUESTED");
    assert.equal(evidence.subscriptionStatus, "ACTIVE");
    assert.equal(evidence.cancelAtPeriodEnd, false);
    assert.equal(evidence.currentPriceId, evidence.fromPlanPriceId);
    assert.equal(evidence.toPlanCode, targetCode);
    assert.equal(evidence.toInterval, "MONTH");
    assert.equal(evidence.currency, "INR");
    assert.equal(evidence.amountMinor, 100);
    assert.equal(evidence.razorpayPlanId, providerPlanId);
    assert.equal(evidence.destinationApproved, true);
    assert.equal(evidence.destinationActive, true);
    assert.ok(evidence.effectiveFrom && new Date(evidence.effectiveFrom).getTime() <= Date.now());
    assert.ok(!evidence.effectiveUntil || new Date(evidence.effectiveUntil).getTime() > Date.now());
    const approved = await reviewService.decide({ requestId: replacement.id, actorUserId: `platform-reviewer-${suffix}`, decision: "APPROVED", reason: "Approved target policy and effective price reviewed", policy });
    assert.equal(approved.status, "APPROVED");
    assert.equal(approved.providerUpdated, false);
    assert.equal(approved.entitlementChanged, false);
    assert.equal((await reviewService.decide({ requestId: replacement.id, actorUserId: `platform-reviewer-${suffix}`, decision: "APPROVED", reason: "Approved target policy and effective price reviewed", policy })).replayed, true);
    assert.equal((await requestService.getPending(org))?.status, "APPROVED");
    await assert.rejects(() => requestService.request({ ...input, idempotencyKey: `after-approval-${suffix}` }),
      (error: unknown) => error instanceof PlanChangeRequestError && error.statusCode === 409);

    const rejectionInput = { ...input, organizationId: rejectionOrg, actorUserId: `synthetic-admin-reject-${suffix}`, idempotencyKey: `reject-${suffix}` };
    const rejectedRequest = await requestService.request(rejectionInput);
    const rejected = await reviewService.decide({ requestId: rejectedRequest.id, actorUserId: `platform-reviewer-${suffix}`, decision: "REJECTED", reason: "Rejected by reviewer after policy review", policy });
    assert.equal(rejected.status, "REJECTED");
    assert.equal((await reviewService.decide({ requestId: rejectedRequest.id, actorUserId: `platform-reviewer-${suffix}`, decision: "REJECTED", reason: "Rejected by reviewer after policy review", policy })).replayed, true);
    await assert.rejects(() => reviewService.decide({ requestId: rejectedRequest.id, actorUserId: `platform-reviewer-${suffix}`, decision: "APPROVED", reason: "Attempt incompatible second decision", policy }),
      (error: unknown) => error instanceof PlanChangeReviewError && error.statusCode === 409);
    const afterReview = await pool.query<{ activeSubscriptions: string; planId: string; priceId: string; auditCount: string }>(`
      SELECT (SELECT status::text FROM organization_subscriptions WHERE id=$2) AS "activeSubscriptions",
        organization."planId",subscription."planPriceId" AS "priceId",
        (SELECT count(*)::text FROM billing_audit_logs WHERE "organizationId"=ANY($3::text[]) AND "entityType"='SubscriptionPlanChangeRequest') AS "auditCount"
      FROM organization_subscriptions subscription JOIN organizations organization ON organization.id=subscription."organizationId"
      WHERE subscription.id=$2 AND organization.id=$1
    `, [org, subscription, [org, rejectionOrg]]);
    assert.equal(afterReview.rows[0]?.activeSubscriptions, "ACTIVE");
    assert.equal(afterReview.rows[0]?.planId, sourcePlan);
    assert.equal(afterReview.rows[0]?.priceId, sourcePrice);
    assert.equal(afterReview.rows[0]?.auditCount, "2");
    assert.equal((await pool.query(`SELECT status FROM organization_subscriptions WHERE id=$1`, [rejectionSubscription])).rows[0]?.status, "ACTIVE");
    const reviewQueue = await new PlatformBillingRepository(pool).listPlanChangeRequests({ limit: 20, offset: 0 });
    const listed = reviewQueue.items.filter((item: { id: string }) => [replacement.id, rejectedRequest.id].includes(item.id));
    assert.equal(reviewQueue.total >= 2, true);
    assert.deepEqual(listed.map((item: { id: string; status: string; toAmountMinor: number; toCurrency: string }) => [item.id, item.status, item.toAmountMinor, item.toCurrency]).sort(), [
      [replacement.id, "APPROVED", 100, "INR"],
      [rejectedRequest.id, "REJECTED", 100, "INR"],
    ].sort());
  } finally {
    await pool.query(`DELETE FROM plan_change_payment_operations WHERE id=$1 AND "organizationId"=$2`, [paymentOperationId, org]);
    await pool.query(`DELETE FROM billing_audit_logs WHERE "organizationId"=ANY($1::text[])`, [[org, rejectionOrg]]);
    await pool.query(`DELETE FROM subscription_plan_change_requests WHERE "organizationId"=ANY($1::text[])`, [[org, rejectionOrg]]);
    await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [subscription, org]);
    await pool.query(`DELETE FROM organization_subscriptions WHERE id=$1 AND "organizationId"=$2`, [rejectionSubscription, rejectionOrg]);
    await pool.query(`DELETE FROM billing_customers WHERE id=$1 AND "organizationId"=$2`, [customer, org]);
    await pool.query(`DELETE FROM billing_customers WHERE id=$1 AND "organizationId"=$2`, [rejectionCustomer, rejectionOrg]);
    await pool.query(`DELETE FROM organizations WHERE id=ANY($1::text[])`, [[org, rejectionOrg]]);
    await pool.query(`DELETE FROM plan_prices WHERE id=ANY($1::text[])`, [[sourcePrice, targetPrice]]);
    await pool.query(`DELETE FROM plans WHERE id=ANY($1::text[])`, [[sourcePlan, targetPlan]]);
  }
});

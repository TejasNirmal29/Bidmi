import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { Pool } from "pg";
import { prismaUnscoped as prisma, shutdownDb } from "@/lib/prisma.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { iravyaProcurementService } from "./service.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { IravyaProcurementTier, IravyaSubscriptionStatus } from "@prisma/client";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.fixture.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 4 }) : undefined;
after(async () => {
  await pool?.end();
  if (databaseUrl) await shutdownDb();
});

test("Procurement RFQ creation and submission enforces plan entitlements, trial boundaries, quotas, and cross-tenant isolation", {
  skip: !pool && "Requires disposable migrated billing database",
}, async () => {
  assert.ok(pool);
  const db = pool;
  process.env.BILLING_ENTITLEMENT_BRIDGE_ENABLED = "true";
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "true";
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify({
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    trial: {
      approved: true,
      decisionRef: "TEST_TRIAL_POLICY_REF",
      enabled: true,
      durationDays: 30,
      perOrganizationLimit: 1,
      paymentMethodRequired: false,
      postExpiryBehavior: "SUSPEND",
    },
    trialCatalog: {
      approved: true,
      decisionRef: "TEST_TRIAL_CATALOG_REF",
      enabled: true,
      code: "BASIC",
      version: 1,
      planCode: "BASIC",
      decoupledFromPaidPricing: true,
      decouplingDecisionRef: "TEST_DECOUPLING_REF",
    },
  });
  const suffix = randomUUID().replaceAll("-", "");
  const now = new Date();

  // 1. Seed Shared Industry Catalog for testing
  const catalogId = randomUUID();
  const categoryId = randomUUID();
  const itemId = randomUUID();
  const industryName = `Hospitality_${suffix}`;
  const categoryName = `Linens_${suffix}`;
  const itemName = `Bed Sheet_${suffix}`;

  await db.query(
    `INSERT INTO iravya_industry_catalogs (id, name, "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, true, $3, $3)`,
    [catalogId, industryName, now]
  );
  await db.query(
    `INSERT INTO iravya_procurement_categories (id, "catalogId", name, "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, true, $4, $4)`,
    [categoryId, catalogId, categoryName, now]
  );
  await db.query(
    `INSERT INTO iravya_procurement_items (id, "categoryId", name, "isActive", "createdAt", "updatedAt")
     VALUES ($1, $2, $3, true, $4, $4)`,
    [itemId, categoryId, itemName, now]
  );

  // Helper to create an organization with Core subscription and user actor
  async function setupTenant(input: {
    planCode: string;
    subscriptionStatus: "ACTIVE" | "TRIALING" | "PAST_DUE" | "EXPIRED" | "CANCELLED";
    paymentStatus?: "captured" | "failed" | "none";
    paymentAmountMinor?: number;
    priceAmountMinor?: number;
    periodEndOffsetDays?: number;
    isTrial?: boolean;
    isLegacy?: boolean;
    legacyTier?: "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND" | "TRIAL";
  }) {
    const orgId = randomUUID();
    const userId = randomUUID();
    const planId = randomUUID();
    const priceId = randomUUID();
    const customerId = randomUUID();
    const subId = randomUUID();
    const paymentId = randomUUID();
    const priceMinor = input.priceAmountMinor ?? 100_000;
    const paymentMinor = input.paymentAmountMinor ?? priceMinor;
    const offset = input.periodEndOffsetDays ?? 30;

    let periodStart: Date;
    let periodEnd: Date;
    if (input.isTrial) {
      periodStart = new Date(now.getTime() - 2 * 86_400_000);
      periodEnd = new Date(periodStart.getTime() + 30 * 86_400_000);
    } else if (input.periodEndOffsetDays !== undefined) {
      periodEnd = new Date(now.getTime() + input.periodEndOffsetDays * 86_400_000);
      periodStart = new Date(periodEnd.getTime() - 30 * 86_400_000);
    } else {
      periodStart = new Date(now.getTime() - 2 * 86_400_000);
      periodEnd = new Date(now.getTime() + offset * 86_400_000);
    }

    // Organization & user
    await db.query(
      `INSERT INTO plans (id, code, name, "updatedAt")
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO NOTHING`,
      [planId, input.planCode, `${input.planCode} Plan`, now]
    );
    const actualPlanId = (await db.query<{ id: string }>(`SELECT id FROM plans WHERE code = $1`, [input.planCode])).rows[0]!.id;

    await db.query(
      `INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
       VALUES ($1, $2, $3, $4, true, $5)`,
      [orgId, `Org ${input.planCode} ${suffix}`, `org-${randomUUID().slice(0, 8)}`, actualPlanId, now]
    );

    await db.query(
      `INSERT INTO users (id, email, name, "passwordHash", role, "organizationId", "buyerPermission", "updatedAt")
       VALUES ($1, $2, 'Test Buyer', 'dummy-hash', 'BUYER', $3, 'PROCUREMENT_ADMIN', $4)`,
      [userId, `buyer-${randomUUID().slice(0, 8)}@example.invalid`, orgId, now]
    );

    const actor: JWTPayload = {
      sub: userId,
      email: `buyer-${randomUUID().slice(0, 8)}@example.invalid`,
      name: "Test Buyer",
      role: "BUYER",
      actorType: "BUYER",
      organizationId: orgId,
      buyerPermission: "PROCUREMENT_ADMIN",
      tokenVersion: 1,
      isSystemAdmin: false,
      sessionId: randomUUID(),
      planCode: input.planCode,
      features: null,
      billingEnforced: true,
      hasBillingAccess: true,
      organizationStatus: "ACTIVE",
    };

    if (input.isLegacy) {
      // Legacy procurement subscription
      await db.query(
        `INSERT INTO iravya_procurement_subscriptions
           (id, "organizationId", status, tier, "monthlyRequestLimit", "catalogIndustries", "defaultIndustry", "startsAt", "endsAt", "updatedAt")
         VALUES
           ($1, $2, 'ACTIVE', $3, 50, $4, $5, $6, $7, $8)`,
        [subId, orgId, input.legacyTier ?? "PLATINUM", [industryName], industryName, periodStart, periodEnd, now]
      );
      return { orgId, userId, actor };
    }

    // Core billing setup
    await db.query(
      `INSERT INTO billing_customers (id, "organizationId", "updatedAt")
       VALUES ($1, $2, $3)`,
      [customerId, orgId, now]
    );

    // Plan procurement entitlements
    const tierMap: Record<string, string> = { BASIC: "SILVER", BUSINESS: "GOLD", ENTERPRISE: "DIAMOND" };
    const limitMap: Record<string, number> = { BASIC: 15, BUSINESS: 25, ENTERPRISE: 50 };
    await db.query(
      `INSERT INTO plan_procurement_entitlements
         (id, "planId", enabled, tier, "monthlyRequestLimit", "catalogIndustries", "allowVendorNameVisibility", "createdAt", "updatedAt")
       VALUES
         (gen_random_uuid()::text, $1, true, $2::"IravyaProcurementTier", $3, $4, false, $5, $5)
       ON CONFLICT ("planId") DO UPDATE
       SET enabled = true, tier = EXCLUDED.tier, "monthlyRequestLimit" = EXCLUDED."monthlyRequestLimit", "catalogIndustries" = EXCLUDED."catalogIndustries"`,
      [actualPlanId, tierMap[input.planCode] ?? "SILVER", limitMap[input.planCode] ?? 15, [industryName], now]
    );

    // Plan price setup
    const priceRow = await db.query<{ id: string; amountMinor: number }>(
      `INSERT INTO plan_prices (id, "planId", interval, currency, "amountMinor", "isApproved", "razorpayPlanId", "effectiveFrom", version, "updatedAt")
       VALUES ($1, $2, 'MONTH', 'INR', $3, true, $4, $5,
         (SELECT COALESCE(MAX(version), 0) + 1 FROM plan_prices WHERE "planId"=$2 AND interval='MONTH'), $5)
       RETURNING id, "amountMinor"`,
      [priceId, actualPlanId, priceMinor, `rzp_plan_${randomUUID().slice(0, 8)}`, periodStart]
    );

    // Keep each fixture bound to the exact price row it created. LIMIT 1 was
    // nondeterministic when the disposable suite database contained catalog
    // rows inserted by earlier tests, producing a mismatched payment amount.
    const actualPriceId = priceRow.rows[0]!.id;
    const actualPriceAmount = priceRow.rows[0]!.amountMinor;

    let trialEntryId: string | null = null;
    if (input.isTrial) {
      trialEntryId = randomUUID();
      await db.query(
        `INSERT INTO trial_catalog_entries
           (id, code, version, "planId", "durationDays", "monthlyRequestLimit", "perOrganizationLimit", "paymentMethodRequired",
            "postExpiryBehavior", "policyVersion", "trialDecisionRef", "entitlementDecisionRef",
            "catalogDecisionRef", "decouplingDecisionRef", "effectiveFrom", enabled)
         VALUES
           ($1, $2, 1, $3, 30, 5, 1, false, 'SUSPEND', '1.0', 'REF_TRIAL', 'REF_ENT', 'REF_CAT', 'REF_DEC', $4::timestamptz, true)
         ON CONFLICT (code, version) DO NOTHING
         RETURNING id`,
        [trialEntryId, input.planCode, actualPlanId, periodStart]
      );
      const res = await db.query<{ id: string }>(`SELECT id FROM trial_catalog_entries WHERE code = $1 AND version = 1`, [input.planCode]);
      trialEntryId = res.rows[0]?.id ?? trialEntryId;
    }

    const rzpSubId = input.isTrial ? null : `sub_${randomUUID().slice(0, 8)}`;
    await db.query(
      `INSERT INTO organization_subscriptions
         (id, "organizationId", "billingCustomerId", "planPriceId", "trialCatalogEntryId", "idempotencyKey", status,
          "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "trialEndsAt", version, "updatedAt")
       VALUES
         ($1, $2, $3, $4, $5, $6, $7::"BillingSubscriptionStatus", $8, $9, $10, $11, 1, $12)`,
      [
        subId, orgId, customerId, input.isTrial ? null : actualPriceId, trialEntryId, `idemp-${randomUUID().slice(0, 8)}`, input.subscriptionStatus,
        rzpSubId, periodStart, periodEnd, input.isTrial ? periodEnd : null,
        now,
      ]
    );

    if (input.paymentStatus && input.paymentStatus !== "none") {
      const dbPaymentStatus = input.paymentStatus === "captured" ? "SUCCEEDED" : "FAILED";
      const payAmount = input.paymentAmountMinor !== undefined ? input.paymentAmountMinor : actualPriceAmount;
      await db.query(
        `INSERT INTO payment_transactions
           (id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId", "amountMinor", currency, status, "createdAt", "updatedAt")
         VALUES
           ($1, $2, $3, $4, $5, $6, 'INR', $7::"BillingPaymentStatus", $8, $8)`,
        [paymentId, orgId, subId, `pay-idemp-${randomUUID().slice(0, 8)}`, `pay_${randomUUID().slice(0, 8)}`, payAmount, dbPaymentStatus, periodStart]
      );
    }

    return { orgId, userId, actor, priceId: actualPriceId };
  }

  const validRfqDto = {
    title: "Quarterly Linen Supply",
    industry: industryName,
    deliveryLocation: "Bidmi Staging HQ, Bangalore, 560001",
    urgency: "MEDIUM" as const,
    items: [
      {
        category: categoryName,
        itemName: itemName,
        quantity: 100,
        unit: "Nos",
      },
    ],
    attachments: [],
  };

  const createRfq = (dto: typeof validRfqDto & { title?: string; submit?: boolean }, actor: JWTPayload) =>
    runWithOrganization(actor.organizationId!, () => iravyaProcurementService.create(dto as any, actor));

  const submitRfq = (id: string, actor: JWTPayload) =>
    runWithOrganization(actor.organizationId!, () => iravyaProcurementService.submit(id, actor));

  const getRfq = (id: string, orgId: string) =>
    runWithOrganization(orgId, () => iravyaProcurementService.get(id, orgId));

  const getSubSummary = (orgId: string) =>
    runWithOrganization(orgId, () => iravyaProcurementService.getSubscriptionSummary(orgId));

  // ===========================================================================
  // TEST 1: BASIC Plan -> SILVER Entitlement (15 Requests Quota)
  // ===========================================================================
  const basicTenant = await setupTenant({
    planCode: "BASIC",
    subscriptionStatus: "ACTIVE",
    paymentStatus: "captured",
  });
  const basicSub = await getSubSummary(basicTenant.orgId);
  assert.equal(basicSub.tier, IravyaProcurementTier.SILVER);
  assert.equal(basicSub.monthlyRequestLimit, 15);

  const basicRfq = await createRfq(validRfqDto, basicTenant.actor);
  assert.ok(basicRfq.id);
  assert.equal(basicRfq.status, "DRAFT");

  const submittedBasic = await submitRfq(basicRfq.id, basicTenant.actor);
  assert.equal(submittedBasic.status, "PENDING_APPROVAL");
  assert.ok(submittedBasic.submittedAt);

  // ===========================================================================
  // TEST 2: BUSINESS Plan -> GOLD Entitlement (25 Requests Quota)
  // ===========================================================================
  const bizTenant = await setupTenant({
    planCode: "BUSINESS",
    subscriptionStatus: "ACTIVE",
    paymentStatus: "captured",
  });
  const bizSub = await getSubSummary(bizTenant.orgId);
  assert.equal(bizSub.tier, IravyaProcurementTier.GOLD);
  assert.equal(bizSub.monthlyRequestLimit, 25);

  const bizRfq = await createRfq({ ...validRfqDto, submit: true }, bizTenant.actor);
  assert.equal(bizRfq.status, "PENDING_APPROVAL");

  // ===========================================================================
  // TEST 3: ENTERPRISE Plan -> DIAMOND Entitlement (50 Requests Quota)
  // ===========================================================================
  const entTenant = await setupTenant({
    planCode: "ENTERPRISE",
    subscriptionStatus: "ACTIVE",
    paymentStatus: "captured",
  });
  const entSub = await getSubSummary(entTenant.orgId);
  assert.equal(entSub.tier, IravyaProcurementTier.DIAMOND);
  assert.equal(entSub.monthlyRequestLimit, 50);

  const entRfq = await createRfq({ ...validRfqDto, submit: true }, entTenant.actor);
  assert.equal(entRfq.status, "PENDING_APPROVAL");

  // ===========================================================================
  // TEST 4: TRIAL Plan -> TRIAL Entitlement (5 Requests Quota Strict Enforcement)
  // ===========================================================================
  const trialTenant = await setupTenant({
    planCode: "BASIC",
    subscriptionStatus: "TRIALING",
    isTrial: true,
  });
  const trialSub = await getSubSummary(trialTenant.orgId);
  assert.equal(trialSub.tier, IravyaProcurementTier.TRIAL);
  assert.equal(trialSub.monthlyRequestLimit, 5);

  // Submit 5 RFQs (up to the exact quota limit)
  for (let i = 1; i <= 5; i++) {
    const rfq = await createRfq(
      { ...validRfqDto, title: `Trial Request ${i}` },
      trialTenant.actor
    );
    const sub = await submitRfq(rfq.id, trialTenant.actor);
    assert.equal(sub.status, "PENDING_APPROVAL");
  }

  // 6th Submission MUST Fail Closed with 403 Allowance Reached
  const overLimitRfq = await createRfq(
    { ...validRfqDto, title: "Trial Request 6 - Over Limit" },
    trialTenant.actor
  );
  await assert.rejects(
    () => submitRfq(overLimitRfq.id, trialTenant.actor),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message.includes("Monthly Iravya request allowance reached")
  );

  // ===========================================================================
  // TEST 5: EXPIRED Subscription -> Fails Closed (403 Inactive)
  // ===========================================================================
  const expiredTenant = await setupTenant({
    planCode: "BASIC",
    subscriptionStatus: "ACTIVE",
    periodEndOffsetDays: -10, // Expired 10 days ago
    paymentStatus: "captured",
  });
  await assert.rejects(
    () => createRfq(validRfqDto, expiredTenant.actor),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message.includes("Iravya Procurement is not active for this organization")
  );

  // ===========================================================================
  // TEST 6: FAILED / Tampered Payment -> Fails Closed (403 Inactive)
  // ===========================================================================
  const failedPayTenant = await setupTenant({
    planCode: "BUSINESS",
    subscriptionStatus: "ACTIVE",
    paymentStatus: "failed", // Payment failed
  });
  await assert.rejects(
    () => createRfq(validRfqDto, failedPayTenant.actor),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message.includes("Iravya Procurement is not active for this organization")
  );

  const mismatchPayTenant = await setupTenant({
    planCode: "BUSINESS",
    subscriptionStatus: "ACTIVE",
    paymentStatus: "captured",
    priceAmountMinor: 250_000,
    paymentAmountMinor: 100_000, // Amount mismatch
  });
  await assert.rejects(
    () => createRfq(validRfqDto, mismatchPayTenant.actor),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message.includes("Iravya Procurement is not active for this organization")
  );

  // ===========================================================================
  // TEST 7: Cross-Tenant Isolation
  // ===========================================================================
  // Actor from basicTenant attempts to access or submit entRfq
  await assert.rejects(
    () => getRfq(entRfq.id, basicTenant.orgId),
    (err: unknown) => err instanceof AppError && err.statusCode === 404
  );

  await assert.rejects(
    () => submitRfq(entRfq.id, basicTenant.actor),
    (err: unknown) => err instanceof AppError && (err.statusCode === 404 || err.statusCode === 403)
  );

  // ===========================================================================
  // TEST 8: Legacy Subscription (PLATINUM Tier Preserved)
  // ===========================================================================
  const legacyTenant = await setupTenant({
    planCode: "ENTERPRISE",
    subscriptionStatus: "ACTIVE",
    isLegacy: true,
    legacyTier: "PLATINUM",
  });
  const legacySub = await getSubSummary(legacyTenant.orgId);
  assert.equal(legacySub.tier, IravyaProcurementTier.PLATINUM);
  assert.equal(legacySub.monthlyRequestLimit, 50);

  const legacyRfq = await createRfq({ ...validRfqDto, submit: true }, legacyTenant.actor);
  assert.equal(legacyRfq.status, "PENDING_APPROVAL");

  // ===========================================================================
  // TEST 9: Concurrency Advisory Locking
  // ===========================================================================
  // Submit concurrent RFQ creations for basicTenant - advisory locks prevent race conditions
  const concurrentDrafts = await Promise.all([
    createRfq({ ...validRfqDto, title: "Concurrent 1" }, basicTenant.actor),
    createRfq({ ...validRfqDto, title: "Concurrent 2" }, basicTenant.actor),
  ]);
  const concurrentSubmissions = await Promise.allSettled([
    submitRfq(concurrentDrafts[0]!.id, basicTenant.actor),
    submitRfq(concurrentDrafts[1]!.id, basicTenant.actor),
  ]);
  assert.equal(concurrentSubmissions.every((r) => r.status === "fulfilled"), true);

  // ===========================================================================
  // TEST 10: Full Trial-to-Paid Lifecycle Journey
  // ===========================================================================
  // 10a. Tenant enrolls in trial -> gets TRIAL tier with quota 5 and RFQ creation is authorized
  const journeyTenant = await setupTenant({
    planCode: "BASIC",
    subscriptionStatus: "TRIALING",
    isTrial: true,
  });
  const journeyTrialSub = await getSubSummary(journeyTenant.orgId);
  assert.equal(journeyTrialSub.tier, IravyaProcurementTier.TRIAL);
  assert.equal(journeyTrialSub.monthlyRequestLimit, 5);

  const trialRfq = await createRfq({ ...validRfqDto, title: "Trial RFQ 1", submit: true }, journeyTenant.actor);
  assert.equal(trialRfq.status, "PENDING_APPROVAL");

  // 10b. Trial expires -> RFQ creation is strictly blocked (403)
  const expiredTime = new Date(now.getTime() - 3600_000);
  await db.query(
    `UPDATE organization_subscriptions
     SET status = 'EXPIRED'::"BillingSubscriptionStatus",
         "trialEndsAt" = $1::timestamptz,
         "currentPeriodEnd" = $1::timestamptz,
         "updatedAt" = $2::timestamp
     WHERE "organizationId" = $3`,
    [expiredTime, expiredTime, journeyTenant.orgId]
  );
  await assert.rejects(
    () => createRfq({ ...validRfqDto, title: "Blocked Expired RFQ" }, journeyTenant.actor),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message.includes("Iravya Procurement is not active for this organization")
  );

  // 10c. Buyer converts to Paid -> payment captured, paid subscription activated
  const paidStartTime = new Date(now.getTime() - 2 * 86_400_000);
  const paidEndTime = new Date(now.getTime() + 28 * 86_400_000);
  const paidTxId = randomUUID();
  const paidProviderPayId = `pay_conv_${suffix}`;
  const paidProviderSubId = `sub_conv_${suffix}`;

  await db.query(
    `UPDATE organization_subscriptions
     SET status = 'ACTIVE'::"BillingSubscriptionStatus",
         "planPriceId" = $1,
         "trialCatalogEntryId" = NULL,
         "trialEndsAt" = NULL,
         "currentPeriodStart" = $2::timestamptz,
         "currentPeriodEnd" = $3::timestamptz,
         "razorpaySubscriptionId" = $4,
         "updatedAt" = $5::timestamp
     WHERE "organizationId" = $6`,
    [journeyTenant.priceId, paidStartTime, paidEndTime, paidProviderSubId, paidStartTime, journeyTenant.orgId]
  );

  const subRow = (await db.query<{ id: string }>(
    `SELECT id FROM organization_subscriptions WHERE "organizationId" = $1`,
    [journeyTenant.orgId]
  )).rows[0]!;

  await db.query(
    `INSERT INTO payment_transactions
      (id, "organizationId", "subscriptionId", "idempotencyKey", "razorpayPaymentId", "amountMinor", currency, status, "createdAt", "updatedAt")
     VALUES
      ($1, $2, $3, $4, $5, 100000, 'INR', 'SUCCEEDED'::"BillingPaymentStatus", $6, $6)`,
    [paidTxId, journeyTenant.orgId, subRow.id, `conv-pay-${suffix}`, paidProviderPayId, paidStartTime]
  );

  // 10d. Verification: active paid access is restored, RFQ creation and submission succeeds
  const paidSubSummary = await getSubSummary(journeyTenant.orgId);
  assert.equal(paidSubSummary.tier, IravyaProcurementTier.SILVER);
  assert.equal(paidSubSummary.monthlyRequestLimit, 15);

  const paidRfq = await createRfq({ ...validRfqDto, title: "Restored Paid RFQ", submit: true }, journeyTenant.actor);
  assert.equal(paidRfq.status, "PENDING_APPROVAL");
});

import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { pool } from "@/lib/prisma.mts";
type BillingInterval = "MONTH" | "YEAR";

export interface PlanPricingActor {
  userId: string;
  ipAddress?: string;
  userAgent?: string;
}

type ExpectedPrice = { amountMinor: number; currency: string; planCode: string; interval: string };

export class PlanPricingConflictError extends Error {
  constructor(message: string, readonly statusCode = 409) { super(message); }
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && (error as { code?: unknown }).code === "23505");
}

export class PlatformPlanPricingRepository {
  constructor(private readonly database: Pool = pool) {}

  async withCatalogPriceConfigurationLock<T>(planCode: string, interval: BillingInterval, operation: () => Promise<T>): Promise<T> {
    const client = await this.database.connect();
    const lockKey = `bidmi-plan-price:${planCode}:${interval}`;
    try {
      await client.query("SELECT pg_advisory_lock(hashtextextended($1::text, 0))", [lockKey]);
      return await operation();
    } finally {
      try { await client.query("SELECT pg_advisory_unlock(hashtextextended($1::text, 0))", [lockKey]); } catch { /* connection release clears session locks */ }
      client.release();
    }
  }

  async prepareCatalogPriceVersion(input: {
    planCode: string;
    interval: BillingInterval;
    amountMinor: number;
    connectToRazorpay: boolean;
    razorpayPlanId?: string | null;
  }, actor: PlanPricingActor) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const plan = await client.query<{ id: string; name: string }>(
        `SELECT id,name FROM plans WHERE code=$1 AND "isInternal"=false FOR UPDATE`, [input.planCode],
      );
      if (!plan.rows[0]) throw new PlanPricingConflictError(`${input.planCode} plan is not configured.`, 404);
      const planId = plan.rows[0].id;
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${planId}:${input.interval}`]);

      const active = await client.query<{ id: string; version: number; amountMinor: number | null; razorpayPlanId: string | null }>(`
        SELECT id,version,"amountMinor","razorpayPlanId" FROM plan_prices
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true
          AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now()
          AND ("effectiveUntil" IS NULL OR "effectiveUntil">now())
        ORDER BY version DESC LIMIT 1 FOR UPDATE
      `, [planId, input.interval]);
      const current = active.rows[0];
      const requestedProviderId = input.razorpayPlanId?.trim() || null;
      if (current && current.amountMinor === input.amountMinor && (
        input.connectToRazorpay
          ? Boolean(current.razorpayPlanId) && (!requestedProviderId || current.razorpayPlanId === requestedProviderId)
          : current.razorpayPlanId == null
      )) {
        await client.query("COMMIT");
        return { priceId: current.id, version: current.version, planId, planName: plan.rows[0].name, razorpayPlanId: current.razorpayPlanId, alreadyConfigured: true };
      }

      const versionResult = await client.query<{ nextVersion: number }>(
        `SELECT COALESCE(max(version),0)+1 AS "nextVersion" FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval"`,
        [planId, input.interval],
      );
      const priceId = randomUUID();
      const version = versionResult.rows[0]!.nextVersion;
      await client.query(`
        INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","taxPolicy","effectiveFrom","effectiveUntil","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4::"BillingInterval",'INR',$5,false,NULL,NULL,NULL,NULL,now(),now())
      `, [priceId, planId, version, input.interval, input.amountMinor]);
      await client.query(`
        INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_PLAN_PRICE_CONFIGURATION_STARTED',$3,$4,$5::jsonb,$6,$7,now())
      `, [randomUUID(), priceId, actor.userId, `Platform admin started ${input.planCode} ${input.interval} price configuration.`,
        JSON.stringify({ planCode: input.planCode, interval: input.interval, amountMinor: input.amountMinor, currency: "INR", connectToRazorpay: input.connectToRazorpay, version }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      await client.query("COMMIT");
      return { priceId, version, planId, planName: plan.rows[0].name, alreadyConfigured: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async activateCatalogPriceVersion(input: {
    priceId: string;
    razorpayPlanId: string | null;
  }, actor: PlanPricingActor) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const candidate = await client.query<{ planId: string; planCode: string; interval: BillingInterval; amountMinor: number | null; version: number; listAmountMinor: number | null }>(`
        SELECT pp."planId",p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp."listAmountMinor",pp.version
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId"
        WHERE pp.id=$1 AND pp."isApproved"=false AND pp."effectiveFrom" IS NULL FOR UPDATE OF pp
      `, [input.priceId]);
      const price = candidate.rows[0];
      if (!price || price.amountMinor == null) throw new PlanPricingConflictError("Price configuration could not be activated; reload the plan and try again.");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${price.planId}:${price.interval}`]);
      if (input.razorpayPlanId) {
        const duplicate = await client.query(`SELECT id FROM plan_prices WHERE "razorpayPlanId"=$1 AND id<>$2 LIMIT 1`, [input.razorpayPlanId, input.priceId]);
        if (duplicate.rowCount) throw new PlanPricingConflictError("This Razorpay Plan ID is already linked to another BID MI price.");
      }
      const retired = await client.query<{ id: string; amountMinor: number | null; razorpayPlanId: string | null }>(`
        UPDATE plan_prices SET "effectiveUntil"=now(),"updatedAt"=now()
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true AND ("effectiveFrom" IS NOT NULL OR "razorpayPlanId" IS NULL)
          AND ("effectiveFrom" IS NULL OR "effectiveFrom"<=now()) AND ("effectiveUntil" IS NULL OR "effectiveUntil">now()) AND id<>$3
        RETURNING id,"amountMinor","razorpayPlanId"
      `, [price.planId, price.interval, input.priceId]);
      for (const previous of retired.rows) await client.query(`
        INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_PLAN_PRICE_RETIRED',$3,$4,$5::jsonb,$6,$7,now())
      `, [randomUUID(), previous.id, actor.userId, `Platform admin superseded ${price.planCode} ${price.interval} catalog price version.`,
        JSON.stringify({ planCode: price.planCode, interval: price.interval, amountMinor: previous.amountMinor, razorpayPlanId: previous.razorpayPlanId }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      const activated = await client.query(`
        UPDATE plan_prices SET "isApproved"=true,"razorpayPlanId"=$2,"requestedRazorpayPlanId"=$2,
          "effectiveFrom"=CASE WHEN $2::text IS NOT NULL THEN now() ELSE NULL END,
          "effectiveUntil"=NULL,"updatedAt"=now()
        WHERE id=$1 AND "isApproved"=false AND "effectiveFrom" IS NULL
          AND EXISTS (SELECT 1 FROM audit_logs a WHERE a."organizationId" IS NULL AND a."entityType"='PlanPrice'
            AND a."entityId"=plan_prices.id AND a.action='PLATFORM_PLAN_PRICE_CONFIGURATION_STARTED')
      `, [input.priceId, input.razorpayPlanId]);
      if (activated.rowCount !== 1) throw new PlanPricingConflictError("Price configuration changed while it was being saved; reload and try again.");
      await client.query(`
        INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_PLAN_PRICE_ACTIVATED',$3,$4,$5::jsonb,$6,$7,now())
      `, [randomUUID(), input.priceId, actor.userId, `Platform admin activated ${price.planCode} ${price.interval} price version v${price.version}.`,
        JSON.stringify({ planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, listAmountMinor: price.listAmountMinor, currency: "INR", version: price.version, razorpayPlanId: input.razorpayPlanId, providerVerified: Boolean(input.razorpayPlanId) }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      await client.query("COMMIT");
      return { priceId: input.priceId, planCode: price.planCode, interval: price.interval, version: price.version, razorpayPlanId: input.razorpayPlanId, status: "ACTIVE" };
    } catch (error) {
      await client.query("ROLLBACK");
      if (isUniqueConstraintViolation(error)) throw new PlanPricingConflictError("This Razorpay Plan ID is already linked to another BID MI price.");
      throw error;
    } finally {
      client.release();
    }
  }

  async retireCatalogPrice(planCode: string, interval: BillingInterval, actor: PlanPricingActor) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const plan = await client.query<{ id: string }>(`SELECT id FROM plans WHERE code=$1 AND "isInternal"=false FOR UPDATE`, [planCode]);
      if (!plan.rows[0]) throw new PlanPricingConflictError(`${planCode} plan is not configured.`, 404);
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${plan.rows[0].id}:${interval}`]);
      const retired = await client.query<{ id: string; amountMinor: number | null }>(`
        UPDATE plan_prices SET "effectiveUntil"=now(),"updatedAt"=now()
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true
          AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now()
          AND ("effectiveUntil" IS NULL OR "effectiveUntil">now())
        RETURNING id,"amountMinor"
      `, [plan.rows[0].id, interval]);
      if (retired.rowCount) {
        await client.query(`
          INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
          VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_PLAN_PRICE_RETIRED',$3,$4,$5::jsonb,$6,$7,now())
        `, [randomUUID(), retired.rows[0]!.id, actor.userId, `Platform admin removed the ${planCode} ${interval} price from the active catalog.`,
          JSON.stringify({ planCode, interval, amountMinor: retired.rows[0]!.amountMinor }), actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      }
      await client.query("COMMIT");
      return { planCode, interval, retired: Boolean(retired.rowCount) };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async listPlans() {
    const result = await this.database.query<{
      code: string; name: string; description: string | null; supportTier: string | null; publicationStatus: string; isDefault: boolean; salesAssisted: boolean; trialDurationDays: number | null;
      maxVendors: number | null; maxSuperAdmins: number | null; maxEmployees: number | null; storageMb: number | null;
      features: Record<string, boolean>;
      priceId: string | null; version: number | null; interval: BillingInterval | null;
      currency: string | null; amountMinor: number | null; approved: boolean | null; providerPlanLinked: boolean | null;
      razorpayPlanId: string | null; submittedByUserId: string | null; submittedAt: Date | null;
      reviewAction: string | null; reviewedByUserId: string | null; reviewedAt: Date | null; reviewReason: string | null; approvalRef: string | null;
      effectiveFrom: Date | null; effectiveUntil: Date | null; activeSubscriptionCount: number | null;
      approvalSubmitted: boolean | null;
      taxPolicy: Record<string, unknown> | null;
      syncState: string | null;
      syncLastAttemptAt: Date | null;
      syncLastErrorCategory: string | null;
      syncReconciliationStatus: string | null;
      requestedRazorpayPlanId: string | null; listAmountMinor: number | null;
    }>(`
      SELECT p.code,p.name,p.description,p."supportTier",p."maxVendors",p."maxSuperAdmins",p."maxEmployees",p."storageMb",p."publicationStatus"::text,p."isDefault",p."salesAssisted",p."trialDurationDays",
        jsonb_build_object(
          'featureVendorPortal',p."featureVendorPortal",'featureRfq',p."featureRfq",
          'featureBidSubmission',p."featureBidSubmission",'featureNegotiations',p."featureNegotiations",
          'featureBudget',p."featureBudget",'featurePurchaseOrders',p."featurePurchaseOrders",
          'featureApprovalWorkflow',p."featureApprovalWorkflow",'featureAdvancedAnalytics',p."featureAdvancedAnalytics",
          'featureEmailNotifications',p."featureEmailNotifications",'featureReminders',p."featureReminders",
          'featureAuditLogs',p."featureAuditLogs",'featureRbac',p."featureRbac",
          'featureMfa',p."featureMfa",'featureWhiteLabel',p."featureWhiteLabel"
        ) AS features,
        pp.id AS "priceId",pp.version,pp.interval::text AS interval,pp.currency,pp."amountMinor",pp."listAmountMinor",pp."isApproved" AS approved,
        pp."razorpayPlanId",pp."requestedRazorpayPlanId",(pp."razorpayPlanId" IS NOT NULL) AS "providerPlanLinked",pp."effectiveFrom",pp."effectiveUntil",
        pp."taxPolicy",
        submitted."performedByUserId" AS "submittedByUserId",submitted."occurredAt" AS "submittedAt",
        review.action AS "reviewAction",review."performedByUserId" AS "reviewedByUserId",review."occurredAt" AS "reviewedAt",
        review."changePayload"->>'reason' AS "reviewReason",review."changePayload"->>'approvalRef' AS "approvalRef",
        sync_op."providerObjectId" AS "syncProviderObjectId",sync_op.state AS "syncState",
        sync_op."lastAttemptAt" AS "syncLastAttemptAt",sync_op."lastErrorCategory" AS "syncLastErrorCategory",
        sync_op."reconciliationStatus" AS "syncReconciliationStatus",
        (SELECT count(*)::int FROM organization_subscriptions s WHERE s."planPriceId"=pp.id
          AND s.status IN ('TRIALING','PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION')) AS "activeSubscriptionCount",
        EXISTS(SELECT 1 FROM audit_logs a WHERE a."entityType"='PlanPrice' AND a."entityId"=pp.id
          AND a.action='PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED') AS "approvalSubmitted"
      FROM plans p
      LEFT JOIN plan_prices pp ON pp."planId"=p.id
      LEFT JOIN LATERAL (SELECT a."performedByUserId",a."occurredAt" FROM audit_logs a WHERE a."organizationId" IS NULL
        AND a."entityType"='PlanPrice' AND a."entityId"=pp.id AND a.action='PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED'
        ORDER BY a."occurredAt" DESC,a.id DESC LIMIT 1) submitted ON true
      LEFT JOIN LATERAL (SELECT a.action,a."performedByUserId",a."occurredAt",a."changePayload" FROM audit_logs a WHERE a."organizationId" IS NULL
        AND a."entityType"='PlanPrice' AND a."entityId"=pp.id
        AND a.action IN ('PLATFORM_BILLING_PRICE_APPROVED','PLATFORM_BILLING_PRICE_REJECTED')
        ORDER BY a."occurredAt" DESC,a.id DESC LIMIT 1) review ON true
      LEFT JOIN LATERAL (SELECT bpo."providerObjectId",bpo.state,bpo."lastAttemptAt",bpo."lastErrorCategory",bpo."reconciliationStatus"
        FROM billing_provider_operations bpo
        WHERE bpo.product='BIDMI_CORE' AND bpo."operationType"='SUBSCRIPTION_CREATE'
          AND bpo."idempotencyKey" LIKE ('plan-sync:' || pp.id || ':%')
        ORDER BY bpo."createdAt" DESC LIMIT 1) sync_op ON true
      WHERE p."isInternal"=false
      ORDER BY p."sortOrder",p.code,pp.interval,pp.version DESC
    `);

    type PlanListRow = typeof result.rows[number];
    type PlanSummary = Pick<PlanListRow, "code" | "name" | "description" | "supportTier" | "publicationStatus" | "isDefault" | "salesAssisted" | "trialDurationDays" | "maxVendors" | "maxSuperAdmins" | "maxEmployees" | "storageMb" | "features">;
    const byCode = new Map<string, { plan: PlanSummary; prices: Array<Record<string, unknown>> }>();
    for (const row of result.rows) {
      let value = byCode.get(row.code);
      if (!value) {
        const plan: PlanSummary = {
          code: row.code, name: row.name, description: row.description, supportTier: row.supportTier,
          publicationStatus: row.publicationStatus, isDefault: row.isDefault, salesAssisted: row.salesAssisted,
          trialDurationDays: row.trialDurationDays, maxVendors: row.maxVendors, maxSuperAdmins: row.maxSuperAdmins,
          maxEmployees: row.maxEmployees, storageMb: row.storageMb, features: row.features,
        };
        value = { plan, prices: [] };
        byCode.set(row.code, value);
      }
      if (row.priceId) {
        const status = row.approved && row.effectiveFrom && !row.effectiveUntil
          ? (row.providerPlanLinked ? "ACTIVE" : "ACTIVE_UNLINKED")
          : row.approved ? "HISTORICAL"
          : row.effectiveFrom && row.amountMinor === 0 ? "OFFLINE_CUSTOM"
          : row.reviewAction === "PLATFORM_BILLING_PRICE_REJECTED" ? "REJECTED"
            : row.approvalSubmitted ? "PENDING_APPROVAL" : "DRAFT";
        value.prices.push({
        id: row.priceId,
        version: row.version,
        interval: row.interval,
        currency: row.currency,
        amountMinor: row.amountMinor,
        listAmountMinor: row.listAmountMinor,
        status,
        approvalRef: row.approvalRef,
        submittedByUserId: row.submittedByUserId,
        submittedAt: row.submittedAt,
        reviewedByUserId: row.reviewedByUserId,
        reviewedAt: row.reviewedAt,
        reviewReason: row.reviewReason,
        razorpayPlanId: row.razorpayPlanId,
        requestedRazorpayPlanId: row.requestedRazorpayPlanId,
        providerPlanLinked: row.providerPlanLinked === true,
        effectiveFrom: row.effectiveFrom,
        effectiveUntil: row.effectiveUntil,
        taxPolicy: row.taxPolicy ?? null,
        syncState: row.syncState ?? null,
        syncLastAttemptAt: row.syncLastAttemptAt ?? null,
        syncLastErrorCategory: row.syncLastErrorCategory ?? null,
        syncReconciliationStatus: row.syncReconciliationStatus ?? null,
        activeSubscriptionCount: row.activeSubscriptionCount ?? 0,
      });
      }
    }
    return byCode;
  }

  async createDraft(input: { planCode: string; interval: BillingInterval; amountMinor: number }, actor: PlanPricingActor) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${input.planCode}:${input.interval}`]);
      const plan = await client.query<{ id: string }>(`SELECT id FROM plans WHERE code=$1 AND "isInternal"=false FOR UPDATE`, [input.planCode]);
      if (!plan.rowCount) throw new PlanPricingConflictError(`${input.planCode} plan definition is not configured; create and review the plan before storing a price draft.`, 409);
      const planId = plan.rows[0]!.id;
      const reusable = await client.query<{ id: string; version: number }>(`
        SELECT id,version FROM plan_prices
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND currency='INR' AND "amountMinor"=$3
          AND "isApproved"=false AND "razorpayPlanId" IS NULL AND "effectiveFrom" IS NULL
          AND NOT EXISTS (SELECT 1 FROM audit_logs a WHERE a."organizationId" IS NULL AND a."entityType"='PlanPrice'
            AND a."entityId"=plan_prices.id AND a.action='PLATFORM_BILLING_PRICE_REJECTED')
        ORDER BY version DESC LIMIT 1
      `, [planId, input.interval, input.amountMinor]);
      if (reusable.rowCount) {
        await client.query("COMMIT");
        return { id: reusable.rows[0]!.id, version: reusable.rows[0]!.version, reused: true };
      }
      const versions = await client.query<{ nextVersion: number }>(`SELECT COALESCE(max(version),0)+1 AS "nextVersion" FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval"`, [planId, input.interval]);
      const id = randomUUID();
      const version = versions.rows[0]!.nextVersion;
      await client.query(`
        INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","taxPolicy","effectiveFrom","effectiveUntil","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4::"BillingInterval",'INR',$5,false,NULL,NULL,NULL,NULL,now(),now())
      `, [id, planId, version, input.interval, input.amountMinor]);
      await client.query(`
        INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_BILLING_PRICE_DRAFT_CREATED',$3,$4,$5::jsonb,$6,$7,now())
      `, [randomUUID(), id, actor.userId, `Draft INR ${input.interval.toLowerCase()} price created for ${input.planCode}; not approved for checkout.`,
        JSON.stringify({ planCode: input.planCode, interval: input.interval, currency: "INR", amountMinor: input.amountMinor, version, approved: false, providerPlanLinked: false, taxPolicyStatus: "PENDING_FINANCE_APPROVAL" }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      await client.query("COMMIT");
      return { id, version, reused: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async submitForApproval(priceId: string, actor: PlanPricingActor, reason: string) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query<{ id: string; planCode: string; interval: BillingInterval; amountMinor: number | null; isApproved: boolean; razorpayPlanId: string | null }>(`
        SELECT pp.id,p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp."isApproved",pp."razorpayPlanId"
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1 FOR UPDATE OF pp
      `, [priceId]);
      const draft = selected.rows[0];
      if (!draft) throw new PlanPricingConflictError("Price record not found", 404);
      if (draft.isApproved) throw new PlanPricingConflictError("Approved prices cannot be resubmitted through the draft workflow.");
      if (draft.amountMinor == null || draft.razorpayPlanId) throw new PlanPricingConflictError("Only unlinked, configured draft prices can be submitted for approval.");
      const decision = await client.query(`SELECT id FROM audit_logs WHERE "organizationId" IS NULL AND "entityType"='PlanPrice' AND "entityId"=$1
        AND action IN ('PLATFORM_BILLING_PRICE_APPROVED','PLATFORM_BILLING_PRICE_REJECTED') LIMIT 1`, [priceId]);
      if (decision.rowCount) throw new PlanPricingConflictError("A reviewed price version is immutable; create a new draft version.");
      const existing = await client.query(`SELECT id FROM audit_logs WHERE "entityType"='PlanPrice' AND "entityId"=$1 AND action='PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED' LIMIT 1`, [priceId]);
      if (existing.rowCount) {
        await client.query("COMMIT");
        return { id: priceId, planCode: draft.planCode, interval: draft.interval, status: "PENDING_APPROVAL", alreadySubmitted: true };
      }
      await client.query(`
        INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED',$3,$4,$5::jsonb,$6,$7,now())
      `, [randomUUID(), priceId, actor.userId, `Price draft submitted for commercial approval: ${reason}`,
        JSON.stringify({ planCode: draft.planCode, interval: draft.interval, amountMinor: draft.amountMinor, currency: "INR", approvalStatus: "PENDING_APPROVAL", approved: false }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null]);
      await client.query("COMMIT");
      return { id: priceId, planCode: draft.planCode, interval: draft.interval, status: "PENDING_APPROVAL", alreadySubmitted: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async getPriceForReview(priceId: string) {
    const result = await this.database.query<{
      id: string; planCode: string; interval: BillingInterval; amountMinor: number | null; currency: string;
      isApproved: boolean; razorpayPlanId: string | null; effectiveFrom: Date | null; effectiveUntil: Date | null;
    }>(`SELECT pp.id,p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp.currency,
        pp."isApproved",pp."razorpayPlanId",pp."effectiveFrom",pp."effectiveUntil"
      FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1`, [priceId]);
    return result.rows[0] ?? null;
  }

  async reviewSubmittedPrice(priceId: string, actor: PlanPricingActor, input: {
    decision: "APPROVE" | "REJECT"; reason: string; approvalRef?: string; expectedPrice?: ExpectedPrice;
  }) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const target = await client.query<{ planCode: string; interval: BillingInterval }>(`SELECT p.code AS "planCode",pp.interval::text AS interval
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1`, [priceId]);
      if (!target.rows[0]) throw new PlanPricingConflictError("Price record not found", 404);
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${target.rows[0].planCode}:${target.rows[0].interval}`]);
      const selected = await client.query<{
        id: string; planId: string; planCode: string; interval: BillingInterval; amountMinor: number | null; currency: string;
        isApproved: boolean; razorpayPlanId: string | null; effectiveFrom: Date | null;
      }>(`SELECT pp.id,pp."planId",p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp.currency,
          pp."isApproved",pp."razorpayPlanId",pp."effectiveFrom"
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1 FOR UPDATE OF pp`, [priceId]);
      const price = selected.rows[0];
      if (!price) throw new PlanPricingConflictError("Price record not found", 404);
      if (price.isApproved || price.razorpayPlanId || price.effectiveFrom) throw new PlanPricingConflictError("Approved, linked, or effective price versions cannot be reviewed again.");
      const events = await client.query<{ action: string; performedByUserId: string | null }>(`SELECT action,"performedByUserId" FROM audit_logs
        WHERE "organizationId" IS NULL AND "entityType"='PlanPrice' AND "entityId"=$1
          AND action IN ('PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED','PLATFORM_BILLING_PRICE_APPROVED','PLATFORM_BILLING_PRICE_REJECTED')
        ORDER BY "occurredAt" ASC,id ASC`, [priceId]);
      const submission = events.rows.filter((row) => row.action === "PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED").at(-1);
      if (!submission) throw new PlanPricingConflictError("Only a submitted price can be reviewed.");
      if (events.rows.some((row) => row.action === "PLATFORM_BILLING_PRICE_APPROVED" || row.action === "PLATFORM_BILLING_PRICE_REJECTED")) {
        throw new PlanPricingConflictError("This submitted price version already has an immutable review decision.");
      }
      if (submission.performedByUserId === actor.userId) throw new PlanPricingConflictError("The Platform Admin who submitted a price cannot approve or reject the same submission.", 403);
      if (input.decision === "APPROVE") {
        if (!input.approvalRef || !input.expectedPrice || input.expectedPrice.planCode !== price.planCode ||
          input.expectedPrice.interval !== price.interval || input.expectedPrice.amountMinor !== price.amountMinor ||
          input.expectedPrice.currency !== price.currency || price.currency !== "INR") {
          throw new PlanPricingConflictError("The submitted price no longer matches its approved policy entry.");
        }
        const active = await client.query(`SELECT id FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND id<>$3
          AND "isApproved"=true AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now()
          AND ("effectiveUntil" IS NULL OR "effectiveUntil">now()) FOR UPDATE`, [price.planId, price.interval, priceId]);
        if (active.rowCount) throw new PlanPricingConflictError("Another approved price version is active for this plan and interval. Retire it through a reviewed price change first.");
        const updated = await client.query(`UPDATE plan_prices SET "isApproved"=true,"updatedAt"=now() WHERE id=$1 AND "isApproved"=false`, [priceId]);
        if (updated.rowCount !== 1) throw new PlanPricingConflictError("Price changed during approval; reload and review the current version.");
      }
      const action = input.decision === "APPROVE" ? "PLATFORM_BILLING_PRICE_APPROVED" : "PLATFORM_BILLING_PRICE_REJECTED";
      await client.query(`INSERT INTO audit_logs
        (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,$3,$4,$5,$6::jsonb,$7,$8,now())`, [
        randomUUID(), priceId, action, actor.userId,
        input.decision === "APPROVE" ? "Submitted commercial plan price approved by a separate Platform Admin; provider mapping remains unlinked." : "Submitted commercial plan price rejected; immutable version retained inactive.",
        JSON.stringify({ decision: input.decision, reason: input.reason, approvalRef: input.decision === "APPROVE" ? input.approvalRef : null,
          planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, currency: price.currency,
          submittedByUserId: submission.performedByUserId, approved: input.decision === "APPROVE", providerPlanLinked: false }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null,
      ]);
      await client.query("COMMIT");
      return { id: priceId, planCode: price.planCode, interval: price.interval, status: input.decision === "APPROVE" ? "APPROVED_UNLINKED" : "REJECTED", approvalRef: input.decision === "APPROVE" ? input.approvalRef : null };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async linkProviderPlan(priceId: string, actor: PlanPricingActor, input: {
    razorpayPlanId: string; approvalRef: string; expectedPrice?: ExpectedPrice; commercialApprovalRef?: string;
  }) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const target = await client.query<{ planCode: string; interval: BillingInterval }>(`SELECT p.code AS "planCode",pp.interval::text AS interval
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1`, [priceId]);
      if (!target.rows[0]) throw new PlanPricingConflictError("Price record not found", 404);
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${target.rows[0].planCode}:${target.rows[0].interval}`]);
      const selected = await client.query<{
        id: string; planId: string; planCode: string; interval: BillingInterval; amountMinor: number | null; currency: string;
        isApproved: boolean; razorpayPlanId: string | null; effectiveFrom: Date | null;
      }>(`SELECT pp.id,pp."planId",p.code AS "planCode",pp.interval::text AS interval,pp."amountMinor",pp.currency,
          pp."isApproved",pp."razorpayPlanId",pp."effectiveFrom"
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1 FOR UPDATE OF pp`, [priceId]);
      const price = selected.rows[0];
      if (!price) throw new PlanPricingConflictError("Price record not found", 404);
      if (!price.isApproved || !input.expectedPrice) throw new PlanPricingConflictError("Only a policy-matched approved price can be linked.");
      if (price.planCode !== input.expectedPrice.planCode || price.interval !== input.expectedPrice.interval ||
        price.amountMinor !== input.expectedPrice.amountMinor || price.currency !== input.expectedPrice.currency || price.currency !== "INR") {
        throw new PlanPricingConflictError("Price record no longer matches the approved Test Mode mapping.");
      }
      if (price.razorpayPlanId === input.razorpayPlanId && price.effectiveFrom) {
        await client.query("COMMIT");
        return { id: priceId, status: "LINKED_UNVERIFIED", alreadyLinked: true };
      }
      if (price.razorpayPlanId || price.effectiveFrom) throw new PlanPricingConflictError("A provider-linked or effective price version is immutable.");
      const approval = await client.query<{ changePayload: Record<string, unknown> }>(`SELECT "changePayload" FROM audit_logs WHERE "organizationId" IS NULL
        AND "entityType"='PlanPrice' AND "entityId"=$1 AND action='PLATFORM_BILLING_PRICE_APPROVED' ORDER BY "occurredAt" DESC,id DESC LIMIT 1`, [priceId]);
      if (approval.rows[0]?.changePayload?.approvalRef == null || approval.rows[0].changePayload.approvalRef !== input.commercialApprovalRef) {
        throw new PlanPricingConflictError("The recorded commercial approval reference does not match the current approved policy.");
      }
      const duplicate = await client.query(`SELECT id FROM plan_prices WHERE "razorpayPlanId"=$1 AND id<>$2 LIMIT 1`, [input.razorpayPlanId, priceId]);
      if (duplicate.rowCount) throw new PlanPricingConflictError("This Razorpay Plan ID is already linked to another BID MI price.");
      const active = await client.query(`SELECT id FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND id<>$3
        AND "isApproved"=true AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now()
        AND ("effectiveUntil" IS NULL OR "effectiveUntil">now()) FOR UPDATE`, [price.planId, price.interval, priceId]);
      if (active.rowCount) throw new PlanPricingConflictError("Another approved price version is active for this plan and interval.");
      const updated = await client.query(`UPDATE plan_prices SET "razorpayPlanId"=$2,"effectiveFrom"=now(),"updatedAt"=now()
        WHERE id=$1 AND "isApproved"=true AND "razorpayPlanId" IS NULL AND "effectiveFrom" IS NULL`, [priceId, input.razorpayPlanId]);
      if (updated.rowCount !== 1) throw new PlanPricingConflictError("Price changed during provider linking; reload and review the current version.");
      await client.query(`INSERT INTO audit_logs
        (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_BILLING_PRICE_PROVIDER_LINKED',$3,$4,$5::jsonb,$6,$7,now())`, [
        randomUUID(), priceId, actor.userId, "Approved BID MI price linked to its configured Razorpay Test Mode Plan ID; provider existence verification remains separate.",
        JSON.stringify({ planCode: price.planCode, interval: price.interval, amountMinor: price.amountMinor, currency: price.currency,
          razorpayPlanId: input.razorpayPlanId, approvalRef: input.approvalRef, commercialApprovalRef: input.commercialApprovalRef,
          providerEnvironment: "razorpay_test", locallyConsistent: true, providerVerified: false }),
        actor.ipAddress ?? null, actor.userAgent?.slice(0, 500) ?? null,
      ]);
      await client.query("COMMIT");
      return { id: priceId, planCode: price.planCode, interval: price.interval, status: "LINKED_UNVERIFIED", alreadyLinked: false };
    } catch (error) {
      await client.query("ROLLBACK");
      if (isUniqueConstraintViolation(error)) throw new PlanPricingConflictError("This provider Plan ID or active price mapping conflicts with another current record.");
      throw error;
    } finally {
      client.release();
    }
  }

  async getPriceForSync(priceId: string) {
    const result = await this.database.query<{
      id: string; planId: string; planCode: string; planName: string; interval: BillingInterval;
      amountMinor: number | null; currency: string; isApproved: boolean; razorpayPlanId: string | null;
      effectiveFrom: Date | null; effectiveUntil: Date | null; taxPolicy: Record<string, unknown> | null;
      approvalRef: string | null;
    }>(`SELECT pp.id,pp."planId",p.code AS "planCode",p.name AS "planName",pp.interval::text AS interval,
        pp."amountMinor",pp.currency,pp."isApproved",pp."razorpayPlanId",pp."effectiveFrom",pp."effectiveUntil",pp."taxPolicy",
        review."changePayload"->>'approvalRef' AS "approvalRef"
      FROM plan_prices pp
      JOIN plans p ON p.id=pp."planId"
      LEFT JOIN LATERAL (SELECT a."changePayload" FROM audit_logs a
        WHERE a."organizationId" IS NULL AND a."entityType"='PlanPrice' AND a."entityId"=pp.id
          AND a.action='PLATFORM_BILLING_PRICE_APPROVED'
        ORDER BY a."occurredAt" DESC,a.id DESC LIMIT 1) review ON true
      WHERE pp.id=$1`, [priceId]);
    return result.rows[0] ?? null;
  }

  async recordProviderSyncSuccess(input: {
    priceId: string;
    razorpayPlanId: string;
    approvalRef: string;
    actor: PlanPricingActor;
  }) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const target = await client.query<{ planCode: string; interval: BillingInterval; planId: string }>(`
        SELECT p.code AS "planCode",pp.interval::text AS interval,pp."planId"
        FROM plan_prices pp JOIN plans p ON p.id=pp."planId" WHERE pp.id=$1`, [input.priceId]);
      if (!target.rows[0]) throw new PlanPricingConflictError("Price record not found", 404);
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`${target.rows[0].planCode}:${target.rows[0].interval}`]);

      const duplicate = await client.query(`SELECT id FROM plan_prices WHERE "razorpayPlanId"=$1 AND id<>$2 LIMIT 1`, [input.razorpayPlanId, input.priceId]);
      if (duplicate.rowCount) throw new PlanPricingConflictError("This Razorpay Plan ID is already linked to another BID MI price.");

      const updated = await client.query(`
        UPDATE plan_prices
        SET "razorpayPlanId"=$2,
            "effectiveFrom"=COALESCE("effectiveFrom", now()),
            "updatedAt"=now()
        WHERE id=$1 AND "isApproved"=true AND ("razorpayPlanId" IS NULL OR "razorpayPlanId"=$2)
      `, [input.priceId, input.razorpayPlanId]);

      if (updated.rowCount !== 1) {
        throw new PlanPricingConflictError("Price record could not be updated or was already linked to a different provider plan.", 409);
      }

      await client.query(`INSERT INTO audit_logs
        (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
        VALUES ($1,NULL,'PlanPrice',$2,'PLATFORM_BILLING_PRICE_RAZORPAY_SYNCED',$3,$4,$5::jsonb,$6,$7,now())`, [
        randomUUID(), input.priceId, input.actor.userId,
        "Approved BID MI price synchronized with Razorpay Test Mode; provider plan verified and persisted.",
        JSON.stringify({
          razorpayPlanId: input.razorpayPlanId,
          approvalRef: input.approvalRef,
          providerEnvironment: "razorpay_test",
          providerVerified: true,
          synchronizedAt: new Date().toISOString(),
        }),
        input.actor.ipAddress ?? null, input.actor.userAgent?.slice(0, 500) ?? null,
      ]);

      await client.query("COMMIT");
      return { priceId: input.priceId, razorpayPlanId: input.razorpayPlanId, status: "SYNCED" };
    } catch (error) {
      await client.query("ROLLBACK");
      if (isUniqueConstraintViolation(error)) {
        throw new PlanPricingConflictError("This Razorpay Plan ID is already linked to another price.");
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

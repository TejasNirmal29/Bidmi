import type { Pool } from "pg";
import { pool } from "@/lib/prisma.mts";
import type { PlatformBillingListQueryType } from "./platform-billing.dto.mts";

function page(query: PlatformBillingListQueryType) {
  return { limit: query.limit, offset: query.offset, search: query.search?.trim() || null, status: query.status || null };
}

export class PlatformBillingRepository {
  constructor(private readonly database: Pool = pool) {}

  async getSummary() {
    const result = await this.database.query(`
      SELECT
        (SELECT count(*)::int FROM billing_customers) AS "billingCustomers",
        (SELECT count(*)::int FROM billing_customers WHERE "razorpayCustomerId" IS NOT NULL) AS "mappedBillingCustomers",
        (SELECT count(*)::int FROM organization_subscriptions WHERE status IN ('TRIALING','PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION')) AS "currentSubscriptions",
        (SELECT count(*)::int FROM organization_subscriptions WHERE status='PAST_DUE') AS "pastDueSubscriptions",
        (SELECT count(*)::int FROM billing_provider_operations WHERE product='BIDMI_CORE' AND (state IN ('PENDING','SUBMITTED','AMBIGUOUS','RECONCILIATION_REQUIRED') OR "reconciliationStatus"='PENDING')) AS "pendingProviderOperations",
        (SELECT count(*)::int FROM billing_provider_operations WHERE product='BIDMI_CORE' AND (state IN ('AMBIGUOUS','RECONCILIATION_REQUIRED') OR "reconciliationStatus" IN ('OPERATOR_REQUIRED','FAILED'))) AS "billingDiscrepancies",
        (SELECT count(*)::int FROM payment_transactions WHERE status='FAILED') AS "failedPayments",
        (SELECT count(*)::int FROM billing_webhook_events WHERE status IN ('RECEIVED','PROCESSING','FAILED','QUARANTINED')) AS "webhookAttention",
        (SELECT count(*)::int FROM organizations o WHERE o."deletedAt" IS NULL AND o.status='ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM organization_subscriptions s WHERE s."organizationId"=o.id AND s.status IN ('TRIALING','PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION'))) AS "legacyPlanOrganizations",
        (SELECT count(*)::int FROM organizations o LEFT JOIN billing_customers bc ON bc."organizationId"=o.id
          WHERE o."deletedAt" IS NULL AND o.status='ACTIVE' AND bc."razorpayCustomerId" IS NULL) AS "unmappedOrganizations"
    `);
    return result.rows[0];
  }

  async listOrganizations(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`
        SELECT o.id,o.name,o.slug,o.status::text AS "organizationStatus",p.code AS "planCode",p.name AS "planName",
          (bc.id IS NOT NULL) AS "billingCustomerExists",(bc."razorpayCustomerId" IS NOT NULL) AS "providerCustomerMapped",
          (s.id IS NOT NULL) AS "hasSubscription"
        FROM organizations o
        LEFT JOIN plans p ON p.id=o."planId"
        LEFT JOIN billing_customers bc ON bc."organizationId"=o.id
        LEFT JOIN LATERAL (SELECT id FROM organization_subscriptions sub WHERE sub."organizationId"=o.id
          AND sub.status IN ('TRIALING','PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION') ORDER BY sub."createdAt" DESC LIMIT 1) s ON true
        WHERE o."deletedAt" IS NULL AND ($1::text IS NULL OR o.status::text=$1)
          AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2)
        ORDER BY o.name,o.id LIMIT $3 OFFSET $4
      `, values),
      this.database.query(`SELECT count(*)::int AS total FROM organizations o LEFT JOIN plans p ON p.id=o."planId"
        WHERE o."deletedAt" IS NULL AND ($1::text IS NULL OR o.status::text=$1) AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2)`, values.slice(0, 2)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async listSubscriptions(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`
        SELECT s.id,s."organizationId",o.name AS "organizationName",o.slug AS "organizationSlug",
          s.status::text AS status,pp.interval::text AS interval,
          CASE WHEN pp."isApproved" THEN pp."amountMinor" ELSE NULL END AS "amountMinor",
          CASE WHEN pp."isApproved" THEN pp.currency ELSE NULL END AS currency,
          s."currentPeriodStart",s."currentPeriodEnd",s."cancelAtPeriodEnd",s.version,
          CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerStatus" ELSE NULL END AS "providerStatus",
          CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerPaidCount" ELSE NULL END AS "providerPaidCount",
          CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerTotalCount" ELSE NULL END AS "providerTotalCount",
          CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerChargeAt" ELSE NULL END AS "providerChargeAt",
          CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerSnapshotVerifiedAt" ELSE NULL END AS "providerSnapshotVerifiedAt",
          p.code AS "planCode",p.name AS "planName",
          (bc."razorpayCustomerId" IS NOT NULL) AS "providerCustomerMapped",
          (SELECT pt.status::text FROM payment_transactions pt WHERE pt."subscriptionId"=s.id ORDER BY pt."createdAt" DESC LIMIT 1) AS "latestPaymentStatus"
        FROM organization_subscriptions s
        JOIN organizations o ON o.id=s."organizationId"
        JOIN plan_prices pp ON pp.id=s."planPriceId"
        JOIN plans p ON p.id=pp."planId"
        LEFT JOIN billing_customers bc ON bc.id=s."billingCustomerId" AND bc."organizationId"=s."organizationId"
        WHERE ($1::text IS NULL OR s.status::text=$1)
          AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2)
        ORDER BY s."updatedAt" DESC,s.id LIMIT $3 OFFSET $4
      `, values),
      this.database.query(`SELECT count(*)::int AS total FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId" JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId"
        WHERE ($1::text IS NULL OR s.status::text=$1) AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2)`, values.slice(0, 2)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async getSubscriptionDetail(subscriptionId: string) {
    const result = await this.database.query(`
      SELECT s.id,s."organizationId",o.name AS "organizationName",o.slug AS "organizationSlug",o.status::text AS "organizationStatus",
        s.status::text AS status,pp.interval::text AS interval,
        CASE WHEN pp."isApproved" THEN pp."amountMinor" ELSE NULL END AS "amountMinor",
        CASE WHEN pp."isApproved" THEN pp.currency ELSE NULL END AS currency,
        s."currentPeriodStart",s."currentPeriodEnd",s."trialEndsAt",s."cancelAtPeriodEnd",s.version,s."createdAt",s."updatedAt",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerStatus" ELSE NULL END AS "providerStatus",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerPaidCount" ELSE NULL END AS "providerPaidCount",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerTotalCount" ELSE NULL END AS "providerTotalCount",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerChargeAt" ELSE NULL END AS "providerChargeAt",
        CASE WHEN s."providerSnapshotSubscriptionId"=s."razorpaySubscriptionId" THEN s."providerSnapshotVerifiedAt" ELSE NULL END AS "providerSnapshotVerifiedAt",
        p.code AS "planCode",p.name AS "planName",(bc."razorpayCustomerId" IS NOT NULL) AS "providerCustomerMapped"
      FROM organization_subscriptions s JOIN organizations o ON o.id=s."organizationId"
      JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId"
      LEFT JOIN billing_customers bc ON bc.id=s."billingCustomerId" AND bc."organizationId"=s."organizationId"
      WHERE s.id=$1
    `, [subscriptionId]);
    if (!result.rowCount) return null;
    const [history, payments, operations, audits] = await Promise.all([
      this.database.query(`SELECT id,"fromStatus"::text AS "fromStatus","toStatus"::text AS "toStatus",source,reason,"occurredAt" FROM subscription_history WHERE "subscriptionId"=$1 ORDER BY "occurredAt" DESC,id DESC LIMIT 100`, [subscriptionId]),
      this.database.query(`SELECT id,"amountMinor",currency,status::text AS status,"createdAt","updatedAt" FROM payment_transactions WHERE "subscriptionId"=$1 ORDER BY "createdAt" DESC,id DESC LIMIT 100`, [subscriptionId]),
      this.database.query(`SELECT id,product::text AS product,"operationType"::text AS "operationType","providerMode"::text AS "providerMode",state::text AS state,"reconciliationStatus","lastErrorCategory","attemptCount","createdAt","updatedAt" FROM billing_provider_operations WHERE "organizationId"=$1 AND product='BIDMI_CORE' ORDER BY "createdAt" DESC LIMIT 100`, [result.rows[0].organizationId]),
      this.database.query(`SELECT id,action,"entityType","entityId","occurredAt" FROM billing_audit_logs WHERE "organizationId"=$1 ORDER BY "occurredAt" DESC,id DESC LIMIT 100`, [result.rows[0].organizationId]),
    ]);
    return { ...result.rows[0], history: history.rows, payments: payments.rows, operations: operations.rows, auditEvents: audits.rows };
  }

  async listOperations(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT b.id,b."organizationId",o.name AS "organizationName",o.slug AS "organizationSlug",
        b.product::text AS product,b."operationType"::text AS "operationType",b."providerMode"::text AS "providerMode",
        b.state::text AS state,b."reconciliationStatus",b."lastErrorCategory",b."attemptCount",b."createdAt",b."updatedAt"
        FROM billing_provider_operations b JOIN organizations o ON o.id=b."organizationId"
        WHERE b.product='BIDMI_CORE' AND ($1::text IS NULL OR b.state::text=$1 OR b."reconciliationStatus"=$1)
          AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR b.id ILIKE $2)
        ORDER BY b."updatedAt" DESC,b.id LIMIT $3 OFFSET $4`, values),
      this.database.query(`SELECT count(*)::int AS total FROM billing_provider_operations b JOIN organizations o ON o.id=b."organizationId"
        WHERE b.product='BIDMI_CORE' AND ($1::text IS NULL OR b.state::text=$1 OR b."reconciliationStatus"=$1) AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR b.id ILIKE $2)`, values.slice(0, 2)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async getOperationDetail(operationId: string) {
    const result = await this.database.query(`SELECT b.id,b."organizationId",o.name AS "organizationName",o.slug AS "organizationSlug",
      b.product::text AS product,b."operationType"::text AS "operationType",b."providerMode"::text AS "providerMode",
      b.state::text AS state,b."reconciliationStatus",b."reconciliationNote",b."lastErrorCategory",b."attemptCount",b."createdAt",b."updatedAt",
      s.id AS "subscriptionId",s.status::text AS "subscriptionStatus"
      FROM billing_provider_operations b JOIN organizations o ON o.id=b."organizationId"
      LEFT JOIN organization_subscriptions s ON s."organizationId"=b."organizationId" AND s."razorpaySubscriptionId"=COALESCE(b."providerObjectId",b."targetProviderObjectId")
      WHERE b.id=$1 AND b.product='BIDMI_CORE' LIMIT 1`, [operationId]);
    return result.rows[0] ?? null;
  }

  async listPayments(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT pt.id,pt."razorpayPaymentId" AS "providerReference",pt."organizationId",o.name AS "organizationName",o.slug AS "organizationSlug",
        pt."subscriptionId",pt."amountMinor",pt.currency,pt.status::text AS status,pt."createdAt",pt."updatedAt",
        p.code AS "planCode",p.name AS "planName",pp.interval::text AS interval,
        s.status::text AS "subscriptionStatus",
        COALESCE(pt."providerPayload"->>'invoice_id', i."billingSnapshot"->'invoice'->>'providerInvoiceId') AS "razorpayInvoiceId",
        COALESCE(pt."providerPayload"->>'invoice_status', i."billingSnapshot"->'invoice'->>'providerInvoiceStatus') AS "razorpayInvoiceStatus",
        COALESCE(pt."providerPayload"->>'invoice_short_url', i."billingSnapshot"->'invoice'->>'providerInvoiceUrl', i."billingSnapshot"->'invoice'->>'razorpayUrl') AS "razorpayUrl",
        i.id AS "invoiceId",i."invoiceNumber",i.status::text AS "invoiceStatus",
        i."subtotalMinor" AS "invoiceSubtotalMinor",i."taxMinor" AS "invoiceTaxMinor",i."totalMinor" AS "invoiceTotalMinor",
        (i.id IS NOT NULL AND i.status::text IN ('ISSUED','PAID') AND i."documentStorageKey" IS NOT NULL AND i."documentSha256" IS NOT NULL) AS "invoiceDocumentAvailable",
        j.id AS "reconciliationJobId",j.status AS "reconciliationJobStatus",j."lastErrorCode" AS "reconciliationErrorCode",j."attemptCount" AS "reconciliationAttemptCount",
        'RECURRING_SUBSCRIPTION' AS "paymentType"
        FROM payment_transactions pt
        JOIN organizations o ON o.id=pt."organizationId"
        LEFT JOIN organization_subscriptions s ON s.id=pt."subscriptionId"
        LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
        LEFT JOIN plans p ON p.id=pp."planId"
        LEFT JOIN billing_invoices i ON i."paymentId"=pt.id
        LEFT JOIN billing_invoice_reconciliation_jobs j ON j."paymentId"=pt.id
        WHERE ($1::text IS NULL OR pt.status::text=$1) AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR pt.id ILIKE $2 OR pt."razorpayPaymentId" ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2 OR i."invoiceNumber" ILIKE $2)
        ORDER BY pt."createdAt" DESC,pt.id LIMIT $3 OFFSET $4`, values),
      this.database.query(`SELECT count(*)::int AS total
        FROM payment_transactions pt
        JOIN organizations o ON o.id=pt."organizationId"
        LEFT JOIN organization_subscriptions s ON s.id=pt."subscriptionId"
        LEFT JOIN plan_prices pp ON pp.id=s."planPriceId"
        LEFT JOIN plans p ON p.id=pp."planId"
        LEFT JOIN billing_invoices i ON i."paymentId"=pt.id
        WHERE ($1::text IS NULL OR pt.status::text=$1) AND ($2::text IS NULL OR o.name ILIKE $2 OR o.slug ILIKE $2 OR pt.id ILIKE $2 OR pt."razorpayPaymentId" ILIKE $2 OR p.name ILIKE $2 OR p.code ILIKE $2 OR i."invoiceNumber" ILIKE $2)`, values.slice(0, 2)),
    ]);
    const items = rows.rows.map((row) => {
      let safeUrl: string | null = null;
      if (typeof row.razorpayUrl === "string" && row.razorpayUrl.trim()) {
        try {
          const parsed = new URL(row.razorpayUrl.trim());
          if (parsed.protocol === "https:" && !parsed.username && !parsed.password) safeUrl = parsed.toString();
        } catch {
          safeUrl = null;
        }
      }
      return { ...row, razorpayUrl: safeUrl };
    });
    return { items, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async findIssuedInvoiceDocument(invoiceId: string) {
    const result = await this.database.query<{
      id: string;
      organizationId: string;
      invoiceNumber: string;
      documentStorageKey: string;
      documentSha256: string;
    }>(`
      SELECT id,"organizationId","invoiceNumber","documentStorageKey","documentSha256"
      FROM billing_invoices
      WHERE id=$1 AND status IN ('ISSUED','PAID')
        AND "invoiceNumber" IS NOT NULL AND "documentStorageKey" IS NOT NULL AND "documentSha256" IS NOT NULL
      LIMIT 1
    `, [invoiceId]);
    return result.rows[0] ?? null;
  }

  async listPlanChangeRequests(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT request.id,request."organizationId",organization.name AS "organizationName",
        organization.slug AS "organizationSlug",request."subscriptionId",request.status,
        request."fromPlanPriceId",request."toPlanPriceId",from_plan.code AS "fromPlanCode",
        from_price.interval::text AS "fromInterval",to_plan.code AS "toPlanCode",to_price.interval::text AS "toInterval",
        to_price."amountMinor" AS "toAmountMinor",to_price.currency AS "toCurrency",
        request."requestedByUserId",request."createdAt",request."updatedAt"
        FROM subscription_plan_change_requests request
        JOIN organizations organization ON organization.id=request."organizationId"
        JOIN plan_prices from_price ON from_price.id=request."fromPlanPriceId"
        JOIN plans from_plan ON from_plan.id=from_price."planId"
        JOIN plan_prices to_price ON to_price.id=request."toPlanPriceId"
        JOIN plans to_plan ON to_plan.id=to_price."planId"
        WHERE ($1::text IS NULL OR request.status=$1)
          AND ($2::text IS NULL OR organization.name ILIKE $2 OR organization.slug ILIKE $2 OR request.id ILIKE $2)
        ORDER BY CASE request.status WHEN 'REQUESTED' THEN 0 WHEN 'APPROVED' THEN 1 WHEN 'PROCESSING' THEN 2 ELSE 3 END,
          request."createdAt" DESC,request.id LIMIT $3 OFFSET $4`, values),
      this.database.query(`SELECT count(*)::int AS total FROM subscription_plan_change_requests request
        JOIN organizations organization ON organization.id=request."organizationId"
        WHERE ($1::text IS NULL OR request.status=$1)
          AND ($2::text IS NULL OR organization.name ILIKE $2 OR organization.slug ILIKE $2 OR request.id ILIKE $2)`, values.slice(0, 2)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async listWebhooks(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT id,"eventType",status::text AS status,"attemptCount","lastErrorCode","diagnosticsCode","receivedAt","lastAttemptAt","processedAt","updatedAt"
        FROM billing_webhook_events WHERE ($1::text IS NULL OR status::text=$1) AND ($2::text IS NULL OR "eventType" ILIKE $2 OR id ILIKE $2)
        ORDER BY "receivedAt" DESC,id LIMIT $3 OFFSET $4`, values),
      this.database.query(`SELECT count(*)::int AS total FROM billing_webhook_events WHERE ($1::text IS NULL OR status::text=$1) AND ($2::text IS NULL OR "eventType" ILIKE $2 OR id ILIKE $2)`, values.slice(0, 2)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async listReconciliationRuns(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.status, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT id,status::text AS status,"scannedCount","mismatchCount","failureCode","startedAt","completedAt" FROM reconciliation_runs WHERE $1::text IS NULL OR status::text=$1 ORDER BY "startedAt" DESC,id LIMIT $2 OFFSET $3`, values),
      this.database.query(`SELECT count(*)::int AS total FROM reconciliation_runs WHERE $1::text IS NULL OR status::text=$1`, values.slice(0, 1)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }

  async listAudit(query: PlatformBillingListQueryType) {
    const q = page(query);
    const values = [q.search ? `%${q.search}%` : null, q.limit, q.offset];
    const [rows, count] = await Promise.all([
      this.database.query(`SELECT events.id,events.action,events."entityType",events."entityId",events."occurredAt",events."organizationName",events."organizationSlug",events.details
        FROM (
          SELECT a.id,a.action,a."entityType",a."entityId",a."occurredAt",o.name AS "organizationName",o.slug AS "organizationSlug",
            CASE WHEN a.action='TRIAL_ACTIVATION_UNAVAILABLE' THEN a.details ELSE NULL::jsonb END AS details
          FROM billing_audit_logs a JOIN organizations o ON o.id=a."organizationId"
          UNION ALL
          SELECT a.id,a.action,a."entityType",a."entityId",a."occurredAt",NULL::text AS "organizationName",NULL::text AS "organizationSlug",NULL::jsonb AS details
          FROM audit_logs a
          WHERE a."organizationId" IS NULL AND a."entityType"='PlanPrice'
            AND a.action IN ('PLATFORM_BILLING_PRICE_DRAFT_CREATED','PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED',
              'PLATFORM_BILLING_PRICE_APPROVED','PLATFORM_BILLING_PRICE_REJECTED','PLATFORM_BILLING_PRICE_PROVIDER_LINKED')
        ) events
        WHERE $1::text IS NULL OR events.action ILIKE $1 OR events."entityType" ILIKE $1
          OR events."organizationName" ILIKE $1 OR events."organizationSlug" ILIKE $1
        ORDER BY events."occurredAt" DESC,events.id LIMIT $2 OFFSET $3`, values),
      this.database.query(`SELECT count(*)::int AS total FROM (
          SELECT a.action,a."entityType",o.name AS "organizationName",o.slug AS "organizationSlug"
          FROM billing_audit_logs a JOIN organizations o ON o.id=a."organizationId"
          UNION ALL
          SELECT a.action,a."entityType",NULL::text AS "organizationName",NULL::text AS "organizationSlug"
          FROM audit_logs a
          WHERE a."organizationId" IS NULL AND a."entityType"='PlanPrice'
            AND a.action IN ('PLATFORM_BILLING_PRICE_DRAFT_CREATED','PLATFORM_BILLING_PRICE_DRAFT_SUBMITTED',
              'PLATFORM_BILLING_PRICE_APPROVED','PLATFORM_BILLING_PRICE_REJECTED','PLATFORM_BILLING_PRICE_PROVIDER_LINKED')
        ) events
        WHERE $1::text IS NULL OR events.action ILIKE $1 OR events."entityType" ILIKE $1
          OR events."organizationName" ILIKE $1 OR events."organizationSlug" ILIKE $1`, values.slice(0, 1)),
    ]);
    return { items: rows.rows, total: count.rows[0]?.total ?? 0, limit: q.limit, offset: q.offset };
  }
}

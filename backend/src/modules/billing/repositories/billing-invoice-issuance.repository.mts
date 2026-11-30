import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

export interface InvoicePaymentContext {
  organizationId: string;
  paymentId: string;
  providerPaymentId: string;
  providerInvoiceId?: string | null;
  providerInvoiceUrl?: string | null;
  providerInvoiceStatus?: string | null;
  paymentAmountMinor: number;
  currency: string;
  subscriptionId: string;
  providerSubscriptionId: string;
  providerOrderId?: string | null;
  paymentPurpose: "PURCHASE" | "RENEWAL" | "UPGRADE" | "UNKNOWN";
  executionClass: string;
  historicalProfileVerified: boolean;
  taxContext: { approvalRef: string; classification: string; placeOfSupplyCode: string; treatment: "IGST" | "CGST_SGST"; effectiveFrom: string; effectiveUntil: string | null } | null;
  upgradeContext?: Record<string, unknown> | null;
  servicePeriodStart?: Date | null;
  servicePeriodEnd?: Date | null;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  planPriceId: string;
  planCode: string;
  planName?: string | null;
  interval: "MONTH" | "YEAR";
  priceVersion: number;
  priceAmountMinor: number;
  priceCurrency: string;
  customer: {
    legalName: string;
    address: string;
    city: string;
    state: string;
    postalCode: string;
    gstin: string | null;
    historicalProfileVerified: boolean;
  };
}

export interface InvoiceDraftInput {
  context: InvoicePaymentContext;
  invoiceNumber: string;
  billingSnapshot: Record<string, unknown>;
  taxBreakdown: Record<string, unknown>;
  subtotalMinor: number;
  taxMinor: number;
  totalMinor: number;
}

export class BillingInvoiceConflictError extends Error {
  constructor(message = "Invoice payment identity or immutable snapshot conflicts with an existing record") { super(message); this.name = "BillingInvoiceConflictError"; }
}

export class PostgresBillingInvoiceIssuanceRepository {
  constructor(private readonly pool: Pool) {}

  async findVerifiedPayment(organizationId: string, paymentId: string): Promise<InvoicePaymentContext | null> {
    const result = await this.pool.query<any>(`
      SELECT pt."organizationId",pt.id AS "paymentId",pt."razorpayPaymentId" AS "providerPaymentId",
        c.snapshot->'payment'->>'providerInvoiceId' AS "providerInvoiceId",
        c.snapshot->'payment'->>'providerInvoiceUrl' AS "providerInvoiceUrl",
        c.snapshot->'payment'->>'providerInvoiceStatus' AS "providerInvoiceStatus",
        pt."amountMinor" AS "paymentAmountMinor",pt.currency,pt."subscriptionId",
        c."providerSubscriptionId",c."providerOrderId",c.purpose AS "paymentPurpose",c."executionClass",
        c.snapshot->'organization'->>'historicalProfileVerified' AS "historicalProfileVerified",
        c.snapshot->'taxContext' AS "taxContext",c.snapshot->'upgrade' AS "upgradeContext",
        c."servicePeriodStart",c."servicePeriodEnd",
        pp.id AS "planPriceId",p.code AS "planCode",p.name AS "planName",
        pp.interval::text AS interval,pp.version AS "priceVersion",pp."amountMinor" AS "priceAmountMinor",pp.currency AS "priceCurrency",
        c.snapshot->'organization'->>'legalName' AS "customerLegalName",
        c.snapshot->'organization'->>'address' AS "customerAddress",c.snapshot->'organization'->>'city' AS "customerCity",
        c.snapshot->'organization'->>'state' AS "customerState",c.snapshot->'organization'->>'postalCode' AS "customerPostalCode",
        c.snapshot->'organization'->>'gstin' AS "customerGstin"
      FROM payment_transactions pt
      JOIN organization_subscriptions s ON s.id=pt."subscriptionId" AND s."organizationId"=pt."organizationId"
      JOIN billing_payment_contexts c ON c."paymentId"=pt.id AND c."organizationId"=pt."organizationId"
      JOIN plan_prices pp ON pp.id=c."planPriceId"
      JOIN plans p ON p.id=pp."planId"
      WHERE pt.id=$1 AND pt."organizationId"=$2 AND pt.status='SUCCEEDED'
        AND pt."razorpayPaymentId" IS NOT NULL AND c."providerSubscriptionId" IS NOT NULL
        AND pp."isApproved"=true AND pp."razorpayPlanId" IS NOT NULL
        AND c."providerPlanId"=pp."razorpayPlanId"
        AND c."providerPaymentId"=pt."razorpayPaymentId"
        AND c.snapshot->'payment'->>'capturedAmountMinor'=pt."amountMinor"::text
        AND c.snapshot->'payment'->>'currency'=pt.currency
        AND c.snapshot->'payment'->>'capturedAt' IS NOT NULL
        AND c."servicePeriodStart" IS NOT NULL AND c."servicePeriodEnd" IS NOT NULL
        AND c.snapshot->'payment'->>'purpose'=c.purpose
        AND c.purpose IN ('PURCHASE','RENEWAL')
        AND c.snapshot->'organization'->>'historicalProfileVerified'='true'
        AND pp."amountMinor"=pt."amountMinor" AND pp.currency=pt.currency
    `, [paymentId, organizationId]);
    const row = result.rows[0];
    if (!row) {
      const paymentExists = await this.pool.query(`SELECT 1 FROM payment_transactions WHERE id=$1 AND "organizationId"=$2 AND status='SUCCEEDED'`, [paymentId, organizationId]);
      if (paymentExists.rowCount) throw new Error("HISTORICAL_PAYMENT_CONTEXT_PENDING");
      return null;
    }
    return {
      ...row,
      historicalProfileVerified: row.historicalProfileVerified === "true",
      taxContext: row.taxContext && typeof row.taxContext === "object" ? row.taxContext : null,
      upgradeContext: row.upgradeContext && typeof row.upgradeContext === "object" ? row.upgradeContext : null,
      customer: {
        legalName: row.customerLegalName,
        address: row.customerAddress ?? "",
        city: row.customerCity ?? "",
        state: row.customerState ?? "",
        postalCode: row.customerPostalCode ?? "",
        gstin: row.customerGstin,
        historicalProfileVerified: row.historicalProfileVerified === "true",
      },
    } as InvoicePaymentContext;
  }

  async findByPayment(organizationId: string, paymentId: string) {
    const result = await this.pool.query<{
      id: string; organizationId: string; subscriptionId: string; invoiceNumber: string | null; status: string;
      currency: string; subtotalMinor: number; taxMinor: number | null; totalMinor: number;
      billingSnapshot: Record<string, unknown>; taxBreakdown: Record<string, unknown> | null;
      issuedAt: Date | null; documentStorageKey: string | null; documentSha256: string | null;
    }>(`SELECT id,"organizationId","subscriptionId","invoiceNumber",status::text AS status,currency,"subtotalMinor","taxMinor","totalMinor","billingSnapshot","taxBreakdown","issuedAt","documentStorageKey","documentSha256"
       FROM billing_invoices WHERE "organizationId"=$1 AND "paymentId"=$2`, [organizationId, paymentId]);
    return result.rows[0] ?? null;
  }

  async createDraft(input: InvoiceDraftInput) {
    if (input.subtotalMinor <= 0 || input.taxMinor < 0 || input.subtotalMinor + input.taxMinor !== input.totalMinor || input.totalMinor !== input.context.paymentAmountMinor) {
      throw new BillingInvoiceConflictError("Invoice totals do not match the verified provider payment");
    }
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const verified = await client.query<{ paymentStatus: string; organizationId: string; subscriptionId: string; amountMinor: number; currency: string; priceId: string; priceAmountMinor: number; priceCurrency: string; approved: boolean; providerPaymentId: string | null; persistedProviderPlanId: string | null; providerPlanId: string | null; contextPurpose: string; contextExecutionClass: string; contextSnapshot: Record<string, any> }>(`
        SELECT pt.status::text AS "paymentStatus",pt."organizationId",pt."subscriptionId",pt."amountMinor",pt.currency,
          pt."razorpayPaymentId" AS "providerPaymentId",c."providerPlanId" AS "persistedProviderPlanId",
          pp."razorpayPlanId" AS "providerPlanId",pp.id AS "priceId",pp."amountMinor" AS "priceAmountMinor",pp.currency AS "priceCurrency",pp."isApproved" AS approved
          ,c.purpose AS "contextPurpose",c."executionClass" AS "contextExecutionClass",c.snapshot AS "contextSnapshot"
        FROM payment_transactions pt
        JOIN organization_subscriptions s ON s.id=pt."subscriptionId" AND s."organizationId"=pt."organizationId"
        JOIN billing_payment_contexts c ON c."paymentId"=pt.id AND c."organizationId"=pt."organizationId"
        JOIN plan_prices pp ON pp.id=c."planPriceId"
        WHERE pt.id=$1 AND pt."organizationId"=$2 AND s.id=$3 AND pp.id=$4
        FOR UPDATE OF pt,s
      `, [input.context.paymentId, input.context.organizationId, input.context.subscriptionId, input.context.planPriceId]);
      const row = verified.rows[0];
      if (!row || row.paymentStatus !== "SUCCEEDED" || row.organizationId !== input.context.organizationId ||
        row.subscriptionId !== input.context.subscriptionId || row.amountMinor !== input.totalMinor || row.amountMinor !== row.priceAmountMinor ||
        row.currency !== input.context.currency || row.currency !== row.priceCurrency || row.providerPaymentId !== input.context.providerPaymentId ||
        !row.providerPlanId || row.persistedProviderPlanId !== row.providerPlanId || !row.approved || row.contextPurpose !== input.context.paymentPurpose ||
        row.contextExecutionClass !== input.context.executionClass || row.contextSnapshot?.payment?.capturedAmountMinor !== row.amountMinor ||
        row.contextSnapshot?.payment?.currency !== row.currency || row.contextSnapshot?.organization?.historicalProfileVerified !== true) {
        throw new BillingInvoiceConflictError("Only a matching persisted successful BID MI subscription payment can be invoiced");
      }
      const prior = await client.query<{ id: string; organizationId: string; subscriptionId: string; invoiceNumber: string | null; status: string; billingSnapshot: Record<string, unknown>; totalMinor: number }>(`
        SELECT id,"organizationId","subscriptionId","invoiceNumber",status::text AS status,"billingSnapshot","totalMinor"
        FROM billing_invoices WHERE "paymentId"=$1 FOR UPDATE
      `, [input.context.paymentId]);
      if (prior.rowCount) {
        const existing = prior.rows[0]!;
        if (existing.organizationId !== input.context.organizationId || existing.subscriptionId !== input.context.subscriptionId ||
          existing.totalMinor !== input.totalMinor || stableJson(existing.billingSnapshot) !== stableJson(input.billingSnapshot)) {
          throw new BillingInvoiceConflictError();
        }
        await client.query("COMMIT");
        return existing;
      }
      const id = randomUUID();
      const inserted = await client.query(`INSERT INTO billing_invoices
        (id,"organizationId","subscriptionId","paymentId","invoiceNumber",status,currency,"subtotalMinor","taxMinor","totalMinor","taxBreakdown","billingSnapshot","createdAt")
        VALUES ($1,$2,$3,$4,$5,'DRAFT',$6,$7,$8,$9,$10::jsonb,$11::jsonb,now()) ON CONFLICT ("paymentId") DO NOTHING
        RETURNING id,"organizationId","subscriptionId","invoiceNumber",status::text AS status,"billingSnapshot","totalMinor"`,
      [id, input.context.organizationId, input.context.subscriptionId, input.context.paymentId, input.invoiceNumber, input.context.currency, input.subtotalMinor, input.taxMinor, input.totalMinor, JSON.stringify(input.taxBreakdown), JSON.stringify(input.billingSnapshot)]);
      if (inserted.rowCount !== 1) {
        const raced = await client.query<{ id: string; organizationId: string; subscriptionId: string; invoiceNumber: string | null; status: string; billingSnapshot: Record<string, unknown>; totalMinor: number }>(`SELECT id,"organizationId","subscriptionId","invoiceNumber",status::text AS status,"billingSnapshot","totalMinor" FROM billing_invoices WHERE "paymentId"=$1 FOR UPDATE`, [input.context.paymentId]);
        const existing = raced.rows[0];
        if (!existing || existing.organizationId !== input.context.organizationId || existing.subscriptionId !== input.context.subscriptionId || existing.totalMinor !== input.totalMinor || stableJson(existing.billingSnapshot) !== stableJson(input.billingSnapshot)) throw new BillingInvoiceConflictError();
        await client.query("COMMIT");
        return existing;
      }
      await client.query("COMMIT");
      return inserted.rows[0];
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async claim(invoiceId: string, organizationId: string, leaseMs = 120_000): Promise<
    | { kind: "CLAIMED"; token: string; invoice: { id: string; invoiceNumber: string; billingSnapshot: Record<string, unknown> } }
    | { kind: "ISSUED"; invoice: { invoiceNumber: string; documentStorageKey: string; documentSha256: string } }
    | { kind: "BUSY" }
    | { kind: "MISSING" }
  > {
    const token = randomUUID();
    const result = await this.pool.query<{ id: string; invoiceNumber: string; billingSnapshot: Record<string, unknown>; status: string; documentStorageKey: string | null; documentSha256: string | null }>(`
      UPDATE billing_invoices SET "issuanceLeaseToken"=$3,"issuanceLeaseExpiresAt"=now()+($4::int * interval '1 millisecond'),
        "issuanceAttemptCount"="issuanceAttemptCount"+1,"issuanceErrorCode"=NULL
      WHERE id=$1 AND "organizationId"=$2 AND status='DRAFT'
        AND ("issuanceLeaseToken" IS NULL OR "issuanceLeaseExpiresAt"<=now())
      RETURNING id,"invoiceNumber","billingSnapshot",status::text AS status,"documentStorageKey","documentSha256"
    `, [invoiceId, organizationId, token, leaseMs]);
    if (result.rowCount) {
      const row = result.rows[0]!;
      return { kind: "CLAIMED", token, invoice: { id: row.id, invoiceNumber: row.invoiceNumber, billingSnapshot: row.billingSnapshot } };
    }
    const existing = await this.pool.query<{ status: string; invoiceNumber: string | null; documentStorageKey: string | null; documentSha256: string | null }>(`
      SELECT status::text AS status,"invoiceNumber","documentStorageKey","documentSha256" FROM billing_invoices WHERE id=$1 AND "organizationId"=$2
    `, [invoiceId, organizationId]);
    if (!existing.rowCount) return { kind: "MISSING" as const };
    if (["ISSUED", "PAID"].includes(existing.rows[0]!.status) && existing.rows[0]!.documentStorageKey && existing.rows[0]!.documentSha256) {
      const row = existing.rows[0]!;
      if (row.invoiceNumber && row.documentStorageKey && row.documentSha256) return { kind: "ISSUED", invoice: { invoiceNumber: row.invoiceNumber, documentStorageKey: row.documentStorageKey, documentSha256: row.documentSha256 } };
    }
    return { kind: "BUSY" as const };
  }

  async markIssued(input: { invoiceId: string; organizationId: string; leaseToken: string; storageKey: string; sha256: string; issuedAt: Date }) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<{ id: string; totalMinor: number; currency: string }>(`UPDATE billing_invoices SET status='ISSUED',"documentStorageKey"=$4,"documentSha256"=$5,"issuedAt"=$6,
          "issuanceLeaseToken"=NULL,"issuanceLeaseExpiresAt"=NULL,"issuanceErrorCode"=NULL
        WHERE id=$1 AND "organizationId"=$2 AND "issuanceLeaseToken"=$3 AND status='DRAFT'
        RETURNING id,"totalMinor",currency`,
      [input.invoiceId, input.organizationId, input.leaseToken, input.storageKey, input.sha256, input.issuedAt]);
      if (result.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      const row = result.rows[0]!;
      await client.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,'CORE_INVOICE_ISSUED','BillingInvoice',$3,$4::jsonb,$5)`,
      [randomUUID(), input.organizationId, row.id, JSON.stringify({ totalMinor: row.totalMinor, currency: row.currency, documentSha256: input.sha256 }), input.issuedAt]);
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async markFailed(input: { invoiceId: string; organizationId: string; leaseToken: string; errorCode: string }) {
    await this.pool.query(`UPDATE billing_invoices SET "issuanceLeaseToken"=NULL,"issuanceLeaseExpiresAt"=NULL,"issuanceErrorCode"=$4
      WHERE id=$1 AND "organizationId"=$2 AND "issuanceLeaseToken"=$3 AND status='DRAFT'`,
    [input.invoiceId, input.organizationId, input.leaseToken, input.errorCode]);
  }

  async findIssuedDocument(organizationId: string, invoiceId: string) {
    const result = await this.pool.query<{ id: string; invoiceNumber: string; documentStorageKey: string; documentSha256: string }>(`
      SELECT id,"invoiceNumber","documentStorageKey","documentSha256" FROM billing_invoices
      WHERE id=$1 AND "organizationId"=$2 AND status IN ('ISSUED','PAID')
        AND "invoiceNumber" IS NOT NULL AND "documentStorageKey" IS NOT NULL AND "documentSha256" IS NOT NULL
    `, [invoiceId, organizationId]);
    return result.rows[0] ?? null;
  }
}

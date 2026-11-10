import type { Pool } from "pg";
import type { ApprovedInvoiceJurisdiction, InvoiceNumberAllocator } from "../services/billing-invoice-issuance.service.mts";
import type { InvoicePaymentContext } from "./billing-invoice-issuance.repository.mts";

export class PostgresInvoiceNumberAllocator implements InvoiceNumberAllocator {
  constructor(private readonly pool: Pool) {}

  async allocate(input: { context: InvoicePaymentContext; issuedAt: Date; approvedNumberingReference: string }): Promise<string> {
    const result = await this.pool.query<{ prefix: string; numberFormat: string; allocated: string }>(`
      UPDATE billing_invoice_number_series
      SET "nextValue"="nextValue"+1,"updatedAt"=now()
      WHERE "approvalRef"=$1 AND "isApproved"=true AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=$2
        AND ("effectiveUntil" IS NULL OR "effectiveUntil">$2)
      RETURNING prefix,"numberFormat",("nextValue"-1)::text AS allocated
    `, [input.approvedNumberingReference, input.issuedAt]);
    const series = result.rows[0];
    if (!series) throw new Error("INVOICE_NUMBER_POLICY_PENDING");
    if (!series.numberFormat.includes("{prefix}") || !series.numberFormat.includes("{year}") || !series.numberFormat.includes("{number}")) {
      throw new Error("INVOICE_NUMBER_FORMAT_INVALID");
    }
    const serial = BigInt(series.allocated);
    if (serial <= 0n) throw new Error("INVOICE_NUMBER_SEQUENCE_INVALID");
    return series.numberFormat.replaceAll("{prefix}", series.prefix)
      .replaceAll("{year}", String(input.issuedAt.getUTCFullYear()))
      .replaceAll("{number}", serial.toString().padStart(6, "0"));
  }
}

export class PostgresInvoiceJurisdictionResolver {
  constructor(private readonly pool: Pool) {}

  async resolve(context: InvoicePaymentContext): Promise<ApprovedInvoiceJurisdiction> {
    const result = await this.pool.query<{
      approvalRef: string; classification: string; placeOfSupplyCode: string; treatment: string;
    }>(`
      SELECT "approvalRef",classification,"placeOfSupplyCode",treatment
      FROM billing_tax_jurisdiction_policies
      WHERE "organizationId"=$1 AND "isApproved"=true AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now()
        AND ("effectiveUntil" IS NULL OR "effectiveUntil">now())
      ORDER BY "effectiveFrom" DESC, "createdAt" DESC LIMIT 2
    `, [context.organizationId]);
    const row = result.rows[0];
    if (result.rows.length !== 1 || !row || !row.approvalRef.trim() || !row.classification.trim() || !row.placeOfSupplyCode.trim() || !["IGST", "CGST_SGST"].includes(row.treatment)) {
      throw new Error("TAX_JURISDICTION_POLICY_PENDING");
    }
    return {
      applicable: true,
      approvalRef: row.approvalRef,
      classification: row.classification,
      placeOfSupplyCode: row.placeOfSupplyCode,
      treatment: row.treatment as "IGST" | "CGST_SGST",
    };
  }
}

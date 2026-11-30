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
    const productionMode = process.env.BILLING_MODE === "live";
    if (!series.numberFormat.includes("{prefix}") || !series.numberFormat.includes(productionMode ? "{fy}" : "{number}") || !series.numberFormat.includes("{number}")) {
      throw new Error("INVOICE_NUMBER_FORMAT_INVALID");
    }
    const serial = BigInt(series.allocated);
    if (serial <= 0n) throw new Error("INVOICE_NUMBER_SEQUENCE_INVALID");
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "numeric" }).formatToParts(input.issuedAt);
    const year = Number(parts.find((part) => part.type === "year")?.value);
    const month = Number(parts.find((part) => part.type === "month")?.value);
    if (!Number.isInteger(year) || !Number.isInteger(month)) throw new Error("INVOICE_NUMBER_DATE_INVALID");
    const fyStart = month >= 4 ? year : year - 1;
    const financialYear = `${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)}`;
    const allocatedNumber = series.numberFormat.replaceAll("{prefix}", series.prefix)
      .replaceAll("{fy}", financialYear)
      .replaceAll("{year}", String(year))
      .replaceAll("{number}", serial.toString().padStart(6, "0"));
    if (productionMode && allocatedNumber.length > 16) {
      throw new Error(`INVOICE_NUMBER_EXCEEDS_LEGAL_LIMIT: Generated invoice number "${allocatedNumber}" (${allocatedNumber.length} chars) exceeds CGST Rule 46(b) maximum length of 16 characters.`);
    }
    return allocatedNumber;
  }
}

export class PostgresInvoiceJurisdictionResolver {
  constructor(private readonly pool: Pool) {}

  async resolve(context: InvoicePaymentContext): Promise<ApprovedInvoiceJurisdiction> {
    const row = context.taxContext;
    if (!row || !row.approvalRef.trim() || !row.classification.trim() || !row.placeOfSupplyCode.trim() || !["IGST", "CGST_SGST"].includes(row.treatment)) {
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

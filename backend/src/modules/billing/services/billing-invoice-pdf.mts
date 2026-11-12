import PDFDocument from "pdfkit";
import type { BillingInvoiceDocumentRenderer } from "./billing-invoice-issuance.service.mts";

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invoice snapshot section is invalid");
  return value as Record<string, unknown>;
}

function money(minor: unknown, currency: unknown): string {
  if (!Number.isSafeInteger(minor) || typeof currency !== "string") throw new TypeError("Invoice amount is invalid");
  const value = minor as number;
  const whole = Math.floor(value / 100);
  const paise = String(value % 100).padStart(2, "0");
  return `${currency} ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(whole)}.${paise}`;
}

export class PdfKitBillingInvoiceRenderer implements BillingInvoiceDocumentRenderer {
  render(snapshot: Record<string, unknown>): Promise<Buffer> {
    const invoice = record(snapshot.invoice);
    const supplier = record(snapshot.supplier);
    const customer = record(snapshot.customer);
    const subscription = record(snapshot.subscription);
    const payment = record(snapshot.payment);
    const tax = record(snapshot.tax);
    const document = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Tax Invoice ${String(invoice.number ?? "")}`, Author: String(supplier.legalName ?? "") } });
    const chunks: Buffer[] = [];
    return new Promise((resolve, reject) => {
      document.on("data", (chunk: Buffer) => chunks.push(chunk));
      document.on("error", reject);
      document.on("end", () => resolve(Buffer.concat(chunks)));
      const issueDate = new Date(String(invoice.date));
      if (!Number.isFinite(issueDate.getTime())) return reject(new TypeError("Invoice date is invalid"));
      document.info.CreationDate = issueDate;
      document.fontSize(18).text("TAX INVOICE", { align: "center" });
      document.moveDown(0.6).fontSize(10).text(`Invoice No: ${String(invoice.number)}`);
      document.text(`Invoice date: ${issueDate.toISOString().slice(0, 10)}`);
      document.moveDown().fontSize(12).text("Supplier", { underline: true });
      document.fontSize(10).text(String(supplier.legalName)).text(String(supplier.address)).text(`GSTIN: ${String(supplier.gstin)}`);
      document.moveDown().fontSize(12).text("Bill to", { underline: true });
      document.fontSize(10).text(String(customer.legalName)).text(String(customer.address)).text(`${String(customer.city)}, ${String(customer.state)} ${String(customer.postalCode)}`);
      if (customer.gstin) document.text(`GSTIN: ${String(customer.gstin)}`);
      document.moveDown().fontSize(12).text("Subscription", { underline: true });
      document.fontSize(10).text(`${String(subscription.planCode)} / ${String(subscription.interval)}`);
      document.text(`Subscription reference: ${String(subscription.providerSubscriptionId)}`);
      document.text(`Payment reference: ${String(payment.providerPaymentId)}`);
      document.text(`Place of supply: ${String(tax.placeOfSupplyCode)} | Classification: ${String(tax.classification)}`);
      document.moveDown().fontSize(10);
      const ratePct = Number(tax.rateBasisPoints) / 100;
      document.text(`Taxable value (excl. GST): ${money(tax.taxableBaseMinor, payment.currency)}`);
      if (tax.treatment === "IGST") document.text(`IGST @ ${ratePct}%: ${money(tax.igstMinor, payment.currency)}`);
      else {
        const halfPct = ratePct / 2;
        document.text(`CGST @ ${halfPct}%: ${money(tax.cgstMinor, payment.currency)}`);
        document.text(`SGST @ ${halfPct}%: ${money(tax.sgstMinor, payment.currency)}`);
      }
      document.moveDown(0.4).fontSize(12).text(`Total paid (incl. ${ratePct}% GST): ${money(tax.totalPaidMinor, payment.currency)}`, { align: "right" });
      document.end();
    });
  }
}

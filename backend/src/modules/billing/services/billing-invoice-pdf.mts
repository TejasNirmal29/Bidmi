import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import type { BillingInvoiceDocumentRenderer } from "./billing-invoice-issuance.service.mts";

const BRAND_PRIMARY = "#4C1D95";
const BRAND_ACCENT = "#722ED1";
const INK_DARK = "#111827";
const INK_MUTED = "#4B5563";
const BORDER_SUBTLE = "#E5E7EB";
const SURFACE_SUBTLE = "#F9FAFB";
const DANGER_BG = "#FEF2F2";
const DANGER_BORDER = "#FCA5A5";
const DANGER_TEXT = "#B91C1C";
const SUCCESS_TEXT = "#15803D";

function resolveLogoPath(): string | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, "../../../../../frontend/public/logo.png"),
    path.resolve(process.cwd(), "../frontend/public/logo.png"),
    path.resolve(process.cwd(), "frontend/public/logo.png"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invoice snapshot section is invalid");
  return value as Record<string, unknown>;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function money(minor: unknown, currency: unknown): string {
  if (!Number.isSafeInteger(minor) || typeof currency !== "string") throw new TypeError("Invoice amount is invalid");
  const value = minor as number;
  const whole = Math.floor(value / 100);
  const paise = String(value % 100).padStart(2, "0");
  return `${currency} ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(whole)}.${paise}`;
}

function formatIstDate(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  return `${year}-${month}-${day} (IST)`;
}

function parseOptionalDate(value: unknown): Date | null {
  if (typeof value !== "string" && !(value instanceof Date)) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function formatIntervalLabel(interval: unknown): string {
  if (interval === "MONTH") return "Monthly";
  if (interval === "YEAR") return "Annual";
  return optionalText(interval) ?? "Subscription";
}

function formatPlanLabel(subscription: Record<string, unknown>): string {
  const planName = optionalText(subscription.planName);
  const planCode = optionalText(subscription.planCode);
  if (planName && planCode && planName.toUpperCase() !== planCode.toUpperCase()) {
    return `${planName} (${planCode})`;
  }
  return planName ?? planCode ?? "BID MI Subscription";
}

export class PdfKitBillingInvoiceRenderer implements BillingInvoiceDocumentRenderer {
  render(snapshot: Record<string, unknown>): Promise<Buffer> {
    const invoice = record(snapshot.invoice);
    const supplier = record(snapshot.supplier);
    const customer = record(snapshot.customer);
    const subscription = record(snapshot.subscription);
    const payment = record(snapshot.payment);
    const tax = record(snapshot.tax);

    const invoiceNumber = String(invoice.number ?? "");
    const supplierLegalName = String(supplier.legalName ?? "");
    const issueDate = new Date(String(invoice.date));
    if (!Number.isFinite(issueDate.getTime())) {
      return Promise.reject(new TypeError("Invoice date is invalid"));
    }

    const isTestEnvironment = Boolean(
      invoice.testMode ||
      (process.env.BILLING_MODE && process.env.BILLING_MODE !== "live") ||
      invoiceNumber.includes("LOCAL") ||
      invoiceNumber.includes("TEST"),
    );

    const document = new PDFDocument({
      size: "A4",
      margin: 44,
      info: {
        Title: `${isTestEnvironment ? "Test Invoice" : "Tax Invoice"} ${invoiceNumber}`,
        Author: supplierLegalName || "BID MI",
        Subject: `BID MI Subscription Invoice ${invoiceNumber}`,
      },
    });

    const chunks: Buffer[] = [];
    return new Promise((resolve, reject) => {
      document.on("data", (chunk: Buffer) => chunks.push(chunk));
      document.on("error", reject);
      document.on("end", () => resolve(Buffer.concat(chunks)));

      document.info.CreationDate = issueDate;

      const pageLeft = 44;
      const pageWidth = document.page.width - 88; // 507.28pt on A4
      const pageRight = pageLeft + pageWidth;
      let cursorY = 42;

      // 1. Test Environment Compliance Banner
      if (isTestEnvironment) {
        document
          .save()
          .roundedRect(pageLeft, cursorY, pageWidth, 24, 4)
          .fillAndStroke(DANGER_BG, DANGER_BORDER)
          .restore();
        document
          .font("Helvetica-Bold")
          .fontSize(9.5)
          .fillColor(DANGER_TEXT)
          .text("TEST ENVIRONMENT / NOT A LEGAL TAX INVOICE", pageLeft + 10, cursorY + 7, {
            width: pageWidth - 20,
            align: "center",
          });
        cursorY += 34;
      }

      // 2. Header Band: BID MI Logo + Title + Invoice Meta
      const logoPath = resolveLogoPath();
      let brandTextX = pageLeft;
      if (logoPath) {
        try {
          document.image(logoPath, pageLeft, cursorY, { fit: [34, 34] });
          brandTextX = pageLeft + 42;
        } catch {
          // Graceful text fallback if logo cannot be decoded
        }
      }

      document
        .font("Helvetica-Bold")
        .fontSize(18)
        .fillColor(BRAND_PRIMARY)
        .text("BID MI", brandTextX, cursorY + 2, { width: 220 });
      document
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor(INK_MUTED)
        .text("Procurement SaaS Billing Document", brandTextX, cursorY + 23, { width: 220 });

      const metaBoxWidth = 230;
      const metaBoxX = pageRight - metaBoxWidth;
      document
        .font("Helvetica-Bold")
        .fontSize(16)
        .fillColor(INK_DARK)
        .text("TAX INVOICE", metaBoxX, cursorY, { width: metaBoxWidth, align: "right" });
      document
        .font("Helvetica")
        .fontSize(8.5)
        .fillColor(INK_MUTED)
        .text(
          isTestEnvironment
            ? "Synthetic Test Document (Not for GST filing)"
            : "Authoritative Tax Invoice",
          metaBoxX,
          cursorY + 20,
          { width: metaBoxWidth, align: "right" },
        );

      cursorY += 46;
      document
        .moveTo(pageLeft, cursorY)
        .lineTo(pageRight, cursorY)
        .lineWidth(1.5)
        .strokeColor(BRAND_ACCENT)
        .stroke();
      cursorY += 14;

      // 3. Invoice Metadata Summary Strip
      const issueDateIst = formatIstDate(issueDate);
      const paymentStatus = optionalText(payment.status)?.toUpperCase() ?? "PAID";
      const currency = String(payment.currency ?? "INR");
      const metaRows: Array<[string, string]> = [
        ["Invoice No", invoiceNumber],
        ["Invoice date", issueDateIst],
        ["Payment status", paymentStatus === "SUCCEEDED" ? "PAID (SUCCEEDED)" : paymentStatus],
        ["Currency", currency],
      ];

      document
        .save()
        .roundedRect(pageLeft, cursorY, pageWidth, 44, 5)
        .fillAndStroke(SURFACE_SUBTLE, BORDER_SUBTLE)
        .restore();

      const colWidth = pageWidth / 4;
      metaRows.forEach(([label, value], idx) => {
        const x = pageLeft + idx * colWidth + 10;
        document
          .font("Helvetica")
          .fontSize(7.5)
          .fillColor(INK_MUTED)
          .text(label.toUpperCase(), x, cursorY + 8, { width: colWidth - 16 });
        document
          .font("Helvetica-Bold")
          .fontSize(8.8)
          .fillColor(label === "Payment status" ? SUCCESS_TEXT : INK_DARK)
          .text(value, x, cursorY + 21, { width: colWidth - 16 });
      });

      cursorY += 56;

      // 4. Two-Column Parties Section (Supplier & Bill To)
      const gap = 14;
      const partyWidth = (pageWidth - gap) / 2;
      const leftX = pageLeft;
      const rightX = pageLeft + partyWidth + gap;

      const supplierGstin = optionalText(supplier.gstin);
      const supplierStateCode = optionalText(supplier.stateCode);
      const customerAddressParts = [
        optionalText(customer.city),
        optionalText(customer.state),
        optionalText(customer.postalCode),
      ].filter(Boolean);
      const customerGstin = optionalText(customer.gstin);

      const boxTop = cursorY;
      const drawPartyContent = (x: number, title: string, lines: Array<{ text: string; bold?: boolean }>) => {
        let y = boxTop + 10;
        document
          .font("Helvetica-Bold")
          .fontSize(8.5)
          .fillColor(BRAND_PRIMARY)
          .text(title.toUpperCase(), x + 12, y, { width: partyWidth - 24 });
        y += 14;
        for (const line of lines) {
          document
            .font(line.bold ? "Helvetica-Bold" : "Helvetica")
            .fontSize(8.8)
            .fillColor(line.bold ? INK_DARK : INK_MUTED)
            .text(line.text, x + 12, y, { width: partyWidth - 24 });
          y = document.y + 3;
        }
        return y + 8;
      };

      const supplierLines: Array<{ text: string; bold?: boolean }> = [
        { text: supplierLegalName, bold: true },
        ...(optionalText(supplier.address) ? [{ text: String(supplier.address) }] : []),
        ...(supplierStateCode ? [{ text: `State Code: ${supplierStateCode}` }] : []),
        ...(supplierGstin ? [{ text: `GSTIN: ${supplierGstin}`, bold: true }] : []),
      ];

      const customerLines: Array<{ text: string; bold?: boolean }> = [
        { text: String(customer.legalName ?? ""), bold: true },
        ...(optionalText(customer.address) ? [{ text: String(customer.address) }] : []),
        ...(customerAddressParts.length ? [{ text: customerAddressParts.join(", ") }] : []),
        ...(customerGstin ? [{ text: `GSTIN: ${customerGstin}`, bold: true }] : []),
      ];

      // Measure height by rendering after drawing border? Draw content into measured height:
      const estimateLines = (lines: Array<{ text: string }>) =>
        26 + lines.reduce((sum, l) => sum + Math.max(1, Math.ceil(l.text.length / 38)) * 13, 0) + 12;
      const partyBoxHeight = Math.max(92, estimateLines(supplierLines), estimateLines(customerLines));

      document.save().roundedRect(leftX, boxTop, partyWidth, partyBoxHeight, 5).strokeColor(BORDER_SUBTLE).lineWidth(0.8).stroke().restore();
      document.save().roundedRect(rightX, boxTop, partyWidth, partyBoxHeight, 5).strokeColor(BORDER_SUBTLE).lineWidth(0.8).stroke().restore();

      const leftEnd = drawPartyContent(leftX, "Supplier (Seller of Record)", supplierLines);
      const rightEnd = drawPartyContent(rightX, "Bill To (Buyer Organization)", customerLines);
      cursorY = Math.max(boxTop + partyBoxHeight, leftEnd, rightEnd) + 14;

      // 5. Subscription & Provider Reference Details
      const planLabel = formatPlanLabel(subscription);
      const intervalLabel = formatIntervalLabel(subscription.interval);
      const periodStart = parseOptionalDate(subscription.currentPeriodStart);
      const periodEnd = parseOptionalDate(subscription.currentPeriodEnd);
      const servicePeriod = periodStart && periodEnd
        ? `${formatIstDate(periodStart)} to ${formatIstDate(periodEnd)}`
        : null;
      const providerSubscriptionId = optionalText(subscription.providerSubscriptionId) ?? "—";
      const providerPaymentId = optionalText(payment.providerPaymentId) ?? "—";
      const providerInvoiceId = optionalText(invoice.providerInvoiceId) ?? optionalText(payment.providerInvoiceId);
      const placeOfSupplyCode = optionalText(tax.placeOfSupplyCode) ?? "—";
      const serviceClassification = optionalText(tax.classification) ?? "—";

      const detailPairs: Array<[string, string]> = [
        ["Subscription Plan", `${planLabel} — ${intervalLabel}`],
        ["Razorpay Subscription ID", providerSubscriptionId],
        ["Razorpay Payment ID", providerPaymentId],
        ...(providerInvoiceId ? [["Razorpay Invoice Ref", providerInvoiceId] as [string, string]] : []),
        ...(servicePeriod ? [["Service Period", servicePeriod] as [string, string]] : []),
        ["Place of Supply", `State Code ${placeOfSupplyCode}`],
        ["Service Classification / SAC", serviceClassification],
      ];

      const detailRowHeight = 16;
      const detailBoxHeight = 26 + Math.ceil(detailPairs.length / 2) * detailRowHeight + 8;
      document
        .save()
        .roundedRect(pageLeft, cursorY, pageWidth, detailBoxHeight, 5)
        .fillAndStroke(SURFACE_SUBTLE, BORDER_SUBTLE)
        .restore();

      document
        .font("Helvetica-Bold")
        .fontSize(8.5)
        .fillColor(BRAND_PRIMARY)
        .text("SUBSCRIPTION & PAYMENT REFERENCES", pageLeft + 12, cursorY + 9, { width: pageWidth - 24 });

      const halfW = (pageWidth - 28) / 2;
      detailPairs.forEach(([label, value], index) => {
        const col = index % 2;
        const row = Math.floor(index / 2);
        const x = pageLeft + 12 + col * (halfW + 8);
        const y = cursorY + 25 + row * detailRowHeight;
        document.font("Helvetica-Bold").fontSize(8).fillColor(INK_MUTED).text(`${label}: `, x, y, { continued: true, width: halfW });
        document.font("Helvetica").fontSize(8).fillColor(INK_DARK).text(value, { width: halfW });
      });

      cursorY += detailBoxHeight + 16;

      // 6. Itemized Charges & GST Breakdown Table
      const ratePct = Number(tax.rateBasisPoints) / 100;
      const halfPct = ratePct / 2;
      const taxableFormatted = money(tax.taxableBaseMinor, currency);
      const totalFormatted = money(tax.totalPaidMinor, currency);

      // Table Header
      document
        .save()
        .roundedRect(pageLeft, cursorY, pageWidth, 24, 3)
        .fill(BRAND_PRIMARY)
        .restore();

      const colDescX = pageLeft + 10;
      const colSacX = pageLeft + 250;
      const colAmountX = pageLeft + 380;
      const colAmountW = pageRight - colAmountX - 10;

      document.font("Helvetica-Bold").fontSize(8.5).fillColor("#FFFFFF");
      document.text("Description", colDescX, cursorY + 7, { width: 235 });
      document.text("Classification / SAC", colSacX, cursorY + 7, { width: 125 });
      document.text(`Amount (${currency})`, colAmountX, cursorY + 7, { width: colAmountW, align: "right" });

      cursorY += 24;

      // Line Item Row
      const lineDescription = `BID MI ${planLabel} (${intervalLabel} Subscription)${servicePeriod ? `\nService period: ${servicePeriod}` : ""}`;
      const lineRowHeight = servicePeriod ? 38 : 26;
      document
        .save()
        .rect(pageLeft, cursorY, pageWidth, lineRowHeight)
        .strokeColor(BORDER_SUBTLE)
        .lineWidth(0.75)
        .stroke()
        .restore();

      document.font("Helvetica-Bold").fontSize(8.8).fillColor(INK_DARK).text(lineDescription, colDescX, cursorY + 7, { width: 235 });
      document.font("Helvetica").fontSize(8.3).fillColor(INK_MUTED).text(serviceClassification, colSacX, cursorY + 7, { width: 125 });
      document.font("Helvetica-Bold").fontSize(8.8).fillColor(INK_DARK).text(taxableFormatted, colAmountX, cursorY + 7, { width: colAmountW, align: "right" });

      cursorY += lineRowHeight + 10;

      // Totals Summary Block (Right-aligned)
      const summaryWidth = 260;
      const summaryX = pageRight - summaryWidth;
      const summaryRows: Array<{ label: string; value: string; bold?: boolean; highlight?: boolean }> = [
        { label: "Taxable value (excl. GST)", value: taxableFormatted },
        ...(tax.treatment === "IGST"
          ? [{ label: `IGST @ ${ratePct}%`, value: money(tax.igstMinor, currency) }]
          : [
              { label: `CGST @ ${halfPct}%`, value: money(tax.cgstMinor, currency) },
              { label: `SGST @ ${halfPct}%`, value: money(tax.sgstMinor, currency) },
            ]),
        { label: `Total paid (incl. ${ratePct}% GST)`, value: totalFormatted, bold: true, highlight: true },
      ];

      for (const row of summaryRows) {
        const rowH = row.highlight ? 26 : 19;
        if (row.highlight) {
          document
            .save()
            .roundedRect(summaryX, cursorY, summaryWidth, rowH, 4)
            .fillAndStroke("#F3E8FF", BRAND_ACCENT)
            .restore();
        }
        document
          .font(row.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(row.bold ? 9.5 : 8.8)
          .fillColor(row.bold ? BRAND_PRIMARY : INK_MUTED)
          .text(row.label, summaryX + 10, cursorY + (row.highlight ? 8 : 4), { width: 150 });
        document
          .font(row.bold ? "Helvetica-Bold" : "Helvetica")
          .fontSize(row.bold ? 9.8 : 8.8)
          .fillColor(row.bold ? BRAND_PRIMARY : INK_DARK)
          .text(row.value, summaryX + 155, cursorY + (row.highlight ? 8 : 4), { width: summaryWidth - 165, align: "right" });
        cursorY += rowH + 2;
      }

      cursorY += 16;

      // 7. Accounting & Legal Disclosure Footer
      document
        .moveTo(pageLeft, cursorY)
        .lineTo(pageRight, cursorY)
        .lineWidth(0.75)
        .strokeColor(BORDER_SUBTLE)
        .stroke();
      cursorY += 10;

      document.font("Helvetica-Bold").fontSize(8).fillColor(INK_DARK).text("Disclosures & Document Authority", pageLeft, cursorY);
      cursorY = document.y + 4;

      const disclosures = [
        "1. This BID MI invoice is the single authoritative billing document for this subscription charge. Any Razorpay hosted payment receipt or provider invoice references the same payment collection event and does not represent a separate taxable sale.",
        "2. All monetary amounts are denominated in INR and reconciled against the verified Razorpay payment transaction.",
        ...(isTestEnvironment
          ? [
              "3. TEST ENVIRONMENT / NOT A LEGAL TAX INVOICE — Generated in isolated Razorpay Test Mode using synthetic local configuration. Do not use for statutory GST filing or Input Tax Credit claims.",
            ]
          : [
              "3. System-generated tax invoice issued under approved BID MI Finance & GST compliance controls.",
            ]),
      ];

      for (const line of disclosures) {
        document
          .font("Helvetica")
          .fontSize(7.6)
          .fillColor(line.includes("TEST ENVIRONMENT") ? DANGER_TEXT : INK_MUTED)
          .text(line, pageLeft, cursorY, { width: pageWidth });
        cursorY = document.y + 3;
      }

      document.end();
    });
  }
}

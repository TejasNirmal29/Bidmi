import type PDFDocument from "pdfkit";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { quotationService } from "./service.mts";
import {
  BRAND,
  PDF_MARGIN,
  collectPdfBuffer,
  createPdfDoc,
  stampPdfFooters,
} from "@/utils/exportTheme.mts";
import {
  fmtDate,
  fmtDateOnly,
  fmtMoney,
  fmtNum,
} from "@/utils/exportFormat.mts";

type QuotationRecord = Awaited<ReturnType<typeof quotationService.getQuotation>>;
type RfqRecord = NonNullable<Awaited<ReturnType<typeof rfqRepository.findById>>>;

const PAGE_TOP = 92;
const PAGE_BOTTOM = 11;
const CARD_GAP = 12;
const CURRENCY = "INR";

function textValue(value: unknown, fallback = "—"): string {
  if (value === null || value === undefined || value === "") return fallback;
  return String(value);
}

function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split(/[\s_\-]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function statusColor(status: string): string {
  const normalized = status.toUpperCase();
  if (normalized.includes("WITHDRAW")) return "#C2410C";
  if (normalized.includes("DRAFT")) return "#D97706";
  if (normalized.includes("REVISE") || normalized.includes("SUBMIT"))
    return "#2563EB";
  if (normalized.includes("APPROV") || normalized.includes("ACCEPT"))
    return "#15803D";
  return BRAND.pdf.muted;
}

function pageLimit(doc: InstanceType<typeof PDFDocument>): number {
  return doc.page.height - PDF_MARGIN - PAGE_BOTTOM;
}

function measureTextHeight(
  doc: InstanceType<typeof PDFDocument>,
  text: string,
  width: number,
  font: string,
  size: number,
): number {
  doc.font(font).fontSize(size);
  return doc.heightOfString(text || " ", {
    width,
    lineGap: 1,
  });
}

function measureInfoCardHeight(
  doc: InstanceType<typeof PDFDocument>,
  rows: Array<{ label: string; value: string }>,
  width: number,
): number {
  const rowHeights = rows.map((row) => {
    const labelHeight = measureTextHeight(
      doc,
      row.label,
      width * 0.42 - 24,
      "Helvetica-Bold",
      8,
    );
    const valueHeight = measureTextHeight(
      doc,
      row.value,
      width * 0.56 - 24,
      "Helvetica",
      8,
    );
    return Math.max(labelHeight, valueHeight) + 8;
  });
  return 32 + rowHeights.reduce((sum, height) => sum + height, 0) + 8;
}

function measureStatCardHeight(
  doc: InstanceType<typeof PDFDocument>,
  title: string,
  value: string,
  note?: string,
): number {
  const titleHeight = measureTextHeight(doc, title.toUpperCase(), 140, "Helvetica-Bold", 8);
  const valueHeight = measureTextHeight(doc, value, 140, "Helvetica-Bold", 17);
  const noteHeight = note ? measureTextHeight(doc, note, 140, "Helvetica", 7) : 0;
  return Math.max(64, titleHeight + valueHeight + noteHeight + 18);
}

function measureLineItemHeight(
  doc: InstanceType<typeof PDFDocument>,
  itemText: string,
  width: number,
): number {
  return Math.max(28, measureTextHeight(doc, itemText, width - 12, "Helvetica", 7.5) + 10);
}

function currencyFor(rfq: RfqRecord): string {
  return rfq.currency ?? CURRENCY;
}

function drawPill(
  doc: InstanceType<typeof PDFDocument>,
  label: string,
  x: number,
  y: number,
  fill: string,
  textColor = BRAND.pdf.white,
) {
  doc.font("Helvetica-Bold").fontSize(8);
  const width = doc.widthOfString(label) + 18;
  doc.roundedRect(x, y, width, 18, 9).fillAndStroke(fill, fill);
  doc
    .fillColor(textColor)
    .font("Helvetica-Bold")
    .fontSize(8)
    .text(label, x + 9, y + 5, {
      width: width - 18,
      align: "center",
      lineBreak: false,
    });
}

function drawHeader(
  doc: InstanceType<typeof PDFDocument>,
  quotation: QuotationRecord,
  rfq: RfqRecord,
) {
  const width = doc.page.width;
  const height = 74;

  doc.rect(0, 0, width, height).fill("#10263F");
  doc.rect(0, 0, 12, height).fill(BRAND.pdf.primary);

  doc.fillColor(BRAND.pdf.white).font("Helvetica-Bold").fontSize(22).text(
    "Quotation Proposal",
    PDF_MARGIN,
    16,
    {
      width: width - PDF_MARGIN * 2 - 140,
      lineBreak: false,
    },
  );

  doc.fillColor("#D8E5F7").font("Helvetica").fontSize(9).text(
    `${quotation.quotationCode}  •  ${rfq.rfqCode}  •  ${titleCase(quotation.status)}`,
    PDF_MARGIN,
    40,
    {
      width: width - PDF_MARGIN * 2 - 140,
      lineBreak: false,
    },
  );

  doc.fillColor("#D8E5F7").font("Helvetica").fontSize(8).text(
    `Prepared for ${rfq.title}`,
    PDF_MARGIN,
    54,
    {
      width: width - PDF_MARGIN * 2 - 140,
      lineBreak: false,
    },
  );

  const subtitle = quotation.submittedAt
    ? `Submitted ${fmtDate(quotation.submittedAt)}`
    : `Prepared ${fmtDate(new Date())}`;
  doc.fillColor("#B9C8DB").font("Helvetica").fontSize(8).text(
    subtitle,
    PDF_MARGIN,
    64,
    {
      width: width - PDF_MARGIN * 2 - 140,
      lineBreak: false,
    },
  );

  drawPill(
    doc,
    titleCase(quotation.status),
    width - PDF_MARGIN - 120,
    18,
    statusColor(quotation.status),
  );
  drawPill(
    doc,
    `Round ${quotation.bidRoundNumber ?? 1}`,
    width - PDF_MARGIN - 112,
    40,
    "#334155",
  );
}

function drawSectionTitle(
  doc: InstanceType<typeof PDFDocument>,
  title: string,
  subtitle: string | undefined,
  x: number,
  y: number,
  width: number,
) {
  doc
    .fillColor("#10263F")
    .font("Helvetica-Bold")
    .fontSize(12)
    .text(title.toUpperCase(), x, y, {
      width,
      lineBreak: false,
    });
  if (subtitle) {
    doc
      .fillColor(BRAND.pdf.muted)
      .font("Helvetica")
      .fontSize(8)
      .text(subtitle, x, y + 14, {
        width,
        lineBreak: false,
      });
  }
}

function drawInfoCard(
  doc: InstanceType<typeof PDFDocument>,
  x: number,
  y: number,
  width: number,
  title: string,
  rows: Array<{ label: string; value: string }>,
): number {
  const totalHeight = measureInfoCardHeight(doc, rows, width);

  doc.roundedRect(x, y, width, totalHeight, 10).fill("#FFFFFF");
  doc.roundedRect(x, y, width, totalHeight, 10).stroke(BRAND.pdf.border);
  doc.rect(x, y, width, 32).fill("#F5F9FD").stroke(BRAND.pdf.border);

  doc
    .fillColor("#10263F")
    .font("Helvetica-Bold")
    .fontSize(10)
    .text(title, x + 12, y + 11, {
      width: width - 24,
      lineBreak: false,
    });

  let rowY = y + 34;
  rows.forEach((row, index) => {
    const isAlt = index % 2 === 0;
    const labelHeight = measureTextHeight(
      doc,
      row.label,
      width * 0.42 - 24,
      "Helvetica-Bold",
      8,
    );
    const valueHeight = measureTextHeight(
      doc,
      row.value,
      width * 0.56 - 24,
      "Helvetica",
      8,
    );
    const rowHeight = Math.max(labelHeight, valueHeight) + 8;
    doc.rect(x + 1, rowY, width - 2, rowHeight).fill(isAlt ? "#F9FBFE" : "#FFFFFF");
    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(BRAND.pdf.muted)
      .text(row.label, x + 12, rowY + 5, {
        width: width * 0.42,
        lineBreak: false,
      });
    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor("#1F2937")
      .text(row.value, x + width * 0.42, rowY + 5, {
        width: width * 0.56 - 14,
        lineBreak: false,
      });
    rowY += rowHeight;
  });

  return y + totalHeight;
}

function drawStatCard(
  doc: InstanceType<typeof PDFDocument>,
  x: number,
  y: number,
  width: number,
  title: string,
  value: string,
  accent: string,
  note?: string,
): number {
  const height = measureStatCardHeight(doc, title, value, note);
  doc.roundedRect(x, y, width, height, 12).fill("#FFFFFF");
  doc.roundedRect(x, y, width, height, 12).stroke(BRAND.pdf.border);
  doc.rect(x, y, 6, height).fill(accent);
  doc
    .fillColor(BRAND.pdf.muted)
    .font("Helvetica-Bold")
    .fontSize(8)
    .text(title.toUpperCase(), x + 16, y + 10, {
      width: width - 24,
      lineBreak: false,
    });
  doc
    .fillColor("#10263F")
    .font("Helvetica-Bold")
    .fontSize(17)
    .text(value, x + 16, y + 25, {
      width: width - 24,
      lineBreak: false,
    });
  if (note) {
    doc
      .fillColor(BRAND.pdf.muted)
      .font("Helvetica")
      .fontSize(7)
      .text(note, x + 16, y + 49, {
        width: width - 24,
        lineBreak: false,
      });
  }
  return y + height;
}

function ensureRoom(
  doc: InstanceType<typeof PDFDocument>,
  y: number,
  required: number,
  onPage: () => void,
): number {
  if (y + required <= pageLimit(doc)) return y;
  doc.addPage();
  onPage();
  return PAGE_TOP;
}

function drawRowCell(
  doc: InstanceType<typeof PDFDocument>,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  align: "left" | "right" | "center" = "left",
) {
  doc
    .fillColor("#1F2937")
    .font("Helvetica")
    .fontSize(7.5)
    .text(text, x + 6, y + 5, {
      width: width - 12,
      height: height - 10,
      align,
      lineBreak: true,
    });
}

function drawLineItemsTable(
  doc: InstanceType<typeof PDFDocument>,
  quotation: QuotationRecord,
  rfq: RfqRecord,
  startY: number,
): number {
  const contentWidth = doc.page.width - PDF_MARGIN * 2;
  const columns = [
    { key: "no", label: "#", width: 22, align: "center" as const },
    { key: "item", label: "Item Details", width: 146, align: "left" as const },
    { key: "qty", label: "Qty", width: 42, align: "right" as const },
    { key: "uom", label: "UOM", width: 38, align: "center" as const },
    { key: "unitPrice", label: "Unit Price", width: 68, align: "right" as const },
    { key: "gst", label: "GST %", width: 42, align: "right" as const },
    { key: "discount", label: "Disc. %", width: 46, align: "right" as const },
    { key: "freight", label: "Freight", width: 56, align: "right" as const },
    { key: "total", label: "Line Total", width: 63, align: "right" as const },
  ];

  const tableWidth = columns.reduce((sum, column) => sum + column.width, 0);
  if (Math.abs(tableWidth - contentWidth) > 2) {
    columns[1].width += contentWidth - tableWidth;
  }

  const drawTableHeaderBlock = () => {
    drawHeader(doc, quotation, rfq);
    drawSectionTitle(
      doc,
      "Line Items",
      `${quotation.lines?.length ?? 0} quoted line item(s) from ${rfq.rfqCode}`,
      PDF_MARGIN,
      PAGE_TOP,
      contentWidth,
    );
    drawHeaderRow(PAGE_TOP + 28);
    return PAGE_TOP + 50;
  };

  const drawHeaderRow = (y: number) => {
    doc.roundedRect(PDF_MARGIN, y, contentWidth, 22, 8).fill("#10263F");
    let x = PDF_MARGIN;
    columns.forEach((column) => {
      doc
        .fillColor(BRAND.pdf.white)
        .font("Helvetica-Bold")
        .fontSize(7)
        .text(column.label, x + 5, y + 7, {
          width: column.width - 10,
          align: column.align,
          lineBreak: false,
        });
      x += column.width;
    });
  };

  let y = startY;
  const sectionNeeded = 28 + 22;
  if (y + sectionNeeded > pageLimit(doc)) {
    doc.addPage();
    y = drawTableHeaderBlock();
  } else {
    drawSectionTitle(
      doc,
      "Line Items",
      `${quotation.lines?.length ?? 0} quoted line item(s) from ${rfq.rfqCode}`,
      PDF_MARGIN,
      y,
      contentWidth,
    );
    y += 28;
    drawHeaderRow(y);
    y += 22;
  }

  const items = quotation.lines ?? [];
  if (!items.length) {
    const rowHeight = 28;
    y = ensureRoom(doc, y, rowHeight, () => drawHeader(doc, quotation, rfq));
    doc.roundedRect(PDF_MARGIN, y, contentWidth, rowHeight, 6).fill("#F9FBFE");
    doc.roundedRect(PDF_MARGIN, y, contentWidth, rowHeight, 6).stroke(BRAND.pdf.border);
    doc
      .fillColor(BRAND.pdf.muted)
      .font("Helvetica")
      .fontSize(8)
      .text("No line items were submitted for this quotation.", PDF_MARGIN + 10, y + 9, {
        width: contentWidth - 20,
        lineBreak: false,
      });
    return y + rowHeight;
  }

  items.forEach((line, index) => {
    const itemText = [
      line.rfqLineItem?.lineCode ?? `Line ${index + 1}`,
      line.rfqLineItem?.name ?? "Untitled item",
      line.rfqLineItem?.description ?? "",
    ]
      .filter(Boolean)
      .join("\n");
    const rowHeight = measureLineItemHeight(doc, itemText, columns[1].width);

    if (y + rowHeight + 2 > pageLimit(doc)) {
      doc.addPage();
      y = drawTableHeaderBlock();
    }

    const fill = index % 2 === 0 ? "#F9FBFE" : "#FFFFFF";
    doc.roundedRect(PDF_MARGIN, y, contentWidth, rowHeight, 6).fill(fill);
    doc.roundedRect(PDF_MARGIN, y, contentWidth, rowHeight, 6).stroke(BRAND.pdf.border);

    let x = PDF_MARGIN;
    const values = {
      no: String(index + 1),
      item: itemText,
      qty: fmtNum(line.quantity, 3),
      uom: textValue(line.rfqLineItem?.uom),
      unitPrice: fmtMoney(line.unitPrice, currencyFor(rfq)),
      gst: fmtNum(line.gstPercent, 2),
      discount: fmtNum(line.discountPercent, 2),
      freight: fmtMoney(line.freightAmount, currencyFor(rfq)),
      total: fmtMoney(line.lineTotal, currencyFor(rfq)),
    };

    for (const column of columns) {
      drawRowCell(doc, values[column.key as keyof typeof values], x, y, column.width, rowHeight, column.align);
      x += column.width;
    }

    y += rowHeight;
  });

  return y + 8;
}

function drawTermsSection(
  doc: InstanceType<typeof PDFDocument>,
  quotation: QuotationRecord,
  rfq: RfqRecord,
  startY: number,
): number {
  const contentWidth = doc.page.width - PDF_MARGIN * 2;
  const halfWidth = (contentWidth - CARD_GAP) / 2;
  let y = startY;

  const leftRows = [
    { label: "Payment Terms", value: textValue(quotation.paymentTerms) },
    {
      label: "Delivery Lead Time",
      value:
        quotation.deliveryLeadDays != null
          ? `${quotation.deliveryLeadDays} day(s)`
          : "—",
    },
    {
      label: "Quote Valid Until",
      value: fmtDateOnly(quotation.quoteValidUntil),
    },
    {
      label: "Warranty",
      value:
        quotation.warrantyMonths != null
          ? `${quotation.warrantyMonths} month(s)`
          : "—",
    },
    {
      label: "Support",
      value:
        quotation.supportMonths != null
          ? `${quotation.supportMonths} month(s)`
          : "—",
    },
  ];

  const rightRows = [
    {
      label: "Technical Compliance",
      value:
        quotation.isTechnicallyCompliant == null
          ? "—"
          : quotation.isTechnicallyCompliant
            ? "Yes"
            : "No",
    },
    {
      label: "Compliance Note",
      value: textValue(quotation.technicalComplianceNote),
    },
    {
      label: "Commercial Remarks",
      value: textValue(quotation.commercialRemarks),
    },
    {
      label: "Vendor",
      value: quotation.vendor?.tradingName ?? "—",
    },
    {
      label: "Vendor Contact",
      value: quotation.vendor?.primaryEmail ?? "—",
    },
  ];

  const requiredHeight = Math.max(
    measureInfoCardHeight(doc, leftRows, halfWidth),
    measureInfoCardHeight(doc, rightRows, halfWidth),
  );
  y = ensureRoom(doc, y, requiredHeight, () => drawHeader(doc, quotation, rfq));

  const leftHeight = drawInfoCard(
    doc,
    PDF_MARGIN,
    y,
    halfWidth,
    "Commercial Terms",
    leftRows,
  );
  const rightHeight = drawInfoCard(
    doc,
    PDF_MARGIN + halfWidth + CARD_GAP,
    y,
    halfWidth,
    "Commercial Notes",
    rightRows,
  );

  return Math.max(leftHeight, rightHeight) + 8;
}

function drawFinancialSummary(
  doc: InstanceType<typeof PDFDocument>,
  quotation: QuotationRecord,
  rfq: RfqRecord,
  startY: number,
): number {
  const contentWidth = doc.page.width - PDF_MARGIN * 2;
  let y = startY;
  const cards = [
    {
      title: "Grand Total",
      value: fmtMoney(quotation.grandTotal, currencyFor(rfq)),
      accent: "#B77AAE",
      note: "Quoted payable amount",
    },
    {
      title: "Subtotal",
      value: fmtMoney(quotation.subtotalAmount, currencyFor(rfq)),
      accent: "#2563EB",
      note: "Before GST",
    },
    {
      title: "GST Amount",
      value: fmtMoney(quotation.totalGstAmount, currencyFor(rfq)),
      accent: "#F59E0B",
      note: "Tax component",
    },
    {
      title: "Version",
      value: `v${quotation.version ?? 1}`,
      accent: "#334155",
      note: `Bid round ${quotation.bidRoundNumber ?? 1}`,
    },
  ];
  const summaryHeight = Math.max(
    ...cards.map((card) => measureStatCardHeight(doc, card.title, card.value, card.note)),
  );
  y = ensureRoom(doc, y, summaryHeight + 24, () => drawHeader(doc, quotation, rfq));

  drawSectionTitle(
    doc,
    "Financial Snapshot",
    "Summary values pulled from the submitted quotation",
    PDF_MARGIN,
    y,
    contentWidth,
  );
  y += 24;

  const columns = 4;
  const cardWidth = (contentWidth - CARD_GAP * (columns - 1)) / columns;

  cards.forEach((card, index) => {
    const x = PDF_MARGIN + index * (cardWidth + CARD_GAP);
    drawStatCard(doc, x, y, cardWidth, card.title, card.value, card.accent, card.note);
  });

  return y + 82;
}

function drawFooterNote(
  doc: InstanceType<typeof PDFDocument>,
  quotation: QuotationRecord,
  rfq: RfqRecord,
  y: number,
): number {
  const contentWidth = doc.page.width - PDF_MARGIN * 2;
  const footerText = [
    `Quotation ${quotation.quotationCode}`,
    `RFQ ${rfq.rfqCode}`,
    quotation.vendor?.tradingName ?? "Vendor",
  ].join("  •  ");

  const note = quotation.commercialRemarks
    ? quotation.commercialRemarks
    : "Generated from the live quotation record without altering pricing or business logic.";

  const noteHeight = measureTextHeight(doc, note, contentWidth - 24, "Helvetica", 8);
  y = ensureRoom(doc, y, noteHeight + 42, () => drawHeader(doc, quotation, rfq));

  doc
    .roundedRect(PDF_MARGIN, y, contentWidth, 62, 10)
    .fill("#F5F9FD")
    .stroke(BRAND.pdf.border);
  doc
    .fillColor("#10263F")
    .font("Helvetica-Bold")
    .fontSize(9)
    .text(footerText, PDF_MARGIN + 12, y + 10, {
      width: contentWidth - 24,
      lineBreak: false,
    });
  doc
    .fillColor(BRAND.pdf.muted)
    .font("Helvetica")
    .fontSize(8)
    .text(note, PDF_MARGIN + 12, y + 26, {
      width: contentWidth - 24,
      lineBreak: false,
    });

  return y + 74;
}

export async function buildQuotationPdfExport(
  quotationId: string,
  actor: JWTPayload,
): Promise<Buffer> {
  const quotation = (await quotationService.getQuotation(
    quotationId,
    actor,
  )) as QuotationRecord;
  if (!quotation) throw new AppError("Quotation not found", 404);

  const rfq = await rfqRepository.findById(quotation.rfqId);
  if (!rfq) throw new AppError("RFQ not found", 404);

  const doc = createPdfDoc(false);
  const buffer = collectPdfBuffer(doc);

  drawHeader(doc, quotation, rfq);

  let y = PAGE_TOP;

  const vendorCardWidth = (doc.page.width - PDF_MARGIN * 2 - CARD_GAP) / 2;
  drawInfoCard(
    doc,
    PDF_MARGIN,
    y,
    vendorCardWidth,
    "Vendor Details",
    [
      { label: "Trading Name", value: quotation.vendor?.tradingName ?? "—" },
      { label: "Vendor Code", value: quotation.vendor?.vendorCode ?? "—" },
      { label: "Email", value: quotation.vendor?.primaryEmail ?? "—" },
      { label: "Category", value: quotation.vendor?.supplyCategory ?? "—" },
      { label: "Rating", value: textValue(quotation.vendor?.rating) },
    ],
  );
  drawInfoCard(
    doc,
    PDF_MARGIN + vendorCardWidth + CARD_GAP,
    y,
    vendorCardWidth,
    "RFQ Context",
    [
      { label: "RFQ Code", value: rfq.rfqCode },
      { label: "Title", value: rfq.title },
      { label: "Department", value: rfq.requestingDept },
      { label: "Category", value: rfq.category },
      { label: "Deadline", value: fmtDate(rfq.submissionDeadline) },
    ],
  );

  y = PAGE_TOP + 152 + 10;
  y = drawFinancialSummary(doc, quotation, rfq, y);
  y = drawLineItemsTable(doc, quotation, rfq, y);
  y = drawTermsSection(doc, quotation, rfq, y);
  y = drawFooterNote(doc, quotation, rfq, y);

  stampPdfFooters(doc, `Quotation ${quotation.quotationCode}`);
  doc.end();
  return buffer;
}
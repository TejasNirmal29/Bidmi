import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import sharp from "sharp";
import { UPLOAD_BASE_DIR } from "@/middlewares/upload.mts";
import { prisma } from "@/lib/prisma.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { formatTermsForPdf } from "./terms.mts";
import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";

export const GENERATED_PO_DOC_TYPE = "Generated PO";
export const ORIGINAL_PO_DOC_TYPE = "Original PO";

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 40;
const FOOTER_MAX_H = 72;
const FOOTER_GAP = 4;
const PAGE_LABEL_H = 12;

const COLORS = {
  text: "#000000",
  muted: "#333333",
  border: "#666666",
  headerFill: "#E8E8E8",
  stripe: "#F7F7F7",
  white: "#FFFFFF",
} as const;

type PdfImage = string | Buffer;
type PdfDoc = InstanceType<typeof PDFDocument>;

export type PoPdfSource = {
  id: string;
  poCode: string;
  rfqId?: string | null;
  vendorId?: string | null;
  origin?: string | null;
  currency?: string | null;
  status: string;
  issuedAt?: Date | string | null;
  createdAt?: Date | string | null;
  expectedDeliveryDate?: Date | string | null;
  validUntil?: Date | string | null;
  paymentTerms?: string | null;
  deliveryTerms?: string | null;
  termsAndConditions?: string | null;
  internalNotes?: string | null;
  subtotalAmount: Decimalish;
  totalGstAmount: Decimalish;
  netPayableAmount: Decimalish;
  billingCompanyName?: string | null;
  billingContactName?: string | null;
  billingPhone?: string | null;
  billingAddress?: string | null;
  billingCity?: string | null;
  billingState?: string | null;
  billingPincode?: string | null;
  billingGstNumber?: string | null;
  shippingSameAsBilling?: boolean | null;
  shippingCompanyName?: string | null;
  shippingContactName?: string | null;
  shippingPhone?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingPincode?: string | null;
  shippingGstNumber?: string | null;
  vendor?: {
    tradingName?: string | null;
    vendorCode?: string | null;
    primaryContactName?: string | null;
    primaryEmail?: string | null;
    primaryPhone?: string | null;
    gstNumber?: string | null;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
  } | null;
  rfq?: {
    rfqCode?: string | null;
    title?: string | null;
    currency?: string | null;
    deliveryLocation?: string | null;
  } | null;
  lineItems?: Array<{
    itemName: string;
    itemDescription?: string | null;
    quantity: Decimalish;
    uom?: string | null;
    unitPrice: Decimalish;
    gstPercent?: Decimalish;
    gstInclusive?: boolean | null;
    taxClassification?: string | null;
    taxRuleCode?: string | null;
    isTaxExempt?: boolean | null;
    discountPercent?: Decimalish;
    lineTotal: Decimalish;
    warrantyMonths?: number | null;
    rfqLineItem?: { description?: string | null } | null;
  }>;
};

type QuoteRef = {
  quotationCode: string;
  paymentTerms?: string | null;
  quoteValidUntil?: Date | string | null;
  commercialRemarks?: string | null;
  deliveryLeadDays?: number | null;
};

function trim(value?: string | null): string | null {
  const text = value?.trim();
  return text ? text : null;
}

export function resolveUploadPath(fileUrl?: string | null): string | null {
  if (!fileUrl) return null;
  const relative = fileUrl.startsWith("/uploads/")
    ? fileUrl.slice("/uploads/".length)
    : fileUrl.replace(/^\/+/, "");
  const absolute = path.resolve(UPLOAD_BASE_DIR, relative);
  if (!absolute.startsWith(path.resolve(UPLOAD_BASE_DIR))) return null;
  if (!fs.existsSync(absolute)) return null;
  return absolute;
}

export function readUploadFile(fileUrl?: string | null): {
  buffer: Buffer;
  filename: string;
} | null {
  const absolute = resolveUploadPath(fileUrl);
  if (!absolute) return null;
  return {
    buffer: fs.readFileSync(absolute),
    filename: path.basename(absolute),
  };
}

async function loadEmbedImage(fileUrl?: string | null): Promise<PdfImage | null> {
  const absolute = resolveUploadPath(fileUrl);
  if (!absolute) return null;
  const ext = path.extname(absolute).toLowerCase();
  if (ext === ".webp") {
    return sharp(absolute).png().toBuffer();
  }
  return absolute;
}

function formatDate(value?: Date | string | null): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n] ?? "";
  const t = Math.floor(n / 10);
  const o = n % 10;
  return `${TENS[t]}${o ? ` ${ONES[o]}` : ""}`.trim();
}

function threeDigits(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const head = h ? `${ONES[h]} Hundred` : "";
  const tail = rest ? twoDigits(rest) : "";
  return `${head}${head && tail ? " " : ""}${tail}`.trim();
}

function amountInWordsInr(amount: number): string {
  const rounded = Math.round((Number(amount) || 0) * 100) / 100;
  const rupees = Math.floor(rounded);
  const paise = Math.round((rounded - rupees) * 100);
  if (rupees === 0 && paise === 0) return "Zero Rupees Only";
  const crore = Math.floor(rupees / 1e7);
  const lakh = Math.floor((rupees % 1e7) / 1e5);
  const thousand = Math.floor((rupees % 1e5) / 1000);
  const hundred = rupees % 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${threeDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${threeDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));
  let words = parts.join(" ").trim() || "Zero";
  words = `${words} Rupee${rupees === 1 ? "" : "s"}`;
  if (paise > 0) words += ` and ${twoDigits(paise)} Paise`;
  return `${words} Only`;
}

function addressLines(prefix: "billing" | "shipping", po: PoPdfSource): string[] {
  const company = trim(po[`${prefix}CompanyName`]);
  const contact = trim(po[`${prefix}ContactName`]);
  const street = trim(po[`${prefix}Address`]);
  const locality = [po[`${prefix}City`], po[`${prefix}State`], po[`${prefix}Pincode`]]
    .map((part) => trim(part as string | null))
    .filter(Boolean)
    .join(", ");
  const phone = trim(po[`${prefix}Phone`]);
  const gst = trim(po[`${prefix}GstNumber`]);
  return [
    company,
    contact,
    street,
    locality || null,
    phone ? `Ph: ${phone}` : null,
    gst ? `GSTIN: ${gst}` : null,
  ].filter((line): line is string => Boolean(line));
}

function vendorLines(vendor: PoPdfSource["vendor"]): string[] {
  if (!vendor) return ["—"];
  const street = [vendor.addressLine1, vendor.addressLine2]
    .map((part) => trim(part))
    .filter(Boolean)
    .join(", ");
  const locality = [vendor.city, vendor.state, vendor.pincode]
    .map((part) => trim(part))
    .filter(Boolean)
    .join(", ");
  return [
    trim(vendor.tradingName) ?? "—",
    vendor.vendorCode ? `Code: ${vendor.vendorCode}` : null,
    trim(vendor.primaryContactName),
    street || null,
    locality || null,
    vendor.primaryPhone ? `Ph: ${vendor.primaryPhone}` : null,
    trim(vendor.primaryEmail),
    vendor.gstNumber ? `GSTIN: ${vendor.gstNumber}` : null,
  ].filter((line): line is string => Boolean(line));
}

function fittedSize(doc: PdfDoc, src: PdfImage, maxW: number, maxH: number) {
  // pdfkit's public types omit openImage; it is the documented way to measure images.
  const image = (
    doc as unknown as {
      openImage: (input: PdfImage) => { width: number; height: number };
    }
  ).openImage(src);
  const ratio = image.width / Math.max(image.height, 1);
  let width = maxW;
  let height = width / ratio;
  if (height > maxH) {
    height = maxH;
    width = height * ratio;
  }
  return { width, height };
}

function drawFitted(
  doc: PdfDoc,
  src: PdfImage,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  align: "left" | "center" = "left",
) {
  const size = fittedSize(doc, src, maxW, maxH);
  const drawX = align === "center" ? x + (maxW - size.width) / 2 : x;
  doc.image(src, drawX, y, { width: size.width, height: size.height });
  return size.height;
}

async function loadQuoteRef(po: PoPdfSource): Promise<QuoteRef | null> {
  if (!po.rfqId || !po.vendorId) return null;
  const quote = await prisma.quotation.findFirst({
    where: {
      rfqId: po.rfqId,
      vendorId: po.vendorId,
      status: { in: ["SUBMITTED", "REVISED"] },
    },
    orderBy: { version: "desc" },
    select: {
      quotationCode: true,
      paymentTerms: true,
      quoteValidUntil: true,
      commercialRemarks: true,
      deliveryLeadDays: true,
    },
  });
  return quote;
}

async function loadBranding() {
  const config = await platformConfigRepository.get();
  const [letterhead, logo, footer] = await Promise.all([
    loadEmbedImage(config?.poLetterheadUrl),
    loadEmbedImage(config?.companyLogoUrl),
    loadEmbedImage(config?.poFooterImageUrl),
  ]);
  return {
    companyName: config?.companyName ?? "My Company",
    letterhead,
    logo,
    footer,
    defaultTerms: config?.poDefaultTerms ?? null,
  };
}

function drawHeader(
  doc: PdfDoc,
  branding: Awaited<ReturnType<typeof loadBranding>>,
): number {
  let y = 8;
  if (branding.letterhead) {
    try {
      const height = drawFitted(doc, branding.letterhead, 0, y, A4_WIDTH, 180);
      return y + height + 10;
    } catch {
      // fall through
    }
  }
  if (branding.logo) {
    try {
      const height = drawFitted(doc, branding.logo, MARGIN, y, 180, 46, "left");
      return y + height + 10;
    } catch {
      // fall through
    }
  }
  doc
    .font("Helvetica-Bold")
    .fontSize(13)
    .fillColor(COLORS.text)
    .text(branding.companyName, MARGIN, 16, {
      width: A4_WIDTH - MARGIN * 2,
      align: "center",
    });
  return 42;
}

function footerReserve(footerHeight: number): number {
  return MARGIN / 2 + PAGE_LABEL_H + (footerHeight > 0 ? footerHeight + FOOTER_GAP : 0);
}

function drawPageChrome(
  doc: PdfDoc,
  pageIndex: number,
  pageTotal: number,
  branding: Awaited<ReturnType<typeof loadBranding>>,
  footerHeight: number,
) {
  const labelY = A4_HEIGHT - MARGIN / 2 - PAGE_LABEL_H;
  if (branding.footer && footerHeight > 0) {
    try {
      drawFitted(
        doc,
        branding.footer,
        0,
        labelY - FOOTER_GAP - footerHeight,
        A4_WIDTH,
        FOOTER_MAX_H,
      );
    } catch {
      // skip broken footer art
    }
  }
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(COLORS.muted)
    .text(`Page ${pageIndex} of ${pageTotal}`, 0, labelY, {
      width: A4_WIDTH,
      align: "center",
    });
}

function ensureSpace(
  doc: PdfDoc,
  y: number,
  needed: number,
  bottom: number,
  redrawHeader: () => number,
): { y: number; newPage: boolean } {
  if (y + needed <= bottom) return { y, newPage: false };
  doc.addPage();
  return { y: redrawHeader(), newPage: true };
}

function measureLines(doc: PdfDoc, lines: string[], width: number, size = 9): number {
  doc.font("Helvetica").fontSize(size);
  let h = 0;
  for (const line of lines.length ? lines : ["—"]) {
    h += doc.heightOfString(line, { width, lineGap: 1 }) + 2;
  }
  return h;
}

function paintAddressCard(
  doc: PdfDoc,
  x: number,
  y: number,
  width: number,
  height: number,
  title: string,
  lines: string[],
) {
  doc.rect(x, y, width, height).strokeColor(COLORS.border).lineWidth(0.6).stroke();
  doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.muted);
  doc.text(title.toUpperCase(), x + 8, y + 6, { width: width - 16 });
  let cursor = y + 20;
  doc.font("Helvetica").fontSize(9).fillColor(COLORS.text);
  for (const line of lines.length ? lines : ["—"]) {
    doc.text(line, x + 8, cursor, { width: width - 16, lineGap: 1 });
    cursor += doc.heightOfString(line, { width: width - 16, lineGap: 1 }) + 2;
  }
}

type MetaCell = { label: string; value: string };
type TableCol = { label: string; width: number; align?: "left" | "right" | "center" };

function formatPlainAmount(amount: Decimalish): string {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount ?? 0));
}

function formatPercent(value: Decimalish): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return "0";
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function buildTableCols(contentW: number, gstColumnLabel: string | null): TableCol[] {
  const inner = Math.floor(contentW);
  const fixed: TableCol[] = [
    { label: "#", width: 22, align: "center" },
    { label: "Qty", width: 34, align: "right" },
    { label: "Rate", width: 60, align: "right" },
    { label: "UOM", width: 32, align: "center" },
    { label: "Disc %", width: 40, align: "right" },
    ...(gstColumnLabel ? [{ label: gstColumnLabel, width: 56, align: "right" as const }] : []),
    { label: "Amount", width: 76, align: "right" },
  ];
  const used = fixed.reduce((sum, col) => sum + col.width, 0);
  const leftover = inner - used;
  return [
    fixed[0]!,
    { label: "Description", width: leftover },
    ...fixed.slice(1),
  ];
}

function drawClippedText(
  doc: PdfDoc,
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  opts: { align?: "left" | "right" | "center"; wrap?: boolean; valign?: "top" | "middle" },
) {
  doc.save();
  doc.rect(x, y, width, height).clip();
  const fontSize = 7.5;
  const textY =
    opts.valign === "middle"
      ? y + Math.max(2, (height - fontSize) / 2 - 1)
      : y + 4;
  doc.text(text, x + 2, textY, {
    width: width - 4,
    height: height - 4,
    align: opts.align ?? "left",
    lineBreak: Boolean(opts.wrap),
    ellipsis: !opts.wrap,
    lineGap: 0.4,
  });
  doc.restore();
}

function resolveItemCopy(line: NonNullable<PoPdfSource["lineItems"]>[number]): {
  name: string;
  details: string | null;
} {
  const name = trim(line.itemName) || "—";
  const raw = trim(line.itemDescription ?? line.rfqLineItem?.description);
  let details: string | null = null;
  if (raw && raw.toLowerCase() !== name.toLowerCase()) {
    const parts = raw
      .split(/\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean)
      .filter((part) => part.toLowerCase() !== name.toLowerCase())
      .slice(0, 4);
    details = parts.length ? parts.join("\n") : null;
  }
  const warranty = Number(line.warrantyMonths ?? 0);
  if (warranty > 0) {
    const label = `Warranty: ${warranty} month${warranty === 1 ? "" : "s"}`;
    details = details ? `${details}\n${label}` : label;
  }
  return { name, details };
}

function measureItemCell(
  doc: PdfDoc,
  name: string,
  details: string | null,
  width: number,
): number {
  const textW = Math.max(20, width - 6);
  doc.font("Helvetica-Bold").fontSize(8);
  let height = doc.heightOfString(name || "—", { width: textW, lineGap: 0.5 });
  if (details) {
    doc.font("Helvetica").fontSize(7);
    const detailH = Math.min(
      52,
      doc.heightOfString(details, { width: textW, lineGap: 0.7 }),
    );
    height += 2 + detailH;
  }
  return Math.max(20, height + 8);
}

function drawItemCell(
  doc: PdfDoc,
  x: number,
  y: number,
  width: number,
  height: number,
  name: string,
  details: string | null,
) {
  doc.save();
  doc.rect(x, y, width, height).clip();
  const textW = Math.max(20, width - 6);
  const cursor = y + 3;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.text);
  const nameH = doc.heightOfString(name || "—", { width: textW, lineGap: 0.5 });
  doc.text(name || "—", x + 3, cursor, {
    width: textW,
    lineGap: 0.5,
    lineBreak: true,
  });
  if (details) {
    doc.font("Helvetica").fontSize(7).fillColor(COLORS.muted);
    doc.text(details, x + 3, cursor + nameH + 2, {
      width: textW,
      height: Math.max(8, height - nameH - 8),
      lineGap: 0.7,
      lineBreak: true,
    });
  }
  doc.restore();
}

export async function generatePurchaseOrderPdf(po: PoPdfSource): Promise<Buffer> {
  const [branding, quote] = await Promise.all([loadBranding(), loadQuoteRef(po)]);
  const currency = po.currency ?? po.rfq?.currency ?? "INR";
  const lines = po.lineItems ?? [];
  const contentW = A4_WIDTH - MARGIN * 2;

  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    bufferPages: true,
    info: {
      Title: `Purchase Order ${po.poCode}`,
      Author: branding.companyName,
      Subject: `Purchase Order ${po.poCode}`,
    },
  });

  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  let footerHeight = 0;
  if (branding.footer) {
    try {
      footerHeight = fittedSize(doc, branding.footer, A4_WIDTH, FOOTER_MAX_H).height;
    } catch {
      footerHeight = 0;
    }
  }
  const bottom = A4_HEIGHT - footerReserve(footerHeight);
  const redrawHeader = () => drawHeader(doc, branding);
  let y = redrawHeader();

  doc.font("Helvetica-Bold").fontSize(14).fillColor(COLORS.text);
  doc.text("PURCHASE ORDER", MARGIN, y, { width: contentW, align: "center" });
  const ruleY = y + 16;
  doc
    .moveTo(MARGIN + contentW * 0.3, ruleY)
    .lineTo(MARGIN + contentW * 0.7, ruleY)
    .strokeColor(COLORS.border)
    .lineWidth(0.8)
    .stroke();
  y += 24;

  const placeOfSupply =
    trim(po.shippingCity) && trim(po.shippingState)
      ? `${po.shippingCity}, ${po.shippingState}`
      : trim(po.rfq?.deliveryLocation) ||
        [trim(po.billingCity), trim(po.billingState)].filter(Boolean).join(", ") ||
        "—";

  const metaCells: MetaCell[] = [
    { label: "PO No.", value: po.poCode },
    { label: "Dated", value: formatDate(po.issuedAt ?? po.createdAt) },
    {
      label: "Valid Until",
      value: formatDate(po.validUntil ?? quote?.quoteValidUntil),
    },
    { label: "Place of Supply", value: placeOfSupply },
  ];
  if (trim(po.paymentTerms)) {
    metaCells.push({ label: "Payment terms", value: po.paymentTerms! });
  }
  if (trim(po.deliveryTerms)) {
    metaCells.push({ label: "Delivery", value: po.deliveryTerms! });
  }
  if (po.rfq?.rfqCode) metaCells.push({ label: "RFQ", value: po.rfq.rfqCode });
  if (quote?.quotationCode) {
    metaCells.push({ label: "Quotation", value: quote.quotationCode });
  }

  const metaCols = Math.min(metaCells.length, 4);
  const metaRowH = 28;
  const metaRows = Math.ceil(metaCells.length / metaCols);
  const metaH = metaRowH * metaRows;
  const metaW = contentW / metaCols;
  ({ y } = ensureSpace(doc, y, metaH + 8, bottom, redrawHeader));
  doc.rect(MARGIN, y, contentW, metaH).strokeColor(COLORS.border).lineWidth(0.7).stroke();
  metaCells.forEach((cell, index) => {
    const col = index % metaCols;
    const row = Math.floor(index / metaCols);
    const cx = MARGIN + col * metaW;
    const cy = y + row * metaRowH;
    doc.rect(cx, cy, metaW, metaRowH).strokeColor(COLORS.border).lineWidth(0.5).stroke();
    doc.font("Helvetica-Bold").fontSize(7).fillColor(COLORS.muted);
    doc.text(cell.label, cx + 6, cy + 3, {
      width: metaW - 12,
      lineBreak: false,
      ellipsis: true,
    });
    doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.text);
    doc.text(cell.value, cx + 6, cy + 13, {
      width: metaW - 12,
      lineBreak: false,
      ellipsis: true,
    });
  });
  y += metaH + 10;

  if (po.rfq?.title) {
    ({ y } = ensureSpace(doc, y, 16, bottom, redrawHeader));
    doc.font("Helvetica").fontSize(9).fillColor(COLORS.text);
    doc.text(`Subject: ${po.rfq.title}`, MARGIN, y, { width: contentW });
    y += 16;
  }

  const billLines = addressLines("billing", po);
  const shipLines =
    po.shippingSameAsBilling === false
      ? addressLines("shipping", po)
      : addressLines("billing", po);
  const cardGap = 8;
  const cardW = (contentW - cardGap) / 2;
  const addressH = Math.max(
    48,
    24 + measureLines(doc, billLines, cardW - 16),
    24 + measureLines(doc, shipLines, cardW - 16),
  );
  ({ y } = ensureSpace(doc, y, addressH + 8, bottom, redrawHeader));
  paintAddressCard(doc, MARGIN, y, cardW, addressH, "Bill to", billLines);
  paintAddressCard(
    doc,
    MARGIN + cardW + cardGap,
    y,
    cardW,
    addressH,
    "Ship to",
    shipLines,
  );
  y += addressH + 8;

  const toLines = vendorLines(po.vendor);
  const vendorH = Math.max(48, 24 + measureLines(doc, toLines, contentW - 16));
  ({ y } = ensureSpace(doc, y, vendorH + 8, bottom, redrawHeader));
  paintAddressCard(doc, MARGIN, y, contentW, vendorH, "To (Vendor)", toLines);
  y += vendorH + 10;

  const showGstRate = po.origin !== "IRAVYA" || lines.some((line) => Number(line.gstPercent ?? 0) > 0
    || line.taxClassification || line.taxRuleCode || line.isTaxExempt != null);
  const showGstTreatment = po.origin === "IRAVYA" && !showGstRate && lines.some((line) => line.gstInclusive != null);
  const gstColumnLabel = showGstRate ? "GST %" : showGstTreatment ? "GST treatment" : null;
  const cols = buildTableCols(contentW, gstColumnLabel);

  const drawTableHeader = (top: number) => {
    doc.rect(MARGIN, top, contentW, 16).fill(COLORS.headerFill);
    let x = MARGIN;
    doc.font("Helvetica-Bold").fontSize(7).fillColor(COLORS.text);
    for (const col of cols) {
      doc.rect(x, top, col.width, 16).strokeColor(COLORS.border).lineWidth(0.5).stroke();
      drawClippedText(doc, col.label, x, top, col.width, 16, {
        align: col.align ?? "left",
      });
      x += col.width;
    }
    return top + 16;
  };

  ({ y } = ensureSpace(doc, y, 36, bottom, redrawHeader));
  y = drawTableHeader(y);

  const qtyFmt = (value: Decimalish) => {
    const n = Number(value ?? 0);
    return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
  };

  if (!lines.length) {
    ({ y } = ensureSpace(doc, y, 18, bottom, redrawHeader));
    doc.rect(MARGIN, y, contentW, 18).strokeColor(COLORS.border).lineWidth(0.5).stroke();
    doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
    doc.text("No line items", MARGIN + 4, y + 5, { width: contentW - 8 });
    y += 18;
  } else {
    lines.forEach((line, index) => {
      const { name, details } = resolveItemCopy(line);
      const values = [
        String(index + 1),
        "",
        qtyFmt(line.quantity),
        formatPlainAmount(line.unitPrice),
        line.uom || "NOS",
        formatPercent(line.discountPercent ?? 0),
        ...(gstColumnLabel ? [showGstRate
          ? `${formatPercent(line.gstPercent ?? 0)}${line.gstInclusive === true ? " incl." : line.gstInclusive === false ? " excl." : ""}`
          : line.gstInclusive === true ? "Inclusive" : line.gstInclusive === false ? "Exclusive" : "—"] : []),
        formatPlainAmount(line.lineTotal),
      ];
      const descCol = cols[1]!;
      const rowH = measureItemCell(doc, name, details, descCol.width);
      const space = ensureSpace(doc, y, rowH, bottom, redrawHeader);
      y = space.y;
      if (space.newPage) y = drawTableHeader(y);
      if (index % 2 === 0) {
        doc.rect(MARGIN, y, contentW, rowH).fill(COLORS.stripe);
      }
      let x = MARGIN;
      values.forEach((value, colIndex) => {
        const col = cols[colIndex];
        if (!col) return;
        doc.rect(x, y, col.width, rowH).strokeColor(COLORS.border).lineWidth(0.5).stroke();
        if (colIndex === 1) {
          drawItemCell(doc, x, y, col.width, rowH, name, details);
        } else {
          doc.font("Helvetica").fontSize(7.5).fillColor(COLORS.text);
          drawClippedText(doc, value, x, y, col.width, rowH, {
            align: col.align ?? "left",
            valign: "middle",
          });
        }
        x += col.width;
      });
      y += rowH;
    });
  }

  if (showGstTreatment) {
    const treatmentLegend = "Inclusive: Unit Price includes applicable GST. Exclusive: GST extra where applicable; GST amount not calculated.";
    doc.font("Helvetica").fontSize(8);
    const legendH = doc.heightOfString(treatmentLegend, { width: contentW - 16, lineGap: 1 }) + 8;
    ({ y } = ensureSpace(doc, y, legendH, bottom, redrawHeader));
    doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
    doc.text(treatmentLegend, MARGIN + 4, y + 4, { width: contentW - 8, lineGap: 1 });
    y += legendH + 4;
  }

  const discountTotal = lines.reduce((sum, line) => {
    const qty = Number(line.quantity ?? 0);
    const price = Number(line.unitPrice ?? 0);
    const disc = Number(line.discountPercent ?? 0);
    return sum + qty * price * (disc / 100);
  }, 0);

  const summary: Array<[string, string, boolean]> = [
    ["Subtotal", formatPlainAmount(po.subtotalAmount), false],
  ];
  if (discountTotal > 0) {
    summary.push(["Less: Discount", formatPlainAmount(discountTotal), false]);
  }
  if (showGstRate) summary.push(["GST", formatPlainAmount(po.totalGstAmount), false]);
  summary.push([showGstTreatment ? "Offer amount (GST not calculated)" : "Grand Total", formatPlainAmount(po.netPayableAmount), true]);

  const totalsW = 230;
  const totalsH = 18 + summary.length * 16 + 6;
  const words = `${showGstTreatment ? "Offer amount (GST amount not calculated)" : "Amount Chargeable (in words)"}\n${amountInWordsInr(Number(po.netPayableAmount))}`;
  doc.font("Helvetica").fontSize(8);
  const wordsBoxW = contentW - totalsW - 8;
  const wordsH = Math.max(
    totalsH,
    doc.heightOfString(words, { width: wordsBoxW - 16, lineGap: 1 }) + 14,
  );
  ({ y } = ensureSpace(doc, y, Math.max(totalsH, wordsH) + 10, bottom, redrawHeader));
  y += 8;
  doc.rect(MARGIN, y, wordsBoxW, wordsH).strokeColor(COLORS.border).lineWidth(0.6).stroke();
  doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.text);
  doc.text(words, MARGIN + 8, y + 6, { width: wordsBoxW - 16, lineGap: 1 });

  const totalsX = MARGIN + contentW - totalsW;
  doc.rect(totalsX, y, totalsW, totalsH).strokeColor(COLORS.border).lineWidth(0.6).stroke();
  doc.rect(totalsX, y, totalsW, 16).fill(COLORS.headerFill);
  doc.font("Helvetica-Bold").fontSize(8).fillColor(COLORS.text);
  doc.text(`Totals (${currency})`, totalsX + 8, y + 4, { width: totalsW - 16 });
  summary.forEach(([label, amount, bold], index) => {
    const top = y + 16 + index * 16;
    if (bold) doc.rect(totalsX, top, totalsW, 16).fill(COLORS.headerFill);
    doc
      .moveTo(totalsX, top)
      .lineTo(totalsX + totalsW, top)
      .strokeColor(COLORS.border)
      .lineWidth(0.4)
      .stroke();
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(8)
      .fillColor(COLORS.text);
    doc.text(label, totalsX + 8, top + 4, { width: 100, lineBreak: false });
    doc.text(amount, totalsX + 108, top + 4, {
      width: totalsW - 116,
      align: "right",
      lineBreak: false,
    });
  });
  y += Math.max(totalsH, wordsH) + 12;

  const termLines = formatTermsForPdf(
    po.termsAndConditions,
    branding.defaultTerms,
  ).filter((line, index) => index !== 0 || !/^terms of purchase$/i.test(line));

  if (termLines.length) {
    const termPad = 8;
    const termW = contentW - termPad * 2;
    doc.font("Helvetica").fontSize(8);
    let bodyH = 0;
    for (const term of termLines) {
      bodyH += doc.heightOfString(term, { width: termW, lineGap: 2 }) + 4;
    }
    const termsH = Math.max(72, 22 + bodyH + termPad);
    ({ y } = ensureSpace(doc, y, termsH, bottom, redrawHeader));
    doc.rect(MARGIN, y, contentW, 18).fill(COLORS.headerFill);
    doc.rect(MARGIN, y, contentW, termsH).strokeColor(COLORS.border).lineWidth(0.6).stroke();
    doc.font("Helvetica-Bold").fontSize(9).fillColor(COLORS.text);
    doc.text("Terms of Purchase", MARGIN + termPad, y + 4, { width: termW });
    let cursor = y + 22;
    doc.font("Helvetica").fontSize(8);
    for (const term of termLines) {
      const h = doc.heightOfString(term, { width: termW, lineGap: 2 });
      doc.text(term, MARGIN + termPad, cursor, { width: termW, lineGap: 2 });
      cursor += h + 4;
    }
    y += termsH + 10;
  }

  const signH = 52;
  ({ y } = ensureSpace(doc, y, signH, bottom, redrawHeader));
  doc.font("Helvetica").fontSize(9).fillColor(COLORS.text);
  doc.text(`For ${branding.companyName}`, MARGIN + contentW / 2, y, {
    width: contentW / 2,
    align: "right",
  });
  doc.font("Helvetica").fontSize(8).fillColor(COLORS.muted);
  doc.text("Authorised Signatory", MARGIN + contentW / 2, y + 34, {
    width: contentW / 2,
    align: "right",
  });

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    drawPageChrome(doc, i + 1, range.count, branding, footerHeight);
  }

  doc.end();
  return done;
}

export async function persistGeneratedPoPdf(opts: {
  purchaseOrderId: string;
  poCode: string;
  buffer: Buffer;
  uploadedByUserId?: string;
}): Promise<{ fileUrl: string; filename: string }> {
  const dir = path.join(UPLOAD_BASE_DIR, "po", "generated");
  await fs.promises.mkdir(dir, { recursive: true });
  const filename = `${opts.poCode.replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`;
  await fs.promises.writeFile(path.join(dir, filename), opts.buffer);
  const fileUrl = `/uploads/po/generated/${filename}`;

  const existing = await prisma.purchaseOrderDocument.findFirst({
    where: {
      purchaseOrderId: opts.purchaseOrderId,
      documentType: GENERATED_PO_DOC_TYPE,
    },
    select: { id: true },
  });

  const data = {
    displayName: filename,
    fileUrl,
    mimeType: "application/pdf",
    fileSizeBytes: opts.buffer.length,
    uploadedByUserId: opts.uploadedByUserId,
    sendToVendor: true,
  };

  if (existing) {
    await prisma.purchaseOrderDocument.update({
      where: { id: existing.id },
      data,
    });
  } else {
    await prisma.purchaseOrderDocument.create({
      data: {
        purchaseOrderId: opts.purchaseOrderId,
        documentType: GENERATED_PO_DOC_TYPE,
        ...data,
      },
    });
  }

  return { fileUrl, filename };
}

export function poPdfFilename(poCode: string): string {
  return `${poCode.replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`;
}

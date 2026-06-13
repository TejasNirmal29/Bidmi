// src/utils/exportTheme.mts
// ─── Shared design tokens for all Excel / PDF / CSV exports ──────────────────
// Import this in every export service — never hardcode colors elsewhere.

import PDFDocument from "pdfkit";

// ── Brand palette ─────────────────────────────────────────────────────────────
export const BRAND = {
  // Primary (deep maroon — matches the frontend PRIMARY_COLOR)
  primary: "701A40",
  primaryRgb: [112, 26, 64] as [number, number, number],

  // Accent / header bar
  headerBg: "1E3A5F",
  headerFg: "FFFFFF",

  // Row fill
  altRowBg: "EBF2FA",
  borderColor: "B0C4DE",

  // Status colours (Excel ARGB, no alpha prefix needed for fills)
  done: "16A34A", // green-700
  pending: "D97706", // amber-600
  partial: "7C3AED", // violet-600
  danger: "DC2626", // red-600

  // PDF hex with #
  pdf: {
    // Pastel-friendly palette: softer hues for a lighter, modern look
    primary: "#B77AAE", // pastel magenta
    headerBg: "#8FB7E3", // pastel blue
    headerFg: "#FFFFFF",
    altRow: "#F7FBFF",
    border: "#E6EDF6",
    muted: "#55606A",
    done: "#7BC47F", // pastel green
    pending: "#F0A76B", // pastel orange
    partial: "#CBB3F8", // pastel violet
    white: "#FFFFFF",
    lightGray: "#F4F6F8",
    text: "#1F2937",
  },
} as const;

// ── Excel helpers ─────────────────────────────────────────────────────────────
export const XL = {
  applyHeader(cell: import("exceljs").Cell) {
    cell.font = {
      bold: true,
      color: { argb: BRAND.headerFg },
      size: 10,
      name: "Calibri",
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: BRAND.headerBg },
    };
    cell.alignment = {
      vertical: "middle",
      horizontal: "center",
      wrapText: false,
    };
    cell.border = {
      bottom: { style: "medium", color: { argb: BRAND.borderColor } },
      right: { style: "thin", color: { argb: BRAND.borderColor } },
    };
  },

  applyDataCell(cell: import("exceljs").Cell, alt: boolean) {
    cell.font = { size: 9, name: "Calibri" };
    cell.alignment = { vertical: "middle", wrapText: false };
    if (alt)
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: BRAND.altRowBg },
      };
    cell.border = {
      bottom: { style: "hair", color: { argb: BRAND.borderColor } },
      right: { style: "hair", color: { argb: BRAND.borderColor } },
    };
  },

  applySummaryHeader(cell: import("exceljs").Cell) {
    cell.font = {
      bold: true,
      color: { argb: BRAND.headerFg },
      size: 10,
      name: "Calibri",
    };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: BRAND.primary },
    };
    cell.alignment = { horizontal: "center", vertical: "middle" };
  },

  statusColor(status: string): string {
    const s = status?.toLowerCase();
    if (s === "done") return BRAND.done;
    if (s === "pending") return BRAND.pending;
    if (s === "partial_done" || s === "partial done") return BRAND.partial;
    return BRAND.borderColor;
  },
} as const;

// ── PDF helpers ───────────────────────────────────────────────────────────────
export const PDF_MARGIN = 36;

export function createPdfDoc(landscape = false) {
  return new PDFDocument({
    margin: PDF_MARGIN,
    size: "A4",
    layout: landscape ? "landscape" : "portrait",
    bufferPages: true,
    info: { Author: "Field Service Management System" },
  });
}

export function collectPdfBuffer(
  doc: InstanceType<typeof PDFDocument>,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

// Draw the branded top bar present on every page
export function drawPdfPageHeader(
  doc: InstanceType<typeof PDFDocument>,
  title: string,
  subtitle: string,
) {
  const w = doc.page.width;
  const BAR_H = 56;

  // Primary colour bar
  doc.rect(0, 0, w, BAR_H).fill(BRAND.pdf.primary);

  // White logotype area on left
  doc.rect(0, 0, 10, BAR_H).fill(BRAND.pdf.headerBg);

  // Title (slightly larger) and subtitle with better contrast
  doc
    .fillColor(BRAND.pdf.white)
    .fontSize(18)
    .font("Helvetica-Bold")
    .text(title, PDF_MARGIN, 10, {
      width: w - PDF_MARGIN * 2,
      align: "left",
      lineBreak: false,
    });

  // Subtitle / date
  doc
    .fillColor("rgba(255,255,255,0.9)")
    .fontSize(9)
    .font("Helvetica")
    .text(subtitle, PDF_MARGIN, 32, {
      width: w - PDF_MARGIN * 2,
      align: "left",
      lineBreak: false,
    });

  // Generated at — right side (muted)
  doc
    .fillColor(BRAND.pdf.muted)
    .fontSize(8)
    .text(`Generated: ${new Date().toLocaleString("en-IN")}`, 0, 22, {
      width: w - PDF_MARGIN,
      align: "right",
      lineBreak: false,
    });

  // Thin separator beneath header for clearer separation
  doc
    .fillColor(BRAND.pdf.headerBg)
    .rect(0, BAR_H - 2, w, 2)
    .fill();
}

// Draw table column headers row
export function drawPdfTableHeader(
  doc: InstanceType<typeof PDFDocument>,
  cols: { label: string; width: number }[],
  x0: number,
  y: number,
  rowH = 18,
): number {
  const totalW = cols.reduce((s, c) => s + c.width, 0);
  doc.rect(x0, y, totalW, rowH).fill(BRAND.pdf.headerBg);

  let x = x0;
  doc.font("Helvetica-Bold").fontSize(7).fillColor(BRAND.pdf.white);
  for (const col of cols) {
    doc.text(col.label, x + 3, y + 5, {
      width: col.width - 6,
      ellipsis: true,
      lineBreak: false,
    });
    x += col.width;
  }
  return y + rowH;
}

// Draw a single data row — returns new y
export function drawPdfDataRow(
  doc: InstanceType<typeof PDFDocument>,
  cols: { key: string; width: number; align?: "left" | "right" | "center" }[],
  rowData: Record<string, string>,
  x0: number,
  y: number,
  rowH = 15,
  alt = false,
): number {
  const totalW = cols.reduce((s, c) => s + c.width, 0);
  doc.rect(x0, y, totalW, rowH).fill(alt ? BRAND.pdf.altRow : BRAND.pdf.white);
  doc.rect(x0, y, totalW, rowH).stroke(BRAND.pdf.border);

  let x = x0;
  doc.font("Helvetica").fontSize(7).fillColor(BRAND.pdf.text);
  for (const col of cols) {
    const val = rowData[col.key] ?? "—";
    doc.text(val, x + 3, y + 4, {
      width: col.width - 6,
      ellipsis: true,
      lineBreak: false,
      align: col.align ?? "left",
    });
    x += col.width;
  }
  return y + rowH;
}

// KV section used on summary / detail pages
export function drawPdfKvSection(
  doc: InstanceType<typeof PDFDocument>,
  items: { label: string; value: string; accent?: boolean }[],
  x0: number,
  y: number,
  colWidth = 240,
): number {
  const ROW_H = 20;
  items.forEach((item, i) => {
    const isAlt = i % 2 === 0;
    doc
      .rect(x0, y, colWidth * 2, ROW_H)
      .fill(isAlt ? BRAND.pdf.altRow : BRAND.pdf.white);
    doc.rect(x0, y, colWidth * 2, ROW_H).stroke(BRAND.pdf.border);

    doc
      .font("Helvetica-Bold")
      .fontSize(8)
      .fillColor(BRAND.pdf.muted)
      .text(item.label, x0 + 8, y + 6, {
        width: colWidth - 12,
        lineBreak: false,
      });

    doc
      .font("Helvetica")
      .fontSize(8)
      .fillColor(item.accent ? BRAND.pdf.primary : BRAND.pdf.text)
      .text(item.value, x0 + colWidth + 8, y + 6, {
        width: colWidth - 12,
        lineBreak: false,
      });

    y += ROW_H;
  });
  return y;
}

// Add page footers to all buffered pages
export function stampPdfFooters(
  doc: InstanceType<typeof PDFDocument>,
  title: string,
) {
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = 0; i < total; i++) {
    doc.switchToPage(range.start + i);
    const w = doc.page.width;
    const h = doc.page.height;

    doc.rect(0, h - 22, w, 22).fill(BRAND.pdf.lightGray);
    doc
      .fontSize(7)
      .fillColor(BRAND.pdf.muted)
      .font("Helvetica")
      .text(
        `${title}  ·  Page ${i + 1} of ${total}  ·  Field Service Management System`,
        PDF_MARGIN,
        h - 14,
        { width: w - PDF_MARGIN * 2, align: "center", lineBreak: false },
      );
  }
}

// Draw a coloured stat pill on PDF summary page
export function drawPdfStatPill(
  doc: InstanceType<typeof PDFDocument>,
  label: string,
  value: string,
  color: string,
  x: number,
  y: number,
  w = 120,
  h = 52,
) {
  // Soft background with slight opacity and a border for definition
  doc.rect(x, y, w, h).fill(color + "14"); // subtle background tint
  doc.strokeColor(BRAND.pdf.border).lineWidth(0.5).rect(x, y, w, h).stroke();
  // Accent stripe (slightly wider for pastel visibility)
  doc.rect(x, y, 8, h).fill(color);
  // Value in darker text for readability on pastel backgrounds
  doc
    .font("Helvetica-Bold")
    .fontSize(18)
    .fillColor(BRAND.pdf.text)
    .text(value, x + 18, y + 8, { width: w - 22, lineBreak: false });
  doc
    .font("Helvetica")
    .fontSize(8)
    .fillColor(BRAND.pdf.muted)
    .text(label, x + 18, y + 32, { width: w - 22, lineBreak: false });
}

// CSV helpers
export function escapeCsv(v: unknown): string {
  if (v === null || v === undefined) return "";
  const s = String(v);
  if (s.includes(",") || s.includes('"') || s.includes("\n"))
    return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function buildCsv(
  headers: string[],
  rows: Record<string, unknown>[],
): string {
  const head = headers.map(escapeCsv).join(",");
  if (!rows.length) return "\uFEFF" + head;
  const lines = rows.map((r) => headers.map((h) => escapeCsv(r[h])).join(","));
  return "\uFEFF" + [head, ...lines].join("\n");
}

export function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Date(d).toLocaleString("en-IN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function pct(n: number | null | undefined): string {
  return n != null ? `${n}%` : "—";
}

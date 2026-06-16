import ExcelJS from "exceljs";
import { XL } from "@/utils/exportTheme.mts";

export type ExportColumn = {
  header: string;
  key: string;
  width?: number;
};

export type ExportSheet = {
  name: string;
  columns: ExportColumn[];
  rows: Record<string, unknown>[];
};

export async function buildStyledWorkbook(
  sheets: ExportSheet[],
  meta?: { title?: string; subtitle?: string },
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Bidmi";
  workbook.created = new Date();
  if (meta?.title) workbook.title = meta.title;
  if (meta?.subtitle) workbook.subject = meta.subtitle;

  for (const sheet of sheets) {
    if (!sheet.rows.length && sheet.name !== "Overview") continue;

    const ws = workbook.addWorksheet(sheet.name.slice(0, 31), {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    ws.columns = sheet.columns.map((col) => ({
      header: col.header,
      key: col.key,
      width: col.width ?? Math.min(Math.max(col.header.length + 4, 14), 42),
    }));

    const headerRow = ws.getRow(1);
    headerRow.height = 24;
    sheet.columns.forEach((_, index) => {
      XL.applyHeader(headerRow.getCell(index + 1));
    });

    sheet.rows.forEach((row, rowIndex) => {
      const dataRow = ws.addRow(row);
      dataRow.height = 20;
      sheet.columns.forEach((_, index) => {
        XL.applyDataCell(dataRow.getCell(index + 1), rowIndex % 2 === 1);
      });
    });

    ws.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: sheet.columns.length },
    };
  }

  if (workbook.worksheets.length === 0) {
    const ws = workbook.addWorksheet("Empty");
    ws.addRow({ message: "No data available for export." });
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

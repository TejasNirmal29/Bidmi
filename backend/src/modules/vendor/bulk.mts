import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import multer from "multer";
import { AppError } from "@/middlewares/error.middleware.mts";
import { XL } from "@/utils/exportTheme.mts";
import { RFQ_CATEGORIES } from "@/constants/rfq-options.mts";

export const VENDOR_BULK_MAX_ROWS = 200;
export const VENDOR_BULK_EXAMPLE_EMAIL = "vendor@example.com";

export const VENDOR_BULK_COLUMNS = [
  { header: "Name", key: "name", width: 24 },
  { header: "Legal Name", key: "legalName", width: 24 },
  { header: "GST", key: "gst", width: 20 },
  { header: "PAN", key: "pan", width: 14 },
  { header: "Category", key: "category", width: 18 },
  { header: "Contact Person", key: "contactPerson", width: 20 },
  { header: "Email", key: "email", width: 28 },
  { header: "Secondary Email", key: "secondaryEmail", width: 28 },
  { header: "Phone", key: "phone", width: 18 },
  { header: "Website", key: "website", width: 24 },
  { header: "Bank", key: "bank", width: 18 },
  { header: "Location", key: "location", width: 18 },
  { header: "Address", key: "address", width: 36 },
] as const;

const HEADER_ALIASES: Record<string, (typeof VENDOR_BULK_COLUMNS)[number]["key"]> =
  {
    name: "name",
    vendor: "name",
    vendorname: "name",
    tradingname: "name",
    legalname: "legalName",
    gst: "gst",
    gstnumber: "gst",
    pan: "pan",
    pannumber: "pan",
    category: "category",
    supplycategory: "category",
    contactperson: "contactPerson",
    contact: "contactPerson",
    email: "email",
    primaryemail: "email",
    secondaryemail: "secondaryEmail",
    phone: "phone",
    primaryphone: "phone",
    website: "website",
    bank: "bank",
    bankname: "bank",
    location: "location",
    city: "location",
    address: "address",
    addressline1: "address",
  };

const REQUIRED_KEYS = [
  "name",
  "legalName",
  "gst",
  "pan",
  "category",
  "contactPerson",
  "email",
  "phone",
  "location",
  "address",
] as const;

export const vendorBulkUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(_req, file, cb) {
    const name = (file.originalname || "").toLowerCase();
    if (name.endsWith(".xlsx") || name.endsWith(".csv")) {
      cb(null, true);
      return;
    }
    cb(new AppError("Upload a .csv or .xlsx file", 400));
  },
}).single("file");

function normalizeHeader(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function cellText(value: ExcelJS.CellValue): string {
  if (value == null || value === "") return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("hyperlink" in value && "text" in value && value.text != null) {
      return String(value.text).trim();
    }
    if ("text" in value && value.text != null) return String(value.text).trim();
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("").trim();
    }
    if ("hyperlink" in value && value.hyperlink) {
      return String(value.hyperlink).replace(/^mailto:/i, "").trim();
    }
  }
  return String(value).trim();
}

function pickWorksheet(workbook: ExcelJS.Workbook) {
  const named = workbook.getWorksheet("Vendors");
  if (named) return named;
  return (
    workbook.worksheets.find(
      (sheet) => sheet.name.toLowerCase() !== "instructions",
    ) ?? workbook.worksheets[0]
  );
}

function mapHeaderRow(row: ExcelJS.Row) {
  const columnMap = new Map<number, (typeof VENDOR_BULK_COLUMNS)[number]["key"]>();
  row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const alias = HEADER_ALIASES[normalizeHeader(cellText(cell.value))];
    if (alias) columnMap.set(colNumber, alias);
  });
  return columnMap;
}

export type ParsedVendorBulkRow = {
  row: number;
  data: Record<string, string>;
};

async function loadWorkbook(file: {
  buffer: Buffer;
  originalname: string;
}): Promise<ExcelJS.Workbook> {
  const workbook = new ExcelJS.Workbook();
  const name = (file.originalname || "").toLowerCase();
  if (name.endsWith(".csv")) {
    await workbook.csv.read(Readable.from(file.buffer));
    return workbook;
  }
  // exceljs types Buffer as ArrayBuffer, which conflicts with Node's Buffer
  await workbook.xlsx.load(
    new Uint8Array(file.buffer) as unknown as ArrayBuffer,
  );
  return workbook;
}

export async function parseVendorBulkFile(file: {
  buffer: Buffer;
  originalname: string;
}): Promise<ParsedVendorBulkRow[]> {
  const workbook = await loadWorkbook(file);
  const sheet = pickWorksheet(workbook);
  if (!sheet) throw new AppError("The file has no worksheet", 400);

  const maxScan = Math.max(sheet.rowCount || 1, 15);
  let headerRowNumber = 1;
  let columnMap = new Map<number, (typeof VENDOR_BULK_COLUMNS)[number]["key"]>();
  for (let i = 1; i <= Math.min(maxScan, 10); i += 1) {
    const mapped = mapHeaderRow(sheet.getRow(i));
    if (mapped.size >= 4) {
      headerRowNumber = i;
      columnMap = mapped;
      break;
    }
  }

  const missing = REQUIRED_KEYS.filter(
    (key) => ![...columnMap.values()].includes(key),
  );
  if (missing.length) {
    throw new AppError(
      `Missing required column(s): ${missing.join(", ")}. Download the template and keep the header row.`,
      400,
    );
  }

  const rows: ParsedVendorBulkRow[] = [];
  let skippedExample = 0;
  const lastRow = Math.max(
    sheet.rowCount || 0,
    sheet.actualRowCount || 0,
    sheet.lastRow?.number ?? 0,
    headerRowNumber + 1,
  );
  const seen = new Set<number>();

  const ingestRow = (excelRow: ExcelJS.Row, rowNumber: number) => {
    if (rowNumber <= headerRowNumber || seen.has(rowNumber)) return;
    seen.add(rowNumber);
    const data: Record<string, string> = {};
    for (const [colNumber, key] of columnMap.entries()) {
      data[key] = cellText(excelRow.getCell(colNumber).value);
    }
    const hasValue = Object.values(data).some((value) => value);
    if (!hasValue) return;
    if (data.email?.toLowerCase() === VENDOR_BULK_EXAMPLE_EMAIL) {
      skippedExample += 1;
      return;
    }
    rows.push({ row: rowNumber, data });
  };

  sheet.eachRow({ includeEmpty: false }, (excelRow, rowNumber) => {
    ingestRow(excelRow, rowNumber);
  });
  for (let rowNumber = headerRowNumber + 1; rowNumber <= lastRow; rowNumber += 1) {
    ingestRow(sheet.getRow(rowNumber), rowNumber);
  }

  if (!rows.length) {
    throw new AppError(
      skippedExample
        ? "Only the example row was found. Replace it with real vendor details, then upload again."
        : "No vendor rows found in the file. Keep the header row and add vendors on the Vendors sheet.",
      400,
    );
  }
  if (rows.length > VENDOR_BULK_MAX_ROWS) {
    throw new AppError(
      `Upload at most ${VENDOR_BULK_MAX_ROWS} vendors at a time`,
      400,
    );
  }
  return rows;
}

export async function buildVendorBulkTemplate(
  categories: string[] = [...RFQ_CATEGORIES],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Bidmi";
  workbook.created = new Date();

  const vendors = workbook.addWorksheet("Vendors", {
    views: [{ state: "frozen", ySplit: 1 }],
  });
  vendors.columns = VENDOR_BULK_COLUMNS.map((col) => ({
    header: col.header,
    key: col.key,
    width: col.width,
  }));
  const headerRow = vendors.getRow(1);
  headerRow.height = 24;
  VENDOR_BULK_COLUMNS.forEach((_, index) => {
    XL.applyHeader(headerRow.getCell(index + 1));
  });
  const sample = vendors.addRow({
    name: "Example Vendor",
    legalName: "Example Vendor Pvt Ltd",
    gst: "27AABCU9603R1ZM",
    pan: "AABCU9603R",
    category: categories[0] ?? RFQ_CATEGORIES[0],
    contactPerson: "Priya Sharma",
    email: VENDOR_BULK_EXAMPLE_EMAIL,
    secondaryEmail: "accounts@example.com",
    phone: "+91-98765-43210",
    website: "https://example.com",
    bank: "HDFC Bank",
    location: "Mumbai",
    address: "12 Marine Drive, Mumbai",
  });
  sample.height = 20;
  VENDOR_BULK_COLUMNS.forEach((_, index) => {
    XL.applyDataCell(sample.getCell(index + 1), false);
  });

  const instructions = workbook.addWorksheet("Instructions");
  instructions.columns = [
    { header: "Field", key: "field", width: 22 },
    { header: "Required", key: "required", width: 12 },
    { header: "Notes", key: "notes", width: 56 },
  ];
  XL.applyHeader(instructions.getRow(1).getCell(1));
  XL.applyHeader(instructions.getRow(1).getCell(2));
  XL.applyHeader(instructions.getRow(1).getCell(3));
  const notes = [
    ["Name", "Yes", "Trading / display name"],
    ["Legal Name", "Yes", "Registered legal name"],
    ["GST", "Yes", "15-character GSTIN"],
    ["PAN", "Yes", "10-character PAN"],
    ["Category", "Yes", categories.join(", ") || RFQ_CATEGORIES.join(", ")],
    ["Contact Person", "Yes", "Primary contact name"],
    ["Email", "Yes", "Primary email (unique, used for portal login)"],
    ["Secondary Email", "No", "Optional; must differ from primary email"],
    ["Phone", "Yes", "Primary phone number"],
    ["Website", "No", "Company website"],
    ["Bank", "No", "Bank name"],
    ["Location", "Yes", "City or city, state"],
    ["Address", "Yes", "Full address"],
    [
      "Example row",
      "—",
      "Delete the example row (vendor@example.com) before uploading",
    ],
  ];
  notes.forEach((note, index) => {
    const row = instructions.addRow({
      field: note[0],
      required: note[1],
      notes: note[2],
    });
    [1, 2, 3].forEach((col) => XL.applyDataCell(row.getCell(col), index % 2 === 1));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

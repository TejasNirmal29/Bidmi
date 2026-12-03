import assert from "node:assert/strict";
import test from "node:test";
import { buildVendorReportSummaryRows, escapeReportHtml, formatVendorReportPeriod } from "./vendorReportExport.mjs";

test("vendor report summary exports the authoritative PO KPI field", () => {
  const rows = buildVendorReportSummaryRows({
    rfqsInvited: 4,
    totalAwardedValue: 1200,
    poValue: 950,
    totalPoValue: 9999,
    currency: "INR",
  });

  assert.equal(rows.find((row) => row.metric === "Total PO Value")?.value, 950);
  assert.equal(rows.find((row) => row.metric === "Currency")?.value, "INR");
});

test("vendor report export period labels support bounded and open-ended ranges", () => {
  assert.equal(formatVendorReportPeriod({}), "All available dates");
  assert.match(formatVendorReportPeriod({ fromDate: "2026-01-01T00:00:00.000Z", toDate: "2026-01-31T18:29:59.999Z" }), /–/);
  assert.match(formatVendorReportPeriod({ fromDate: "2026-01-01T00:00:00.000Z" }), /Any$/);
});

test("printable report values are escaped before writing HTML", () => {
  assert.equal(escapeReportHtml(`<script title='x'>&`), "&lt;script title=&#39;x&#39;&gt;&amp;");
});

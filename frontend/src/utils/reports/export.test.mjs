import test from "node:test";
import assert from "node:assert/strict";
import { buildCsvContent } from "./export.js";

test("CSV export protects formula-like text while preserving numeric negatives", () => {
  const csv = buildCsvContent([
    { vendor: "=HYPERLINK(\"https://example.test\")", amount: -15.25 },
    { vendor: "  @SUM(A1:A2)", amount: 0 },
  ], [
    { title: "Vendor", dataIndex: "vendor" },
    { title: "Amount", dataIndex: "amount" },
  ]);
  assert.equal(csv, 'Vendor,Amount\n"\'=HYPERLINK(""https://example.test"")",-15.25\n\'  @SUM(A1:A2),0');
});

test("CSV export quotes commas, quotes and newlines", () => {
  assert.equal(
    buildCsvContent([{ text: 'North, "special"\nunit' }], [{ title: "Text", dataIndex: "text" }]),
    'Text\n"North, ""special""\nunit"',
  );
});

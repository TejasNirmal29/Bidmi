import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_RFQ_CLAUSES,
  clausesFromDefaultTemplate,
  parseTermsDocument,
  serializeTermsHtml,
} from "./termsClauses.js";

test("clausesFromDefaultTemplate('rfq') returns structured default RFQ clauses", () => {
  const doc = clausesFromDefaultTemplate("rfq");
  assert.equal(doc.title, "Terms and conditions");
  assert.equal(doc.clauses.length, DEFAULT_RFQ_CLAUSES.clauses.length);
  assert.ok(doc.clauses.length >= 6);
});

test("serializeTermsHtml and parseTermsDocument round-trip RFQ terms cleanly", () => {
  const original = clausesFromDefaultTemplate("rfq");
  const html = serializeTermsHtml(original);
  assert.match(html, /^<p><strong>Terms and conditions<\/strong><\/p><ol>/);
  const parsed = parseTermsDocument(html);
  assert.equal(parsed.title, original.title);
  assert.deepEqual(parsed.clauses, original.clauses);
});

test("parseTermsDocument handles empty input gracefully", () => {
  assert.deepEqual(parseTermsDocument(""), { title: "", clauses: [""] });
  assert.deepEqual(parseTermsDocument(null), { title: "", clauses: [""] });
});

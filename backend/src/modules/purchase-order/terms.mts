import { sanitizeRichText } from "@/modules/shared/lib/html-sanitize.mts";

export const DEFAULT_PO_TERMS = `Terms of Purchase

(1) Pricing is as awarded on this purchase order unless otherwise stated.
(2) GST is applicable as per government regulations.
(3) Delivery is subject to product availability and the agreed ship-to address.
(4) Payment terms are as agreed between the parties.
(5) Warranty and support are as per manufacturer / supplier policy.
(6) Title and risk pass upon delivery to the agreed ship-to address.`;

export function resolvePoTerms(
  terms?: string | null,
  defaultTerms?: string | null,
): string {
  const fromTerms = sanitizeRichText(terms);
  if (fromTerms) return fromTerms;
  const fromDefault = sanitizeRichText(defaultTerms);
  if (fromDefault) return fromDefault;
  return DEFAULT_PO_TERMS;
}

export function formatTermsForPdf(
  terms?: string | null,
  defaultTerms?: string | null,
): string[] {
  const raw = resolvePoTerms(terms, defaultTerms);
  const lines: string[] = [];
  let numbered = 0;
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^\(?\d+[.)\-]\s*/.test(trimmed)) {
      numbered += 1;
      lines.push(trimmed.replace(/^\(?(\d+)[.)\-]\s*/, "($1) "));
      continue;
    }
    if (lines.length === 0) {
      lines.push(trimmed);
      continue;
    }
    numbered += 1;
    lines.push(`(${numbered}) ${trimmed}`);
  }
  return lines;
}

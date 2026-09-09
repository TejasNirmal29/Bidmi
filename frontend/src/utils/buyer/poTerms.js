import {
  clausesFromDefaultTemplate,
  serializeTermsPlain,
} from "@utils/termsClauses";

export const DEFAULT_PO_TERMS = serializeTermsPlain(
  clausesFromDefaultTemplate("po"),
);

export const PO_PAYMENT_TERMS = [
  "Net 15",
  "Net 30",
  "Net 45",
  "Net 60",
  "50% advance, 50% on delivery",
  "100% on delivery",
  "Advance",
  "Milestone based",
];

export function resolvePoTerms(terms, defaultTerms) {
  const own = String(terms ?? "").trim();
  if (own) return own;
  const fallback = String(defaultTerms ?? "").trim();
  return fallback || DEFAULT_PO_TERMS;
}

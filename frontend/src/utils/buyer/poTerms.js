export const DEFAULT_PO_TERMS = `Terms of Purchase

(1) Pricing is as awarded on this purchase order unless otherwise stated.
(2) GST is applicable as per government regulations.
(3) Delivery is subject to product availability and the agreed ship-to address.
(4) Payment terms are as agreed between the parties.
(5) Warranty and support are as per manufacturer / supplier policy.
(6) Title and risk pass upon delivery to the agreed ship-to address.`;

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

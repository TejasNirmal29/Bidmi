import { validateDocuments } from "@components/common/DocumentUploads";

export function computeQuotationLineTotal(line) {
  const qty = Math.max(Number(line.quantity) || 0, 0);
  const price = Math.max(Number(line.unitPrice) || 0, 0);
  const gstPercent = Number(line.gstPercent ?? 18);
  const discountPercent = Number(line.discountPercent ?? 0);
  const freightAmount = Number(line.freightAmount ?? 0);
  const baseAmount = price * qty * (1 - discountPercent / 100);
  const gstAmount = baseAmount * (gstPercent / 100);
  const total = Math.round(baseAmount + gstAmount + freightAmount);
  return {
    subtotal: baseAmount,
    gstAmount,
    total,
  };
}

export function computeQuotationTotals(lineItems = []) {
  return lineItems.reduce(
    (acc, line) => {
      const { subtotal, gstAmount, total } = computeQuotationLineTotal(line);
      acc.subtotal += subtotal;
      acc.gst += gstAmount;
      acc.grandTotal += total;
      return acc;
    },
    { subtotal: 0, gst: 0, grandTotal: 0 },
  );
}

export function minLineWarrantyMonths(quotation) {
  const lines = quotation?.lines ?? [];
  const values = lines
    .map((l) => Number(l.warrantyMonths))
    .filter((n) => Number.isFinite(n) && n >= 1);
  if (values.length) return Math.min(...values);
  const fallback = Number(quotation?.warrantyMonths);
  return Number.isFinite(fallback) && fallback >= 1 ? fallback : undefined;
}

export function formatWarrantyMonths(months) {
  if (months == null || months < 1) return "—";
  if (months % 12 === 0) {
    const years = months / 12;
    return `${years} yr${years > 1 ? "s" : ""}`;
  }
  return `${months} mo`;
}

export function quotationStatusLabel(status) {
  switch (status) {
    case "DRAFT":
      return "Draft saved";
    case "SUBMITTED":
      return "Submitted";
    case "REVISED":
      return "Revised";
    default:
      return status ?? "Not started";
  }
}

export function validateQuotationForSubmit(
  lineItems,
  formValues = {},
  {
    commercialDocs = [],
    requiredDocTypes = [],
    rfqLineCount = 0,
    requireTechnicalBid = false,
    requireLinkedDocs = true,
  } = {},
) {
  const errors = [];
  const pricedLines = lineItems.filter((item) => Number(item.unitPrice) > 0);

  if (rfqLineCount > 0 && pricedLines.length < rfqLineCount) {
    errors.push("Every RFQ line must have a unit price before submitting.");
  } else if (!pricedLines.length) {
    errors.push("At least one line item must have a unit price greater than zero.");
  }

  for (const line of lineItems) {
    if (Number(line.unitPrice) > 0) {
      const warranty = Number(line.warrantyMonths);
      if (!Number.isFinite(warranty) || warranty < 1) {
        errors.push("Each priced line must include warranty (months).");
        break;
      }
    }
  }

  if (!formValues.deliveryLeadDays || Number(formValues.deliveryLeadDays) < 1) {
    errors.push("Overall delivery lead time (days) is required.");
  }
  if (!formValues.paymentTerms?.trim()) {
    errors.push("Payment terms are required.");
  }

  if (requireTechnicalBid && formValues.isTechnicallyCompliant !== true) {
    errors.push("Technical compliance must be confirmed before submitting.");
  }

  if (formValues.quoteValidUntil) {
    const validUntil = new Date(formValues.quoteValidUntil);
    if (Number.isNaN(validUntil.getTime()) || validUntil <= new Date()) {
      errors.push("Quote validity date must be in the future.");
    }
  }

  if (requiredDocTypes.length > 0) {
    const { missing } = validateDocuments(
      commercialDocs,
      requiredDocTypes,
      { requireLinked: requireLinkedDocs },
    );
    if (missing.length) {
      errors.push(`Missing required documents: ${missing.join(", ")}`);
    }
  }
  return errors;
}

/** Returns human-readable reasons the quotation cannot be submitted yet. */
export function getQuotationSubmitBlockers(
  lineItems,
  formValues = {},
  options = {},
) {
  return validateQuotationForSubmit(lineItems, formValues, options);
}

export function buildSubmitQuotationPayload(lineItems, form = {}) {
  const warrantyYears = Number(form.warrantyYears);
  const supportYears = Number(form.supportYears);
  return {
    lines: lineItems.map((item) => ({
      rfqLineItemId: item.rfqLineItemId,
      quantity: Math.max(Number(item.quantity) || 0, 0.01),
      unitPrice: Number(item.unitPrice) || 0,
      gstPercent: Number(item.gstPercent ?? 18),
      discountPercent: Number(item.discountPercent ?? 0),
      freightAmount: Number(item.freightAmount ?? 0),
      warrantyMonths: item.warrantyMonths
        ? Number(item.warrantyMonths)
        : undefined,
      brandOffered: item.brandOffered?.trim() || undefined,
      lineRemarks: item.lineRemarks?.trim() || undefined,
    })),
    warrantyMonths: Number.isFinite(warrantyYears)
      ? warrantyYears * 12
      : form.warrantyMonths
        ? Number(form.warrantyMonths)
        : undefined,
    supportMonths: Number.isFinite(supportYears)
      ? supportYears * 12
      : form.supportMonths
        ? Number(form.supportMonths)
        : undefined,
    paymentTerms: form.paymentTerms?.trim() || undefined,
    deliveryLeadDays: form.deliveryLeadDays
      ? Number(form.deliveryLeadDays)
      : undefined,
    quoteValidUntil: form.quoteValidUntil
      ? typeof form.quoteValidUntil?.toDate === "function"
        ? form.quoteValidUntil.toDate().toISOString()
        : form.quoteValidUntil
      : undefined,
    commercialRemarks: form.commercialRemarks?.trim() || undefined,
    isTechnicallyCompliant: form.isTechnicallyCompliant,
    technicalComplianceNote:
      form.technicalComplianceNote?.trim() || undefined,
    asDraft: Boolean(form.asDraft),
  };
}

import { validateDocuments } from "@components/common/DocumentUploads";

export function computeQuotationLineTotal(
  line,
  { unitPriceIncludesGst = false } = {},
) {
  const qty = Math.max(Number(line.quantity) || 0, 0);
  const price = Math.max(Number(line.unitPrice) || 0, 0);
  const gstPercent = Number(line.gstPercent ?? 18);
  const discountPercent = Number(line.discountPercent ?? 0);
  const freightAmount = Number(line.freightAmount ?? 0);

  // `unitPrice` semantics are pricing-basis dependent:
  // - Ex-GST modes: unitPrice excludes GST
  // - Incl-GST modes: unitPrice includes GST per unit
  const discountFactor = 1 - discountPercent / 100;

  const exBaseAmount = unitPriceIncludesGst
    ? // totalBeforeFreight = unitPrice * qty * discountFactor
      // ex-gst base = totalBeforeFreight / (1 + gst%)
      (price * qty * discountFactor) / (1 + gstPercent / 100)
    : // Ex-GST mode: unitPrice is already ex-gst
      price * qty * discountFactor;

  const gstAmount = exBaseAmount * (gstPercent / 100);
  const total = Math.round(exBaseAmount + gstAmount + freightAmount);
  return {
    subtotal: exBaseAmount,
    gstAmount,
    freightAmount,
    total,
  };
}

export function computeQuotationTotals(
  lineItems = [],
  { unitPriceIncludesGst = false } = {},
) {
  return lineItems.reduce(
    (acc, line) => {
      const { subtotal, gstAmount, total } = computeQuotationLineTotal(line, {
        unitPriceIncludesGst,
      });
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
    requireLinkedDocs = true,
    pricingBasis = { includesFreight: false, unitPriceIncludesGst: false },
  } = {},
) {
  const errors = [];
  const includesFreight = Boolean(pricingBasis?.includesFreight);
  const pricedLines = lineItems.filter((item) => Number(item.unitPrice) > 0);

  if (rfqLineCount > 0 && pricedLines.length < rfqLineCount) {
    errors.push("Every RFQ line must have a unit price before submitting.");
  } else if (!pricedLines.length) {
    errors.push("At least one line item must have a unit price greater than zero.");
  }

  for (const line of lineItems) {
    if (Number(line.unitPrice) > 0) {
      const qty = Number(line.quantity);
      const requested = Number(line.requestedQuantity);
      if (!(qty > 0)) {
        errors.push("Each priced line must include available quantity.");
        break;
      }
      if (Number.isFinite(requested) && requested > 0 && qty > requested) {
        errors.push(
          "Available quantity cannot exceed the requested quantity for an item.",
        );
        break;
      }
      const warranty = Number(line.warrantyMonths);
      if (!Number.isFinite(warranty) || warranty < 1) {
        errors.push("Each priced line must include warranty (months).");
        break;
      }

      const freightProvided = line.freightAmount !== undefined;
      if (includesFreight && !freightProvided) {
        errors.push("Freight is required for this commercial comparison option.");
        break;
      }
      if (!includesFreight && freightProvided) {
        errors.push("Freight must not be provided when the selected pricing basis excludes freight.");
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
  const pricingBasis = form?.pricingBasis ?? {};
  const includesFreight = Boolean(pricingBasis?.includesFreight);

  return {
    lines: lineItems.map((item) => ({
      rfqLineItemId: item.rfqLineItemId,
      quantity: Math.max(Number(item.quantity) || 0, 0.01),
      unitPrice: Number(item.unitPrice) || 0,
      gstPercent: Number(item.gstPercent ?? 18),
      warrantyMonths: item.warrantyMonths
        ? Number(item.warrantyMonths)
        : undefined,
      brandOffered: item.brandOffered?.trim() || undefined,
      lineRemarks: item.lineRemarks?.trim() || undefined,
      ...(includesFreight
        ? { freightAmount: Number(item.freightAmount ?? 0) }
        : {}),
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

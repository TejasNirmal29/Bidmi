import { resolvePoTerms } from "./poTerms";

export const PO_SECTION_IDS = {
  addresses: "po-section-addresses",
  commercial: "po-section-commercial",
  terms: "po-section-terms",
  vendor: "po-section-vendor",
  budget: "po-section-budget",
  lines: "po-section-lines",
  official: "po-section-official",
};

/** Live PO fields checked before send (mirrors backend completeness.mts). */
export const LIVE_PO_REQUIREMENTS = [
  {
    key: "deliveryAddress",
    label: "Delivery address",
    sectionId: PO_SECTION_IDS.addresses,
    hint: "Add ship-to details, or fill bill-to and keep “Same as bill to” checked.",
  },
  {
    key: "paymentTerms",
    label: "Payment terms",
    sectionId: PO_SECTION_IDS.commercial,
    field: "paymentTerms",
    hint: "Choose when and how the vendor will be paid.",
  },
  {
    key: "expectedDeliveryDate",
    label: "Expected delivery date",
    sectionId: PO_SECTION_IDS.commercial,
    field: "expectedDeliveryDate",
    hint: "Pick the date goods should arrive.",
  },
  {
    key: "termsAndConditions",
    label: "Terms of Purchase",
    sectionId: PO_SECTION_IDS.terms,
    field: "termsAndConditions",
    hint: "Review the terms that print on the PO PDF.",
  },
  {
    key: "vendorGstin",
    label: "Vendor GSTIN",
    sectionId: PO_SECTION_IDS.vendor,
    external: true,
    hint: "Add GSTIN on the vendor profile — it cannot be edited on the PO.",
  },
  {
    key: "lineItems",
    label: "Line items",
    sectionId: PO_SECTION_IDS.lines,
    hint: "Awarded line items from the bid.",
  },
];

export const LEGACY_PO_REQUIREMENTS = [
  {
    key: "amount",
    label: "PO amount",
    sectionId: PO_SECTION_IDS.commercial,
    hint: "Enter the payable amount.",
  },
  {
    key: "originalFile",
    label: "Original PO file",
    sectionId: PO_SECTION_IDS.official,
    hint: "Upload the signed purchase order document.",
  },
];

export function scrollToPoSection(sectionId) {
  const node = document.getElementById(sectionId);
  if (!node) return;
  node.scrollIntoView({ behavior: "smooth", block: "start" });
}

function trim(value) {
  return String(value ?? "").trim();
}

function hasStreetAddress(values, prefix) {
  return Boolean(trim(values?.[`${prefix}Address`]));
}

function hasDeliveryDate(value) {
  if (value == null || value === "") return false;
  if (typeof value?.isValid === "function") return value.isValid();
  return Number.isFinite(new Date(value).getTime());
}

/** Client-side mirror of backend missing checks for inline form validation. */
export function evaluatePoFormCompleteness(values = {}, po = {}) {
  const missing = [];
  const isLegacy = po.origin === "LEGACY";

  if (!(Number(po.netPayableAmount) > 0)) {
    missing.push("amount");
  }

  if (isLegacy) {
    const hasFile = (po.documents ?? []).some(
      (doc) => doc.documentType === "Original PO" && doc.fileUrl,
    );
    if (!hasFile && !(po.lineItems ?? []).length) {
      missing.push("originalFile");
    }
    return missing;
  }

  if (!trim(po.vendor?.gstNumber)) {
    missing.push("vendorGstin");
  }

  const sameAsBilling = values.shippingSameAsBilling !== false;
  if (sameAsBilling) {
    if (!hasStreetAddress(values, "billing")) {
      missing.push("deliveryAddress");
    }
  } else if (!hasStreetAddress(values, "shipping")) {
    missing.push("deliveryAddress");
  }

  if (!trim(values.paymentTerms)) {
    missing.push("paymentTerms");
  }

  const terms = resolvePoTerms(values.termsAndConditions, po.defaultTerms);
  if (!trim(terms)) {
    missing.push("termsAndConditions");
  }

  if (!hasDeliveryDate(values.expectedDeliveryDate)) {
    missing.push("expectedDeliveryDate");
  }

  if (!(po.lineItems ?? []).length) {
    missing.push("lineItems");
  }

  return missing;
}

export function requirementPreview(item, formValues = {}, po = {}) {
  switch (item.key) {
    case "expectedDeliveryDate": {
      const raw = formValues.expectedDeliveryDate ?? po.expectedDeliveryDate;
      return hasDeliveryDate(raw) ? raw : null;
    }
    case "paymentTerms":
      return trim(formValues.paymentTerms) || trim(po.paymentTerms) || null;
    case "deliveryAddress": {
      const sameAsBilling = formValues.shippingSameAsBilling !== false;
      const prefix = sameAsBilling ? "billing" : "shipping";
      const street = trim(formValues[`${prefix}Address`]) || trim(po[`${prefix}Address`]);
      const city = trim(formValues[`${prefix}City`]) || trim(po[`${prefix}City`]);
      if (street && city) return `${street}, ${city}`;
      return street || city || null;
    }
    case "termsAndConditions": {
      const terms = resolvePoTerms(formValues.termsAndConditions, po.defaultTerms);
      return trim(terms) ? "Ready for PDF" : null;
    }
    case "vendorGstin":
      return trim(po.vendor?.gstNumber) || null;
    case "lineItems":
      return (po.lineItems ?? []).length
        ? `${po.lineItems.length} item(s)`
        : null;
    case "amount":
      return Number(po.netPayableAmount) > 0
        ? String(po.netPayableAmount)
        : null;
    default:
      return null;
  }
}

export function missingLabelsForKeys(keys = [], requirements = LIVE_PO_REQUIREMENTS) {
  const byKey = Object.fromEntries(requirements.map((item) => [item.key, item.label]));
  return keys.map((key) => ({ key, label: byKey[key] ?? key }));
}

export function poWorkflowMessage({ status, approvalRequired, sent }) {
  if (sent) return null;
  if (status === "PENDING_APPROVAL") {
    return "In internal review. Terms and commercial fields are locked until approved or returned to draft.";
  }
  if (status === "APPROVED") {
    return "Approved and ready to send. You can still edit — changing amount or Terms of Purchase may require approval again.";
  }
  if (status === "DRAFT" && approvalRequired) {
    return "Complete the checklist below, then submit for approval. The vendor is notified only when you send.";
  }
  if (status === "DRAFT") {
    return "Complete the checklist below, then send to the vendor. Saving never notifies the vendor.";
  }
  return null;
}

export function poNextStepTitle({ workflow, status, approvalRequired }) {
  if (workflow?.canApprove) return "Approve this purchase order";
  if (workflow?.canSubmit && approvalRequired) return "Submit for approval";
  if (["DRAFT", "APPROVED"].includes(status)) return "Send to vendor";
  return null;
}

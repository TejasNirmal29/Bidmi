import dayjs from "dayjs";
import { RFQ_STATUS } from "@constants/buyer";
import {
  PO_STATUS_META,
  QUOTATION_STATUS_META,
} from "@contracts/rfq";
import { VendorSelectionMode } from "@constants/rfq";
import { buildDocumentRequirementsPayload } from "@utils/documents";
import { mapNegotiationFormToApi } from "@utils/negotiation";

export function formatDate(value, format = "DD MMM YYYY") {
  if (!value) return "—";
  return dayjs(value).format(format);
}

export function formatDateTime(value) {
  if (!value) return "—";
  return dayjs(value).format("DD MMM YYYY, HH:mm");
}

export function currencySymbol(currency = "INR") {
  try {
    const part = new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    })
      .formatToParts(0)
      .find((item) => item.type === "currency");
    return part?.value ?? currency;
  } catch {
    return currency;
  }
}

export function formatCurrency(amount, currency = "INR") {
  if (amount == null || Number.isNaN(Number(amount))) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(amount));
}

export function getStatusMeta(status) {
  return (
    RFQ_STATUS[status] ??
    PO_STATUS_META[status] ??
    QUOTATION_STATUS_META[status] ?? {
      label: status ?? "Unknown",
      color: "default",
    }
  );
}

/**
 * Convert DocumentUploads value format to the attachments array
 * expected by CreateRfqDto.
 *
 * documents format:  [{ type: "BOQ", files: [{ name, size, mimeType, fileUrl }] }]
 * attachments format: [{ fileUrl, displayName, documentType, mimeType, fileSizeBytes }]
 */
function documentsToAttachments(documents = []) {
  const attachments = [];
  for (const doc of documents) {
    for (const file of doc.files || []) {
      if (!file.fileUrl || file.uploading || file.error) continue;
      attachments.push({
        fileUrl: file.fileUrl,
        displayName: file.name,
        documentType: doc.type,
        mimeType: file.mimeType || undefined,
        fileSizeBytes: file.size || undefined,
      });
    }
  }
  return attachments.length > 0 ? attachments : undefined;
}

export function buildCreateRfqPayload(
  form,
  lineItems,
  invitedVendorIds,
  documents = [],
  options = {},
) {
  const attachments = documentsToAttachments(documents);
  const {
    buyerDocTypes = [],
    buyerRequiredTypes = [],
    vendorRequirements = [],
  } = options;

  const documentRequirements = buildDocumentRequirementsPayload(
    buyerDocTypes,
    buyerRequiredTypes,
    vendorRequirements,
  );

  return {
    title: form.title.trim(),
    category: form.category,
    requestingDept: form.requestingDept,
    projectReference: form.projectReference?.trim() || undefined,
    currency: form.currency,
    deliveryLocation: form.deliveryLocation?.trim() || undefined,
    description: form.description?.trim() || undefined,
    submissionDeadline: form.submissionDeadline
      ? dayjs(form.submissionDeadline).toISOString()
      : undefined,
    expectedDelivery: form.expectedDelivery
      ? dayjs(form.expectedDelivery).endOf("day").toISOString()
      : undefined,
    allowQuotationRevisions: form.allowQuotationRevisions,
    isBlindBidding:
      form.vendorSelectionMode === VendorSelectionMode.SEALED
        ? true
        : form.isBlindBidding,
    ...mapNegotiationFormToApi(form),
    leaderboardEnabled: form.leaderboardEnabled !== false,
    leaderboardShowRank:
      form.leaderboardEnabled === false
        ? true
        : form.leaderboardShowRank !== false,
    leaderboardShowNames:
      form.leaderboardEnabled === false
        ? false
        : form.leaderboardShowNames === true,
    leaderboardShowPrices:
      form.leaderboardEnabled === false
        ? true
        : form.leaderboardShowPrices !== false,
    leaderboardOwnRankOnly:
      form.leaderboardEnabled === false
        ? false
        : form.leaderboardOwnRankOnly === true,
    termsAndConditions: form.termsAndConditions || undefined,
    commercialComparisonMode: form.commercialComparisonMode ?? "GRAND_TOTAL",
    rfqType: form.rfqType ?? "PRIVATE",
    vendorSelectionMode: form.vendorSelectionMode ?? "SPECIFIC",
    invitedVendorIds,
    budgetAmount: Number(form.budgetAmount),
    lineItems: lineItems.map((item, index) => ({
      lineCode: item.lineCode?.trim() || `L${index + 1}`,
      name: item.name.trim(),
      description: item.description?.trim() || undefined,
      quantity: Math.max(Number(item.quantity) || 0, 0.01),
      uom: item.uom,
      sortPosition: index,
    })),
    ...(attachments ? { attachments } : {}),
    ...(documentRequirements ? { documentRequirements } : {}),
  };
}

/** Same shape as create — used for DRAFT PATCH updates. */
export function buildUpdateRfqPayload(
  form,
  lineItems,
  invitedVendorIds,
  documents = [],
  options = {},
) {
  const payload = buildCreateRfqPayload(
    form,
    lineItems,
    invitedVendorIds,
    documents,
    options,
  );
  // Always send attachments so removals sync on draft update.
  return {
    ...payload,
    attachments: documentsToAttachments(documents) ?? [],
    // PATCH must distinguish an intentional clear from an omitted field.
    projectReference: form.projectReference?.trim() || null,
    deliveryLocation: form.deliveryLocation?.trim() || null,
    description: form.description?.trim() || null,
    termsAndConditions: form.termsAndConditions || null,
    expectedDelivery: form.expectedDelivery
      ? dayjs(form.expectedDelivery).endOf("day").toISOString()
      : null,
  };
}

/** Map RFQ attachments into DocumentUploads value format. */
export function attachmentsToDocumentsValue(attachments = []) {
  const byType = new Map();
  for (const att of attachments) {
    const type = att.documentType || "Other";
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push({
      id: att.id,
      name: att.displayName || att.fileUrl,
      size: att.fileSizeBytes || 0,
      mimeType: att.mimeType,
      fileUrl: att.fileUrl,
    });
  }
  return Array.from(byType.entries()).map(([type, files]) => ({ type, files }));
}

import dayjs from "dayjs";
import { RFQ_STATUS } from "@constants/buyer";

export function formatDate(value, format = "DD MMM YYYY") {
  if (!value) return "—";
  return dayjs(value).format(format);
}

export function formatDateTime(value) {
  if (!value) return "—";
  return dayjs(value).format("DD MMM YYYY, HH:mm");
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
  return RFQ_STATUS[status] ?? { label: status ?? "Unknown", color: "default" };
}

export function buildCreateRfqPayload(form, lineItems, invitedVendorIds) {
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
      ? dayjs(form.expectedDelivery).toISOString()
      : undefined,
    allowQuotationRevisions: form.allowQuotationRevisions,
    allowClarifications: form.allowClarifications,
    isBlindBidding: form.isBlindBidding,
    isMultiRoundNegotiation: form.isMultiRoundNegotiation,
    requireTechnicalBid: form.requireTechnicalBid,
    invitedVendorIds,
    timerDurationValue: form.timerDurationValue || undefined,
    timerDurationUnit: form.timerDurationUnit,
    lineItems: lineItems.map((item, index) => ({
      lineCode: item.lineCode?.trim() || `L${index + 1}`,
      name: item.name.trim(),
      description: item.description?.trim() || undefined,
      quantity: Math.max(Number(item.quantity) || 0, 0.01),
      uom: item.uom,
      sortPosition: index,
    })),
  };
}

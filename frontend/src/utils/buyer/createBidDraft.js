import dayjs from "dayjs";

const DRAFT_VERSION = 1;
const KEY_PREFIX = "bidmi:create-bid-wizard:";

export function createBidDraftKey(userId, rfqId = null) {
  const who = userId || "buyer";
  return rfqId ? `${KEY_PREFIX}${who}:${rfqId}` : `${KEY_PREFIX}${who}:new`;
}

function toIso(value) {
  if (!value) return null;
  const parsed = dayjs(value);
  return parsed.isValid() ? parsed.toISOString() : null;
}

export function serializeCreateBidDraft({
  step = 0,
  form = {},
  lineItems = [],
  selectedVendorIds = [],
  documents = [],
  addedBuyerTypes = [],
  buyerRequiredTypes = [],
  vendorDocRequirements = [],
  vendorInviteCategory = "",
}) {
  return {
    version: DRAFT_VERSION,
    savedAt: Date.now(),
    step,
    form: {
      ...form,
      submissionDeadline: toIso(form.submissionDeadline),
      expectedDelivery: toIso(form.expectedDelivery),
    },
    lineItems,
    selectedVendorIds,
    documents: documents.map((row) => ({
      type: row.type,
      files: (row.files ?? [])
        .filter((file) => file.fileUrl && !file.uploading && !file.error)
        .map((file) => ({
          id: file.id,
          serverId: file.serverId,
          name: file.name,
          size: file.size,
          mimeType: file.mimeType,
          fileUrl: file.fileUrl,
        })),
    })),
    addedBuyerTypes,
    buyerRequiredTypes,
    vendorDocRequirements,
    vendorInviteCategory,
  };
}

export function readCreateBidDraft(userId, rfqId = null) {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(createBidDraftKey(userId, rfqId));
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (!draft || draft.version !== DRAFT_VERSION) return null;
    return draft;
  } catch {
    return null;
  }
}

export function writeCreateBidDraft(userId, rfqId, draft) {
  if (typeof window === "undefined" || !userId) return;
  try {
    localStorage.setItem(createBidDraftKey(userId, rfqId), JSON.stringify(draft));
  } catch {
    // Ignore quota / private-mode failures.
  }
}

export function clearCreateBidDraft(userId, rfqId = null) {
  if (typeof window === "undefined" || !userId) return;
  try {
    localStorage.removeItem(createBidDraftKey(userId, rfqId));
  } catch {
    // Ignore storage failures.
  }
}

export function restoreFormDates(form = {}) {
  return {
    ...form,
    submissionDeadline: form.submissionDeadline
      ? dayjs(form.submissionDeadline)
      : null,
    expectedDelivery: form.expectedDelivery
      ? dayjs(form.expectedDelivery)
      : null,
  };
}

export function draftHasProgress(draft) {
  if (!draft) return false;
  if (Number(draft.step) > 0) return true;
  if (String(draft.form?.title ?? "").trim()) return true;
  if ((draft.selectedVendorIds ?? []).length) return true;
  if ((draft.lineItems ?? []).some((item) => String(item.name ?? "").trim())) {
    return true;
  }
  if ((draft.addedBuyerTypes ?? []).length) return true;
  if ((draft.vendorDocRequirements ?? []).length) return true;
  return (draft.documents ?? []).some((row) => (row.files ?? []).length > 0);
}

export const GENERATED_PO_DOC_TYPE = "Generated PO";
export const ORIGINAL_PO_DOC_TYPE = "Original PO";

export const OFFICIAL_PO_DOC_TYPES = [
  GENERATED_PO_DOC_TYPE,
  ORIGINAL_PO_DOC_TYPE,
];

export const PO_DOC_TYPE = {
  ANNEXURE: "Annexure",
  OTHER: "Other",
};

export const PRE_SEND_UPLOAD_TYPES = [PO_DOC_TYPE.ANNEXURE, PO_DOC_TYPE.OTHER];

export const POST_SEND_UPLOAD_TYPES = [PO_DOC_TYPE.OTHER];

const LEGACY_RETURN_TYPES = ["Signed PO", "Delivery Challan", "Invoice"];

export function isOfficialPoDocument(type) {
  return OFFICIAL_PO_DOC_TYPES.includes(String(type ?? ""));
}

export function isReturnPoDocument(type) {
  return LEGACY_RETURN_TYPES.includes(String(type ?? ""));
}

export function defaultSendToVendor(type) {
  if (isOfficialPoDocument(type)) return true;
  if (type === "PO Copy" || type === PO_DOC_TYPE.ANNEXURE) return true;
  return false;
}

export function isVendorVisiblePoDocument(doc = {}) {
  if (isOfficialPoDocument(doc.documentType)) return true;
  if (isReturnPoDocument(doc.documentType)) return false;
  if (doc.documentType === "PO Copy") return true;
  return Boolean(doc.sendToVendor);
}

export function allowedUploadTypes({ actor, status }) {
  if (actor === "VENDOR") return [];
  if (["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(status)) {
    return POST_SEND_UPLOAD_TYPES;
  }
  return PRE_SEND_UPLOAD_TYPES;
}

export function splitPoDocuments(documents = []) {
  const official = [];
  const pack = [];
  for (const doc of documents) {
    if (isOfficialPoDocument(doc.documentType)) official.push(doc);
    else pack.push(doc);
  }
  return { official, pack, supporting: pack };
}

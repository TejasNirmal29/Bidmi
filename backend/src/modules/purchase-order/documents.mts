export const GENERATED_PO_DOC_TYPE = "Generated PO";
export const ORIGINAL_PO_DOC_TYPE = "Original PO";

export const OFFICIAL_PO_DOC_TYPES = [
  GENERATED_PO_DOC_TYPE,
  ORIGINAL_PO_DOC_TYPE,
] as const;

export const PO_DOC_TYPE = {
  ANNEXURE: "Annexure",
  OTHER: "Other",
} as const;

export const PRE_SEND_UPLOAD_TYPES = [
  PO_DOC_TYPE.ANNEXURE,
  PO_DOC_TYPE.OTHER,
] as const;

export const POST_SEND_UPLOAD_TYPES = [PO_DOC_TYPE.OTHER] as const;

const LEGACY_RETURN_TYPES = ["Signed PO", "Delivery Challan", "Invoice"] as const;

type PoDocLike = {
  documentType?: string | null;
  sendToVendor?: boolean | null;
};

export function isOfficialPoDocument(type?: string | null): boolean {
  return (OFFICIAL_PO_DOC_TYPES as readonly string[]).includes(String(type ?? ""));
}

export function isReturnPoDocument(type?: string | null): boolean {
  return (LEGACY_RETURN_TYPES as readonly string[]).includes(String(type ?? ""));
}

export function defaultSendToVendor(type: string): boolean {
  if (isOfficialPoDocument(type)) return true;
  if (type === "PO Copy" || type === PO_DOC_TYPE.ANNEXURE) return true;
  return false;
}

export function isVendorVisiblePoDocument(doc: PoDocLike): boolean {
  if (isOfficialPoDocument(doc.documentType)) return true;
  if (isReturnPoDocument(doc.documentType)) return false;
  if (doc.documentType === "PO Copy") return true;
  return Boolean(doc.sendToVendor);
}

export function allowedUploadTypes(opts: {
  actor: "BUYER" | "VENDOR";
  status: string;
}): readonly string[] {
  if (opts.actor === "VENDOR") return [];
  if (["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(opts.status)) {
    return POST_SEND_UPLOAD_TYPES;
  }
  return PRE_SEND_UPLOAD_TYPES;
}

/** A4 printable area — matches purchase-order PDF header/footer rendering. */
export const PO_LOGO_SPEC = {
  aspectRatio: "2.5 : 1",
  pdfDisplayMm: { width: 39, height: 15 },
  recommendedUploadPx: { width: 600, height: 240 },
  formats: "PNG (transparent background preferred), JPEG, or WebP",
  maxFileMb: 2,
};

export const PO_LETTERHEAD_SPEC = {
  pageSize: "A4",
  aspectRatio: "6.25 : 1",
  formats: "PNG, JPEG, or WebP; stored exactly as uploaded",
  maxFileMb: 2,
  recommendedUploadPx: { width: 1600, height: 256 },
};

export const PO_FOOTER_SPEC = {
  aspectRatio: "6.25 : 1 recommended",
  recommendedUploadPx: { width: 1600, height: 256 },
  formats: "PNG, JPEG, or WebP; stored exactly as uploaded",
  maxFileMb: 2,
};

export const PO_BRANDING_SLOTS = [
  {
    slot: "letterhead",
    label: "Header letterhead image",
    field: "poLetterheadUrl",
    spec: PO_LETTERHEAD_SPEC,
    specKind: "letterhead",
  },
  {
    slot: "logo",
    label: "Company logo (fallback)",
    field: "companyLogoUrl",
    spec: PO_LOGO_SPEC,
    specKind: "logo",
  },
  {
    slot: "footer",
    label: "Footer image (optional)",
    field: "poFooterImageUrl",
    spec: PO_FOOTER_SPEC,
    specKind: "footer",
  },
];

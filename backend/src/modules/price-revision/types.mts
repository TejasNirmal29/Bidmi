// PRICE REVISION
// ─────────────────────────────────────────────────────────────────────────────

export interface RequestPriceRevisionPayload {
  vendorId: string;
  requestedById: string;
  reasonText?: string;
  respondBy?: Date;
  internalNote?: string;
}

// ─────────────────────────────────────────────────────────────────────────────

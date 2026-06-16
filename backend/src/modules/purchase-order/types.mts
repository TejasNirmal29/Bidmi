// PURCHASE ORDER
// ─────────────────────────────────────────────────────────────────────────────

export interface GeneratePurchaseOrderPayload {
  poCode: string;
  rfqId: string;
  vendorId: string;
  subtotalAmount: number;
  totalGstAmount: number;
  netPayableAmount: number;
  paymentTerms?: string;
  deliveryTerms?: string;
  internalNotes?: string;
  expectedDeliveryDate?: Date;
  lineItems: PoLineItemPayload[];
}

export interface PoLineItemPayload {
  rfqLineItemId?: string;
  itemName: string;
  quantity: number;
  uom: string;
  unitPrice: number;
  gstPercent: number;
  lineTotal: number;
}

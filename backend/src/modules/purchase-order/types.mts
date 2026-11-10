// PURCHASE ORDER
// ─────────────────────────────────────────────────────────────────────────────

export interface GeneratePurchaseOrderPayload {
  poCode: string;
  organizationId?: string;
  rfqId?: string;
  vendorId: string;
  origin?: "LIVE" | "LEGACY" | "IRAVYA";
  status?: "DRAFT" | "PENDING_APPROVAL" | "APPROVED" | "ISSUED";
  issuedAt?: Date;
  validUntil?: Date | null;
  submittedAt?: Date;
  approvedAt?: Date;
  approvedByUserId?: string;
  rejectionReason?: string | null;
  amendmentReason?: string;
  parentPoId?: string;
  revisionNumber?: number;
  subtotalAmount: number;
  totalGstAmount: number;
  netPayableAmount: number;
  paymentTerms?: string;
  deliveryTerms?: string;
  termsAndConditions?: string;
  internalNotes?: string;
  expectedDeliveryDate?: Date | null;
  billingCompanyName?: string;
  billingContactName?: string;
  billingPhone?: string;
  billingAddress?: string;
  billingCity?: string;
  billingState?: string;
  billingPincode?: string;
  billingGstNumber?: string;
  shippingSameAsBilling?: boolean;
  shippingCompanyName?: string;
  shippingContactName?: string;
  shippingPhone?: string;
  shippingAddress?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingPincode?: string;
  shippingGstNumber?: string;
  lineItems: PoLineItemPayload[];
}

export interface PoLineItemPayload {
  rfqLineItemId?: string;
  itemName: string;
  itemDescription?: string;
  quantity: number;
  uom: string;
  unitPrice: number;
  gstPercent: number;
  gstInclusive?: boolean | null;
  taxClassification?: string | null;
  taxRuleCode?: string | null;
  isTaxExempt?: boolean | null;
  discountPercent?: number;
  lineTotal: number;
  warrantyMonths?: number;
}

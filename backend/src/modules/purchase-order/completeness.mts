import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { resolvePoTerms } from "./terms.mts";

export type MissingPoField = {
  key: string;
  label: string;
};

function trim(value?: string | null): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function hasRealDeliveryDate(value?: Date | string | null): boolean {
  if (value == null || value === "") return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time) && time >= Date.UTC(2001, 0, 1);
}

export function missingPoInformation(po: {
  origin?: string | null;
  paymentTerms?: string | null;
  termsAndConditions?: string | null;
  expectedDeliveryDate?: Date | string | null;
  shippingAddress?: string | null;
  billingAddress?: string | null;
  billingGstNumber?: string | null;
  shippingSameAsBilling?: boolean | null;
  netPayableAmount?: Decimalish;
  vendor?: { gstNumber?: string | null } | null;
  lineItems?: { length: number } | null;
  documents?: Array<{ documentType?: string | null; fileUrl?: string | null }> | null;
}): MissingPoField[] {
  const missing: MissingPoField[] = [];
  const isLegacy = po.origin === "LEGACY";
  const hasOriginalFile = (po.documents ?? []).some(
    (doc) => Boolean(doc.fileUrl) && doc.documentType === "Original PO",
  );

  if (!(Number(po.netPayableAmount) > 0)) {
    missing.push({ key: "amount", label: "PO amount missing" });
  }

  if (isLegacy) {
    if (!hasOriginalFile && !po.lineItems?.length) {
      missing.push({
        key: "originalFile",
        label: "Original PO file missing",
      });
    }
    return missing;
  }

  if (!trim(po.vendor?.gstNumber)) {
    missing.push({ key: "vendorGstin", label: "Vendor GSTIN missing" });
  }
  const sameAsBilling = po.shippingSameAsBilling !== false;
  if (sameAsBilling) {
    if (!trim(po.billingAddress)) {
      missing.push({
        key: "deliveryAddress",
        label: "Bill-to address required for delivery",
      });
    }
  } else if (!trim(po.shippingAddress)) {
    missing.push({
      key: "deliveryAddress",
      label: "Ship-to address required",
    });
  }
  if (!trim(po.paymentTerms)) {
    missing.push({ key: "paymentTerms", label: "Payment terms missing" });
  }
  if (!trim(resolvePoTerms(po.termsAndConditions))) {
    missing.push({
      key: "termsAndConditions",
      label: "Terms of Purchase missing",
    });
  }
  if (!hasRealDeliveryDate(po.expectedDeliveryDate)) {
    missing.push({
      key: "expectedDeliveryDate",
      label: "Expected delivery date missing",
    });
  }
  if (!po.lineItems?.length) {
    missing.push({ key: "lineItems", label: "Line items missing" });
  }

  return missing;
}

export const VENDOR_VISIBLE_PO_STATUSES = [
  "ISSUED",
  "ACKNOWLEDGED",
  "DELIVERED",
] as const;

export const PRE_SEND_PO_STATUSES = [
  "DRAFT",
  "PENDING_APPROVAL",
  "APPROVED",
] as const;

export const EDITABLE_PO_STATUSES = ["DRAFT", "APPROVED"] as const;

export const SENT_PO_STATUSES = [
  "ISSUED",
  "ACKNOWLEDGED",
  "DELIVERED",
] as const;

export function isVendorVisiblePoStatus(status: string): boolean {
  return (VENDOR_VISIBLE_PO_STATUSES as readonly string[]).includes(status);
}

export function isPreSendPoStatus(status: string): boolean {
  return (PRE_SEND_PO_STATUSES as readonly string[]).includes(status);
}

export function isEditablePoStatus(status: string): boolean {
  return (EDITABLE_PO_STATUSES as readonly string[]).includes(status);
}

export function approvalRequiredForAmount(
  amount: number,
  config?: {
    poRequireApproval?: boolean | null;
    poApprovalThreshold?: Decimalish;
  } | null,
): boolean {
  if (config?.poRequireApproval === false) return false;
  return amount >= Number(config?.poApprovalThreshold ?? 0);
}

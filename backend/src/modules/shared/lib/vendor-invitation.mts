import { AppError } from "@/middlewares/error.middleware.mts";

type InvitedVendorRfq = {
  invitedVendors: ReadonlyArray<{ vendorId: string }>;
};

export function isVendorInvited(
  rfq: InvitedVendorRfq,
  vendorId: string,
): boolean {
  return rfq.invitedVendors.some((iv) => iv.vendorId === vendorId);
}

export function assertVendorInvited(
  rfq: InvitedVendorRfq,
  vendorId: string,
): void {
  if (!isVendorInvited(rfq, vendorId)) {
    throw new AppError(`Vendor ${vendorId} is not invited to this RFQ`, 400);
  }
}

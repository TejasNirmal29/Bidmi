export interface RequestPriceRevisionPayload {
  vendorId: string;
  requestedById: string;
  offeredAmount: number;
  reasonText?: string;
  respondBy?: Date;
  internalNote?: string;
}

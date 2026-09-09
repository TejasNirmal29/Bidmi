export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function rfqRoom(rfqId: string): string {
  return `rfq:${rfqId}`;
}

export function negotiationRoom(negotiationId: string): string {
  return `negotiation:${negotiationId}`;
}

export function vendorRoom(vendorId: string): string {
  return `vendor:${vendorId}`;
}

export function buyerOrgRoom(organizationId: string): string {
  return `buyer-org:${organizationId}`;
}

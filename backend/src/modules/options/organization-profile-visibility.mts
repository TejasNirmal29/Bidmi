export function organizationProfileForBuyer<T extends { billingEmail?: string | null }>(
  profile: T,
  buyerPermission: string | null | undefined,
): T | Omit<T, "billingEmail"> {
  if (buyerPermission === "PROCUREMENT_ADMIN") return profile;
  const { billingEmail: _billingEmail, ...profileWithoutBillingEmail } = profile;
  return profileWithoutBillingEmail;
}

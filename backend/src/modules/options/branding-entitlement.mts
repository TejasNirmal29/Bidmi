import { assertFeature } from "@/lib/planLimits.mts";

export async function assertPoBrandingEntitlements(
  organizationId: string,
  input: {
    companyLogoUrl?: string | null;
    poLetterheadUrl?: string | null;
    poFooterImageUrl?: string | null;
  },
): Promise<void> {
  const hasValue = (value: string | null | undefined) => Boolean(value?.trim());
  if (hasValue(input.companyLogoUrl)) {
    await assertFeature(organizationId, "whiteLabel");
  }
  if (hasValue(input.poLetterheadUrl) || hasValue(input.poFooterImageUrl)) {
    await assertFeature(organizationId, "purchaseOrders");
  }
}

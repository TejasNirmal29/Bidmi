export type ProcurementTier = "TRIAL" | "UNIVERSAL" | "SILVER" | "GOLD" | "PLATINUM" | "DIAMOND";
export type OfferTier = "L1" | "L2" | "L3";
export type EffectiveSubscriptionStatus = "ACTIVE" | "SUSPENDED" | "EXPIRED";

const offerTierMap: Record<ProcurementTier, OfferTier[]> = {
  TRIAL: ["L1", "L2", "L3"],
  UNIVERSAL: ["L1", "L2", "L3"],
  SILVER: ["L1"],
  GOLD: ["L1", "L2"],
  PLATINUM: ["L1", "L2", "L3"],
  DIAMOND: ["L1", "L2", "L3"],
};

export function offerTiersForSubscription(tier: ProcurementTier): OfferTier[] {
  return [...offerTierMap[tier]];
}

export function effectiveSubscriptionStatus(
  subscription: { status: EffectiveSubscriptionStatus; startsAt: Date; endsAt: Date | null },
  now: Date,
): EffectiveSubscriptionStatus {
  if (subscription.status !== "ACTIVE") return subscription.status;
  if (subscription.startsAt > now || (subscription.endsAt && subscription.endsAt < now)) return "EXPIRED";
  return "ACTIVE";
}


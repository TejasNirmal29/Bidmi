interface BuyerOfferSelectionItem {
  tierOffers: Array<{
    tier: string;
    sourceSourcingId?: string | null;
    financialModel: string;
    vendorId?: string | null;
  }>;
}

export function hasSelectableBuyerOfferTier(items: BuyerOfferSelectionItem[], tier: string) {
  return items.length > 0 && items.every((item) => {
    const offer = item.tierOffers.find((entry) => entry.tier === tier);
    if (!offer) return false;
    if (offer.sourceSourcingId) return true;
    return offer.financialModel === "SHARED_UNIT_PRICE" && Boolean(offer.vendorId);
  });
}

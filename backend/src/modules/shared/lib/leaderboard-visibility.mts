export type LeaderboardVisibility = {
  showRank: boolean;
  showNames: boolean;
  showPrices: boolean;
  ownRankOnly: boolean;
};

export type LeaderboardVisibilityInput = {
  leaderboardEnabled?: boolean | null;
  leaderboardShowRank?: boolean | null;
  leaderboardShowNames?: boolean | null;
  leaderboardShowPrices?: boolean | null;
  leaderboardOwnRankOnly?: boolean | null;
};

const DEFAULT_VISIBILITY: LeaderboardVisibility = {
  showRank: true,
  showNames: false,
  showPrices: true,
  ownRankOnly: false,
};

export function resolveLeaderboardVisibility(
  rfq: LeaderboardVisibilityInput,
): LeaderboardVisibility {
  if (rfq.leaderboardEnabled === false) {
    return {
      showRank: false,
      showNames: false,
      showPrices: false,
      ownRankOnly: false,
    };
  }
  return {
    showRank: rfq.leaderboardShowRank !== false,
    showNames: rfq.leaderboardShowNames === true,
    showPrices: rfq.leaderboardShowPrices !== false,
    ownRankOnly: rfq.leaderboardOwnRankOnly === true,
  };
}

export function leaderboardVisibilityPayload(
  dto: LeaderboardVisibilityInput,
): LeaderboardVisibility {
  if (dto.leaderboardEnabled === false) {
    return DEFAULT_VISIBILITY;
  }
  return resolveLeaderboardVisibility(dto);
}

export function assertLeaderboardVisibilityConfigured(
  dto: LeaderboardVisibilityInput,
): void {
  if (dto.leaderboardEnabled === false) return;

  const visibility = resolveLeaderboardVisibility(dto);
  if (visibility.ownRankOnly) {
    if (!visibility.showRank && !visibility.showPrices) {
      throw new Error(
        "When using own rank only, enable show rank and/or show quoted price",
      );
    }
    return;
  }

  if (!visibility.showRank && !visibility.showNames && !visibility.showPrices) {
    throw new Error(
      "Select at least one of ranks, vendor names, or prices for the vendor leaderboard",
    );
  }
}

export type VendorLeaderboardRow = {
  vendorId: string;
  rankPosition?: number | null;
  rankLabel?: string | null;
  quotedAmount?: number | null;
  tradingName?: string | null;
  isSelf?: boolean;
};

export function maskVendorLeaderboardRows(
  rows: Array<{
    vendorId: string;
    rankPosition?: number | null;
    rankLabel?: string | null;
    quotedAmount?: unknown;
    vendor?: { tradingName?: string | null } | null;
  }>,
  vendorId: string,
  visibility: LeaderboardVisibility,
): VendorLeaderboardRow[] | null {
  if (visibility.ownRankOnly) return null;

  return rows.map((row) => ({
    vendorId: row.vendorId,
    rankPosition: visibility.showRank ? row.rankPosition : null,
    rankLabel: visibility.showRank ? row.rankLabel : null,
    quotedAmount: visibility.showPrices
      ? Number(row.quotedAmount) || 0
      : null,
    tradingName: visibility.showNames
      ? (row.vendor?.tradingName ?? null)
      : null,
    isSelf: row.vendorId === vendorId,
  }));
}

export function ownRankSnapshot(
  rows: Array<{
    vendorId: string;
    rankPosition?: number | null;
    rankLabel?: string | null;
    quotedAmount?: unknown;
  }>,
  vendorId: string,
  visibility: LeaderboardVisibility,
) {
  const self = rows.find((row) => row.vendorId === vendorId);
  if (!self) return null;
  return {
    rankPosition: visibility.showRank ? self.rankPosition : null,
    rankLabel: visibility.showRank ? self.rankLabel : null,
    quotedAmount: visibility.showPrices
      ? Number(self.quotedAmount) || 0
      : null,
  };
}

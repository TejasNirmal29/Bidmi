export const DEFAULT_LEADERBOARD_VISIBILITY = {
  leaderboardShowRank: true,
  leaderboardShowNames: false,
  leaderboardShowPrices: true,
  leaderboardOwnRankOnly: false,
};

export function resolveLeaderboardVisibility(form = {}) {
  if (form.leaderboardEnabled === false) {
    return {
      showRank: false,
      showNames: false,
      showPrices: false,
      ownRankOnly: false,
    };
  }
  return {
    showRank: form.leaderboardShowRank !== false,
    showNames: form.leaderboardShowNames === true,
    showPrices: form.leaderboardShowPrices !== false,
    ownRankOnly: form.leaderboardOwnRankOnly === true,
  };
}

export function validateLeaderboardVisibility(form = {}) {
  if (form.leaderboardEnabled === false) return [];
  const visibility = resolveLeaderboardVisibility(form);
  if (visibility.ownRankOnly) {
    if (!visibility.showRank && !visibility.showPrices) {
      return [
        "When using own rank only, select at least show my rank or show my quoted price",
      ];
    }
    return [];
  }
  if (!visibility.showRank && !visibility.showNames && !visibility.showPrices) {
    return [
      "When the leaderboard is active, select at least one of ranks, vendor names, or prices — or choose own rank only",
    ];
  }
  return [];
}

export function describeLeaderboardVisibility(form = {}) {
  if (form.leaderboardEnabled === false) return "Not active";
  const visibility = resolveLeaderboardVisibility(form);
  if (visibility.ownRankOnly) {
    const parts = ["Own rank only"];
    if (visibility.showRank) parts.push("rank shown");
    if (visibility.showPrices) parts.push("price shown");
    return parts.join(" · ");
  }
  const parts = [];
  if (visibility.showRank) parts.push("Ranks");
  if (visibility.showNames) parts.push("Names");
  if (visibility.showPrices) parts.push("Prices");
  return parts.length ? parts.join(", ") : "Not configured";
}

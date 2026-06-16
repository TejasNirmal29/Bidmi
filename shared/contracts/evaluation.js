/** Vendor evaluation lifecycle — aligned with Prisma VendorEvaluationStatus */

export const VendorEvaluationStatus = {
  UNDER_EVALUATION: "UNDER_EVALUATION",
  QUALIFIED: "QUALIFIED",
  RANKED: "RANKED",
  AWARD_RECOMMENDED: "AWARD_RECOMMENDED",
  AWARDED: "AWARDED",
  REJECTED: "REJECTED",
  DISQUALIFIED: "DISQUALIFIED",
  NOT_SELECTED: "NOT_SELECTED",
};

export const VENDOR_EVALUATION_STATUS_META = {
  UNDER_EVALUATION: {
    label: "Under Evaluation",
    color: "processing",
    badge: "default",
  },
  QUALIFIED: { label: "Qualified", color: "blue", badge: "default" },
  RANKED: { label: "Ranked", color: "cyan", badge: "default" },
  AWARD_RECOMMENDED: {
    label: "Award Recommended",
    color: "gold",
    badge: "gold",
  },
  AWARDED: { label: "Awarded", color: "success", badge: "winner" },
  REJECTED: { label: "Rejected", color: "error", badge: "default" },
  DISQUALIFIED: {
    label: "Disqualified",
    color: "error",
    badge: "default",
  },
  NOT_SELECTED: {
    label: "Not Selected",
    color: "default",
    badge: "default",
  },
};

export const RANK_MEDALS = {
  1: { emoji: "🥇", label: "Rank 1", ribbon: "gold", badge: "Winner" },
  2: { emoji: "🥈", label: "Rank 2", ribbon: "silver", badge: "Runner-Up" },
  3: { emoji: "🥉", label: "Rank 3", ribbon: "bronze", badge: "Top Performer" },
};

export function rankMedalForPosition(rankPosition) {
  const pos = Number(rankPosition);
  if (pos >= 1 && pos <= 3) return RANK_MEDALS[pos];
  if (pos > 3) return { emoji: null, label: `Rank ${pos}`, ribbon: "default", badge: null };
  return null;
}

export function evaluationStatusMeta(status) {
  return (
    VENDOR_EVALUATION_STATUS_META[status] ??
    VENDOR_EVALUATION_STATUS_META.UNDER_EVALUATION
  );
}

import { AppError } from "@/middlewares/error.middleware.mts";

/** Allowed RFQ status transitions — single source of truth for lifecycle guards. */
export const RFQ_STATUS_TRANSITIONS: Record<string, readonly string[]> = {
  DRAFT: ["PUBLISHED", "CANCELLED"],
  PUBLISHED: ["OPEN", "CANCELLED"],
  OPEN: ["CLOSED", "EVALUATION", "CANCELLED"],
  CLOSED: ["EVALUATION", "CANCELLED"],
  EVALUATION: [
    "NEGOTIATION",
    "AWARD_RECOMMENDATION",
    "AWARDED",
    "OPEN",
    "RE_EVALUATION",
    "CANCELLED",
  ],
  NEGOTIATION: ["EVALUATION", "FINAL_EVALUATION", "AWARD_RECOMMENDATION"],
  FINAL_EVALUATION: ["AWARD_RECOMMENDATION", "AWARDED", "RE_EVALUATION"],
  AWARD_RECOMMENDATION: ["AWARDED", "EVALUATION", "NEGOTIATION", "RE_EVALUATION", "OPEN"],
  RE_EVALUATION: ["AWARD_RECOMMENDATION", "AWARDED", "EVALUATION", "NEGOTIATION", "OPEN"],
  AWARDED: ["COMPLETED", "CONTRACTING", "RE_EVALUATION", "OPEN", "CLOSED"],
  CONTRACTING: ["COMPLETED", "RE_EVALUATION"],
  COMPLETED: [],
  CANCELLED: [],
};

export function canTransitionRfq(from: string, to: string): boolean {
  return (RFQ_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

export function assertRfqTransition(
  from: string,
  to: string,
  context?: string,
): void {
  if (!canTransitionRfq(from, to)) {
    const label = context ? ` (${context})` : "";
    throw new AppError(
      `Invalid RFQ status transition${label}: ${from} → ${to}`,
      400,
    );
  }
}

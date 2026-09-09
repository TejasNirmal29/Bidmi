const UNIT_MS: Record<string, number> = {
  MINUTES: 60_000,
  HOURS: 3_600_000,
  DAYS: 86_400_000,
};

export type BiddingTimerLike = {
  status: string;
  startedAt: Date | null;
  durationValue: number;
  durationUnit: string;
};

export function timerDurationMs(
  durationValue: number,
  durationUnit: string,
): number {
  const unit = String(durationUnit ?? "DAYS").toUpperCase();
  return Number(durationValue) * (UNIT_MS[unit] ?? UNIT_MS.DAYS);
}

export function computeBiddingTimerExpiresAt(
  timer: BiddingTimerLike,
): Date | null {
  if (timer.status !== "ACTIVE" || !timer.startedAt) return null;
  return new Date(
    timer.startedAt.getTime() +
      timerDurationMs(timer.durationValue, timer.durationUnit),
  );
}

/** Persist this on BiddingTimer.expiresAt for SQL expiry scans. */
export function resolveStoredTimerExpiresAt(input: {
  startedAt: Date;
  durationValue: number;
  durationUnit: string;
  submissionDeadline?: Date | null;
}): Date {
  const timerEnd = new Date(
    input.startedAt.getTime() +
      timerDurationMs(input.durationValue, input.durationUnit),
  );
  if (
    input.submissionDeadline &&
    input.submissionDeadline.getTime() < timerEnd.getTime()
  ) {
    return input.submissionDeadline;
  }
  return timerEnd;
}

export function isBiddingTimerExpired(
  timer: BiddingTimerLike,
  now = new Date(),
): boolean {
  const expiresAt = computeBiddingTimerExpiresAt(timer);
  return expiresAt !== null && now >= expiresAt;
}

/** Earliest close: submission deadline or active bidding timer. */
export function getRfqBiddingEndsAt(rfq: {
  submissionDeadline?: Date | null;
  biddingTimer?: BiddingTimerLike | null;
}): Date | null {
  const times: number[] = [];
  if (rfq.submissionDeadline) {
    times.push(rfq.submissionDeadline.getTime());
  }
  if (rfq.biddingTimer) {
    const timerEnd = computeBiddingTimerExpiresAt(rfq.biddingTimer);
    if (timerEnd) times.push(timerEnd.getTime());
  }
  if (!times.length) return null;
  return new Date(Math.min(...times));
}

export function isRfqBiddingWindowExpired(
  rfq: {
    submissionDeadline?: Date | null;
    biddingTimer?: BiddingTimerLike | null;
  },
  now = new Date(),
): boolean {
  const endsAt = getRfqBiddingEndsAt(rfq);
  return endsAt !== null && now >= endsAt;
}

export function addTimerDuration(
  from: Date,
  durationValue: number,
  durationUnit: string,
): Date {
  return new Date(
    from.getTime() + timerDurationMs(durationValue, durationUnit),
  );
}

/** Whole hours remaining until a calendar deadline (minimum 1). */
export function hoursUntilDeadline(deadline: Date, now = new Date()): number {
  const ms = deadline.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.max(1, Math.ceil(ms / 3_600_000));
}

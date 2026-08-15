export type BiddingTimerLike = {
  status: string;
  startedAt: Date | null;
  durationValue: number;
  durationUnit: string;
};

export function computeBiddingTimerExpiresAt(
  timer: BiddingTimerLike,
): Date | null {
  if (timer.status !== "ACTIVE" || !timer.startedAt) return null;

  const ms =
    timer.durationUnit === "HOURS"
      ? timer.durationValue * 3_600_000
      : timer.durationValue * 86_400_000;

  return new Date(timer.startedAt.getTime() + ms);
}

export function isBiddingTimerExpired(
  timer: BiddingTimerLike,
  now = new Date(),
): boolean {
  const expiresAt = computeBiddingTimerExpiresAt(timer);
  return expiresAt !== null && now > expiresAt;
}

export function addTimerDuration(
  from: Date,
  durationValue: number,
  durationUnit: string,
): Date {
  const ms =
    durationUnit === "HOURS"
      ? durationValue * 3_600_000
      : durationValue * 86_400_000;
  return new Date(from.getTime() + ms);
}

/** Whole hours remaining until a calendar deadline (minimum 1). */
export function hoursUntilDeadline(deadline: Date, now = new Date()): number {
  const ms = deadline.getTime() - now.getTime();
  if (ms <= 0) return 0;
  return Math.max(1, Math.ceil(ms / 3_600_000));
}

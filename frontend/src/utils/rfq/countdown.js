const BIDDING_OPEN_STATUSES = new Set([
  "DRAFT",
  "PUBLISHED",
  "OPEN",
  "CLARIFICATION",
]);

export function toTimestamp(value) {
  if (value == null || value === "") return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

export function computeBiddingTimerExpiresAt(timer) {
  if (!timer || timer.status !== "ACTIVE" || !timer.startedAt) return null;
  const start = toTimestamp(timer.startedAt);
  if (start == null) return null;
  const value = Number(timer.durationValue) || 0;
  const ms =
    String(timer.durationUnit).toUpperCase() === "HOURS"
      ? value * 3_600_000
      : value * 86_400_000;
  return start + ms;
}

/** Earliest close: submission deadline or active bidding timer. */
export function getBiddingEndsAt(rfq) {
  const deadline = toTimestamp(rfq?.submissionDeadline);
  const timerEnd = computeBiddingTimerExpiresAt(rfq?.biddingTimer);
  const ends = [deadline, timerEnd].filter((v) => v != null);
  if (!ends.length) return null;
  return Math.min(...ends);
}

export function splitRemaining(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return { total, days, hours, minutes, seconds };
}

export function remainingTone(totalSeconds) {
  if (totalSeconds <= 0) return "ended";
  if (totalSeconds < 3600) return "urgent";
  if (totalSeconds < 86400) return "warn";
  return "ok";
}

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function isBiddingWindowOpen(rfq) {
  return BIDDING_OPEN_STATUSES.has(String(rfq?.status ?? ""));
}

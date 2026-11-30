const INDIA_TIME_ZONE = "Asia/Kolkata";
const INDIA_OFFSET_MINUTES = 330;

/** UTC instant corresponding to midnight on the first day of the current IST month. */
export function getIndiaCalendarMonthStart(now: Date): Date {
  if (!Number.isFinite(now.getTime())) throw new TypeError("A valid date is required");
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: INDIA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new RangeError("Could not determine the India billing month");
  }
  return new Date(Date.UTC(year, month - 1, 1) - INDIA_OFFSET_MINUTES * 60_000);
}

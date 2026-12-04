const INDIA_TIME_ZONE = "Asia/Kolkata";
const INDIA_OFFSET_MINUTES = 330;

function indiaCalendarParts(value) {
  if (value && typeof value.year === "function") {
    return { year: value.year(), month: value.month() + 1, day: value.date() };
  }
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: INDIA_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  return Object.fromEntries(parts.filter((part) => part.type !== "literal").map(({ type, value: partValue }) => [
    type === "day" ? "day" : type,
    Number(partValue),
  ]));
}

function calendarDate({ year, month, day }, offsetDays = 0) {
  const date = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

function localPickerDate(parts) {
  return new Date(parts.year, parts.month - 1, parts.day);
}

export function buildIndiaReportDatePresets(now = new Date()) {
  const today = indiaCalendarParts(now);
  const monthStart = { year: today.year, month: today.month, day: 1 };
  const previousMonthEnd = calendarDate(monthStart, -1);
  const previousMonthStart = { ...previousMonthEnd, day: 1 };
  const quarterStartMonth = Math.floor((today.month - 1) / 3) * 3 + 1;
  const quarterStart = { year: today.year, month: quarterStartMonth, day: 1 };
  const fiscalYearStart = today.month >= 4
    ? { year: today.year, month: 4, day: 1 }
    : { year: today.year - 1, month: 4, day: 1 };

  return [
    { label: "Today", value: [today, today] },
    { label: "Last 7 days", value: [calendarDate(today, -6), today] },
    { label: "Last 30 days", value: [calendarDate(today, -29), today] },
    { label: "This month", value: [monthStart, today] },
    { label: "Last month", value: [previousMonthStart, previousMonthEnd] },
    { label: "This quarter", value: [quarterStart, today] },
    { label: "This financial year", value: [fiscalYearStart, today] },
  ].map(({ label, value }) => ({ label, value: value.map(localPickerDate) }));
}

function boundaryIso(parts, endOfDay) {
  const days = endOfDay ? 1 : 0;
  const timestamp = Date.UTC(parts.year, parts.month - 1, parts.day + days)
    - INDIA_OFFSET_MINUTES * 60_000
    - (endOfDay ? 1 : 0);
  return new Date(timestamp).toISOString();
}

export function rangeToParams(range) {
  if (!range?.[0] || !range?.[1]) return {};
  const from = indiaCalendarParts(range[0]);
  const to = indiaCalendarParts(range[1]);
  const fromOrdinal = Date.UTC(from.year, from.month - 1, from.day);
  const toOrdinal = Date.UTC(to.year, to.month - 1, to.day);
  if (fromOrdinal > toOrdinal) return {};
  return {
    fromDate: boundaryIso(from, false),
    toDate: boundaryIso(to, true),
  };
}

export function isValidIndiaDateRange(range) {
  if (!range?.[0] || !range?.[1]) return true;
  const params = rangeToParams(range);
  return Boolean(params.fromDate && params.toDate);
}

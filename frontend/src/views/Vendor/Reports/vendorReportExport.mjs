export function buildVendorReportSummaryRows(kpis = {}) {
  return [
    { metric: "RFQs Invited", value: kpis.rfqsInvited ?? 0 },
    { metric: "RFQs Participated", value: kpis.rfqsParticipated ?? 0 },
    { metric: "Quotations Submitted", value: kpis.quotationsSubmitted ?? 0 },
    { metric: "Win Rate %", value: kpis.winRate ?? 0 },
    { metric: "Awarded Value", value: kpis.totalAwardedValue ?? 0 },
    { metric: "Total PO Value", value: kpis.poValue ?? 0 },
    { metric: "Currency", value: kpis.currencyMixed ? "Mixed currencies" : (kpis.currency || "INR") },
  ];
}

export function escapeReportHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}

export function formatVendorReportPeriod(params = {}) {
  if (!params.fromDate && !params.toDate) return "All available dates";
  const formatDate = (value) => value
    ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(value))
    : "Any";
  return `${formatDate(params.fromDate)} – ${formatDate(params.toDate)}`;
}

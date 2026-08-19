export const BUDGET_MONTHS = [
  { value: 1, label: "January" },
  { value: 2, label: "February" },
  { value: 3, label: "March" },
  { value: 4, label: "April" },
  { value: 5, label: "May" },
  { value: 6, label: "June" },
  { value: 7, label: "July" },
  { value: 8, label: "August" },
  { value: 9, label: "September" },
  { value: 10, label: "October" },
  { value: 11, label: "November" },
  { value: 12, label: "December" },
];

export function budgetPeriodLabel(budget) {
  const monthName = BUDGET_MONTHS.find((m) => m.value === budget.month)?.label;
  if (budget.month) return monthName ? `${monthName} ${budget.year}` : `Month ${budget.month}`;
  return `Year ${budget.year}`;
}

export function budgetYearOptions() {
  const current = new Date().getFullYear();
  return Array.from({ length: 7 }, (_, i) => current - 2 + i).map((year) => ({
    value: year,
    label: String(year),
  }));
}

export function splitYearAcrossMonths(yearAmount) {
  const total = Number(yearAmount) || 0;
  if (total <= 0) return Array.from({ length: 12 }, () => 0);
  const base = Math.floor((total / 12) * 100) / 100;
  const amounts = Array.from({ length: 11 }, () => base);
  const remainder = Math.round((total - base * 11) * 100) / 100;
  amounts.push(remainder);
  return amounts;
}

export function groupBudgetsByDepartmentYear(budgets = []) {
  const groups = new Map();
  for (const row of budgets) {
    const key = `${String(row.department).toLowerCase()}::${row.year}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        department: row.department,
        year: row.year,
        currency: row.currency,
        yearBudget: null,
        months: [],
      });
    }
    const group = groups.get(key);
    if (!row.month) group.yearBudget = row;
    else group.months.push(row);
  }
  return [...groups.values()].map((group) => {
    group.months.sort((a, b) => a.month - b.month);
    group.id = group.yearBudget?.id || group.months[0]?.id;
    group.currency =
      group.yearBudget?.currency ||
      group.months[0]?.currency ||
      group.currency ||
      "INR";
    group.totalAmount =
      group.yearBudget?.totalAmount ??
      group.months.reduce((sum, row) => sum + Number(row.totalAmount || 0), 0);
    group.hasMonths = group.months.length > 0;
    group.utilization =
      group.yearBudget?.utilization ??
      group.months.find((row) => row.utilization)?.utilization ??
      group.utilization ??
      null;
    return group;
  });
}

export function findBudgetGroup(budgets = [], id) {
  if (!id) return null;
  return (
    groupBudgetsByDepartmentYear(budgets).find((group) => {
      if (group.id === id) return true;
      if (group.yearBudget?.id === id) return true;
      return group.months.some((row) => row.id === id);
    }) ?? null
  );
}

export function formatBudgetPeriod(line = {}) {
  if (line.month) {
    const monthName = BUDGET_MONTHS.find((m) => m.value === line.month)?.label;
    return monthName ? `${monthName} ${line.year}` : `Month ${line.month} ${line.year}`;
  }
  return `Year ${line.year ?? ""}`.trim();
}

export function formatBudgetUtilization(utilization) {
  if (!utilization) return "—";
  const pct = Number(utilization.utilizationPercent ?? 0);
  return `${pct}% used`;
}

export function utilizationColor(pct) {
  if (pct > 100) return "#ff4d4f";
  if (pct > 80) return "#faad14";
  return "#52c41a";
}

export function budgetStatusMeta(status) {
  switch (status) {
    case "COMMITTED":
      return { label: "Committed", color: "processing" };
    case "SPENT":
      return { label: "Spent", color: "success" };
    default:
      return { label: "Not committed", color: "default" };
  }
}

export function budgetTransactionLabel(type) {
  switch (type) {
    case "COMMIT":
      return "Reserved";
    case "SPEND":
      return "Spent";
    case "RELEASE":
      return "Released";
    default:
      return type ?? "—";
  }
}

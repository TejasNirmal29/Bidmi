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

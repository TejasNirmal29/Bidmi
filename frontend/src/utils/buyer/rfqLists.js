export function categoriesForDepartment(departmentCategories, department) {
  if (!department || !departmentCategories || typeof departmentCategories !== "object") {
    return [];
  }
  if (Array.isArray(departmentCategories[department])) {
    return departmentCategories[department];
  }
  const entry = Object.entries(departmentCategories).find(
    ([key]) => key.toLowerCase() === String(department).toLowerCase(),
  );
  return Array.isArray(entry?.[1]) ? entry[1] : [];
}

export function toSelectOptions(values = []) {
  return values.map((value) =>
    typeof value === "string" ? { value, label: value } : value,
  );
}

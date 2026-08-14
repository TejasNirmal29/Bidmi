import { AppError } from "@/middlewares/error.middleware.mts";
import {
  DEPARTMENT_CATEGORIES,
  DEPARTMENTS,
} from "@/constants/rfq-options.mts";

export type DepartmentCategoryMap = Record<string, string[]>;

export function uniqueList(values: string[]) {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw).trim().replace(/\s+/g, " ");
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

export function parseDepartmentCategoryMap(raw: unknown): DepartmentCategoryMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: DepartmentCategoryMap = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const department = key.trim();
    if (!department) continue;
    out[department] = Array.isArray(value)
      ? uniqueList(value.map((item) => String(item)))
      : [];
  }
  return out;
}

export function defaultDepartmentCategories(): DepartmentCategoryMap {
  return Object.fromEntries(
    DEPARTMENTS.map((department) => [
      department,
      [...(DEPARTMENT_CATEGORIES[department] ?? [])],
    ]),
  );
}

export function resolveDepartmentCategories(
  departments: string[],
  stored: DepartmentCategoryMap,
): DepartmentCategoryMap {
  const hasAny = Object.values(stored).some((rows) => rows.length);
  const defaults = defaultDepartmentCategories();
  const out: DepartmentCategoryMap = {};
  for (const department of departments) {
    const storedKey = Object.keys(stored).find(
      (key) => key.toLowerCase() === department.toLowerCase(),
    );
    if (storedKey) {
      out[department] = stored[storedKey];
      continue;
    }
    const defaultKey = Object.keys(defaults).find(
      (key) => key.toLowerCase() === department.toLowerCase(),
    );
    out[department] = !hasAny && defaultKey ? defaults[defaultKey] : [];
  }
  return out;
}

export function flattenCategories(map: DepartmentCategoryMap) {
  return uniqueList(Object.values(map).flat());
}

export function categoriesForDepartment(
  map: DepartmentCategoryMap,
  department: string,
) {
  const key = Object.keys(map).find(
    (item) => item.toLowerCase() === department.trim().toLowerCase(),
  );
  return key ? map[key] : [];
}

export function assertCategoryForDepartment(
  map: DepartmentCategoryMap,
  department: string,
  category: string,
) {
  const allowed = categoriesForDepartment(map, department);
  const ok = allowed.some(
    (item) => item.toLowerCase() === category.trim().toLowerCase(),
  );
  if (!ok) {
    throw new AppError(
      `Category "${category}" does not belong to department "${department}"`,
      400,
    );
  }
}

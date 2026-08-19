/**
 * Client-side filter for Ant Design Select, including grouped options.
 * Matches label, value, and optional searchText (codes, emails, amounts, ranks).
 */
export function matchSelectOption(input, option) {
  const query = String(input ?? "").trim().toLowerCase();
  if (!query) return true;
  if (Array.isArray(option?.options)) {
    return option.options.some((child) => matchSelectOption(input, child));
  }
  const haystack = [option?.label, option?.value, option?.searchText]
    .filter((part) => part != null && typeof part !== "object")
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export const SEARCHABLE_SELECT_PROPS = {
  showSearch: true,
  allowClear: true,
  optionFilterProp: "label",
  filterOption: matchSelectOption,
  listHeight: 280,
  popupMatchSelectWidth: true,
  notFoundContent: "No matches",
};

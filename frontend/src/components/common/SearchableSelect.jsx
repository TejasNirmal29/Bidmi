import { Select } from "antd";
import { SEARCHABLE_SELECT_PROPS } from "@utils/selectSearch";

/** Ant Design Select with search that matches labels, values, and extra searchText. */
export default function SearchableSelect({
  placeholder = "Search…",
  ...props
}) {
  return (
    <Select
      {...SEARCHABLE_SELECT_PROPS}
      placeholder={placeholder}
      {...props}
    />
  );
}

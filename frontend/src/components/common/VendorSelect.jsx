import SearchableSelect from "@components/common/SearchableSelect";

/** Searchable vendor dropdown. Pass grouped or flat `options`. */
export default function VendorSelect({
  placeholder = "Search vendor by name, code, rank, or amount",
  ...props
}) {
  return (
    <SearchableSelect
      placeholder={placeholder}
      style={{ width: "100%" }}
      {...props}
    />
  );
}

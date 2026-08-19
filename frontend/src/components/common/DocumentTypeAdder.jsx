import React, { useMemo, useState } from "react";
import SearchableSelect from "@components/common/SearchableSelect";
import { PlusOutlined } from "@ant-design/icons";
import { Flex, Space, Typography, Switch, Button } from "antd";

/**
 * Compact “select type → Required → Add” control for RFQ documents.
 */
export default function DocumentTypeAdder({
  catalog = [],
  added = [],
  onAdd,
  placeholder = "Select document type",
  addLabel = "Add",
}) {
  const [selected, setSelected] = useState(undefined);
  const [search, setSearch] = useState("");
  const [required, setRequired] = useState(false);

  const addedSet = useMemo(
    () => new Set(added.map((type) => String(type).trim().toLowerCase())),
    [added],
  );

  const remaining = catalog.filter(
    (type) => !addedSet.has(String(type).trim().toLowerCase()),
  );

  const searchValue = search.trim();
  const canUseCustom =
    Boolean(searchValue) &&
    !addedSet.has(searchValue.toLowerCase()) &&
    !remaining.some(
      (type) => String(type).trim().toLowerCase() === searchValue.toLowerCase(),
    );

  const typeToAdd = selected || (canUseCustom ? searchValue : "");

  const commit = () => {
    if (!typeToAdd) return;
    onAdd({ type: typeToAdd, required });
    setSelected(undefined);
    setSearch("");
    setRequired(false);
  };

  return (
    <Flex gap={8} wrap="wrap" align="center">
      <SearchableSelect
        allowClear
        placeholder={placeholder}
        style={{ minWidth: 260, flex: 1 }}
        options={remaining.map((type) => ({ value: type, label: type }))}
        value={selected}
        onChange={(value) => {
          setSelected(value);
          setSearch("");
        }}
        onSearch={setSearch}
        notFoundContent={
          canUseCustom
            ? `Press Add to use “${searchValue}”`
            : remaining.length === 0
              ? "All listed types are added — type a custom name"
              : "No match — type a custom name"
        }
        onInputKeyDown={(event) => {
          if (event.key !== "Enter" || !typeToAdd) return;
          event.preventDefault();
          event.stopPropagation();
          commit();
        }}
      />
      <Space size={8}>
        <Switch size="small" checked={required} onChange={setRequired} />
        <Typography.Text>Required</Typography.Text>
      </Space>
      <Button
        type="primary"
        icon={<PlusOutlined />}
        disabled={!typeToAdd}
        onClick={commit}
      >
        {addLabel}
      </Button>
    </Flex>
  );
}

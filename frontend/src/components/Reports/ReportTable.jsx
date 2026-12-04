import React, { useMemo, useState } from "react";
import { Button, Card, Flex, Input } from "antd";
import AppTable from "@components/common/AppTable";

export default function ReportTable({ title, columns, dataSource, rowKey, exportable, onExport }) {
  const [query, setQuery] = useState("");
  const rows = Array.isArray(dataSource) ? dataSource : [];
  const filteredRows = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("en-IN");
    if (!needle) return rows;
    return rows.filter((row) => JSON.stringify(row).toLocaleLowerCase("en-IN").includes(needle));
  }, [query, dataSource]);
  const sortableColumns = useMemo(() => columns.map((column) => {
    if (column.sorter || !column.dataIndex) return column;
    const path = Array.isArray(column.dataIndex) ? column.dataIndex : [column.dataIndex];
    return {
      ...column,
      sorter: (left, right) => {
        const a = path.reduce((value, key) => value?.[key], left);
        const b = path.reduce((value, key) => value?.[key], right);
        if (a == null) return b == null ? 0 : -1;
        if (b == null) return 1;
        const aNumber = Number(a);
        const bNumber = Number(b);
        if (String(a).trim() !== "" && String(b).trim() !== "" && Number.isFinite(aNumber) && Number.isFinite(bNumber)) {
          return aNumber - bNumber;
        }
        return String(a).localeCompare(String(b), "en-IN", { numeric: true, sensitivity: "base" });
      },
    };
  }), [columns]);

  return (
    <Card
      title={title}
      size="small"
      style={{ borderRadius: 12, marginBottom: 16 }}
      extra={
        exportable && onExport ? (
          <Button
            type="link"
            disabled={!filteredRows.length}
            onClick={() => onExport(filteredRows)}
          >
            Export
          </Button>
        ) : null
      }
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginBottom: 10 }}>
        <Input.Search
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onSearch={setQuery}
          allowClear
          placeholder={`Search ${title.toLocaleLowerCase("en-IN")}`}
          aria-label={`Search ${title}`}
          style={{ width: "min(100%, 320px)" }}
        />
        <span style={{ color: "#667085", fontSize: 12 }}>
          {filteredRows.length} {filteredRows.length === 1 ? "record" : "records"}
        </span>
      </Flex>
      <AppTable
        size="small"
        rowKey={rowKey}
        columns={sortableColumns}
        dataSource={filteredRows}
        emptyText={query ? "No rows match your search. Clear the search to show all records." : "No procurement activity in this period."}
        pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: ["10", "20", "50"], showTotal: (total, range) => `${range[0]}–${range[1]} of ${total}` }}
        scroll={{ x: true }}
      />
    </Card>
  );
}

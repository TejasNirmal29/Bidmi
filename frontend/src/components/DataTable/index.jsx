import React, { useMemo } from "react";
import { Table, Grid, Typography } from "antd";
import { withEllipsisColumns } from "@components/common/EllipsisCell";

const { useBreakpoint } = Grid;
const { Text } = Typography;

const DataTable = ({
  dataSource,
  columns,
  meta,
  pagination,
  onChange,
  loading,
  rowKey = "id",
  onRow,
  scroll,
  bordered = false,
  size,
  ...restTableProps
}) => {
  const screens = useBreakpoint();
  const isMobile = !screens.md;

  const processedColumns = useMemo(
    () =>
      withEllipsisColumns(
        (columns ?? []).map((col, index) => ({
          ...col,
          responsive:
            col.responsive || (isMobile && index > 1 ? ["md"] : undefined),
        })),
      ),
    [columns, isMobile],
  );

  const resolvedPagination = pagination || {
    current: meta?.page || 1,
    total: meta?.total || 0,
    pageSize: meta?.limit || 10,
    position: [isMobile ? "bottomCenter" : "bottomRight"],
    size: "small",
    showQuickJumper: true,
    showSizeChanger: true,
    pageSizeOptions: ["10", "20", "50", "100"],
    showTotal: (total, range) => `${range[0]}-${range[1]} of ${total}`,
  };

  return (
    <Table
        {...restTableProps}
        rowKey={rowKey}
        columns={processedColumns}
        dataSource={dataSource}
        loading={loading}
        pagination={resolvedPagination}
        onChange={(tablePagination, filters, sorter, extra) => {
          onChange?.(
            tablePagination.current,
            tablePagination.pageSize,
            filters,
            sorter,
            extra,
          );
        }}
        expandable={{
          rowExpandable: () => isMobile,
          showExpandColumn: isMobile,
          columnWidth: isMobile ? 40 : 0,
          expandedRowRender: (record, idx) => (
            <div
              style={{
                padding: "4px 12px",
                background: "#f9fafb",
                borderRadius: "8px",
              }}
            >
              {columns.map((col) => {
                const isVisibleInRow = columns.indexOf(col) <= 1;
                if (isVisibleInRow || !col.title) return null;

                const val = col.render
                  ? col.render(record[col.dataIndex], record, idx)
                  : record[col.dataIndex];

                return (
                  <div
                    key={col.key || col.dataIndex}
                    style={{ margin: "8px 0", display: "flex" }}
                  >
                    <Text
                      type="secondary"
                      style={{
                        width: "100px",
                        flexShrink: 0,
                      }}
                    >
                      {col.title}:
                    </Text>
                    <Text style={{ fontWeight: 500 }}>
                      {val || "-"}
                    </Text>
                  </div>
                );
              })}
            </div>
          ),
        }}
        size={size || (isMobile ? "small" : "middle")}
        tableLayout="fixed"
        scroll={scroll || { x: "max-content" }}
        style={{ background: "#fff", borderRadius: 16 }}
        onRow={onRow}
        bordered={bordered}
      />
  );
};

export default DataTable;

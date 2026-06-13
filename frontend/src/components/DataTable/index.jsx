import React from "react";
import { Table, ConfigProvider, Grid, Tooltip, Typography } from "antd";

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

  // 1. Process columns to add Tooltips and Responsive visibility
  const processedColumns = columns.map((col, index) => ({
    ...col,
    ellipsis: true,
    // On mobile, only show the first 2 columns in the main table
    responsive: col.responsive || (isMobile && index > 1 ? ["md"] : undefined),
    render: (text, record, idx) => {
      const content = col.render ? col.render(text, record, idx) : text;

      // Wrap long strings in Tooltip
      if (typeof content === "string" && content.length > 15) {
        return (
          <Tooltip title={content} placement="topLeft">
            <span style={{ cursor: "pointer" }}>{content}</span>
          </Tooltip>
        );
      }
      return content;
    },
  }));

  const resolvedPagination = pagination || {
    current: meta?.page || 1,
    total: meta?.total || 0,
    pageSize: meta?.limit || 10,
    position: [isMobile ? "bottomCenter" : "bottomRight"],
    size: "small",
    showSizeChanger: true,
    pageSizeOptions: ["10", "20", "50", "100"],
    showTotal: (total, range) => `${range[0]}-${range[1]} of ${total}`,
    // -----------------------
  };

  return (
    <ConfigProvider>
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
                // Skip the columns already visible in the main row (index 0 and 1)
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
                        fontSize: "12px",
                      }}
                    >
                      {col.title}:
                    </Text>
                    <Text style={{ fontSize: "12px", fontWeight: 500 }}>
                      {val || "-"}
                    </Text>
                  </div>
                );
              })}
            </div>
          ),
        }}
        size={size || (isMobile ? "small" : "middle")}
        scroll={scroll || (isMobile ? { x: "max-content" } : undefined)}
        style={{ background: "#fff", borderRadius: 16 }}
        onRow={onRow}
        bordered={bordered}
      />
    </ConfigProvider>
  );
};

export default DataTable;

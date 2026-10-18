import React, { useEffect, useState } from "react";
import {
  Table,
  ConfigProvider,
  Grid,
  Card,
  Flex,
  Typography,
  Pagination,
  Tooltip,
  Checkbox,
} from "antd";

const { useBreakpoint } = Grid;
const { Text } = Typography;

// ─── Mobile Cell Value ────────────────────────────────────────────────────────
// If the rendered value is plain text/number, truncate + show tooltip on overflow.
// If it's a React element (Tag, Badge, etc.) render as-is — those handle their own sizing.
function MobileCellValue({ value, isPrimary }) {
  const isPlainValue = typeof value === "string" || typeof value === "number";

  if (isPlainValue) {
    return (
      <Tooltip title={String(value)} placement="topRight" mouseEnterDelay={0.6}>
        <div
          style={{
            textAlign: "right",
            flex: 1,
            fontWeight: isPrimary ? 600 : 400,
            fontSize: isPrimary ? 13 : 12,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            maxWidth: "100%",
            cursor: "default",
          }}
        >
          {value}
        </div>
      </Tooltip>
    );
  }

  // React element — wrap in flex so it aligns right without overflow issues
  return (
    <div style={{ textAlign: "right", flex: 1, minWidth: 0 }}>{value}</div>
  );
}

function MobileCard({
  record,
  columns,
  rowKey,
  onRow,
  index,
  selectable = false,
  selected = false,
  onSelectChange,
}) {
  const rowProps = onRow?.(record, index) ?? {};
  const recordKey =
    typeof rowKey === "function" ? rowKey(record) : (record[rowKey] ?? index);

  const isActionColumn = (column) => ["action", "actions"].includes(column.key);
  const dataCols = columns.filter((c) => c.title && !isActionColumn(c));
  const actionCols = columns.filter((c) => !c.title || isActionColumn(c));

  const getCellValue = (col, record) => {
    const raw = col.dataIndex
      ? Array.isArray(col.dataIndex)
        ? col.dataIndex.reduce((o, k) => o?.[k], record)
        : record[col.dataIndex]
      : record;
    return col.render ? col.render(raw, record, index) : (raw ?? "—");
  };

  return (
    <Card
      size="small"
      onClick={rowProps.onClick}
      style={{
        borderRadius: 12,
        marginBottom: 10,
        border: selected ? "1px solid #701a40" : "1px solid #e2e8f0",
        cursor: rowProps.style?.cursor ?? "default",
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
      styles={{ body: { padding: "12px 14px" } }}
    >
      {selectable ? (
        <div
          style={{ marginBottom: 8 }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <Checkbox
            checked={selected}
            onChange={(e) => onSelectChange?.(recordKey, e.target.checked)}
          >
            Select
          </Checkbox>
        </div>
      ) : null}
      {dataCols.map((col, i) => {
        const label = typeof col.title === "string" ? col.title : null;
        const value = getCellValue(col, record);
        const isPrimary = i === 0;
        return (
          <Flex
            key={
              col.key ??
              (Array.isArray(col.dataIndex)
                ? col.dataIndex.join(".")
                : col.dataIndex) ??
              i
            }
            justify="space-between"
            align="flex-start"
            style={{
              marginBottom:
                i < dataCols.length - 1 ? 7 : actionCols.length ? 10 : 0,
              gap: 8,
            }}
          >
            {label && (
              <Text
                type="secondary"
                style={{ fontSize: 11, flexShrink: 0, minWidth: 72 }}
              >
                {label}
              </Text>
            )}
            <MobileCellValue value={value} isPrimary={isPrimary} />
          </Flex>
        );
      })}

      {actionCols.length > 0 && (
        <Flex
          gap={8}
          justify="flex-end"
          style={{
            borderTop: "1px solid #f1f5f9",
            paddingTop: 8,
            marginTop: 4,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {actionCols.map((col, i) => (
            <div key={col.key ?? i}>{col.render?.(null, record, index)}</div>
          ))}
        </Flex>
      )}
    </Card>
  );
}

// ─── DataTable ────────────────────────────────────────────────────────────────
const DataTable = ({
  dataSource = [],
  columns = [],
  meta,
  pagination,
  onChange,
  loading,
  rowKey = "id",
  onRow,
  scroll,
  bordered = false,
  size,
  mobileBreakpoint = "md",
  topContent,
  rowSelection,
  ...restTableProps
}) => {
  const screens = useBreakpoint();
  const isMobile = !screens[mobileBreakpoint];

  const isPaginationDisabled = pagination === false;

  // Resolve the single source of truth for page / total / pageSize.
  // Priority: explicit pagination prop > meta > defaults
  const mergedPage = pagination?.current ?? meta?.page ?? 1;
  const mergedTotal = pagination?.total ?? meta?.total ?? dataSource.length;
  const mergedPageSize = pagination?.pageSize ?? meta?.limit ?? 10;

  // Is data already sliced server-side, or do we need to slice locally?
  const isServerPaged = !!(meta?.total || pagination?.total);

  // Internal state for local (client-side) mobile paging
  const [localPage, setLocalPage] = useState(1);
  const activePage = isServerPaged ? mergedPage : localPage;

  useEffect(() => {
    if (isServerPaged) return;
    const lastPage = Math.max(1, Math.ceil(dataSource.length / mergedPageSize));
    setLocalPage((page) => Math.min(page, lastPage));
  }, [dataSource.length, isServerPaged, mergedPageSize]);

  const selectedRowKeys = rowSelection?.selectedRowKeys ?? [];
  const handleMobileSelectChange = (key, checked) => {
    if (!rowSelection?.onChange) return;
    const next = checked
      ? [...new Set([...selectedRowKeys, key])]
      : selectedRowKeys.filter((k) => k !== key);
    const selectedRows = dataSource.filter((row) => {
      const k = typeof rowKey === "function" ? rowKey(row) : row[rowKey];
      return next.includes(k);
    });
    rowSelection.onChange(next, selectedRows);
  };

  // ── Mobile card list ───────────────────────────────────────────────────────
  if (isMobile) {
    const visibleData =
      isPaginationDisabled || isServerPaged
        ? dataSource
        : dataSource.slice(
            (localPage - 1) * mergedPageSize,
            localPage * mergedPageSize,
          );

    const effectiveTotal = mergedTotal;
    const showPagination = !isPaginationDisabled;

    const handlePageChange = (page, pageSize) => {
      if (isServerPaged) {
        onChange?.(page, pageSize);
      } else {
        setLocalPage(page);
      }
    };

    const rangeStart = (activePage - 1) * mergedPageSize + 1;
    const rangeEnd = Math.min(activePage * mergedPageSize, effectiveTotal);

    return (
      <div>
        {loading && (
          <Flex justify="center" style={{ padding: 32 }}>
            <Text type="secondary">Loading…</Text>
          </Flex>
        )}

        {!loading && visibleData.length === 0 && (
          <Flex justify="center" style={{ padding: 32 }}>
            <Text type="secondary">No data</Text>
          </Flex>
        )}

        {!loading &&
          visibleData.map((record, index) => {
            const key =
              typeof rowKey === "function"
                ? rowKey(record)
                : (record[rowKey] ?? index);
            return (
              <MobileCard
                key={key}
                record={record}
                columns={columns}
                rowKey={rowKey}
                onRow={onRow}
                index={index}
                selectable={Boolean(rowSelection)}
                selected={selectedRowKeys.includes(key)}
                onSelectChange={handleMobileSelectChange}
              />
            );
          })}

        {showPagination && effectiveTotal > 0 && (
          <Flex
            justify="space-between"
            align="center"
            wrap="wrap"
            style={{
              paddingTop: 12,
              paddingBottom: 4,
              borderTop: "1px solid #f1f5f9",
              marginTop: 6,
              gap: 8,
            }}
          >
            {/* Record count label — always visible */}
            <Text type="secondary" style={{ fontSize: 12 }}>
              <b>
                {rangeStart}–{rangeEnd}
              </b>{" "}
              of <b>{effectiveTotal}</b>
            </Text>

            {/* Only show page buttons when there's more than one page */}
            {effectiveTotal > mergedPageSize && (
              <Pagination
                current={activePage}
                pageSize={mergedPageSize}
                total={effectiveTotal}
                size="small"
                showSizeChanger={false}
                showQuickJumper={effectiveTotal / mergedPageSize > 5}
                onChange={handlePageChange}
              />
            )}
          </Flex>
        )}
      </div>
    );
  }

  // ── Desktop table ──────────────────────────────────────────────────────────
  const desktopPagination = isPaginationDisabled
    ? false
    : {
        current: mergedPage,
        total: mergedTotal,
        pageSize: mergedPageSize,
        pageSizeOptions: ["10", "20", "50"],
        showSizeChanger: true,
        position: ["bottomRight"],
        size: "small",
        showTotal: (total, range) => (
          <span style={{ color: "#64748b", fontSize: 13 }}>
            Showing{" "}
            <b>
              {range[0]}–{range[1]}
            </b>{" "}
            of <b>{total}</b> records
          </span>
        ),
        ...pagination, // caller can still override any field
      };

  return (
    <ConfigProvider
      theme={{
        components: {
          Table: {
            headerBg: "#f8fafc",
            headerColor: "#475569",
            headerBorderRadius: 12,
            rowHoverBg: "#f1f5f9",
          },
        },
      }}
    >
      <div>
        {topContent && <div style={{ marginBottom: 16 }}>{topContent}</div>}
        <Table
          rowKey={rowKey}
          columns={columns}
          dataSource={dataSource}
          loading={loading}
          pagination={desktopPagination}
          onChange={(tablePagination, filters, sorter, extra) => {
            onChange?.(
              tablePagination.current,
              tablePagination.pageSize,
              filters,
              sorter,
              extra,
            );
          }}
          style={{ background: "#fff", borderRadius: 16 }}
          size={size ?? "middle"}
          bordered={bordered}
          onRow={onRow}
          scroll={scroll}
          rowSelection={rowSelection}
          {...restTableProps}
        />
      </div>
    </ConfigProvider>
  );
};

export default DataTable;

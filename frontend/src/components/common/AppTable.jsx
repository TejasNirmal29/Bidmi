import React, { useEffect, useMemo, useState } from "react";
import { Flex, Table } from "antd";
import DebouncedSearch from "@components/common/DebouncedSearch";
import { withEllipsisColumns } from "./EllipsisCell";

export const DEFAULT_TABLE_PAGINATION = {
  showSizeChanger: true,
  showQuickJumper: true,
  pageSizeOptions: ["5", "10", "20", "50", "100"],
  defaultPageSize: 10,
  showTotal: (total, range) => `${range[0]}–${range[1]} of ${total}`,
};

function defaultSearchText(row) {
  try {
    return JSON.stringify(row);
  } catch {
    return "";
  }
}

/** Ant Design Table with overflow ellipsis + hover tooltip on text cells. */
export default function AppTable({
  columns,
  dataSource,
  pagination,
  searchable = false,
  searchPlaceholder = "Search",
  getSearchText,
  extraToolbar,
  searchDelay = 400,
  emptyText = "No data",
  emptySearchText = "No matching records",
  ...rest
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(
    (typeof pagination === "object" && pagination?.pageSize) ||
      DEFAULT_TABLE_PAGINATION.defaultPageSize,
  );

  const processed = useMemo(
    () => withEllipsisColumns(columns ?? []),
    [columns],
  );

  const filteredSource = useMemo(() => {
    const rows = Array.isArray(dataSource) ? dataSource : [];
    if (!searchable) return rows;
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      (getSearchText?.(row) ?? defaultSearchText(row))
        .toLowerCase()
        .includes(q),
    );
  }, [dataSource, query, searchable, getSearchText]);

  useEffect(() => {
    if (pagination === false) return;
    const maxPage = Math.max(1, Math.ceil(filteredSource.length / pageSize) || 1);
    if (page > maxPage) setPage(maxPage);
  }, [filteredSource.length, page, pageSize, pagination]);

  const resolvedPagination =
    pagination === false
      ? false
      : {
          ...DEFAULT_TABLE_PAGINATION,
          current: page,
          pageSize,
          total: filteredSource.length,
          ...(typeof pagination === "object" ? pagination : null),
        };

  const table = (
    <Table
      tableLayout="fixed"
      scroll={{ x: "max-content" }}
      {...rest}
      columns={processed}
      dataSource={filteredSource}
      locale={{
        ...rest.locale,
        emptyText: query.trim() ? emptySearchText : emptyText,
      }}
      pagination={resolvedPagination}
      onChange={(pag, filters, sorter, extra) => {
        if (pagination !== false && pag) {
          setPage(pag.current ?? 1);
          setPageSize(pag.pageSize ?? pageSize);
        }
        rest.onChange?.(pag, filters, sorter, extra);
      }}
    />
  );

  if (!searchable && !extraToolbar) return table;

  return (
    <div>
      <Flex
        justify="space-between"
        align="center"
        wrap="wrap"
        gap={8}
        style={{ marginBottom: 12 }}
      >
        {searchable ? (
          <DebouncedSearch
            delay={searchDelay}
            placeholder={searchPlaceholder}
            style={{ maxWidth: 320, width: "100%" }}
            onDebouncedChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
          />
        ) : (
          <span />
        )}
        {extraToolbar}
      </Flex>
      {table}
    </div>
  );
}

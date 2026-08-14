import React, { useMemo } from "react";
import { Table } from "antd";
import { withEllipsisColumns } from "./EllipsisCell";

/** Ant Design Table with overflow ellipsis + hover tooltip on text cells. */
export default function AppTable({ columns, ...rest }) {
  const processed = useMemo(
    () => withEllipsisColumns(columns ?? []),
    [columns],
  );
  return (
    <Table
      tableLayout="fixed"
      scroll={{ x: "max-content" }}
      {...rest}
      columns={processed}
    />
  );
}

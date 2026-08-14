import React from "react";
import { Tooltip, Typography } from "antd";

const { Text } = Typography;

/**
 * Single-line cell text that ends with … and shows the full value on hover.
 */
export default function EllipsisCell({ title, children }) {
  const tooltip =
    title == null || title === "" ? undefined : String(title);

  return (
    <Text
      className="table-ellipsis-cell"
      ellipsis={{
        tooltip: tooltip
          ? { title: tooltip, placement: "topLeft" }
          : Boolean(children),
      }}
    >
      {children ?? "—"}
    </Text>
  );
}

function primitiveTitle(value) {
  if (value == null || value === false) return undefined;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || undefined;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return undefined;
}

function isActionButtonsColumn(col) {
  if (!col) return false;
  const key = String(col.key ?? "").toLowerCase();
  const title = typeof col.title === "string" ? col.title.toLowerCase() : "";
  if (key === "actions" || title === "actions") return true;
  return title === "action" && typeof col.render === "function" && !col.dataIndex;
}

function isWidgetColumn(col) {
  if (!col) return false;
  const key = String(col.key ?? col.dataIndex ?? "").toLowerCase();
  const title = typeof col.title === "string" ? col.title.toLowerCase() : "";
  return key === "status" || title === "status";
}

const ACTION_COL_MIN_WIDTH = 300;

/**
 * Adds overflow ellipsis (…) + tooltip to text columns.
 * Set `ellipsis: false` on a column (or name it Action/Actions) to skip.
 */
export function withEllipsisColumns(columns = []) {
  return columns.map((col) => {
    if (!col) return col;

    if (isActionButtonsColumn(col)) {
      return {
        ...col,
        ellipsis: false,
        width: Math.max(Number(col.width) || 0, ACTION_COL_MIN_WIDTH),
        onCell: (...args) => {
          const extra = col.onCell?.(...args) ?? {};
          return {
            ...extra,
            className: ["table-actions-cell", extra.className]
              .filter(Boolean)
              .join(" "),
          };
        },
      };
    }

    if (col.ellipsis === false || isWidgetColumn(col)) {
      return { ...col, ellipsis: false };
    }

    const originalRender = col.render;
    return {
      ...col,
      ellipsis: { showTitle: false },
      render: (text, record, idx) => {
        const content = originalRender
          ? originalRender(text, record, idx)
          : text;
        const title =
          primitiveTitle(content) ??
          primitiveTitle(text) ??
          (col.dataIndex ? primitiveTitle(record?.[col.dataIndex]) : undefined);

        const isPrimitive =
          typeof content === "string" || typeof content === "number";

        if (!isPrimitive) {
          return (
            <Tooltip title={title} placement="topLeft">
              <div className="table-ellipsis-wrap">{content ?? "—"}</div>
            </Tooltip>
          );
        }

        return <EllipsisCell title={title}>{content}</EllipsisCell>;
      },
    };
  });
}


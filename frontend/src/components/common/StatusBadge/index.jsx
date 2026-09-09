import React from "react";
import { Tag } from "antd";
import { getStatusMeta } from "@utils/buyer/format";

export default function StatusBadge({ status }) {
  const meta = getStatusMeta(status);
  const color =
    meta.color === "success"
      ? "green"
      : meta.color === "error"
        ? "red"
        : meta.color === "warning"
          ? "orange"
          : meta.color;
  return (
    <Tag
      color={color}
      variant="outlined"
      style={{ borderRadius: 20, fontWeight: 600 }}
    >
      {meta.label}
    </Tag>
  );
}

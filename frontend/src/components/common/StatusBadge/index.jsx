import React from "react";
import { Tag } from "antd";
import { getStatusMeta } from "@utils/buyer/format";

export default function StatusBadge({ status }) {
  const meta = getStatusMeta(status);
  return (
    <Tag color={meta.color} style={{ borderRadius: 20, fontWeight: 600 }}>
      {meta.label}
    </Tag>
  );
}

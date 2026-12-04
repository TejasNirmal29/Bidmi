import React from "react";
import { Card } from "antd";

export function ChartCard({ title, children, height = 280, extra }) {
  return (
    <Card
      title={title}
      extra={extra}
      size="small"
      style={{ borderRadius: 10, height: "100%", borderColor: "#e7e8ed" }}
    >
      <div style={{ width: "100%", height }}>{children}</div>
    </Card>
  );
}

export const REPORT_CHART_COLORS = [
  "#5C1333",
  "#2563eb",
  "#10b981",
  "#f97316",
  "#7c3aed",
  "#64748b",
];

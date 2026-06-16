import React from "react";
import { Card } from "antd";

export function ChartCard({ title, children, height = 280, extra }) {
  return (
    <Card
      title={title}
      extra={extra}
      size="small"
      style={{ borderRadius: 12, height: "100%" }}
    >
      <div style={{ width: "100%", height }}>{children}</div>
    </Card>
  );
}

export const REPORT_CHART_COLORS = [
  "#701a40",
  "#2563eb",
  "#10b981",
  "#f97316",
  "#7c3aed",
  "#64748b",
];

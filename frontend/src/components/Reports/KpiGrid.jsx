import React from "react";
import { Card, Statistic } from "antd";

export default function KpiGrid({ items = [] }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
        gap: 12,
        marginBottom: 16,
      }}
    >
      {items.map((item) => (
        <Card key={item.key ?? item.label} size="small" style={{ borderRadius: 12 }}>
          <Statistic
            title={item.label}
            value={item.value}
            suffix={item.suffix}
            prefix={item.prefix}
            valueStyle={{ color: item.color ?? "#701a40", fontSize: 24 }}
          />
          {item.hint ? (
            <div style={{ marginTop: 4, fontSize: 12, color: "#64748b" }}>
              {item.hint}
            </div>
          ) : null}
        </Card>
      ))}
    </div>
  );
}

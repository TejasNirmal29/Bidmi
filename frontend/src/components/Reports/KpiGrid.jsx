import React from "react";
import { Card, Flex, Statistic, Typography } from "antd";

export default function KpiGrid({ items = [] }) {
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 220px), 1fr))",
        gap: 12,
        marginBottom: 16,
      }}
    >
      {items.map((item) => (
        <Card
          key={item.key ?? item.label}
          size="small"
          styles={{ body: { padding: "16px 18px" } }}
          style={{ borderRadius: 10, borderColor: "#e7e8ed", height: "100%" }}
        >
          <Flex align="flex-start" justify="space-between" gap={12}>
            <Statistic
              title={item.label}
              value={item.value == null ? "—" : item.value}
              suffix={item.value == null ? undefined : item.suffix}
              prefix={item.value == null ? undefined : item.prefix}
              valueStyle={{ color: item.color ?? "#5C1333", fontSize: 23, fontWeight: 650, lineHeight: 1.25 }}
            />
            {item.icon ? (
              <span
                aria-hidden="true"
                style={{
                  display: "grid",
                  placeItems: "center",
                  width: 34,
                  height: 34,
                  flexShrink: 0,
                  color: item.color ?? "#5C1333",
                  background: "#f7f1f4",
                  borderRadius: 9,
                  fontSize: 16,
                }}
              >
                {item.icon}
              </span>
            ) : null}
          </Flex>
          {item.hint ? (
            <Typography.Text type="secondary" style={{ display: "block", marginTop: 6, fontSize: 12, lineHeight: 1.45 }}>
              {item.hint}
            </Typography.Text>
          ) : null}
        </Card>
      ))}
    </div>
  );
}

import React from "react";
import { Empty, Typography } from "antd";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartCard, REPORT_CHART_COLORS } from "./ChartCard";

function ChartEmptyState({ detail = "Your chart will populate when records are available for this period." }) {
  return (
    <div style={{ display: "grid", placeItems: "center", height: "100%", minHeight: 180, padding: 16 }}>
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description={(
          <div>
            <Typography.Text strong style={{ display: "block", color: "#344054" }}>No procurement activity yet</Typography.Text>
            <Typography.Text type="secondary">{detail}</Typography.Text>
          </div>
        )}
      />
    </div>
  );
}

function shortAxisLabel(value) {
  const label = String(value ?? "");
  return label.length > 18 ? `${label.slice(0, 16)}…` : label;
}

const chartTooltipStyle = {
  background: "#fff",
  border: "1px solid #e7e8ed",
  borderRadius: 8,
  boxShadow: "0 4px 16px rgba(16,24,40,.08)",
};

export function PieChartCard({ title, data = [], height = 280 }) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <ChartEmptyState />
      </ChartCard>
    );
  }

  return (
    <ChartCard title={title} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={60}
            outerRadius={100}
            paddingAngle={3}
          >
            {data.map((entry, index) => (
              <Cell
                key={entry.name}
                fill={REPORT_CHART_COLORS[index % REPORT_CHART_COLORS.length]}
              />
            ))}
          </Pie>
          <Tooltip contentStyle={chartTooltipStyle} />
          <Legend wrapperStyle={{ fontSize: 12, paddingTop: 8 }} />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function BarChartCard({
  title,
  data = [],
  dataKey = "value",
  color = "#5C1333",
  height = 280,
  series,
  formatValue,
}) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <ChartEmptyState />
      </ChartCard>
    );
  }

  const tickFormatter = (value) =>
    formatValue ? formatValue(value) : value;

  return (
    <ChartCard title={title} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 4 }}>
          <CartesianGrid stroke="#eaecf0" vertical={false} />
          <XAxis dataKey="name" interval={0} tickFormatter={shortAxisLabel} angle={data.length > 6 ? -28 : 0} height={data.length > 6 ? 58 : 34} textAnchor={data.length > 6 ? "end" : "middle"} tick={{ fill: "#667085", fontSize: 11 }} />
          <YAxis allowDecimals={Boolean(formatValue)} tickFormatter={tickFormatter} width={formatValue ? 76 : 48} tick={{ fill: "#667085", fontSize: 11 }} />
          <Tooltip contentStyle={chartTooltipStyle} formatter={(value) => (formatValue ? formatValue(value) : value)} />
          {series ? <Legend wrapperStyle={{ fontSize: 12 }} /> : null}
          {series ? (
            series.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                fill={s.color}
                name={s.name}
                radius={[8, 8, 0, 0]}
              />
            ))
          ) : (
            <Bar dataKey={dataKey} fill={color} radius={[8, 8, 0, 0]} />
          )}
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function LineChartCard({
  title,
  data = [],
  dataKey = "value",
  color = "#5C1333",
  height = 280,
  formatValue,
}) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <ChartEmptyState />
      </ChartCard>
    );
  }

  const tickFormatter = (value) =>
    formatValue ? formatValue(value) : value;

  return (
    <ChartCard title={title} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 4 }}>
          <CartesianGrid stroke="#eaecf0" vertical={false} />
          <XAxis dataKey="name" tickFormatter={shortAxisLabel} tick={{ fill: "#667085", fontSize: 11 }} />
          <YAxis allowDecimals={Boolean(formatValue)} tickFormatter={tickFormatter} width={formatValue ? 76 : 48} tick={{ fill: "#667085", fontSize: 11 }} />
          <Tooltip contentStyle={chartTooltipStyle} formatter={(value) => (formatValue ? formatValue(value) : value)} />
          <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2.5} dot={data.length < 16} activeDot={{ r: 5 }} />
        </LineChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function LeaderboardList({
  title,
  items = [],
  valueKey = "totalAwardedValue",
  formatValue,
}) {
  const medals = ["🥇", "🥈", "🥉"];

  return (
    <ChartCard title={title} height={280}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.length === 0 ? (
          <div style={{ color: "#94a3b8" }}>No ranked vendors yet</div>
        ) : (
          items.slice(0, 5).map((item, index) => {
            const raw = item[valueKey] ?? item.winRate ?? item.averageRanking;
            const display =
              raw == null ? "—" : formatValue ? formatValue(raw, item) : raw;
            return (
              <div
                key={item.vendorId ?? item.name ?? index}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "8px 0",
                  borderBottom: "1px solid #f1f5f9",
                }}
              >
                <span>
                  {medals[index] ?? `#${index + 1}`} {item.name}
                </span>
                <strong>{display}</strong>
              </div>
            );
          })
        )}
      </div>
    </ChartCard>
  );
}

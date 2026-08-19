import React from "react";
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

export function PieChartCard({ title, data = [], height = 280 }) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <div style={{ display: "grid", placeItems: "center", height: "100%", color: "#94a3b8" }}>
          No data
        </div>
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
          <Tooltip />
          <Legend />
        </PieChart>
      </ResponsiveContainer>
    </ChartCard>
  );
}

export function BarChartCard({
  title,
  data = [],
  dataKey = "value",
  color = "#701a40",
  height = 280,
  series,
  formatValue,
}) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <div style={{ display: "grid", placeItems: "center", height: "100%", color: "#94a3b8" }}>
          No data
        </div>
      </ChartCard>
    );
  }

  const tickFormatter = (value) =>
    formatValue ? formatValue(value) : value;

  return (
    <ChartCard title={title} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="name" interval={0} angle={data.length > 6 ? -30 : 0} height={data.length > 6 ? 56 : 30} textAnchor={data.length > 6 ? "end" : "middle"} />
          <YAxis allowDecimals={false} tickFormatter={tickFormatter} width={formatValue ? 72 : 48} />
          <Tooltip formatter={(value) => (formatValue ? formatValue(value) : value)} />
          {series ? <Legend /> : null}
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
  color = "#701a40",
  height = 280,
  formatValue,
}) {
  if (!data.length) {
    return (
      <ChartCard title={title} height={height}>
        <div style={{ display: "grid", placeItems: "center", height: "100%", color: "#94a3b8" }}>
          No data
        </div>
      </ChartCard>
    );
  }

  const tickFormatter = (value) =>
    formatValue ? formatValue(value) : value;

  return (
    <ChartCard title={title} height={height}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey="name" />
          <YAxis allowDecimals={false} tickFormatter={tickFormatter} width={formatValue ? 72 : 48} />
          <Tooltip formatter={(value) => (formatValue ? formatValue(value) : value)} />
          <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2} dot />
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

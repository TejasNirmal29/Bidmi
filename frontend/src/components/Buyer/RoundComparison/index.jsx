import React from "react";
import { Card, Table, Tag, Typography } from "antd";
import EmptyState from "@components/common/EmptyState";
import { formatCurrency } from "@utils/buyer/format";

const { Text } = Typography;

function formatDelta(value) {
  if (value == null) return "—";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

export default function RoundComparison({ data, loading, currency = "INR" }) {
  if (!data && !loading) return null;

  const roundColumns = (data?.rounds ?? []).map((round) => ({
    title: (
      <>
        R{round.roundNumber}
        {round.isBafoRound ? (
          <Tag color="gold" style={{ marginLeft: 6 }}>
            BAFO
          </Tag>
        ) : null}
      </>
    ),
    key: `round-${round.roundNumber}`,
    render: (_, row) => {
      const entry = row.rounds.find((r) => r.roundNumber === round.roundNumber);
      if (entry?.quotedAmount == null) return "—";
      return (
        <div>
          <div>{formatCurrency(entry.quotedAmount, currency)}</div>
          {entry.rankLabel ? (
            <Text type="secondary" style={{ fontSize: 11 }}>
              {entry.rankLabel}
            </Text>
          ) : null}
          {entry.deltaPercent != null ? (
            <div>
              <Text
                type={entry.deltaPercent <= 0 ? "success" : "danger"}
                style={{ fontSize: 11 }}
              >
                {formatDelta(entry.deltaPercent)}
              </Text>
            </div>
          ) : null}
        </div>
      );
    },
  }));

  const l1Columns = [
    {
      title: "Round",
      dataIndex: "roundNumber",
      render: (n, row) => (
        <>
          R{n}
          {row.isBafoRound ? (
            <Tag color="gold" style={{ marginLeft: 6 }}>
              BAFO
            </Tag>
          ) : null}
        </>
      ),
    },
    {
      title: "Submissions",
      dataIndex: "submissionCount",
    },
    {
      title: "L1 Vendor",
      dataIndex: "l1VendorName",
      render: (v) => v ?? "—",
    },
    {
      title: "L1 Amount",
      dataIndex: "l1Amount",
      render: (v) => (v != null ? formatCurrency(v, currency) : "—"),
    },
  ];

  return (
    <Card
      title="Round comparison"
      style={{ borderRadius: 12 }}
      loading={loading}
      extra={
        data?.comparisonMode === "LANDED_COST" ? (
          <Tag color="blue">Landed cost (ex-GST)</Tag>
        ) : (
          <Tag>Grand total</Tag>
        )
      }
    >
      {(data?.rounds?.length ?? 0) < 2 ? (
        <EmptyState description="Round comparison appears after a second bidding round" />
      ) : (
        <>
          <Table
            rowKey="vendorId"
            size="small"
            pagination={false}
            style={{ marginBottom: 16 }}
            dataSource={data?.vendors ?? []}
            columns={[
              { title: "Vendor", dataIndex: "vendorName", fixed: "left" },
              ...roundColumns,
            ]}
            scroll={{ x: true }}
          />
          <Table
            rowKey="roundNumber"
            size="small"
            pagination={false}
            dataSource={data?.rounds ?? []}
            columns={l1Columns}
          />
        </>
      )}
    </Card>
  );
}

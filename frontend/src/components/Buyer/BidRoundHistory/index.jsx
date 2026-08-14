import React from "react";
import { Card, Descriptions, Tag } from "antd";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import { formatDateTime } from "@utils/buyer/format";
import { getCurrentRound } from "@utils/rfq/lifecycle";

const STATUS_COLORS = {
  OPEN: "green",
  SUBMISSION_CLOSED: "cyan",
  EVALUATION: "orange",
  COMPLETED: "purple",
  ARCHIVED: "default",
};

export default function BidRoundHistory({ rfq, rounds = [], loading }) {
  const currentRound = getCurrentRound(rfq);

  return (
    <Card
      title={`Bid rounds · Round ${currentRound} active`}
      style={{ borderRadius: 12 }}
      loading={loading}
    >
      <AppTable
        rowKey="id"
        size="small"
        pagination={false}
        dataSource={rounds}
        locale={{ emptyText: <EmptyState description="No bid rounds recorded" /> }}
        columns={[
          {
            title: "Round",
            dataIndex: "roundNumber",
            render: (n, row) => (
              <>
                Round {n}
                {n === currentRound ? (
                  <Tag color="blue" style={{ marginLeft: 8 }}>
                    Current
                  </Tag>
                ) : null}
                {row.isBafoRound ? (
                  <Tag color="gold" style={{ marginLeft: 8 }}>
                    BAFO
                  </Tag>
                ) : null}
              </>
            ),
          },
          {
            title: "Status",
            dataIndex: "status",
            render: (status) => (
              <Tag color={STATUS_COLORS[status] ?? "default"}>{status}</Tag>
            ),
          },
          {
            title: "Opened",
            dataIndex: "openedAt",
            render: (v) => formatDateTime(v),
          },
          {
            title: "Closed",
            dataIndex: "closedAt",
            render: (v) => (v ? formatDateTime(v) : "—"),
          },
          {
            title: "Deadline",
            dataIndex: "submissionDeadline",
            render: (v) => (v ? formatDateTime(v) : "—"),
          },
          {
            title: "Reason",
            dataIndex: "reopenReason",
            render: (v) => v || "—",
          },
        ]}
      />
      {rounds.length > 1 ? (
        <Descriptions size="small" column={1} style={{ marginTop: 16 }}>
          <Descriptions.Item label="Tip">
            Use the Quotations tab round filter to compare vendor submissions across rounds.
          </Descriptions.Item>
        </Descriptions>
      ) : null}
    </Card>
  );
}

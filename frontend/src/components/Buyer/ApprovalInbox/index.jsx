import React from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button, List, Space, Tag, Typography } from "antd";
import { useGetApprovalSummaryQuery } from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";

const { Text } = Typography;

const TYPE_COLORS = {
  RANKINGS: "blue",
  AWARD: "purple",
  PO_ISSUE: "green",
};

export default function ApprovalInbox() {
  const navigate = useNavigate();
  const { skipQuery } = useBuyerAuth();
  const { data, isLoading } = useGetApprovalSummaryQuery(undefined, {
    skip: skipQuery,
  });

  if (isLoading || !data?.total) return null;

  return (
    <Alert
      type="info"
      showIcon
      style={{ marginBottom: 24, borderRadius: 12 }}
      title={`${data.total} pending approval${data.total === 1 ? "" : "s"}`}
      description={
        <List
          size="small"
          dataSource={data.items ?? []}
          renderItem={(item) => (
            <List.Item
              actions={[
                <Button
                  key="open"
                  size="small"
                  type="link"
                  onClick={() => navigate(item.actionUrl)}
                >
                  Open
                </Button>,
              ]}
            >
              <Space wrap>
                <Tag color={TYPE_COLORS[item.approvalType] ?? "default"}>
                  {item.approvalType.replace("_", " ")}
                </Tag>
                <Text strong>{item.rfqCode}</Text>
                <Text>{item.label}</Text>
              </Space>
            </List.Item>
          )}
        />
      }
    />
  );
}

import React from "react";
import {
  Alert,
  Card,
  Descriptions,
  Flex,
  Space,
  Spin,
  Tag,
  Typography,
} from "antd";
import { TrophyOutlined } from "@ant-design/icons";
import EmptyState from "@components/common/EmptyState";
import { useGetVendorEvaluationResultQuery } from "@redux/features/bid/bidApi";
import { formatDateTime } from "@utils/buyer/format";
import {
  EvaluationStatusTag,
  RankMedalTag,
  formatScore,
} from "@utils/evaluation/display";

const { Title, Text } = Typography;

export default function VendorRankingResults({ rfqId, compact = false }) {
  const { data, isLoading, error } = useGetVendorEvaluationResultQuery(rfqId, {
    skip: !rfqId,
  });

  if (isLoading) {
    return (
      <Flex justify="center" style={{ padding: 48 }}>
        <Spin />
      </Flex>
    );
  }

  if (error) {
    return (
      <Alert
        type="error"
        showIcon
        title="Unable to load results"
        description="Evaluation results are not available yet."
      />
    );
  }

  const result = data?.result;
  const published = Boolean(data?.rankingsPublishedAt || result?.publishedAt);
  const hasFinalOutcome =
    published ||
    ["Awarded", "Not Selected", "Rejected", "Disqualified", "Cancelled"].includes(
      data?.awardStatus ?? "",
    );

  if (data?.awardStatus === "Cancelled") {
    return (
      <Card style={{ borderRadius: 12 }}>
        <EmptyState
          title="RFQ cancelled"
          description="This RFQ was cancelled. It is not a lost evaluation."
        />
      </Card>
    );
  }

  if (!hasFinalOutcome) {
    return (
      <Card style={{ borderRadius: 12 }}>
        <EmptyState
          title="Results not published yet"
          description="The buyer has not published evaluation rankings. You will be notified when results are available."
        />
      </Card>
    );
  }

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      {!compact && (
        <Alert
          type={data?.awardStatus === "Awarded" ? "success" : "info"}
          showIcon
          icon={<TrophyOutlined />}
          title={data?.awardStatus ?? "Evaluation update"}
          description={`RFQ ${data?.rfqCode} · ${data?.title}`}
        />
      )}

      <Card style={{ borderRadius: 12 }}>
        <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
          <div>
            <Title level={compact ? 5 : 4} style={{ margin: 0 }}>
              Your evaluation result
            </Title>
            <Text type="secondary">
              {published
                ? `Published ${formatDateTime(data?.rankingsPublishedAt ?? result?.publishedAt)}`
                : "Final outcome"}
            </Text>
          </div>
          {result?.rankPosition ? (
            <RankMedalTag
              rankPosition={result.rankPosition}
              rankLabel={result.rankLabel}
            />
          ) : null}
        </Flex>

        <Descriptions
          bordered
          size="small"
          column={{ xs: 1, sm: 2 }}
          style={{ marginTop: 16 }}
        >
          <Descriptions.Item label="Evaluation status">
            <EvaluationStatusTag status={data?.evaluationStatus} />
          </Descriptions.Item>
          <Descriptions.Item label="Award status">
            {data?.awardStatus ?? "—"}
          </Descriptions.Item>
          {result && (
            <>
              <Descriptions.Item label="Technical score">
                {formatScore(result.technicalScore)} / 100
              </Descriptions.Item>
              <Descriptions.Item label="Commercial score">
                {formatScore(result.commercialScore)} / 100
              </Descriptions.Item>
              <Descriptions.Item label="Total score">
                <Text strong>{formatScore(result.totalScore)} / 100</Text>
              </Descriptions.Item>
              <Descriptions.Item label="Rank">
                {result.rankLabel ?? `#${result.rankPosition}`}
              </Descriptions.Item>
            </>
          )}
          {result?.buyerRemarks && (
            <Descriptions.Item label="Buyer remarks" span={2}>
              {result.buyerRemarks}
            </Descriptions.Item>
          )}
          {result?.rejectionReason && (
            <Descriptions.Item label="Rejection reason" span={2}>
              {result.rejectionReason}
            </Descriptions.Item>
          )}
          {result?.disqualifyReason && (
            <Descriptions.Item label="Disqualification reason" span={2}>
              {result.disqualifyReason}
            </Descriptions.Item>
          )}
        </Descriptions>
      </Card>
    </Space>
  );
}

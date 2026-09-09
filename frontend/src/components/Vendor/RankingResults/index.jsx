import React, { useMemo } from "react";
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
import { formatCurrency, formatDateTime } from "@utils/buyer/format";
import {
  describeCommercialComparisonMode,
  resolveCommercialComparisonConfig,
} from "@utils/rfq/commercial-comparison";
import {
  EvaluationStatusTag,
  AwardStatusTag,
  RankMedalTag,
} from "@utils/evaluation/display";
import AppTable from "@components/common/AppTable";

const { Title, Text } = Typography;

function hasVendorFeedback(result) {
  return Boolean(
    String(result?.buyerRemarks ?? "").trim() ||
      String(result?.rejectionReason ?? "").trim() ||
      String(result?.disqualifyReason ?? "").trim(),
  );
}

function VendorFeedbackDescriptions({ result }) {
  if (!hasVendorFeedback(result)) return null;
  return (
    <>
      {result?.buyerRemarks ? (
        <Descriptions.Item label="Buyer remarks" span={2}>
          {result.buyerRemarks}
        </Descriptions.Item>
      ) : null}
      {result?.rejectionReason ? (
        <Descriptions.Item label="Rejection reason" span={2}>
          {result.rejectionReason}
        </Descriptions.Item>
      ) : null}
      {result?.disqualifyReason ? (
        <Descriptions.Item label="Disqualification reason" span={2}>
          {result.disqualifyReason}
        </Descriptions.Item>
      ) : null}
    </>
  );
}

export default function VendorRankingResults({ rfqId, rfq, compact = false }) {
  const { data, isLoading, error } = useGetVendorEvaluationResultQuery(rfqId, {
    skip: !rfqId,
  });

  const comparisonMode = rfq?.commercialComparisonMode ?? "GRAND_TOTAL";
  const pricingConfig = resolveCommercialComparisonConfig(comparisonMode);
  const amountColumnTitle = pricingConfig.rankingAmountLabel;

  const visibility = data?.leaderboardVisibility ?? {
    showRank: true,
    showNames: false,
    showPrices: true,
    ownRankOnly: false,
  };

  const liveColumns = useMemo(() => {
    const columns = [];
    if (visibility.showRank) {
      columns.push({
        title: "Rank",
        dataIndex: "rankLabel",
        width: 120,
        render: (_, row) => (
          <RankMedalTag
            rankPosition={row.rankPosition}
            rankLabel={row.rankLabel}
          />
        ),
      });
    }
    if (visibility.showNames) {
      columns.push({
        title: "Vendor",
        dataIndex: "tradingName",
        render: (name, row) =>
          row.isSelf ? (
            <Space size={4}>
              <Text>{name ?? "—"}</Text>
              <Tag color="blue">You</Tag>
            </Space>
          ) : (
            name ?? "—"
          ),
      });
    }
    if (visibility.showPrices) {
      columns.push({
        title: amountColumnTitle,
        dataIndex: "quotedAmount",
        render: (v) => (v == null ? "—" : formatCurrency(v, rfq?.currency)),
      });
    }
    if (!visibility.showNames) {
      columns.push({
        title: "",
        dataIndex: "isSelf",
        width: 80,
        render: (isSelf) => (isSelf ? <Tag color="blue">You</Tag> : null),
      });
    }
    return columns;
  }, [visibility, amountColumnTitle, rfq?.currency]);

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
        description="Ranking is not available yet."
      />
    );
  }

  const liveBoard = data?.liveLeaderboard ?? [];
  const ownRank = data?.ownRankSnapshot;
  const result = data?.result;
  const published = Boolean(data?.rankingsPublishedAt || result?.publishedAt);
  const hasFeedback = hasVendorFeedback(result);
  const hasFinalOutcome =
    published ||
    hasFeedback ||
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

  if (visibility.ownRankOnly && ownRank && (ownRank.rankLabel || ownRank.quotedAmount != null)) {
    return (
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          icon={<TrophyOutlined />}
          title="Your live position"
          description="The buyer configured this RFQ to show only your rank — not other vendors."
        />
        <Card style={{ borderRadius: 12 }}>
          <Descriptions bordered size="small" column={1}>
            {visibility.showRank && ownRank.rankLabel ? (
              <Descriptions.Item label="Your rank">
                <RankMedalTag
                  rankPosition={ownRank.rankPosition}
                  rankLabel={ownRank.rankLabel}
                />
              </Descriptions.Item>
            ) : null}
            {visibility.showPrices && ownRank.quotedAmount != null ? (
              <Descriptions.Item label={amountColumnTitle}>
                {formatCurrency(ownRank.quotedAmount, rfq?.currency)}
              </Descriptions.Item>
            ) : null}
            <VendorFeedbackDescriptions result={result} />
          </Descriptions>
        </Card>
      </Space>
    );
  }

  if (liveBoard.length) {
    return (
      <Space direction="vertical" size={16} style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          icon={<TrophyOutlined />}
          title="Live ranking"
          description={`Updates as vendors quote. Comparison uses ${describeCommercialComparisonMode(comparisonMode)}.`}
        />
        <Card style={{ borderRadius: 12 }}>
          <AppTable
            rowKey={(row, index) =>
              `${row.rankLabel ?? "rank"}-${row.quotedAmount ?? index}-${row.isSelf}`
            }
            size="small"
            searchable
            searchPlaceholder="Search rank, vendor, or amount"
            getSearchText={(row) =>
              [
                row.rankLabel,
                row.rankPosition,
                row.tradingName,
                row.quotedAmount,
                row.isSelf ? "you" : "",
              ]
                .filter(Boolean)
                .join(" ")
            }
            dataSource={liveBoard}
            columns={liveColumns}
          />
        </Card>
      </Space>
    );
  }

  if (data?.liveBid) {
    return (
      <Card style={{ borderRadius: 12 }}>
        <EmptyState
          title="Live ranking"
          description="The leaderboard is on. Ranks appear here after quotations are submitted."
        />
      </Card>
    );
  }

  if (!hasFinalOutcome) {
    return (
      <Card style={{ borderRadius: 12 }}>
        <EmptyState
          title="Results not available yet"
          description="When the live bid ends, the buyer evaluates the top vendor. You will be notified of the outcome."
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
          title={
            <Space size={8} wrap>
              <span>Evaluation update</span>
              <AwardStatusTag status={data?.awardStatus} />
            </Space>
          }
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
                : hasFeedback
                  ? "Buyer feedback"
                  : "Final outcome"}
            </Text>
          </div>
          {visibility.showRank && result?.rankPosition ? (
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
            <AwardStatusTag status={data?.awardStatus} />
          </Descriptions.Item>
          {visibility.showRank && result && (
            <Descriptions.Item label="Rank">
              {result.rankLabel ?? `#${result.rankPosition}`}
            </Descriptions.Item>
          )}
          <VendorFeedbackDescriptions result={result} />
        </Descriptions>
      </Card>
    </Space>
  );
}

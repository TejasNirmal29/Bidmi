import React, { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Segmented,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CalculatorOutlined,
  CheckCircleOutlined,
  CrownOutlined,
  SendOutlined,
  StopOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import { useNotifier } from "@components/NotificationProvider";
import {
  useApproveRankingsMutation,
  useComputeBidRankingsMutation,
  useDisqualifyVendorMutation,
  useGetEvaluationResultsQuery,
  useOverrideVendorRankMutation,
  usePublishRankingsMutation,
  useRejectVendorMutation,
  useUpdateRfqMutation,
  useUpdateVendorScoresMutation,
} from "@redux/features/bid/bidApi";
import { formatCurrency, formatDateTime } from "@utils/buyer/format";
import { canAwardRfq } from "@utils/rfq/lifecycle";
import {
  EvaluationStatusTag,
  RankMedalTag,
  formatScore,
} from "@utils/evaluation/display";
import Helpers from "@helpers/common";

const { Text, Title } = Typography;
const { TextArea } = Input;

export default function EvaluationResults({
  rfqId,
  rfq,
  canManage = false,
  canAdmin = false,
  onAwardL1,
  onAwardOther,
  quotationsUnsealed = true,
}) {
  const notify = useNotifier();
  const [scoreModal, setScoreModal] = useState(null);
  const [rejectModal, setRejectModal] = useState(null);
  const [disqualifyModal, setDisqualifyModal] = useState(null);
  const [overrideModal, setOverrideModal] = useState(null);
  const [scoreForm] = Form.useForm();
  const [rejectForm] = Form.useForm();
  const [disqualifyForm] = Form.useForm();
  const [overrideForm] = Form.useForm();

  const { data, isLoading, refetch } = useGetEvaluationResultsQuery(rfqId, {
    skip: !rfqId,
  });
  const [computeRankings, { isLoading: computing }] =
    useComputeBidRankingsMutation();
  const [approveRankings, { isLoading: approving }] =
    useApproveRankingsMutation();
  const [publishRankings, { isLoading: publishing }] =
    usePublishRankingsMutation();
  const [updateScores, { isLoading: updatingScores }] =
    useUpdateVendorScoresMutation();
  const [rejectVendor, { isLoading: rejecting }] = useRejectVendorMutation();
  const [disqualifyVendor, { isLoading: disqualifying }] =
    useDisqualifyVendorMutation();
  const [overrideRank, { isLoading: overriding }] =
    useOverrideVendorRankMutation();
  const [updateRfq, { isLoading: updatingComparison }] = useUpdateRfqMutation();

  const comparisonMode =
    data?.commercialComparisonMode ??
    rfq?.commercialComparisonMode ??
    "GRAND_TOTAL";

  const rankings = data?.rankings ?? [];
  const topRanked = useMemo(
    () =>
      rankings.find(
        (row) =>
          Number(row.rankPosition) === 1 &&
          !["REJECTED", "DISQUALIFIED"].includes(row.status),
      ) ?? rankings[0],
    [rankings],
  );

  const runAction = async (label, action) => {
    try {
      await action();
      notify("success", { message: `${label} successful` });
      refetch();
      return true;
    } catch (err) {
      notify("error", {
        message: `${label} failed`,
        description: Helpers.errorHandler(err?.data ?? err),
      });
      return false;
    }
  };

  const isEvaluation = [
    "EVALUATION",
    "NEGOTIATION",
    "AWARD_RECOMMENDATION",
    "RE_EVALUATION",
    "FINAL_EVALUATION",
  ].includes(rfq?.status);
  const otherAwardable = useMemo(
    () =>
      rankings.filter(
        (row) =>
          row.vendorId !== topRanked?.vendorId &&
          !["REJECTED", "DISQUALIFIED"].includes(row.status),
      ),
    [rankings, topRanked?.vendorId],
  );
  const canAward = canAwardRfq(rfq?.status);
  const isAwarded = rfq?.status === "AWARDED";

  if (!quotationsUnsealed) {
    return (
      <Alert
        type="info"
        showIcon
        title="Evaluation locked"
        description="Complete Close & Evaluate before viewing evaluation results."
      />
    );
  }

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card style={{ borderRadius: 12 }}>
        <Flex justify="space-between" align="flex-start" wrap="wrap" gap={12}>
          <div>
            <Title level={5} style={{ margin: 0 }}>
              Evaluation Results
            </Title>
            <Text type="secondary">
              Weighted scoring: {data?.technicalScoreWeight ?? 40}% technical ·{" "}
              {data?.commercialScoreWeight ?? 60}% commercial ·{" "}
              {comparisonMode === "LANDED_COST"
                ? "Landed cost (ex-GST)"
                : "Grand total"}
            </Text>
          </div>
          {canManage && isEvaluation && (
            <Space wrap orientation="vertical" align="end">
              <Segmented
                size="small"
                value={comparisonMode}
                disabled={updatingComparison || computing}
                options={[
                  { label: "Grand total", value: "GRAND_TOTAL" },
                  { label: "Landed cost", value: "LANDED_COST" },
                ]}
                onChange={async (value) => {
                  const ok = await runAction("Update comparison basis", async () => {
                    await updateRfq({
                      id: rfqId,
                      commercialComparisonMode: value,
                    }).unwrap();
                    await computeRankings(rfqId).unwrap();
                  });
                  if (!ok) refetch();
                }}
              />
              <Space wrap>
              <Button
                icon={<CalculatorOutlined />}
                loading={computing}
                onClick={() =>
                  runAction("Recalculate rankings", () =>
                    computeRankings(rfqId).unwrap(),
                  )
                }
              >
                Recalculate
              </Button>
              {canAdmin && (
                <>
                  <Button
                    icon={<CheckCircleOutlined />}
                    loading={approving}
                    disabled={!rankings.length || Boolean(data?.rankingsApprovedAt)}
                    onClick={() =>
                      runAction("Approve rankings", () =>
                        approveRankings({ rfqId, notes: "Final rankings approved" }).unwrap(),
                      )
                    }
                  >
                    Approve rankings
                  </Button>
                  <Button
                    type="primary"
                    icon={<SendOutlined />}
                    loading={publishing}
                    disabled={
                      !data?.rankingsApprovedAt || Boolean(data?.rankingsPublishedAt)
                    }
                    onClick={() =>
                      runAction("Publish rankings", () =>
                        publishRankings({
                          rfqId,
                          notifyVendors: rfq?.leaderboardEnabled !== false,
                        }).unwrap(),
                      )
                    }
                  >
                    {rfq?.leaderboardEnabled === false
                      ? "Publish rankings"
                      : "Publish to vendors"}
                  </Button>
                </>
              )}
              </Space>
            </Space>
          )}
        </Flex>

        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2, md: 4 }}
          style={{ marginTop: 16 }}
        >
          <Descriptions.Item label="Evaluation completed">
            {data?.evaluationCompletedAt
              ? formatDateTime(data.evaluationCompletedAt)
              : "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Rankings approved">
            {data?.rankingsApprovedAt
              ? formatDateTime(data.rankingsApprovedAt)
              : "Pending"}
          </Descriptions.Item>
          <Descriptions.Item label="Published to vendors">
            {data?.rankingsPublishedAt
              ? formatDateTime(data.rankingsPublishedAt)
              : "Not published"}
          </Descriptions.Item>
          <Descriptions.Item label="Vendor leaderboard">
            {rfq?.leaderboardEnabled === false ? "Not Active" : "Active"}
          </Descriptions.Item>
          <Descriptions.Item label="Recommended winner">
            {topRanked?.vendor?.tradingName ?? "—"}
          </Descriptions.Item>
        </Descriptions>
        {rfq?.leaderboardEnabled === false ? (
          <Alert
            type="info"
            showIcon
            style={{ marginTop: 16 }}
            title="Vendor leaderboard is Not Active"
            description="Buyers still see this ranking table. Vendors will not see the leaderboard for this RFQ."
          />
        ) : null}
      </Card>

      {topRanked && isEvaluation && (
        <Alert
          type="success"
          showIcon
          icon={<TrophyOutlined />}
          title={`Leading vendor: ${topRanked.vendor?.tradingName ?? topRanked.vendorId}`}
          description={`Total score ${Number(topRanked.totalScore).toFixed(1)} · Technical ${Number(topRanked.technicalScore).toFixed(1)} · Commercial ${Number(topRanked.commercialScore).toFixed(1)}`}
        />
      )}

      <Card title="Vendor scorecard" style={{ borderRadius: 12 }}>
        <AppTable
          rowKey="vendorId"
          size="small"
          loading={isLoading}
          pagination={false}
          dataSource={rankings}
          locale={{ emptyText: <EmptyState description="Run recalculate to generate rankings" /> }}
          onRow={(record) => ({
            style:
              Number(record.rankPosition) === 1
                ? { background: "rgba(250, 173, 20, 0.06)" }
                : undefined,
          })}
          columns={[
            {
              title: "Rank",
              dataIndex: "rankPosition",
              width: 120,
              render: (_, row) => (
                <RankMedalTag
                  rankPosition={row.rankPosition}
                  rankLabel={row.rankLabel}
                />
              ),
            },
            {
              title: "Vendor",
              dataIndex: ["vendor", "tradingName"],
              render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
            },
            {
              title: "Technical",
              dataIndex: "technicalScore",
              render: (v) => formatScore(v),
            },
            {
              title: "Commercial",
              dataIndex: "commercialScore",
              render: (v) => formatScore(v),
            },
            {
              title: "Total",
              dataIndex: "totalScore",
              render: (v) => <Text strong>{formatScore(v)}</Text>,
            },
            {
              title: "Quoted",
              dataIndex: "quotedAmount",
              render: (v) => formatCurrency(v, rfq?.currency ?? "INR"),
            },
            {
              title: "Status",
              dataIndex: "status",
              render: (status) => <EvaluationStatusTag status={status} />,
            },
            ...(canAdmin && isEvaluation
              ? [
                  {
                    title: "Actions",
                    key: "actions",
                    width: 220,
                    render: (_, row) => (
                      <Space wrap size={4}>
                        <Button
                          size="small"
                          onClick={() => {
                            scoreForm.setFieldsValue({
                              technicalScore: Number(row.technicalScore),
                              commercialScore: Number(row.commercialScore),
                              buyerRemarks: row.buyerRemarks,
                            });
                            setScoreModal(row);
                          }}
                        >
                          Scores
                        </Button>
                        <Button
                          size="small"
                          onClick={() => {
                            overrideForm.setFieldsValue({
                              rankPosition: row.rankPosition,
                            });
                            setOverrideModal(row);
                          }}
                        >
                          Override
                        </Button>
                        <Button
                          size="small"
                          danger
                          onClick={() => {
                            rejectForm.resetFields();
                            setRejectModal(row);
                          }}
                        >
                          Reject
                        </Button>
                        <Button
                          size="small"
                          danger
                          icon={<StopOutlined />}
                          onClick={() => {
                            disqualifyForm.resetFields();
                            setDisqualifyModal(row);
                          }}
                        />
                      </Space>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>

      {(canAward || isAwarded) && canAdmin && (
        <Card title="Award management" style={{ borderRadius: 12 }}>
          <Space wrap>
            {canAward && topRanked && (
              <Button
                type="primary"
                icon={<CrownOutlined />}
                onClick={() => onAwardL1?.(topRanked)}
              >
                Award L1
              </Button>
            )}
            {canAward && otherAwardable.length > 0 && (
              <Button onClick={() => onAwardOther?.()}>
                Award another vendor
              </Button>
            )}
            {isAwarded && rfq?.awardedVendor && (
              <Alert
                type="success"
                showIcon
                title="RFQ Awarded"
                description={`${rfq.awardedVendor.tradingName} · ${formatCurrency(rfq.awardedAmount, rfq.currency)} · ${formatDateTime(rfq.awardedAt)}`}
              />
            )}
          </Space>
        </Card>
      )}

      <Modal
        title={`Update scores — ${scoreModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(scoreModal)}
        onCancel={() => setScoreModal(null)}
        confirmLoading={updatingScores}
        onOk={() => scoreForm.submit()}
      >
        <Form
          form={scoreForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Update scores", () =>
              updateScores({
                rfqId,
                vendorId: scoreModal.vendorId,
                ...values,
              }).unwrap(),
            );
            if (ok) setScoreModal(null);
          }}
        >
          <Form.Item name="technicalScore" label="Technical score (0–100)">
            <InputNumber min={0} max={100} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="commercialScore" label="Commercial score (0–100)">
            <InputNumber min={0} max={100} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item name="buyerRemarks" label="Buyer remarks">
            <TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Reject vendor — ${rejectModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(rejectModal)}
        onCancel={() => setRejectModal(null)}
        confirmLoading={rejecting}
        onOk={() => rejectForm.submit()}
      >
        <Form
          form={rejectForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Reject vendor", () =>
              rejectVendor({
                rfqId,
                vendorId: rejectModal.vendorId,
                ...values,
              }).unwrap(),
            );
            if (ok) setRejectModal(null);
          }}
        >
          <Form.Item
            name="reason"
            label="Rejection reason"
            rules={[{ required: true, message: "Reason is required" }]}
          >
            <TextArea rows={3} />
          </Form.Item>
          <Form.Item name="buyerRemarks" label="Additional remarks">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Disqualify vendor — ${disqualifyModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(disqualifyModal)}
        onCancel={() => setDisqualifyModal(null)}
        confirmLoading={disqualifying}
        onOk={() => disqualifyForm.submit()}
      >
        <Form
          form={disqualifyForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Disqualify vendor", () =>
              disqualifyVendor({
                rfqId,
                vendorId: disqualifyModal.vendorId,
                ...values,
              }).unwrap(),
            );
            if (ok) setDisqualifyModal(null);
          }}
        >
          <Form.Item
            name="reason"
            label="Disqualification reason"
            rules={[{ required: true, message: "Reason is required" }]}
          >
            <TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Override rank — ${overrideModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(overrideModal)}
        onCancel={() => setOverrideModal(null)}
        confirmLoading={overriding}
        onOk={() => overrideForm.submit()}
      >
        <Form
          form={overrideForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Override rank", () =>
              overrideRank({
                rfqId,
                vendorId: overrideModal.vendorId,
                ...values,
              }).unwrap(),
            );
            if (ok) setOverrideModal(null);
          }}
        >
          <Form.Item
            name="rankPosition"
            label="New rank position"
            rules={[{ required: true }]}
          >
            <InputNumber min={1} style={{ width: "100%" }} />
          </Form.Item>
          <Form.Item
            name="overrideReason"
            label="Business justification"
            rules={[{ required: true, message: "Justification is required" }]}
          >
            <TextArea rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}

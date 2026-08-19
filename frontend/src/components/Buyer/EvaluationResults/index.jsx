import React, { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Descriptions,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Space,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CalculatorOutlined,
  CheckCircleOutlined,
  CrownOutlined,
  DollarOutlined,
  SendOutlined,
  StopOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import SearchableSelect from "@components/common/SearchableSelect";
import { useNotifier } from "@components/NotificationProvider";
import {
  useApproveRankingsMutation,
  useComputeBidRankingsMutation,
  useDisqualifyVendorMutation,
  useGetEvaluationResultsQuery,
  useOverrideVendorRankMutation,
  usePublishRankingsMutation,
  useRejectVendorMutation,
  useRequestPriceRevisionMutation,
  useUpdateRfqMutation,
  useUpdateVendorScoresMutation,
} from "@redux/features/bid/bidApi";
import { formatCurrency, formatDateTime } from "@utils/buyer/format";
import { describeLeaderboardVisibility } from "@utils/rfq/leaderboard";
import {
  COMMERCIAL_COMPARISON_OPTIONS,
  describeCommercialComparisonMode,
  resolveCommercialComparisonConfig,
} from "@utils/rfq/commercial-comparison";
import { canAwardRfq, isLiveBidding, effectiveRfqStatus, EVALUATION_PHASE_STATUSES } from "@utils/rfq/lifecycle";
import {
  EvaluationStatusTag,
  RankMedalTag,
} from "@utils/evaluation/display";
import Helpers from "@helpers/common";
import dayjs from "dayjs";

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
  const [offerModal, setOfferModal] = useState(null);
  const [scoreForm] = Form.useForm();
  const [rejectForm] = Form.useForm();
  const [disqualifyForm] = Form.useForm();
  const [overrideForm] = Form.useForm();
  const [offerForm] = Form.useForm();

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
  const [requestPriceRevision, { isLoading: offering }] =
    useRequestPriceRevisionMutation();
  const [updateRfq, { isLoading: updatingComparison }] = useUpdateRfqMutation();

  const comparisonMode = useMemo(() => {
    const raw =
      data?.commercialComparisonMode ??
      rfq?.commercialComparisonMode ??
      "GRAND_TOTAL";
    return COMMERCIAL_COMPARISON_OPTIONS.some((row) => row.value === raw)
      ? raw
      : "GRAND_TOTAL";
  }, [data?.commercialComparisonMode, rfq?.commercialComparisonMode]);

  const pricingBasisLocked = useMemo(() => {
    const hasSubmittedQuotes = (rfq?.quotations ?? []).some((quote) =>
      ["SUBMITTED", "REVISED"].includes(String(quote.status ?? "")),
    );
    const rankingsPublished = Boolean(
      data?.rankingsPublishedAt ?? rfq?.rankingsPublishedAt,
    );
    return hasSubmittedQuotes || rankingsPublished;
  }, [
    rfq?.quotations,
    data?.rankingsPublishedAt,
    rfq?.rankingsPublishedAt,
  ]);

  const pricingConfig = resolveCommercialComparisonConfig(comparisonMode);
  const { includesFreight, comparisonTotalLabel, rankingAmountLabel } = pricingConfig;

  const rankings = data?.rankings ?? [];
  const priceOfferByVendor = useMemo(() => {
    const map = {};
    for (const row of rfq?.priceRevisions ?? []) {
      if (!row?.vendorId || row.status === "EXPIRED") continue;
      if (row.status === "PENDING" || row.status === "DECLINED") {
        map[row.vendorId] = row;
      }
    }
    return map;
  }, [rfq?.priceRevisions]);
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

  const isLive = isLiveBidding(rfq);
  const displayStatus = effectiveRfqStatus(rfq);
  const isEvaluation =
    displayStatus === "CLOSED" ||
    EVALUATION_PHASE_STATUSES.includes(displayStatus);
  const otherAwardable = useMemo(
    () =>
      rankings.filter(
        (row) =>
          row.vendorId !== topRanked?.vendorId &&
          !["REJECTED", "DISQUALIFIED"].includes(row.status),
      ),
    [rankings, topRanked?.vendorId],
  );
  const canAward = canAwardRfq(displayStatus);
  const isAwarded = rfq?.status === "AWARDED";

  if (!quotationsUnsealed) {
    return (
      <Alert
        type="info"
        showIcon
        title="Evaluation locked"
        description="Rankings appear once vendors submit quotations during the live bid."
      />
    );
  }

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card style={{ borderRadius: 12 }}>
        <Flex justify="space-between" align="flex-start" wrap="wrap" gap={12}>
          <div>
            <Title level={5} style={{ margin: 0 }}>
              {isLive ? "Live ranking" : "Evaluation Results"}
            </Title>
            <Text type="secondary">
              Reverse-auction ranking: each vendor is scored on their submitted quote
              during the bidding window. Compared using{" "}
              <Text strong>{rankingAmountLabel}</Text>. Lowest quote is L1.
              {isLive ? " Override is available only while the bid is live." : ""}
            </Text>
          </div>
          {canManage && (isEvaluation || isLive) && (
            <Space wrap orientation="vertical" align="end" style={{ minWidth: 240 }}>
              <div style={{ width: "100%", maxWidth: 280 }}>
                <Text type="secondary" style={{ display: "block", marginBottom: 4 }}>
                  Pricing basis
                </Text>
                <Tooltip
                  title={
                    pricingBasisLocked
                      ? "Locked after vendors submit quotations."
                      : undefined
                  }
                >
                  <SearchableSelect
                    size="small"
                    style={{ width: "100%" }}
                    value={comparisonMode}
                    allowClear={false}
                    disabled={
                      pricingBasisLocked || updatingComparison || computing
                    }
                    options={COMMERCIAL_COMPARISON_OPTIONS.map((row) => ({
                      value: row.value,
                      label: row.label,
                    }))}
                    onChange={async (value) => {
                      if (
                        !value ||
                        value === comparisonMode ||
                        pricingBasisLocked
                      ) {
                        return;
                      }
                      const ok = await runAction(
                        "Update comparison basis",
                        async () => {
                          await updateRfq({
                            id: rfqId,
                            commercialComparisonMode: value,
                          }).unwrap();
                          await computeRankings(rfqId).unwrap();
                        },
                      );
                      if (!ok) refetch();
                    }}
                  />
                </Tooltip>
                {pricingBasisLocked && (
                  <Text
                    type="secondary"
                    style={{ display: "block", marginTop: 4, fontSize: 12 }}
                  >
                    Set at bid creation; cannot change after quotes are submitted.
                  </Text>
                )}
              </div>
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
              {canAdmin && !isLive && (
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
          <Descriptions.Item label="Pricing basis">
            {describeCommercialComparisonMode(comparisonMode)}
          </Descriptions.Item>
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
            {rfq?.leaderboardEnabled === false
              ? "Not Active"
              : describeLeaderboardVisibility(rfq)}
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
        ) : (
          <Alert
            type="info"
            showIcon
            style={{ marginTop: 16 }}
            title="Vendor leaderboard visibility"
            description={`Vendors see: ${describeLeaderboardVisibility(rfq)}. You always see the full table below.`}
          />
        )}
      </Card>

      {topRanked && (isEvaluation || isLive) && (
        <Alert
          type="success"
          showIcon
          icon={<TrophyOutlined />}
          title={`Leading vendor: ${topRanked.vendor?.tradingName ?? topRanked.vendorId}`}
          description={`${formatCurrency(topRanked.quotedAmount, rfq?.currency ?? "INR")} · Rank ${topRanked.rankLabel ?? "L1"}`}
        />
      )}

      <Card title="Vendor ranking" style={{ borderRadius: 12 }}>
        <AppTable
          rowKey="vendorId"
          size="small"
          loading={isLoading}
          searchable
          searchPlaceholder="Search vendor, rank, or amount"
          getSearchText={(row) =>
            [
              row.rankLabel,
              row.rankPosition,
              `L${row.rankPosition ?? ""}`,
              row.vendor?.tradingName,
              row.vendorId,
              row.quotedAmount,
              row.exGstTotal,
              row.freightTotal,
              row.gstTotal,
              Number(row.quotedAmount || 0).toFixed(0),
              Number(row.quotedAmount || 0).toLocaleString("en-IN"),
              row.status,
              row.buyerRemarks,
            ]
              .filter(Boolean)
              .join(" ")
          }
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
            ...(includesFreight
              ? [
                  {
                    title: "Item/Quoted price",
                    dataIndex: "exGstTotal",
                    render: (v) => (
                      <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
                    ),
                  },
                  {
                    title: "Freight",
                    dataIndex: "freightTotal",
                    render: (v) => (
                      <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
                    ),
                  },
                  {
                    title: "GST/Tax",
                    dataIndex: "gstTotal",
                    render: (v) => (
                      <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
                    ),
                  },
                ]
              : [
                  {
                    title: "Item/Quoted price",
                    dataIndex: "exGstTotal",
                    render: (v) => (
                      <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
                    ),
                  },
                  {
                    title: "GST/Tax",
                    dataIndex: "gstTotal",
                    render: (v) => (
                      <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
                    ),
                  },
                ]),
            {
              title: includesFreight ? comparisonTotalLabel : "Comparison total",
              dataIndex: "quotedAmount",
              render: (v) => (
                <Text>{formatCurrency(v, rfq?.currency ?? "INR")}</Text>
              ),
            },
            {
              title: "Status",
              dataIndex: "status",
              render: (status) => <EvaluationStatusTag status={status} />,
            },
            {
              title: "Remarks",
              dataIndex: "buyerRemarks",
              ellipsis: true,
              render: (value) =>
                value ? (
                  <Tooltip title={value}>
                    <Text>{value}</Text>
                  </Tooltip>
                ) : (
                  <Text type="secondary">—</Text>
                ),
            },
            ...(canManage && (isLive || isEvaluation)
              ? [
                  {
                    title: "Actions",
                    key: "actions",
                    width: isLive ? 260 : 220,
                    render: (_, row) => {
                      const inactive = [
                        "REJECTED",
                        "DISQUALIFIED",
                      ].includes(row.status);
                      const priceOffer = priceOfferByVendor[row.vendorId];
                      const offerPending = priceOffer?.status === "PENDING";
                      const offerDeclined = priceOffer?.status === "DECLINED";
                      return (
                        <Space wrap size={4}>
                          {offerPending ? (
                            <Tag color="processing">Offer pending</Tag>
                          ) : null}
                          {offerDeclined ? (
                            <Tag color="default">Offer declined</Tag>
                          ) : null}
                          {isLive && !inactive && !offerPending && (
                            <Button
                              size="small"
                              icon={<DollarOutlined />}
                              onClick={() => {
                                offerForm.setFieldsValue({
                                  offeredAmount: row.quotedAmount,
                                  reasonText: undefined,
                                  respondBy: undefined,
                                  internalNote: undefined,
                                });
                                setOfferModal(row);
                              }}
                            >
                              Offer a price
                            </Button>
                          )}
                          {canAdmin && isLive && (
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
                          )}
                          {canAdmin && isEvaluation && (
                            <>
                              <Button
                                size="small"
                                onClick={() => {
                                  scoreForm.setFieldsValue({
                                    buyerRemarks: row.buyerRemarks,
                                  });
                                  setScoreModal(row);
                                }}
                              >
                                Remarks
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
                            </>
                          )}
                        </Space>
                      );
                    },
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
        title={`Update remarks — ${scoreModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(scoreModal)}
        onCancel={() => setScoreModal(null)}
        confirmLoading={updatingScores}
        onOk={() => scoreForm.submit()}
      >
        <Form
          form={scoreForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Update remarks", () =>
              updateScores({
                rfqId,
                vendorId: scoreModal.vendorId,
                ...values,
              }).unwrap(),
            );
            if (ok) setScoreModal(null);
          }}
        >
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

      <Modal
        title={`Offer a price — ${offerModal?.vendor?.tradingName ?? ""}`}
        open={Boolean(offerModal)}
        onCancel={() => setOfferModal(null)}
        confirmLoading={offering}
        onOk={() => offerForm.submit()}
        okText="Send offer"
      >
        <Form
          form={offerForm}
          layout="vertical"
          onFinish={async (values) => {
            const ok = await runAction("Offer price", () =>
              requestPriceRevision({
                rfqId,
                vendorId: offerModal.vendorId,
                offeredAmount: values.offeredAmount,
                reasonText: values.reasonText,
                respondBy: values.respondBy?.toISOString?.(),
                internalNote: values.internalNote,
              }).unwrap(),
            );
            if (ok) setOfferModal(null);
          }}
        >
          <Form.Item
            name="offeredAmount"
            label="Offered amount"
            rules={[{ required: true, message: "Enter the offered amount" }]}
          >
            <InputNumber min={1} style={{ width: "100%" }} prefix="₹" />
          </Form.Item>
          <Form.Item name="reasonText" label="Note for vendor">
            <TextArea rows={2} placeholder="Optional note with this offer" />
          </Form.Item>
          <Form.Item name="respondBy" label="Respond by">
            <DatePicker
              showTime
              style={{ width: "100%" }}
              disabledDate={(current) =>
                current && current < dayjs().startOf("day")
              }
            />
          </Form.Item>
          <Form.Item name="internalNote" label="Internal note">
            <TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}

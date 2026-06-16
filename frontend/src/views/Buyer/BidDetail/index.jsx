import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Descriptions,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Tag,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import RfqLifecycleSteps from "@components/Buyer/RfqLifecycleSteps";
import EvaluationResults from "@components/Buyer/EvaluationResults";
import NegotiationThreads from "@components/common/NegotiationThreads";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useAnswerClarificationMutation,
  useAwardRfqMutation,
  useCancelRfqMutation,
  useCloseRfqMutation,
  useEvaluateRfqMutation,
  useGeneratePurchaseOrderMutation,
  useGetBidRankingsQuery,
  useGetRfqQuery,
  useIssuePurchaseOrderMutation,
  useCloseNegotiationMutation,
  useListNegotiationsQuery,
  useListRfqAuditLogsQuery,
  useOpenNegotiationMutation,
  useOpenRfqMutation,
  usePublishRfqMutation,
  useReopenBiddingMutation,
  useReopenRfqForReevaluationMutation,
  useCompleteRfqMutation,
  useSaveBidRankingsMutation,
  useComputeBidRankingsMutation,
  useSendNegotiationMessageMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
} from "@utils/buyer/format";
import DocumentList from "@components/common/DocumentList";
import { buildRfqDocumentSections, resolveUploadUrl } from "@utils/documents";
import {
  formatWarrantyMonths,
  minLineWarrantyMonths,
} from "@utils/vendor/format";
import { quotesUnsealedForBuyer } from "@utils/rfq/visibility";
import { nextRoundNumber } from "@utils/negotiation";
import {
  buildRankingRowsFromQuotations,
  enrichRankingsWithRfqVendors,
  getL1Ranking,
  mapSavedRankingsToRows,
  sortRankingRows,
} from "@utils/buyer/ranking";
import Helpers from "@helpers/common";
import useEntityRoom from "@hooks/useEntityRoom";

const { TextArea } = Input;
const { Text } = Typography;

export default function BidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const notify = useNotifier();
  const { skipQuery, canManageLifecycle, canAdminRfqActions } = useBuyerAuth();
  useEntityRoom(id, !skipQuery && Boolean(id));
  const [awardOpen, setAwardOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenRfqOpen, setReopenRfqOpen] = useState(false);
  const [negotiationOpen, setNegotiationOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(null);
  const [rankingRows, setRankingRows] = useState([]);
  const [awardForm] = Form.useForm();
  const [cancelForm] = Form.useForm();
  const [reopenForm] = Form.useForm();
  const [reopenRfqForm] = Form.useForm();
  const [negotiationForm] = Form.useForm();
  const [answerForm] = Form.useForm();

  const {
    data: rfq,
    isLoading,
    error,
    refetch,
  } = useGetRfqQuery(id, {
    skip: skipQuery || !id,
  });

  const [publishRfq, { isLoading: publishing }] = usePublishRfqMutation();
  const [openRfq, { isLoading: opening }] = useOpenRfqMutation();
  const [evaluateRfq, { isLoading: evaluating }] = useEvaluateRfqMutation();
  const [closeRfq, { isLoading: closing }] = useCloseRfqMutation();
  const [awardRfq, { isLoading: awarding }] = useAwardRfqMutation();
  const [cancelRfq, { isLoading: cancelling }] = useCancelRfqMutation();
  const [generatePo, { isLoading: generatingPo }] =
    useGeneratePurchaseOrderMutation();
  const [issuePo, { isLoading: issuingPo }] = useIssuePurchaseOrderMutation();
  const [answerClarification, { isLoading: answering }] =
    useAnswerClarificationMutation();
  const [reopenBidding, { isLoading: reopening }] = useReopenBiddingMutation();
  const [reopenRfqForReevaluation, { isLoading: reopeningRfq }] =
    useReopenRfqForReevaluationMutation();
  const [completeRfq, { isLoading: completing }] = useCompleteRfqMutation();
  const [saveRankings, { isLoading: savingRankings }] =
    useSaveBidRankingsMutation();
  const [computeRankings, { isLoading: computingRankings }] =
    useComputeBidRankingsMutation();
  const [openNegotiation, { isLoading: openingNegotiation }] =
    useOpenNegotiationMutation();
  const [sendNegotiationMessage, { isLoading: sendingNegotiation }] =
    useSendNegotiationMessageMutation();
  const [closeNegotiation, { isLoading: closingNegotiation }] =
    useCloseNegotiationMutation();

  const showEvaluationTools = ["EVALUATION", "AWARDED"].includes(rfq?.status);
  const showNegotiations =
    rfq?.status === "EVALUATION" || rfq?.status === "AWARDED";

  const { data: rankingsData, refetch: refetchRankings } = useGetBidRankingsQuery(
    id,
    { skip: skipQuery || !id || !showEvaluationTools },
  );

  const { data: negotiationsData, refetch: refetchNegotiations } =
    useListNegotiationsQuery(id, {
      skip: skipQuery || !id || !showNegotiations,
    });

  const tabKeys = useMemo(() => {
    const keys = [
      "overview",
      "quotations",
      "clarifications",
      "documents",
      ...(showNegotiations
        ? ["evaluation", "negotiations"]
        : showEvaluationTools
          ? ["evaluation"]
          : []),
      "purchaseOrders",
      "timeline",
      "audit",
    ];
    return new Set(keys);
  }, [showNegotiations, showEvaluationTools]);

  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "ranking"
      ? "evaluation"
      : tabKeys.has(tabParam)
        ? tabParam
        : "overview";

  const handleTabChange = (key) => {
    if (key === "overview") {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: key }, { replace: true });
    }
  };

  const negotiationThreads =
    negotiationsData ?? rfq?.negotiations ?? [];

  useEffect(() => {
    if (rankingsData?.length) {
      setRankingRows(mapSavedRankingsToRows(rankingsData));
      return;
    }
    if (rfq?.bidRankings?.length) {
      setRankingRows(
        mapSavedRankingsToRows(
          enrichRankingsWithRfqVendors(rfq.bidRankings, rfq),
        ),
      );
      return;
    }
    if (!rfq?.quotations?.length || !quotesUnsealedForBuyer(rfq)) return;
    setRankingRows(buildRankingRowsFromQuotations(rfq.quotations));
  }, [rankingsData, rfq]);

  const sortedRankingRows = useMemo(
    () => sortRankingRows(rankingRows),
    [rankingRows],
  );

  const l1Ranking = useMemo(
    () => getL1Ranking(sortedRankingRows),
    [sortedRankingRows],
  );

  const vendorRankMap = useMemo(
    () =>
      Object.fromEntries(
        sortedRankingRows.map((row) => [row.vendorId, row.rankLabel]),
      ),
    [sortedRankingRows],
  );

  const rankedVendorOptions = useMemo(
    () =>
      sortedRankingRows.map((row) => ({
        value: row.vendorId,
        label: `${row.vendorName} (${row.rankLabel} · ${formatCurrency(row.quotedAmount, rfq?.currency ?? "INR")})`,
      })),
    [sortedRankingRows, rfq?.currency],
  );

  const { data: auditData, isLoading: auditLoading } = useListRfqAuditLogsQuery(
    { rfqId: id },
    { skip: skipQuery || !id },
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

  const vendorOptions =
    rfq?.invitedVendors?.map((entry) => ({
      value: entry.vendorId ?? entry.vendor?.id,
      label: entry.vendor?.tradingName ?? entry.vendorId,
    })) ?? [];

  const lifecycleActions = canManageLifecycle ? (
    <Space wrap>
      {rfq?.status === "DRAFT" && (
        <Button
          type="primary"
          loading={publishing}
          onClick={() => runAction("Publish", () => publishRfq(id).unwrap())}
        >
          Publish
        </Button>
      )}
      {rfq?.status === "PUBLISHED" && (
        <Button
          type="primary"
          loading={opening}
          onClick={() => runAction("Open bidding", () => openRfq(id).unwrap())}
        >
          Open Bidding
        </Button>
      )}
      {rfq?.status === "CLOSED" && (
        <Button
          type="primary"
          loading={evaluating || computingRankings}
          onClick={async () => {
            const ok = await runAction("Move to evaluation", () =>
              evaluateRfq(id).unwrap(),
            );
            if (ok) {
              try {
                await computeRankings(id).unwrap();
                refetchRankings();
              } catch {
                // No submitted quotes yet
              }
            }
          }}
        >
          Move to Evaluation
        </Button>
      )}
      {rfq?.status === "OPEN" && (
        <Button
          loading={closing}
          onClick={() =>
            runAction("Close bidding", () => closeRfq(id).unwrap())
          }
        >
          Close & Unseal
        </Button>
      )}
      {["EVALUATION", "CLOSED", "AWARD_RECOMMENDATION", "FINAL_EVALUATION"].includes(
        rfq?.status,
      ) && (
        <>
          <Button
            type="primary"
            onClick={() => {
              if (l1Ranking?.vendorId) {
                awardForm.setFieldsValue({ vendorId: l1Ranking.vendorId });
              }
              setAwardOpen(true);
            }}
          >
            Award L1
          </Button>
          <Button onClick={() => setAwardOpen(true)}>Award other vendor</Button>
          <Button onClick={() => setReopenOpen(true)}>Reopen Bidding</Button>
        </>
      )}
      {["AWARDED", "CONTRACTING"].includes(rfq?.status) && canAdminRfqActions && (
        <>
          <Button onClick={() => setReopenRfqOpen(true)}>Reopen RFQ</Button>
          <Button onClick={() => setReopenOpen(true)}>Reopen Bidding</Button>
          <Button
            loading={completing}
            onClick={() =>
              runAction("Complete RFQ", () => completeRfq(id).unwrap())
            }
          >
            Mark Completed
          </Button>
        </>
      )}
      {rfq?.status === "AWARDED" && (
        <Button
          type="primary"
          loading={generatingPo}
          onClick={() =>
            runAction("Generate PO", () =>
              generatePo({
                rfqId: id,
                paymentTerms: rfq.paymentTerms,
              }).unwrap(),
            )
          }
        >
          Generate PO
        </Button>
      )}
      {!["CLOSED", "CANCELLED", "AWARDED"].includes(rfq?.status) &&
        canAdminRfqActions && (
          <Button danger onClick={() => setCancelOpen(true)}>
            Cancel RFQ
          </Button>
        )}
    </Space>
  ) : null;

  const overviewTab = rfq ? (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      <Card title="RFQ Overview" style={{ borderRadius: 12 }}>
        <Descriptions column={{ xs: 1, md: 2 }} bordered size="small">
          <Descriptions.Item label="Code">{rfq.rfqCode}</Descriptions.Item>
          <Descriptions.Item label="Status">
            <StatusBadge status={rfq.status} />
          </Descriptions.Item>
          <Descriptions.Item label="Category">{rfq.category}</Descriptions.Item>
          <Descriptions.Item label="Department">
            {rfq.requestingDept}
          </Descriptions.Item>
          <Descriptions.Item label="Currency">{rfq.currency}</Descriptions.Item>
          <Descriptions.Item label="Deadline">
            {formatDate(rfq.submissionDeadline)}
          </Descriptions.Item>
          <Descriptions.Item label="Delivery">
            {formatDate(rfq.expectedDelivery)}
          </Descriptions.Item>
          <Descriptions.Item label="Location">
            {rfq.deliveryLocation || "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Documents">
            {(rfq.attachments ?? []).length} RFQ file(s) ·{" "}
            {(rfq.quotations ?? []).reduce(
              (sum, q) => sum + (q.documents?.length ?? 0),
              0,
            )}{" "}
            vendor file(s)
          </Descriptions.Item>
          <Descriptions.Item label="Description" span={2}>
            {rfq.description || "—"}
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="Line Items" style={{ borderRadius: 12 }}>
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={rfq.lineItems ?? []}
          columns={[
            { title: "Code", dataIndex: "lineCode" },
            { title: "Name", dataIndex: "name" },
            { title: "Qty", dataIndex: "quantity" },
            { title: "UOM", dataIndex: "uom" },
          ]}
        />
      </Card>

      <Card title="Invited Vendors" style={{ borderRadius: 12 }}>
        <Table
          rowKey={(row) => row.vendorId ?? row.vendor?.id}
          size="small"
          pagination={false}
          dataSource={rfq.invitedVendors ?? []}
          columns={[
            {
              title: "Vendor",
              render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
            },
            {
              title: "Category",
              render: (_, row) => row.vendor?.supplyCategory ?? "—",
            },
            {
              title: "Email",
              render: (_, row) => row.vendor?.primaryEmail ?? "—",
            },
          ]}
        />
      </Card>
    </Space>
  ) : null;

  const quotationsUnsealed = rfq ? quotesUnsealedForBuyer(rfq) : true;

  const documentSections = useMemo(() => {
    if (!rfq) return [];
    return buildRfqDocumentSections(rfq, { quotationsUnsealed });
  }, [rfq, quotationsUnsealed]);

  const documentsTab = (
    <DocumentList
      sections={documentSections}
      showVendorColumn
      emptyDescription="No RFQ or vendor documents uploaded yet"
    />
  );

  const quotationsTab = (
    <Card style={{ borderRadius: 12 }}>
      {!quotationsUnsealed && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Sealed bids"
          description="Quote amounts are hidden until the RFQ is closed. You will see all submissions simultaneously after the deadline."
        />
      )}
      <Table
        rowKey="id"
        size="small"
        dataSource={rfq?.quotations ?? []}
        locale={{ emptyText: <EmptyState description="No quotations yet" /> }}
        expandable={{
          expandedRowRender: (quote) => {
            const vendorReqs = (rfq?.documentRequirements ?? []).filter(
              (r) => r.audience === "VENDOR_SUBMISSION",
            );
            const activeDocs = (quote.documents ?? []).filter(
              (d) => !d.replacedById,
            );
            const showCommercial =
              !rfq?.requireTechnicalBid || quotationsUnsealed;

            return (
              <Space direction="vertical" size={16} style={{ width: "100%" }}>
                {showCommercial && (
                  <Descriptions size="small" column={{ xs: 1, sm: 2, md: 3 }}>
                    <Descriptions.Item label="Delivery lead">
                      {quote.deliveryLeadDays != null
                        ? `${quote.deliveryLeadDays} days`
                        : "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Payment terms">
                      {quote.paymentTerms || "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Quote valid until">
                      {quote.quoteValidUntil
                        ? formatDate(quote.quoteValidUntil)
                        : "—"}
                    </Descriptions.Item>
                    <Descriptions.Item label="Min line warranty">
                      {formatWarrantyMonths(minLineWarrantyMonths(quote))}
                    </Descriptions.Item>
                  </Descriptions>
                )}

                {showCommercial && (
                  <Table
                    rowKey="id"
                    size="small"
                    pagination={false}
                    dataSource={quote.lines ?? []}
                    columns={[
                      {
                        title: "Item",
                        render: (_, row) =>
                          row.rfqLineItem?.name ?? row.rfqLineItemId,
                      },
                      {
                        title: "Unit price",
                        render: (_, row) =>
                          quotationsUnsealed
                            ? formatCurrency(row.unitPrice, rfq?.currency ?? "INR")
                            : "Sealed",
                      },
                      {
                        title: "Warranty",
                        render: (_, row) =>
                          showCommercial
                            ? formatWarrantyMonths(row.warrantyMonths)
                            : "Sealed",
                      },
                      {
                        title: "Brand offered",
                        render: (_, row) => row.brandOffered || "—",
                      },
                    ]}
                  />
                )}

                <div>
                  <Text strong style={{ display: "block", marginBottom: 8 }}>
                    Submission documents
                  </Text>
                  {vendorReqs.length ? (
                    <Space direction="vertical" size={6} style={{ width: "100%" }}>
                      {vendorReqs.map((req) => {
                        const doc = activeDocs.find(
                          (d) => d.documentType === req.documentType,
                        );
                        const href = doc?.fileUrl
                          ? resolveUploadUrl(doc.fileUrl)
                          : null;
                        return (
                          <Flex key={req.documentType} justify="space-between" gap={12}>
                            <Text>
                              {req.documentType}
                              {req.isRequired ? " *" : ""}
                            </Text>
                            {doc && href ? (
                              <a href={href} target="_blank" rel="noreferrer">
                                {doc.displayName}
                              </a>
                            ) : (
                              <Text type="secondary">Missing</Text>
                            )}
                          </Flex>
                        );
                      })}
                    </Space>
                  ) : (
                    <Space direction="vertical" size={6}>
                      {activeDocs.map((doc) => {
                        const href = resolveUploadUrl(doc.fileUrl);
                        return href ? (
                          <a key={doc.id} href={href} target="_blank" rel="noreferrer">
                            {doc.documentType}: {doc.displayName}
                          </a>
                        ) : null;
                      })}
                      {!activeDocs.length && (
                        <Text type="secondary">No documents uploaded.</Text>
                      )}
                    </Space>
                  )}
                </div>
              </Space>
            );
          },
        }}
        columns={[
          { title: "Code", dataIndex: "quotationCode" },
          {
            title: "Vendor",
            render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
          },
          {
            title: "Amount",
            render: (_, row) =>
              quotationsUnsealed
                ? formatCurrency(row.grandTotal, rfq?.currency ?? "INR")
                : "Sealed",
          },
          { title: "Status", dataIndex: "status" },
          { title: "Version", dataIndex: "version" },
        ]}
      />
    </Card>
  );

  const clarificationsTab = (
    <Card style={{ borderRadius: 12 }}>
      <Table
        rowKey="id"
        size="small"
        dataSource={rfq?.clarifications ?? []}
        locale={{
          emptyText: <EmptyState description="No clarifications yet" />,
        }}
        columns={[
          {
            title: "Vendor",
            render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
          },
          { title: "Question", dataIndex: "questionText" },
          { title: "Answer", dataIndex: "answerText", render: (v) => v || "—" },
          { title: "Status", dataIndex: "status" },
          {
            title: "Action",
            render: (_, row) =>
              row.status === "PENDING" ? (
                <Button size="small" onClick={() => setAnswerOpen(row)}>
                  Answer
                </Button>
              ) : null,
          },
        ]}
      />
    </Card>
  );

  const purchaseOrdersTab = (
    <Card style={{ borderRadius: 12 }}>
      <Table
        rowKey="id"
        size="small"
        dataSource={rfq?.purchaseOrders ?? []}
        locale={{ emptyText: <EmptyState description="No purchase orders" /> }}
        columns={[
          { title: "PO Code", dataIndex: "poCode" },
          {
            title: "Vendor",
            render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
          },
          {
            title: "Amount",
            render: (_, row) =>
              formatCurrency(row.netPayableAmount, rfq?.currency ?? "INR"),
          },
          { title: "Status", dataIndex: "status" },
          {
            title: "Created",
            dataIndex: "createdAt",
            render: (v) => formatDateTime(v),
          },
          {
            title: "Action",
            render: (_, row) =>
              canManageLifecycle && row.status === "DRAFT" ? (
                <Button
                  size="small"
                  loading={issuingPo}
                  onClick={() =>
                    runAction("Issue PO", () => issuePo(row.id).unwrap())
                  }
                >
                  Issue
                </Button>
              ) : null,
          },
        ]}
      />
    </Card>
  );

  const auditTab = (
    <Card style={{ borderRadius: 12 }} loading={auditLoading}>
      <Table
        rowKey="id"
        size="small"
        dataSource={auditData?.data ?? []}
        locale={{ emptyText: <EmptyState description="No audit events" /> }}
        columns={[
          {
            title: "When",
            dataIndex: "occurredAt",
            render: (v) => formatDateTime(v),
          },
          { title: "Action", dataIndex: "action" },
          { title: "Description", dataIndex: "description" },
          {
            title: "By",
            render: (_, row) => row.performedBy?.name ?? row.performedByUserId,
          },
        ]}
      />
    </Card>
  );

  const timelineTab = (
    <Card style={{ borderRadius: 12 }}>
      <Table
        rowKey="id"
        size="small"
        dataSource={rfq?.activityFeed ?? []}
        locale={{ emptyText: <EmptyState description="No timeline events" /> }}
        columns={[
          {
            title: "When",
            dataIndex: "occurredAt",
            render: (v) => formatDateTime(v),
          },
          { title: "Event", dataIndex: "eventLabel" },
          { title: "Detail", dataIndex: "eventDetail", render: (v) => v || "—" },
          { title: "By", dataIndex: "actorName" },
        ]}
      />
    </Card>
  );

  const evaluationTab = (
    <EvaluationResults
      rfqId={id}
      rfq={rfq}
      canManage={canManageLifecycle}
      canAdmin={canAdminRfqActions}
      quotationsUnsealed={quotationsUnsealed}
      onAwardL1={(topRanked) => {
        awardForm.setFieldsValue({ vendorId: topRanked.vendorId });
        setAwardOpen(true);
      }}
      onAwardOther={() => setAwardOpen(true)}
    />
  );

  const negotiationsTab = (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {rfq?.status === "EVALUATION" && (
        <Flex justify="space-between" wrap="wrap" gap={12}>
          <Alert
            type="info"
            showIcon
            title="Per-vendor negotiation"
            description="Each thread is private. When you accept terms, rankings are recalculated from latest quotes. Use Evaluation Results tab to award."
            style={{ flex: 1 }}
          />
          <Button type="primary" onClick={() => setNegotiationOpen(true)}>
            Open negotiation
          </Button>
        </Flex>
      )}
      <NegotiationThreads
        threads={negotiationThreads.map((thread) => ({
          ...thread,
          rfqId: thread.rfqId ?? id,
          rfqTitle: rfq?.title,
          rfqCode: rfq?.rfqCode,
          vendorRank: vendorRankMap[thread.vendorId] ?? null,
        }))}
        role="buyer"
        sending={sendingNegotiation}
        closing={closingNegotiation}
        onSendMessage={async (payload) => {
          try {
            await sendNegotiationMessage(payload).unwrap();
            refetchNegotiations();
            refetch();
          } catch (err) {
            notify("error", {
              message: "Failed to send message",
              description: Helpers.errorHandler(err?.data ?? err),
            });
          }
        }}
        onCloseThread={async (payload) => {
          try {
            await closeNegotiation(payload).unwrap();
            notify("success", {
              message:
                payload.outcome === "ACCEPTED"
                  ? "Terms accepted — rankings recalculated"
                  : `Thread marked as ${payload.outcome.toLowerCase()}`,
            });
            refetchNegotiations();
            refetchRankings();
            refetch();
          } catch (err) {
            notify("error", {
              message: "Failed to resolve thread",
              description: Helpers.errorHandler(err?.data ?? err),
            });
          }
        }}
        emptyDescription="Negotiate with ranked vendors from the ranking tab or open a new thread"
      />
    </Space>
  );

  return (
    <AppLayout>
      <PageShell
        title={rfq?.title ?? "Bid Detail"}
        subtitle={rfq ? `${rfq.rfqCode} · ${rfq.category}` : "Loading..."}
        backPath={BUYER_ROUTES.allBids}
      >
        {isLoading ? (
          <Flex justify="center" style={{ padding: 64 }}>
            <Spin size="large" />
          </Flex>
        ) : error ? (
          <EmptyState
            description="Failed to load RFQ"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <>
            <Flex
              justify="space-between"
              align="center"
              wrap="wrap"
              gap={12}
              style={{ marginBottom: 16 }}
            >
              {rfq && <StatusBadge status={rfq.status} />}
              {lifecycleActions}
            </Flex>

            {rfq && (
              <Card style={{ borderRadius: 12, marginBottom: 16 }}>
                <RfqLifecycleSteps status={rfq.status} />
              </Card>
            )}

            <Tabs
              activeKey={activeTab}
              onChange={handleTabChange}
              items={[
                { key: "overview", label: "Overview", children: overviewTab },
                {
                  key: "quotations",
                  label: "Quotations",
                  children: quotationsTab,
                },
                {
                  key: "clarifications",
                  label: "Clarifications",
                  children: clarificationsTab,
                },
                {
                  key: "documents",
                  label: "Documents",
                  children: documentsTab,
                },
                ...(showNegotiations
                  ? [
                      {
                        key: "evaluation",
                        label: "Evaluation Results",
                        children: evaluationTab,
                      },
                      {
                        key: "negotiations",
                        label: "Negotiations",
                        children: negotiationsTab,
                      },
                    ]
                  : showEvaluationTools
                    ? [
                        {
                          key: "evaluation",
                          label: "Evaluation Results",
                          children: evaluationTab,
                        },
                      ]
                    : []),
                {
                  key: "purchaseOrders",
                  label: "Purchase Orders",
                  children: purchaseOrdersTab,
                },
                {
                  key: "timeline",
                  label: "Timeline",
                  children: timelineTab,
                },
                {
                  key: "audit",
                  label: "Audit Trail",
                  children: auditTab,
                },
              ]}
            />
          </>
        )}

        <Modal
          title="Award RFQ"
          open={awardOpen}
          onCancel={() => setAwardOpen(false)}
          onOk={() => awardForm.submit()}
          confirmLoading={awarding}
        >
          {l1Ranking && (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title="Recommended winner"
              description={`${l1Ranking.rankLabel} — ${l1Ranking.vendorName} (${formatCurrency(l1Ranking.quotedAmount, rfq?.currency ?? "INR")})`}
            />
          )}
          <Form
            form={awardForm}
            layout="vertical"
            onFinish={async (values) => {
              const ok = await runAction("Award", () =>
                awardRfq({ id, ...values }).unwrap(),
              );
              if (ok) {
                setAwardOpen(false);
                awardForm.resetFields();
              }
            }}
          >
            <Form.Item
              name="vendorId"
              label="Winning vendor"
              rules={[{ required: true, message: "Select a vendor" }]}
            >
              <Select
                options={
                  rankedVendorOptions.length
                    ? rankedVendorOptions
                    : vendorOptions
                }
                placeholder="Select vendor"
              />
            </Form.Item>
            <Form.Item
              name="awardNotes"
              label="Award notes"
              dependencies={["vendorId"]}
              rules={[
                ({ getFieldValue }) => ({
                  validator(_, value) {
                    const vendorId = getFieldValue("vendorId");
                    if (
                      l1Ranking?.vendorId &&
                      vendorId &&
                      vendorId !== l1Ranking.vendorId &&
                      !value?.trim()
                    ) {
                      return Promise.reject(
                        new Error(
                          "Notes required when awarding a vendor other than L1",
                        ),
                      );
                    }
                    return Promise.resolve();
                  },
                }),
              ]}
            >
              <TextArea
                rows={3}
                placeholder="Required if not awarding L1 (lowest bid)"
              />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Cancel RFQ"
          open={cancelOpen}
          onCancel={() => setCancelOpen(false)}
          onOk={() => cancelForm.submit()}
          confirmLoading={cancelling}
        >
          <Alert
            type="warning"
            showIcon
            title="This action cannot be undone."
            style={{ marginBottom: 16 }}
          />
          <Form
            form={cancelForm}
            layout="vertical"
            onFinish={async (values) => {
              const ok = await runAction("Cancel", () =>
                cancelRfq({ id, ...values }).unwrap(),
              );
              if (ok) {
                setCancelOpen(false);
                cancelForm.resetFields();
              }
            }}
          >
            <Form.Item name="reason" label="Reason">
              <TextArea rows={3} />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Answer Clarification"
          open={Boolean(answerOpen)}
          onCancel={() => setAnswerOpen(null)}
          onOk={() => answerForm.submit()}
          confirmLoading={answering}
        >
          <Form
            form={answerForm}
            layout="vertical"
            onFinish={async (values) => {
              const ok = await runAction("Answer", () =>
                answerClarification({
                  rfqId: id,
                  id: answerOpen.id,
                  ...values,
                }).unwrap(),
              );
              if (ok) {
                setAnswerOpen(null);
                answerForm.resetFields();
              }
            }}
          >
            <Form.Item label="Question">
              <Text>{answerOpen?.questionText}</Text>
            </Form.Item>
            <Form.Item
              name="answerText"
              label="Answer"
              rules={[{ required: true, message: "Answer is required" }]}
            >
              <TextArea rows={4} />
            </Form.Item>
            <Form.Item
              name="isVisibleToAllVendors"
              valuePropName="checked"
              initialValue={false}
            >
              <Checkbox>Broadcast answer to all invited vendors</Checkbox>
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Reopen Bidding"
          open={reopenOpen}
          onCancel={() => setReopenOpen(false)}
          onOk={() => reopenForm.submit()}
          confirmLoading={reopening}
        >
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="New bidding round"
            description="Starts a new bid round. Vendors must submit fresh quotations; prior rounds are read-only."
          />
          <Form
            form={reopenForm}
            layout="vertical"
            initialValues={{ durationValue: 3, durationUnit: "DAYS" }}
            onFinish={async (values) => {
              const ok = await runAction("Reopen bidding", () =>
                reopenBidding({ id, ...values }).unwrap(),
              );
              if (ok) {
                setReopenOpen(false);
                reopenForm.resetFields();
                refetchNegotiations();
              }
            }}
          >
            <Form.Item
              name="reason"
              label="Reason"
              rules={[{ required: true, message: "Reason is required" }]}
            >
              <TextArea rows={3} placeholder="Why is a new bidding round needed?" />
            </Form.Item>
            <Form.Item
              name="durationValue"
              label="Duration"
              rules={[{ required: true, message: "Duration is required" }]}
            >
              <InputNumber min={1} style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item
              name="durationUnit"
              label="Unit"
              rules={[{ required: true, message: "Select a unit" }]}
            >
              <Select
                options={[
                  { value: "HOURS", label: "Hours" },
                  { value: "DAYS", label: "Days" },
                ]}
              />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Reopen RFQ (Re-Evaluation)"
          open={reopenRfqOpen}
          onCancel={() => setReopenRfqOpen(false)}
          onOk={() => reopenRfqForm.submit()}
          confirmLoading={reopeningRfq}
        >
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            title="Re-evaluation only"
            description="Clears the award and recalculates rankings using existing submissions. No new quotations or bidding round."
          />
          <Form
            form={reopenRfqForm}
            layout="vertical"
            onFinish={async (values) => {
              const ok = await runAction("Reopen RFQ", () =>
                reopenRfqForReevaluation({ id, ...values }).unwrap(),
              );
              if (ok) {
                setReopenRfqOpen(false);
                reopenRfqForm.resetFields();
                refetch();
              }
            }}
          >
            <Form.Item
              name="reason"
              label="Reason"
              rules={[{ required: true, message: "Reason is required" }]}
            >
              <TextArea rows={4} placeholder="Wrong score, wrong vendor, compliance issue…" />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Open Negotiation"
          open={negotiationOpen}
          onCancel={() => setNegotiationOpen(false)}
          onOk={() => negotiationForm.submit()}
          confirmLoading={openingNegotiation}
        >
          <Form
            form={negotiationForm}
            layout="vertical"
            initialValues={{ roundNumber: 1 }}
            onFinish={async (values) => {
              const roundNumber =
                values.roundNumber ??
                nextRoundNumber(negotiationThreads, values.vendorId);
              const ok = await runAction("Open negotiation", () =>
                openNegotiation({
                  rfqId: id,
                  ...values,
                  roundNumber,
                }).unwrap(),
              );
              if (ok) {
                setNegotiationOpen(false);
                negotiationForm.resetFields();
                refetchNegotiations();
              }
            }}
          >
            <Form.Item
              name="vendorId"
              label="Vendor"
              rules={[{ required: true, message: "Select a vendor" }]}
            >
              <Select
                options={
                  rankedVendorOptions.length
                    ? rankedVendorOptions
                    : vendorOptions
                }
                placeholder="Select vendor"
                onChange={(vendorId) => {
                  negotiationForm.setFieldValue(
                    "roundNumber",
                    nextRoundNumber(negotiationThreads, vendorId),
                  );
                }}
              />
            </Form.Item>
            {rfq?.isMultiRoundNegotiation && (
              <Form.Item
                name="roundNumber"
                label="Round number"
                rules={[{ required: true, message: "Round is required" }]}
              >
                <InputNumber min={1} max={rfq.negotiationMaxRounds ?? 10} />
              </Form.Item>
            )}
            <Form.Item name="openingMessage" label="Opening message">
              <TextArea rows={3} />
            </Form.Item>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

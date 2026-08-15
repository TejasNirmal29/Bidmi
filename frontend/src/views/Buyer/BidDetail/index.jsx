import React, { useEffect, useMemo, useState } from "react";
import dayjs from "dayjs";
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
  Tabs,
  Tag,
  Typography,
  DatePicker,
} from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import { RfqCountdowns } from "@components/common/DeadlineCountdown";
import AppTable from "@components/common/AppTable";
import RfqLifecycleSteps from "@components/Buyer/RfqLifecycleSteps";
import BidRoundHistory from "@components/Buyer/BidRoundHistory";
import RoundComparison from "@components/Buyer/RoundComparison";
import EvaluationResults from "@components/Buyer/EvaluationResults";
import NegotiationThreads from "@components/common/NegotiationThreads";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useAnswerClarificationMutation,
  useAwardRfqMutation,
  useCancelRfqMutation,
  useDeleteRfqMutation,
  useDeleteRfqAttachmentMutation,
  useEvaluateRfqMutation,
  useGeneratePurchaseOrderMutation,
  useGetBidRankingsQuery,
  useGetRfqQuery,
  useCancelPurchaseOrderMutation,
  useMarkPurchaseOrderDeliveredMutation,
  useCloseNegotiationMutation,
  useListNegotiationsQuery,
  useListBidRoundsQuery,
  useCompareBidRoundsQuery,
  useListRfqAuditLogsQuery,
  useOpenNegotiationMutation,
  useRequestPriceRevisionMutation,
  useOpenRfqMutation,
  usePublishRfqMutation,
  useReopenBiddingMutation,
  useReopenRfqForReevaluationMutation,
  useCompleteRfqMutation,
  useSendNegotiationMessageMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useExcelExport from "@hooks/useExcelExport";
import { downloadRfqDetailExport } from "@utils/downloadExport";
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
import useEntityRoom from "@hooks/useEntityRoom";
import Helpers from "@helpers/common";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  filterQuotationsByRound,
  getCurrentRound,
  showEvaluationTab,
  showNegotiationsTab,
  canAwardRfq,
  canReopenBidding,
  canDeleteRfq,
  canCloseAndEvaluate,
  canMarkRfqCompleted,
  getBidFlowGuidance,
} from "@utils/rfq/lifecycle";
import { canEditDraftRfq } from "@utils/auth/roles";

const { TextArea } = Input;
const { Text } = Typography;

export default function BidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const notify = useNotifier();
  const { skipQuery, canManageLifecycle, canAdminRfqActions, user } =
    useBuyerAuth();
  const { exporting: exportingRfq, runExport: runRfqExport } = useExcelExport(
    () => downloadRfqDetailExport(id),
    {
      successMessage: "Bid export downloaded",
      successDescription:
        "Excel workbook includes overview, pricing, rankings, negotiations, and audit data.",
    },
  );
  useEntityRoom(id, !skipQuery && Boolean(id));
  const [awardOpen, setAwardOpen] = useState(false);
  const [awardMode, setAwardMode] = useState("l1");
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopenRfqOpen, setReopenRfqOpen] = useState(false);
  const [negotiationOpen, setNegotiationOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(null);
  const [priceRevisionOpen, setPriceRevisionOpen] = useState(false);
  const [quoteRoundFilter, setQuoteRoundFilter] = useState(null);
  const [rankingRows, setRankingRows] = useState([]);
  const [awardForm] = Form.useForm();
  const [cancelForm] = Form.useForm();
  const [reopenForm] = Form.useForm();
  const [reopenRfqForm] = Form.useForm();
  const [negotiationForm] = Form.useForm();
  const [answerForm] = Form.useForm();
  const [priceRevisionForm] = Form.useForm();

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
  const [awardRfq, { isLoading: awarding }] = useAwardRfqMutation();
  const [cancelRfq, { isLoading: cancelling }] = useCancelRfqMutation();
  const [deleteRfq, { isLoading: deleting }] = useDeleteRfqMutation();
  const [deleteRfqAttachment] = useDeleteRfqAttachmentMutation();
  const [generatePo, { isLoading: generatingPo }] =
    useGeneratePurchaseOrderMutation();
  const [cancelPo, { isLoading: cancellingPo }] = useCancelPurchaseOrderMutation();
  const [markPoDelivered, { isLoading: markingDelivered }] =
    useMarkPurchaseOrderDeliveredMutation();
  const [answerClarification, { isLoading: answering }] =
    useAnswerClarificationMutation();
  const [reopenBidding, { isLoading: reopening }] = useReopenBiddingMutation();
  const [reopenRfqForReevaluation, { isLoading: reopeningRfq }] =
    useReopenRfqForReevaluationMutation();
  const [completeRfq, { isLoading: completing }] = useCompleteRfqMutation();
  const [openNegotiation, { isLoading: openingNegotiation }] =
    useOpenNegotiationMutation();
  const [sendNegotiationMessage, { isLoading: sendingNegotiation }] =
    useSendNegotiationMessageMutation();
  const [closeNegotiation, { isLoading: closingNegotiation }] =
    useCloseNegotiationMutation();
  const [requestPriceRevision, { isLoading: requestingRevision }] =
    useRequestPriceRevisionMutation();

  const showEvaluationTools = showEvaluationTab(rfq?.status);
  const showNegotiations = showNegotiationsTab(rfq?.status);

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

  const needsBidRounds =
    activeTab === "quotations" ||
    activeTab === "evaluation" ||
    activeTab === "overview";

  const { data: bidRounds = [], isLoading: bidRoundsLoading } =
    useListBidRoundsQuery(id, {
      skip: skipQuery || !id || !needsBidRounds,
    });

  const { data: roundComparison, isLoading: roundCompareLoading } =
    useCompareBidRoundsQuery(id, {
      skip:
        skipQuery ||
        !id ||
        !needsBidRounds ||
        (bidRounds?.length ?? 0) < 2,
    });

  useEffect(() => {
    if (rfq?.currentBidRound != null) {
      setQuoteRoundFilter(rfq.currentBidRound);
    }
  }, [rfq?.currentBidRound]);

  const filteredQuotations = useMemo(() => {
    const round = quoteRoundFilter ?? getCurrentRound(rfq);
    return filterQuotationsByRound(rfq?.quotations ?? [], round);
  }, [rfq?.quotations, quoteRoundFilter, rfq?.currentBidRound]);

  const hasActivePurchaseOrder = (rfq?.purchaseOrders ?? []).some(
    (po) => po.status && !["CANCELLED", "SUPERSEDED"].includes(po.status),
  );
  const openPurchaseOrder = (rfq?.purchaseOrders ?? []).find(
    (po) => po.status && !["CANCELLED", "SUPERSEDED"].includes(po.status),
  );
  const draftPurchaseOrder = (rfq?.purchaseOrders ?? []).find((po) =>
    ["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(po.status),
  );
  const canAwardVendor = canAdminRfqActions && canAwardRfq(rfq?.status);
  const canReopenBiddingRound =
    canAdminRfqActions && canReopenBidding(rfq?.status);
  const canDeleteThisRfq =
    canAdminRfqActions && canDeleteRfq(rfq?.status);
  const canEditThisDraft = canEditDraftRfq(user, rfq);
  const canGeneratePo =
    canAdminRfqActions &&
    ["AWARDED", "CONTRACTING"].includes(rfq?.status) &&
    !hasActivePurchaseOrder &&
    Boolean(rfq?.awardedVendorId);
  const canIssuePo = canAdminRfqActions && Boolean(draftPurchaseOrder);
  const canCreateAndSendPos = canGeneratePo || canIssuePo;
  const hasIssuedPo = (rfq?.purchaseOrders ?? []).some((po) =>
    ["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status),
  );

  const roundFilterOptions = useMemo(() => {
    const rounds = new Set([
      ...(bidRounds ?? []).map((r) => r.roundNumber),
      getCurrentRound(rfq),
    ]);
    return [...rounds]
      .sort((a, b) => a - b)
      .map((n) => ({ value: n, label: `Round ${n}` }));
  }, [bidRounds, rfq?.currentBidRound]);

  const { data: rankingsData, refetch: refetchRankings } = useGetBidRankingsQuery(
    id,
    {
      skip:
        skipQuery ||
        !id ||
        (!showEvaluationTools &&
          activeTab !== "evaluation" &&
          !["AWARD_RECOMMENDATION", "FINAL_EVALUATION", "NEGOTIATION"].includes(
            rfq?.status,
          )),
    },
  );

  const { data: negotiationsData, refetch: refetchNegotiations } =
    useListNegotiationsQuery(id, {
      skip: skipQuery || !id || activeTab !== "negotiations",
    });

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

  const vendorOptions = useMemo(
    () =>
      rfq?.invitedVendors?.map((entry) => ({
        value: entry.vendorId ?? entry.vendor?.id,
        label: entry.vendor?.tradingName ?? entry.vendorId,
      })) ?? [],
    [rfq?.invitedVendors],
  );

  const otherVendorOptions = useMemo(
    () =>
      rankedVendorOptions.filter(
        (option) => option.value !== l1Ranking?.vendorId,
      ),
    [rankedVendorOptions, l1Ranking?.vendorId],
  );

  const openAwardL1 = (vendorId = l1Ranking?.vendorId) => {
    if (!vendorId) {
      notify("warning", {
        message: "No L1 vendor yet",
        description: "Rank quotations before awarding L1.",
      });
      return;
    }
    awardForm.setFieldsValue({ vendorId, awardNotes: "" });
    setAwardMode("l1");
    setAwardOpen(true);
  };

  const openAwardOther = () => {
    awardForm.resetFields();
    setAwardMode("other");
    setAwardOpen(true);
  };

  const { data: auditData, isLoading: auditLoading } = useListRfqAuditLogsQuery(
    { rfqId: id },
    { skip: skipQuery || !id || activeTab !== "audit" },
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

  const workflowGuidance = useMemo(() => {
    if (!rfq || !canAdminRfqActions) return null;
    return getBidFlowGuidance({
      rfq,
      canAwardVendor,
      canCreateAndSendPos,
      draftPurchaseOrder,
      hasIssuedPo,
      l1VendorName: l1Ranking?.vendorName,
    });
  }, [
    rfq,
    canAdminRfqActions,
    canAwardVendor,
    canCreateAndSendPos,
    draftPurchaseOrder,
    hasIssuedPo,
    l1Ranking?.vendorName,
  ]);

  const handleCreateAndSendPos = async () => {
    if (openPurchaseOrder) {
      navigate(BUYER_ROUTES.viewPurchaseOrder(openPurchaseOrder.id));
      return;
    }

    if (!["AWARDED", "CONTRACTING"].includes(rfq?.status)) {
      notify("warning", {
        message: "Award required before PO",
        description:
          "Create PO is only available after a vendor is awarded. Use Award L1 first.",
      });
      return;
    }
    if (!rfq?.awardedVendorId) {
      notify("warning", {
        message: "No awarded vendor",
        description: "Award a vendor before creating a purchase order.",
      });
      return;
    }
    if (hasActivePurchaseOrder) {
      const existing = (rfq?.purchaseOrders ?? []).find(
        (po) => po.status && po.status !== "CANCELLED",
      );
      if (existing?.id) {
        navigate(BUYER_ROUTES.viewPurchaseOrder(existing.id));
        return;
      }
      notify("info", {
        message: "Purchase order already exists",
        description: "Open Purchase Orders to review the existing PO.",
      });
      return;
    }

    try {
      const created = await generatePo({ rfqId: id }).unwrap();
      notify("success", {
        message: "Purchase order drafted",
        description:
          "The vendor was not notified. Review Terms of Purchase on the draft, then submit for approval before sending.",
      });
      if (created?.id) {
        navigate(BUYER_ROUTES.viewPurchaseOrder(created.id));
      } else {
        refetch();
      }
    } catch (err) {
      notify("error", {
        message: "Create PO failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const lifecycleActions =
    canManageLifecycle || canAdminRfqActions ? (
    <Space wrap size={[8, 8]}>
      {canEditThisDraft && (
        <Button
          onClick={() => navigate(BUYER_ROUTES.editBid(id))}
        >
          Edit
        </Button>
      )}
      {canManageLifecycle && rfq?.status === "DRAFT" && (
        <Button
          type="primary"
          loading={publishing}
          onClick={() => runAction("Publish", () => publishRfq(id).unwrap())}
        >
          Publish
        </Button>
      )}
      {canManageLifecycle && rfq?.status === "PUBLISHED" && (
        <Button
          type="primary"
          loading={opening}
          onClick={() => runAction("Open bidding", () => openRfq(id).unwrap())}
        >
          Open Bidding
        </Button>
      )}
      {canManageLifecycle && canCloseAndEvaluate(rfq?.status) && (
        <Button
          type="primary"
          loading={evaluating}
          onClick={() =>
            runAction("Close & Evaluate", () => evaluateRfq(id).unwrap())
          }
        >
          Close & Evaluate
        </Button>
      )}

      {canAwardVendor && (
        <>
          {l1Ranking?.vendorId ? (
            <Button type="primary" onClick={() => openAwardL1()}>
              Award L1
            </Button>
          ) : null}
          {otherVendorOptions.length > 0 ? (
            <Button onClick={openAwardOther}>Award another vendor</Button>
          ) : null}
        </>
      )}

      {canReopenBiddingRound && (
        <Button onClick={() => setReopenOpen(true)}>Reopen Bidding</Button>
      )}

      {(canGeneratePo || canIssuePo) && (
        <Button
          type="primary"
          loading={generatingPo}
          onClick={handleCreateAndSendPos}
        >
          {draftPurchaseOrder || openPurchaseOrder ? "Open PO" : "Create PO"}
        </Button>
      )}

      {["AWARDED", "CONTRACTING"].includes(rfq?.status) && canAdminRfqActions && (
        <>
          {canMarkRfqCompleted(rfq?.status, hasIssuedPo) && (
            <Button
              loading={completing}
              onClick={async () => {
                const ok = await confirmDeleteSoft({
                  title: "Mark this RFQ completed?",
                  content:
                    "This closes the RFQ. You cannot reopen it after completion.",
                  okText: "Mark completed",
                });
                if (!ok) return;
                runAction("Complete RFQ", () => completeRfq(id).unwrap());
              }}
            >
              Mark Completed
            </Button>
          )}
          <Button onClick={() => setReopenRfqOpen(true)}>Reopen RFQ</Button>
        </>
      )}

      {!["CLOSED", "CANCELLED", "AWARDED", "CONTRACTING", "COMPLETED"].includes(
        rfq?.status,
      ) &&
        canAdminRfqActions && (
          <Button danger onClick={() => setCancelOpen(true)}>
            Cancel RFQ
          </Button>
        )}

      {canDeleteThisRfq && (
        <Button
          danger
          type="primary"
          loading={deleting}
          onClick={async () => {
            const ok = await confirmDeleteSoft({
              title: "Delete this RFQ?",
              content: `${rfq.rfqCode} will be permanently deleted. This cannot be undone.`,
              okText: "Delete",
            });
            if (!ok) return;
            try {
              await deleteRfq(id).unwrap();
              notify("success", { message: "RFQ deleted" });
              navigate(BUYER_ROUTES.allBids);
            } catch (err) {
              notify("error", {
                message: "Delete failed",
                description: Helpers.errorHandler(err?.data ?? err),
              });
            }
          }}
        >
          Delete RFQ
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
          <Descriptions.Item label="RFQ Budget">
            {rfq.budgetAmount == null
              ? "Not set"
              : formatCurrency(rfq.budgetAmount, rfq.currency ?? "INR")}
          </Descriptions.Item>
          <Descriptions.Item label="Deadline">
            {formatDateTime(rfq.submissionDeadline)}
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
          <Descriptions.Item label="Bid round">
            Round {getCurrentRound(rfq)}
            {(bidRounds?.length ?? 0) > 1
              ? ` of ${bidRounds.length}`
              : ""}
          </Descriptions.Item>
          <Descriptions.Item label="Score weights">
            {rfq.technicalScoreWeight ?? 40}% technical ·{" "}
            {rfq.commercialScoreWeight ?? 60}% commercial
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <BidRoundHistory
        rfq={rfq}
        rounds={bidRounds}
        loading={bidRoundsLoading}
      />

      <RoundComparison
        data={roundComparison}
        loading={roundCompareLoading}
        currency={rfq?.currency ?? "INR"}
      />

      <Card title="Line Items" style={{ borderRadius: 12 }}>
        <AppTable
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={rfq.lineItems ?? []}
          columns={[
            { title: "Code", dataIndex: "lineCode", width: 110 },
            {
              title: "Item",
              render: (_, row) => (
                <>
                  <div>{row.name}</div>
                  {row.description ? (
                    <Text type="secondary">{row.description}</Text>
                  ) : null}
                </>
              ),
            },
            { title: "Qty", dataIndex: "quantity", width: 90 },
            { title: "UOM", dataIndex: "uom", width: 90 },
          ]}
        />
      </Card>

      <Card title="Invited Vendors" style={{ borderRadius: 12 }}>
        <AppTable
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
      canDeleteDocument={(doc) =>
        canEditDraftRfq(user, rfq) &&
        doc?.source === "RFQ" &&
        Boolean(doc?.id)
      }
      onDeleteDocument={async (doc) => {
        try {
          await deleteRfqAttachment({ rfqId: id, id: doc.id }).unwrap();
          notify("success", { message: "Attachment deleted" });
          refetch();
        } catch (err) {
          notify("error", {
            message: "Delete failed",
            description: Helpers.errorHandler(err?.data ?? err),
          });
        }
      }}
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
          description="Quote amounts are hidden until Close & Evaluate. You will see all submissions at once after bidding closes."
        />
      )}
      {roundFilterOptions.length > 1 ? (
        <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
          <Text type="secondary">Showing quotations for selected bid round</Text>
          <Select
            style={{ minWidth: 140 }}
            value={quoteRoundFilter ?? getCurrentRound(rfq)}
            options={roundFilterOptions}
            onChange={setQuoteRoundFilter}
          />
        </Flex>
      ) : null}
      <AppTable
        rowKey="id"
        size="small"
        dataSource={filteredQuotations}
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
                  <AppTable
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
            title: "Round",
            dataIndex: "bidRoundNumber",
            render: (v) => `R${v ?? 1}`,
          },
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
      <AppTable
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
            title: "Asked",
            dataIndex: "askedAt",
            render: (v) => (v ? formatDateTime(v) : "—"),
          },
          {
            title: "Action",
            render: (_, row) =>
              row.status === "PENDING" && canManageLifecycle ? (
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
      {canGeneratePo || canIssuePo ? (
        <Alert
          type="success"
          showIcon
          style={{ marginBottom: 16 }}
          title={openPurchaseOrder ? "Purchase order in progress" : "Ready to create the purchase order"}
          description={
            openPurchaseOrder
              ? `PO ${openPurchaseOrder.poCode} is ${String(openPurchaseOrder.status).replaceAll("_", " ").toLowerCase()}. Open it to edit, reject, or send. The vendor is notified only when you confirm Send to vendor.`
              : "The vendor has been awarded. Create a draft purchase order from their quotation. Saving it will not notify the vendor."
          }
          action={
            <Button
              type="primary"
              loading={generatingPo}
              onClick={handleCreateAndSendPos}
            >
              {canIssuePo ? "Open PO" : "Create PO"}
            </Button>
          }
        />
      ) : null}
      <AppTable
        rowKey="id"
        size="small"
        dataSource={rfq?.purchaseOrders ?? []}
        locale={{
          emptyText: (
            <EmptyState
              description={
                rfq?.status === "AWARD_RECOMMENDATION" ||
                canAwardRfq(rfq?.status)
                  ? "Award a vendor first — purchase orders are created after formal award."
                  : "No purchase orders yet"
              }
            />
          ),
        }}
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
            render: (_, row) => (
              <Space size={4}>
                <Button
                  size="small"
                  onClick={() => navigate(BUYER_ROUTES.viewPurchaseOrder(row.id))}
                >
                  View
                </Button>
                {canAdminRfqActions &&
                ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ISSUED"].includes(
                  row.status,
                ) ? (
                  <Button
                    size="small"
                    danger
                    loading={cancellingPo}
                    onClick={async () => {
                      const ok = await confirmDeleteSoft({
                        title: "Cancel this purchase order?",
                        content: `${row.poCode} will be cancelled. This cannot be undone.`,
                        okText: "Cancel PO",
                      });
                      if (!ok) return;
                      await runAction("Cancel PO", () =>
                        cancelPo(row.id).unwrap(),
                      );
                    }}
                  >
                    Cancel
                  </Button>
                ) : null}
                {canManageLifecycle && row.status === "ACKNOWLEDGED" ? (
                  <Button
                    size="small"
                    loading={markingDelivered}
                    onClick={() =>
                      runAction("Mark delivered", () =>
                        markPoDelivered({ id: row.id }).unwrap(),
                      )
                    }
                  >
                    Mark delivered
                  </Button>
                ) : null}
              </Space>
            ),
          },
        ]}
      />
    </Card>
  );

  const auditTab = (
    <Card style={{ borderRadius: 12 }} loading={auditLoading}>
      <AppTable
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
      <AppTable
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
      onAwardL1={(topRanked) => openAwardL1(topRanked.vendorId)}
      onAwardOther={openAwardOther}
    />
  );

  const negotiationsTab = (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {showNegotiationsTab(rfq?.status) && (
        <Flex justify="space-between" wrap="wrap" gap={12}>
          <Alert
            type="info"
            showIcon
            title="Per-vendor negotiation"
            description="Each thread is private. When you accept terms, rankings are recalculated from latest quotes. Use Evaluation Results tab to award."
            style={{ flex: 1 }}
          />
          <Space wrap>
            {rfq?.status === "EVALUATION" && canManageLifecycle && (
              <Button onClick={() => setPriceRevisionOpen(true)}>
                Request price revision
              </Button>
            )}
            {showNegotiationsTab(rfq?.status) && canManageLifecycle && (
              <Button type="primary" onClick={() => setNegotiationOpen(true)}>
                Open negotiation
              </Button>
            )}
          </Space>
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
        breadcrumbs={[
          { label: "All Bids", path: BUYER_ROUTES.allBids },
          { label: rfq?.rfqCode ?? "Detail" },
        ]}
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
            {rfq ? <RfqCountdowns rfq={rfq} variant="banner" /> : null}
            <Flex
              justify="space-between"
              align="center"
              wrap="wrap"
              gap={12}
              style={{ marginBottom: 16 }}
            >
              {rfq && <StatusBadge status={rfq.status} />}
              <Space wrap>
                {rfq && canManageLifecycle && (
                  <Button
                    icon={<DownloadOutlined />}
                    loading={exportingRfq}
                    onClick={() => runRfqExport()}
                  >
                    Export Excel
                  </Button>
                )}
                {lifecycleActions}
              </Space>
            </Flex>

            {rfq && (
              <Card style={{ borderRadius: 12, marginBottom: 16 }}>
                <RfqLifecycleSteps status={rfq.status} />
              </Card>
            )}

            {workflowGuidance ? (
              <Alert
                type={workflowGuidance.type}
                showIcon
                style={{ marginBottom: 16 }}
                title={workflowGuidance.title}
                description={workflowGuidance.description}
              />
            ) : null}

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
          title={awardMode === "l1" ? "Award L1" : "Award another vendor"}
          open={awardOpen}
          onCancel={() => {
            setAwardOpen(false);
            awardForm.resetFields();
          }}
          onOk={() => awardForm.submit()}
          okText={awardMode === "l1" ? "Award L1" : "Award vendor"}
          confirmLoading={awarding}
        >
          {awardMode === "l1" ? (
            <Alert
              type="success"
              showIcon
              style={{ marginBottom: 16 }}
              title={l1Ranking?.vendorName ?? "L1 vendor"}
              description={`${l1Ranking?.rankLabel ?? "L1"} is the ranked winner${
                l1Ranking?.quotedAmount != null
                  ? ` at ${formatCurrency(l1Ranking.quotedAmount, rfq?.currency ?? "INR")}`
                  : ""
              }. Confirm to award this vendor.`}
            />
          ) : (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              title="Not awarding L1"
              description={
                l1Ranking?.vendorName
                  ? `${l1Ranking.vendorName} is ranked L1. Select a different vendor and explain why.`
                  : "Select the vendor to award and explain why they are not L1."
              }
            />
          )}
          <Form
            form={awardForm}
            layout="vertical"
            onFinish={async (values) => {
              const payload = {
                vendorId:
                  awardMode === "l1"
                    ? (l1Ranking?.vendorId ?? values.vendorId)
                    : values.vendorId,
                awardNotes: values.awardNotes,
              };
              const ok = await runAction("Award", () =>
                awardRfq({ id, ...payload }).unwrap(),
              );
              if (ok) {
                setAwardOpen(false);
                awardForm.resetFields();
              }
            }}
          >
            {awardMode === "l1" ? (
              <Form.Item name="vendorId" hidden>
                <Input />
              </Form.Item>
            ) : (
              <Form.Item
                name="vendorId"
                label="Vendor"
                rules={[{ required: true, message: "Select a vendor" }]}
              >
                <Select
                  options={otherVendorOptions}
                  placeholder="Select a vendor other than L1"
                />
              </Form.Item>
            )}
            <Form.Item
              name="awardNotes"
              label={awardMode === "l1" ? "Notes (optional)" : "Reason"}
              rules={
                awardMode === "other"
                  ? [
                      {
                        required: true,
                        message: "Explain why you are not awarding L1",
                      },
                      { min: 5, message: "Reason must be at least 5 characters" },
                    ]
                  : []
              }
            >
              <TextArea
                rows={3}
                placeholder={
                  awardMode === "l1"
                    ? "Optional award notes"
                    : "Required — why this vendor instead of L1"
                }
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
              rules={[
                { required: true, message: "Answer is required" },
                { min: 5, message: "Answer must be at least 5 characters" },
                { max: 2000, message: "Answer cannot exceed 2000 characters" },
              ]}
            >
              <TextArea rows={4} maxLength={2000} showCount />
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
            description={
              rfq?.maxBidRounds
                ? `Starts a new bid round (max ${rfq.maxBidRounds} rounds). Vendors must submit fresh quotations; prior rounds are read-only.`
                : "Starts a new bid round. Vendors must submit fresh quotations; prior rounds are read-only."
            }
          />
          <Form
            form={reopenForm}
            layout="vertical"
            initialValues={{
              durationValue: 3,
              durationUnit: "DAYS",
              isBafoRound: false,
            }}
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
              rules={[
                { required: true, message: "Reason is required" },
                { min: 5, message: "Reason must be at least 5 characters" },
              ]}
            >
              <TextArea rows={3} placeholder="Why is a new bidding round needed?" />
            </Form.Item>
            <Form.Item
              name="durationValue"
              label="New round duration"
              extra="Replaces the previous deadline. Vendors must quote within this window."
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
            <Form.Item
              name="isBafoRound"
              valuePropName="checked"
              tooltip="Best and Final Offer — marks this round for final vendor pricing"
            >
              <Checkbox>This is a BAFO (best & final offer) round</Checkbox>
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
            description="Clears the award and recalculates rankings using existing submissions. No new quotations or bidding round. Cancel any active purchase order first."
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
              rules={[
                { required: true, message: "Reason is required" },
                { min: 5, message: "Reason must be at least 5 characters" },
              ]}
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

        <Modal
          title="Request Price Revision"
          open={priceRevisionOpen}
          onCancel={() => setPriceRevisionOpen(false)}
          onOk={() => priceRevisionForm.submit()}
          confirmLoading={requestingRevision}
        >
          <Form
            form={priceRevisionForm}
            layout="vertical"
            onFinish={async (values) => {
              const ok = await runAction("Request revision", () =>
                requestPriceRevision({
                  rfqId: id,
                  vendorId: values.vendorId,
                  reasonText: values.reasonText,
                  respondBy: values.respondBy?.toISOString?.(),
                  internalNote: values.internalNote,
                }).unwrap(),
              );
              if (ok) {
                setPriceRevisionOpen(false);
                priceRevisionForm.resetFields();
              }
            }}
          >
            <Form.Item
              name="vendorId"
              label="Vendor"
              rules={[{ required: true, message: "Select a vendor" }]}
            >
              <Select
                options={vendorOptions}
                placeholder="Select vendor"
                showSearch
                optionFilterProp="label"
              />
            </Form.Item>
            <Form.Item name="reasonText" label="Reason for vendor">
              <TextArea rows={2} placeholder="Please revise your commercial offer…" />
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
      </PageShell>
    </AppLayout>
  );
}

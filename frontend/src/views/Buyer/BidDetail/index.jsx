import React, { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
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
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { DownloadOutlined, DownOutlined, RightOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import { RfqCountdowns } from "@components/common/DeadlineCountdown";
import { RichTextHtml } from "@components/common/RichTextEditor";
import AppTable from "@components/common/AppTable";
import VendorSelect from "@components/common/VendorSelect";
import RfqLifecycleSteps from "@components/Buyer/RfqLifecycleSteps";
import EvaluationResults from "@components/Buyer/EvaluationResults";
import NegotiationThreads from "@components/common/NegotiationThreads";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useAwardRfqMutation,
  useCancelRfqMutation,
  useCloseRfqMutation,
  useDeleteRfqMutation,
  useDeleteRfqAttachmentMutation,
  useGeneratePurchaseOrderMutation,
  useGetBidRankingsQuery,
  useGetRfqQuery,
  useCancelPurchaseOrderMutation,
  useMarkPurchaseOrderDeliveredMutation,
  useCloseNegotiationMutation,
  useListNegotiationsQuery,
  useListRfqAuditLogsQuery,
  useOpenNegotiationMutation,
  useOpenRfqMutation,
  useEvaluateRfqMutation,
  usePublishRfqMutation,
  useReopenRfqForReevaluationMutation,
  useCompleteRfqMutation,
  useSendNegotiationMessageMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { hasPlanFeature } from "@utils/auth/roles";
import useExcelExport from "@hooks/useExcelExport";
import { downloadRfqDetailExport } from "@utils/downloadExport";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
} from "@utils/buyer/format";
import dayjs from "dayjs";
import DocumentList from "@components/common/DocumentList";
import AuthenticatedFileButton from "@components/common/AuthenticatedFileButton";
import { buildRfqDocumentSections } from "@utils/documents";
import {
  computeQuotationLineTotal,
  formatWarrantyMonths,
  minLineWarrantyMonths,
} from "@utils/vendor/format";
import { quotesUnsealedForBuyer } from "@utils/rfq/visibility";
import {
  getNegotiationThreadSummary,
  describeNegotiationThreadCap,
  resolveNegotiationMaxThreads,
  formatNegotiationThreadLabel,
} from "@utils/negotiation";
import {
  buildRankingRowsFromQuotations,
  enrichRankingsWithRfqVendors,
  getL1Ranking,
  mapSavedRankingsToRows,
  sortRankingRows,
} from "@utils/buyer/ranking";
import {
  buildRfqVendorSelectOptions,
  firstOptionValue,
} from "@utils/buyer/vendorSelect";
import useEntityRoom from "@hooks/useEntityRoom";
import Helpers from "@helpers/common";
import { confirmAction, confirmDeleteSoft } from "@utils/confirmDelete";
import {
  showEvaluationTab,
  showNegotiationsTab,
  canStartNegotiation,
  canAwardRfq,
  canCancelRfq,
  canDeleteRfq,
  canMarkRfqCompleted,
  canReopenBidding,
  canReopenRfqForReevaluation,
  getBidFlowGuidance,
  effectiveRfqStatus,
} from "@utils/rfq/lifecycle";
import { canEditRfq } from "@utils/auth/roles";

const { TextArea } = Input;
const { Text } = Typography;

function formatQty(qty, uom) {
  if (qty == null || qty === "") return "—";
  return uom ? `${qty} ${uom}` : String(qty);
}

function QuoteLineCards({ lines, currency, sealed }) {
  if (!lines?.length) {
    return <Text type="secondary">No line items on this quotation.</Text>;
  }

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      {lines.map((row) => {
        const item = row.rfqLineItem;
        const totals = computeQuotationLineTotal(row);
        return (
          <Card
            key={row.id}
            size="small"
            style={{
              background: "#fafafa",
              borderRadius: 12,
              border: "1px solid #f0f0f0",
            }}
            styles={{ body: { padding: 16 } }}
          >
            <Flex
              justify="space-between"
              align="flex-start"
              wrap="wrap"
              gap={8}
              style={{ marginBottom: 12 }}
            >
              <div>
                <Text strong>{item?.name ?? row.rfqLineItemId}</Text>
                <Text type="secondary" style={{ marginLeft: 8 }}>
                  {[item?.lineCode, item?.uom].filter(Boolean).join(" · ")}
                </Text>
                {item?.description ? (
                  <div>
                    <Text type="secondary">{item.description}</Text>
                  </div>
                ) : null}
              </div>
              <Text strong style={{ color: "var(--primary)" }}>
                {sealed ? "Sealed" : formatCurrency(totals.total, currency)}
              </Text>
            </Flex>
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 2, md: 3 }}
              styles={{ label: { color: "#6b7280" } }}
            >
              <Descriptions.Item label="Requested">
                {formatQty(item?.quantity, item?.uom)}
              </Descriptions.Item>
              <Descriptions.Item label="Available">
                {formatQty(row.quantity, item?.uom)}
              </Descriptions.Item>
              <Descriptions.Item label="Unit price">
                {sealed
                  ? "Sealed"
                  : formatCurrency(row.unitPrice, currency)}
              </Descriptions.Item>
              <Descriptions.Item label="GST">
                {sealed ? "Sealed" : `${row.gstPercent ?? 18}%`}
              </Descriptions.Item>
              <Descriptions.Item label="Freight">
                {sealed
                  ? "Sealed"
                  : formatCurrency(row.freightAmount ?? 0, currency)}
              </Descriptions.Item>
              <Descriptions.Item label="Warranty">
                {sealed
                  ? "Sealed"
                  : formatWarrantyMonths(row.warrantyMonths)}
              </Descriptions.Item>
              <Descriptions.Item label="Brand offered">
                {row.brandOffered || "—"}
              </Descriptions.Item>
              {row.lineRemarks ? (
                <Descriptions.Item label="Remarks" span={2}>
                  {row.lineRemarks}
                </Descriptions.Item>
              ) : null}
            </Descriptions>
          </Card>
        );
      })}
    </Space>
  );
}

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
  const [reopenRfqOpen, setReopenRfqOpen] = useState(false);
  const [negotiationOpen, setNegotiationOpen] = useState(false);
  const [expandedQuoteIds, setExpandedQuoteIds] = useState([]);
  const [rankingRows, setRankingRows] = useState([]);
  const [awardForm] = Form.useForm();
  const [cancelForm] = Form.useForm();
  const [reopenRfqForm] = Form.useForm();
  const [negotiationForm] = Form.useForm();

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
  const [closeRfq, { isLoading: closing }] = useCloseRfqMutation();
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
  const [reopenRfqForReevaluation, { isLoading: reopeningRfq }] =
    useReopenRfqForReevaluationMutation();
  const [completeRfq, { isLoading: completing }] = useCompleteRfqMutation();
  const [openNegotiation, { isLoading: openingNegotiation }] =
    useOpenNegotiationMutation();
  const [sendNegotiationMessage, { isLoading: sendingNegotiation }] =
    useSendNegotiationMessageMutation();
  const [closeNegotiation, { isLoading: closingNegotiation }] =
    useCloseNegotiationMutation();

  const showEvaluationTools = showEvaluationTab(rfq?.status);
  const showNegotiations =
    showNegotiationsTab(rfq?.status) && hasPlanFeature(user, "negotiations");
  const showPurchaseOrders = hasPlanFeature(user, "purchaseOrders");

  const tabKeys = useMemo(() => {
    const keys = [
      "overview",
      "quotations",
      "documents",
      ...(showEvaluationTools ? ["evaluation"] : []),
      ...(showNegotiations ? ["negotiations"] : []),
      ...(showPurchaseOrders ? ["purchaseOrders"] : []),
      "audit",
    ];
    return new Set(keys);
  }, [showNegotiations, showEvaluationTools, showPurchaseOrders]);

  const tabParam = searchParams.get("tab");
  const activeTab =
    tabParam === "ranking"
      ? "evaluation"
      : tabKeys.has(tabParam)
        ? tabParam
        : "overview";

  const hasActivePurchaseOrder = (rfq?.purchaseOrders ?? []).some(
    (po) => po.status && !["CANCELLED", "SUPERSEDED"].includes(po.status),
  );
  const openPurchaseOrder = (rfq?.purchaseOrders ?? []).find(
    (po) => po.status && !["CANCELLED", "SUPERSEDED"].includes(po.status),
  );
  const draftPurchaseOrder = (rfq?.purchaseOrders ?? []).find((po) =>
    ["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(po.status),
  );
  const displayStatus = effectiveRfqStatus(rfq);
  const canAwardVendor = canAdminRfqActions && canAwardRfq(displayStatus);
  const canReopenBiddingAction =
    canAdminRfqActions && canReopenBidding(displayStatus);
  const canReopenReevalAction =
    canAdminRfqActions && canReopenRfqForReevaluation(rfq?.status);
  const canDeleteThisRfq =
    canAdminRfqActions && canDeleteRfq(rfq?.status);
  const canCancelThisRfq =
    canAdminRfqActions && canCancelRfq(rfq?.status);
  const canEditThisRfq = canEditRfq(user, rfq);
  const canGeneratePo =
    showPurchaseOrders &&
    canAdminRfqActions &&
    ["AWARDED", "CONTRACTING"].includes(rfq?.status) &&
    !hasActivePurchaseOrder &&
    Boolean(rfq?.awardedVendorId);
  const canIssuePo =
    showPurchaseOrders && canAdminRfqActions && Boolean(draftPurchaseOrder);
  const canCreateAndSendPos = canGeneratePo || canIssuePo;
  const hasIssuedPo = (rfq?.purchaseOrders ?? []).some((po) =>
    ["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status),
  );
  const canCompleteThisRfq =
    canAdminRfqActions &&
    canMarkRfqCompleted(rfq?.status, hasIssuedPo, {
      purchaseOrdersEnabled: showPurchaseOrders,
    });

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
  const negotiationVendorId = Form.useWatch("vendorId", negotiationForm);
  const negotiationThreadSummary = useMemo(
    () =>
      negotiationVendorId
        ? getNegotiationThreadSummary(
            negotiationThreads,
            negotiationVendorId,
            resolveNegotiationMaxThreads(rfq),
          )
        : null,
    [negotiationThreads, negotiationVendorId, rfq],
  );

  useEffect(() => {
    if (searchParams.get("publish") !== "1") return;
    const next = new URLSearchParams(searchParams);
    next.delete("publish");
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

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
    setRankingRows(
      buildRankingRowsFromQuotations(
        rfq.quotations,
        {},
        rfq.commercialComparisonMode ?? "GRAND_TOTAL",
      ),
    );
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

  const groupedVendorOptions = useMemo(
    () =>
      buildRfqVendorSelectOptions({
        rankedRows: sortedRankingRows,
        invitedVendors: rfq?.invitedVendors,
        quotations: rfq?.quotations,
        currency: rfq?.currency,
      }),
    [sortedRankingRows, rfq?.invitedVendors, rfq?.quotations, rfq?.currency],
  );

  const otherVendorOptions = useMemo(
    () =>
      buildRfqVendorSelectOptions({
        rankedRows: sortedRankingRows,
        invitedVendors: rfq?.invitedVendors,
        quotations: rfq?.quotations,
        currency: rfq?.currency,
        excludeIds: [l1Ranking?.vendorId],
      }),
    [
      sortedRankingRows,
      rfq?.invitedVendors,
      rfq?.quotations,
      rfq?.currency,
      l1Ranking?.vendorId,
    ],
  );

  const defaultActionVendorId =
    l1Ranking?.vendorId ?? firstOptionValue(groupedVendorOptions);

  const openNegotiationWithVendor = (vendorId = defaultActionVendorId) => {
    const summary = getNegotiationThreadSummary(
      negotiationThreads,
      vendorId,
      resolveNegotiationMaxThreads(rfq),
    );
    negotiationForm.setFieldsValue({ vendorId });
    setNegotiationOpen(true);
    if (!summary.canStart) {
      notify("warning", {
        message: "Cannot start negotiation",
        description: summary.openThread
          ? "Close the open thread before starting another."
          : describeNegotiationThreadCap(summary),
      });
    }
  };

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

  const runAction = async (label, action, successDescription) => {
    try {
      await action();
      notify("success", {
        message: `${label} successful`,
        ...(successDescription ? { description: successDescription } : {}),
      });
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
      purchaseOrdersEnabled: showPurchaseOrders,
    });
  }, [
    rfq,
    canAdminRfqActions,
    canAwardVendor,
    canCreateAndSendPos,
    draftPurchaseOrder,
    hasIssuedPo,
    l1Ranking?.vendorName,
    showPurchaseOrders,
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

  const handlePublishRfq = async () => {
    const invitedCount = rfq?.invitedVendors?.length ?? 0;
    const ok = await confirmAction({
      title: "Publish & open bidding?",
      content:
        invitedCount > 0
          ? `Invitation emails will be sent only to the ${invitedCount} invited vendor${invitedCount === 1 ? "" : "s"} on this RFQ. Those who have not quoted yet will also get a closing-soon reminder before the deadline. Other vendors will not be emailed.`
          : "No vendors are on the invite list, so no invitation or closing-soon emails will be sent. Public RFQs can still be discovered in the vendor portal.",
      okText: "Publish",
    });
    if (!ok) return;
    await runAction(
      "Publish & open bidding",
      () => publishRfq(id).unwrap(),
      invitedCount > 0
        ? `Bidding is open. Invitation emails are being sent to ${invitedCount} vendor${invitedCount === 1 ? "" : "s"}.`
        : "Bidding is open. No invitation emails were queued.",
    );
  };

  const lifecycleActions =
    canManageLifecycle || canAdminRfqActions ? (
    <Space wrap size={[8, 8]}>
      {canEditThisRfq && (
        <Button
          onClick={() => navigate(BUYER_ROUTES.editBid(id))}
        >
          {rfq?.status === "CANCELLED" ? "Edit & restore" : "Edit"}
        </Button>
      )}
      {canManageLifecycle && rfq?.status === "DRAFT" && (
        <Button
          type="primary"
          loading={publishing}
          onClick={handlePublishRfq}
        >
          Publish & open bidding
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
      {canAdminRfqActions && rfq?.status === "OPEN" && (
        <Button
          loading={closing}
          onClick={async () => {
            const ok = await confirmAction({
              title: "Close bidding?",
              content: "Vendors will no longer be able to submit quotations for this RFQ.",
              okText: "Close bidding",
            });
            if (ok) runAction("Close bidding", () => closeRfq(id).unwrap());
          }}
        >
          Close bidding
        </Button>
      )}
      {canAdminRfqActions && rfq?.status === "CLOSED" && (
        <Button
          loading={evaluating}
          onClick={() => runAction("Evaluate quotations", () => evaluateRfq(id).unwrap())}
        >
          Evaluate quotations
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
          {canCompleteThisRfq && (
            <Button
              loading={completing}
              onClick={async () => {
                const ok = await confirmDeleteSoft({
                  title: "Mark this RFQ completed?",
                  content: showPurchaseOrders
                    ? "This closes the RFQ. You cannot reopen it after completion."
                    : "This closes the RFQ without a purchase order (not on your plan). You cannot reopen it after completion.",
                  okText: "Mark completed",
                });
                if (!ok) return;
                runAction("Complete RFQ", () => completeRfq(id).unwrap());
              }}
            >
              Mark Completed
            </Button>
          )}
        </>
      )}
      {(canReopenBiddingAction || canReopenReevalAction) && (
        <Button
          onClick={() => {
            reopenRfqForm.resetFields();
            setReopenRfqOpen(true);
          }}
        >
          Reopen RFQ
        </Button>
      )}

      {canCancelThisRfq && (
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
            <StatusBadge status={displayStatus} />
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
          <Descriptions.Item label="Terms and conditions" span={2}>
            <RichTextHtml html={rfq.termsAndConditions} />
          </Descriptions.Item>
        </Descriptions>
      </Card>

      <Card title="Line Items" style={{ borderRadius: 12 }}>
        <AppTable
          rowKey="id"
          size="small"
          searchable
          searchPlaceholder="Search item, code, or quantity"
          getSearchText={(row) =>
            [row.lineCode, row.name, row.description, row.quantity, row.uom]
              .filter(Boolean)
              .join(" ")
          }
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
          searchable
          searchPlaceholder="Search vendor, category, or email"
          getSearchText={(row) =>
            [
              row.vendor?.tradingName,
              row.vendorId,
              row.vendor?.supplyCategories?.join?.(" "),
              row.vendor?.category,
              row.vendor?.primaryEmail,
            ]
              .filter(Boolean)
              .join(" ")
          }
          dataSource={rfq.invitedVendors ?? []}
          columns={[
            {
              title: "Vendor",
              render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
            },
            {
              title: "Category",
              render: (_, row) =>
                (row.vendor?.supplyCategories ?? []).join(", ") || "—",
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
        canEditRfq(user, rfq) &&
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
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="Vendor quotations"
        description="Each row is one quote. Click the row or the arrow to open line prices, terms, and documents. Click again to collapse."
      />
      {!quotationsUnsealed && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Sealed bids"
          description="Quote amounts stay hidden until this RFQ closes. Rankings and commercial files unseal after the submission window ends."
        />
      )}
      <AppTable
        rowKey="id"
        size="small"
        searchable
        scroll={false}
        tableLayout="auto"
        searchPlaceholder="Search quote code, vendor, or amount"
        getSearchText={(row) =>
          [
            row.quotationCode,
            row.vendor?.tradingName,
            row.grandTotal,
            Number(row.grandTotal || 0).toFixed(0),
            row.status,
            row.version,
          ]
            .filter(Boolean)
            .join(" ")
        }
        dataSource={rfq?.quotations ?? []}
        locale={{ emptyText: <EmptyState description="No quotations yet" /> }}
        expandable={{
          expandedRowKeys: expandedQuoteIds,
          expandRowByClick: true,
          onExpand: (expanded, record) => {
            setExpandedQuoteIds(expanded ? [record.id] : []);
          },
          expandIcon: ({ expanded, onExpand, record }) => (
            <button
              type="button"
              aria-label={expanded ? "Collapse quote" : "Expand quote"}
              onClick={(event) => {
                event.stopPropagation();
                onExpand(record, event);
              }}
              style={{
                border: "none",
                background: "transparent",
                cursor: "pointer",
                padding: 4,
                color: "#6b7280",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              {expanded ? <DownOutlined /> : <RightOutlined />}
            </button>
          ),
          expandedRowRender: (quote) => {
            const vendorReqs = (rfq?.documentRequirements ?? []).filter(
              (r) => r.audience === "VENDOR_SUBMISSION",
            );
            const activeDocs = (quote.documents ?? []).filter(
              (d) => !d.replacedById,
            );
            const showCommercial =
              quotationsUnsealed;

            return (
              <div style={{ minWidth: 0, maxWidth: "100%", overflow: "hidden" }}>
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
                    {quote.commercialRemarks ? (
                      <Descriptions.Item label="Remarks" span={3}>
                        {quote.commercialRemarks}
                      </Descriptions.Item>
                    ) : null}
                  </Descriptions>
                )}

                {showCommercial && (
                  <div>
                    <Text strong style={{ display: "block", marginBottom: 8 }}>
                      Line items
                    </Text>
                    <QuoteLineCards
                      lines={quote.lines ?? []}
                      currency={rfq?.currency ?? "INR"}
                      sealed={!quotationsUnsealed}
                    />
                    {(() => {
                      const qLines = quote.lines ?? [];
                      const sub = Number(quote.subtotalAmount ?? 0);
                      const gst = Number(quote.totalGstAmount ?? 0);
                      const grand = Number(quote.grandTotal ?? 0);
                      const freight = qLines.reduce(
                        (s, l) => s + (Number(l.freightAmount) || 0), 0,
                      );
                      if (!grand) return null;
                      return (
                        <div
                          style={{
                            marginTop: 12,
                            padding: "14px 16px",
                            borderRadius: 10,
                            background: "linear-gradient(135deg, #f6f8ff 0%, #f0f5ff 100%)",
                            border: "1px solid #d6e4ff",
                          }}
                        >
                          <Flex justify="space-between" style={{ marginBottom: 4 }}>
                            <Text type="secondary">Subtotal (ex-GST)</Text>
                            <Text>{formatCurrency(sub, rfq?.currency)}</Text>
                          </Flex>
                          <Flex justify="space-between" style={{ marginBottom: 4 }}>
                            <Text type="secondary">GST</Text>
                            <Text>{formatCurrency(gst || (grand - sub - freight), rfq?.currency)}</Text>
                          </Flex>
                          {freight > 0 ? (
                            <Flex justify="space-between" style={{ marginBottom: 4 }}>
                              <Text type="secondary">Freight</Text>
                              <Text>{formatCurrency(freight, rfq?.currency)}</Text>
                            </Flex>
                          ) : null}
                          <Flex
                            justify="space-between"
                            align="center"
                            style={{ paddingTop: 8, borderTop: "2px solid #1677ff", marginTop: 8 }}
                          >
                            <Text strong>Grand total</Text>
                            <Text strong style={{ fontSize: 16, color: "#1677ff" }}>
                              {formatCurrency(grand, rfq?.currency)}
                            </Text>
                          </Flex>
                        </div>
                      );
                    })()}
                  </div>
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
                        return (
                          <Flex key={req.documentType} justify="space-between" gap={12}>
                            <Text>
                              {req.documentType}
                              {req.isRequired ? " *" : ""}
                            </Text>
                            {doc?.fileUrl ? (
                              <AuthenticatedFileButton
                                fileUrl={doc.fileUrl}
                                fileName={doc.displayName}
                              >
                                {doc.displayName}
                              </AuthenticatedFileButton>
                            ) : (
                              <Text type="secondary">Missing</Text>
                            )}
                          </Flex>
                        );
                      })}
                    </Space>
                  ) : (
                    <Space direction="vertical" size={6}>
                      {activeDocs.map((doc) =>
                        doc.fileUrl ? (
                          <AuthenticatedFileButton
                            key={doc.id}
                            fileUrl={doc.fileUrl}
                            fileName={doc.displayName}
                          >
                            {doc.documentType}: {doc.displayName}
                          </AuthenticatedFileButton>
                        ) : null,
                      )}
                      {!activeDocs.length && (
                        <Text type="secondary">No documents uploaded.</Text>
                      )}
                    </Space>
                  )}
                </div>
              </Space>
              </div>
            );
          },
        }}
        columns={[
          {
            title: (
              <Tooltip title="System number for this quotation">
                Quote code
              </Tooltip>
            ),
            dataIndex: "quotationCode",
          },
          {
            title: (
              <Tooltip title="Vendor company that submitted this quote">
                Vendor
              </Tooltip>
            ),
            render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
          },
          {
            title: (
              <Tooltip title="Grand total including GST">
                Amount
              </Tooltip>
            ),
            render: (_, row) =>
              quotationsUnsealed
                ? formatCurrency(row.grandTotal, rfq?.currency ?? "INR")
                : "Sealed",
          },
          {
            title: (
              <Tooltip title="Draft is not submitted. Submitted is live. Revised means the vendor updated it.">
                Status
              </Tooltip>
            ),
            dataIndex: "status",
            render: (status) => <StatusBadge status={status} />,
          },
          {
            title: (
              <Tooltip title="How many times this quote was saved or resubmitted">
                Version
              </Tooltip>
            ),
            dataIndex: "version",
            width: 90,
            render: (v) => `v${v ?? 1}`,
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
        searchable
        searchPlaceholder="Search PO code, vendor, or amount"
        getSearchText={(row) =>
          [
            row.poCode,
            row.vendor?.tradingName,
            row.vendorId,
            row.totalAmount,
            Number(row.totalAmount || 0).toFixed(0),
            row.status,
          ]
            .filter(Boolean)
            .join(" ")
        }
        dataSource={rfq?.purchaseOrders ?? []}
        locale={{
          emptyText: (
            <EmptyState
              description={
                rfq?.status === "AWARD_RECOMMENDATION" ||
                canAwardRfq(displayStatus)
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
        searchable
        searchPlaceholder="Search action, description, or user"
        getSearchText={(row) =>
          [
            row.action,
            row.description,
            row.performedBy?.name,
            row.performedByUserId,
            row.occurredAt,
          ]
            .filter(Boolean)
            .join(" ")
        }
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

  const canOpenNegotiation =
    canStartNegotiation(displayStatus) &&
    rfq?.allowNegotiations !== false &&
    canManageLifecycle;

  const negotiationsTab = (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {showNegotiations && (
        <Flex justify="space-between" wrap="wrap" gap={12}>
          <Alert
            type="info"
            showIcon
            title="Per-vendor negotiation"
            description={
              rfq?.allowNegotiations === false
                ? "Negotiations are not enabled for this RFQ."
                : "Start or continue private threads while bidding is open. After the countdown ends, threads stay as read-only history."
            }
            style={{ flex: 1 }}
          />
          <Space wrap>
            {canOpenNegotiation && (
              <Button type="primary" onClick={() => openNegotiationWithVendor()}>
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
        maxThreads={resolveNegotiationMaxThreads(rfq)}
        role="buyer"
        rfqStatus={rfq?.status}
        negotiationsEnabled={rfq?.allowNegotiations !== false}
        sending={sendingNegotiation}
        closing={closingNegotiation}
        canCompose={canManageLifecycle}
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
              message: `Thread marked as ${payload.outcome.toLowerCase()}`,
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
        emptyDescription={
          canOpenNegotiation
            ? "Start a private thread with an invited vendor while bidding is open"
            : "No negotiation threads. Both sides can start one while bidding is open."
        }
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
              {rfq && <StatusBadge status={displayStatus} />}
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
                <RfqLifecycleSteps status={displayStatus} />
              </Card>
            )}

            {rfq?.status === "CANCELLED" ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 16 }}
                title="This RFQ was cancelled"
                description="Edit & restore to draft if you want to run this bid again, or delete it permanently."
              />
            ) : null}

            {workflowGuidance ? (
              <Alert
                type={workflowGuidance.type}
                showIcon
                style={{ marginBottom: 16 }}
                title={workflowGuidance.title}
                description={workflowGuidance.description}
                action={
                  canManageLifecycle && rfq?.status === "DRAFT" ? (
                    <Button
                      type="primary"
                      size="small"
                      loading={publishing}
                      onClick={handlePublishRfq}
                    >
                      Publish now
                    </Button>
                  ) : undefined
                }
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
                  key: "documents",
                  label: "Documents",
                  children: documentsTab,
                },
                ...(showEvaluationTools
                  ? [
                      {
                        key: "evaluation",
                        label: "Evaluation Results",
                        children: evaluationTab,
                      },
                    ]
                  : []),
                ...(showNegotiations
                  ? [
                      {
                        key: "negotiations",
                        label: "Negotiations",
                        children: negotiationsTab,
                      },
                    ]
                  : []),
                ...(showPurchaseOrders
                  ? [
                      {
                        key: "purchaseOrders",
                        label: "Purchase Orders",
                        children: purchaseOrdersTab,
                      },
                    ]
                  : []),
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
                <VendorSelect
                  options={otherVendorOptions}
                  placeholder="Search vendor — L2+ shown first"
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
          title={
            canReopenBiddingAction
              ? "Reopen RFQ — new bidding window"
              : "Reopen RFQ (Re-Evaluation)"
          }
          open={reopenRfqOpen}
          onCancel={() => setReopenRfqOpen(false)}
          onOk={() => reopenRfqForm.submit()}
          confirmLoading={reopeningRfq}
        >
          {canReopenBiddingAction ? (
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title="Bidding is closed"
              description="Set a new submission deadline to reopen bidding. Vendors can submit or revise quotations until that time."
            />
          ) : (
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 16 }}
              title="Re-evaluation only"
              description="Clears the award and recalculates rankings using existing submissions. No new quotations. Cancel any active purchase order first."
            />
          )}
          <Form
            form={reopenRfqForm}
            layout="vertical"
            onFinish={async (values) => {
              const payload = {
                id,
                reason: values.reason,
                ...(canReopenBiddingAction
                  ? {
                      submissionDeadline: values.submissionDeadline?.toISOString?.(),
                    }
                  : {}),
              };
              const ok = await runAction("Reopen RFQ", () =>
                reopenRfqForReevaluation(payload).unwrap(),
              );
              if (ok) {
                setReopenRfqOpen(false);
                reopenRfqForm.resetFields();
                refetch();
              }
            }}
          >
            {canReopenBiddingAction ? (
              <Form.Item
                name="submissionDeadline"
                label="New submission deadline"
                rules={[
                  { required: true, message: "Set a new submission deadline" },
                ]}
              >
                <DatePicker
                  showTime
                  style={{ width: "100%" }}
                  disabledDate={(current) =>
                    current && current < dayjs().startOf("day")
                  }
                />
              </Form.Item>
            ) : null}
            <Form.Item
              name="reason"
              label="Reason"
              rules={[
                { required: true, message: "Reason is required" },
                { min: 5, message: "Reason must be at least 5 characters" },
              ]}
            >
              <TextArea
                rows={4}
                placeholder={
                  canReopenBiddingAction
                    ? "Why bidding is reopening — extra time, more quotes, etc."
                    : "Wrong score, wrong vendor, compliance issue…"
                }
              />
            </Form.Item>
          </Form>
        </Modal>

        <Modal
          title="Open Negotiation"
          open={negotiationOpen}
          onCancel={() => setNegotiationOpen(false)}
          onOk={() => negotiationForm.submit()}
          confirmLoading={openingNegotiation}
          okButtonProps={{
            disabled: Boolean(
              negotiationThreadSummary && !negotiationThreadSummary.canStart,
            ),
          }}
        >
          <Form
            form={negotiationForm}
            layout="vertical"
            onFinish={async (values) => {
              const summary = getNegotiationThreadSummary(
                negotiationThreads,
                values.vendorId,
                resolveNegotiationMaxThreads(rfq),
              );
              if (!summary.canStart) {
                notify("warning", {
                  message: "Cannot start negotiation",
                  description: summary.openThread
                    ? "Close the open thread before starting another."
                    : describeNegotiationThreadCap(summary),
                });
                return;
              }
              const ok = await runAction("Open negotiation", () =>
                openNegotiation({
                  rfqId: id,
                  ...values,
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
              <VendorSelect
                options={groupedVendorOptions}
                placeholder="Search vendor — L1 shown first"
              />
            </Form.Item>
            {negotiationThreadSummary && negotiationVendorId ? (
              <Alert
                type={negotiationThreadSummary.canStart ? "info" : "warning"}
                showIcon
                style={{ marginBottom: 16 }}
                title={formatNegotiationThreadLabel(
                  negotiationThreadSummary.nextThread,
                  negotiationThreadSummary.maxThreads,
                )}
                description={describeNegotiationThreadCap(negotiationThreadSummary)}
              />
            ) : null}
            <Form.Item
              name="openingMessage"
              label="Opening message"
              rules={[
                { required: true, message: "Enter a message to start" },
                { min: 1, message: "Message cannot be empty" },
              ]}
            >
              <TextArea rows={3} placeholder="Start the discussion while bidding is open" />
            </Form.Item>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

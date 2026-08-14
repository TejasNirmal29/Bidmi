import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dayjs from "dayjs";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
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
  Select,
  Space,
  Tabs,
  Tag,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import AppTable from "@components/common/AppTable";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import LoadingState from "@components/common/LoadingState";
import { RfqCountdowns } from "@components/common/DeadlineCountdown";
import DocumentList from "@components/common/DocumentList";
import { useNotifier } from "@components/NotificationProvider";
import { VENDOR_ROUTES } from "@constants/vendor";
import {
  useAddQuotationDocumentMutation,
  useDeleteQuotationDocumentMutation,
  useReplaceQuotationDocumentMutation,
  useAskClarificationMutation,
  useGetRfqQuery,
  useListVendorDocumentsQuery,
  useSubmitQuotationMutation,
  useWithdrawQuotationMutation,
} from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatCurrency, formatDate, formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { RFQ_STATUS_META } from "@contracts/rfq.js";
import { buildRfqDocumentSections, normalizeDocument, resolveVendorDocumentConfig } from "@utils/documents";
import {
  buildSubmitQuotationPayload,
  validateQuotationForSubmit,
  computeQuotationTotals,
  quotationStatusLabel,
} from "@utils/vendor/format";
import { vendorOutcomeLabel } from "@utils/rfq/visibility";
import useEntityRoom from "@hooks/useEntityRoom";
import VendorRankingResults from "@components/Vendor/RankingResults";
import VendorQuoteSubmission from "@components/Vendor/VendorQuoteSubmission";
import VendorSubmissionRequirements from "@components/Vendor/VendorSubmissionRequirements";
import {
  mergeQuotationDocumentState,
  syncQuotationDocuments,
} from "@utils/vendor/quotationDocuments";
import { resolveVendorQuotationAccess } from "@utils/vendor/quotationAccess";

const { Text } = Typography;
const { TextArea } = Input;

function quotationStatusColor(status) {
  if (status === "DRAFT") return "gold";
  if (status === "SUBMITTED") return "success";
  if (status === "REVISED") return "processing";
  return "default";
}

export default function VendorBidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const notify = useNotifier();
  const { skipQuery, vendorId } = useVendorAuth();
  useEntityRoom(id, !skipQuery && Boolean(id));
  const [form] = Form.useForm();
  const [lineItems, setLineItems] = useState([]);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [isDirty, setIsDirty] = useState(false);
  const [validationErrors, setValidationErrors] = useState([]);
  const [commercialDocs, setCommercialDocs] = useState([]);
  const autoSaveTimerRef = useRef(null);
  const isSavingRef = useRef(false);

  const VENDOR_TAB_KEYS = new Set([
    "overview",
    "quotation",
    "documents",
    "clarifications",
    "results",
  ]);
  const tabParam = searchParams.get("tab");

  const handleTabChange = (key) => {
    if (key === "overview") {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ tab: key }, { replace: true });
    }
  };

  const {
    data: rfq,
    isLoading,
    error,
    refetch,
  } = useGetRfqQuery(id, {
    skip: skipQuery || !id,
  });

  const resolvedTab = tabParam === "ranking" ? "results" : tabParam;
  const vendorLeaderboardOn = rfq?.leaderboardEnabled !== false;
  const activeTab =
    resolvedTab === "results" && !vendorLeaderboardOn
      ? "overview"
      : VENDOR_TAB_KEYS.has(resolvedTab)
        ? resolvedTab
        : "overview";

  const [submitQuotation, { isLoading: submitting }] =
    useSubmitQuotationMutation();
  const [withdrawQuotation, { isLoading: withdrawing }] =
    useWithdrawQuotationMutation();
  const [askClarification, { isLoading: askingClarification }] =
    useAskClarificationMutation();
  const [addQuotationDocument] = useAddQuotationDocumentMutation();
  const [deleteQuotationDocument] = useDeleteQuotationDocumentMutation();
  const [replaceQuotationDocument] = useReplaceQuotationDocumentMutation();
  const [clarificationText, setClarificationText] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawForm] = Form.useForm();

  const { data: vendorProfileDocs } = useListVendorDocumentsQuery(vendorId, {
    skip: skipQuery || !vendorId,
  });

  const ownQuotation = useMemo(() => {
    const quotes = rfq?.quotations ?? [];
    const round = rfq?.currentBidRound ?? 1;
    return (
      quotes.find((q) => (q.bidRoundNumber ?? 1) === round) ??
      quotes[0] ??
      null
    );
  }, [rfq]);

  const pendingPriceRevision = useMemo(
    () =>
      (rfq?.priceRevisions ?? []).find(
        (row) => row.vendorId === vendorId && row.status === "PENDING",
      ),
    [rfq?.priceRevisions, vendorId],
  );

  const { canSubmit, isPriceRevisionMode, revisionBlocked } = useMemo(
    () =>
      resolveVendorQuotationAccess(rfq, ownQuotation, pendingPriceRevision),
    [rfq, ownQuotation, pendingPriceRevision],
  );

  const autoReviseTabRef = useRef(false);
  useEffect(() => {
    if (!pendingPriceRevision || autoReviseTabRef.current) return;
    if (activeTab === "quotation") {
      autoReviseTabRef.current = true;
      return;
    }
    autoReviseTabRef.current = true;
    handleTabChange("quotation");
  }, [pendingPriceRevision, activeTab]);

  const docConfig = useMemo(
    () => resolveVendorDocumentConfig(rfq),
    [rfq],
  );

  const canWithdraw =
    rfq?.status === "OPEN" &&
    ownQuotation &&
    ["SUBMITTED", "REVISED", "DRAFT"].includes(ownQuotation.status);

  React.useEffect(() => {
    if (!rfq?.lineItems?.length) return;
    setLineItems(
      rfq.lineItems.map((item) => {
        const existingLine = ownQuotation?.lines?.find(
          (line) => line.rfqLineItemId === item.id,
        );
        return {
          key: item.id,
          rfqLineItemId: item.id,
          lineCode: item.lineCode,
          name: item.name,
          quantity: existingLine?.quantity ?? item.quantity,
          uom: item.uom,
          unitPrice: Number(existingLine?.unitPrice) || 0,
          gstPercent: Number(existingLine?.gstPercent ?? 18),
          discountPercent: Number(existingLine?.discountPercent ?? 0),
          freightAmount: Number(existingLine?.freightAmount ?? 0),
          warrantyMonths: existingLine?.warrantyMonths ?? undefined,
          brandOffered: existingLine?.brandOffered ?? "",
          lineRemarks: existingLine?.lineRemarks ?? "",
        };
      }),
    );
    setCommercialDocs((prev) =>
      mergeQuotationDocumentState(prev, ownQuotation?.documents ?? []),
    );
    setIsDirty(false);
    setValidationErrors([]);
    if (ownQuotation?.updatedAt) {
      setLastSavedAt(new Date(ownQuotation.updatedAt));
    }
    form.setFieldsValue({
      supportYears: ownQuotation?.supportMonths
        ? Math.max(1, Math.round(Number(ownQuotation.supportMonths) / 12))
        : 1,
      deliveryLeadDays: ownQuotation?.deliveryLeadDays ?? undefined,
      quoteValidUntil: ownQuotation?.quoteValidUntil
        ? dayjs(ownQuotation.quoteValidUntil)
        : undefined,
      paymentTerms: ownQuotation?.paymentTerms ?? "Net 30",
      commercialRemarks: ownQuotation?.commercialRemarks ?? undefined,
      isTechnicallyCompliant: ownQuotation?.isTechnicallyCompliant === true,
      technicalComplianceNote:
        ownQuotation?.technicalComplianceNote ?? undefined,
    });
  }, [rfq?.id, ownQuotation?.id, form]);

  // Sync linked documents after upload/delete refetch — never reset pricing form.
  React.useEffect(() => {
    if (!rfq?.id) return;
    setCommercialDocs((prev) =>
      mergeQuotationDocumentState(prev, ownQuotation?.documents ?? []),
    );
  }, [rfq?.id, ownQuotation?.documents]);

  const linkQuotationDocument = useCallback(
    async ({ type, name, fileUrl, mimeType, size }) => {
      try {
        const created = await addQuotationDocument({
          rfqId: id,
          documentType: type,
          displayName: name,
          fileUrl,
          mimeType,
          fileSizeBytes: size || undefined,
          isTechnical: /technical/i.test(type),
        }).unwrap();
        return created;
      } catch (err) {
        if (err?.status === 409) {
          const refreshed = await refetch();
          const round = rfq?.currentBidRound ?? 1;
          const quote =
            refreshed.data?.quotations?.find(
              (q) => (q.bidRoundNumber ?? 1) === round,
            ) ?? refreshed.data?.quotations?.[0];
          const docs = quote?.documents ?? [];
          const existing = docs.find(
            (doc) => doc.fileUrl === fileUrl && doc.documentType === type,
          );
          if (existing) return existing;
        }
        notify("error", {
          message: "Could not attach document",
          description: Helpers.errorHandler(err?.data ?? err),
        });
        throw err;
      }
    },
    [addQuotationDocument, id, refetch, notify, rfq?.currentBidRound],
  );

  const replaceLinkedQuotationDocument = useCallback(
    async ({ type, name, fileUrl, mimeType, size, docId }) => {
      try {
        const replaced = await replaceQuotationDocument({
          rfqId: id,
          docId,
          displayName: name,
          fileUrl,
          mimeType,
          fileSizeBytes: size || undefined,
        }).unwrap();
        return replaced;
      } catch (err) {
        notify("error", {
          message: "Could not replace document",
          description: Helpers.errorHandler(err?.data ?? err),
        });
        throw err;
      }
    },
    [replaceQuotationDocument, id, notify],
  );

  const persistQuotationDocuments = useCallback(
    async (existingDocuments = ownQuotation?.documents ?? []) => {
      await syncQuotationDocuments({
        rfqId: id,
        commercialDocs,
        existingDocuments,
        addDocument: (payload) => addQuotationDocument(payload).unwrap(),
      });
    },
    [id, commercialDocs, ownQuotation?.documents, addQuotationDocument],
  );

  const saveDraft = useCallback(
    async ({ silent = false } = {}) => {
      if (!canSubmit || isSavingRef.current || isPriceRevisionMode) return false;
      isSavingRef.current = true;
      setSaveStatus("saving");
      try {
        const values = form.getFieldsValue();
        const payload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: true,
        });
        await submitQuotation({ rfqId: id, ...payload }).unwrap();
        const refreshed = await refetch();
        const quote = refreshed.data?.quotations?.[0];
        await persistQuotationDocuments(quote?.documents ?? []);
        setSaveStatus("saved");
        setLastSavedAt(new Date());
        setIsDirty(false);
        if (!silent) {
          notify("success", { message: "Quotation saved as draft" });
        }
        return true;
      } catch (err) {
        setSaveStatus("failed");
        if (!silent) {
          notify("error", {
            message: "Save failed",
            description: Helpers.errorHandler(err?.data ?? err),
          });
        }
        return false;
      } finally {
        isSavingRef.current = false;
      }
    },
    [canSubmit, isPriceRevisionMode, form, lineItems, id, submitQuotation, notify, refetch, persistQuotationDocuments],
  );

  useEffect(() => {
    if (!canSubmit || !isDirty || isPriceRevisionMode) return undefined;
    autoSaveTimerRef.current = setInterval(() => {
      saveDraft({ silent: true });
    }, 45000);
    return () => {
      if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
    };
  }, [canSubmit, isDirty, isPriceRevisionMode, saveDraft]);

  useEffect(() => {
    if (!isDirty) return undefined;
    const handler = (event) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  const handleSubmit = async (asDraft = false) => {
    try {
      const values = await form.validateFields().catch(() => form.getFieldsValue());
      if (!asDraft) {
        const errors = validateQuotationForSubmit(lineItems, values, {
          commercialDocs,
          requiredDocTypes: docConfig.requiredTypes,
          rfqLineCount: rfq?.lineItems?.length ?? 0,
          requireTechnicalBid: Boolean(rfq?.requireTechnicalBid),
          requireLinkedDocs: true,
        });
        setValidationErrors(errors);
        if (errors.length) {
          notify("error", {
            message: "Complete required fields before submitting",
            description: errors[0],
          });
          return;
        }
      }
      setValidationErrors([]);
      if (asDraft) {
        await saveDraft();
        return;
      }

      setSaveStatus("saving");

      if (isPriceRevisionMode) {
        // Price revision must finalize in one step — an intermediate draft save
        // downgrades status to DRAFT and blocks the final submit on the backend.
        await persistQuotationDocuments(ownQuotation?.documents ?? []);
        const revisionPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: false,
        });
        await submitQuotation({ rfqId: id, ...revisionPayload }).unwrap();
      } else {
        // 1) Create/update draft quotation (pricing JSON only)
        const draftPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: true,
        });
        await submitQuotation({ rfqId: id, ...draftPayload }).unwrap();
        let refreshed = await refetch();
        let quote = refreshed.data?.quotations?.[0];

        // 2) Register uploaded document URLs against the quotation
        await persistQuotationDocuments(quote?.documents ?? []);
        refreshed = await refetch();
        quote = refreshed.data?.quotations?.[0];

        // 3) Finalize submission — status flips only after documents are linked
        const finalPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: false,
        });
        await submitQuotation({ rfqId: id, ...finalPayload }).unwrap();
      }

      setSaveStatus("saved");
      setLastSavedAt(new Date());
      setIsDirty(false);
      notify("success", {
        message: isPriceRevisionMode
          ? "Revised pricing submitted"
          : ownQuotation
            ? "Quotation revised"
            : "Quotation submitted",
      });
      refetch();
    } catch (err) {
      setSaveStatus("failed");
      const missing = err?.data?.missing;
      notify("error", {
        message: "Submission failed",
        description: missing?.length
          ? `Missing required documents: ${missing.join(", ")}`
          : Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleFileRemove = useCallback(
    async (file) => {
      if (!file?.serverId || ownQuotation?.status !== "DRAFT") return;
      const ok = await confirmDeleteSoft({
        title: "Remove this document?",
        content: `Delete “${file.name || file.displayName || "file"}”? This cannot be undone.`,
      });
      if (!ok) throw new Error("cancelled");
      await deleteQuotationDocument({
        rfqId: id,
        docId: file.serverId,
      }).unwrap();
    },
    [deleteQuotationDocument, id, ownQuotation?.status],
  );

  const markDirty = useCallback(() => {
    if (canSubmit) setIsDirty(true);
  }, [canSubmit]);

  const handleCommercialDocsChange = useCallback(
    (next) => {
      setCommercialDocs((prev) =>
        typeof next === "function" ? next(prev) : next,
      );
      markDirty();
    },
    [markDirty],
  );

  const handleLineItemsChange = useCallback(
    (updater) => {
      setLineItems((prev) =>
        typeof updater === "function" ? updater(prev) : updater,
      );
      markDirty();
    },
    [markDirty],
  );

  const saveStatusLabel = useMemo(() => {
    if (saveStatus === "saving") return "Saving…";
    if (saveStatus === "failed") return "Failed to save";
    if (saveStatus === "saved" && lastSavedAt) {
      return `Saved ${formatDateTime(lastSavedAt)}`;
    }
    if (lastSavedAt) return `Last saved ${formatDateTime(lastSavedAt)}`;
    return null;
  }, [saveStatus, lastSavedAt]);

  const handleWithdraw = async ({ reason }) => {
    try {
      await withdrawQuotation({ rfqId: id, reason: reason.trim() }).unwrap();
      notify("success", { message: "Quotation withdrawn" });
      setWithdrawOpen(false);
      withdrawForm.resetFields();
      refetch();
    } catch (err) {
      notify("error", {
        message: "Withdraw failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleAskClarification = async () => {
    const questionText = clarificationText.trim();
    if (questionText.length < 10) {
      notify("error", {
        message: "Question too short",
        description: "Please enter at least 10 characters.",
      });
      return;
    }
    try {
      await askClarification({ rfqId: id, questionText }).unwrap();
      notify("success", { message: "Clarification submitted" });
      setClarificationText("");
      refetch();
    } catch (err) {
      notify("error", {
        message: "Failed to submit question",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const canAskClarification =
    rfq?.status === "OPEN" &&
    rfq?.allowClarifications !== false &&
    !["AWARDED", "CLOSED", "CANCELLED"].includes(rfq?.status);

  const outcomeLabel = useMemo(
    () => vendorOutcomeLabel(rfq, vendorId),
    [rfq, vendorId],
  );

  const quotationTotals = useMemo(
    () => computeQuotationTotals(lineItems),
    [lineItems],
  );

  const subtitleParts = useMemo(() => {
    if (!rfq) return "";
    const parts = [rfq.rfqCode];
    if (rfq.responseSummary) {
      parts.push(
        `${rfq.responseSummary.quotationsSubmittedCount} of ${rfq.responseSummary.invitedVendorCount} invited vendors responded`,
      );
    }
    if (outcomeLabel && ["Awarded", "Not Selected"].includes(outcomeLabel)) {
      parts.push(outcomeLabel);
    }
    return parts.join(" · ");
  }, [rfq, outcomeLabel]);

  const documentSections = useMemo(() => {
    if (!rfq) return [];
    const sections = buildRfqDocumentSections(rfq, {
      vendorId,
      quotationsUnsealed: true,
    });
    const profileDocs = (vendorProfileDocs ?? []).map((doc) =>
      normalizeDocument(doc, { source: "Company profile" }),
    );
    if (profileDocs.length) {
      sections.push({
        key: "company",
        title: "Company credentials",
        description: "Registration and compliance documents on your vendor profile.",
        documents: profileDocs,
      });
    }
    return sections;
  }, [rfq, vendorId, vendorProfileDocs]);

  if (isLoading) {
    return (
      <AppLayout>
        <PageShell title="RFQ Details" backPath={VENDOR_ROUTES.allBids}>
          <LoadingState tip="Loading RFQ..." />
        </PageShell>
      </AppLayout>
    );
  }

  if (error || !rfq) {
    return (
      <AppLayout>
        <PageShell title="RFQ Details" backPath={VENDOR_ROUTES.allBids}>
          <EmptyState
            description="Failed to load RFQ"
            actionLabel="Back"
            onAction={() => navigate(VENDOR_ROUTES.allBids)}
          />
        </PageShell>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title={rfq.title}
        subtitle={subtitleParts}
        backPath={VENDOR_ROUTES.allBids}
        extra={
          <Flex vertical align="flex-end" gap={4}>
            {canSubmit && saveStatusLabel && (
              <Text
                type={
                  saveStatus === "failed"
                    ? "danger"
                    : saveStatus === "saving"
                      ? "secondary"
                      : "success"
                }
              >
                {saveStatusLabel}
                {isDirty && saveStatus !== "saving" ? " · Unsaved changes" : ""}
              </Text>
            )}
            <Space wrap>
              {canWithdraw && (
                <Button danger onClick={() => setWithdrawOpen(true)}>
                  Withdraw Quotation
                </Button>
              )}
            </Space>
          </Flex>
        }
      >
        {validationErrors.length > 0 && (
          <Alert
            type="error"
            showIcon
            closable
            onClose={() => setValidationErrors([])}
            style={{ marginBottom: 16 }}
            title="Complete the quotation before submitting"
            description={
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {validationErrors.map((msg) => (
                  <li key={msg}>{msg}</li>
                ))}
              </ul>
            }
          />
        )}
        {pendingPriceRevision && revisionBlocked && (
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: 16 }}
            title="Price revision closed"
            description={`This RFQ is now ${
              RFQ_STATUS_META[rfq?.status]?.label ?? rfq?.status ?? "updated"
            }. You can no longer submit revised pricing here. Contact the buyer if a new revision is needed.`}
          />
        )}
        {pendingPriceRevision && canSubmit && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 16 }}
            title="Price revision requested"
            description={
              <>
                The buyer has requested a revised commercial offer
                {pendingPriceRevision.reasonText
                  ? `: ${pendingPriceRevision.reasonText}`
                  : "."}
                {pendingPriceRevision.respondBy
                  ? ` Respond by ${formatDateTime(pendingPriceRevision.respondBy)}.`
                  : ""}{" "}
                Update your line pricing and commercial terms below, then click{" "}
                <Text strong>Submit revised pricing</Text>.
              </>
            }
            action={
              activeTab !== "quotation" ? (
                <Button
                  size="small"
                  type="primary"
                  onClick={() => handleTabChange("quotation")}
                >
                  Open quotation
                </Button>
              ) : null
            }
          />
        )}
        {rfq ? <RfqCountdowns rfq={rfq} variant="banner" /> : null}
        <Tabs
          activeKey={activeTab}
          onChange={handleTabChange}
          items={[
            {
              key: "overview",
              label: "Overview",
              children: (
                <Space orientation="vertical" size={16} style={{ width: "100%" }}>
                  <Card title="RFQ Overview" style={{ borderRadius: 12 }}>
                    <Descriptions column={{ xs: 1, md: 2 }} bordered size="small">
                      <Descriptions.Item label="Status">
                        <StatusBadge status={rfq.status} />
                      </Descriptions.Item>
                      {outcomeLabel &&
                        ["Awarded", "Not Selected"].includes(outcomeLabel) && (
                          <Descriptions.Item label="Award status">
                            {outcomeLabel}
                          </Descriptions.Item>
                        )}
                      {rfq.responseSummary && (
                        <Descriptions.Item label="Responses">
                          {rfq.responseSummary.quotationsSubmittedCount} of{" "}
                          {rfq.responseSummary.invitedVendorCount} invited vendors
                          responded
                        </Descriptions.Item>
                      )}
                      <Descriptions.Item label="Category">
                        {rfq.category}
                      </Descriptions.Item>
                      <Descriptions.Item label="Department">
                        {rfq.requestingDept}
                      </Descriptions.Item>
                      <Descriptions.Item label="Deadline">
                        {formatDateTime(rfq.submissionDeadline)}
                      </Descriptions.Item>
                      <Descriptions.Item label="Expected delivery">
                        {formatDate(rfq.expectedDelivery)}
                      </Descriptions.Item>
                      <Descriptions.Item label="Currency">
                        {rfq.currency}
                      </Descriptions.Item>
                      <Descriptions.Item label="RFQ documents">
                        {(rfq.attachments ?? []).length} buyer file(s)
                      </Descriptions.Item>
                      <Descriptions.Item label="Description" span={2}>
                        {rfq.description || "—"}
                      </Descriptions.Item>
                    </Descriptions>
                  </Card>

                  <Card
                    title="Required submission documents"
                    style={{ borderRadius: 12 }}
                  >
                    <VendorSubmissionRequirements
                      rfq={rfq}
                      commercialDocs={commercialDocs}
                      showUploadStatus={Boolean(ownQuotation)}
                    />
                  </Card>

                  {ownQuotation && (
                    <Card title="Your Quotation" style={{ borderRadius: 12 }}>
                      <Flex align="center" gap={12} wrap="wrap" style={{ marginBottom: 12 }}>
                        <Tag color={quotationStatusColor(ownQuotation.status)}>
                          {quotationStatusLabel(ownQuotation.status)}
                        </Tag>
                        <Text type="secondary">Version {ownQuotation.version}</Text>
                        {ownQuotation.updatedAt && (
                          <Text type="secondary">
                            Updated {formatDateTime(ownQuotation.updatedAt)}
                          </Text>
                        )}
                      </Flex>
                      <Descriptions column={{ xs: 1, md: 3 }} size="small">
                        <Descriptions.Item label="Subtotal">
                          {formatCurrency(quotationTotals.subtotal, rfq.currency)}
                        </Descriptions.Item>
                        <Descriptions.Item label="GST">
                          {formatCurrency(quotationTotals.gst, rfq.currency)}
                        </Descriptions.Item>
                        <Descriptions.Item label="Grand Total">
                          <Text strong>
                            {formatCurrency(
                              ownQuotation.grandTotal ?? quotationTotals.grandTotal,
                              rfq.currency,
                            )}
                          </Text>
                        </Descriptions.Item>
                        {ownQuotation.deliveryLeadDays != null && (
                          <Descriptions.Item label="Delivery lead">
                            {ownQuotation.deliveryLeadDays} days
                          </Descriptions.Item>
                        )}
                        {ownQuotation.paymentTerms && (
                          <Descriptions.Item label="Payment terms">
                            {ownQuotation.paymentTerms}
                          </Descriptions.Item>
                        )}
                        {ownQuotation.commercialRemarks && (
                          <Descriptions.Item label="Remarks" span={3}>
                            {ownQuotation.commercialRemarks}
                          </Descriptions.Item>
                        )}
                      </Descriptions>
                    </Card>
                  )}

                  <Card title="RFQ Line Items" style={{ borderRadius: 12 }}>
                    <AppTable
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
                </Space>
              ),
            },
            {
              key: "quotation",
              label: "Quotation",
              children:
                !canSubmit && !ownQuotation && !pendingPriceRevision ? (
                <EmptyState description="Quotation submission is not available for this RFQ status." />
              ) : (
                <VendorQuoteSubmission
                  rfq={rfq}
                  ownQuotation={ownQuotation}
                  canSubmit={canSubmit}
                  isPriceRevisionMode={isPriceRevisionMode}
                  pendingPriceRevision={pendingPriceRevision}
                  lineItems={lineItems}
                  onLineItemsChange={handleLineItemsChange}
                  form={form}
                  commercialDocs={commercialDocs}
                  onCommercialDocsChange={handleCommercialDocsChange}
                  onSaveDraft={() => handleSubmit(true)}
                  onSubmit={() => handleSubmit(false)}
                  onSubmitRevision={() => handleSubmit(false)}
                  submitting={submitting || saveStatus === "saving"}
                  showValidationErrors={validationErrors.length > 0}
                  lastSavedAt={
                    lastSavedAt ? formatDateTime(lastSavedAt) : undefined
                  }
                  onFormChange={() => markDirty()}
                  onFileRemove={handleFileRemove}
                  onUploadComplete={linkQuotationDocument}
                  onReplaceComplete={replaceLinkedQuotationDocument}
                />
              ),
            },
            {
              key: "documents",
              label: "RFQ documents",
              children: (
                <DocumentList
                  sections={documentSections}
                  emptyDescription="No RFQ or reference documents available"
                />
              ),
            },
            {
              key: "clarifications",
              label: "Clarifications",
              children: (
                <Space orientation="vertical" size={16} style={{ width: "100%" }}>
                  {canAskClarification && (
                    <Card title="Ask Clarification" style={{ borderRadius: 12 }}>
                      <Input.TextArea
                        rows={3}
                        value={clarificationText}
                        onChange={(e) => setClarificationText(e.target.value)}
                        placeholder="Ask the buyer a private question about this RFQ..."
                      />
                      <Button
                        type="primary"
                        style={{ marginTop: 12 }}
                        loading={askingClarification}
                        onClick={handleAskClarification}
                      >
                        Submit Question
                      </Button>
                    </Card>
                  )}
                  <Card title="Your Clarifications" style={{ borderRadius: 12 }}>
                    <AppTable
                      rowKey="id"
                      size="small"
                      pagination={false}
                      dataSource={rfq.clarifications ?? []}
                      locale={{
                        emptyText: (
                          <EmptyState description="No clarification threads yet" />
                        ),
                      }}
                      columns={[
                        { title: "Question", dataIndex: "questionText" },
                        {
                          title: "Answer",
                          dataIndex: "answerText",
                          render: (v) => v || "Pending",
                        },
                        { title: "Status", dataIndex: "status" },
                      ]}
                    />
                  </Card>
                </Space>
              ),
            },
            ...(vendorLeaderboardOn
              ? [
                  {
                    key: "results",
                    label: "Ranking & Results",
                    children: <VendorRankingResults rfqId={id} />,
                  },
                ]
              : []),
          ]}
        />

        <Modal
          title="Withdraw Quotation"
          open={withdrawOpen}
          onCancel={() => {
            setWithdrawOpen(false);
            withdrawForm.resetFields();
          }}
          onOk={() => withdrawForm.submit()}
          confirmLoading={withdrawing}
          okText="Withdraw"
          okButtonProps={{ danger: true }}
        >
          <Form form={withdrawForm} layout="vertical" onFinish={handleWithdraw}>
            <Form.Item
              name="reason"
              label="Reason for withdrawal"
              rules={[
                { required: true, message: "Please provide a reason" },
                { min: 1, max: 500, message: "Reason must be 1–500 characters" },
              ]}
            >
              <TextArea
                rows={3}
                placeholder="Why are you withdrawing this quotation?"
                maxLength={500}
                showCount
              />
            </Form.Item>
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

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
  Modal,
  Space,
  Tabs,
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
  useGetRfqQuery,
  useSubmitQuotationMutation,
  useWithdrawQuotationMutation,
  useAcceptPriceOfferMutation,
  useDeclinePriceOfferMutation,
} from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatDate, formatDateTime, formatCurrency } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import Helpers from "@helpers/common";
import { RFQ_STATUS_META } from "@contracts/rfq.js";
import { buildRfqDocumentSections, resolveVendorDocumentConfig } from "@utils/documents";
import {
  buildSubmitQuotationPayload,
  validateQuotationForSubmit,
} from "@utils/vendor/format";
import { vendorOutcomeLabel, isSealedMode } from "@utils/rfq/visibility";
import { AwardStatusTag } from "@utils/evaluation/display";
import useEntityRoom from "@hooks/useEntityRoom";
import VendorRankingResults from "@components/Vendor/RankingResults";
import VendorQuoteSubmission from "@components/Vendor/VendorQuoteSubmission";
import {
  mergeQuotationDocumentState,
  syncQuotationDocuments,
} from "@utils/vendor/quotationDocuments";
import { resolveVendorQuotationAccess } from "@utils/vendor/quotationAccess";
import { resolveCommercialComparisonConfig } from "@utils/rfq/commercial-comparison";
import { hasPlanFeature } from "@utils/auth/roles";

const { Text } = Typography;
const { TextArea } = Input;

function ownQuotationFromRfq(rfq) {
  const quotes = rfq?.quotations ?? [];
  if (!quotes.length) return null;
  return (
    quotes.find((q) => ["SUBMITTED", "REVISED"].includes(q.status)) ??
    quotes.find((q) => q.status === "DRAFT") ??
    quotes[0]
  );
}

export default function VendorBidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const notify = useNotifier();
  const { skipQuery, vendorId, user } = useVendorAuth();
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

  const resolvedTab =
    tabParam === "ranking"
      ? "results"
      : tabParam === "clarifications"
        ? "overview"
        : tabParam;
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
  const [acceptPriceOffer, { isLoading: acceptingOffer }] =
    useAcceptPriceOfferMutation();
  const [declinePriceOffer, { isLoading: decliningOffer }] =
    useDeclinePriceOfferMutation();
  const [addQuotationDocument] = useAddQuotationDocumentMutation();
  const [deleteQuotationDocument] = useDeleteQuotationDocumentMutation();
  const [replaceQuotationDocument] = useReplaceQuotationDocumentMutation();
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawForm] = Form.useForm();

  const ownQuotation = useMemo(
    () => ownQuotationFromRfq(rfq),
    [rfq],
  );

  const pendingPriceRevision = useMemo(
    () =>
      (rfq?.priceRevisions ?? []).find(
        (row) => row.vendorId === vendorId && row.status === "PENDING",
      ),
    [rfq?.priceRevisions, vendorId],
  );

  const { canSubmit, isPriceRevisionMode, revisionBlocked } = useMemo(() => {
    const access = resolveVendorQuotationAccess(
      rfq,
      ownQuotation,
      pendingPriceRevision,
    );
    const planAllowsBid = hasPlanFeature(user, "bidSubmission");
    return {
      ...access,
      canSubmit: planAllowsBid && access.canSubmit,
    };
  }, [rfq, ownQuotation, pendingPriceRevision, user]);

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

  const pricingConfig = useMemo(
    () => resolveCommercialComparisonConfig(rfq?.commercialComparisonMode),
    [rfq?.commercialComparisonMode],
  );
  const { includesFreight, unitPriceIncludesGst } = pricingConfig;
  const pricingBasisPayload = useMemo(
    () => ({ includesFreight, unitPriceIncludesGst }),
    [includesFreight, unitPriceIncludesGst],
  );

  const canWithdraw =
    rfq?.status === "OPEN" &&
    ownQuotation &&
    ["SUBMITTED", "REVISED", "DRAFT"].includes(ownQuotation.status);

  const hydrateKey = `${rfq?.id ?? ""}:${rfq?.commercialComparisonMode ?? ""}:${ownQuotation?.id ?? "new"}`;
  const hydratedKeyRef = useRef("");

  React.useEffect(() => {
    if (!rfq?.lineItems?.length) return;
    const roundChanged = hydratedKeyRef.current !== hydrateKey;
    if (!roundChanged && isDirty) return;
    hydratedKeyRef.current = hydrateKey;
    const lineIncludesFreight = pricingConfig.includesFreight;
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
          requestedQuantity: item.quantity,
          uom: item.uom,
          unitPrice: Number(existingLine?.unitPrice) || 0,
          gstPercent: Number(existingLine?.gstPercent ?? 18),
          discountPercent: Number(existingLine?.discountPercent ?? 0),
          freightAmount: lineIncludesFreight
            ? Number(existingLine?.freightAmount ?? 0)
            : undefined,
          warrantyMonths: existingLine?.warrantyMonths ?? undefined,
          brandOffered: existingLine?.brandOffered ?? "",
          lineRemarks: existingLine?.lineRemarks ?? "",
        };
      }),
    );
    setCommercialDocs(
      mergeQuotationDocumentState([], ownQuotation?.documents ?? []),
    );
    setIsDirty(false);
    setValidationErrors([]);
    if (ownQuotation?.updatedAt) {
      setLastSavedAt(new Date(ownQuotation.updatedAt));
    } else {
      setLastSavedAt(null);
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
      isTechnicallyCompliant: ownQuotation?.isTechnicallyCompliant ?? undefined,
      technicalComplianceNote:
        ownQuotation?.technicalComplianceNote ?? undefined,
    });
  }, [hydrateKey, rfq?.lineItems, ownQuotation?.id, ownQuotation, form, isDirty, pricingConfig.includesFreight]);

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
          const quote = ownQuotationFromRfq(refreshed.data);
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
    [addQuotationDocument, id, refetch, notify],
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
      if (!canSubmit || isSavingRef.current) return false;
      isSavingRef.current = true;
      setSaveStatus("saving");
      try {
        const values = form.getFieldsValue();
        const payload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: true,
          pricingBasis: pricingBasisPayload,
        });
        await submitQuotation({ rfqId: id, ...payload }).unwrap();
        const refreshed = await refetch();
        const quote = ownQuotationFromRfq(refreshed.data);
        await persistQuotationDocuments(quote?.documents ?? []);
        setSaveStatus("saved");
        setLastSavedAt(new Date());
        setIsDirty(false);
        if (!silent) {
          notify("success", {
            message: ["SUBMITTED", "REVISED"].includes(ownQuotation?.status)
              ? "Progress saved"
              : "Quotation saved as draft",
          });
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
    [canSubmit, form, lineItems, id, submitQuotation, notify, refetch, persistQuotationDocuments, ownQuotation?.status, pricingBasisPayload],
  );

  useEffect(() => {
    if (!canSubmit || !isDirty || ["SUBMITTED", "REVISED"].includes(ownQuotation?.status)) {
      return undefined;
    }
    autoSaveTimerRef.current = setInterval(() => {
      saveDraft({ silent: true });
    }, 45000);
    return () => {
      if (autoSaveTimerRef.current) clearInterval(autoSaveTimerRef.current);
    };
  }, [canSubmit, isDirty, ownQuotation?.status, saveDraft]);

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
    if (asDraft) {
      if (isPriceRevisionMode) {
        notify("error", {
          message: "Submit revised pricing in one step",
          description: "A buyer's price revision request cannot be saved as a draft.",
        });
        return;
      }
      await saveDraft();
      return;
    }

    let values;
    try {
      values = await form.validateFields();
    } catch {
      notify("error", {
        message: "Complete required fields before submitting",
        description: "Check the highlighted commercial terms.",
      });
      return;
    }

    const errors = validateQuotationForSubmit(lineItems, values, {
      commercialDocs,
      requiredDocTypes: docConfig.requiredTypes,
      rfqLineCount: rfq?.lineItems?.length ?? 0,
      requireTechnicalBid: Boolean(rfq?.requireTechnicalBid),
      requireLinkedDocs: true,
      pricingBasis: pricingBasisPayload,
    });
    setValidationErrors(errors);
    if (errors.length) {
      notify("error", {
        message: "Complete required fields before submitting",
        description: errors[0],
      });
      return;
    }

    try {
      setValidationErrors([]);
      setSaveStatus("saving");

      if (isPriceRevisionMode) {
        // Price revision must finalize in one step — an intermediate draft save
        // downgrades status to DRAFT and blocks the final submit on the backend.
        await persistQuotationDocuments(ownQuotation?.documents ?? []);
        const revisionPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: false,
          pricingBasis: pricingBasisPayload,
        });
        await submitQuotation({ rfqId: id, ...revisionPayload }).unwrap();
      } else {
        // 1) Create/update draft quotation (pricing JSON only)
        const draftPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: true,
          pricingBasis: pricingBasisPayload,
        });
        await submitQuotation({ rfqId: id, ...draftPayload }).unwrap();
        let refreshed = await refetch();
        let quote = ownQuotationFromRfq(refreshed.data);

        // 2) Register uploaded document URLs against the quotation
        await persistQuotationDocuments(quote?.documents ?? []);
        refreshed = await refetch();
        quote = ownQuotationFromRfq(refreshed.data);

        // 3) Finalize submission — status flips only after documents are linked
        const finalPayload = buildSubmitQuotationPayload(lineItems, {
          ...values,
          asDraft: false,
          pricingBasis: pricingBasisPayload,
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

  const handleAcceptOffer = async () => {
    if (!pendingPriceRevision?.id) return;
    try {
      await acceptPriceOffer({
        rfqId: id,
        revisionId: pendingPriceRevision.id,
      }).unwrap();
      notify("success", {
        message: "Offer accepted",
        description: "Your quotation was updated to the buyer's offered price.",
      });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Could not accept offer",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleDeclineOffer = () => {
    if (!pendingPriceRevision?.id) return;
    Modal.confirm({
      title: "Decline this price offer?",
      content:
        "Your current quotation stays unchanged. The buyer will be notified.",
      okText: "Decline offer",
      okButtonProps: { danger: true, loading: decliningOffer },
      onOk: async () => {
        try {
          await declinePriceOffer({
            rfqId: id,
            revisionId: pendingPriceRevision.id,
          }).unwrap();
          notify("success", { message: "Offer declined" });
          refetch();
        } catch (err) {
          notify("error", {
            message: "Could not decline offer",
            description: Helpers.errorHandler(err?.data ?? err),
          });
          throw err;
        }
      },
    });
  };

  const outcomeLabel = useMemo(
    () => vendorOutcomeLabel(rfq, vendorId),
    [rfq, vendorId],
  );

  const subtitleParts = useMemo(() => {
    if (!rfq) return "";
    const parts = [rfq.rfqCode];
    if (rfq.responseSummary && !isSealedMode(rfq)) {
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
    return buildRfqDocumentSections(rfq, {
      vendorId,
      quotationsUnsealed: true,
    });
  }, [rfq, vendorId]);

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
        {pendingPriceRevision && canSubmit && pendingPriceRevision.offeredAmount != null ? (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            title="Buyer offered a price"
            description={
              <>
                The buyer offered{" "}
                <Text strong>
                  {formatCurrency(
                    pendingPriceRevision.offeredAmount,
                    rfq?.currency ?? "INR",
                  )}
                </Text>
                {pendingPriceRevision.reasonText
                  ? ` — ${pendingPriceRevision.reasonText}`
                  : "."}
                {pendingPriceRevision.respondBy
                  ? ` Respond by ${formatDateTime(pendingPriceRevision.respondBy)}.`
                  : " "}
                Accept to update your quote to this amount, decline to keep your
                current quote, or submit revised pricing as a counter-offer.
              </>
            }
            action={
              <Space wrap>
                <Button
                  type="primary"
                  loading={acceptingOffer}
                  disabled={decliningOffer}
                  onClick={handleAcceptOffer}
                >
                  Accept offer
                </Button>
                <Button
                  loading={decliningOffer}
                  disabled={acceptingOffer}
                  onClick={handleDeclineOffer}
                >
                  Decline
                </Button>
                {activeTab !== "quotation" ? (
                  <Button onClick={() => handleTabChange("quotation")}>
                    Counter-offer
                  </Button>
                ) : null}
              </Space>
            }
          />
        ) : null}
        {pendingPriceRevision && canSubmit && pendingPriceRevision.offeredAmount == null ? (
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
        ) : null}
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
                            <AwardStatusTag status={outcomeLabel} />
                          </Descriptions.Item>
                        )}
                      {rfq.responseSummary && !isSealedMode(rfq) && (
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
                      <Descriptions.Item label="Location">
                        {rfq.deliveryLocation || "—"}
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

                  <Card title="RFQ Line Items" style={{ borderRadius: 12 }}>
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
                </Space>
              ),
            },
            {
              key: "quotation",
              label: "Quotation",
              children:
                rfq.status === "PUBLISHED" && !ownQuotation ? (
                <EmptyState description="Bidding is not open yet. Review Overview and RFQ documents. You can submit a quotation once the buyer opens bidding." />
              ) : !canSubmit && !ownQuotation && !pendingPriceRevision ? (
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
                <Space orientation="vertical" size={16} style={{ width: "100%" }}>
                  <Alert
                    type="info"
                    showIcon
                    title="Buyer RFQ package"
                    description="These are files the buyer attached to this RFQ. Upload your bid files on the Quotation tab."
                  />
                  <DocumentList
                    sections={documentSections}
                    emptyDescription="No RFQ documents have been attached yet"
                  />
                </Space>
              ),
            },
            ...(vendorLeaderboardOn
              ? [
                  {
                    key: "results",
                    label: "Ranking & Results",
                    children: <VendorRankingResults rfqId={id} rfq={rfq} />,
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

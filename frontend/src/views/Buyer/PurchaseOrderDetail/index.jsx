import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Col,
  DatePicker,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Progress,
  Row,
  Space,
  Steps,
  Switch,
  Tooltip,
  Typography,
  Upload,
  Tag,
} from "antd";
import SearchableSelect from "@components/common/SearchableSelect";
import { InboxOutlined, DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import DocumentList from "@components/common/DocumentList";
import PoAddressSection from "@components/Buyer/PoAddressSection";
import PoReadinessPanel from "@components/Buyer/PoReadinessPanel";
import BudgetImpactModal from "@components/Buyer/BudgetImpactModal";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useAddPurchaseOrderDocumentMutation,
  useAmendPurchaseOrderMutation,
  useApprovePurchaseOrderMutation,
  useCancelPurchaseOrderMutation,
  useDeletePurchaseOrderDocumentMutation,
  useGetPurchaseOrderQuery,
  useIssuePurchaseOrderMutation,
  useLazyGetPoBudgetPreviewQuery,
  useMarkPurchaseOrderDeliveredMutation,
  useRejectPurchaseOrderMutation,
  useSubmitPurchaseOrderApprovalMutation,
  useUpdatePurchaseOrderDocumentMutation,
  useUpdatePurchaseOrderMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useUpload from "@hooks/useUpload";
import {
  formatCurrency,
  formatDate,
  formatDateTime,
} from "@utils/buyer/format";
import { downloadPurchaseOrderPdf } from "@utils/downloadExport";
import {
  formatPoAddressLines,
  poAddressFormValues,
} from "@utils/buyer/poAddress";
import {
  allowedUploadTypes,
  defaultSendToVendor,
  isOfficialPoDocument,
  isVendorVisiblePoDocument,
  splitPoDocuments,
} from "@utils/buyer/poDocuments";
import {
  DEFAULT_PO_TERMS,
  PO_PAYMENT_TERMS,
  resolvePoTerms,
} from "@utils/buyer/poTerms";
import TermsClausesEditor, {
  TermsClausesDisplay,
} from "@components/common/TermsClausesEditor";
import {
  PO_SECTION_IDS,
  scrollToPoSection,
  evaluatePoFormCompleteness,
  missingLabelsForKeys,
  LIVE_PO_REQUIREMENTS,
} from "@utils/buyer/poCompleteness";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  budgetStatusMeta,
  formatBudgetPeriod,
} from "@utils/buyer/budget";
import { normalizeDocument } from "@utils/documents";
import Helpers from "@helpers/common";

const { Text } = Typography;
const { Dragger } = Upload;

const TRACK_STEPS = [
  { key: "DRAFT", title: "Draft" },
  { key: "PENDING_APPROVAL", title: "Review" },
  { key: "APPROVED", title: "PO Ready" },
  { key: "ISSUED", title: "Sent" },
  { key: "ACKNOWLEDGED", title: "Acknowledged" },
  { key: "DELIVERED", title: "Delivered" },
];

function AddressReadout({ title, lines }) {
  return (
    <Card title={title} style={{ borderRadius: 12, height: "100%" }}>
      {lines.length ? (
        lines.map((line) => (
          <div key={line}>
            <Text>{line}</Text>
          </div>
        ))
      ) : (
        <Text type="secondary">Not set</Text>
      )}
    </Card>
  );
}

function lineTotal(row) {
  const qty = Number(row.quantity ?? 0);
  const price = Number(row.unitPrice ?? 0);
  const disc = Number(row.discountPercent ?? 0);
  const gst = Number(row.gstPercent ?? 0);
  const base = qty * price * (1 - disc / 100);
  return Math.round(base + base * (gst / 100));
}

export default function BuyerPurchaseOrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canAdminRfqActions, canManageLifecycle } = useBuyerAuth();
  const [form] = Form.useForm();
  const [docType, setDocType] = useState("Annexure");
  const [sendToVendor, setSendToVendor] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [deliverOpen, setDeliverOpen] = useState(false);
  const [budgetPreview, setBudgetPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [reasonText, setReasonText] = useState("");
  const {
    data: po,
    isLoading,
    error,
    refetch,
  } = useGetPurchaseOrderQuery(id, {
    skip: skipQuery || !id,
  });
  const [updatePo, { isLoading: saving }] = useUpdatePurchaseOrderMutation();
  const [submitApproval, { isLoading: submitting }] =
    useSubmitPurchaseOrderApprovalMutation();
  const [approvePo, { isLoading: approving }] =
    useApprovePurchaseOrderMutation();
  const [rejectPo, { isLoading: rejecting }] = useRejectPurchaseOrderMutation();
  const [issuePo, { isLoading: issuing }] = useIssuePurchaseOrderMutation();
  const [amendPo, { isLoading: amending }] = useAmendPurchaseOrderMutation();
  const [cancelPo, { isLoading: cancelling }] =
    useCancelPurchaseOrderMutation();
  const [markDelivered, { isLoading: delivering }] =
    useMarkPurchaseOrderDeliveredMutation();
  const [fetchBudgetPreview] = useLazyGetPoBudgetPreviewQuery();
  const [addDocument, { isLoading: addingDoc }] =
    useAddPurchaseOrderDocumentMutation();
  const [updateDocument] = useUpdatePurchaseOrderDocumentMutation();
  const [deleteDocument] = useDeletePurchaseOrderDocumentMutation();
  const { upload, uploading } = useUpload("po");

  const showProcurementGstRate = po?.origin !== "IRAVYA" || (po?.lineItems ?? []).some((line) => Number(line.gstPercent ?? 0) > 0
    || line.taxClassification || line.taxRuleCode || line.isTaxExempt != null);
  const showProcurementGstTreatment = po?.origin === "IRAVYA" && !showProcurementGstRate
    && (po?.lineItems ?? []).some((line) => line.gstInclusive != null);
  const workflow = po?.workflow ?? {};
  const canEdit = Boolean(workflow.canEdit);
  const currency = po?.rfq?.currency ?? po?.currency ?? "INR";
  const watchedLines = Form.useWatch("lineItems", form) ?? po?.lineItems ?? [];
  const watchedForm = Form.useWatch([], form);

  const activeMissingKeys = useMemo(() => {
    if (!po) return [];
    if (canEdit) {
      const values = watchedForm ?? poAddressFormValues(po);
      return evaluatePoFormCompleteness(values, po);
    }
    return (po.missingInformation ?? []).map((item) => item.key);
  }, [po, canEdit, watchedForm]);

  const activeMissingItems = useMemo(
    () => missingLabelsForKeys(activeMissingKeys, LIVE_PO_REQUIREMENTS),
    [activeMissingKeys],
  );

  useEffect(() => {
    if (!po) return;
    const base = poAddressFormValues(po);
    if (!po.billingCompanyName && po.platformCompanyName) {
      base.billingCompanyName = po.platformCompanyName;
    }
    if (!po.shippingAddress && !po.billingAddress && po.rfq?.deliveryLocation) {
      base.shippingAddress = po.rfq.deliveryLocation;
      base.shippingSameAsBilling = false;
    }
    form.setFieldsValue({
      ...base,
      expectedDeliveryDate: po.expectedDeliveryDate
        ? dayjs(po.expectedDeliveryDate)
        : po.rfq?.expectedDelivery
          ? dayjs(po.rfq.expectedDelivery)
          : null,
      validUntil: po.validUntil ? dayjs(po.validUntil) : null,
    });
  }, [po, form]);

  useEffect(() => {
    if (!po?.status) return;
    const types = allowedUploadTypes({ actor: "BUYER", status: po.status });
    if (!types.includes(docType) && types[0]) {
      setDocType(types[0]);
      setSendToVendor(defaultSendToVendor(types[0]));
    }
  }, [po?.status, docType]);

  const stepIndex = useMemo(() => {
    if (!po || po.status === "CANCELLED" || po.status === "SUPERSEDED")
      return -1;
    const idx = TRACK_STEPS.findIndex((step) => step.key === po.status);
    if (idx >= 0) return idx;
    if (po.status === "ISSUED") return 3;
    return 0;
  }, [po]);

  const payloadFromForm = async () => {
    const values = await form.validateFields();
    const lineItems = (values.lineItems ?? []).map((line) => ({
      id: line.id,
      rfqLineItemId: line.rfqLineItemId,
      itemName: line.itemName,
      quantity: Number(line.quantity),
      uom: line.uom,
      unitPrice: Number(line.unitPrice),
      gstPercent: po?.origin === "IRAVYA" && !showProcurementGstRate ? 0 : Number(line.gstPercent ?? 0),
      discountPercent: Number(line.discountPercent ?? 0),
      warrantyMonths: line.warrantyMonths,
    }));
    return {
      ...values,
      expectedDeliveryDate: values.expectedDeliveryDate
        ? values.expectedDeliveryDate.toISOString()
        : null,
      validUntil: values.validUntil ? values.validUntil.toISOString() : null,
      lineItems: lineItems.length ? lineItems : undefined,
    };
  };

  const focusPoField = (fieldName) => {
    form.focus?.(fieldName);
  };

  const handleFormError = (err) => {
    const first = err?.errorFields?.[0];
    if (first?.name?.length) {
      const field = first.name[0];
      if (
        String(field).startsWith("billing") ||
        String(field).startsWith("shipping")
      ) {
        scrollToPoSection(PO_SECTION_IDS.addresses);
      } else if (field === "paymentTerms" || field === "expectedDeliveryDate") {
        scrollToPoSection(PO_SECTION_IDS.commercial);
      } else if (field === "termsAndConditions") {
        scrollToPoSection(PO_SECTION_IDS.terms);
      }
      form.scrollToField(first.name, { behavior: "smooth", block: "center" });
    }
  };

  const handleSave = async () => {
    try {
      await updatePo({ id, ...(await payloadFromForm()) }).unwrap();
      notify("success", {
        message: "Draft saved",
        description:
          "Changes are saved. The vendor is notified only when you send the PO.",
      });
      refetch();
    } catch (err) {
      if (err?.errorFields) {
        handleFormError(err);
        return;
      }
      notify("error", {
        message: "Save failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleSubmit = async () => {
    if (canEdit) {
      try {
        await updatePo({ id, ...(await payloadFromForm()) }).unwrap();
        // Let the update's tag invalidation settle before submitting. Otherwise
        // an in-flight DRAFT read can finish after the submit response and
        // overwrite the PENDING_APPROVAL view in the query cache.
        await refetch().unwrap();
      } catch (err) {
        if (err?.errorFields) {
          handleFormError(err);
          notify("error", {
            message: "Complete required fields",
            description:
              "Fix the highlighted fields before submitting for approval.",
          });
          return;
        }
        notify("error", {
          message: "Save failed",
          description: Helpers.errorHandler(err?.data ?? err),
        });
        return;
      }
    }
    try {
      const result = await submitApproval(id).unwrap();
      notify("success", {
        message:
          result?.status === "APPROVED"
            ? "PO ready to send"
            : "Submitted for approval",
        description:
          result?.status === "APPROVED"
            ? "All required fields are complete. You can now send this PO to the vendor."
            : "An approver will review this PO before it can be sent.",
      });
      await refetch().unwrap();
    } catch (err) {
      notify("error", {
        message: "Submit failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleApprove = async () => {
    try {
      await approvePo(id).unwrap();
      notify("success", { message: "Purchase order approved" });
      await refetch();
    } catch (err) {
      notify("error", {
        message: "Approval failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleReject = () => {
    setReasonText("");
    setRejectOpen(true);
  };

  const confirmReject = async () => {
    const reason = reasonText.trim();
    if (reason.length < 3) {
      notify("error", { message: "Enter a rejection reason" });
      return;
    }
    try {
      await rejectPo({ id, reason }).unwrap();
      setRejectOpen(false);
      notify("success", {
        message: "Returned to draft. The vendor was not notified.",
      });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Reject failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleIssue = async (budgetPayload = {}) => {
    try {
      if (po.status === "DRAFT") {
        if (canEdit) {
          await updatePo({ id, ...(await payloadFromForm()) }).unwrap();
        }
        const submitted = await submitApproval(id).unwrap();
        if (submitted?.status !== "APPROVED") {
          setSendOpen(false);
          notify("success", {
            message: "Submitted for approval",
            description:
              "Send to vendor is available after this PO is approved.",
          });
          refetch();
          return;
        }
      }
      const budget =
        budgetPayload.deduct === false
          ? { deduct: false }
          : {
              deduct: true,
              acknowledgeOverBudget: budgetPayload.acknowledgeOverBudget,
              note: budgetPayload.note,
            };
      const result = await issuePo({ id, budget }).unwrap();
      setSendOpen(false);
      const postSendType = allowedUploadTypes({ actor: "BUYER", status: "ISSUED" })[0];
      if (postSendType) {
        setDocType(postSendType);
        setSendToVendor(defaultSendToVendor(postSendType));
      }
      notify("success", {
        message: "Purchase order sent",
        description: result?.emailSent
          ? "The vendor was notified in the portal and by email."
          : result?.emailQueued
            ? "The vendor can see this PO in the portal. Email notification is queued for delivery."
            : "The vendor can see this PO in the portal. No email notification was queued.",
      });
      void refetch();
    } catch (err) {
      if (err?.errorFields) {
        handleFormError(err);
        setSendOpen(false);
        notify("error", {
          message: "Complete required fields",
          description: "Fix the checklist items before sending to the vendor.",
        });
        return;
      }
      notify("error", {
        message: "Send failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const openSendModal = async () => {
    setPreviewLoading(true);
    try {
      const preview = await fetchBudgetPreview({ id }).unwrap();
      setBudgetPreview(preview);
      setSendOpen(true);
    } catch (err) {
      notify("error", {
        message: "Could not load budget preview",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const openDeliverModal = async () => {
    setPreviewLoading(true);
    try {
      const preview = await fetchBudgetPreview({ id }).unwrap();
      setBudgetPreview(preview);
      setDeliverOpen(true);
    } catch (err) {
      notify("error", {
        message: "Could not load budget preview",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleAmend = () => {
    setReasonText("");
    setAmendOpen(true);
  };

  const confirmAmend = async () => {
    const reason = reasonText.trim();
    if (reason.length < 3) {
      notify("error", { message: "Enter a reason for the revision" });
      return;
    }
    try {
      const created = await amendPo({ id, reason }).unwrap();
      setAmendOpen(false);
      notify("success", { message: "Revision drafted. Vendor not notified." });
      if (created?.id) navigate(BUYER_ROUTES.viewPurchaseOrder(created.id));
      else refetch();
    } catch (err) {
      notify("error", {
        message: "Could not create revision",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleCancel = async () => {
    const ok = await confirmDeleteSoft({
      title: "Cancel this purchase order?",
      content: `${po.poCode} will be cancelled. This cannot be undone.`,
      okText: "Cancel PO",
    });
    if (!ok) return;
    try {
      await cancelPo(id).unwrap();
      notify("success", { message: "Purchase order cancelled" });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Cancel failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleDelivered = async (budgetPayload = {}) => {
    try {
      const finalizeSpend = budgetPayload.finalizeSpend ?? budgetPayload.deduct;
      await markDelivered({
        id,
        budget:
          finalizeSpend === false
            ? { finalizeSpend: false }
            : {
                finalizeSpend: true,
                note: budgetPayload.note,
              },
      }).unwrap();
      setDeliverOpen(false);
      notify("success", { message: "Marked as delivered" });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Update failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleDownloadPdf = async () => {
    setDownloading(true);
    try {
      await downloadPurchaseOrderPdf(
        id,
        `${po?.poCode ?? "purchase-order"}.pdf`,
      );
    } catch (err) {
      notify("error", {
        message: "Download failed",
        description: err?.message ?? "Could not download this purchase order.",
      });
    } finally {
      setDownloading(false);
    }
  };

  const handleUpload = async (file, type = docType, pack = sendToVendor) => {
    try {
      const { url } = await upload([file]);
      if (!url) return;
      await addDocument({
        id,
        documentType: type,
        displayName: file.name,
        fileUrl: url,
        mimeType: file.type,
        fileSizeBytes: file.size,
        sendToVendor: pack,
      }).unwrap();
      notify("success", {
        message: pack
          ? "Added to the vendor pack"
          : "Saved as an internal file",
      });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Upload failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleToggleVendorPack = async (record, checked) => {
    try {
      await updateDocument({
        id,
        docId: record.id,
        sendToVendor: checked,
      }).unwrap();
      refetch();
    } catch (err) {
      notify("error", {
        message: "Could not update file",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleDeleteDoc = async (record) => {
    try {
      await deleteDocument({ id, docId: record.id }).unwrap();
      notify("success", { message: "Document removed" });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Remove failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  if (isLoading) {
    return (
      <AppLayout>
        <PageShell
          title="Purchase order"
          backPath={BUYER_ROUTES.purchaseOrders}
        />
      </AppLayout>
    );
  }

  if (error || !po) {
    return (
      <AppLayout>
        <PageShell
          title="Purchase order"
          backPath={BUYER_ROUTES.purchaseOrders}
        >
          <EmptyState title="Purchase order not found" />
        </PageShell>
      </AppLayout>
    );
  }

  const lineColumns = [
    {
      title: "Item",
      key: "itemName",
      render: (_, row) => (
        <div>
          <div>{row.itemName || "—"}</div>
          {row.itemDescription ? (
            <Text
              type="secondary"
              style={{ fontSize: 12, whiteSpace: "pre-wrap" }}
            >
              {row.itemDescription}
            </Text>
          ) : null}
        </div>
      ),
    },
    {
      title: "Qty",
      render: (_, row) => `${row.quantity} ${row.uom ?? ""}`.trim(),
    },
    {
      title: "Unit price",
      dataIndex: "unitPrice",
      render: (value) => formatCurrency(value, currency),
    },
    ...(showProcurementGstRate ? [{ title: "GST %", dataIndex: "gstPercent" }] : []),
      ...(showProcurementGstTreatment ? [{ title: "GST treatment", render: (_, row) => row.gstInclusive ? "GST Inclusive" : "GST Exclusive · extra where applicable" }] : []),
    {
      title: "Line total",
      dataIndex: "lineTotal",
      render: (value) => formatCurrency(value, currency),
    },
  ];

  const paymentTermOptions = Array.from(
    new Set([...PO_PAYMENT_TERMS, po.paymentTerms].filter(Boolean)),
  ).map((value) => ({ value, label: value }));
  const { official, pack } = splitPoDocuments(po.documents ?? []);
  const sent = ["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status);
  const sendBlockedReason = !canAdminRfqActions
    ? null
    : activeMissingKeys.length
      ? "Complete all checklist items before sending"
      : po.status === "DRAFT" && workflow.approvalRequired
        ? "Submit for approval first"
        : null;
  const showSendAction =
    canAdminRfqActions && ["DRAFT", "APPROVED"].includes(po.status);
  const showReadiness =
    canAdminRfqActions &&
    !sent &&
    (canEdit ||
      workflow.canApprove ||
      workflow.canSubmit ||
      showSendAction ||
      po.status === "PENDING_APPROVAL");
  const hasWorkflowActions =
    (workflow.canSubmit && workflow.approvalRequired) ||
    workflow.canApprove ||
    workflow.selfApprovalBlockedByPolicy ||
    workflow.canReject ||
    showSendAction;
  const workflowActions = (sendSize) => (
    <Space wrap>
      {workflow.canSubmit && workflow.approvalRequired ? (
        <Button
          color="gold"
          variant="solid"
          loading={submitting || saving}
          onClick={handleSubmit}
        >
          Submit for approval
        </Button>
      ) : null}
      {workflow.canApprove ? (
        <Button
          color="green"
          variant="solid"
          loading={approving}
          onClick={handleApprove}
        >
          Approve
        </Button>
      ) : null}
      {workflow.canReject ? (
        <Button
          danger
          variant="solid"
          loading={rejecting}
          onClick={handleReject}
        >
          Reject
        </Button>
      ) : null}
      {showSendAction ? (
        <Tooltip title={sendBlockedReason}>
          <span>
            <Button
              color="primary"
              variant="solid"
              size={sendSize}
              loading={previewLoading}
              disabled={Boolean(sendBlockedReason) || previewLoading}
              onClick={openSendModal}
            >
              Send to vendor
            </Button>
          </span>
        </Tooltip>
      ) : null}
    </Space>
  );
  const uploadTypes = allowedUploadTypes({
    actor: "BUYER",
    status: po.status,
  });
  const vendorPackCount = pack.filter(isVendorVisiblePoDocument).length;
  const packTypes = uploadTypes;
  const canManageDocs =
    canAdminRfqActions &&
    po.status !== "CANCELLED" &&
    po.status !== "SUPERSEDED";

  const extra = (
    <Space wrap>
      <Button
        icon={<DownloadOutlined />}
        loading={downloading}
        onClick={handleDownloadPdf}
      >
        {po.origin === "LEGACY" ? "Download file" : "Download PDF"}
      </Button>
      {canEdit ? (
        <Button
          color="blue"
          variant="outlined"
          loading={saving}
          onClick={handleSave}
        >
          Save draft
        </Button>
      ) : null}
      {workflow.canAmend ? (
        <Button
          color="purple"
          variant="outlined"
          loading={amending}
          onClick={handleAmend}
        >
          Create revision
        </Button>
      ) : null}
      {canAdminRfqActions &&
      ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ISSUED"].includes(
        po.status,
      ) ? (
        <Button
          danger
          variant="outlined"
          loading={cancelling}
          onClick={handleCancel}
        >
          Cancel PO
        </Button>
      ) : null}
      {canManageLifecycle && (po.status === "ACKNOWLEDGED" || (po.origin === "IRAVYA" && po.status === "ISSUED")) ? (
        <Button
          color="green"
          variant="solid"
          loading={delivering || previewLoading}
          onClick={openDeliverModal}
        >
          Mark delivered
        </Button>
      ) : null}
    </Space>
  );

  return (
    <AppLayout>
      <PageShell
        title={po.poCode}
        subtitle={
          po.origin === "LEGACY"
            ? "Filed historical purchase order"
            : (po.rfq?.title ?? (po.iravyaRequest?.title ? `${po.iravyaRequest.title} · ${po.iravyaRequest.requestCode}` : "Purchase order"))
        }
        backPath={BUYER_ROUTES.purchaseOrders}
        extra={extra}
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {showReadiness ? (
            <PoReadinessPanel
              po={po}
              workflow={workflow}
              missingKeys={activeMissingKeys}
              formValues={
                canEdit ? (watchedForm ?? poAddressFormValues(po)) : null
              }
              sent={sent}
              onFixField={focusPoField}
              extraActions={workflowActions("large")}
            />
          ) : null}
          {po.rejectionReason ? (
            <Alert
              type="warning"
              showIcon
              title="Returned to draft"
              description={po.rejectionReason}
            />
          ) : null}
          {po.status === "PENDING_APPROVAL" && !canEdit ? (
            <Alert
              type="info"
              showIcon
              title="In review"
              description="Commercial fields and Terms of Purchase are locked. Reject to draft if changes are needed."
            />
          ) : null}

          <Card style={{ borderRadius: 12 }} id={PO_SECTION_IDS.vendor}>
            <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
              <Space>
                <StatusBadge status={po.status} />
                <Text strong>
                  {formatCurrency(po.netPayableAmount, currency)}
                </Text>
              </Space>
              {po.rfq?.id ? (
                <Link to={BUYER_ROUTES.bidDetail(po.rfq.id)}>
                  Open bid {po.rfq.rfqCode}
                </Link>
              ) : null}
            </Flex>
            {stepIndex >= 0 ? (
              <Steps
                size="small"
                style={{ marginTop: 20 }}
                current={stepIndex}
                items={TRACK_STEPS.map((step) => ({ title: step.title }))}
              />
            ) : null}
            <Descriptions
              bordered
              size="small"
              column={{ xs: 1, md: 2 }}
              style={{ marginTop: 16 }}
            >
              <Descriptions.Item label="Vendor">
                {po.vendorNameSnapshot ?? po.vendor?.tradingName ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Vendor GSTIN">
                {po.vendor?.gstNumber ? (
                  po.vendor.gstNumber
                ) : po.vendorId ? (
                  <Space size={8} wrap>
                    <Text type="warning">Missing</Text>
                    <Link to={BUYER_ROUTES.editVendor(po.vendorId)}>
                      Add on vendor profile
                    </Link>
                  </Space>
                ) : (
                  "—"
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Type">
                {po.origin === "LEGACY" ? "Old PO" : po.origin === "IRAVYA" ? "Iravya Procurement PO" : "Live PO"}
                {po.revisionNumber > 1 ? ` · Rev ${po.revisionNumber}` : ""}
              </Descriptions.Item>
              <Descriptions.Item label="RFQ">
                {po.rfq?.rfqCode ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Created">
                {formatDateTime(po.createdAt)}
              </Descriptions.Item>
              <Descriptions.Item label="Sent">
                {formatDate(po.issuedAt)}
              </Descriptions.Item>
              <Descriptions.Item label="Acknowledged">
                {formatDate(po.acknowledgedAt)}
              </Descriptions.Item>
              <Descriptions.Item label="Delivered">
                {formatDate(po.deliveredAt)}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          {po.budgetImpact ? (
            <Card
              style={{ borderRadius: 12 }}
              id={PO_SECTION_IDS.budget}
            >
              {(() => {
                const impact = po.budgetImpact;
                const statusMeta = budgetStatusMeta(impact.status);
                const line = impact.line;
                const planned = Number(line?.planned ?? 0);
                const committed = Number(line?.balances?.committed ?? 0);
                const spent = Number(line?.balances?.spent ?? 0);
                const avail = Number(line?.balances?.available ?? 0);
                const usedPct = planned > 0 ? Math.min(100, Math.round(((committed + spent) / planned) * 100)) : 0;
                return (
                  <Flex vertical gap={16}>
                    <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                      <Space size={8}>
                        <Tag
                          color={statusMeta.color}
                          style={{ fontSize: 13, padding: "2px 10px" }}
                        >
                          {statusMeta.label}
                        </Tag>
                        {line ? (
                          <Text type="secondary">
                            {line.department} · {line.category} · {formatBudgetPeriod(line)}
                          </Text>
                        ) : null}
                      </Space>
                      {line?.budgetId ? (
                        <Link to={BUYER_ROUTES.viewBudget(line.budgetId)}>
                          View full budget →
                        </Link>
                      ) : null}
                    </Flex>
                    {line ? (
                      <>
                        <Row gutter={[12, 12]}>
                          <Col xs={12} md={6}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#f0f5ff", border: "1px solid #d6e4ff" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Planned</Text>
                              <Text strong style={{ fontSize: 15 }}>{formatCurrency(planned, currency)}</Text>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fff7e6", border: "1px solid #ffe58f" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Committed</Text>
                              <Text strong style={{ fontSize: 15, color: "#d48806" }}>{formatCurrency(committed, currency)}</Text>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#f6ffed", border: "1px solid #b7eb8f" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Spent</Text>
                              <Text strong style={{ fontSize: 15, color: "#389e0d" }}>{formatCurrency(spent, currency)}</Text>
                            </div>
                          </Col>
                          <Col xs={12} md={6}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: avail < 0 ? "#fff2f0" : "#f6ffed", border: `1px solid ${avail < 0 ? "#ffccc7" : "#b7eb8f"}` }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Available</Text>
                              <Text strong style={{ fontSize: 15, color: avail < 0 ? "#cf1322" : "#389e0d" }}>{formatCurrency(avail, currency)}</Text>
                            </div>
                          </Col>
                        </Row>
                        <div style={{ padding: "0 2px" }}>
                          <Flex justify="space-between" style={{ marginBottom: 4 }}>
                            <Text type="secondary" style={{ fontSize: 12 }}>Budget utilization</Text>
                            <Text type="secondary" style={{ fontSize: 12 }}>{usedPct}%</Text>
                          </Flex>
                          <Progress
                            percent={usedPct}
                            showInfo={false}
                            size={["100%", 8]}
                            strokeColor={
                              usedPct > 100
                                ? { from: "#ff4d4f", to: "#cf1322" }
                                : usedPct > 80
                                  ? { from: "#faad14", to: "#d48806" }
                                  : { from: "#52c41a", to: "#389e0d" }
                            }
                            trailColor="#e8e8e8"
                          />
                        </div>
                        <Flex align="center" gap={8}>
                          <Text type="secondary" style={{ fontSize: 12 }}>
                            PO amount: <Text strong style={{ fontSize: 12 }}>{formatCurrency(impact.amount, currency)}</Text>
                          </Text>
                        </Flex>
                      </>
                    ) : (
                      <>
                        <Alert
                          type="warning"
                          showIcon
                          style={{ borderRadius: 10 }}
                          message="No budgetary added"
                          description="No department budget matches this PO. Available is treated as 0, so the impact is fully negative."
                        />
                        <Row gutter={[12, 12]}>
                          <Col xs={12} md={8}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#f0f5ff", border: "1px solid #d6e4ff" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>PO amount</Text>
                              <Text strong style={{ fontSize: 15 }}>{formatCurrency(Number(impact.amount ?? 0), currency)}</Text>
                            </div>
                          </Col>
                          <Col xs={12} md={8}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fff2f0", border: "1px solid #ffccc7" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Available</Text>
                              <Text strong style={{ fontSize: 15, color: "#cf1322" }}>{formatCurrency(0, currency)}</Text>
                            </div>
                          </Col>
                          <Col xs={12} md={8}>
                            <div style={{ padding: "10px 12px", borderRadius: 10, background: "#fff2f0", border: "1px solid #ffccc7" }}>
                              <Text type="secondary" style={{ fontSize: 11, textTransform: "uppercase", display: "block", marginBottom: 2 }}>Impact</Text>
                              <Text strong style={{ fontSize: 15, color: "#cf1322" }}>
                                {formatCurrency(-Math.abs(Number(impact.amount ?? 0)), currency)}
                              </Text>
                            </div>
                          </Col>
                        </Row>
                      </>
                    )}
                  </Flex>
                );
              })()}
            </Card>
          ) : null}

          {canEdit ? (
            <Form form={form} layout="vertical">
              <PoAddressSection
                form={form}
                rfqDeliveryLocation={po.rfq?.deliveryLocation}
              />
              <Card
                id={PO_SECTION_IDS.commercial}
                title="Commercial terms"
                style={{ borderRadius: 12, marginTop: 16 }}
              >
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="paymentTerms"
                      label="Payment terms"
                      rules={[
                        { required: true, message: "Select payment terms" },
                      ]}
                    >
                      <SearchableSelect
                        allowClear
                        options={paymentTermOptions}
                        placeholder="Search payment terms"
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="deliveryTerms" label="Delivery terms">
                      <Input
                        maxLength={200}
                        placeholder="e.g. Delivery within 15 days"
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item
                      name="expectedDeliveryDate"
                      label="Expected delivery date"
                      rules={[
                        {
                          required: true,
                          message: "Pick expected delivery date",
                        },
                      ]}
                    >
                      <DatePicker style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="validUntil" label="Validity">
                      <DatePicker style={{ width: "100%" }} />
                    </Form.Item>
                  </Col>
                  <Col span={24}>
                    <Form.Item name="internalNotes" label="Internal notes">
                      <Input.TextArea rows={2} maxLength={1000} />
                    </Form.Item>
                  </Col>
                </Row>
              </Card>
              <Card
                id={PO_SECTION_IDS.terms}
                title="Terms of Purchase"
                style={{ borderRadius: 12, marginTop: 16 }}
              >
                <Row gutter={16}>
                  <Col span={24}>
                    <Form.Item
                      name="termsAndConditions"
                      rules={[
                        {
                          validator: (_, value) => {
                            const text = resolvePoTerms(value, po.defaultTerms);
                            return text.trim()
                              ? Promise.resolve()
                              : Promise.reject(
                                  new Error("Terms of Purchase are required"),
                                );
                          },
                        },
                      ]}
                      extra={
                        <span>
                          Prints on the PO PDF.{" "}
                          <Link to={`${BUYER_ROUTES.settings}?tab=po-pdf`}>
                            Change default in Settings → Purchase orders
                          </Link>
                        </span>
                      }
                    >
                      <Input.TextArea
                        rows={7}
                        maxLength={5000}
                        showCount
                        placeholder="Enter terms of purchase..."
                      />
                    </Form.Item>
                    <Button
                      type="link"
                      style={{ paddingLeft: 0, marginTop: 8 }}
                      onClick={() =>
                        form.setFieldValue(
                          "termsAndConditions",
                          po.defaultTerms || DEFAULT_PO_TERMS,
                        )
                      }
                    >
                      Restore organisation default terms
                    </Button>
                  </Col>
                </Row>
              </Card>
              <Card
                id={PO_SECTION_IDS.lines}
                title="Line items"
                style={{ borderRadius: 12, marginTop: 16 }}
              >
                <Text
                  type="secondary"
                  style={{ display: "block", marginBottom: 12 }}
                >
                  Product name and price cannot be changed. Lines cannot be
                  added or deleted.
                </Text>
                {(po.lineItems ?? []).length === 0 ? (
                  <Empty description="No line items. The original file will be sent to the vendor." />
                ) : (
                  <Form.List name="lineItems">
                    {(fields) => (
                      <Space
                        direction="vertical"
                        size={12}
                        style={{ width: "100%" }}
                      >
                        {fields.map((field) => {
                          const row = {
                            ...(po.lineItems?.[field.name] ?? {}),
                            ...(watchedLines[field.name] ?? {}),
                          };
                          return (
                            <Row gutter={8} key={field.key} align="middle">
                              <Col xs={24} md={7}>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "id"]}
                                  hidden
                                >
                                  <Input />
                                </Form.Item>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "rfqLineItemId"]}
                                  hidden
                                >
                                  <Input />
                                </Form.Item>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "itemName"]}
                                  label="Item"
                                >
                                  <Input disabled />
                                </Form.Item>
                                {row.itemDescription ? (
                                  <Text
                                    type="secondary"
                                    style={{
                                      display: "block",
                                      marginTop: -8,
                                      marginBottom: 12,
                                      whiteSpace: "pre-wrap",
                                    }}
                                  >
                                    {row.itemDescription}
                                  </Text>
                                ) : null}
                              </Col>
                              <Col xs={12} md={3}>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "quantity"]}
                                  label="Qty"
                                  rules={[
                                    { required: true, message: "Required" },
                                  ]}
                                >
                                  <InputNumber
                                    min={0.001}
                                    style={{ width: "100%" }}
                                  />
                                </Form.Item>
                              </Col>
                              {showProcurementGstTreatment && <Col xs={12} md={3}>
                                <Form.Item label="GST treatment">
                                  <Text>{row.gstInclusive ? "Included in price" : "Extra where applicable"}</Text>
                                </Form.Item>
                              </Col>}
                              <Col xs={12} md={2}>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "uom"]}
                                  label="UOM"
                                >
                                  <Input disabled />
                                </Form.Item>
                              </Col>
                              <Col xs={12} md={4}>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "unitPrice"]}
                                  label="Price"
                                >
                                  <InputNumber
                                    min={0}
                                    disabled
                                    style={{ width: "100%" }}
                                  />
                                </Form.Item>
                              </Col>
                              <Col xs={12} md={3}>
                                <Form.Item
                                  {...field}
                                  name={[field.name, "gstPercent"]}
                                  label="GST %"
                                >
                                  <InputNumber
                                    min={0}
                                    style={{ width: "100%" }}
                                  />
                                </Form.Item>
                              </Col>
                              <Col xs={12} md={2}>
                                <Form.Item label="Total">
                                  <Text>
                                    {formatCurrency(lineTotal(row), currency)}
                                  </Text>
                                </Form.Item>
                              </Col>
                            </Row>
                          );
                        })}
                      </Space>
                    )}
                  </Form.List>
                )}
              </Card>
            </Form>
          ) : (
            <>
              <Row gutter={[16, 16]}>
                <Col xs={24} lg={12}>
                  <AddressReadout
                    title="Bill to"
                    lines={formatPoAddressLines(po, "billing")}
                  />
                </Col>
                <Col xs={24} lg={12}>
                  <AddressReadout
                    title="Ship to"
                    lines={formatPoAddressLines(po, "shipping")}
                  />
                </Col>
              </Row>
              <Card title="Commercial terms" style={{ borderRadius: 12 }}>
                <Descriptions bordered size="small" column={{ xs: 1, md: 2 }}>
                  <Descriptions.Item label="Payment terms">
                    {po.paymentTerms ?? "—"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Delivery terms">
                    {po.deliveryTerms ?? "—"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Expected delivery">
                    {formatDate(po.expectedDeliveryDate)}
                  </Descriptions.Item>
                  <Descriptions.Item label="Validity">
                    {formatDate(po.validUntil)}
                  </Descriptions.Item>
                </Descriptions>
              </Card>
              <Card title="Terms of Purchase" style={{ borderRadius: 12 }}>
                <TermsClausesDisplay value={po.termsAndConditions} />
                {canAdminRfqActions && po.internalNotes ? (
                  <Descriptions
                    bordered
                    size="small"
                    column={1}
                    style={{ marginTop: 16 }}
                  >
                    <Descriptions.Item label="Internal notes">
                      {po.internalNotes}
                    </Descriptions.Item>
                  </Descriptions>
                ) : null}
              </Card>
              {(po.lineItems ?? []).length > 0 ? (
                <Card title="Line items" style={{ borderRadius: 12 }}>
                  <AppTable
                    rowKey="id"
                    columns={lineColumns}
                    dataSource={po.lineItems ?? []}
                    pagination={false}
                    locale={{
                      emptyText: <Empty description="No line items" />,
                    }}
                  />
                </Card>
              ) : null}
            </>
          )}

          <Card
            id={PO_SECTION_IDS.official}
            title="Official purchase order"
            style={{ borderRadius: 12 }}
          >
            <Text
              type="secondary"
              style={{ display: "block", marginBottom: 12 }}
            >
              {po.origin === "LEGACY"
                ? "The original file is the official PO. That is what the vendor receives when you send."
                : po.status === "ISSUED" ||
                    po.status === "ACKNOWLEDGED" ||
                    po.status === "DELIVERED"
                  ? "This PDF is the official PO sent to the vendor."
                  : "This PDF is the official PO. It updates when you save, and freezes when you send."}
            </Text>
            <Space wrap>
              <Button
                icon={<DownloadOutlined />}
                loading={downloading}
                onClick={handleDownloadPdf}
              >
                {po.origin === "LEGACY"
                  ? "Download official file"
                  : "Preview / download PDF"}
              </Button>
              {official[0] ? (
                <Text type="secondary">{official[0].displayName}</Text>
              ) : null}
            </Space>
          </Card>

          <Card
            title={sent ? "Vendor pack" : "Supporting files"}
            style={{ borderRadius: 12 }}
          >
            <Text
              type="secondary"
              style={{ display: "block", marginBottom: 12 }}
            >
              {sent
                ? "Annexures and other files you included for the vendor. Internal files stay on the buyer side."
                : "Annexures marked for the vendor pack appear in the vendor portal after send. Internal files stay on the buyer side."}
            </Text>
            {canManageDocs && packTypes.length ? (
              <Space
                direction="vertical"
                size={12}
                style={{ width: "100%", marginBottom: 16 }}
              >
                <Space wrap>
                  <SearchableSelect
                    value={packTypes.includes(docType) ? docType : packTypes[0]}
                    onChange={(value) => {
                      setDocType(value);
                      setSendToVendor(defaultSendToVendor(value));
                    }}
                    options={packTypes.map((type) => ({
                      value: type,
                      label: type,
                    }))}
                    style={{ minWidth: 200 }}
                    placeholder="Search document type"
                    allowClear={false}
                  />
                  <Space>
                    <Switch checked={sendToVendor} onChange={setSendToVendor} />
                    <Text>Include in vendor pack</Text>
                  </Space>
                </Space>
                <Dragger
                  multiple={false}
                  showUploadList={false}
                  disabled={uploading || addingDoc}
                  beforeUpload={(file) => {
                    const type = packTypes.includes(docType)
                      ? docType
                      : packTypes[0];
                    setDocType(type);
                    handleUpload(file, type, sendToVendor);
                    return false;
                  }}
                >
                  <p className="ant-upload-drag-icon">
                    <InboxOutlined />
                  </p>
                  <p className="ant-upload-text">
                    {uploading || addingDoc
                      ? "Uploading…"
                      : "Drop a supporting file here or click to upload"}
                  </p>
                  <p className="ant-upload-hint">
                    PDF, images, Word or Excel. Max 10 MB.
                  </p>
                </Dragger>
              </Space>
            ) : null}
            <DocumentList
              embedded
              sections={[
                {
                  key: "pack",
                  title: "Files",
                  documents: pack.map((doc) => normalizeDocument(doc)),
                },
              ]}
              emptyDescription="No supporting files yet"
              canDeleteDocument={(record) =>
                canAdminRfqActions && !isOfficialPoDocument(record.documentType)
              }
              onDeleteDocument={
                canAdminRfqActions ? handleDeleteDoc : undefined
              }
              extraColumns={
                canAdminRfqActions
                  ? [
                      {
                        title: "Vendor pack",
                        key: "sendToVendor",
                        width: 130,
                        render: (_, record) => (
                          <Switch
                            size="small"
                            checked={isVendorVisiblePoDocument(record)}
                            disabled={isOfficialPoDocument(record.documentType)}
                            onChange={(checked) =>
                              handleToggleVendorPack(record, checked)
                            }
                          />
                        ),
                      },
                    ]
                  : []
              }
            />
          </Card>

          {hasWorkflowActions && !sent ? (
            <Card style={{ borderRadius: 12 }}>
              {workflow.selfApprovalBlockedByPolicy ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  message="Independent approval required"
                  description="Your organization does not allow administrators to approve Purchase Orders they submitted. Ask another authorized organization administrator to review this PO."
                />
              ) : null}
              <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
                <Text type="secondary">
                  {canEdit
                    ? "Save your changes, then continue the PO workflow."
                    : "Review and complete the next step."}
                </Text>
                <Space wrap>
                  {canEdit ? (
                    <Button
                      color="blue"
                      variant="outlined"
                      loading={saving}
                      onClick={handleSave}
                    >
                      Save draft
                    </Button>
                  ) : null}
                  {workflowActions("large")}
                </Space>
              </Flex>
            </Card>
          ) : null}
        </Space>
      </PageShell>
      <BudgetImpactModal
        open={sendOpen}
        mode="commit"
        title="Send purchase order to vendor?"
        preview={budgetPreview ?? po.budgetImpact}
        poAmount={po.netPayableAmount}
        currency={currency}
        loading={issuing || submitting || saving}
        okDisabled={Boolean(sendBlockedReason) || activeMissingItems.length > 0}
        onCancel={() => setSendOpen(false)}
        onConfirm={handleIssue}
        topContent={
          <>
            {activeMissingItems.length ? (
              <Alert
                type="warning"
                showIcon
                style={{ marginBottom: 20, borderRadius: 10 }}
                message="Complete these items before sending"
                description={
                  <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                    {activeMissingItems.map((item) => (
                      <li key={item.key} style={{ marginBottom: 4 }}>{item.label}</li>
                    ))}
                  </ul>
                }
              />
            ) : (
              <Alert
                type="success"
                showIcon
                style={{ marginBottom: 20, borderRadius: 10 }}
                message="Ready to send"
                description="The vendor will see this PO in their portal and receive an email notification."
              />
            )}
          </>
        }
      />
      <BudgetImpactModal
        open={deliverOpen}
        mode="spend"
        title="Mark purchase order as delivered?"
        okText="Confirm delivery"
        preview={budgetPreview ?? po.budgetImpact}
        poAmount={po.netPayableAmount}
        currency={currency}
        loading={delivering}
        onCancel={() => setDeliverOpen(false)}
        onConfirm={handleDelivered}
        topContent={
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 20, borderRadius: 10 }}
            message="Finalize this purchase order"
            description="This marks the goods or services as received. If budget tracking is enabled, the committed amount will be converted to actual spend."
          />
        }
      />
      <Modal
        title="Reject this purchase order?"
        open={rejectOpen}
        onCancel={() => setRejectOpen(false)}
        onOk={confirmReject}
        okText="Reject and return to draft"
        okButtonProps={{ danger: true }}
        confirmLoading={rejecting}
      >
        <Input.TextArea
          rows={3}
          maxLength={500}
          value={reasonText}
          placeholder="Reason for rejecting this PO"
          onChange={(event) => setReasonText(event.target.value)}
        />
      </Modal>
      <Modal
        title="Create a PO revision?"
        open={amendOpen}
        onCancel={() => setAmendOpen(false)}
        onOk={confirmAmend}
        okText="Create revision"
        confirmLoading={amending}
      >
        <Text>
          The sent PO will not change. A new draft revision is created for
          edits. The vendor is not notified until you send the revision.
        </Text>
        <Input.TextArea
          style={{ marginTop: 12 }}
          rows={3}
          maxLength={500}
          value={reasonText}
          placeholder="Reason for amendment"
          onChange={(event) => setReasonText(event.target.value)}
        />
      </Modal>
    </AppLayout>
  );
}

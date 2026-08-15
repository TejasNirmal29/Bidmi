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
  Row,
  Select,
  Space,
  Steps,
  Switch,
  Tooltip,
  Typography,
  Upload,
} from "antd";
import { InboxOutlined, DownloadOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import DocumentList from "@components/common/DocumentList";
import PoAddressSection from "@components/Buyer/PoAddressSection";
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
  useMarkPurchaseOrderDeliveredMutation,
  useRejectPurchaseOrderMutation,
  useSubmitPurchaseOrderApprovalMutation,
  useUpdatePurchaseOrderDocumentMutation,
  useUpdatePurchaseOrderMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useUpload from "@hooks/useUpload";
import { formatCurrency, formatDate, formatDateTime } from "@utils/buyer/format";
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
import { DEFAULT_PO_TERMS, PO_PAYMENT_TERMS } from "@utils/buyer/poTerms";
import { confirmDeleteSoft } from "@utils/confirmDelete";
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
  const [rejectOpen, setRejectOpen] = useState(false);
  const [amendOpen, setAmendOpen] = useState(false);
  const [reasonText, setReasonText] = useState("");
  const { data: po, isLoading, error, refetch } = useGetPurchaseOrderQuery(id, {
    skip: skipQuery || !id,
  });
  const [updatePo, { isLoading: saving }] = useUpdatePurchaseOrderMutation();
  const [submitApproval, { isLoading: submitting }] =
    useSubmitPurchaseOrderApprovalMutation();
  const [approvePo, { isLoading: approving }] = useApprovePurchaseOrderMutation();
  const [rejectPo, { isLoading: rejecting }] = useRejectPurchaseOrderMutation();
  const [issuePo, { isLoading: issuing }] = useIssuePurchaseOrderMutation();
  const [amendPo, { isLoading: amending }] = useAmendPurchaseOrderMutation();
  const [cancelPo, { isLoading: cancelling }] = useCancelPurchaseOrderMutation();
  const [markDelivered, { isLoading: delivering }] =
    useMarkPurchaseOrderDeliveredMutation();
  const [addDocument, { isLoading: addingDoc }] =
    useAddPurchaseOrderDocumentMutation();
  const [updateDocument] = useUpdatePurchaseOrderDocumentMutation();
  const [deleteDocument] = useDeletePurchaseOrderDocumentMutation();
  const { upload, uploading } = useUpload("po");

  const workflow = po?.workflow ?? {};
  const missing = po?.missingInformation ?? [];
  const canEdit = Boolean(workflow.canEdit);
  const currency = po?.rfq?.currency ?? "INR";
  const watchedLines = Form.useWatch("lineItems", form) ?? po?.lineItems ?? [];

  useEffect(() => {
    if (!po) return;
    form.setFieldsValue({
      ...poAddressFormValues(po),
      expectedDeliveryDate: po.expectedDeliveryDate
        ? dayjs(po.expectedDeliveryDate)
        : null,
      validUntil: po.validUntil ? dayjs(po.validUntil) : null,
    });
  }, [po, form]);

  useEffect(() => {
    if (!po?.status) return;
    const types = allowedUploadTypes({ actor: "BUYER", status: po.status });
    setDocType((current) => (types.includes(current) ? current : types[0]));
  }, [po?.status]);

  const stepIndex = useMemo(() => {
    if (!po || po.status === "CANCELLED" || po.status === "SUPERSEDED") return -1;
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
      gstPercent: Number(line.gstPercent ?? 0),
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

  const handleSave = async () => {
    try {
      await updatePo({ id, ...(await payloadFromForm()) }).unwrap();
      notify("success", {
        message: "Saved",
        description: "The vendor was not notified.",
      });
      refetch();
    } catch (err) {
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
      } catch (err) {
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
        message: result?.status === "APPROVED" ? "PO ready" : "Submitted for approval",
        description:
          result?.status === "APPROVED"
            ? "This PO is under the approval threshold. You can now send it to the vendor."
            : "Internal review is required before this PO can be sent.",
      });
      refetch();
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
      refetch();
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
      notify("success", { message: "Returned to draft. The vendor was not notified." });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Reject failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
    }
  };

  const handleIssue = async () => {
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
            description: "Send to vendor is available after this PO is approved.",
          });
          refetch();
          return;
        }
      }
      const result = await issuePo(id).unwrap();
      setSendOpen(false);
      notify("success", {
        message: "Purchase order sent",
        description: result?.emailSent
          ? "The vendor was notified in the portal and by email."
          : "The vendor can see this PO in the portal. Email could not be sent.",
      });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Send failed",
        description: Helpers.errorHandler(err?.data ?? err),
      });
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

  const handleDelivered = async () => {
    try {
      await markDelivered({ id }).unwrap();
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
      await downloadPurchaseOrderPdf(id, `${po?.poCode ?? "purchase-order"}.pdf`);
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
        message: pack ? "Added to the vendor pack" : "Saved as an internal file",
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
        <PageShell title="Purchase order" backPath={BUYER_ROUTES.purchaseOrders} />
      </AppLayout>
    );
  }

  if (error || !po) {
    return (
      <AppLayout>
        <PageShell title="Purchase order" backPath={BUYER_ROUTES.purchaseOrders}>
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
            <Text type="secondary" style={{ fontSize: 12, whiteSpace: "pre-wrap" }}>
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
    { title: "Disc %", dataIndex: "discountPercent" },
    { title: "GST %", dataIndex: "gstPercent" },
    {
      title: "Line total",
      dataIndex: "lineTotal",
      render: (value) => formatCurrency(value, currency),
    },
  ];

  const sendBlockedReason = !canAdminRfqActions
    ? null
    : missing.length
      ? `Complete missing information first: ${missing.map((item) => item.label).join("; ")}`
      : po.status === "DRAFT" && workflow.approvalRequired
        ? "Submit for approval first. Send to vendor is available after the PO is approved."
        : null;
  const showSendAction =
    canAdminRfqActions && ["DRAFT", "APPROVED"].includes(po.status);
  const nextAction =
    workflow.canApprove
      ? {
          title: "Approve this purchase order",
          hint: "Review bill-to, ship-to, commercial terms, and Terms of Purchase. Reject returns it to draft.",
        }
      : workflow.canSubmit && workflow.approvalRequired
        ? {
            title: "Submit for approval",
            hint: "Review Terms of Purchase on this draft. The vendor is not notified until you send.",
          }
        : showSendAction
          ? {
              title: "Send this purchase order to the vendor",
              hint:
                po.origin === "LEGACY"
                  ? "The original file is shared with the vendor only after you confirm."
                  : "The vendor is notified only when you confirm Send to vendor.",
            }
          : null;
  const paymentTermOptions = Array.from(
    new Set([...PO_PAYMENT_TERMS, po.paymentTerms].filter(Boolean)),
  ).map((value) => ({ value, label: value }));
  const { official, pack } = splitPoDocuments(po.documents ?? []);
  const sent = ["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status);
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
      <Button icon={<DownloadOutlined />} loading={downloading} onClick={handleDownloadPdf}>
        {po.origin === "LEGACY" ? "Download file" : "Download PDF"}
      </Button>
      {canEdit ? (
        <Button loading={saving} onClick={handleSave}>
          Save
        </Button>
      ) : null}
      {workflow.canSubmit && workflow.approvalRequired ? (
        <Button loading={submitting || saving} onClick={handleSubmit}>
          Submit for approval
        </Button>
      ) : null}
      {workflow.canApprove ? (
        <Button type="primary" loading={approving} onClick={handleApprove}>
          Approve
        </Button>
      ) : null}
      {workflow.canReject ? (
        <Button danger loading={rejecting} onClick={handleReject}>
          Reject
        </Button>
      ) : null}
      {showSendAction ? (
        <Tooltip title={sendBlockedReason}>
          <span>
            <Button
              type="primary"
              disabled={Boolean(sendBlockedReason)}
              onClick={() => setSendOpen(true)}
            >
              Send to vendor
            </Button>
          </span>
        </Tooltip>
      ) : null}
      {workflow.canAmend ? (
        <Button loading={amending} onClick={handleAmend}>
          Create revision
        </Button>
      ) : null}
      {canAdminRfqActions &&
      ["DRAFT", "PENDING_APPROVAL", "APPROVED", "ISSUED"].includes(po.status) ? (
        <Button danger loading={cancelling} onClick={handleCancel}>
          Cancel PO
        </Button>
      ) : null}
      {canManageLifecycle && po.status === "ACKNOWLEDGED" ? (
        <Button type="primary" loading={delivering} onClick={handleDelivered}>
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
            : (po.rfq?.title ?? "Purchase order")
        }
        backPath={BUYER_ROUTES.purchaseOrders}
        extra={extra}
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {nextAction ? (
            <Card style={{ borderRadius: 12 }}>
              <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
                <div>
                  <Text strong>{nextAction.title}</Text>
                  <div>
                    <Text type="secondary">{nextAction.hint}</Text>
                  </div>
                </div>
                <Space wrap>
                  {workflow.canSubmit && workflow.approvalRequired ? (
                    <Button loading={submitting || saving} onClick={handleSubmit}>
                      Submit for approval
                    </Button>
                  ) : null}
                  {workflow.canApprove ? (
                    <Button type="primary" loading={approving} onClick={handleApprove}>
                      Approve
                    </Button>
                  ) : null}
                  {showSendAction ? (
                    <Tooltip title={sendBlockedReason}>
                      <span>
                        <Button
                          type="primary"
                          size="large"
                          disabled={Boolean(sendBlockedReason)}
                          onClick={() => setSendOpen(true)}
                        >
                          Send to vendor
                        </Button>
                      </span>
                    </Tooltip>
                  ) : null}
                </Space>
              </Flex>
            </Card>
          ) : null}
          {po.rejectionReason ? (
            <Alert
              type="warning"
              showIcon
              title="Returned to draft"
              description={po.rejectionReason}
            />
          ) : null}
          {missing.length && (canEdit || workflow.canApprove || workflow.canSubmit) ? (
            <Alert
              type="warning"
              showIcon
              title="Missing information"
              description={
                <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                  {missing.map((item) => (
                    <li key={item.key}>{item.label}</li>
                  ))}
                </ul>
              }
            />
          ) : null}
          {po.status === "PENDING_APPROVAL" ? (
            <Alert
              type="info"
              showIcon
              title="In review"
              description="Terms of Purchase are locked while this PO is in approval. Reject it to draft if they need to change."
            />
          ) : canEdit ? (
            <Alert
              type="info"
              showIcon
              title="Not sent to vendor yet"
              description={
                po.status === "APPROVED"
                  ? "You can still edit until send. Changing Terms of Purchase or the amount may return this PO to draft for approval."
                  : "Review Terms of Purchase before you submit for approval. Saving never notifies the vendor."
              }
            />
          ) : null}

          <Card style={{ borderRadius: 12 }}>
            <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
              <Space>
                <StatusBadge status={po.status} />
                <Text strong>{formatCurrency(po.netPayableAmount, currency)}</Text>
              </Space>
              {po.rfq?.id ? (
                <Link to={BUYER_ROUTES.bidDetail(po.rfq.id)}>Open bid {po.rfq.rfqCode}</Link>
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
                {po.vendor?.tradingName ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Vendor GSTIN">
                {po.vendor?.gstNumber ?? "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Type">
                {po.origin === "LEGACY" ? "Old PO" : "Live PO"}
                {po.revisionNumber > 1 ? ` · Rev ${po.revisionNumber}` : ""}
              </Descriptions.Item>
              <Descriptions.Item label="RFQ">{po.rfq?.rfqCode ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Created">{formatDateTime(po.createdAt)}</Descriptions.Item>
              <Descriptions.Item label="Sent">{formatDate(po.issuedAt)}</Descriptions.Item>
              <Descriptions.Item label="Acknowledged">
                {formatDate(po.acknowledgedAt)}
              </Descriptions.Item>
              <Descriptions.Item label="Delivered">{formatDate(po.deliveredAt)}</Descriptions.Item>
            </Descriptions>
          </Card>

          {canEdit ? (
            <Form form={form} layout="vertical">
              <PoAddressSection form={form} />
              <Card title="Commercial terms" style={{ borderRadius: 12, marginTop: 16 }}>
                <Row gutter={16}>
                  <Col xs={24} md={12}>
                    <Form.Item name="paymentTerms" label="Payment terms">
                      <Select
                        showSearch
                        allowClear
                        options={paymentTermOptions}
                        placeholder="Select payment terms"
                      />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="deliveryTerms" label="Delivery terms">
                      <Input maxLength={200} />
                    </Form.Item>
                  </Col>
                  <Col xs={24} md={12}>
                    <Form.Item name="expectedDeliveryDate" label="Expected delivery">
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
              <Card title="Terms of Purchase" style={{ borderRadius: 12, marginTop: 16 }}>
                <Row gutter={16}>
                  <Col span={24}>
                    <Form.Item
                      name="termsAndConditions"
                      extra={
                        <span>
                          Prints on the PO PDF. Edit before you submit for approval.{" "}
                          <Link to={`${BUYER_ROUTES.settings}?tab=po-pdf`}>
                            Change the default in Settings → Purchase orders
                          </Link>
                        </span>
                      }
                    >
                      <Input.TextArea
                        rows={12}
                        maxLength={12000}
                        showCount
                        style={{ fontFamily: "inherit", fontSize: 14, lineHeight: 1.65 }}
                        placeholder={DEFAULT_PO_TERMS}
                      />
                    </Form.Item>
                    <Button
                      type="link"
                      style={{ paddingLeft: 0, marginTop: -8 }}
                      onClick={() =>
                        form.setFieldValue(
                          "termsAndConditions",
                          po.defaultTerms || DEFAULT_PO_TERMS,
                        )
                      }
                    >
                      Restore default terms
                    </Button>
                  </Col>
                </Row>
              </Card>
              <Card title="Line items" style={{ borderRadius: 12, marginTop: 16 }}>
                <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
                  Product name and price cannot be changed. Lines cannot be added or deleted.
                </Text>
                {(po.lineItems ?? []).length === 0 ? (
                  <Empty description="No line items. The original file will be sent to the vendor." />
                ) : (
                <Form.List name="lineItems">
                  {(fields) => (
                    <Space direction="vertical" size={12} style={{ width: "100%" }}>
                      {fields.map((field) => {
                        const row = watchedLines[field.name] ?? {};
                        return (
                          <Row gutter={8} key={field.key} align="middle">
                            <Col xs={24} md={7}>
                              <Form.Item {...field} name={[field.name, "id"]} hidden>
                                <Input />
                              </Form.Item>
                              <Form.Item {...field} name={[field.name, "rfqLineItemId"]} hidden>
                                <Input />
                              </Form.Item>
                              <Form.Item {...field} name={[field.name, "itemName"]} label="Item">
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
                                rules={[{ required: true, message: "Required" }]}
                              >
                                <InputNumber min={0.001} style={{ width: "100%" }} />
                              </Form.Item>
                            </Col>
                            <Col xs={12} md={2}>
                              <Form.Item {...field} name={[field.name, "uom"]} label="UOM">
                                <Input disabled />
                              </Form.Item>
                            </Col>
                            <Col xs={12} md={4}>
                              <Form.Item {...field} name={[field.name, "unitPrice"]} label="Price">
                                <InputNumber min={0} disabled style={{ width: "100%" }} />
                              </Form.Item>
                            </Col>
                            <Col xs={12} md={3}>
                              <Form.Item {...field} name={[field.name, "discountPercent"]} label="Disc %">
                                <InputNumber min={0} max={100} style={{ width: "100%" }} />
                              </Form.Item>
                            </Col>
                            <Col xs={12} md={3}>
                              <Form.Item {...field} name={[field.name, "gstPercent"]} label="GST %">
                                <InputNumber min={0} style={{ width: "100%" }} />
                              </Form.Item>
                            </Col>
                            <Col xs={12} md={2}>
                              <Form.Item label="Total">
                                <Text>{formatCurrency(lineTotal(row), currency)}</Text>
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
                  <AddressReadout title="Bill to" lines={formatPoAddressLines(po, "billing")} />
                </Col>
                <Col xs={24} lg={12}>
                  <AddressReadout title="Ship to" lines={formatPoAddressLines(po, "shipping")} />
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
                <div style={{ whiteSpace: "pre-wrap" }}>
                  {po.termsAndConditions || "—"}
                </div>
                {canAdminRfqActions && po.internalNotes ? (
                  <Descriptions bordered size="small" column={1} style={{ marginTop: 16 }}>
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
                    locale={{ emptyText: <Empty description="No line items" /> }}
                  />
                </Card>
              ) : null}
            </>
          )}

          <Card title="Official purchase order" style={{ borderRadius: 12 }}>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              {po.origin === "LEGACY"
                ? "The original file is the official PO. That is what the vendor receives when you send."
                : po.status === "ISSUED" ||
                    po.status === "ACKNOWLEDGED" ||
                    po.status === "DELIVERED"
                  ? "This PDF is the official PO sent to the vendor."
                  : "This PDF is the official PO. It updates when you save, and freezes when you send."}
            </Text>
            <Space wrap>
              <Button icon={<DownloadOutlined />} loading={downloading} onClick={handleDownloadPdf}>
                {po.origin === "LEGACY" ? "Download official file" : "Preview / download PDF"}
              </Button>
              {official[0] ? (
                <Text type="secondary">{official[0].displayName}</Text>
              ) : null}
            </Space>
          </Card>

          <Card title={sent ? "Vendor pack" : "Supporting files"} style={{ borderRadius: 12 }}>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              {sent
                ? "Annexures and other files you included for the vendor. Internal files stay on the buyer side."
                : "Annexures marked for the vendor pack appear in the vendor portal after send. Internal files stay on the buyer side."}
            </Text>
            {canManageDocs && packTypes.length ? (
              <Space direction="vertical" size={12} style={{ width: "100%", marginBottom: 16 }}>
                <Space wrap>
                  <Select
                    value={packTypes.includes(docType) ? docType : packTypes[0]}
                    onChange={(value) => {
                      setDocType(value);
                      setSendToVendor(defaultSendToVendor(value));
                    }}
                    options={packTypes.map((type) => ({ value: type, label: type }))}
                    style={{ minWidth: 200 }}
                  />
                  <Space>
                    <Switch
                      checked={sendToVendor}
                      onChange={setSendToVendor}
                    />
                    <Text>Include in vendor pack</Text>
                  </Space>
                </Space>
                <Dragger
                  multiple={false}
                  showUploadList={false}
                  disabled={uploading || addingDoc}
                  beforeUpload={(file) => {
                    const type = packTypes.includes(docType) ? docType : packTypes[0];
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
                  <p className="ant-upload-hint">PDF, images, Word or Excel. Max 10 MB.</p>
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
        </Space>
      </PageShell>
      <Modal
        title="Send purchase order to vendor?"
        open={sendOpen}
        onCancel={() => setSendOpen(false)}
        onOk={handleIssue}
        okText="Send to vendor"
        confirmLoading={issuing || submitting || saving}
      >
        <Descriptions bordered size="small" column={1}>
          <Descriptions.Item label="Vendor">{po.vendor?.tradingName ?? "—"}</Descriptions.Item>
          <Descriptions.Item label="PO number">{po.poCode}</Descriptions.Item>
          <Descriptions.Item label="Amount">
            {formatCurrency(po.netPayableAmount, currency)}
          </Descriptions.Item>
          <Descriptions.Item label="Taxes">
            {formatCurrency(po.totalGstAmount, currency)}
          </Descriptions.Item>
          <Descriptions.Item label="Delivery date">
            {formatDate(po.expectedDeliveryDate)}
          </Descriptions.Item>
          <Descriptions.Item label="Attachments">
            {po.origin === "LEGACY"
              ? "Official original file"
              : "Official PO PDF"}
            {vendorPackCount
              ? `, plus ${vendorPackCount} file(s) in the vendor pack`
              : ""}
            . The vendor receives this PO in the portal
            {po.vendor?.primaryEmail ? " and by email" : ""}.
          </Descriptions.Item>
          <Descriptions.Item label="Recipient">
            {po.vendor?.primaryEmail ?? "Portal only — no vendor email on file"}
          </Descriptions.Item>
        </Descriptions>
      </Modal>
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
          The sent PO will not change. A new draft revision is created for edits.
          The vendor is not notified until you send the revision.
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

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  CheckCircleOutlined,
  ClearOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SendOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useLocation, useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { uploadFiles } from "@utils/uploadFile";
import {
  useGetIravyaCatalogQuery,
  useGetIravyaConfigQuery,
  useListIravyaRequestsQuery,
  useReviewIravyaRequestMutation,
  useRetryIravyaDeliveryMutation,
  useSubmitIravyaRequestMutation,
  useUpdateIravyaRequestMutation,
} from "@redux/api/iravyaProcurementApi";
import RequestFormFields from "./RequestFormFields";
import { formatDeliveryLocation, parseDeliveryLocation } from "./deliveryAddress";
import Helpers from "@helpers/common";
import DataTable from "@components/DataTable";

const { Text } = Typography;
const { TextArea } = Input;

const STATUS = {
  DRAFT: ["Draft", "default"],
  PENDING_APPROVAL: ["Pending approval", "gold"],
  CHANGES_REQUESTED: ["Changes requested", "orange"],
  REJECTED: ["Rejected", "red"],
  APPROVED: ["Approved", "blue"],
  DELIVERY_FAILED: ["Delivery failed", "red"],
  SENT_TO_RIPL: ["Sent to procurement", "cyan"],
  RESPONSE_RECEIVED: ["Offers ready", "purple"],
  OFFER_SELECTED: ["Offer selected", "geekblue"],
  IN_PROGRESS: ["In progress", "processing"],
  COMPLETED: ["Completed", "green"],
};

function errorMessage(error) {
  return Helpers.errorHandler(error?.data ?? error);
}

export default function IravyaProcurement() {
  const location = useLocation();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [editForm] = Form.useForm();
  const [openEdit, setOpenEdit] = useState(false);
  const [editing, setEditing] = useState(null);
  const submitEditRef = useRef(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [attachments, setAttachments] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [review, setReview] = useState(null);
  const [reviewNote, setReviewNote] = useState("");
  const isAdmin = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const canCreate = ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"].includes(user?.buyerPermission);

  const configQuery = useGetIravyaConfigQuery();
  const config = configQuery.data;
  const industry = config?.defaultIndustry;
  const requestQuery = useListIravyaRequestsQuery(undefined, { skip: !config });
  const catalogQuery = useGetIravyaCatalogQuery(
    { industry },
    { skip: !industry },
  );
  const [updateRequest, updateState] = useUpdateIravyaRequestMutation();
  const [submitRequest, submitState] = useSubmitIravyaRequestMutation();
  const [reviewRequest, reviewState] = useReviewIravyaRequestMutation();
  const [retryDelivery, retryState] = useRetryIravyaDeliveryMutation();
  const rows = requestQuery.data ?? [];
  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesStatus = !statusFilter || row.status === statusFilter;
      const matchesSearch = !query || [
        row.requestCode,
        row.title,
        row.requester?.name,
        row.deliveryLocation,
        ...(row.items ?? []).flatMap((item) => [item.category, item.itemName]),
      ].some((value) => String(value ?? "").toLowerCase().includes(query));
      return matchesStatus && matchesSearch;
    });
  }, [rows, search, statusFilter]);
  const catalogRows = catalogQuery.data ?? [];
  const categories = useMemo(
    () => [...new Set(catalogRows.map((row) => row.category))].map((value) => ({ value, label: value })),
    [catalogRows],
  );

  const editRequest = (row) => {
    setEditing(row);
    editForm.resetFields();
    editForm.setFieldsValue({
      title: row.title,
      industry,
      description: row.description,
      ...parseDeliveryLocation(row.deliveryLocation),
      requiredBy: row.requiredBy ? dayjs(row.requiredBy) : null,
      urgency: row.urgency,
      items: (row.items ?? []).map((item) => ({
        category: item.category,
        itemName: item.itemName,
        quantity: Number(item.quantity),
        unit: item.unit,
        specification: item.specification,
      })),
    });
    setAttachments((row.attachments ?? []).map(({ displayName, fileUrl, mimeType, fileSizeBytes }) => ({ displayName, fileUrl, mimeType, fileSizeBytes })));
    setOpenEdit(true);
  };

  const saveEdit = async (values) => {
    try {
      const updated = await updateRequest({
        id: editing.id,
        ...values,
        deliveryLocation: formatDeliveryLocation(values),
        requiredBy: values.requiredBy?.toISOString() ?? null,
        description: values.description || null,
        items: values.items.map((item) => ({ ...item, specification: item.specification || null })),
        attachments,
      }).unwrap();
      if (submitEditRef.current) await submitRequest(editing.id).unwrap();
      notify("success", {
        message: submitEditRef.current ? "Request sent for approval" : "Changes saved",
        description: updated.requestCode,
      });
      setOpenEdit(false);
      setEditing(null);
      editForm.resetFields();
      setAttachments([]);
    } catch (error) {
      notify("error", { message: "Could not save service request", description: errorMessage(error) });
    }
  };

  useEffect(() => {
    const requestId = location.state?.editRequestId;
    if (!requestId || requestQuery.isLoading) return;
    const row = rows.find((request) => request.id === requestId);
    navigate(location.pathname, { replace: true, state: null });
    if (row && canCreate && (row.requesterId === (user?.id ?? user?.sub) || isAdmin) && ["DRAFT", "CHANGES_REQUESTED"].includes(row.status)) {
      editRequest(row);
    }
  }, [location.pathname, location.state, navigate, requestQuery.isLoading, rows, canCreate, isAdmin, user]);

  const uploadAttachment = async (file) => {
    setUploading(true);
    try {
      const uploaded = await uploadFiles([file], "procurement");
      setAttachments((current) => [...current, {
        displayName: file.name,
        fileUrl: uploaded.url,
        mimeType: file.type || null,
        fileSizeBytes: file.size,
      }]);
      notify("success", { message: "Attachment uploaded", description: file.name });
    } catch (error) {
      notify("error", { message: "Attachment upload failed", description: errorMessage(error) });
    } finally {
      setUploading(false);
    }
    return false;
  };

  const submitReview = async () => {
    try {
      const result = await reviewRequest({ id: review.id, decision: review.decision, note: reviewNote.trim() || undefined }).unwrap();
      const delivered = result.status === "SENT_TO_RIPL";
      notify(review.decision === "APPROVE" ? (delivered ? "success" : "warning") : "success", {
        message: review.decision === "APPROVE" ? (delivered ? "Request approved and forwarded" : "Request approved, but forwarding failed") : review.decision === "REJECT" ? "Request rejected" : "Request returned for changes",
        description: result.requestCode,
      });
      setReview(null);
      setReviewNote("");
    } catch (error) {
      notify("error", { message: "Could not review request", description: errorMessage(error) });
    }
  };

  const retry = async (row) => {
    try {
      const result = await retryDelivery(row.id).unwrap();
      notify(result.status === "SENT_TO_RIPL" ? "success" : "error", {
        message: result.status === "SENT_TO_RIPL" ? "Request delivered" : "Delivery still failed",
        description: result.status === "SENT_TO_RIPL" ? result.requestCode : "Delivery failed. Contact your Bidmi administrator.",
      });
    } catch (error) {
      notify("error", { message: "Delivery retry failed", description: errorMessage(error) });
    }
  };

  const columns = [
    { title: "Request", dataIndex: "requestCode", key: "requestCode", width: 145, render: (value) => value ?? "—" },
    { title: "Request", dataIndex: "title", key: "title", ellipsis: true, render: (value) => value ?? "—" },
    { title: "Items", key: "items", width: 90, render: (_, row) => row.items?.length ?? 0 },
    { title: "Requested by", key: "requester", width: 155, render: (_, row) => row.requester?.name ?? "—" },
    { title: "Delivery location", dataIndex: "deliveryLocation", key: "deliveryLocation", width: 180, ellipsis: true, render: (value) => value ?? "—" },
    { title: "Needed by", dataIndex: "requiredBy", key: "requiredBy", width: 130, render: (date) => date ? dayjs(date).format("DD MMM YYYY") : "—" },
    { title: "Submitted", dataIndex: "submittedAt", key: "submittedAt", width: 155, render: (date) => date ? dayjs(date).format("DD MMM YYYY, h:mm A") : "—" },
    { title: "Status", dataIndex: "status", key: "status", width: 165, render: (value) => <Tag color={STATUS[value]?.[1] ?? "default"}>{STATUS[value]?.[0] ?? value}</Tag> },
    {
      title: "Next action",
      key: "actions",
      width: 230,
      render: (_, row) => (
        <Space wrap>
          <Button size="small" onClick={() => navigate(`/buyer/iravya-procurement/requests/${row.id}`)}>View</Button>
          {canCreate && (row.requesterId === (user?.id ?? user?.sub) || isAdmin) && ["DRAFT", "CHANGES_REQUESTED"].includes(row.status) && <Button size="small" onClick={() => editRequest(row)}>Edit</Button>}
          {isAdmin && row.status === "PENDING_APPROVAL" && <Button size="small" type="primary" icon={<CheckCircleOutlined />} onClick={() => setReview({ id: row.id, requestCode: row.requestCode, decision: "APPROVE" })}>Review</Button>}
          {isAdmin && row.status === "DELIVERY_FAILED" && <Button size="small" icon={<ReloadOutlined />} loading={retryState.isLoading} onClick={() => retry(row)}>Retry delivery</Button>}
        </Space>
      ),
    },
  ];

  if (configQuery.isLoading) return <AppLayout><PageShell title="Iravya Procurement" backPath="/buyer/home"><Card loading /></PageShell></AppLayout>;
  if (configQuery.isError || !config) {
    return <AppLayout><PageShell title="Iravya Procurement" subtitle="A separately subscribed Bidmi add-on" backPath="/buyer/home"><Alert type="info" showIcon message="Procurement is not enabled for this company" description="Ask your Bidmi account manager to activate the Iravya Procurement add-on for your organization." /></PageShell></AppLayout>;
  }

  return (
    <AppLayout>
      <PageShell
        title="Iravya Procurement"
        subtitle="Create requests, track approvals, and review RIPL offers."
        backPath="/buyer/home"
      >
        <Flex vertical gap={12}>
          <Card
            className="page-table-card iravya-procurement-table-card"
            size="small"
            styles={{ body: { padding: 0 } }}
          >
            <DataTable
              rowKey="id"
              columns={columns}
              dataSource={filteredRows}
              loading={requestQuery.isLoading}
              size="small"
              locale={{ emptyText: <Empty description="No service requests yet" /> }}
              pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: ["10", "20", "50"] }}
              scroll={{ x: 1300 }}
              topContent={(
                <Flex justify="space-between" align="center" gap={12} wrap style={{ padding: 16, borderBottom: "1px solid var(--border-subtle)" }}>
                  <Flex justify="space-between" align="center" gap={12} wrap>
                    <Flex gap={10} wrap>
                      <Input
                        placeholder="Search requests, items, requester, or location"
                        prefix={<SearchOutlined />}
                        allowClear
                        value={search}
                        onChange={(event) => setSearch(event.target.value)}
                        style={{ width: 320, maxWidth: "100%" }}
                      />
                      <Select
                        allowClear
                        placeholder="Filter by status"
                        value={statusFilter}
                        onChange={setStatusFilter}
                        options={Object.entries(STATUS).map(([value, [label]]) => ({ value, label }))}
                        style={{ width: 190 }}
                      />
                    </Flex>
                    {(search || statusFilter) && <Button type="link" icon={<ClearOutlined />} onClick={() => { setSearch(""); setStatusFilter(undefined); }}>Clear filters</Button>}
                  </Flex>
                  {canCreate && (
                    <Button
                      type="primary"
                      icon={<PlusOutlined />}
                      disabled={!config.defaultIndustry}
                      title={!config.defaultIndustry ? "Ask your platform administrator to assign this organization an industry catalog." : undefined}
                      onClick={() => navigate("/buyer/iravya-procurement/create")}
                    >
                      Add service request
                    </Button>
                  )}
                </Flex>
              )}
            />
          </Card>
        </Flex>
      </PageShell>

      <Modal
        title={`Edit service request${editing?.requestCode ? ` · ${editing.requestCode}` : ""}`}
        open={openEdit}
        onCancel={() => { setOpenEdit(false); setEditing(null); editForm.resetFields(); setAttachments([]); }}
        width={920}
        destroyOnHidden
        footer={[
          <Button key="cancel" onClick={() => { setOpenEdit(false); setEditing(null); editForm.resetFields(); setAttachments([]); }}>Cancel</Button>,
          <Button key="save" loading={updateState.isLoading || uploading} disabled={!industry} onClick={() => { submitEditRef.current = false; editForm.submit(); }}>Save changes</Button>,
          <Button key="submit" type="primary" icon={<SendOutlined />} loading={updateState.isLoading || submitState.isLoading || uploading} disabled={!industry} onClick={() => { submitEditRef.current = true; editForm.submit(); }}>Save and submit for approval</Button>,
        ]}
      >
        {editing?.reviewNote && <Alert type="info" showIcon style={{ marginBottom: 18 }} message="Procurement review note" description={editing.reviewNote} />}
        <Form form={editForm} layout="vertical" onFinish={saveEdit}>
          <RequestFormFields categories={categories} catalogRows={catalogRows} industry={industry} attachments={attachments} setAttachments={setAttachments} uploadAttachment={uploadAttachment} uploading={uploading} user={user} />
        </Form>
      </Modal>

      <Modal
        title={`${review?.decision === "APPROVE" ? "Approve" : review?.decision === "REJECT" ? "Reject" : "Return"} ${review?.requestCode ?? "request"}`}
        open={Boolean(review)}
        onCancel={() => { setReview(null); setReviewNote(""); }}
        onOk={submitReview}
        confirmLoading={reviewState.isLoading}
        okText={review?.decision === "APPROVE" ? "Approve request" : "Confirm"}
      >
        <Text>Choose a review outcome. Approval forwards the request to procurement for service-tier offers.</Text>
        <Select style={{ width: "100%", marginTop: 12 }} aria-label="Review decision" value={review?.decision} onChange={(decision) => setReview((current) => ({ ...current, decision }))} options={[{ value: "APPROVE", label: "Approve request" }, { value: "REQUEST_CHANGES", label: "Return for changes" }, { value: "REJECT", label: "Reject request" }]} />
        <TextArea style={{ marginTop: 14 }} rows={3} maxLength={2000} showCount value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} placeholder="Optional review note" />
        {review?.decision === "APPROVE" ? <Alert style={{ marginTop: 14 }} type="info" showIcon message="The request is forwarded after approval." /> : null}
      </Modal>
    </AppLayout>
  );
}

import React, { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Spin,
  Table,
  Tabs,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/Buyer/StatusBadge";
import EmptyState from "@components/Buyer/EmptyState";
import { useNotifier } from "@components/NotificationProvider";
import { BUYER_ROUTES } from "@constants/buyer";
import {
  useAnswerClarificationMutation,
  useAwardRfqMutation,
  useCancelRfqMutation,
  useEvaluateRfqMutation,
  useGeneratePurchaseOrderMutation,
  useGetRfqQuery,
  useIssuePurchaseOrderMutation,
  useListRfqAuditLogsQuery,
  useOpenRfqMutation,
  usePublishRfqMutation,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { formatCurrency, formatDate, formatDateTime } from "@utils/buyer/format";
import Helpers from "@helpers/common";

const { TextArea } = Input;
const { Text } = Typography;

export default function BidDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canManageLifecycle } = useBuyerAuth();
  const [awardOpen, setAwardOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [answerOpen, setAnswerOpen] = useState(null);
  const [awardForm] = Form.useForm();
  const [cancelForm] = Form.useForm();
  const [answerForm] = Form.useForm();

  const { data: rfq, isLoading, error, refetch } = useGetRfqQuery(id, {
    skip: skipQuery || !id,
  });

  const [publishRfq, { isLoading: publishing }] = usePublishRfqMutation();
  const [openRfq, { isLoading: opening }] = useOpenRfqMutation();
  const [evaluateRfq, { isLoading: evaluating }] = useEvaluateRfqMutation();
  const [awardRfq, { isLoading: awarding }] = useAwardRfqMutation();
  const [cancelRfq, { isLoading: cancelling }] = useCancelRfqMutation();
  const [generatePo, { isLoading: generatingPo }] =
    useGeneratePurchaseOrderMutation();
  const [issuePo, { isLoading: issuingPo }] = useIssuePurchaseOrderMutation();
  const [answerClarification, { isLoading: answering }] =
    useAnswerClarificationMutation();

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
      {rfq?.status === "OPEN" && (
        <Button
          type="primary"
          loading={evaluating}
          onClick={() =>
            runAction("Move to evaluation", () => evaluateRfq(id).unwrap())
          }
        >
          Move to Evaluation
        </Button>
      )}
      {rfq?.status === "EVALUATION" && (
        <Button type="primary" onClick={() => setAwardOpen(true)}>
          Award RFQ
        </Button>
      )}
      {rfq?.status === "AWARDED" && (
        <Button
          type="primary"
          loading={generatingPo}
          onClick={() =>
            runAction("Generate PO", () =>
              generatePo({ rfqId: id, paymentTerms: rfq.paymentTerms }).unwrap(),
            )
          }
        >
          Generate PO
        </Button>
      )}
      {!["CLOSED", "CANCELLED", "AWARDED"].includes(rfq?.status) && (
        <Button danger onClick={() => setCancelOpen(true)}>
          Cancel RFQ
        </Button>
      )}
    </Space>
  ) : null;

  const overviewTab = rfq ? (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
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

  const quotationsTab = (
    <Card style={{ borderRadius: 12 }}>
      <Table
        rowKey="id"
        size="small"
        dataSource={rfq?.quotations ?? []}
        locale={{ emptyText: <EmptyState description="No quotations yet" /> }}
        columns={[
          { title: "Code", dataIndex: "quotationCode" },
          {
            title: "Vendor",
            render: (_, row) => row.vendor?.tradingName ?? row.vendorId,
          },
          {
            title: "Amount",
            render: (_, row) =>
              formatCurrency(row.grandTotal, rfq?.currency ?? "INR"),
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
            <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
              {rfq && <StatusBadge status={rfq.status} />}
              {lifecycleActions}
            </Flex>

            <Tabs
              items={[
                { key: "overview", label: "Overview", children: overviewTab },
                { key: "quotations", label: "Quotations", children: quotationsTab },
                {
                  key: "clarifications",
                  label: "Clarifications",
                  children: clarificationsTab,
                },
                {
                  key: "purchaseOrders",
                  label: "Purchase Orders",
                  children: purchaseOrdersTab,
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
              <Select options={vendorOptions} placeholder="Select vendor" />
            </Form.Item>
            <Form.Item name="awardNotes" label="Award notes">
              <TextArea rows={3} />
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
            message="This action cannot be undone."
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
          </Form>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

import React, { useState } from "react";
import { useParams } from "react-router-dom";
import {
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Flex,
  Row,
  Space,
  Steps,
  Typography,
} from "antd";
import { DownloadOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import DocumentList from "@components/common/DocumentList";
import { useNotifier } from "@components/NotificationProvider";
import { VENDOR_ROUTES } from "@constants/vendor";
import {
  useAcknowledgePurchaseOrderMutation,
  useGetPurchaseOrderQuery,
} from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatCurrency, formatDate } from "@utils/buyer/format";
import { downloadPurchaseOrderPdf } from "@utils/downloadExport";
import {
  formatPoAddressLines,
} from "@utils/buyer/poAddress";
import { splitPoDocuments } from "@utils/buyer/poDocuments";
import { normalizeDocument } from "@utils/documents";
import Helpers from "@helpers/common";

const { Text } = Typography;
const TRACK_STEPS = [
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

export default function VendorPurchaseOrderDetail() {
  const { id } = useParams();
  const notify = useNotifier();
  const { skipQuery } = useVendorAuth();
  const [downloading, setDownloading] = useState(false);
  const { data: po, isLoading, error, refetch } = useGetPurchaseOrderQuery(id, {
    skip: skipQuery || !id,
  });
  const [acknowledge, { isLoading: acknowledging }] =
    useAcknowledgePurchaseOrderMutation();

  const handleAcknowledge = async () => {
    try {
      await acknowledge({ id }).unwrap();
      notify("success", { message: "Purchase order acknowledged" });
      refetch();
    } catch (err) {
      notify("error", {
        message: "Acknowledgement failed",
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

  if (isLoading) {
    return (
      <AppLayout>
        <PageShell title="Purchase order" backPath={VENDOR_ROUTES.purchaseOrders} />
      </AppLayout>
    );
  }

  if (error || !po) {
    return (
      <AppLayout>
        <PageShell title="Purchase order" backPath={VENDOR_ROUTES.purchaseOrders}>
          <EmptyState
            title="Purchase order not found"
            description="This order may have been removed or you do not have access."
          />
        </PageShell>
      </AppLayout>
    );
  }

  const currency = po.rfq?.currency ?? po.currency ?? "INR";
  const { official, pack } = splitPoDocuments(po.documents ?? []);
  const lines = po.lineItems ?? po.lines ?? [];
  const stepIndex = Math.max(
    TRACK_STEPS.findIndex((step) => step.key === po.status),
    0,
  );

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
      key: "quantity",
      render: (_, row) => `${row.quantity} ${row.uom ?? ""}`.trim(),
    },
    {
      title: "Unit price",
      dataIndex: "unitPrice",
      key: "unitPrice",
      render: (value) => formatCurrency(value, currency),
    },
    {
      title: "Disc %",
      dataIndex: "discountPercent",
      key: "discountPercent",
    },
    {
      title: "Line total",
      dataIndex: "lineTotal",
      key: "lineTotal",
      render: (value) => formatCurrency(value, currency),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title={po.poCode}
        subtitle={po.rfq?.title ?? "Purchase order details"}
        backPath={VENDOR_ROUTES.purchaseOrders}
        extra={
          <Space>
            <Button icon={<DownloadOutlined />} loading={downloading} onClick={handleDownloadPdf}>
              Download PO
            </Button>
            {po.status === "ISSUED" ? (
              <Button
                type="primary"
                loading={acknowledging}
                onClick={handleAcknowledge}
              >
                Acknowledge order
              </Button>
            ) : null}
          </Space>
        }
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card style={{ borderRadius: 12 }}>
            <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
              <StatusBadge status={po.status} />
              <Text strong>{formatCurrency(po.netPayableAmount, currency)}</Text>
            </Flex>
            {po.status !== "CANCELLED" ? (
              <Steps
                size="small"
                style={{ marginTop: 20 }}
                current={stepIndex}
                items={TRACK_STEPS.map((step) => ({ title: step.title }))}
              />
            ) : null}
            <Descriptions bordered size="small" column={{ xs: 1, md: 2 }} style={{ marginTop: 16 }}>
              <Descriptions.Item label="Type">
                {po.origin === "LEGACY" ? "Old PO" : "Live PO"}
              </Descriptions.Item>
              <Descriptions.Item label="RFQ">{po.rfq?.rfqCode ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Sent">{formatDate(po.issuedAt)}</Descriptions.Item>
              <Descriptions.Item label="Payment terms">{po.paymentTerms ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Delivery terms">{po.deliveryTerms ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Expected delivery">
                {formatDate(po.expectedDeliveryDate)}
              </Descriptions.Item>
              <Descriptions.Item label="Terms of Purchase" span={2}>
                <div style={{ whiteSpace: "pre-wrap" }}>
                  {po.termsAndConditions || "—"}
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="Acknowledged">
                {formatDate(po.acknowledgedAt)}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Row gutter={[16, 16]}>
            <Col xs={24} lg={12}>
              <AddressReadout title="Bill to" lines={formatPoAddressLines(po, "billing")} />
            </Col>
            <Col xs={24} lg={12}>
              <AddressReadout title="Ship to" lines={formatPoAddressLines(po, "shipping")} />
            </Col>
          </Row>

          {lines.length > 0 ? (
          <Card title="Line items" style={{ borderRadius: 12 }}>
            <AppTable
              rowKey="id"
              columns={lineColumns}
              dataSource={lines}
              pagination={false}
              locale={{ emptyText: <Empty description="No line items" /> }}
            />
          </Card>
          ) : null}

          <Card title="Official purchase order" style={{ borderRadius: 12 }}>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              This is the purchase order the buyer sent you.
            </Text>
            <Space wrap>
              <Button icon={<DownloadOutlined />} loading={downloading} onClick={handleDownloadPdf}>
                Download PO
              </Button>
              {official[0] ? (
                <Text type="secondary">{official[0].displayName}</Text>
              ) : null}
            </Space>
          </Card>

          {pack.length ? (
          <Card title="From the buyer" style={{ borderRadius: 12 }}>
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              Extra files the buyer included with this purchase order.
            </Text>
            <DocumentList
              embedded
              sections={[
                {
                  key: "pack",
                  title: "Supporting pack",
                  documents: pack.map((doc) => normalizeDocument(doc)),
                },
              ]}
              emptyDescription="No supporting files from the buyer"
            />
          </Card>
          ) : null}
        </Space>
      </PageShell>
    </AppLayout>
  );
}

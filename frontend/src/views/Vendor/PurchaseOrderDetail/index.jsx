import React from "react";
import { useParams } from "react-router-dom";
import {
  Button,
  Card,
  Descriptions,
  Empty,
  Flex,
  Space,
  Typography,
} from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import AppTable from "@components/common/AppTable";
import { useNotifier } from "@components/NotificationProvider";
import { VENDOR_ROUTES } from "@constants/vendor";
import {
  useAcknowledgePurchaseOrderMutation,
  useGetPurchaseOrderQuery,
} from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatCurrency, formatDate } from "@utils/buyer/format";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function VendorPurchaseOrderDetail() {
  const { id } = useParams();
  const notify = useNotifier();
  const { skipQuery } = useVendorAuth();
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

  const lineColumns = [
    { title: "Item", dataIndex: "itemName", key: "itemName" },
    {
      title: "Qty",
      key: "quantity",
      render: (_, row) => `${row.quantity} ${row.uom ?? ""}`.trim(),
    },
    {
      title: "Unit price",
      dataIndex: "unitPrice",
      key: "unitPrice",
      render: (value) => formatCurrency(value, po.currency ?? "INR"),
    },
    {
      title: "Line total",
      dataIndex: "lineTotal",
      key: "lineTotal",
      render: (value) => formatCurrency(value, po.currency ?? "INR"),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title={po.poCode}
        subtitle={po.rfq?.title ?? "Purchase order details"}
        backPath={VENDOR_ROUTES.purchaseOrders}
        extra={
          po.status === "ISSUED" ? (
            <Button
              type="primary"
              loading={acknowledging}
              onClick={handleAcknowledge}
            >
              Acknowledge order
            </Button>
          ) : null
        }
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Card style={{ borderRadius: 12 }}>
            <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
              <StatusBadge status={po.status} />
              <Text strong>
                {formatCurrency(po.netPayableAmount, po.currency ?? "INR")}
              </Text>
            </Flex>
            <Descriptions bordered size="small" column={{ xs: 1, md: 2 }} style={{ marginTop: 16 }}>
              <Descriptions.Item label="RFQ">{po.rfq?.rfqCode ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Issued">{formatDate(po.issuedAt)}</Descriptions.Item>
              <Descriptions.Item label="Payment terms">{po.paymentTerms ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Delivery terms">{po.deliveryTerms ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Expected delivery">
                {formatDate(po.expectedDeliveryDate)}
              </Descriptions.Item>
              <Descriptions.Item label="Acknowledged">
                {formatDate(po.acknowledgedAt)}
              </Descriptions.Item>
            </Descriptions>
          </Card>

          <Card title="Line items" style={{ borderRadius: 12 }}>
            <AppTable
              rowKey="id"
              columns={lineColumns}
              dataSource={po.lines ?? []}
              pagination={false}
              locale={{ emptyText: <Empty description="No line items" /> }}
            />
          </Card>
        </Space>
      </PageShell>
    </AppLayout>
  );
}

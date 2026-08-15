import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Card, Button, Empty } from "antd";
import { EyeOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/common/StatusBadge";
import { VENDOR_ROUTES } from "@constants/vendor";
import { useListVendorPurchaseOrdersQuery } from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatCurrency, formatDate } from "@utils/buyer/format";

export default function VendorPurchaseOrders() {
  const navigate = useNavigate();
  const { skipQuery } = useVendorAuth();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const { data, isLoading } = useListVendorPurchaseOrdersQuery(undefined, {
    skip: skipQuery,
  });

  const rows = Array.isArray(data) ? data : data?.data ?? [];
  const pagedRows = useMemo(() => {
    const start = (page - 1) * limit;
    return rows.slice(start, start + limit);
  }, [rows, page, limit]);

  const columns = useMemo(
    () => [
      { title: "PO Code", dataIndex: "poCode", key: "poCode" },
      {
        title: "RFQ",
        dataIndex: ["rfq", "rfqCode"],
        key: "rfqCode",
        render: (_, record) => record.rfq?.rfqCode ?? "—",
      },
      {
        title: "Type",
        key: "origin",
        render: (_, record) => (record.origin === "LEGACY" ? "Old" : "Live"),
      },
      {
        title: "Amount",
        dataIndex: "netPayableAmount",
        key: "netPayableAmount",
        render: (value, record) =>
          formatCurrency(value, record.rfq?.currency ?? record.currency ?? "INR"),
      },
      {
        title: "Sent",
        dataIndex: "issuedAt",
        key: "issuedAt",
        render: (value) => formatDate(value),
      },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        render: (status) => <StatusBadge status={status} />,
      },
      {
        title: "Actions",
        key: "actions",
        width: 100,
        render: (_, record) => (
          <Button
            type="link"
            size="small"
            icon={<EyeOutlined />}
            onClick={(event) => {
              event.stopPropagation();
              navigate(VENDOR_ROUTES.purchaseOrderDetail(record.id));
            }}
          >
            View
          </Button>
        ),
      },
    ],
    [navigate],
  );

  return (
    <AppLayout>
      <PageShell
        title="Purchase orders"
        subtitle="Orders issued to your organization"
        backPath={VENDOR_ROUTES.home}
      >
        <Card style={{ borderRadius: 16 }}>
          <DataTable
            rowKey="id"
            columns={columns}
            dataSource={pagedRows}
            loading={isLoading}
            meta={{
              page,
              limit,
              total: rows.length,
            }}
            onChange={(nextPage, nextLimit) => {
              setPage(nextPage);
              setLimit(nextLimit);
            }}
            onRow={(record) => ({
              onClick: () => navigate(VENDOR_ROUTES.purchaseOrderDetail(record.id)),
              style: { cursor: "pointer" },
            })}
            locale={{
              emptyText: <Empty description="No purchase orders yet" />,
            }}
          />
        </Card>
      </PageShell>
    </AppLayout>
  );
}

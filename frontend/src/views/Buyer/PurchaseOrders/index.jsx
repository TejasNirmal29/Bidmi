import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Card, Empty, Select, Space, Tabs } from "antd";
import { DownloadOutlined, EyeOutlined, PlusOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/common/StatusBadge";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatCurrency, formatDate } from "@utils/buyer/format";
import { downloadPurchaseOrderPdf } from "@utils/downloadExport";
import { useListBuyerPurchaseOrdersQuery } from "@redux/features/bid/bidApi";

const STATUS_FILTERS = [
  { value: "DRAFT", label: "Draft" },
  { value: "PENDING_APPROVAL", label: "Pending approval" },
  { value: "APPROVED", label: "PO Ready" },
  { value: "ISSUED", label: "Sent" },
  { value: "ACKNOWLEDGED", label: "Acknowledged" },
  { value: "DELIVERED", label: "Delivered" },
  { value: "CANCELLED", label: "Cancelled" },
  { value: "SUPERSEDED", label: "Superseded" },
];

export default function BuyerPurchaseOrders() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canAdminRfqActions } = useBuyerAuth();
  const [tab, setTab] = useState("live");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [status, setStatus] = useState();
  const [downloadingId, setDownloadingId] = useState(null);
  const origin = tab === "old" ? "LEGACY" : tab === "iravya" ? "IRAVYA" : "LIVE";
  const { data, isLoading, isFetching } = useListBuyerPurchaseOrdersQuery(
    { origin, page, limit, status },
    { skip: skipQuery },
  );

  const rows = data?.data ?? [];
  const meta = {
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };

  const handleDownload = async (record) => {
    setDownloadingId(record.id);
    try {
      await downloadPurchaseOrderPdf(record.id, `${record.poCode}.pdf`);
    } catch (err) {
      notify("error", {
        message: "Download failed",
        description: err?.message ?? "Could not download this purchase order.",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const columns = useMemo(
    () => [
      { title: "PO", dataIndex: "poCode", key: "poCode" },
      tab !== "old"
        ? {
            title: "RFQ / Request",
            key: "rfq",
            render: (_, record) => record.rfq?.rfqCode ?? record.iravyaRequest?.requestCode ?? "—",
          }
        : {
            title: "Vendor",
            key: "vendor",
            render: (_, record) => record.vendorNameSnapshot ?? record.vendor?.tradingName ?? "—",
          },
      tab !== "old"
        ? {
            title: "Vendor",
            key: "vendor",
            render: (_, record) => record.vendorNameSnapshot ?? record.vendor?.tradingName ?? "—",
          }
        : null,
      {
        title: "Amount",
        dataIndex: "netPayableAmount",
        key: "amount",
        render: (value, record) =>
          formatCurrency(value, record.rfq?.currency ?? record.currency ?? "INR"),
      },
      {
        title: "Issued",
        dataIndex: "issuedAt",
        key: "issuedAt",
        render: (value) => formatDate(value),
      },
      {
        title: "Status",
        dataIndex: "status",
        key: "status",
        render: (value) => <StatusBadge status={value} />,
      },
      {
        title: "Actions",
        key: "actions",
        width: 200,
        render: (_, record) => (
          <Space>
            <Button
              type="link"
              size="small"
              icon={<EyeOutlined />}
              onClick={(event) => {
                event.stopPropagation();
                navigate(BUYER_ROUTES.viewPurchaseOrder(record.id));
              }}
            >
              View
            </Button>
            {canAdminRfqActions &&
            ["DRAFT", "PENDING_APPROVAL", "APPROVED"].includes(record.status) ? (
              <Button
                type="link"
                size="small"
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(BUYER_ROUTES.viewPurchaseOrder(record.id));
                }}
              >
                Edit
              </Button>
            ) : null}
            {canAdminRfqActions &&
            ["DRAFT", "APPROVED"].includes(record.status) ? (
              <Button
                type="link"
                size="small"
                onClick={(event) => {
                  event.stopPropagation();
                  navigate(BUYER_ROUTES.viewPurchaseOrder(record.id));
                }}
              >
                Send
              </Button>
            ) : null}
            <Button
              type="link"
              size="small"
              icon={<DownloadOutlined />}
              loading={downloadingId === record.id}
              onClick={(event) => {
                event.stopPropagation();
                handleDownload(record);
              }}
            >
              PDF
            </Button>
          </Space>
        ),
      },
    ].filter(Boolean),
    [navigate, tab, downloadingId, canAdminRfqActions],
  );

  const renderTable = () => (
    <Card style={{ borderRadius: 16 }}>
      <DataTable
        rowKey="id"
        columns={columns}
        dataSource={rows}
        loading={isLoading || isFetching}
        meta={meta}
        onChange={(nextPage, nextLimit) => {
          setPage(nextPage);
          setLimit(nextLimit);
        }}
        onRow={(record) => ({
          onClick: () => navigate(BUYER_ROUTES.viewPurchaseOrder(record.id)),
          style: { cursor: "pointer" },
        })}
        locale={{
          emptyText: (
            <Empty
              description={
                tab === "old"
                  ? "No old purchase orders filed yet."
                  : tab === "iravya"
                    ? "No Iravya Procurement purchase orders yet. Accept an Iravya offer to generate draft purchase orders."
                    : "No live purchase orders yet. Create one from an awarded bid."
              }
            />
          ),
        }}
      />
    </Card>
  );

  return (
    <AppLayout>
      <PageShell
        title="Purchase orders"
        subtitle="Purchase orders for awarded bids, Iravya Procurement and filed records"
        backPath={BUYER_ROUTES.home}
        extra={
          <Space wrap>
            <Select
              allowClear
              placeholder="Status"
              style={{ minWidth: 160 }}
              options={STATUS_FILTERS}
              value={status}
              onChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
            />
            {tab === "old" && canAdminRfqActions ? (
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => navigate(BUYER_ROUTES.createLegacyPurchaseOrder)}
              >
                File old PO
              </Button>
            ) : null}
          </Space>
        }
      >
        <Tabs
          activeKey={tab}
          onChange={(key) => {
            setTab(key);
            setPage(1);
            setStatus(undefined);
          }}
          items={[
            { key: "live", label: "Live POs", children: renderTable() },
            { key: "iravya", label: "Iravya Procurement POs", children: renderTable() },
            { key: "old", label: "Old POs", children: renderTable() },
          ]}
        />
      </PageShell>
    </AppLayout>
  );
}

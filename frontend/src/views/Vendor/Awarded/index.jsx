import React from "react";
import { useNavigate } from "react-router-dom";
import { Card, Tag, Button, Typography } from "antd";
import { EyeOutlined, TrophyOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/common/StatusBadge";
import EmptyState from "@components/common/EmptyState";
import { VENDOR_ROUTES } from "@constants/vendor";
import { useGetVendorAwardStatusQuery } from "@redux/features/bid/bidApi";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import { formatDate, formatCurrency } from "@utils/buyer/format";

const { Text } = Typography;

export default function VendorAwarded() {
  const navigate = useNavigate();
  const { skipQuery } = useVendorAuth();
  const { data, isLoading, isFetching, error, refetch } =
    useGetVendorAwardStatusQuery(undefined, { skip: skipQuery });

  const rows = Array.isArray(data) ? data : data?.data ?? [];

  const openView = (record) => {
    if (record.id) navigate(VENDOR_ROUTES.bidDetail(record.id));
  };

  const columns = [
    {
      title: "RFQ Code",
      dataIndex: "rfqCode",
      key: "rfqCode",
      width: 140,
      render: (value) => (
        <Text style={{ color: "var(--primary)" }}>{value}</Text>
      ),
    },
    {
      title: "Title",
      dataIndex: "title",
      key: "title",
      ellipsis: true,
    },
    {
      title: "Awarded On",
      dataIndex: "awardedAt",
      key: "awardedAt",
      width: 140,
      render: (value) => formatDate(value),
    },
    {
      title: "Amount",
      dataIndex: "awardedAmount",
      key: "awardedAmount",
      width: 160,
      render: (value, record) =>
        value != null
          ? formatCurrency(value, record.currency ?? "INR")
          : "—",
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 140,
      render: (status) => <StatusBadge status={status} />,
    },
    {
      title: "Outcome",
      key: "outcome",
      width: 120,
      render: () => (
        <Tag color="green" variant="outlined">
          Awarded
        </Tag>
      ),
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
            openView(record);
          }}
        >
          View
        </Button>
      ),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title="Awarded"
        subtitle="RFQs where your company was selected as the winning bidder"
        backPath={VENDOR_ROUTES.home}
        icon={<TrophyOutlined />}
      >
        <Card>
          <DataTable
            rowKey={(row) => row.id ?? row.rfqCode}
            columns={columns}
            dataSource={Array.isArray(rows) ? rows : []}
            loading={isLoading || isFetching}
            error={error}
            onRetry={refetch}
            onRow={(record) => ({
              onClick: () => openView(record),
              style: { cursor: "pointer" },
            })}
            locale={{
              emptyText: (
                <EmptyState
                  title="No awards yet"
                  description="This list shows RFQs the buyer formally awarded to your company. Ranking L1 or an RFQ marked Completed does not mean you were awarded — the buyer must select a winner on the evaluation screen."
                />
              ),
            }}
          />
        </Card>
      </PageShell>
    </AppLayout>
  );
}

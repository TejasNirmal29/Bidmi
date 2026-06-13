import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Button,
  Card,
  Flex,
  Input,
  Select,
  Space,
  Tabs,
  Typography,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import StatusBadge from "@components/Buyer/StatusBadge";
import EmptyState from "@components/Buyer/EmptyState";
import {
  BUYER_ROUTES,
  ONGOING_STATUSES,
  PAST_STATUSES,
  RFQ_CATEGORIES,
} from "@constants/buyer";
import { useListRfqsQuery } from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { formatDate } from "@utils/buyer/format";

const { Text } = Typography;

export default function AllBids() {
  const navigate = useNavigate();
  const { skipQuery, canCreateRfq } = useBuyerAuth();
  const [tab, setTab] = useState("ongoing");
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(undefined);
  const [categoryFilter, setCategoryFilter] = useState(undefined);

  const tabStatusIn = useMemo(() => {
    if (statusFilter) return undefined;
    const statuses = tab === "ongoing" ? ONGOING_STATUSES : PAST_STATUSES;
    return statuses.join(",");
  }, [tab, statusFilter]);

  const { data, isLoading, isFetching, error, refetch } = useListRfqsQuery(
    {
      page,
      limit,
      search: search || undefined,
      status: statusFilter,
      statusIn: tabStatusIn,
      category: categoryFilter,
    },
    { skip: skipQuery },
  );

  const { data: summaryData } = useListRfqsQuery(
    { page: 1, limit: 1 },
    { skip: skipQuery },
  );

  const { data: ongoingSummary } = useListRfqsQuery(
    { page: 1, limit: 1, statusIn: ONGOING_STATUSES.join(",") },
    { skip: skipQuery },
  );

  const { data: pastSummary } = useListRfqsQuery(
    { page: 1, limit: 1, statusIn: PAST_STATUSES.join(",") },
    { skip: skipQuery },
  );

  const rows = data?.data ?? [];
  const meta = {
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };



  const columns = [
    {
      title: "RFQ Code",
      dataIndex: "rfqCode",
      key: "rfqCode",
      render: (value) => (
        <Text strong style={{ fontFamily: "monospace", color: "var(--primary)" }}>
          {value}
        </Text>
      ),
    },
    {
      title: "Title",
      dataIndex: "title",
      key: "title",
      render: (value, record) => (
        <div>
          <Text strong>{value}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {record.requestingDept}
          </Text>
        </div>
      ),
    },
    {
      title: "Category",
      dataIndex: "category",
      key: "category",
    },
    {
      title: "Deadline",
      dataIndex: "submissionDeadline",
      key: "submissionDeadline",
      render: (value) => formatDate(value),
    },
    {
      title: "Vendors",
      key: "vendors",
      render: (_, record) => record.invitedVendorCount ?? 0,
    },
    {
      title: "Quotes",
      key: "quotes",
      render: (_, record) => record.quotationCount ?? 0,
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (status) => <StatusBadge status={status} />,
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title="All Bids"
        subtitle="Manage every bid across its lifecycle"
        backPath={BUYER_ROUTES.home}
       
      >
        <Flex justify="space-between" wrap="wrap" gap={12} style={{ marginBottom: 16 }}>
          <Space wrap>
            <Input.Search
              placeholder="Search RFQs..."
              allowClear
              onSearch={(value) => {
                setSearch(value);
                setPage(1);
              }}
              style={{ width: 240 }}
            />
            <Select
              allowClear
              placeholder="Status"
              style={{ width: 160 }}
              value={statusFilter}
              onChange={(value) => {
                setStatusFilter(value);
                setPage(1);
              }}
              options={Object.entries({
                DRAFT: "Draft",
                PUBLISHED: "Published",
                OPEN: "Open",
                EVALUATION: "Evaluation",
                AWARDED: "Awarded",
                CLOSED: "Closed",
                CANCELLED: "Cancelled",
              }).map(([value, label]) => ({ value, label }))}
            />
            <Select
              allowClear
              placeholder="Category"
              style={{ width: 180 }}
              value={categoryFilter}
              onChange={(value) => {
                setCategoryFilter(value);
                setPage(1);
              }}
              options={RFQ_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </Space>
          {canCreateRfq && (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => navigate(BUYER_ROUTES.createBid)}
            >
              Create Bid
            </Button>
          )}
        </Flex>

     
        <Tabs
          activeKey={tab}
          onChange={(key) => {
            setTab(key);
            setStatusFilter(undefined);
            setPage(1);
          }}
          items={[
            { key: "ongoing", label: "Ongoing Bids" },
            { key: "past", label: "Past Bids" },
          ]}
        />

        <Card style={{ borderRadius: 12 }}>
          {error ? (
            <EmptyState
              description="Failed to load RFQs"
              actionLabel="Retry"
              onAction={refetch}
            />
          ) : (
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
              locale={{
                emptyText: (
                  <EmptyState
                    description="No RFQs match your filters"
                    actionLabel={canCreateRfq ? "Create Bid" : undefined}
                    onAction={
                      canCreateRfq
                        ? () => navigate(BUYER_ROUTES.createBid)
                        : undefined
                    }
                  />
                ),
              }}
              onRow={(record) => ({
                onClick: () => navigate(BUYER_ROUTES.bidDetail(record.id)),
                style: { cursor: "pointer" },
              })}
            />
          )}
        </Card>
      </PageShell>
    </AppLayout>
  );
}

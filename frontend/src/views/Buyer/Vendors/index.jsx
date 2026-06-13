import React, { useState } from "react";
import { Card, Input, Rate, Select, Space, Tag, Typography } from "antd";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import EmptyState from "@components/Buyer/EmptyState";
import { BUYER_ROUTES, RFQ_CATEGORIES } from "@constants/buyer";
import { useListVendorsQuery } from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";

const { Text } = Typography;

export default function Vendors() {
  const { skipQuery } = useBuyerAuth();
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState(undefined);

  const { data, isLoading, isFetching, error, refetch } = useListVendorsQuery(
    {
      page,
      limit,
      search: search || undefined,
      supplyCategory: category,
    },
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
      title: "Code",
      dataIndex: "vendorCode",
      key: "vendorCode",
      render: (value) => (
        <Text strong style={{ fontFamily: "monospace" }}>
          {value}
        </Text>
      ),
    },
    {
      title: "Vendor",
      dataIndex: "tradingName",
      key: "tradingName",
      render: (value, record) => (
        <div>
          <Text strong>{value}</Text>
          <br />
          <Text type="secondary" style={{ fontSize: 12 }}>
            {record.primaryContactName ?? record.primaryEmail}
          </Text>
        </div>
      ),
    },
    {
      title: "Category",
      dataIndex: "supplyCategory",
      key: "supplyCategory",
    },
    {
      title: "Location",
      key: "location",
      render: (_, record) =>
        [record.city, record.state].filter(Boolean).join(", ") || "—",
    },
    {
      title: "Rating",
      dataIndex: "rating",
      key: "rating",
      render: (value) => <Rate disabled allowHalf value={Number(value) || 0} />,
    },
    {
      title: "Certifications",
      dataIndex: "certifications",
      key: "certifications",
      render: (values) =>
        (values ?? []).slice(0, 2).map((cert) => (
          <Tag key={cert} style={{ marginBottom: 4 }}>
            {cert}
          </Tag>
        )),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title="Vendors"
        subtitle="Active vendor directory for RFQ invitations"
        backPath={BUYER_ROUTES.home}
       
      >
    

        <Space wrap style={{ marginBottom: 16 }}>
          <Input.Search
            placeholder="Search vendors..."
            allowClear
            onSearch={(value) => {
              setSearch(value);
              setPage(1);
            }}
            style={{ width: 260 }}
          />
          <Select
            allowClear
            placeholder="Category"
            style={{ width: 180 }}
            value={category}
            onChange={(value) => {
              setCategory(value);
              setPage(1);
            }}
            options={RFQ_CATEGORIES.map((c) => ({ value: c, label: c }))}
          />
        </Space>

        <Card style={{ borderRadius: 12 }}>
          {error ? (
            <EmptyState
              description="Failed to load vendors"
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
                  <EmptyState description="No vendors match your search" />
                ),
              }}
            />
          )}
        </Card>
      </PageShell>
    </AppLayout>
  );
}

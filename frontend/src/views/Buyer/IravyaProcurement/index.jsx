import React, { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  Select,
  Space,
  Tag,
} from "antd";
import { CheckCircleOutlined, ClearOutlined, EditOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import {
  useGetIravyaCatalogQuery,
  useGetIravyaConfigQuery,
  useListIravyaRequestsQuery,
} from "@redux/api/iravyaProcurementApi";
import Helpers from "@helpers/common";
import DataTable from "@components/DataTable";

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
  const navigate = useNavigate();
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState(undefined);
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
  const columns = [
    { title: "Reference", dataIndex: "requestCode", key: "requestCode", width: 145, render: (value) => value ?? "—" },
    { title: "RFQ title", dataIndex: "title", key: "title", ellipsis: true, render: (value) => value ?? "—" },
    { title: "Items", key: "items", width: 90, render: (_, row) => row.items?.length ?? 0 },
    { title: "Delivery location", dataIndex: "deliveryLocation", key: "deliveryLocation", width: 180, ellipsis: true, render: (value) => value ?? "—" },
    { title: "Delivery date", dataIndex: "requiredBy", key: "requiredBy", width: 130, render: (date) => date ? dayjs(date).format("DD MMM YYYY") : "—" },
    { title: "Status", dataIndex: "status", key: "status", width: 165, render: (value) => <Tag color={STATUS[value]?.[1] ?? "default"}>{STATUS[value]?.[0] ?? value}</Tag> },
    {
      title: "Next action",
      key: "actions",
      width: 100,
      render: (_, row) => (
        <Space wrap>
          <Button size="small" aria-label="View request" title="View request" icon={<EyeOutlined />} onClick={() => navigate(`/buyer/iravya-procurement/requests/${row.id}`)} />
          {canCreate && (row.requesterId === (user?.id ?? user?.sub) || isAdmin) && ["DRAFT", "CHANGES_REQUESTED"].includes(row.status) && <Button size="small" aria-label="Edit request" title="Edit request" icon={<EditOutlined />} onClick={(event) => { event.stopPropagation(); navigate(`/buyer/iravya-procurement/requests/${row.id}/edit`); }} />}
          {isAdmin && row.status === "PENDING_APPROVAL" && <Button size="small" type="primary" aria-label="Review request" title="Review request" icon={<CheckCircleOutlined />} onClick={(event) => { event.stopPropagation(); navigate(`/buyer/iravya-procurement/requests/${row.id}`); }} />}
        </Space>
      ),
    },
  ];

  if (configQuery.isLoading) return <AppLayout><PageShell title="Iravya Procurement" backPath="/buyer/home"><Card loading /></PageShell></AppLayout>;
  if (configQuery.isError || !config) {
    return <AppLayout><PageShell title="Iravya Procurement" subtitle="Create requests, track approvals, and review offers." backPath="/buyer/home"><Alert type="info" showIcon message="Procurement is not enabled for this company" description="Ask your BID MI administrator about your organization's plan entitlements." /></PageShell></AppLayout>;
  }

  return (
    <AppLayout>
      <PageShell
        title="Iravya Procurement"
        subtitle="Create requests, track approvals, and review procurement offers."
        backPath="/buyer/home"
      >
        <Flex vertical gap={12}>
          {requestQuery.isError && <Alert type="error" showIcon message="Could not load service requests" description={errorMessage(requestQuery.error)} />}
          {!industry && <Alert type="warning" showIcon message="An industry catalog is not assigned" description="Ask your Bidmi platform administrator to assign one industry catalog to this company before creating requests." />}
          {catalogQuery.isError && <Alert type="warning" showIcon message="The industry catalog could not be loaded" description={errorMessage(catalogQuery.error)} />}
          <Card
            className="page-table-card iravya-procurement-table-card"
            size="small"
            styles={{ body: { padding: 0 } }}
          >
            <DataTable
              rowKey="id"
              columns={columns}
              onRow={(row) => ({
                onClick: () => navigate(`/buyer/iravya-procurement/requests/${row.id}`),
                style: { cursor: "pointer" },
              })}
              dataSource={filteredRows}
              loading={requestQuery.isLoading}
              size="small"
              locale={{ emptyText: <Empty description={requestQuery.isError ? "Request list unavailable" : search || statusFilter ? "No requests match these filters" : "No service requests yet"} /> }}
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
                      disabled={!config.defaultIndustry || catalogQuery.isLoading || catalogQuery.isError || catalogRows.length === 0}
                      title={!config.defaultIndustry ? "Ask your platform administrator to assign this organization an industry catalog." : catalogQuery.isError ? "The industry catalog is unavailable." : catalogRows.length === 0 ? "No active items are configured in this catalog." : undefined}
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

    </AppLayout>
  );
}

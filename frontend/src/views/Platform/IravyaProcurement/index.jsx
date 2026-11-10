import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Card, Input, Select, Space, Table, Tag, Tooltip, Typography } from "antd";
import { DollarOutlined, EyeOutlined, SearchOutlined, TeamOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useListPlatformIravyaRequestsQuery } from "@redux/api/platformApi";
import Helpers from "@helpers/common";

const { Text } = Typography;
const STATUS_COLORS = { APPROVED: "blue", DELIVERY_FAILED: "red", SENT_TO_RIPL: "cyan", RESPONSE_RECEIVED: "green", OFFER_SELECTED: "purple", IN_PROGRESS: "processing", COMPLETED: "default" };
const STATUS_OPTIONS = ["ALL", "APPROVED", "DELIVERY_FAILED", "SENT_TO_RIPL", "RESPONSE_RECEIVED", "OFFER_SELECTED", "IN_PROGRESS", "COMPLETED"];
const OFFER_EDIT_STATUSES = ["APPROVED", "SENT_TO_RIPL", "RESPONSE_RECEIVED"];

export default function PlatformIravyaProcurement() {
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const query = useMemo(() => ({ page, limit: 20, ...(search.trim() ? { search: search.trim() } : {}), ...(status !== "ALL" ? { status } : {}) }), [page, search, status]);
  const { data, isLoading, isFetching, isError, error } = useListPlatformIravyaRequestsQuery(query);
  const requests = data?.data ?? [];
  const columns = [
    { title: "Request", key: "request", render: (_, row) => <Space direction="vertical" size={0}><Text strong>{row.requestCode}</Text><Text>{row.title}</Text></Space> },
    { title: "Company", dataIndex: ["organization", "name"], width: 210 },
    { title: "Industry", dataIndex: "industry", width: 170 },
    { title: "Items", key: "items", width: 90, render: (_, row) => row.items?.length ?? 0 },
    { title: "Status", dataIndex: "status", width: 180, render: (value) => <Tag color={STATUS_COLORS[value] ?? "default"}>{String(value ?? "").replaceAll("_", " ")}</Tag> },
    { title: "Updated", dataIndex: "updatedAt", width: 140, render: (value) => value ? dayjs(value).format("DD MMM YYYY") : "—" },
    { title: "Actions", key: "actions", width: 112, align: "right", render: (_, row) => <Space size={4}>
      <Tooltip title="View request"><Button type="text" aria-label={`View ${row.requestCode}`} icon={<EyeOutlined />} onClick={(event) => { event.stopPropagation(); navigate(`/platform/iravya-procurement/${row.id}`); }} /></Tooltip>
      <Tooltip title="Pricing & vendor"><Button type="text" aria-label={`Pricing and vendor for ${row.requestCode}`} icon={<DollarOutlined />} disabled={!OFFER_EDIT_STATUSES.includes(row.status)} onClick={(event) => { event.stopPropagation(); navigate(`/platform/iravya-procurement/${row.id}/pricing`); }} /></Tooltip>
    </Space> },
  ];

  return <AppLayout><PageShell title="Iravya Procurement" subtitle="Review approved company requests, prepare customer offers, and coordinate fulfilment." backPath="/platform/home" backLabel="Back to Platform home" extra={<Space><Button icon={<TeamOutlined />} onClick={() => navigate("/platform/iravya-procurement/vendors")}>Iravya Vendors</Button></Space>}>
    {isError && <Alert type="error" showIcon message="Procurement requests could not be loaded" description={Helpers.errorHandler(error?.data ?? error)} style={{ marginBottom: 16 }} />}
    <Card style={{ marginBottom: 16 }}><Space wrap>
      <Input allowClear prefix={<SearchOutlined />} placeholder="Search request, company, or industry" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} style={{ width: 320 }} />
      <Select value={status} onChange={(value) => { setStatus(value); setPage(1); }} options={STATUS_OPTIONS.map((value) => ({ value, label: value === "ALL" ? "All statuses" : value.replaceAll("_", " ") }))} style={{ minWidth: 210 }} />
    </Space></Card>
    <Card styles={{ body: { padding: 0 } }}><Table rowKey="id" columns={columns} dataSource={requests} loading={isLoading || isFetching} scroll={{ x: 980 }} pagination={{ current: data?.page ?? page, pageSize: data?.limit ?? 20, total: data?.total ?? 0, showSizeChanger: false, onChange: setPage }} onRow={(row) => ({ onClick: () => navigate(`/platform/iravya-procurement/${row.id}`), style: { cursor: "pointer" } })} locale={{ emptyText: isLoading ? "Loading requests…" : "No approved requests match these filters." }} /></Card>
  </PageShell></AppLayout>;
}

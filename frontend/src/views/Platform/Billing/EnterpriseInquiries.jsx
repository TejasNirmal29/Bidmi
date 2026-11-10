import { Alert, Button, Empty, Select, Space, Table, Tag, Typography, message } from "antd";
import { useGetPlatformEnterpriseInquiriesQuery, useUpdatePlatformEnterpriseInquiryStatusMutation } from "@redux/api/billingApi";

const { Text } = Typography;
const STATUSES = ["NEW", "CONTACTED", "QUALIFIED", "CLOSED"];

export default function EnterpriseInquiries() {
  const query = useGetPlatformEnterpriseInquiriesQuery({ limit: 50 });
  const [updateStatus, updateState] = useUpdatePlatformEnterpriseInquiryStatusMutation();

  async function changeStatus(id, status) {
    try {
      await updateStatus({ id, status }).unwrap();
      message.success("Inquiry status updated.");
    } catch (error) {
      message.error(error?.data?.message ?? "Inquiry status could not be updated.");
    }
  }

  const columns = [
    { title: "Organization", dataIndex: "organization", key: "organization" },
    { title: "Contact", key: "contact", render: (_, row) => <Space direction="vertical" size={0}><Text>{row.contactName}</Text><Text type="secondary">{row.email}</Text>{row.phone ? <Text type="secondary">{row.phone}</Text> : null}</Space> },
    { title: "Requirements", dataIndex: "message", key: "message", render: (value) => <Text style={{ whiteSpace: "pre-wrap" }}>{value}</Text> },
    { title: "Received", dataIndex: "createdAt", key: "createdAt", render: (value) => new Date(value).toLocaleString() },
    { title: "Status", dataIndex: "status", key: "status", render: (value) => <Tag color={value === "CLOSED" ? "default" : value === "QUALIFIED" ? "blue" : value === "CONTACTED" ? "gold" : "green"}>{value}</Tag> },
    { title: "Next step", key: "action", render: (_, row) => row.status === "CLOSED" ? <Text type="secondary">Closed</Text> : <Select aria-label={`Update status for ${row.organization}`} value={row.status} style={{ width: 145 }} loading={updateState.isLoading} onChange={(status) => changeStatus(row.id, status)} options={STATUSES.filter((status) => status !== "NEW" && status !== row.status).map((status) => ({ value: status, label: status }))} /> },
  ];

  return <Space direction="vertical" style={{ width: "100%" }}>
    <Alert type="info" showIcon message="Inquiry intake only" description="These records are sales enquiries. No price, quote, contract, subscription, or entitlement is created or approved here. Contact details are visible only to platform operators." />
    {query.isError ? <Alert type="warning" message="Enterprise enquiries could not be loaded." /> : null}
    <Table rowKey="id" columns={columns} dataSource={query.data?.items ?? []} loading={query.isLoading || query.isFetching} pagination={false} scroll={{ x: 1000 }} locale={{ emptyText: <Empty description="No Enterprise enquiries yet." /> }} />
    {query.data?.nextCursor ? <Text type="secondary">More enquiries are available. Refresh after reviewing the newest 50.</Text> : null}
    <Button onClick={() => query.refetch()} loading={query.isFetching}>Refresh enquiries</Button>
  </Space>;
}

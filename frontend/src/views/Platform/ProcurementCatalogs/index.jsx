import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Alert, Button, Empty, Input, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { AppstoreOutlined, EyeOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useListPlatformProcurementCatalogsQuery, useSetPlatformProcurementCatalogStatusMutation } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function ProcurementCatalogs() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const { data = [], isLoading, isError } = useListPlatformProcurementCatalogsQuery({ includeArchived: true });
  const [setCatalogStatus, { isLoading: isSaving }] = useSetPlatformProcurementCatalogStatusMutation();

  const catalogs = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return data.filter((catalog) => {
      const matchesSearch = !normalizedSearch || catalog.name.toLocaleLowerCase().includes(normalizedSearch);
      const matchesStatus = status === "ALL" || (status === "ACTIVE" ? catalog.isActive : !catalog.isActive);
      return matchesSearch && matchesStatus;
    });
  }, [data, search, status]);
  const activeCount = data.filter((catalog) => catalog.isActive).length;

  const toggleCatalog = async (catalog) => {
    try {
      await setCatalogStatus({ id: catalog.id, isActive: !catalog.isActive }).unwrap();
      notify("success", { message: catalog.isActive ? "Industry catalog archived" : "Industry catalog restored" });
    } catch (error) {
      notify("error", { message: "Could not update industry catalog", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  const columns = [
    {
      title: "Industry catalog",
      dataIndex: "name",
      render: (name, catalog) => (
        <Space align="start" size={10}>
          <AppstoreOutlined style={{ color: "#701a40", marginTop: 4 }} />
          <Space direction="vertical" size={0}>
            <Button type="link" style={{ padding: 0, height: "auto", fontWeight: 600 }} onClick={() => navigate(`/platform/procurement-catalogs/${catalog.id}`)}>
              {name}
            </Button>
            <Text type="secondary">{catalog._count?.categories ?? 0} categories</Text>
          </Space>
        </Space>
      ),
    },
    {
      title: "Availability",
      dataIndex: "isActive",
      width: 150,
      render: (isActive) => <Tag color={isActive ? "green" : "default"}>{isActive ? "Available" : "Archived"}</Tag>,
    },
    {
      title: "Actions",
      key: "actions",
      width: 210,
      align: "right",
      render: (_, catalog) => (
        <Space size={4}>
          <Button type="link" icon={<EyeOutlined />} onClick={() => navigate(`/platform/procurement-catalogs/${catalog.id}`)}>Open</Button>
          <Popconfirm
            title={catalog.isActive ? "Archive this industry catalog?" : "Restore this industry catalog?"}
            description={catalog.isActive
              ? "Companies will no longer be able to use this catalog for new requests. Existing requests stay unchanged."
              : "This catalog will be available for company setup and new requests again."}
            okText={catalog.isActive ? "Archive catalog" : "Restore catalog"}
            cancelText="Cancel"
            okButtonProps={{ danger: catalog.isActive, loading: isSaving }}
            onConfirm={() => toggleCatalog(catalog)}
          >
            <Button type="link" danger={catalog.isActive} disabled={isSaving}>{catalog.isActive ? "Archive" : "Restore"}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title="Procurement Catalogs"
        subtitle="Maintain the industry, category, and item lists used in company requests and vendor matching. Catalog management is a platform capability; it has no separate purchase."
        backPath="/platform/home"
        backLabel="Back to Platform home"
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/platform/procurement-catalogs/new")}>Add industry catalog</Button>}
      >
        <Alert
          type="info"
          showIcon
          message="One shared catalog library"
          description="Active catalogs are used across the platform. Companies use the industry assigned to their procurement setup."
          style={{ marginBottom: 16 }}
        />
        {isError && (
          <Alert type="error" showIcon message="Catalogs could not be loaded" description="Check the connection and try again before changing catalog data." style={{ marginBottom: 16 }} />
        )}
        <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
          <Space wrap>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search industry catalogs"
              aria-label="Search industry catalogs"
              style={{ width: 300, maxWidth: "100%" }}
            />
            <Select
              value={status}
              onChange={setStatus}
              aria-label="Filter catalogs by availability"
              style={{ width: 170 }}
              options={[
                { value: "ALL", label: "All catalogs" },
                { value: "ACTIVE", label: "Available" },
                { value: "ARCHIVED", label: "Archived" },
              ]}
            />
          </Space>
          <Text type="secondary">{activeCount} of {data.length} catalogs available</Text>
        </Space>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={catalogs}
          loading={isLoading}
          pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50], showTotal: (total) => `${total} catalog${total === 1 ? "" : "s"}` }}
          locale={{
            emptyText: isError
              ? "Catalog list unavailable"
              : data.length === 0
                ? <Empty description="No industry catalogs yet"><Button type="primary" icon={<PlusOutlined />} onClick={() => navigate("/platform/procurement-catalogs/new")}>Add your first catalog</Button></Empty>
                : <Empty description="No catalogs match these filters" />,
          }}
        />
      </PageShell>
    </AppLayout>
  );
}

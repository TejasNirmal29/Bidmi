import { useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Empty, Input, Popconfirm, Select, Space, Table, Tag, Typography } from "antd";
import { AppstoreOutlined, EyeOutlined, PlusOutlined, SearchOutlined, UnorderedListOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useGetPlatformProcurementCatalogQuery, useSetPlatformProcurementCategoryStatusMutation } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function CatalogDetail() {
  const { catalogId } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const { data: catalog, isLoading, isError } = useGetPlatformProcurementCatalogQuery(catalogId);
  const [setCategoryStatus, { isLoading: isSaving }] = useSetPlatformProcurementCategoryStatusMutation();

  const categories = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase();
    return (catalog?.categories ?? []).filter((category) => {
      const matchesSearch = !normalizedSearch || category.name.toLocaleLowerCase().includes(normalizedSearch);
      const matchesStatus = status === "ALL" || (status === "ACTIVE" ? category.isActive : !category.isActive);
      return matchesSearch && matchesStatus;
    });
  }, [catalog?.categories, search, status]);
  const activeCount = (catalog?.categories ?? []).filter((category) => category.isActive).length;

  const toggleCategory = async (category) => {
    try {
      await setCategoryStatus({ id: category.id, isActive: !category.isActive }).unwrap();
      notify("success", { message: category.isActive ? "Category archived" : "Category restored" });
    } catch (error) {
      notify("error", { message: "Could not update category", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  const columns = [
    {
      title: "Category",
      dataIndex: "name",
      render: (name, category) => (
        <Space align="start" size={10}>
          <UnorderedListOutlined style={{ color: "#701a40", marginTop: 4 }} />
          <Space direction="vertical" size={0}>
            <Button type="link" style={{ padding: 0, height: "auto", fontWeight: 600 }} onClick={() => navigate(`/platform/procurement-catalogs/categories/${category.id}`)}>{name}</Button>
            <Text type="secondary">{category._count?.items ?? 0} items</Text>
          </Space>
        </Space>
      ),
    },
    { title: "Availability", dataIndex: "isActive", width: 150, render: (isActive) => <Tag color={isActive ? "green" : "default"}>{isActive ? "Available" : "Archived"}</Tag> },
    {
      title: "Actions",
      key: "actions",
      width: 210,
      align: "right",
      render: (_, category) => (
        <Space size={4}>
          <Button type="link" icon={<EyeOutlined />} onClick={() => navigate(`/platform/procurement-catalogs/categories/${category.id}`)}>Open</Button>
          <Popconfirm
            title={category.isActive ? "Archive this category?" : "Restore this category?"}
            description={category.isActive
              ? "Items in this category will no longer be selectable in new requests. Existing requests stay unchanged."
              : "This category and its active items will be available for new requests again."}
            okText={category.isActive ? "Archive category" : "Restore category"}
            cancelText="Cancel"
            okButtonProps={{ danger: category.isActive, loading: isSaving }}
            onConfirm={() => toggleCategory(category)}
          >
            <Button type="link" danger={category.isActive} disabled={isSaving || !catalog?.isActive}>{category.isActive ? "Archive" : "Restore"}</Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title={catalog?.name || "Industry catalog"}
        subtitle="Add categories to organize the items companies can request and vendors can supply."
        backPath="/platform/procurement-catalogs"
        backLabel="Back to catalogs"
        extra={<Button type="primary" icon={<PlusOutlined />} disabled={isError || !catalog?.isActive} onClick={() => navigate(`/platform/procurement-catalogs/${catalogId}/categories/new`)}>Add category</Button>}
      >
        {isError && <Alert type="error" showIcon message="Industry catalog could not be loaded" description="Return to the catalog list and try opening it again." style={{ marginBottom: 16 }} />}
        {catalog && !catalog.isActive && <Alert type="warning" showIcon message="This industry catalog is archived" description="Companies cannot use it for new requests. Restore the catalog before creating or restoring categories." style={{ marginBottom: 16 }} />}
        <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
          <Space wrap>
            <Input allowClear prefix={<SearchOutlined />} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search categories" aria-label="Search categories" style={{ width: 300, maxWidth: "100%" }} />
            <Select
              value={status}
              onChange={setStatus}
              aria-label="Filter categories by availability"
              style={{ width: 170 }}
              options={[{ value: "ALL", label: "All categories" }, { value: "ACTIVE", label: "Available" }, { value: "ARCHIVED", label: "Archived" }]}
            />
          </Space>
          <Text type="secondary">{activeCount} of {(catalog?.categories ?? []).length} categories available</Text>
        </Space>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={categories}
          loading={isLoading}
          pagination={{ pageSize: 10, showSizeChanger: true, pageSizeOptions: [10, 20, 50], showTotal: (total) => `${total} categor${total === 1 ? "y" : "ies"}` }}
          locale={{
            emptyText: isError
              ? "Catalog data unavailable"
              : (catalog?.categories ?? []).length === 0
                ? <Empty description="No categories in this industry yet"><Button type="primary" icon={<PlusOutlined />} disabled={!catalog?.isActive} onClick={() => navigate(`/platform/procurement-catalogs/${catalogId}/categories/new`)}>Add the first category</Button></Empty>
                : <Empty description="No categories match these filters" />,
          }}
        />
      </PageShell>
    </AppLayout>
  );
}

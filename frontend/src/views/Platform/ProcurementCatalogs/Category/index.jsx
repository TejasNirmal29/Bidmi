import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Checkbox, Empty, Input, Popconfirm, Space, Table, Tag, Typography } from "antd";
import { PlusOutlined, SearchOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useGetPlatformProcurementCategoryQuery, useSetPlatformProcurementItemStatusMutation } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function CategoryDetail() {
  const { categoryId } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [includeArchived, setIncludeArchived] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);

  const { data, isLoading, isFetching, isError } = useGetPlatformProcurementCategoryQuery({
    id: categoryId,
    page,
    limit: pageSize,
    search: debouncedSearch || undefined,
    includeArchived,
  });
  const [setItemStatus, { isLoading: isSaving }] = useSetPlatformProcurementItemStatusMutation();
  const category = data?.category;
  const canAddItem = Boolean(category?.isActive && category?.catalog?.isActive);

  const toggleItem = async (item) => {
    try {
      await setItemStatus({ id: item.id, isActive: !item.isActive }).unwrap();
      notify("success", { message: item.isActive ? "Item archived" : "Item restored" });
    } catch (error) {
      notify("error", { message: "Could not update item", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  const columns = [
    { title: "Item", dataIndex: "name", render: (name) => <Text strong>{name}</Text> },
    { title: "Availability", dataIndex: "isActive", width: 150, render: (isActive) => <Tag color={isActive ? "green" : "default"}>{isActive ? "Available" : "Archived"}</Tag> },
    {
      title: "Actions",
      key: "actions",
      width: 175,
      align: "right",
      render: (_, item) => (
        <Popconfirm
          title={item.isActive ? "Archive this item?" : "Restore this item?"}
          description={item.isActive
            ? "Companies will not be able to select this item in new requests. Existing requests stay unchanged."
            : "This item will be available for selection in new requests again."}
          okText={item.isActive ? "Archive item" : "Restore item"}
          cancelText="Cancel"
          okButtonProps={{ danger: item.isActive, loading: isSaving }}
          onConfirm={() => toggleItem(item)}
        >
          <Button type="link" danger={item.isActive} disabled={isSaving || !category?.isActive || !category?.catalog?.isActive}>{item.isActive ? "Archive" : "Restore"}</Button>
        </Popconfirm>
      ),
    },
  ];

  return (
    <AppLayout>
      <PageShell
        title={category?.name || "Category items"}
        subtitle={`${category?.catalog?.name || "Industry catalog"} · Items in this list appear in company request forms.`}
        backPath={category ? `/platform/procurement-catalogs/${category.catalog.id}` : "/platform/procurement-catalogs"}
        backLabel="Back to industry"
        extra={<Button type="primary" icon={<PlusOutlined />} disabled={isError || !canAddItem} onClick={() => navigate(`/platform/procurement-catalogs/categories/${categoryId}/items/new`)}>Add item</Button>}
      >
        {isError && <Alert type="error" showIcon message="Items could not be loaded" description="Return to the industry catalog and try opening this category again." style={{ marginBottom: 16 }} />}
        {category && !canAddItem && <Alert type="warning" showIcon message="This category is archived" description="Items cannot be added or restored until the category and its industry are active." style={{ marginBottom: 16 }} />}
        <Space style={{ width: "100%", justifyContent: "space-between", marginBottom: 16 }} wrap>
          <Space wrap>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search item names"
              aria-label="Search item names"
              style={{ width: 300, maxWidth: "100%" }}
            />
            <Checkbox checked={includeArchived} onChange={(event) => { setIncludeArchived(event.target.checked); setPage(1); }}>Include archived items</Checkbox>
          </Space>
          <Text type="secondary">{data?.total ?? 0} item{data?.total === 1 ? "" : "s"}{includeArchived ? " including archived" : " available"}</Text>
        </Space>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={data?.items ?? []}
          loading={isLoading || isFetching}
          pagination={{
            current: page,
            pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: [10, 25, 50, 100],
            showTotal: (total) => `${total} item${total === 1 ? "" : "s"}`,
            onChange: (nextPage, nextPageSize) => { setPage(nextPage); setPageSize(nextPageSize); },
          }}
          locale={{
            emptyText: isError
              ? "Category items unavailable"
              : debouncedSearch
                ? <Empty description={`No items match “${debouncedSearch}”`} />
                : includeArchived
                  ? <Empty description="No items in this category yet"><Button type="primary" icon={<PlusOutlined />} disabled={!canAddItem} onClick={() => navigate(`/platform/procurement-catalogs/categories/${categoryId}/items/new`)}>Add the first item</Button></Empty>
                  : <Empty description="No available items in this category"><Button type="primary" icon={<PlusOutlined />} disabled={!canAddItem} onClick={() => navigate(`/platform/procurement-catalogs/categories/${categoryId}/items/new`)}>Add the first item</Button></Empty>,
          }}
        />
      </PageShell>
    </AppLayout>
  );
}

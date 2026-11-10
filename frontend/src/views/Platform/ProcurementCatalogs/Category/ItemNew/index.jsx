import { useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Card, Form, Input, Space } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useCreatePlatformProcurementItemMutation, useGetPlatformProcurementCategoryQuery } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

export default function NewItem() {
  const { categoryId } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [form] = Form.useForm();
  const { data, isLoading: categoryLoading, isError: categoryError } = useGetPlatformProcurementCategoryQuery({ id: categoryId, limit: 1 });
  const [createItem, { isLoading }] = useCreatePlatformProcurementItemMutation();
  const category = data?.category;
  const unavailable = categoryLoading || categoryError || !category?.isActive || !category?.catalog?.isActive;

  const submit = async (values) => {
    try {
      await createItem({ categoryId, name: values.name.trim() }).unwrap();
      notify("success", { message: "Item added", description: "It is now available for selection in new requests." });
      navigate(`/platform/procurement-catalogs/categories/${categoryId}`, { replace: true });
    } catch (error) {
      notify("error", { message: "Could not add item", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  return (
    <AppLayout>
      <PageShell title="Add catalog item" subtitle={`Add an item${category?.name ? ` to ${category.name}` : " to this category"}.`} backPath={`/platform/procurement-catalogs/categories/${categoryId}`} backLabel="Back to category">
        {categoryError && <Alert type="error" showIcon message="Category could not be loaded" description="Return to the industry catalog and open the category again." style={{ marginBottom: 16 }} />}
        {!categoryError && category && (!category.isActive || !category.catalog?.isActive) && <Alert type="warning" showIcon message="This category is archived" description="Restore the category and its industry catalog before adding items." style={{ marginBottom: 16 }} />}
        <Card title="Item details" style={{ maxWidth: 760 }}>
          <Form form={form} layout="vertical" onFinish={submit} requiredMark="optional" disabled={unavailable || isLoading}>
            <Form.Item
              name="name"
              label="Item name"
              extra="Use the name buyers will recognize in the request form. Names must be unique within this category."
              rules={[
                { required: true, whitespace: true, message: "Enter an item name." },
                { min: 2, message: "Item name must contain at least 2 characters." },
                { max: 200, message: "Item name must be 200 characters or fewer." },
              ]}
            >
              <Input autoFocus maxLength={200} showCount placeholder="For example, A4 Copier Paper" />
            </Form.Item>
            <Space wrap>
              <Button onClick={() => navigate(`/platform/procurement-catalogs/categories/${categoryId}`)}>Cancel</Button>
              <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={isLoading} disabled={unavailable}>Add item</Button>
            </Space>
          </Form>
        </Card>
      </PageShell>
    </AppLayout>
  );
}

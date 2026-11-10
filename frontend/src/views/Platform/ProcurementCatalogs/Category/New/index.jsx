import { useNavigate, useParams } from "react-router-dom";
import { Alert, Button, Card, Form, Input, Space } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useCreatePlatformProcurementCategoryMutation, useGetPlatformProcurementCatalogQuery } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

export default function NewCategory() {
  const { catalogId } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [form] = Form.useForm();
  const { data: catalog, isLoading: catalogLoading, isError: catalogError } = useGetPlatformProcurementCatalogQuery(catalogId);
  const [createCategory, { isLoading }] = useCreatePlatformProcurementCategoryMutation();
  const unavailable = catalogLoading || catalogError || !catalog?.isActive;

  const submit = async (values) => {
    try {
      await createCategory({ catalogId, name: values.name.trim() }).unwrap();
      notify("success", { message: "Category created", description: "You can now add selectable items to this category." });
      navigate(`/platform/procurement-catalogs/${catalogId}`, { replace: true });
    } catch (error) {
      notify("error", { message: "Could not create category", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  return (
    <AppLayout>
      <PageShell title="Add category" subtitle={`Create a category${catalog?.name ? ` in ${catalog.name}` : " for this industry"}.`} backPath={`/platform/procurement-catalogs/${catalogId}`} backLabel="Back to industry">
        {catalogError && <Alert type="error" showIcon message="Industry catalog could not be loaded" description="Return to the catalog list and open the industry again." style={{ marginBottom: 16 }} />}
        {!catalogError && catalog && !catalog.isActive && <Alert type="warning" showIcon message="This industry catalog is archived" description="Restore the industry catalog before adding categories." style={{ marginBottom: 16 }} />}
        <Card title="Category details" style={{ maxWidth: 760 }}>
          <Form form={form} layout="vertical" onFinish={submit} requiredMark="optional" disabled={unavailable || isLoading}>
            <Form.Item
              name="name"
              label="Category name"
              extra="Choose a name that helps users find related items. Names must be unique within this industry."
              rules={[
                { required: true, whitespace: true, message: "Enter a category name." },
                { min: 2, message: "Category name must contain at least 2 characters." },
                { max: 120, message: "Category name must be 120 characters or fewer." },
              ]}
            >
              <Input autoFocus maxLength={120} showCount placeholder="For example, Building Materials" />
            </Form.Item>
            <Space wrap>
              <Button onClick={() => navigate(`/platform/procurement-catalogs/${catalogId}`)}>Cancel</Button>
              <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={isLoading} disabled={unavailable}>Create category</Button>
            </Space>
          </Form>
        </Card>
      </PageShell>
    </AppLayout>
  );
}

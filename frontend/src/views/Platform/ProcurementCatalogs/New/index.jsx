import { useNavigate } from "react-router-dom";
import { Alert, Button, Card, Form, Input, Space, Typography } from "antd";
import { SaveOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useCreatePlatformProcurementCatalogMutation } from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;

export default function NewCatalog() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [createCatalog, { isLoading }] = useCreatePlatformProcurementCatalogMutation();

  const submit = async (values) => {
    try {
      const result = await createCatalog({ name: values.name.trim() }).unwrap();
      notify("success", { message: "Industry catalog created", description: "Next, add categories and their selectable items." });
      navigate(`/platform/procurement-catalogs/${result.id}`, { replace: true });
    } catch (error) {
      notify("error", { message: "Could not create industry catalog", description: Helpers.errorHandler(error?.data ?? error) });
    }
  };

  return (
    <AppLayout>
      <PageShell title="Add industry catalog" subtitle="Create the industry first. You can add categories and items immediately after." backPath="/platform/procurement-catalogs" backLabel="Back to catalogs">
        <Card title="Industry details" style={{ maxWidth: 760 }}>
          <Alert
            type="info"
            showIcon
            message="This catalog will be shared across the platform"
            description="Use a clear industry name. Companies are assigned an industry in their procurement setup; there is no separate catalog purchase."
            style={{ marginBottom: 24 }}
          />
          <Form form={form} layout="vertical" onFinish={submit} requiredMark="optional" disabled={isLoading}>
            <Form.Item
              name="name"
              label="Industry name"
              extra="This is shown when an organization is assigned its procurement industry."
              rules={[
                { required: true, whitespace: true, message: "Enter an industry name." },
                { min: 2, message: "Industry name must contain at least 2 characters." },
                { max: 100, message: "Industry name must be 100 characters or fewer." },
              ]}
            >
              <Input autoFocus maxLength={100} showCount placeholder="For example, Real Estate" />
            </Form.Item>
            <Space wrap>
              <Button onClick={() => navigate("/platform/procurement-catalogs")}>Cancel</Button>
              <Button type="primary" icon={<SaveOutlined />} htmlType="submit" loading={isLoading}>Create catalog</Button>
            </Space>
          </Form>
          <Text type="secondary" style={{ display: "block", marginTop: 20 }}>After saving, add categories such as Furniture or Building Materials, then add the items companies can request.</Text>
        </Card>
      </PageShell>
    </AppLayout>
  );
}

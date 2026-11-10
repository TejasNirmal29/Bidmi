import { Alert, Form, Input, Button, Card, Row, Col, Typography, Select } from "antd";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import Constants from "@constants";
import {
  useCreateOrganizationMutation,
  useListPlansQuery,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text } = Typography;
const PRIMARY = "#701a40";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_HINT = "Lowercase letters, numbers, and hyphens only";

function normalizeSlugInput(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export default function CreateOrganization() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [form] = Form.useForm();

  const { data: plansRes, isLoading: plansLoading, isError: plansError } = useListPlansQuery();
  const [createOrganization, { isLoading }] = useCreateOrganizationMutation();

  const plans = (
    (Array.isArray(plansRes) ? plansRes : plansRes?.data) ?? []
  ).filter((p) => p.isActive !== false);
  const planOptions = plans.map((p) => ({
    label: `${p.name} (${p.code})`,
    value: p.code,
  }));

  const onFinish = async (values) => {
    try {
      const slug = normalizeSlugInput(values.slug);
      await createOrganization({
        name: values.name.trim(),
        slug,
        planCode: values.planCode,
        adminName: values.adminName.trim(),
        adminEmail: values.adminEmail.toLowerCase().trim(),
        adminPhone: values.adminPhone.trim(),
        adminPassword: values.adminPassword,
      }).unwrap();

      notify("success", {
        message: "Organization created",
        description: `Buyer login available at /auth/buyer-login (org: ${slug})`,
      });
      navigate(Constants.Paths.PLATFORM_COMPANIES);
    } catch (err) {
      notify("error", {
        message: "Creation failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  return (
    <AppLayout>
      <PageShell
        title="New Company"
        subtitle="Provision a tenant and its org admin account"
        backPath={Constants.Paths.PLATFORM_COMPANIES}
      >
        {plansError && <Alert type="error" showIcon message="Plans could not be loaded" description="Try again before creating an organization." style={{ marginBottom: 16 }} />}
        <Card style={{ borderRadius: 12 }}>
          <Form
            form={form}
            layout="vertical"
            onFinish={onFinish}
            requiredMark="optional"
          >
            <Text
              strong
              style={{
                display: "block",
                marginBottom: 16,
                color: PRIMARY,
              }}
            >
              Organization
            </Text>
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="name"
                  label="Organization name"
                  rules={[
                    { required: true, whitespace: true, message: "Name is required" },
                    { min: 2, max: 120, whitespace: true, message: "Enter between 2 and 120 characters" },
                  ]}
                >
                  <Input
                    maxLength={120}
                    placeholder="Acme Procurement"
                    onBlur={(e) => {
                      const nextSlug = normalizeSlugInput(e.target.value);
                      const currentSlug = form.getFieldValue("slug");
                      if (nextSlug && !currentSlug) {
                        form.setFieldsValue({ slug: nextSlug });
                      }
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="slug"
                  label="Slug"
                  extra={SLUG_HINT}
                  rules={[
                    { required: true, message: "Slug is required" },
                    { min: 2, max: 60, message: "Use 2 to 60 lowercase letters, numbers, or hyphen-separated words" },
                    {
                      pattern: SLUG_PATTERN,
                      message: SLUG_HINT,
                    },
                  ]}
                  getValueFromEvent={(e) => normalizeSlugInput(e.target.value)}
                >
                  <Input
                    maxLength={60}
                    placeholder="acme-procurement"
                    spellCheck={false}
                    autoCapitalize="off"
                    autoCorrect="off"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="planCode"
                  label="Plan"
                  rules={[{ required: true, message: "Select a plan" }]}
                >
                  <Select
                    placeholder="Select plan"
                    options={planOptions}
                    loading={plansLoading}
                    disabled={plansError || plansLoading || planOptions.length === 0}
                  />
                </Form.Item>
              </Col>
            </Row>

            <Text
              strong
              style={{
                display: "block",
                margin: "8px 0 16px",
                color: PRIMARY,
              }}
            >
              Org Admin
            </Text>
            <Row gutter={16}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="adminName"
                  label="Admin name"
                  rules={[{ required: true, whitespace: true, message: "Admin name is required" }, { min: 2, max: 100, message: "Enter between 2 and 100 characters" }]}
                >
                  <Input maxLength={100} placeholder="Jane Doe" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="adminEmail"
                  label="Admin email"
                  rules={[
                    { required: true, message: "Email is required" },
                    { type: "email" },
                  ]}
                >
                  <Input maxLength={254} placeholder="admin@acme.com" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="adminPhone"
                  label="Admin phone"
                  rules={[
                    { required: true, message: "Phone is required" },
                    {
                      pattern: /^[6-9]\d{9}$/,
                      message: "10-digit Indian mobile number",
                    },
                  ]}
                >
                  <Input placeholder="9876543210" maxLength={10} />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="adminPassword"
                  label="Admin password"
                  rules={[
                    { required: true, message: "Password is required" },
                    { min: 8, max: 72, message: "Use 8 to 72 characters" },
                    { pattern: /[A-Z]/, message: "Add at least one uppercase letter" },
                    { pattern: /[a-z]/, message: "Add at least one lowercase letter" },
                    { pattern: /[0-9]/, message: "Add at least one number" },
                    { pattern: /[^A-Za-z0-9]/, message: "Add at least one special character" },
                  ]}
                >
                  <Input.Password placeholder="Minimum 8 characters" />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item style={{ marginTop: 8, marginBottom: 0 }}>
              <Button
                type="primary"
                htmlType="submit"
                loading={isLoading}
                disabled={plansError || plansLoading || planOptions.length === 0}
                style={{ background: PRIMARY, minWidth: 160 }}
              >
                Create Organization
              </Button>
            </Form.Item>
          </Form>
        </Card>
      </PageShell>
    </AppLayout>
  );
}

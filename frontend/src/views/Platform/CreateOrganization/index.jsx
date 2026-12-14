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
import { buildOrganizationPlanOptions, decodePlanPriceSelection, isOfflinePlanPrice } from "../plan-price-options";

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
  const selectedPlanSelection = Form.useWatch("planSelection", form);

  const { data: plansRes, isLoading: plansLoading, isError: plansError } = useListPlansQuery();
  const [createOrganization, { isLoading }] = useCreateOrganizationMutation();

  const plans = (Array.isArray(plansRes) ? plansRes : plansRes?.data) ?? [];
  const planOptions = buildOrganizationPlanOptions(plans);
  const selectedPlanOption = planOptions.find((option) => option.value === selectedPlanSelection);
  const needsManualAccessDate = Boolean(selectedPlanOption && isOfflinePlanPrice(selectedPlanOption.price));
  const hasApprovedProviderPrice = Boolean(selectedPlanOption?.price?.razorpayPlanId && selectedPlanOption.price.isApproved);

  const onFinish = async (values) => {
    try {
      const slug = normalizeSlugInput(values.slug);
      const { planCode, planPriceId } = decodePlanPriceSelection(values.planSelection);
      await createOrganization({
        name: values.name.trim(),
        slug,
        planCode,
        planPriceId,
        platformAccessUntil: needsManualAccessDate ? values.platformAccessUntil || null : null,
        planAssignmentReason: values.planAssignmentReason.trim(),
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
        {!plansLoading && !plansError && planOptions.length === 0 && <Alert type="warning" showIcon message="No published plans are available" description="Publish a plan first, then create an organization with its monthly, yearly, or Offline / Custom price." style={{ marginBottom: 16 }} />}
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
                  name="planSelection"
                  label="Plan and billing price"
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
              <Col xs={24}>
                {selectedPlanOption ? (
                  needsManualAccessDate ? (
                    <Alert
                      type="info"
                      showIcon
                      message={selectedPlanOption.price?.amountMinor === 0 ? "Offline / custom access" : "Platform-managed access"}
                      description="This assignment does not start a Razorpay subscription. Choose an access end date, or leave it blank for the one-year default. When access expires, the organization must select and activate a paid plan or contact your team."
                    />
                  ) : hasApprovedProviderPrice ? (
                    <Alert
                      type="info"
                      showIcon
                       message="Razorpay subscription required"
                       description="Billing is enforced immediately. The organization admin can sign in, access Billing and Help, and authorize this assigned plan with Razorpay. Paid features unlock after verification."
                    />
                  ) : (
                    <Alert
                      type="warning"
                      showIcon
                      message="Razorpay checkout is not ready"
                      description="This paid price is not approved and linked to a verified Razorpay plan. The organization will remain billing-locked until the price is ready or you assign an offline access period."
                    />
                  )
                ) : (
                   <Text type="secondary">A ₹0 or unlinked price is platform-managed. An approved Razorpay-linked paid price requires the organization admin to authorize its subscription from Billing.</Text>
                )}
              </Col>
              {needsManualAccessDate ? (
                <Col xs={24} md={12}>
                  <Form.Item
                    name="platformAccessUntil"
                    label="Platform access ends on"
                    extra="Optional. If left blank, offline access is granted for one year."
                  >
                    <Input type="date" />
                  </Form.Item>
                </Col>
              ) : null}
              <Col xs={24}>
                <Form.Item
                  name="planAssignmentReason"
                  label="Plan assignment reason"
                  rules={[{ required: true }, { min: 10, max: 500, whitespace: true, message: "Enter at least 10 characters for the audit record" }]}
                >
                  <Input.TextArea rows={2} maxLength={500} placeholder="Reason for assigning this plan and price (recorded in the audit log)." />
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

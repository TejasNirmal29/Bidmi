import { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Flex,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  InputNumber,
  Table,
  Tag,
  Typography,
} from "antd";
import {
  UnlockOutlined,
  PauseCircleOutlined,
  EditOutlined,
} from "@ant-design/icons";
import { useNavigate, useParams } from "react-router-dom";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import Constants from "@constants";
import {
  useGetOrganizationQuery,
  useListPlansQuery,
  useSuspendOrganizationMutation,
  useActivateOrganizationMutation,
  useUpdateOrganizationMutation,
  useGetIravyaSubscriptionQuery,
  useConfigureIravyaSubscriptionMutation,
  useListPlatformProcurementCatalogsQuery,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import { buildOrganizationPlanOptions, decodePlanPriceSelection, encodePlanPriceSelection, formatPlatformDateInput, isOfflinePlanPrice } from "../plan-price-options";

const { Text, Title } = Typography;
const PRIMARY = "#701a40";
const IRAVYA_REQUEST_LIMITS = { TRIAL: 5, SILVER: 15, GOLD: 25, PLATINUM: 50 };

const STATUS_COLORS = {
  ACTIVE: "green",
  SUSPENDED: "red",
  TRIAL: "blue",
};

const STATUS_OPTIONS = [
  { value: "ACTIVE", label: "Active" },
  { value: "TRIAL", label: "Trial" },
  { value: "SUSPENDED", label: "Suspended" },
];

function UsageStat({ label, used, limit, unit = "" }) {
  const limitLabel = limit == null ? "Unlimited" : `${limit}${unit}`;
  const exceedsLimit = limit != null && Number(used ?? 0) > Number(limit);
  return (
    <Card size="small" style={{ height: "100%", borderRadius: 10, borderColor: exceedsLimit ? "#ff4d4f" : undefined }}>
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
      <Title level={4} style={{ margin: "4px 0 0" }}>
        {used ?? 0}
        {unit}
      </Title>
      <Text type={exceedsLimit ? "danger" : "secondary"} style={{ fontSize: 12 }}>
        of {limitLabel}
      </Text>
      {exceedsLimit ? <Text type="danger" style={{ display: "block", fontSize: 11 }}>Over plan limit</Text> : null}
    </Card>
  );
}

export default function OrganizationView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [modal, contextHolder] = Modal.useModal();
  const [editForm] = Form.useForm();
  const selectedPlanSelection = Form.useWatch("planSelection", editForm);
  const [editOpen, setEditOpen] = useState(false);
  const [iravyaOpen, setIravyaOpen] = useState(false);
  const [iravyaForm] = Form.useForm();
  const selectedIravyaTier = Form.useWatch("tier", iravyaForm);

  const { data, isLoading, isError } = useGetOrganizationQuery(id, {
    skip: !id,
  });
  const { data: plansRes } = useListPlansQuery();
  const { data: procurementCatalogs = [], isLoading: catalogsLoading } = useListPlatformProcurementCatalogsQuery({ includeArchived: false });
  const { data: iravyaSubscription } = useGetIravyaSubscriptionQuery(id, {
    skip: !id,
  });
  const [suspendOrg, { isLoading: suspending }] =
    useSuspendOrganizationMutation();
  const [activateOrg, { isLoading: unlocking }] =
    useActivateOrganizationMutation();
  const [updateOrg, { isLoading: updating }] = useUpdateOrganizationMutation();
  const [configureIravya, { isLoading: savingIravya }] =
    useConfigureIravyaSubscriptionMutation();

  const org = data;
  const plans = useMemo(
    () => (Array.isArray(plansRes) ? plansRes : plansRes?.data) ?? [],
    [plansRes],
  );
  const suspended = org?.status === "SUSPENDED";

  const planOptions = useMemo(
    () =>
      buildOrganizationPlanOptions(
        plans,
        [org?.plan?.code],
        org?.assignedPlanPrice ? [{ ...org.assignedPlanPrice, plan: org.plan }] : [],
      ),
    [plans, org],
  );
  const selectedPlanOption = planOptions.find((option) => option.value === selectedPlanSelection);
  const needsManualAccessDate = Boolean(selectedPlanOption && isOfflinePlanPrice(selectedPlanOption.price));

  const adminColumns = useMemo(
    () => [
      { title: "Name", dataIndex: "name", key: "name" },
      { title: "Email", dataIndex: "email", key: "email" },
      { title: "Phone", dataIndex: "phone", key: "phone" },
      {
        title: "Status",
        dataIndex: "isActive",
        key: "isActive",
        render: (active) => (
          <Tag color={active ? "green" : "default"}>
            {active ? "Active" : "Inactive"}
          </Tag>
        ),
      },
    ],
    [],
  );

  const handleUnlock = async () => {
    try {
      await activateOrg(id).unwrap();
      notify("success", {
        message: "Organization unlocked",
        description: `${org?.name ?? "Company"} is now active.`,
      });
    } catch (err) {
      notify("error", {
        message: "Unlock failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  const handleSuspend = async () => {
    try {
      await suspendOrg(id).unwrap();
      notify("success", {
        message: "Organization suspended",
        description: "Users in this org will lose access.",
      });
    } catch (err) {
      notify("error", {
        message: "Action failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  const confirmToggle = () => {
    modal.confirm({
      title: suspended ? `Unlock ${org?.name}?` : `Suspend ${org?.name}?`,
      content: suspended
        ? "The organization will regain access."
        : "Users in this org will lose access.",
      okText: suspended ? "Unlock" : "Suspend",
      okButtonProps: suspended ? undefined : { danger: true },
      onOk: () => (suspended ? handleUnlock() : handleSuspend()),
    });
  };

  const openEdit = () => {
    editForm.setFieldsValue({
      name: org.name,
      planSelection: encodePlanPriceSelection(org.plan?.code, org.assignedPlanPrice?.id),
      platformAccessUntil: formatPlatformDateInput(org.platformAccessUntil),
      planAssignmentReason: "",
      forcePlanOverride: false,
      status: org.status,
    });
    setEditOpen(true);
  };

  const openIravya = () => {
    const tier = iravyaSubscription?.tier ?? "TRIAL";
    const industryCatalog = iravyaSubscription?.defaultIndustry ??
      (iravyaSubscription?.catalogIndustries?.length === 1
        ? iravyaSubscription.catalogIndustries[0]
        : undefined);
    iravyaForm.setFieldsValue({
      status: iravyaSubscription?.status ?? "SUSPENDED",
      tier,
      allowVendorNameVisibility: iravyaSubscription?.allowVendorNameVisibility ?? false,
      monthlyRequestLimit:
        iravyaSubscription?.monthlyRequestLimit ?? IRAVYA_REQUEST_LIMITS[tier],
      industryCatalog,
    });
    setIravyaOpen(true);
  };

  const saveIravya = async () => {
    try {
      const { industryCatalog, ...values } = await iravyaForm.validateFields();
      const updated = await configureIravya({
        id,
        ...values,
        catalogIndustries: [industryCatalog],
        defaultIndustry: industryCatalog,
      }).unwrap();
      notify("success", { message: "Iravya Procurement subscription updated" });
      setIravyaOpen(false);
    } catch (err) {
      if (!err?.errorFields)
        notify("error", {
          message: "Update failed",
          description: Helpers.errorHandler(err),
        });
    }
  };

  const handleSaveSubscription = async () => {
    try {
      const values = await editForm.validateFields();
      const { planCode, planPriceId } = decodePlanPriceSelection(values.planSelection);
      const initialSelection = encodePlanPriceSelection(org.plan?.code, org.assignedPlanPrice?.id);
      const planSelectionChanged = values.planSelection !== initialSelection;
      const selectedAccessUntil = needsManualAccessDate ? values.platformAccessUntil || null : null;
      const accessDateChanged = needsManualAccessDate && selectedAccessUntil !== (formatPlatformDateInput(org.platformAccessUntil) || null);
      const planAssignmentChanged = planSelectionChanged || accessDateChanged || org.billingEnforced === false;
      if (planAssignmentChanged && values.forcePlanOverride) {
        const confirmed = await new Promise((resolve) => modal.confirm({
          title: "Apply this administrative override now?",
          content: "This override immediately cancels an active Razorpay subscription and ends any current platform access grant before applying the new assignment. Paid access may end immediately; no refund is issued by this action.",
          okText: "Apply override",
          okButtonProps: { danger: true },
          cancelText: "Go back",
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        }));
        if (!confirmed) return;
      }
      await updateOrg({
        id,
        name: values.name.trim(),
        ...(planAssignmentChanged ? {
          planCode,
          planPriceId,
          platformAccessUntil: selectedAccessUntil,
          planAssignmentReason: values.planAssignmentReason.trim(),
          forcePlanOverride: Boolean(values.forcePlanOverride),
          ...(values.forcePlanOverride ? { idempotencyKey: window.crypto.randomUUID() } : {}),
        } : {}),
        status: values.status,
      }).unwrap();
      notify("success", { message: "Subscription updated" });
      setEditOpen(false);
    } catch (err) {
      if (!err?.errorFields) {
        notify("error", {
          message: "Update failed",
          description: Helpers.errorHandler(err),
        });
      }
    }
  };

  const usage = org?.usage ?? {};
  const plan = org?.plan ?? {};
  const storageMb =
    usage.storageUsedMb ??
    (usage.storageUsedBytes != null
      ? Math.floor(Number(usage.storageUsedBytes) / (1024 * 1024))
      : 0);
  const superAdminLimit = org?.customSuperAdminsUnlimited ? null : org?.customMaxSuperAdmins ?? plan.maxSuperAdmins;
  const employeeLimit = org?.customEmployeesUnlimited ? null : org?.customMaxEmployees ?? plan.maxEmployees;
  const storageLimit = org?.customStorageUnlimited ? null : org?.customStorageMb ?? plan.storageMb;
  const overLimitResources = [
    ["vendors", usage.vendors, plan.maxVendors],
    ["super admins", usage.superAdmins ?? usage.admins, superAdminLimit],
    ["employees", usage.employees, employeeLimit],
    ["storage", storageMb, storageLimit],
  ].filter(([, used, limit]) => limit != null && Number(used ?? 0) > Number(limit)).map(([label]) => label);

  return (
    <AppLayout>
      {contextHolder}
      <PageShell
        title={org?.name ?? "Company"}
        subtitle={org ? `Slug: ${org.slug}` : "Loading…"}
        backPath={Constants.Paths.PLATFORM_COMPANIES}
        extra={
          org ? (
            <Space wrap>
              <Button icon={<EditOutlined />} onClick={openEdit}>
                Edit subscription
              </Button>
              <Button
                type={suspended ? "primary" : "default"}
                danger={!suspended}
                icon={suspended ? <UnlockOutlined /> : <PauseCircleOutlined />}
                loading={unlocking || suspending}
                onClick={confirmToggle}
                style={
                  suspended
                    ? { background: "#16a34a", borderColor: "#16a34a" }
                    : undefined
                }
              >
                {suspended ? "Unlock" : "Suspend"}
              </Button>
            </Space>
          ) : null
        }
      >
        {isLoading ? (
          <Flex justify="center" style={{ padding: 48 }}>
            <Spin size="large" />
          </Flex>
        ) : isError || !org ? (
          <Card style={{ borderRadius: 12 }}>
            <Text type="danger">Company not found.</Text>
            <div style={{ marginTop: 12 }}>
              <Button
                onClick={() => navigate(Constants.Paths.PLATFORM_COMPANIES)}
              >
                Back to companies
              </Button>
            </div>
          </Card>
        ) : (
          <Flex vertical gap={16}>
            <Card title="Overview" style={{ borderRadius: 12 }}>
              <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                <Descriptions.Item label="Name">{org.name}</Descriptions.Item>
                <Descriptions.Item label="Slug">{org.slug}</Descriptions.Item>
                <Descriptions.Item label="Organization status">
                  <Tag color={STATUS_COLORS[org.status] ?? "default"}>
                    {org.status}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="Plan">
                  <Space direction="vertical" size={2}>
                    <Tag color="blue">{plan.name ?? plan.code ?? "—"}</Tag>
                    {org.assignedPlanPrice ? (
                      <Text type="secondary">
                        {org.assignedPlanPrice.amountMinor === 0 ? "Offline / Custom · " : !org.assignedPlanPrice.razorpayPlanId ? "Offline contract · " : ""}
                        {org.assignedPlanPrice.amountMinor == null
                          ? "Price on request"
                          : new Intl.NumberFormat("en-IN", { style: "currency", currency: org.assignedPlanPrice.currency ?? "INR", maximumFractionDigits: 2 }).format(org.assignedPlanPrice.amountMinor / 100)} / organization / {org.assignedPlanPrice.interval === "YEAR" ? "year" : "month"}
                      </Text>
                    ) : <Text type="secondary">No organization price assigned</Text>}
                    {org.assignedPlanPrice?.razorpayPlanId ? <Text type="secondary">Razorpay plan {org.assignedPlanPrice.razorpayPlanId}</Text> : null}
                    {!org.assignedPlanPrice?.razorpayPlanId && org.assignedPlanPrice?.requestedRazorpayPlanId ? <Text type="secondary">Razorpay ID requested: {org.assignedPlanPrice.requestedRazorpayPlanId} · verification required</Text> : null}
                  </Space>
                </Descriptions.Item>
                <Descriptions.Item label="Billing state">
                  <Space direction="vertical" size={2}>
                    <Tag color={org.billingState?.type === "PLAN_MISMATCH" || org.billingState?.type === "PLATFORM_ACCESS_EXPIRED" ? "red" : org.billingState?.type === "PLATFORM_ACCESS" ? "green" : org.billingState?.status ? "blue" : "default"}>
                      {org.billingState?.type === "PLAN_MISMATCH"
                          ? `Plan mismatch · subscription ${org.billingState.planCode ?? "unknown"}`
                          : org.billingState?.type === "PLATFORM_ACCESS"
                            ? "Platform access grant"
                            : org.billingState?.type === "PLATFORM_ACCESS_EXPIRED"
                              ? "Platform access expired"
                              : org.billingState?.status ?? "No active subscription"}
                    </Tag>
                    {org.billingState?.currentPeriodEnd ? <Text type="secondary">Current period ends {dayjs(org.billingState.currentPeriodEnd).format("DD MMM YYYY")}</Text> : null}
                    {org.billingState?.trialEndsAt ? <Text type="secondary">Trial ends {dayjs(org.billingState.trialEndsAt).format("DD MMM YYYY")}</Text> : null}
                    {org.platformAccessUntil ? <Text type={org.billingState?.type === "PLATFORM_ACCESS_EXPIRED" ? "danger" : "secondary"}>Platform access ends {dayjs(org.platformAccessUntil).format("DD MMM YYYY")}</Text> : null}
                    {org.billingEnforced === false ? <Text type="warning">Legacy organization: billing entitlement enforcement is disabled.</Text> : null}
                    {org.billingState?.type === "PLAN_MISMATCH" ? <Text type="danger">The provider subscription plan differs from the organization’s effective plan. Reconcile billing before making a direct assignment.</Text> : null}
                  </Space>
                </Descriptions.Item>
                {org.platformAccessUntil ? (
                  <Descriptions.Item label="Platform access">
                    <Space direction="vertical" size={2}>
                      <Tag color={new Date(org.platformAccessUntil) > new Date() ? "green" : "red"}>
                        {new Date(org.platformAccessUntil) > new Date() ? "Active grant" : "Expired grant"}
                      </Tag>
                      <Text type="secondary">Ends {dayjs(org.platformAccessUntil).format("DD MMM YYYY")}</Text>
                    </Space>
                  </Descriptions.Item>
                ) : null}
                <Descriptions.Item label="Created">
                  {dayjs(org.createdAt).format("DD MMM YYYY HH:mm")}
                </Descriptions.Item>
                <Descriptions.Item label="Updated">
                  {dayjs(org.updatedAt).format("DD MMM YYYY HH:mm")}
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Card title="Usage & limits" style={{ borderRadius: 12 }}>
              {overLimitResources.length > 0 ? (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="Existing usage exceeds the assigned plan"
                  description={`The organization currently exceeds its ${overLimitResources.join(", ")} limit. Existing records are preserved; BIDMI blocks new usage where the plan quota is enforced.`}
                />
              ) : null}
              <Row gutter={[12, 12]}>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Vendors"
                    used={usage.vendors}
                    limit={plan.maxVendors}
                  />
                </Col>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Super admins"
                    used={usage.superAdmins ?? usage.admins}
                    limit={superAdminLimit}
                  />
                </Col>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Employees"
                    used={usage.employees}
                    limit={employeeLimit}
                  />
                </Col>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Storage"
                    used={storageMb}
                    limit={storageLimit}
                    unit=" MB"
                  />
                </Col>
              </Row>
            </Card>

            <Card
              title="Iravya Procurement"
              extra={<Tag color="green">Active · Free &amp; Unlimited</Tag>}
              style={{ borderRadius: 12 }}
            >
              <Text type="secondary">
                Iravya Procurement is enabled with unlimited requests and all active industry catalogs for every active organization.
              </Text>
            </Card>

            <Card title="Organization admins" style={{ borderRadius: 12 }}>
              <Table
                rowKey="id"
                size="small"
                pagination={false}
                dataSource={org.users ?? []}
                columns={adminColumns}
                locale={{ emptyText: "No org admins" }}
              />
            </Card>
          </Flex>
        )}
      </PageShell>

      <Modal
        title={org ? `Edit subscription — ${org.name}` : "Edit subscription"}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        onOk={handleSaveSubscription}
        confirmLoading={updating}
        destroyOnClose
        okText="Save changes"
        width={520}
        okButtonProps={{ style: { background: PRIMARY } }}
      >
        <Form form={editForm} layout="vertical">
          <Form.Item
            name="name"
            label="Organization name"
            rules={[{ required: true, message: "Required" }]}
          >
            <Input placeholder="Acme Corp" />
          </Form.Item>
          <Form.Item
            name="planSelection"
            label="Plan and billing price"
            rules={[{ required: true, message: "Select a plan" }]}
          >
            <Select
              placeholder="Select plan"
              options={planOptions}
              onChange={(value) => {
                const nextOption = planOptions.find((option) => option.value === value);
                editForm.setFieldValue("platformAccessUntil", "");
              }}
            />
          </Form.Item>
          {needsManualAccessDate ? (
            <>
              <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Offline / platform-managed access" description="No Razorpay subscription is started. Choose an access end date, or leave it blank to grant a new one-year period." />
              <Form.Item name="platformAccessUntil" label="Platform access ends on" extra="Optional. Blank defaults to one year from the assignment date.">
                <Input type="date" />
              </Form.Item>
            </>
          ) : (
            <Alert type="info" showIcon style={{ marginBottom: 12 }} message="Razorpay billing assignment" description="A linked paid price requires buyer checkout after any creation-time trial. Reassigning an organization does not start a new trial." />
          )}
          <Form.Item name="forcePlanOverride" valuePropName="checked" style={{ marginBottom: 8 }}>
            <Checkbox>Allow administrative override (cancel provider subscription or end active platform access)</Checkbox>
          </Form.Item>
          <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Override ends active platform access immediately. If there is an active Razorpay subscription, it is canceled first. No refund is issued by this action." />
          <Form.Item
            name="planAssignmentReason"
            label="Plan assignment reason"
            dependencies={["planSelection", "platformAccessUntil"]}
            rules={[{
              validator: (_, value) => {
                const planSelectionChanged = editForm.getFieldValue("planSelection") !== encodePlanPriceSelection(org?.plan?.code, org?.assignedPlanPrice?.id);
                const currentDate = formatPlatformDateInput(org?.platformAccessUntil) || null;
                const nextDate = needsManualAccessDate ? editForm.getFieldValue("platformAccessUntil") || null : null;
                const accessDateChanged = needsManualAccessDate && nextDate !== currentDate;
                const requiresReason = planSelectionChanged || accessDateChanged || org?.billingEnforced === false;
                if (!requiresReason || String(value ?? "").trim().length >= 10) return Promise.resolve();
                return Promise.reject(new Error("Enter at least 10 characters for the audit record"));
              },
            }]}
          >
            <Input.TextArea rows={2} maxLength={500} placeholder="Reason for assigning the plan and price (recorded in the audit log)." />
          </Form.Item>
          <Form.Item
            name="status"
            label="Subscription status"
            rules={[{ required: true, message: "Select status" }]}
          >
            <Select options={STATUS_OPTIONS} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={`Iravya Procurement — ${org?.name ?? "Company"}`}
        open={iravyaOpen}
        onCancel={() => setIravyaOpen(false)}
        onOk={saveIravya}
        confirmLoading={savingIravya}
        okText="Save legacy access"
        width={560}
      >
        <Form form={iravyaForm} layout="vertical">
          <Form.Item
            name="status"
            label="Legacy access status"
            rules={[{ required: true }]}
          >
            <Select
              options={[
                { value: "ACTIVE", label: "Active" },
                { value: "SUSPENDED", label: "Suspended" },
                { value: "EXPIRED", label: "Expired" },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="tier"
            label="Assigned legacy tier"
            rules={[{ required: true }]}
          >
            <Select
              onChange={(tier) =>
                {
                  iravyaForm.setFieldValue("monthlyRequestLimit", IRAVYA_REQUEST_LIMITS[tier]);
                  if (tier === "TRIAL") iravyaForm.setFieldValue("allowVendorNameVisibility", false);
                }
              }
              options={[
                { value: "TRIAL", label: "Trial · L1" },
                { value: "SILVER", label: "Silver · L1" },
                { value: "GOLD", label: "Gold · L1 + L2" },
                { value: "PLATINUM", label: "Platinum · L1 + L2 + L3" },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="monthlyRequestLimit"
            label="Monthly request limit"
            extra="Leave empty for unlimited requests."
          >
            <InputNumber
              min={1}
              precision={0}
              style={{ width: "100%" }}
              placeholder="Unlimited"
            />
          </Form.Item>
          <Form.Item
            name="industryCatalog"
            label="Company industry catalog"
            rules={[{ required: true, message: "Choose one industry catalog" }]}
          >
            <Select
              loading={catalogsLoading}
              options={procurementCatalogs.map(({ name }) => ({ value: name, label: name }))}
              placeholder="Select one industry"
            />
          </Form.Item>
          <Form.Item name="allowVendorNameVisibility" valuePropName="checked">
            <Checkbox disabled={selectedIravyaTier === "TRIAL"}>
              Allow this subscription to show selected vendor names to the customer
            </Checkbox>
          </Form.Item>
          <Text type="secondary" style={{ display: "block", marginTop: -16, marginBottom: 8 }}>
            Vendor prices and private notes remain hidden. Available on paid subscriptions only; RIPL must also enable visibility for each item and tier.
          </Text>
        </Form>
      </Modal>
    </AppLayout>
  );
}

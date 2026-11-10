import { useMemo, useState } from "react";
import {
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
  return (
    <Card size="small" style={{ height: "100%", borderRadius: 10 }}>
      <Text type="secondary" style={{ fontSize: 12 }}>
        {label}
      </Text>
      <Title level={4} style={{ margin: "4px 0 0" }}>
        {used ?? 0}
        {unit}
      </Title>
      <Text type="secondary" style={{ fontSize: 12 }}>
        of {limitLabel}
      </Text>
    </Card>
  );
}

export default function OrganizationView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [modal, contextHolder] = Modal.useModal();
  const [editForm] = Form.useForm();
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
      plans
        .filter((p) => p.isActive !== false)
        .map((p) => ({
          label: `${p.name} (${p.code})`,
          value: p.code,
        })),
    [plans],
  );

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
      planCode: org.plan?.code,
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
      await updateOrg({
        id,
        name: values.name.trim(),
        planCode: values.planCode,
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
                <Descriptions.Item label="Subscription">
                  <Tag color={STATUS_COLORS[org.status] ?? "default"}>
                    {org.status}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="Plan">
                  <Tag color="blue">{plan.name ?? plan.code ?? "—"}</Tag>
                </Descriptions.Item>
                <Descriptions.Item label="Created">
                  {dayjs(org.createdAt).format("DD MMM YYYY HH:mm")}
                </Descriptions.Item>
                <Descriptions.Item label="Updated">
                  {dayjs(org.updatedAt).format("DD MMM YYYY HH:mm")}
                </Descriptions.Item>
              </Descriptions>
            </Card>

            <Card title="Usage & limits" style={{ borderRadius: 12 }}>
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
                    limit={plan.maxSuperAdmins}
                  />
                </Col>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Employees"
                    used={usage.employees}
                    limit={plan.maxEmployees}
                  />
                </Col>
                <Col xs={12} md={8} lg={6}>
                  <UsageStat
                    label="Storage"
                    used={storageMb}
                    limit={plan.storageMb}
                    unit=" MB"
                  />
                </Col>
              </Row>
            </Card>

            <Card
              title="Iravya Procurement legacy access"
              extra={
                <Button icon={<EditOutlined />} onClick={openIravya}>
                  Manage legacy access
                </Button>
              }
              style={{ borderRadius: 12 }}
            >
              {iravyaSubscription ? (
                <Descriptions column={{ xs: 1, sm: 2 }} size="small" bordered>
                  <Descriptions.Item label="Status">
                    <Tag
                      color={
                        iravyaSubscription.status === "ACTIVE"
                          ? "green"
                          : "default"
                      }
                    >
                      {iravyaSubscription.status}
                    </Tag>
                  </Descriptions.Item>
                  <Descriptions.Item label="Service tier">
                    {iravyaSubscription.tier}
                  </Descriptions.Item>
                  <Descriptions.Item label="Monthly requests">
                    {iravyaSubscription.monthlyRequestLimit ?? "Unlimited"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Industry catalogs">
                    {iravyaSubscription.catalogIndustries?.join(", ") ||
                      "None enabled"}
                  </Descriptions.Item>
                  <Descriptions.Item label="Customer vendor names">
                    {iravyaSubscription.allowVendorNameVisibility ? "Included" : "Not included"}
                  </Descriptions.Item>
                </Descriptions>
              ) : (
                <Text type="secondary">
                  No legacy Procurement access is configured. Plan-based entitlement activation remains disabled.
                </Text>
              )}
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
            name="planCode"
            label="Subscription plan"
            rules={[{ required: true, message: "Select a plan" }]}
          >
            <Select placeholder="Select plan" options={planOptions} />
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

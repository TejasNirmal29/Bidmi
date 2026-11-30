import { useMemo, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Drawer,
  Dropdown,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  CloseCircleFilled,
  CopyOutlined,
  DiffOutlined,
  DollarOutlined,
  DownOutlined,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import Constants from "@constants";
import {
  useListPlansQuery,
  useCreatePlanMutation,
  useUpdatePlanMutation,
  useGetPlatformBillingPricesQuery,
  useSavePlatformBillingPriceDraftMutation,
  useSubmitPlatformBillingPriceDraftMutation,
  useDecidePlatformBillingPriceDraftMutation,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import {
  PLAN_FEATURE_DEFS,
  SUPPORT_TIER_OPTIONS,
  formatSupportTier,
  formatStorageFromMb,
  formatLimit,
  mbToGbInput,
  gbInputToMb,
} from "@config/planFeatures";
import PlanDuplicateModal from "./PlanDuplicateModal";
import PlanVersionCompareModal from "./PlanVersionCompareModal";

const { Text, Paragraph, Title } = Typography;
const PRIMARY = "#701a40";
const PROCUREMENT_DEFAULT = {
  enabled: false,
  tier: "TRIAL",
  monthlyRequestLimit: null,
  catalogIndustries: [],
  allowVendorNameVisibility: false,
  offerTiers: [],
};

function formatPrice(price) {
  if (!price || price.amountMinor == null) return "Amount missing";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: price.currency || "INR",
    maximumFractionDigits: 0,
  }).format(price.amountMinor / 100);
}

const emptyForm = {
  code: "",
  name: "",
  description: "",
  publicationStatus: "DRAFT",
  isDefault: false,
  salesAssisted: false,
  trialDurationDays: undefined,
  supportTier: "48h",
  sortOrder: 0,
  maxVendors: undefined,
  maxSuperAdmins: undefined,
  maxEmployees: undefined,
  storageGb: undefined,
  ...Object.fromEntries(
    PLAN_FEATURE_DEFS.map((def) => [def.key, Boolean(def.baseline)]),
  ),
  procurement: PROCUREMENT_DEFAULT,
};

function LimitCell({ value, unlimitedLabel = "Unlimited" }) {
  if (value == null) {
    return <Tag color="purple">{unlimitedLabel}</Tag>;
  }
  return <Text>{value.toLocaleString()}</Text>;
}

function FeatureStatus({ enabled, label }) {
  return (
    <Flex align="center" gap={8} style={{ minHeight: 28 }}>
      {enabled ? (
        <CheckCircleFilled style={{ color: "#059669", fontSize: 15 }} />
      ) : (
        <CloseCircleFilled style={{ color: "#cbd5e1", fontSize: 15 }} />
      )}
      <Text
        style={{
          fontSize: 13,
          color: enabled ? "rgba(0,0,0,0.88)" : "#94a3b8",
        }}
      >
        {label}
      </Text>
    </Flex>
  );
}

const FEATURE_GROUPS = PLAN_FEATURE_DEFS.reduce((acc, def) => {
  if (!acc[def.group]) acc[def.group] = [];
  acc[def.group].push(def);
  return acc;
}, {});

function PlanViewDrawer({ plan, open, onClose, onEdit, onDuplicate, onCompare, onManagePricing }) {
  if (!plan) return null;

  return (
    <Drawer
      title={null}
      open={open}
      onClose={onClose}
      width={560}
      destroyOnClose
      styles={{ body: { paddingTop: 16 } }}
      extra={(
        <Space>
          <Button
            icon={<CopyOutlined />}
            onClick={() => {
              onClose();
              onDuplicate(plan);
            }}
          >
            Duplicate
          </Button>
          <Button
            type="primary"
            icon={<EditOutlined />}
            onClick={() => {
              onClose();
              onEdit(plan);
            }}
            style={{ background: PRIMARY }}
          >
            Edit plan
          </Button>
        </Space>
      )}
    >
      <Space direction="vertical" size={4} style={{ width: "100%", marginBottom: 8 }}>
        <Flex align="center" gap={10} wrap="wrap">
          <Title level={3} style={{ margin: 0 }}>
            {plan.name}
          </Title>
          <Tag color="blue">{plan.code}</Tag>
          <Tag color={plan.publicationStatus === "PUBLIC" ? "green" : plan.publicationStatus === "ARCHIVED" ? "red" : "gold"}>
            {plan.publicationStatus ?? (plan.isActive ? "PUBLIC" : "HIDDEN")}
          </Tag>
          {plan.isDefault ? <Tag color="purple">Default</Tag> : null}
          <Tag color="cyan">{plan.targetAudience ?? "Buyer"}</Tag>
        </Flex>
        <Text type="secondary">
          {formatSupportTier(plan.supportTier)} · {plan.trialDurationDays ? `${plan.trialDurationDays}-day trial` : "No trial configured"} · {plan.subscribersCount ?? 0} active organizations
        </Text>
      </Space>

      <Paragraph type="secondary" style={{ marginBottom: 20, whiteSpace: "pre-wrap" }}>
        {plan.description || "No description provided."}
      </Paragraph>

      <Flex gap={8} style={{ marginBottom: 16 }}>
        <Button size="small" icon={<DiffOutlined />} onClick={() => onCompare(plan)}>
          Compare Versions / Audit
        </Button>
        <Button size="small" icon={<DollarOutlined />} onClick={() => onManagePricing(plan)}>
          Manage Price Approvals
        </Button>
      </Flex>

      <Divider orientation="left" style={{ marginTop: 8 }}>
        Quota & Platform Limits
      </Divider>
      <Descriptions size="small" column={1} bordered labelStyle={{ width: 170, background: "#fafafa" }}>
        <Descriptions.Item label="Target Audience">
          <Text strong>{plan.targetAudience ?? "Buyer"}</Text>
        </Descriptions.Item>
        <Descriptions.Item label="Active Subscribers">
          <Text strong>{plan.subscribersCount ?? 0}</Text> organizations
        </Descriptions.Item>
        <Descriptions.Item label="Vendors">
          {formatLimit(plan.maxVendors)}
        </Descriptions.Item>
        <Descriptions.Item label="Super admins">
          {formatLimit(plan.maxSuperAdmins, { unlimitedLabel: "Customized" })}
        </Descriptions.Item>
        <Descriptions.Item label="Employees">
          {formatLimit(plan.maxEmployees)}
        </Descriptions.Item>
        <Descriptions.Item label="Storage">
          {formatStorageFromMb(plan.storageMb)}
          {plan.storageMb != null && (
            <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
              ({plan.storageMb.toLocaleString()} MB)
            </Text>
          )}
        </Descriptions.Item>
        <Descriptions.Item label="Display order">
          {plan.sortOrder ?? 0}
        </Descriptions.Item>
      </Descriptions>

      <Divider orientation="left">Commercial Price Versions</Divider>
      {plan.prices?.length ? (
        <Space direction="vertical" style={{ width: "100%" }} size={8}>
          {plan.prices.map((price) => (
            <Card key={price.id} size="small" style={{ background: "#fafafa" }}>
              <Flex justify="space-between" align="center" gap={8} wrap="wrap">
                <Space direction="vertical" size={2}>
                  <Text strong>
                    {price.interval === "MONTH" ? "Monthly" : "Annual"} · {formatPrice(price)}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Version v{price.version} · {price.effectiveFrom ? `Effective from ${new Date(price.effectiveFrom).toLocaleDateString()}` : "No effective date"}
                  </Text>
                </Space>
                <Space size={6}>
                  <Tag color={price.isApproved ? "green" : "gold"}>
                    {price.isApproved ? "Approved" : "Draft (Pending Approval)"}
                  </Tag>
                  <Tag color={price.razorpayPlanId ? "blue" : "default"}>
                    {price.razorpayPlanId ? `Linked: ${price.razorpayPlanId}` : "Unlinked"}
                  </Tag>
                </Space>
              </Flex>
            </Card>
          ))}
        </Space>
      ) : (
        <Alert
          type="info"
          showIcon
          message="No price versions configured"
          description="Create draft pricing and submit for commercial review to activate catalog subscriptions."
        />
      )}

      <Divider orientation="left">Features & Capabilities</Divider>
      <Row gutter={[16, 16]}>
        {Object.entries(FEATURE_GROUPS).map(([group, defs]) => (
          <Col xs={24} sm={12} key={group}>
            <Card
              size="small"
              title={<Text strong style={{ fontSize: 13 }}>{group}</Text>}
              styles={{ body: { padding: "10px 14px" } }}
            >
              <Space direction="vertical" size={4} style={{ width: "100%" }}>
                {defs.map((def) => (
                  <FeatureStatus
                    key={def.key}
                    enabled={!!plan[def.key]}
                    label={def.label}
                  />
                ))}
              </Space>
            </Card>
          </Col>
        ))}
      </Row>

      <Divider orientation="left">Iravya Procurement</Divider>
      <Descriptions size="small" column={1} bordered labelStyle={{ width: 180, background: "#fafafa" }}>
        <Descriptions.Item label="Included in plan">
          {plan.procurement?.enabled ? "Yes" : "No"}
        </Descriptions.Item>
        <Descriptions.Item label="Legacy tier mapping">
          {plan.procurement?.enabled
            ? `${plan.name} → ${plan.procurement?.tier}; offers ${plan.procurementOfferTiers?.join(" + ") || "none"}`
            : "Procurement not included"}
        </Descriptions.Item>
        <Descriptions.Item label="Monthly request limit">
          {plan.procurement?.monthlyRequestLimit == null ? "Unlimited" : plan.procurement.monthlyRequestLimit}
        </Descriptions.Item>
        <Descriptions.Item label="Industry catalogs">
          {plan.procurement?.catalogIndustries?.join(", ") || "None configured"}
        </Descriptions.Item>
        <Descriptions.Item label="Vendor name visibility">
          {plan.procurement?.allowVendorNameVisibility ? "Allowed on selected eligible offers" : "Disabled"}
        </Descriptions.Item>
      </Descriptions>
    </Drawer>
  );
}

export default function PlatformPlans() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { data, isLoading, isFetching, isError } = useListPlansQuery();
  const billingCatalog = useGetPlatformBillingPricesQuery();
  const [createPlan, { isLoading: creating }] = useCreatePlanMutation();
  const [updatePlan, { isLoading: saving }] = useUpdatePlanMutation();
  const [savePriceDraft, saveDraftState] = useSavePlatformBillingPriceDraftMutation();
  const [submitPriceDraft, submitDraftState] = useSubmitPlatformBillingPriceDraftMutation();
  const [decidePriceDraft, decideDraftState] = useDecidePlatformBillingPriceDraftMutation();

  const [mode, setMode] = useState(null);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [duplicatingPlan, setDuplicatingPlan] = useState(null);
  const [comparingPlan, setComparingPlan] = useState(null);

  // Search and status filtering
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Inline pricing modals
  const [priceDraftModal, setPriceDraftModal] = useState(null); // { planCode, interval, amountRupees }
  const [pricingActionError, setPricingActionError] = useState("");

  const [form] = Form.useForm();

  const rawPlans = useMemo(() => (Array.isArray(data) ? data : data?.data) ?? [], [data]);

  const filteredPlans = useMemo(() => {
    return rawPlans.filter((plan) => {
      const matchSearch =
        !searchText.trim() ||
        plan.name.toLowerCase().includes(searchText.toLowerCase()) ||
        plan.code.toLowerCase().includes(searchText.toLowerCase());
      const pubStatus = plan.publicationStatus ?? (plan.isActive ? "PUBLIC" : "HIDDEN");
      const matchStatus = statusFilter === "ALL" || pubStatus === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [rawPlans, searchText, statusFilter]);

  const openCreate = () => {
    setMode("create");
    setEditing(null);
    form.setFieldsValue({ ...emptyForm, procurement: { ...PROCUREMENT_DEFAULT } });
  };

  const openEdit = useCallback(
    (plan) => {
      setMode("edit");
      setEditing(plan);
      form.setFieldsValue({
        code: plan.code,
        name: plan.name,
        description: plan.description ?? "",
        publicationStatus: plan.publicationStatus ?? (plan.isActive ? "PUBLIC" : "HIDDEN"),
        isDefault: plan.isDefault === true,
        trialDurationDays: plan.trialDurationDays ?? undefined,
        salesAssisted: plan.salesAssisted === true,
        supportTier: plan.supportTier ?? undefined,
        sortOrder: plan.sortOrder ?? 0,
        maxVendors: plan.maxVendors,
        maxSuperAdmins: plan.maxSuperAdmins,
        maxEmployees: plan.maxEmployees,
        storageGb: mbToGbInput(plan.storageMb),
        featureVendorPortal: plan.featureVendorPortal === true,
        featureRfq: plan.featureRfq === true,
        featureBidSubmission: plan.featureBidSubmission === true,
        featureNegotiations: plan.featureNegotiations === true,
        featureBudget: plan.featureBudget === true,
        featurePurchaseOrders: plan.featurePurchaseOrders === true,
        featureApprovalWorkflow: plan.featureApprovalWorkflow === true,
        featureAdvancedAnalytics: plan.featureAdvancedAnalytics === true,
        featureEmailNotifications: plan.featureEmailNotifications === true,
        featureReminders: plan.featureReminders === true,
        featureAuditLogs: plan.featureAuditLogs === true,
        featureRbac: plan.featureRbac === true,
        featureMfa: plan.featureMfa === true,
        featureWhiteLabel: plan.featureWhiteLabel === true,
        procurement: {
          ...PROCUREMENT_DEFAULT,
          ...plan.procurement,
          offerTiers: plan.procurementOfferTiers ?? plan.procurement?.offerTiers ?? [],
        },
      });
    },
    [form],
  );

  const closeModal = () => {
    setMode(null);
    setEditing(null);
    form.resetFields();
  };

  const onSave = async () => {
    try {
      const values = await form.validateFields();
      const { storageGb, code: _code, ...rest } = values;
      const payload = {
        ...rest,
        description: values.description?.trim() || null,
        supportTier: values.supportTier || null,
        storageMb: gbInputToMb(storageGb),
      };
      if (mode === "create") {
        await createPlan({
          ...payload,
          code: String(values.code).trim().toUpperCase(),
        }).unwrap();
        notify("success", { message: "Plan created" });
      } else {
        await updatePlan({ code: editing.code, ...payload }).unwrap();
        notify("success", { message: "Plan updated" });
      }
      closeModal();
    } catch (err) {
      if (err?.errorFields) return;
      notify("error", {
        message: mode === "create" ? "Create failed" : "Update failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  // Quick state transitions
  const handleStatusChange = async (plan, newStatus) => {
    try {
      await updatePlan({
        code: plan.code,
        publicationStatus: newStatus,
        isActive: newStatus === "PUBLIC",
      }).unwrap();
      notify("success", {
        message: `Plan ${newStatus === "PUBLIC" ? "Published" : newStatus === "HIDDEN" ? "Hidden" : "Archived"}`,
        description: `${plan.name} status updated to ${newStatus}.`,
      });
    } catch (err) {
      notify("error", {
        message: "Status update failed",
        description: Helpers.errorHandler(err),
      });
    }
  };

  // Pricing actions
  const handleSavePriceDraft = async () => {
    if (!priceDraftModal || !priceDraftModal.amountRupees || priceDraftModal.amountRupees <= 0) return;
    setPricingActionError("");
    try {
      await savePriceDraft({
        planCode: priceDraftModal.planCode,
        interval: priceDraftModal.interval,
        amountMinor: Math.round(priceDraftModal.amountRupees * 100),
      }).unwrap();
      notify("success", { message: "Draft price saved", description: "Submit draft for commercial approval in Billing Dashboard." });
      setPriceDraftModal(null);
    } catch (err) {
      setPricingActionError(Helpers.errorHandler(err) || "Failed to save draft price.");
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Plan",
        key: "plan",
        width: 230,
        fixed: "left",
        render: (_, row) => (
          <Flex vertical gap={2}>
            <Text strong>{row.name}</Text>
            <Space size={6} wrap>
              <Tag color="blue" style={{ margin: 0 }}>
                {row.code}
              </Tag>
              <Tag
                color={
                  row.publicationStatus === "PUBLIC"
                    ? "green"
                    : row.publicationStatus === "ARCHIVED"
                    ? "red"
                    : "gold"
                }
                style={{ margin: 0 }}
              >
                {row.publicationStatus ?? (row.isActive ? "PUBLIC" : "HIDDEN")}
              </Tag>
              {row.isDefault ? (
                <Tag color="purple" style={{ margin: 0 }}>
                  Default
                </Tag>
              ) : null}
            </Space>
          </Flex>
        ),
      },
      {
        title: "Audience",
        key: "audience",
        width: 100,
        render: (_, row) => (
          <Tag color="cyan">{row.targetAudience ?? "Buyer"}</Tag>
        ),
      },
      {
        title: "Subscribers",
        key: "subscribers",
        width: 110,
        align: "right",
        render: (_, row) => (
          <Badge
            count={row.subscribersCount ?? 0}
            showZero
            style={{
              backgroundColor: (row.subscribersCount ?? 0) > 0 ? "#10b981" : "#94a3b8",
            }}
          />
        ),
      },
      {
        title: "Pricing Status",
        key: "pricing",
        width: 220,
        render: (_, row) => {
          const approved = row.prices?.filter((p) => p.isApproved) ?? [];
          const drafts = row.prices?.filter((p) => !p.isApproved) ?? [];
          return (
            <Flex vertical gap={4}>
              {approved.length > 0 ? (
                <Space size={4} wrap>
                  <Tag color="green">
                    {approved.length} Approved ({approved.map((p) => formatPrice(p)).join(", ")})
                  </Tag>
                </Space>
              ) : (
                <Tag color="default">No approved price</Tag>
              )}
              {drafts.length > 0 && (
                <Tag color="gold">
                  {drafts.length} Pending Review ({drafts.map((p) => `v${p.version}: ${formatPrice(p)}`).join(", ")})
                </Tag>
              )}
            </Flex>
          );
        },
      },
      {
        title: "Support",
        key: "support",
        width: 130,
        render: (_, row) => (
          <Text style={{ fontSize: 13 }}>{formatSupportTier(row.supportTier)}</Text>
        ),
      },
      {
        title: "Vendors",
        key: "vendors",
        width: 90,
        align: "right",
        render: (_, row) => <LimitCell value={row.maxVendors} />,
      },
      {
        title: "Employees",
        key: "employees",
        width: 100,
        align: "right",
        render: (_, row) => <LimitCell value={row.maxEmployees} />,
      },
      {
        title: "Storage",
        key: "storage",
        width: 110,
        render: (_, row) => (
          <Text style={{ fontSize: 13 }}>
            {row.storageMb == null ? "Customized" : `${mbToGbInput(row.storageMb)} GB`}
          </Text>
        ),
      },
      {
        title: "Actions",
        key: "actions",
        fixed: "right",
        width: 160,
        render: (_, row) => {
          const currentPub = row.publicationStatus ?? (row.isActive ? "PUBLIC" : "HIDDEN");
          const menuItems = [
            {
              key: "view",
              label: "View Plan Details",
              icon: <EyeOutlined />,
              onClick: () => setViewing(row),
            },
            {
              key: "edit",
              label: "Edit Configuration",
              icon: <EditOutlined />,
              onClick: () => openEdit(row),
            },
            {
              key: "duplicate",
              label: "Duplicate Plan",
              icon: <CopyOutlined />,
              onClick: () => setDuplicatingPlan(row),
            },
            {
              key: "compare",
              label: "Compare / Audit Versions",
              icon: <DiffOutlined />,
              onClick: () => setComparingPlan(row),
            },
            { type: "divider" },
            {
              key: "add_monthly_draft",
              label: "Add Monthly Price Draft",
              icon: <DollarOutlined />,
              onClick: () => {
                setPricingActionError("");
                setPriceDraftModal({ planCode: row.code, interval: "MONTH", amountRupees: null });
              },
            },
            {
              key: "add_annual_draft",
              label: "Add Annual Price Draft",
              icon: <DollarOutlined />,
              onClick: () => {
                setPricingActionError("");
                setPriceDraftModal({ planCode: row.code, interval: "YEAR", amountRupees: null });
              },
            },
            { type: "divider" },
            ...(currentPub !== "PUBLIC"
              ? [
                  {
                    key: "publish",
                    label: "Publish Plan",
                    onClick: () => handleStatusChange(row, "PUBLIC"),
                  },
                ]
              : []),
            ...(currentPub !== "HIDDEN"
              ? [
                  {
                    key: "hide",
                    label: "Hide Plan",
                    onClick: () => handleStatusChange(row, "HIDDEN"),
                  },
                ]
              : []),
            ...(currentPub !== "ARCHIVED"
              ? [
                  {
                    key: "archive",
                    danger: true,
                    label: "Archive Plan",
                    onClick: () => handleStatusChange(row, "ARCHIVED"),
                  },
                ]
              : []),
          ];

          return (
            <Space size={4} onClick={(e) => e.stopPropagation()}>
              <Tooltip title="View">
                <Button
                  type="text"
                  icon={<EyeOutlined />}
                  aria-label={`View ${row.name} plan details`}
                  onClick={() => setViewing(row)}
                />
              </Tooltip>
              <Tooltip title="Edit">
                <Button
                  type="text"
                  icon={<EditOutlined />}
                  aria-label={`Edit ${row.name} plan`}
                  onClick={() => openEdit(row)}
                />
              </Tooltip>
              <Dropdown menu={{ items: menuItems }} trigger={["click"]} placement="bottomRight">
                <Button type="text" icon={<DownOutlined />} aria-label="More actions" />
              </Dropdown>
            </Space>
          );
        },
      },
    ],
    [openEdit],
  );

  return (
    <AppLayout>
      <PageShell
        title="Plans"
        subtitle="Manage database plans, audience assignment, quota limits, commercial price versions, and approval workflows"
        backPath={Constants.Paths.PLATFORM_HOME}
        extra={(
          <Space wrap>
            <Button onClick={() => navigate("/platform/billing")}>Billing Dashboard</Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={openCreate}
              style={{ background: PRIMARY }}
            >
              Create Plan
            </Button>
          </Space>
        )}
      >
        {isError && (
          <Alert
            type="error"
            showIcon
            message="Plans could not be loaded"
            description="Check your connection and try again. No plan changes were made."
            style={{ marginBottom: 16 }}
          />
        )}

        <Card style={{ marginBottom: 16, borderRadius: 12 }}>
          <Row gutter={[16, 16]} align="middle" justify="space-between">
            <Col xs={24} sm={10} md={8}>
              <Input
                placeholder="Search plan name or code..."
                prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                allowClear
              />
            </Col>
            <Col xs={24} sm={14} md={10}>
              <Flex gap={8} justify="flex-end" align="center">
                <Text type="secondary">Filter Status:</Text>
                <Select
                  value={statusFilter}
                  onChange={setStatusFilter}
                  style={{ width: 140 }}
                  options={[
                    { value: "ALL", label: "All Statuses" },
                    { value: "PUBLIC", label: "Public" },
                    { value: "DRAFT", label: "Draft" },
                    { value: "HIDDEN", label: "Hidden" },
                    { value: "ARCHIVED", label: "Archived" },
                  ]}
                />
              </Flex>
            </Col>
          </Row>
        </Card>

        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 12 }}>
          <DataTable
            rowKey="id"
            columns={columns}
            dataSource={filteredPlans}
            loading={isLoading || (isFetching && !isLoading)}
            pagination={{ pageSize: 10, showSizeChanger: true }}
            scroll={{ x: 1200 }}
            onRow={(row) => ({
              onClick: () => setViewing(row),
              style: { cursor: "pointer" },
            })}
          />
        </Card>
      </PageShell>

      {/* Plan Details Drawer */}
      <PlanViewDrawer
        plan={viewing}
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        onEdit={openEdit}
        onDuplicate={(plan) => setDuplicatingPlan(plan)}
        onCompare={(plan) => setComparingPlan(plan)}
        onManagePricing={() => navigate("/platform/billing")}
      />

      {/* Plan Duplicate Modal */}
      <PlanDuplicateModal
        open={Boolean(duplicatingPlan)}
        onClose={() => setDuplicatingPlan(null)}
        sourcePlan={duplicatingPlan}
      />

      {/* Version Compare Modal */}
      <PlanVersionCompareModal
        open={Boolean(comparingPlan)}
        onClose={() => setComparingPlan(null)}
        plan={comparingPlan}
        allPlans={rawPlans}
      />

      {/* Inline Price Draft Modal */}
      <Modal
        title={`Add Price Draft: ${priceDraftModal?.planCode} (${priceDraftModal?.interval === "MONTH" ? "Monthly" : "Annual"})`}
        open={Boolean(priceDraftModal)}
        onCancel={() => setPriceDraftModal(null)}
        onOk={handleSavePriceDraft}
        confirmLoading={saveDraftState.isLoading}
        okText="Save Price Draft"
        destroyOnClose
      >
        {priceDraftModal && (
          <Space direction="vertical" style={{ width: "100%" }} size={12}>
            <Alert
              type="info"
              showIcon
              message="Draft price creation"
              description="Draft prices are stored in database unapproved. Commercial chargeability and catalog publication remain inactive until maker-checker approval."
            />
            {pricingActionError && <Alert type="error" message={pricingActionError} showIcon />}
            <Text strong>Amount in INR (Rupees):</Text>
            <InputNumber
              style={{ width: "100%" }}
              min={1}
              precision={2}
              addonBefore="₹"
              placeholder="e.g. 4999.00"
              value={priceDraftModal.amountRupees}
              onChange={(val) => setPriceDraftModal((prev) => ({ ...prev, amountRupees: val }))}
            />
          </Space>
        )}
      </Modal>

      {/* Plan Create / Edit Modal */}
      <Modal
        title={mode === "create" ? "Create plan" : `Edit ${editing?.name ?? ""}`}
        open={Boolean(mode)}
        onCancel={closeModal}
        onOk={onSave}
        confirmLoading={creating || saving}
        destroyOnClose
        width={720}
        okButtonProps={{ style: { background: PRIMARY } }}
      >
        <Form form={form} layout="vertical">
          {mode === "create" && (
            <Form.Item
              name="code"
              label="Code"
              rules={[
                { required: true },
                {
                  pattern: /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/,
                  message: "Use 2–40 letters, numbers, hyphens or underscores; begin with a letter or number.",
                },
              ]}
            >
              <Input maxLength={40} autoCapitalize="characters" placeholder="e.g. BASIC or PRO_PLUS" />
            </Form.Item>
          )}
          <Form.Item name="name" label="Plan name" rules={[{ required: true }, { min: 2, max: 120 }]}>
            <Input maxLength={120} placeholder="Plan display name" />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={8}>
              <Form.Item name="publicationStatus" label="Publication status" rules={[{ required: true }]}>
                <Select
                  options={[
                    { value: "DRAFT", label: "Draft" },
                    { value: "PUBLIC", label: "Public" },
                    { value: "HIDDEN", label: "Hidden" },
                    { value: "ARCHIVED", label: "Archived" },
                  ]}
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="isDefault" label="Default plan" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col xs={24} sm={8}>
              <Form.Item name="trialDurationDays" label="Trial duration (days)">
                <InputNumber min={1} max={365} precision={0} style={{ width: "100%" }} placeholder="Use approved billing policy" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item name="salesAssisted" label="Sales-assisted activation" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <Input.TextArea rows={3} maxLength={500} placeholder="Essential procurement features…" />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="supportTier" label="Support">
                <Select allowClear options={SUPPORT_TIER_OPTIONS} placeholder="Support tier" />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="sortOrder" label="Display order">
                <InputNumber min={0} max={2147483647} precision={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">Limits</Divider>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="maxVendors" label="Vendors">
                <InputNumber min={1} max={2147483647} precision={0} style={{ width: "100%" }} placeholder="Unlimited" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="maxSuperAdmins" label="Super Admins">
                <InputNumber min={1} max={2147483647} precision={0} style={{ width: "100%" }} placeholder="Customized" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="maxEmployees" label="Employees">
                <InputNumber min={1} max={2147483647} precision={0} style={{ width: "100%" }} placeholder="Unlimited" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="storageGb" label="Secure Storage (GB)" extra="Stored as MB on the server (GB × 1024)">
                <InputNumber min={1} max={2097151} precision={0} style={{ width: "100%" }} placeholder="Customized" />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">Included features</Divider>
          <Row gutter={[12, 8]}>
            {PLAN_FEATURE_DEFS.map((def) => (
              <Col xs={24} sm={12} key={def.key}>
                <Form.Item name={def.key} label={def.label} valuePropName="checked" style={{ marginBottom: 8 }}>
                  <Switch />
                </Form.Item>
              </Col>
            ))}
          </Row>
          <Divider orientation="left">Iravya Procurement bundle</Divider>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="Configure this plan's Procurement mapping"
            description="Plan mapping is descriptive until a separately approved billing entitlement transition. Existing organization access is preserved."
          />
          <Form.Item name={["procurement", "enabled"]} label="Include Iravya Procurement in this plan" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name={["procurement", "tier"]} label="Included Procurement tier">
                <Select options={["TRIAL", "SILVER", "GOLD", "PLATINUM", "DIAMOND"].map((tier) => ({ value: tier, label: tier }))} />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name={["procurement", "offerTiers"]} label="Available offer tiers">
                <Select mode="multiple" options={["L1", "L2", "L3"].map((tier) => ({ value: tier, label: tier }))} />
              </Form.Item>
            </Col>
          </Row>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name={["procurement", "monthlyRequestLimit"]} label="Monthly request limit" extra="Leave empty for unlimited requests.">
                <InputNumber min={1} max={2147483647} precision={0} style={{ width: "100%" }} placeholder="Unlimited" />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name={["procurement", "catalogIndustries"]} label="Company industry catalogs" extra="Only active catalogs assigned here are available under this plan.">
                <Select mode="tags" tokenSeparators={[","]} placeholder="Add industry names" />
              </Form.Item>
            </Col>
          </Row>
          <Form.Item
            name={["procurement", "allowVendorNameVisibility"]}
            label="Allow selected vendor names"
            valuePropName="checked"
            extra="Paid plans only. Vendor prices and private notes stay hidden; RIPL must enable visibility for each item and tier."
          >
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </AppLayout>
  );
}

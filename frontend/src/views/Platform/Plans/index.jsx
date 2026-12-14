import { useMemo, useState, useCallback, useEffect } from "react";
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
  useConfigurePlatformPlanPriceMutation,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import {
  PLAN_FEATURE_DEFS,
  formatLimit,
} from "@config/planFeatures";
import PlanDuplicateModal from "./PlanDuplicateModal";
import PlanVersionCompareModal from "./PlanVersionCompareModal";

const { Text, Paragraph, Title } = Typography;
const PRIMARY = "#701a40";
const PROCUREMENT_DEFAULT = {
  enabled: true,
  tier: "UNIVERSAL",
  catalogIndustries: [],
  allowVendorNameVisibility: false,
  offerTiers: ["L1", "L2", "L3"],
};

function baseFromGrossMinor(price) {
  if (!price || price.amountMinor == null) return null;
  if (price.amountMinor > 0 && (price.taxPolicy?.pricingMode === "INCLUSIVE" || price.taxPolicy?.taxRateBps === 1800)) {
    return Math.round((price.amountMinor * 10000) / 11800);
  }
  return price.amountMinor;
}

function grossWithGstMinor(baseMinor) {
  if (baseMinor == null || baseMinor <= 0) return baseMinor;
  return baseMinor + Math.round((baseMinor * 1800) / 10000);
}

function formatPrice(price) {
  if (!price || price.amountMinor == null) return "Amount missing";
  const baseMinor = baseFromGrossMinor(price);
  const hasPaise = baseMinor % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: price.currency || "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(baseMinor / 100);
}

function formatMinor(minor, currency = "INR") {
  if (minor == null) return "—";
  const hasPaise = minor % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

const emptyForm = {
  code: "",
  name: "",
  description: "",
  publicationStatus: "DRAFT",
  isDefault: false,
  salesAssisted: false,
  trialDurationDays: undefined,
  sortOrder: 0,
  maxVendors: undefined,
  maxSuperAdmins: undefined,
  maxEmployees: undefined,
  ...Object.fromEntries(
    PLAN_FEATURE_DEFS.map((def) => [def.key, Boolean(def.baseline)]),
  ),
  procurement: PROCUREMENT_DEFAULT,
  billingPrices: {
    MONTH: { amountRupees: null, connectToRazorpay: true, razorpayPlanId: "" },
    YEAR: { amountRupees: null, connectToRazorpay: true, razorpayPlanId: "" },
  },
};

function isActivePrice(price) {
  if (!price || price.effectiveUntil) return false;
  if (price.status === "ACTIVE") return true;
  return Boolean((price.isApproved ?? price.approved) && (price.effectiveFrom || price.amountMinor === 0));
}

function activePriceForInterval(prices = [], interval) {
  return prices.find((price) => price.interval === interval && isActivePrice(price)) ?? null;
}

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
      zIndex={1100}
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
          {plan.trialDurationDays ? `${plan.trialDurationDays}-day trial` : "No trial configured"} · {plan.subscribersCount ?? 0} active organizations
        </Text>
      </Space>

      <Paragraph type="secondary" style={{ marginBottom: 20, whiteSpace: "pre-wrap" }}>
        {plan.description || "No description provided."}
      </Paragraph>

      <Flex gap={8} style={{ marginBottom: 16 }}>
        <Button size="small" icon={<DiffOutlined />} onClick={() => onCompare(plan)}>
          Compare Versions / Audit
        </Button>
          <Button size="small" icon={<DollarOutlined />} onClick={() => { onClose(); onManagePricing(plan); }}>
          Manage prices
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
        <Descriptions.Item label="Display order">
          {plan.sortOrder ?? 0}
        </Descriptions.Item>
      </Descriptions>

      <Divider orientation="left">Pricing (excl. GST)</Divider>
      {(() => {
        const activePrices = (plan.prices ?? []).filter(isActivePrice);
        return activePrices.length ? (
          <Space direction="vertical" style={{ width: "100%" }} size={8}>
            {activePrices.map((price) => (
              <Card key={price.id} size="small" style={{ background: "#fafafa" }}>
                <Flex justify="space-between" align="center" gap={8} wrap="wrap">
                  <Space direction="vertical" size={2}>
                    <Text strong>
                      {price.interval === "MONTH" ? "Monthly" : "Annual"} · {formatPrice(price)} {price.amountMinor > 0 ? "(excl. GST)" : ""}
                    </Text>
                    {price.razorpayPlanId && price.amountMinor > 0 ? (
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        Razorpay checkout (+18% GST): {formatMinor(price.amountMinor, price.currency)}
                      </Text>
                    ) : null}
                  </Space>
                  <Space size={6}>
                    <Tag color="green">Active</Tag>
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
            message="No active pricing configured"
            description="Set monthly and annual base prices (excluding GST). Connect a verified Razorpay plan or keep the price offline for manual billing."
          />
        );
      })()}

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
        <Descriptions.Item label="Access">Included · Unlimited</Descriptions.Item>
        <Descriptions.Item label="Operational service levels">L1 · L2 · L3</Descriptions.Item>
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
  const [createPlan, { isLoading: creating }] = useCreatePlanMutation();
  const [updatePlan, { isLoading: saving }] = useUpdatePlanMutation();
  const [configurePlanPrice, { isLoading: savingPrice }] = useConfigurePlatformPlanPriceMutation();

  const [mode, setMode] = useState(null);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [duplicatingPlan, setDuplicatingPlan] = useState(null);
  const [comparingPlan, setComparingPlan] = useState(null);

  // Search and status filtering
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");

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

  const buildEditValues = useCallback((plan) => {
    const monthly = activePriceForInterval(plan.prices, "MONTH");
    const yearly = activePriceForInterval(plan.prices, "YEAR");
    const monthlyBase = baseFromGrossMinor(monthly);
    const yearlyBase = baseFromGrossMinor(yearly);
    return {
      code: plan.code,
      name: plan.name,
      description: plan.description ?? "",
      publicationStatus: plan.publicationStatus ?? (plan.isActive ? "PUBLIC" : "HIDDEN"),
      isDefault: plan.isDefault === true,
      trialDurationDays: plan.trialDurationDays ?? undefined,
      salesAssisted: plan.salesAssisted === true,
      sortOrder: plan.sortOrder ?? 0,
      maxVendors: plan.maxVendors,
      maxSuperAdmins: plan.maxSuperAdmins,
      maxEmployees: plan.maxEmployees,
      monthlyBidLimit: plan.monthlyBidLimit,
      storageMb: plan.storageMb,
      supportTier: plan.supportTier,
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
      procurement: {
        ...PROCUREMENT_DEFAULT,
        ...plan.procurement,
        offerTiers: plan.procurementOfferTiers ?? plan.procurement?.offerTiers ?? [],
      },
      billingPrices: {
        MONTH: {
          amountRupees: monthlyBase == null ? null : monthlyBase / 100,
          connectToRazorpay: Boolean(monthly?.razorpayPlanId),
          razorpayPlanId: monthly?.razorpayPlanId ?? "",
        },
        YEAR: {
          amountRupees: yearlyBase == null ? null : yearlyBase / 100,
          connectToRazorpay: Boolean(yearly?.razorpayPlanId),
          razorpayPlanId: yearly?.razorpayPlanId ?? "",
        },
      },
    };
  }, []);

  const openEdit = useCallback(
    (plan) => {
      setMode("edit");
      setEditing(plan);
      form.setFieldsValue(buildEditValues(plan));
    },
    [form, buildEditValues],
  );

  useEffect(() => {
    if (mode === "edit" && editing) {
      form.setFieldsValue(buildEditValues(editing));
    }
  }, [mode, editing, form, buildEditValues]);

  const closeModal = () => {
    setMode(null);
    setEditing(null);
    form.resetFields();
  };

  const onSave = async () => {
    let planSaved = false;
    try {
      const values = await form.validateFields();
      const { code: _code, billingPrices, ...rest } = values;
      const payload = {
        ...rest,
        description: values.description?.trim() || null,
        procurement: {
          ...PROCUREMENT_DEFAULT,
          ...(editing?.procurement?.catalogIndustries
            ? { catalogIndustries: editing.procurement.catalogIndustries }
            : {}),
          enabled: true,
          tier: "UNIVERSAL",
          monthlyRequestLimit: null,
          offerTiers: ["L1", "L2", "L3"],
          allowVendorNameVisibility: Boolean(values.procurement?.allowVendorNameVisibility),
        },
      };
      if (mode === "create") {
        const createdPlan = await createPlan({
          ...payload,
          code: String(values.code).trim().toUpperCase(),
        }).unwrap();
        planSaved = true;
        setMode("edit");
        setEditing(createdPlan);
      } else {
        await updatePlan({ code: editing.code, ...payload }).unwrap();
        planSaved = true;
      }
      const planCode = mode === "create" ? String(values.code).trim().toUpperCase() : editing.code;
      for (const interval of ["MONTH", "YEAR"]) {
        const configured = billingPrices?.[interval] ?? {};
        const amountRupees = configured.amountRupees;
        const baseMinor = amountRupees === null || amountRupees === undefined || amountRupees === ""
          ? null
          : Math.round(Number(amountRupees) * 100);
        const connectToRazorpay = baseMinor !== null && baseMinor > 0 && Boolean(configured.connectToRazorpay);
        const amountMinor = connectToRazorpay ? grossWithGstMinor(baseMinor) : baseMinor;
        const razorpayPlanId = connectToRazorpay ? String(configured.razorpayPlanId ?? "").trim() || null : null;
        const active = activePriceForInterval(editing?.prices, interval);
        const activeAmount = active?.amountMinor ?? null;
        const activeConnected = Boolean(active?.razorpayPlanId);
        const same = mode !== "create" && amountMinor === activeAmount && connectToRazorpay === activeConnected &&
          (!connectToRazorpay || !razorpayPlanId || razorpayPlanId === active?.razorpayPlanId);
        if (same || (mode === "create" && amountMinor === null)) continue;
        await configurePlanPrice({ planCode, interval, amountMinor, connectToRazorpay, razorpayPlanId }).unwrap();
      }
      notify("success", { message: mode === "create" ? "Plan created" : "Plan updated", description: "Billing prices were saved as active catalog versions." });
      closeModal();
    } catch (err) {
      if (err?.errorFields) return;
      notify("error", {
        message: planSaved ? "Plan saved, but price configuration failed" : mode === "create" ? "Create failed" : "Update failed",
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
          const current = row.prices?.filter(isActivePrice) ?? [];
          return (
            <Flex vertical gap={4}>
              {current.length > 0 ? (
                <Space size={4} wrap>
                  {current.map((price) => (
                    <Tag key={price.id} color={price.razorpayPlanId ? "green" : "gold"}>
                      {price.interval === "MONTH" ? "Monthly" : "Yearly"}: {formatPrice(price)} · {price.razorpayPlanId ? "Razorpay" : "No checkout"}
                    </Tag>
                  ))}
                </Space>
              ) : (
                <Tag color="default">No active price</Tag>
              )}
            </Flex>
          );
        },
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
              key: "manage_prices",
              label: "Manage billing prices",
              icon: <DollarOutlined />,
              onClick: () => openEdit(row),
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
        subtitle="Create and edit buyer plans, features, limits, and monthly or yearly INR pricing. Razorpay linkage is optional."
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
        onManagePricing={openEdit}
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

      {/* Plan Create / Edit Modal */}
      <Modal
        title={mode === "create" ? "Create plan" : `Edit ${editing?.name ?? ""}`}
        open={Boolean(mode)}
        onCancel={closeModal}
        onOk={onSave}
        confirmLoading={creating || saving || savingPrice}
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
              <Form.Item name="sortOrder" label="Display order">
                <InputNumber min={0} max={2147483647} precision={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">Billing prices</Divider>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="Set a price for each billing interval"
            description="Leave a price blank to remove that interval from the active catalog. ₹0 creates a free, local plan and cannot use Razorpay. Positive Razorpay prices are verified against the provider before they become active."
          />
          <Row gutter={16}>
            {[
              ["MONTH", "Monthly"],
              ["YEAR", "Yearly"],
            ].map(([interval, label]) => (
              <Col xs={24} md={12} key={interval}>
                <Card size="small" title={label} style={{ marginBottom: 12 }}>
                  <Form.Item
                    name={["billingPrices", interval, "amountRupees"]}
                    label="Base price excl. GST (INR)"
                    extra="Enter price without GST (0 for free plan; blank to disable)."
                  >
                    <InputNumber
                      min={0}
                      precision={2}
                      addonBefore="₹"
                      style={{ width: "100%" }}
                      placeholder="Not configured"
                      onChange={(val) => {
                        if (val == null || Number(val) === 0) {
                          form.setFieldValue(["billingPrices", interval, "connectToRazorpay"], false);
                        }
                      }}
                    />
                  </Form.Item>
                  <Form.Item noStyle shouldUpdate={(previous, current) =>
                    previous.billingPrices?.[interval]?.amountRupees !== current.billingPrices?.[interval]?.amountRupees
                  }>
                    {({ getFieldValue }) => {
                      const amount = getFieldValue(["billingPrices", interval, "amountRupees"]);
                      const freeOrMissing = amount == null || amount === "" || Number(amount) === 0;
                      const previewGrossMinor = !freeOrMissing ? grossWithGstMinor(Math.round(Number(amount) * 100)) : null;
                      return (
                        <>
                          {previewGrossMinor ? (
                            <Text type="secondary" style={{ display: "block", fontSize: 12, marginBottom: 8 }}>
                              Razorpay checkout total (+18% GST): <strong>{formatMinor(previewGrossMinor, "INR")}</strong>
                            </Text>
                          ) : null}
                          <Form.Item
                            name={["billingPrices", interval, "connectToRazorpay"]}
                            label="Connect to Razorpay"
                            valuePropName="checked"
                            extra={freeOrMissing ? "Razorpay connection requires a positive price." : "Turn off for a local price without provider checkout."}
                          >
                            <Switch disabled={freeOrMissing} />
                          </Form.Item>
                          <Form.Item noStyle shouldUpdate={(previous, current) =>
                            previous.billingPrices?.[interval]?.connectToRazorpay !== current.billingPrices?.[interval]?.connectToRazorpay ||
                            previous.billingPrices?.[interval]?.amountRupees !== current.billingPrices?.[interval]?.amountRupees
                          }>
                            {({ getFieldValue: getCurrentFieldValue }) => {
                              const connected = Boolean(getCurrentFieldValue(["billingPrices", interval, "connectToRazorpay"])) && !freeOrMissing;
                              return connected ? (
                                <Form.Item
                                  name={["billingPrices", interval, "razorpayPlanId"]}
                                  label="Razorpay Plan ID (optional)"
                                  extra="Enter an existing ID to verify it, or leave blank and BidMI will create a matching Test Mode plan."
                                >
                                  <Input placeholder="plan_…" />
                                </Form.Item>
                              ) : null;
                            }}
                          </Form.Item>
                        </>
                      );
                    }}
                  </Form.Item>
                </Card>
              </Col>
            ))}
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
            message="Included with every customer plan"
            description="Iravya Procurement is unlimited across plans. Operational offers retain L1, L2 and L3 classifications."
          />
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

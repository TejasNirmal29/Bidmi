import { useMemo, useState, useCallback } from "react";
import {
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Drawer,
  Flex,
  Form,
  Input,
  InputNumber,
  Modal,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  CloseCircleFilled,
  EditOutlined,
  EyeOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import Constants from "@constants";
import {
  useListPlansQuery,
  useCreatePlanMutation,
  useUpdatePlanMutation,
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

const { Text, Paragraph, Title } = Typography;
const PRIMARY = "#701a40";

const emptyForm = {
  code: "",
  name: "",
  description: "",
  supportTier: "48h",
  sortOrder: 0,
  maxVendors: undefined,
  maxSuperAdmins: undefined,
  maxEmployees: undefined,
  storageGb: undefined,
  ...Object.fromEntries(
    PLAN_FEATURE_DEFS.map((def) => [def.key, Boolean(def.baseline)]),
  ),
  isActive: true,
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

function PlanViewDrawer({ plan, open, onClose, onEdit }) {
  return (
    <Drawer
      title={null}
      open={open}
      onClose={onClose}
      width={520}
      destroyOnClose
      styles={{ body: { paddingTop: 16 } }}
      extra={
        plan ? (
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
        ) : null
      }
    >
      {plan && (
        <>
          <Space
            direction="vertical"
            size={4}
            style={{ width: "100%", marginBottom: 8 }}
          >
            <Flex align="center" gap={10} wrap="wrap">
              <Title level={3} style={{ margin: 0 }}>
                {plan.name}
              </Title>
              <Tag color="blue">{plan.code}</Tag>
              {plan.isActive === false ? (
                <Tag color="red">Inactive</Tag>
              ) : (
                <Tag color="green">Active</Tag>
              )}
            </Flex>
            <Text type="secondary">{formatSupportTier(plan.supportTier)}</Text>
          </Space>

          <Paragraph
            type="secondary"
            style={{ marginBottom: 20, whiteSpace: "pre-wrap" }}
          >
            {plan.description || "No description"}
          </Paragraph>

          <Divider orientation="left" style={{ marginTop: 8 }}>
            Limits
          </Divider>
          <Descriptions
            size="small"
            column={1}
            bordered
            labelStyle={{ width: 160, background: "#fafafa" }}
          >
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

          <Divider orientation="left">Features</Divider>
          <Row gutter={[16, 16]}>
            {Object.entries(FEATURE_GROUPS).map(([group, defs]) => (
              <Col xs={24} sm={12} key={group}>
                <Card
                  size="small"
                  title={
                    <Text strong style={{ fontSize: 13 }}>
                      {group}
                    </Text>
                  }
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
        </>
      )}
    </Drawer>
  );
}

export default function PlatformPlans() {
  const notify = useNotifier();
  const { data, isLoading, isFetching } = useListPlansQuery();
  const [createPlan, { isLoading: creating }] = useCreatePlanMutation();
  const [updatePlan, { isLoading: saving }] = useUpdatePlanMutation();
  const [mode, setMode] = useState(null);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);
  const [form] = Form.useForm();

  const plans = useMemo(() => (Array.isArray(data) ? data : data?.data) ?? [], [data]);

  const openCreate = () => {
    setMode("create");
    setEditing(null);
    form.setFieldsValue({ ...emptyForm });
  };

  const openEdit = useCallback(
    (plan) => {
      setMode("edit");
      setEditing(plan);
      form.setFieldsValue({
        name: plan.name,
        description: plan.description ?? "",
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
        isActive: plan.isActive !== false,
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
      const { storageGb, ...rest } = values;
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

  const columns = useMemo(
    () => [
      {
        title: "Plan",
        key: "plan",
        width: 220,
        fixed: "left",
        render: (_, row) => (
          <Flex vertical gap={2}>
            <Text strong>{row.name}</Text>
            <Space size={6}>
              <Tag color="blue" style={{ margin: 0 }}>
                {row.code}
              </Tag>
              {row.isActive === false ? (
                <Tag color="red" style={{ margin: 0 }}>
                  Inactive
                </Tag>
              ) : (
                <Tag color="green" style={{ margin: 0 }}>
                  Active
                </Tag>
              )}
            </Space>
          </Flex>
        ),
      },
      {
        title: "Support",
        key: "support",
        width: 160,
        render: (_, row) => (
          <Text style={{ fontSize: 13 }}>
            {formatSupportTier(row.supportTier)}
          </Text>
        ),
      },
      {
        title: "Vendors",
        key: "vendors",
        width: 100,
        align: "right",
        render: (_, row) => <LimitCell value={row.maxVendors} />,
      },
      {
        title: "Admins",
        key: "admins",
        width: 100,
        align: "right",
        render: (_, row) => (
          <LimitCell value={row.maxSuperAdmins} unlimitedLabel="Custom" />
        ),
      },
      {
        title: "Employees",
        key: "employees",
        width: 110,
        align: "right",
        render: (_, row) => <LimitCell value={row.maxEmployees} />,
      },
      {
        title: "Storage",
        key: "storage",
        width: 130,
        render: (_, row) => (
          <Text style={{ fontSize: 13 }}>
            {row.storageMb == null
              ? "Customized"
              : `${mbToGbInput(row.storageMb)} GB`}
          </Text>
        ),
      },
      {
        title: "Features",
        key: "features",
        width: 160,
        render: (_, row) => {
          const enabled = PLAN_FEATURE_DEFS.filter((d) => row[d.key]).length;
          return (
            <Text type="secondary" style={{ fontSize: 12 }}>
              {enabled} / {PLAN_FEATURE_DEFS.length} enabled
            </Text>
          );
        },
      },
      {
        title: "Actions",
        key: "actions",
        fixed: "right",
        width: 110,
        render: (_, row) => (
          <Space size={2} onClick={(e) => e.stopPropagation()}>
            <Tooltip title="View details">
              <Button
                type="text"
                icon={<EyeOutlined />}
                onClick={() => setViewing(row)}
              />
            </Tooltip>
            <Tooltip title="Edit">
              <Button
                type="text"
                icon={<EditOutlined />}
                onClick={() => openEdit(row)}
              />
            </Tooltip>
          </Space>
        ),
      },
    ],
    [openEdit],
  );

  return (
    <AppLayout>
      <PageShell
        title="Plans"
        subtitle="Subscription catalog — limits, support, and included features"
        backPath={Constants.Paths.PLATFORM_HOME}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={openCreate}
            style={{ background: PRIMARY }}
          >
            Create Plan
          </Button>
        }
      >
        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 12 }}>
          <DataTable
            rowKey="id"
            columns={columns}
            dataSource={plans}
            loading={isLoading || (isFetching && !isLoading)}
            pagination={{ pageSize: 10, showSizeChanger: true }}
            scroll={{ x: 1100 }}
            onRow={(row) => ({
              onClick: () => setViewing(row),
              style: { cursor: "pointer" },
            })}
          />
        </Card>
      </PageShell>

      <PlanViewDrawer
        plan={viewing}
        open={Boolean(viewing)}
        onClose={() => setViewing(null)}
        onEdit={openEdit}
      />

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
                { required: true, message: "Required" },
                {
                  pattern: /^[A-Z][A-Z0-9_]*$/,
                  message: "UPPER_SNAKE e.g. BASIC",
                },
              ]}
              normalize={(v) => String(v || "").toUpperCase()}
            >
              <Input placeholder="BASIC" />
            </Form.Item>
          )}
          <Form.Item
            name="name"
            label="Display name"
            rules={[{ required: true, message: "Required" }]}
          >
            <Input placeholder="Basic" />
          </Form.Item>
          <Form.Item name="description" label="Description">
            <Input.TextArea
              rows={3}
              placeholder="Essential procurement features…"
            />
          </Form.Item>
          <Row gutter={16}>
            <Col span={12}>
              <Form.Item name="supportTier" label="Support">
                <Select
                  allowClear
                  options={SUPPORT_TIER_OPTIONS}
                  placeholder="Support tier"
                />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="sortOrder" label="Display order">
                <InputNumber min={0} style={{ width: "100%" }} />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">Limits</Divider>
          <Row gutter={16}>
            <Col xs={24} sm={12}>
              <Form.Item name="maxVendors" label="Vendors">
                <InputNumber
                  min={1}
                  style={{ width: "100%" }}
                  placeholder="Unlimited"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="maxSuperAdmins" label="Super Admins">
                <InputNumber
                  min={1}
                  style={{ width: "100%" }}
                  placeholder="Customized"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="maxEmployees" label="Employees">
                <InputNumber
                  min={1}
                  style={{ width: "100%" }}
                  placeholder="Unlimited"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item
                name="storageGb"
                label="Secure Storage (GB)"
                extra="Stored as MB on the server (GB × 1024)"
              >
                <InputNumber
                  min={1}
                  style={{ width: "100%" }}
                  placeholder="Customized"
                />
              </Form.Item>
            </Col>
            <Col xs={24} sm={12}>
              <Form.Item name="isActive" label="Active" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>

          <Divider orientation="left">Included features</Divider>
          <Row gutter={[12, 8]}>
            {PLAN_FEATURE_DEFS.map((def) => (
              <Col xs={24} sm={12} key={def.key}>
                <Form.Item
                  name={def.key}
                  label={def.label}
                  valuePropName="checked"
                  style={{ marginBottom: 8 }}
                >
                  <Switch />
                </Form.Item>
              </Col>
            ))}
          </Row>
        </Form>
      </Modal>
    </AppLayout>
  );
}

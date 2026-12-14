import { useMemo, useState, useCallback } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Dropdown,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Tag,
  Typography,
} from "antd";
import {
  PlusOutlined,
  EyeOutlined,
  EditOutlined,
  UnlockOutlined,
  PauseCircleOutlined,
  MoreOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import DataTable from "@components/DataTable";
import DebouncedSearch from "@components/common/DebouncedSearch";
import Constants from "@constants";
import {
  useListOrganizationsQuery,
  useListPlansQuery,
  useSuspendOrganizationMutation,
  useActivateOrganizationMutation,
  useUpdateOrganizationMutation,
} from "@redux/api/platformApi";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import { buildOrganizationPlanOptions, decodePlanPriceSelection, encodePlanPriceSelection, formatPlatformDateInput, isOfflinePlanPrice } from "../plan-price-options";

const { Text } = Typography;
const PRIMARY = "#701a40";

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

export default function Organizations() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [modal, contextHolder] = Modal.useModal();
  const [editForm] = Form.useForm();
  const selectedPlanSelection = Form.useWatch("planSelection", editForm);
  const [editingOrg, setEditingOrg] = useState(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const { data: orgRes, isLoading, isFetching, isError: orgsError } = useListOrganizationsQuery({
    page,
    limit: pageSize,
    ...(search && { search }),
  });
  const { data: plansRes, isError: plansError } = useListPlansQuery();

  const [suspendOrg, { isLoading: suspending }] =
    useSuspendOrganizationMutation();
  const [activateOrg, { isLoading: activating }] =
    useActivateOrganizationMutation();
  const [updateOrg, { isLoading: updating }] = useUpdateOrganizationMutation();

  const handleDebouncedSearch = useCallback((value) => {
    setSearch(value);
    setPage(1);
  }, []);

  const organizations = useMemo(
    () => (Array.isArray(orgRes?.data) ? orgRes.data : Array.isArray(orgRes) ? orgRes : []),
    [orgRes],
  );
  const plans = useMemo(
    () => (Array.isArray(plansRes) ? plansRes : plansRes?.data) ?? [],
    [plansRes],
  );

  const planOptions = useMemo(
    () =>
      buildOrganizationPlanOptions(
        plans,
        [editingOrg?.plan?.code],
        editingOrg?.assignedPlanPrice ? [{ ...editingOrg.assignedPlanPrice, plan: editingOrg.plan }] : [],
      ),
    [plans, editingOrg],
  );
  const selectedPlanOption = planOptions.find((option) => option.value === selectedPlanSelection);
  const needsManualAccessDate = Boolean(selectedPlanOption && isOfflinePlanPrice(selectedPlanOption.price));

  const handleUnlock = useCallback(
    async (org) => {
      try {
        await activateOrg(org.id).unwrap();
        notify("success", {
          message: "Organization unlocked",
          description: `${org.name} is now active.`,
        });
      } catch (err) {
        notify("error", {
          message: "Unlock failed",
          description: Helpers.errorHandler(err),
        });
      }
    },
    [activateOrg, notify],
  );

  const handleSuspend = useCallback(
    async (org) => {
      try {
        await suspendOrg(org.id).unwrap();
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
    },
    [suspendOrg, notify],
  );

  const confirmToggle = (org) => {
    const suspended = org.status === "SUSPENDED";
    modal.confirm({
      title: suspended ? `Unlock ${org.name}?` : `Suspend ${org.name}?`,
      content: suspended
        ? "The organization will regain access."
        : "Users in this org will lose access.",
      okText: suspended ? "Unlock" : "Suspend",
      okButtonProps: suspended ? undefined : { danger: true },
      onOk: () => (suspended ? handleUnlock(org) : handleSuspend(org)),
    });
  };

  const openEdit = (org) => {
    setEditingOrg(org);
    editForm.setFieldsValue({
      name: org.name,
      planSelection: encodePlanPriceSelection(org.plan?.code, org.assignedPlanPrice?.id),
      platformAccessUntil: formatPlatformDateInput(org.platformAccessUntil),
      planAssignmentReason: "",
      forcePlanOverride: false,
      status: org.status,
    });
  };

  const closeEdit = () => {
    setEditingOrg(null);
    editForm.resetFields();
  };

  const handleSaveSubscription = async () => {
    try {
      const values = await editForm.validateFields();
      const { planCode, planPriceId } = decodePlanPriceSelection(values.planSelection);
      const initialSelection = encodePlanPriceSelection(editingOrg.plan?.code, editingOrg.assignedPlanPrice?.id);
      const planSelectionChanged = values.planSelection !== initialSelection;
      const selectedAccessUntil = needsManualAccessDate ? values.platformAccessUntil || null : null;
      const accessDateChanged = needsManualAccessDate && selectedAccessUntil !== (formatPlatformDateInput(editingOrg.platformAccessUntil) || null);
      const planAssignmentChanged = planSelectionChanged || accessDateChanged || editingOrg.billingEnforced === false;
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
        id: editingOrg.id,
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
      closeEdit();
    } catch (err) {
      if (!err?.errorFields) {
        notify("error", {
          message: "Update failed",
          description: Helpers.errorHandler(err),
        });
      }
    }
  };

  const columns = useMemo(
    () => [
      {
        title: "Organization",
        dataIndex: "name",
        key: "name",
        width: 200,
      },
      {
        title: "Slug",
        dataIndex: "slug",
        key: "slug",
        width: 140,
        render: (slug) => (
          <Text type="secondary" style={{ fontSize: 12 }}>
            {slug}
          </Text>
        ),
      },
      {
        title: "Plan",
        key: "plan",
        width: 140,
        render: (_, row) => (
          <Space direction="vertical" size={2}>
            <Tag color="blue">{row.plan?.name ?? row.plan?.code ?? "—"}</Tag>
            {row.assignedPlanPrice ? (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {row.assignedPlanPrice.amountMinor === 0 ? "Offline / Custom · " : !row.assignedPlanPrice.razorpayPlanId ? "Offline contract · " : ""}
                {row.assignedPlanPrice.amountMinor == null
                  ? "Price on request"
                  : new Intl.NumberFormat("en-IN", { style: "currency", currency: row.assignedPlanPrice.currency ?? "INR", maximumFractionDigits: 2 }).format(row.assignedPlanPrice.amountMinor / 100)} / {row.assignedPlanPrice.interval === "YEAR" ? "year" : "month"}
              </Text>
            ) : <Text type="secondary" style={{ fontSize: 12 }}>No price assigned</Text>}
            {row.platformAccessUntil ? (
              <Text type={new Date(row.platformAccessUntil) <= new Date() ? "danger" : "secondary"} style={{ fontSize: 11 }}>
                {new Date(row.platformAccessUntil) <= new Date() ? "Platform access expired · " : "Platform access until · "}
                {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(row.platformAccessUntil))}
              </Text>
            ) : null}
            {row.billingEnforced === false ? <Text type="warning" style={{ fontSize: 11 }}>Legacy billing rules</Text> : null}
          </Space>
        ),
      },
      {
        title: "Users",
        key: "users",
        width: 90,
        render: (_, row) => row.usage?.users ?? row._count?.users ?? 0,
      },
      {
        title: "Subscription",
        dataIndex: "status",
        key: "status",
        width: 120,
        render: (status) => (
          <Tag color={STATUS_COLORS[status] ?? "default"}>{status}</Tag>
        ),
      },
      {
        title: "",
        key: "action",
        fixed: "right",
        width: 56,
        render: (_, row) => {
          const suspended = row.status === "SUSPENDED";
          return (
            <Dropdown
              menu={{
                items: [
                  {
                    key: "view",
                    label: "View",
                    icon: <EyeOutlined />,
                    onClick: () =>
                      navigate(
                        `${Constants.Paths.PLATFORM_ORG_DETAIL}/${row.id}`,
                      ),
                  },
                  {
                    key: "edit",
                    label: "Edit subscription",
                    icon: <EditOutlined />,
                    onClick: () => openEdit(row),
                  },
                  {
                    key: "toggle",
                    label: suspended ? "Unlock" : "Suspend",
                    icon: suspended ? (
                      <UnlockOutlined />
                    ) : (
                      <PauseCircleOutlined />
                    ),
                    danger: !suspended,
                    onClick: () => confirmToggle(row),
                  },
                ],
              }}
              trigger={["click"]}
            >
              <Button
                type="text"
                icon={<MoreOutlined />}
                onClick={(e) => e.stopPropagation()}
              />
            </Dropdown>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [navigate, activating, suspending],
  );

  return (
    <AppLayout>
      {contextHolder}
      <PageShell
        title="Company Management"
        subtitle="Manage tenant organizations and subscriptions"
        backPath={Constants.Paths.PLATFORM_HOME}
        extra={
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => navigate(Constants.Paths.PLATFORM_ORG_NEW)}
            style={{ background: PRIMARY }}
          >
            Add Company
          </Button>
        }
      >
        {(orgsError || plansError) && (
          <Alert
            type="error"
            showIcon
            message={orgsError ? "Organizations could not be loaded" : "Subscription plans could not be loaded"}
            description="Check your connection and try again. No organization changes were made."
            style={{ marginBottom: 16 }}
          />
        )}
        <Card style={{ marginBottom: 16, borderRadius: 12 }}>
          <DebouncedSearch
            placeholder="Search organization or slug"
            style={{ maxWidth: 360 }}
            onDebouncedChange={handleDebouncedSearch}
          />
        </Card>

        <Card styles={{ body: { padding: 0 } }} style={{ borderRadius: 12 }}>
          <DataTable
            rowKey="id"
            columns={columns}
            dataSource={organizations}
            loading={
              isLoading ||
              (isFetching && !isLoading) ||
              activating ||
              suspending ||
              updating
            }
            pagination={{
              current: page,
              pageSize,
              total: orgRes?.total ?? organizations.length,
              pageSizeOptions: [10, 20, 50, 100],
              showSizeChanger: true,
            }}
            onChange={(nextPage, nextPageSize) => {
              setPage(nextPage);
              setPageSize(nextPageSize);
            }}
            scroll={{ x: 800 }}
            onRow={(row) => ({
              onClick: () =>
                navigate(`${Constants.Paths.PLATFORM_ORG_DETAIL}/${row.id}`),
              style: { cursor: "pointer" },
            })}
          />
        </Card>
      </PageShell>

      <Modal
        title={editingOrg ? `Edit subscription — ${editingOrg.name}` : "Edit"}
        open={Boolean(editingOrg)}
        onCancel={closeEdit}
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
            rules={[{ required: true, whitespace: true, message: "Organization name is required" }, { min: 2, max: 120, message: "Enter between 2 and 120 characters" }]}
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
            <Checkbox>
              Allow administrative override (cancel provider subscription or end active platform access)
            </Checkbox>
          </Form.Item>
          <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Override ends active platform access immediately. If there is an active Razorpay subscription, it is canceled first. No refund is issued by this action." />
          <Form.Item
            name="planAssignmentReason"
            label="Plan assignment reason"
            dependencies={["planSelection", "platformAccessUntil"]}
            rules={[{
              validator: (_, value) => {
                const planSelectionChanged = editForm.getFieldValue("planSelection") !== encodePlanPriceSelection(editingOrg?.plan?.code, editingOrg?.assignedPlanPrice?.id);
                const currentDate = formatPlatformDateInput(editingOrg?.platformAccessUntil) || null;
                const nextDate = needsManualAccessDate ? editForm.getFieldValue("platformAccessUntil") || null : null;
                const accessDateChanged = needsManualAccessDate && nextDate !== currentDate;
                const requiresReason = planSelectionChanged || accessDateChanged || editingOrg?.billingEnforced === false;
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
    </AppLayout>
  );
}

import { Descriptions, Divider, Modal, Table, Tag, Typography } from "antd";
import { CheckCircleFilled, CloseCircleFilled } from "@ant-design/icons";
import { PLAN_FEATURE_DEFS, formatStorageFromMb, formatSupportTier } from "@config/planFeatures";

const { Text, Paragraph } = Typography;

function formatPrice(price) {
  if (!price || price.amountMinor == null) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: price.currency || "INR",
    maximumFractionDigits: 0,
  }).format(price.amountMinor / 100);
}

export default function PlanVersionCompareModal({ open, onClose, plan, allPlans }) {
  if (!plan) return null;

  const approvedMonthly = plan.prices?.find((p) => p.interval === "MONTH" && p.isApproved);
  const approvedAnnual = plan.prices?.find((p) => p.interval === "YEAR" && p.isApproved);
  const draftMonthly = plan.prices?.find((p) => p.interval === "MONTH" && !p.isApproved);
  const draftAnnual = plan.prices?.find((p) => p.interval === "YEAR" && !p.isApproved);

  const priceColumns = [
    { title: "Interval", dataIndex: "interval", key: "interval" },
    {
      title: "Approved Version",
      key: "approved",
      render: (_, row) => (row.approved ? (
        <span>
          <Text strong>{formatPrice(row.approved)}</Text>
          <Tag color="green" style={{ marginLeft: 8 }}>v{row.approved.version}</Tag>
          {row.approved.razorpayPlanId ? (
            <Tag color="blue" style={{ marginLeft: 4 }}>Linked: {row.approved.razorpayPlanId}</Tag>
          ) : (
            <Tag color="default" style={{ marginLeft: 4 }}>Unlinked</Tag>
          )}
        </span>
      ) : <Text type="secondary">None</Text>),
    },
    {
      title: "Draft / In-Review Version",
      key: "draft",
      render: (_, row) => (row.draft ? (
        <span>
          <Text strong>{formatPrice(row.draft)}</Text>
          <Tag color="gold" style={{ marginLeft: 8 }}>v{row.draft.version} Pending</Tag>
          {row.draft.razorpayPlanId ? (
            <Tag color="blue" style={{ marginLeft: 4 }}>Linked</Tag>
          ) : (
            <Tag color="default" style={{ marginLeft: 4 }}>Unlinked</Tag>
          )}
        </span>
      ) : <Text type="secondary">No active draft</Text>),
    },
  ];

  const priceData = [
    { key: "MONTH", interval: "Monthly (MONTH)", approved: approvedMonthly, draft: draftMonthly },
    { key: "YEAR", interval: "Annual (YEAR)", approved: approvedAnnual, draft: draftAnnual },
  ];

  const featureColumns = [
    { title: "Feature / Capability", dataIndex: "label", key: "label" },
    { title: "Category", dataIndex: "group", key: "group" },
    {
      title: "Status in Plan",
      key: "status",
      render: (_, row) => (plan[row.key] ? (
        <Tag icon={<CheckCircleFilled />} color="success">Included</Tag>
      ) : (
        <Tag icon={<CloseCircleFilled />} color="default">Not included</Tag>
      )),
    },
  ];

  return (
    <Modal
      title={`Plan Audit & Version Comparison — ${plan.name} (${plan.code})`}
      open={open}
      onCancel={onClose}
      footer={null}
      width={780}
      destroyOnClose
    >
      <Paragraph type="secondary">
        Inspect published state, limits, approved commercial prices versus unapproved drafts, and feature flags.
      </Paragraph>

      <Divider orientation="left">Commercial Pricing & Draft Versions</Divider>
      <Table
        size="small"
        columns={priceColumns}
        dataSource={priceData}
        pagination={false}
        bordered
      />

      <Divider orientation="left" style={{ marginTop: 24 }}>Plan Limits & Audiences</Divider>
      <Descriptions size="small" bordered column={2}>
        <Descriptions.Item label="Publication Status">
          <Tag color={plan.publicationStatus === "PUBLIC" ? "green" : plan.publicationStatus === "ARCHIVED" ? "red" : "gold"}>
            {plan.publicationStatus ?? (plan.isActive ? "PUBLIC" : "HIDDEN")}
          </Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Target Audience">
          <Tag color="cyan">{plan.targetAudience ?? "Buyer"}</Tag>
        </Descriptions.Item>
        <Descriptions.Item label="Subscribers (Organizations)">
          <Text strong>{plan.subscribersCount ?? 0}</Text> active
        </Descriptions.Item>
        <Descriptions.Item label="Support Tier">
          {formatSupportTier(plan.supportTier)}
        </Descriptions.Item>
        <Descriptions.Item label="Max Vendors">
          {plan.maxVendors != null ? plan.maxVendors.toLocaleString() : "Unlimited"}
        </Descriptions.Item>
        <Descriptions.Item label="Max Super Admins">
          {plan.maxSuperAdmins != null ? plan.maxSuperAdmins.toLocaleString() : "Custom"}
        </Descriptions.Item>
        <Descriptions.Item label="Max Employees">
          {plan.maxEmployees != null ? plan.maxEmployees.toLocaleString() : "Unlimited"}
        </Descriptions.Item>
        <Descriptions.Item label="Secure Storage">
          {formatStorageFromMb(plan.storageMb)}
        </Descriptions.Item>
      </Descriptions>

      <Divider orientation="left" style={{ marginTop: 24 }}>Feature Matrix</Divider>
      <Table
        size="small"
        columns={featureColumns}
        dataSource={PLAN_FEATURE_DEFS}
        rowKey="key"
        pagination={{ pageSize: 7, size: "small" }}
        bordered
      />
    </Modal>
  );
}

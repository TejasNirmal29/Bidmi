import React from "react";
import { Table, Typography, Tag, Card, Space, Tooltip } from "antd";
import { CheckCircleFilled, CloseCircleOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { formatSupportTier } from "@config/planFeatures";

const { Title, Text } = Typography;

function formatTier(plan) {
  const tier = plan?.procurement?.tier;
  if (!tier) return "—";
  return tier.charAt(0).toUpperCase() + tier.slice(1).toLowerCase();
}

function tierTagColor(plan) {
  const tier = plan?.procurement?.tier;
  if (!tier) return "default";
  switch (tier.toUpperCase()) {
    case "SILVER":
      return "default";
    case "GOLD":
      return "gold";
    case "PLATINUM":
      return "cyan";
    case "DIAMOND":
      return "purple";
    default:
      return "blue";
  }
}

function formatProcurementRequests(plan) {
  if (plan?.procurement?.enabled !== true) return "Not included";
  const count = plan?.procurement?.monthlyRequestLimit;
  if (count == null) return "Unlimited";
  return `${count} / month`;
}

function formatOfferTiers(plan) {
  if (plan?.procurement?.enabled !== true) return "Not included";
  const tiers = plan?.procurement?.offerTiers;
  if (Array.isArray(tiers) && tiers.length > 0) {
    return tiers.join(", ");
  }
  if (plan?.features?.offerTiers) {
    return String(plan.features.offerTiers);
  }
  return "—";
}

function formatMonthlyBids(plan) {
  const lim = plan?.limits?.monthlyBidLimit;
  if (lim == null) return "Unlimited";
  return `${lim} / month`;
}

function formatVendors(plan) {
  const lim = plan?.limits?.maxVendors;
  if (lim == null) return "Unlimited";
  return `Up to ${lim}`;
}

function formatAdmins(plan) {
  const lim = plan?.limits?.maxSuperAdmins;
  if (lim == null) return "Unlimited";
  return `${lim} Admin${lim > 1 ? "s" : ""}`;
}

function formatEmployees(plan) {
  const lim = plan?.limits?.maxEmployees;
  if (lim == null) return "Unlimited";
  return `Up to ${lim}`;
}

function formatStorage(plan) {
  const mb = plan?.limits?.storageMb;
  if (mb == null) return "Unlimited";
  if (mb >= 1024) return `${(mb / 1024).toFixed(0)} GB`;
  return `${mb} MB`;
}

function getFeature(plan, key) {
  if (plan?.features && key in plan.features) {
    return plan.features[key];
  }
  return null;
}

export function PlanComparisonTable({ plans = [] }) {
  const basicPlan = plans?.find((p) => p.code === "BASIC");
  const businessPlan = plans?.find((p) => p.code === "BUSINESS");
  const enterprisePlan = plans?.find((p) => p.code === "ENTERPRISE");

  const columns = [
    {
      title: "Feature / Capability",
      dataIndex: "feature",
      key: "feature",
      width: "34%",
      render: (text, record) => (
        <Space>
          <Text strong={record.isCategory} style={record.isCategory ? { color: "#1677ff", fontSize: 13, textTransform: "uppercase", letterSpacing: "0.5px" } : { fontSize: 13 }}>
            {text}
          </Text>
          {record.tooltip && (
            <Tooltip title={record.tooltip}>
              <InfoCircleOutlined style={{ color: "#8c8c8c", fontSize: 12, cursor: "pointer" }} />
            </Tooltip>
          )}
        </Space>
      ),
    },
    {
      title: (
        <div style={{ textAlign: "center" }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>{basicPlan?.name ?? "Basic"}</div>
          <Text type="secondary" style={{ fontSize: 11 }}>Essential RFQs</Text>
        </div>
      ),
      dataIndex: "basic",
      key: "basic",
      align: "center",
      width: "22%",
      render: (value, record) => renderValue(value, record),
    },
    {
      title: (
        <div style={{ textAlign: "center" }}>
          <div style={{ fontWeight: 600, fontSize: 14, color: "#1677ff" }}>{businessPlan?.name ?? "Business"}</div>
          <Tag color="blue" style={{ fontSize: 10, margin: 0, padding: "0 4px" }}>POPULAR</Tag>
        </div>
      ),
      dataIndex: "business",
      key: "business",
      align: "center",
      width: "22%",
      render: (value, record) => renderValue(value, record),
    },
    {
      title: (
        <div style={{ textAlign: "center" }}>
          <div style={{ fontWeight: 600, fontSize: 14, color: "#722ed1" }}>{enterprisePlan?.name ?? "Enterprise"}</div>
          <Text type="secondary" style={{ fontSize: 11 }}>Scale & Compliance</Text>
        </div>
      ),
      dataIndex: "enterprise",
      key: "enterprise",
      align: "center",
      width: "22%",
      render: (value, record) => renderValue(value, record),
    },
  ];

  function renderValue(val, record) {
    if (record.isCategory) return null;
    if (val == null) return <Text type="secondary" style={{ fontSize: 12 }}>Not configured</Text>;
    if (typeof val === "boolean") {
      return val ? (
        <CheckCircleFilled style={{ color: "#52c41a", fontSize: 16 }} />
      ) : (
        <CloseCircleOutlined style={{ color: "#d9d9d9", fontSize: 15 }} />
      );
    }
    return <Text style={{ fontSize: 13, fontWeight: 500 }}>{val}</Text>;
  }

  const data = [
    // Category 1: Procurement & Sourcing
    { key: "cat-procurement", isCategory: true, feature: "Procurement & Sourcing", basic: "", business: "", enterprise: "" },
    {
      key: "iravya-requests",
      feature: "Monthly Iravya Procurement requests",
      tooltip: "This quota applies to Iravya Procurement service requests. Core RFQs are controlled by the RFQ feature and do not have a monthly quota in the plan schema.",
      basic: formatProcurementRequests(basicPlan),
      business: formatProcurementRequests(businessPlan),
      enterprise: formatProcurementRequests(enterprisePlan),
    },
    {
      key: "tier",
      feature: "Procurement Tier",
      tooltip: "Platform procurement status badge and priority indexing for suppliers.",
      basic: <Tag color={tierTagColor(basicPlan)}>{formatTier(basicPlan)}</Tag>,
      business: <Tag color={tierTagColor(businessPlan)}>{formatTier(businessPlan)}</Tag>,
      enterprise: <Tag color={tierTagColor(enterprisePlan)}>{formatTier(enterprisePlan)}</Tag>,
    },
    {
      key: "offers",
      feature: "Offer Tier Visibility",
      tooltip: "Levels of vendor bid rankings visible in comparative analysis.",
      basic: formatOfferTiers(basicPlan),
      business: formatOfferTiers(businessPlan),
      enterprise: formatOfferTiers(enterprisePlan),
    },
    {
      key: "rfq",
      feature: "RFQs",
      basic: getFeature(basicPlan, "featureRfq"),
      business: getFeature(businessPlan, "featureRfq"),
      enterprise: getFeature(enterprisePlan, "featureRfq"),
    },
    {
      key: "bid-submission",
      feature: "Bid submission",
      basic: getFeature(basicPlan, "featureBidSubmission"),
      business: getFeature(businessPlan, "featureBidSubmission"),
      enterprise: getFeature(enterprisePlan, "featureBidSubmission"),
    },
    {
      key: "negotiations",
      feature: "Negotiations",
      basic: getFeature(basicPlan, "featureNegotiations"),
      business: getFeature(businessPlan, "featureNegotiations"),
      enterprise: getFeature(enterprisePlan, "featureNegotiations"),
    },
    {
      key: "budget",
      feature: "Budget management",
      basic: getFeature(basicPlan, "featureBudget"),
      business: getFeature(businessPlan, "featureBudget"),
      enterprise: getFeature(enterprisePlan, "featureBudget"),
    },
    {
      key: "purchase-orders",
      feature: "Purchase orders",
      basic: getFeature(basicPlan, "featurePurchaseOrders"),
      business: getFeature(businessPlan, "featurePurchaseOrders"),
      enterprise: getFeature(enterprisePlan, "featurePurchaseOrders"),
    },
    {
      key: "approval-workflow",
      feature: "Approval workflow",
      basic: getFeature(basicPlan, "featureApprovalWorkflow"),
      business: getFeature(businessPlan, "featureApprovalWorkflow"),
      enterprise: getFeature(enterprisePlan, "featureApprovalWorkflow"),
    },
    {
      key: "vendor-portal",
      feature: "Vendor portal",
      basic: getFeature(basicPlan, "featureVendorPortal"),
      business: getFeature(businessPlan, "featureVendorPortal"),
      enterprise: getFeature(enterprisePlan, "featureVendorPortal"),
    },

    // Category 2: Team & Organization
    { key: "cat-team", isCategory: true, feature: "Team & Organization", basic: "", business: "", enterprise: "" },
    {
      key: "admins",
      feature: "Organization Admins",
      tooltip: "Number of full administrative user accounts with procurement authorization.",
      basic: formatAdmins(basicPlan),
      business: formatAdmins(businessPlan),
      enterprise: formatAdmins(enterprisePlan),
    },
    {
      key: "employees",
      feature: "Team Members / Buyers",
      tooltip: "Team member seats with requisition and approval roles.",
      basic: formatEmployees(basicPlan),
      business: formatEmployees(businessPlan),
      enterprise: formatEmployees(enterprisePlan),
    },

    // Category 3: Storage & Compliance
    { key: "cat-data", isCategory: true, feature: "Storage & Compliance", basic: "", business: "", enterprise: "" },
    {
      key: "storage",
      feature: "Encrypted Document Storage",
      tooltip: "Secure AWS S3/cloud storage for specifications, drawings, and invoice PDFs.",
      basic: formatStorage(basicPlan),
      business: formatStorage(businessPlan),
      enterprise: formatStorage(enterprisePlan),
    },
    {
      key: "audit",
      feature: "Audit Trail & Activity Log",
      tooltip: "Tamper-evident system activity and commercial compliance event history.",
      basic: getFeature(basicPlan, "featureAuditLogs"),
      business: getFeature(businessPlan, "featureAuditLogs"),
      enterprise: getFeature(enterprisePlan, "featureAuditLogs"),
    },

    // Category 4: Support & Integrations
    { key: "cat-support", isCategory: true, feature: "Support & Integrations", basic: "", business: "", enterprise: "" },
    {
      key: "sla",
      feature: "Support SLA",
      tooltip: "Guaranteed target response time for commercial and technical support requests.",
      basic: basicPlan?.supportTier ? formatSupportTier(basicPlan.supportTier) : null,
      business: businessPlan?.supportTier ? formatSupportTier(businessPlan.supportTier) : null,
      enterprise: enterprisePlan?.supportTier ? formatSupportTier(enterprisePlan.supportTier) : null,
    },
    {
      key: "exports",
      feature: "Excel & PDF Analytics Reports",
      tooltip: "Detailed cost breakdown, supplier response rates, and purchase order exports.",
      basic: getFeature(basicPlan, "featureAdvancedAnalytics"),
      business: getFeature(businessPlan, "featureAdvancedAnalytics"),
      enterprise: getFeature(enterprisePlan, "featureAdvancedAnalytics"),
    },
    {
      key: "reminders",
      feature: "RFQ closing reminders",
      basic: getFeature(basicPlan, "featureReminders"),
      business: getFeature(businessPlan, "featureReminders"),
      enterprise: getFeature(enterprisePlan, "featureReminders"),
    },
    {
      key: "mfa",
      feature: "Multi-factor authentication",
      basic: getFeature(basicPlan, "featureMfa"),
      business: getFeature(businessPlan, "featureMfa"),
      enterprise: getFeature(enterprisePlan, "featureMfa"),
    },
    {
      key: "white-label",
      feature: "White label branding",
      basic: getFeature(basicPlan, "featureWhiteLabel"),
      business: getFeature(businessPlan, "featureWhiteLabel"),
      enterprise: getFeature(enterprisePlan, "featureWhiteLabel"),
    },
  ];

  return (
    <Card
      title={
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <Title level={4} style={{ margin: 0 }}>Plan Feature Comparison</Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Detailed capabilities, resource quotas, and commercial terms across all BID MI tiers
            </Text>
          </div>
        </div>
      }
      style={{ borderRadius: 12, marginTop: 24, boxShadow: "0 1px 3px rgba(0,0,0,0.06)" }}
      bodyStyle={{ padding: 0 }}
    >
      <Table
        columns={columns}
        dataSource={data}
        pagination={false}
        size="middle"
        rowClassName={(record) => (record.isCategory ? "bg-gray-50 font-semibold" : "")}
        bordered
      />
    </Card>
  );
}

export default PlanComparisonTable;

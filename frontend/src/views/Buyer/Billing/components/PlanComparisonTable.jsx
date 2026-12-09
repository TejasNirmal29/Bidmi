import React from "react";
import { Table, Typography, Tag, Card, Space, Tooltip } from "antd";
import { CheckCircleFilled, CloseCircleOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { formatCustomerPlanLimit, getCustomerPlanPolicy, isCustomerPlanFeatureIncluded } from "@config/planFeatures";

const { Title, Text } = Typography;

function getFeature(plan, key) {
  return getCustomerPlanPolicy(plan)
    ? isCustomerPlanFeatureIncluded(plan, key)
    : plan?.features && key in plan.features ? plan.features[key] : null;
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
      key: "buyer-rfq-quota",
      feature: "Published Buyer RFQs per month",
      basic: `${formatCustomerPlanLimit(basicPlan, "monthlyBidLimit")} / month`,
      business: `${formatCustomerPlanLimit(businessPlan, "monthlyBidLimit")} / month`,
      enterprise: formatCustomerPlanLimit(enterprisePlan, "monthlyBidLimit"),
    },
    {
      key: "vendors",
      feature: "Vendor management",
      basic: "Unlimited",
      business: "Unlimited",
      enterprise: "Unlimited",
    },
    {
      key: "iravya-procurement",
      feature: "Iravya Procurement",
      basic: "Included · Unlimited",
      business: "Included · Unlimited",
      enterprise: "Included · Unlimited",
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
      basic: `${formatCustomerPlanLimit(basicPlan, "maxSuperAdmins")} Admin`,
      business: `${formatCustomerPlanLimit(businessPlan, "maxSuperAdmins")} Admins`,
      enterprise: formatCustomerPlanLimit(enterprisePlan, "maxSuperAdmins"),
    },
    {
      key: "employees",
      feature: "Team Members / Buyers",
      tooltip: "Team member seats with requisition and approval roles.",
      basic: `Up to ${formatCustomerPlanLimit(basicPlan, "maxEmployees")}`,
      business: `Up to ${formatCustomerPlanLimit(businessPlan, "maxEmployees")}`,
      enterprise: formatCustomerPlanLimit(enterprisePlan, "maxEmployees"),
    },

    // Security and analytics remain platform capabilities. Storage has no plan quota.
    { key: "cat-data", isCategory: true, feature: "Analytics & Security", basic: "", business: "", enterprise: "" },
    {
      key: "audit",
      feature: "Audit Trail & Activity Log",
      tooltip: "Tamper-evident system activity and commercial compliance event history.",
      basic: getFeature(basicPlan, "featureAuditLogs"),
      business: getFeature(businessPlan, "featureAuditLogs"),
      enterprise: getFeature(enterprisePlan, "featureAuditLogs"),
    },

    // Support levels and operational offer tiers are not subscription entitlements.
    { key: "cat-support", isCategory: true, feature: "Branding", basic: "", business: "", enterprise: "" },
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
      feature: "White Label branding",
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
              Compare BID MI plan pricing, usage allowances, and procurement features.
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

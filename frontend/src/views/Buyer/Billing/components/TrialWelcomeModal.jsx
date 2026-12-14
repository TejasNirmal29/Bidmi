import React from "react";
import { Modal, Typography, Button, Space, Tag, Divider, Row, Col, Radio } from "antd";
import {
  CheckCircleFilled,
  CloseCircleOutlined,
  RocketOutlined,
  SafetyCertificateOutlined,
  CalendarOutlined,
} from "@ant-design/icons";
import {
  CUSTOMER_PLAN_FEATURE_DEFS,
  formatCustomerPlanLimit,
  formatStorageFromMb,
  formatSupportTier,
  getCustomerPlanPolicy,
  isCustomerPlanFeatureIncluded,
} from "@config/planFeatures";

const { Title, Text } = Typography;

const BURGUNDY = "#800020";

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function TrialWelcomeModal({
  open,
  trialStartDate,
  trialExpiryDate,
  entitlements,
  plans = [],
  interval = "MONTH",
  onIntervalChange,
  onSelectPlan,
  onGetStarted,
  onViewPlanDetails,
  loading = false,
}) {
  const formatPrice = (amountMinor, currency = "INR") => new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
  return (
    <Modal
      open={open}
      onCancel={onGetStarted}
      footer={null}
      centered
      width={plans.length > 0 ? 1040 : 560}
      closable
      keyboard
      maskClosable
      aria-labelledby="trial-welcome-title"
      styles={{
        content: { borderRadius: 12, padding: 0, overflow: "hidden" },
        body: { maxHeight: "calc(100vh - 180px)", overflowY: "auto" },
      }}
    >
      <div
        style={{
          background: `linear-gradient(135deg, ${BURGUNDY} 0%, #5a0016 100%)`,
          padding: "24px 28px",
          color: "#fff",
        }}
      >
        <Space align="center" size={10} style={{ marginBottom: 8 }}>
          <RocketOutlined style={{ fontSize: 22, color: "#ffd6e0" }} />
          <Tag
            style={{
              background: "rgba(255,255,255,0.16)",
              border: "1px solid rgba(255,255,255,0.3)",
              color: "#fff",
              fontWeight: 600,
              margin: 0,
            }}
          >
            30-Day Free Trial
          </Tag>
        </Space>
        <Title
          id="trial-welcome-title"
          level={3}
          style={{ color: "#fff", margin: "4px 0 4px 0" }}
        >
        Welcome to BID MI!
        </Title>
        <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 15 }}>
        Your 30-day Basic free trial is now active.
        </Text>
      </div>

      <div style={{ padding: "20px 28px 24px 28px" }}>
        <Space wrap size={[8, 8]} style={{ marginBottom: 16 }}>
          <Tag color="green" icon={<SafetyCertificateOutlined />}>
            No payment required
          </Tag>
          <Tag color="green" icon={<SafetyCertificateOutlined />}>
            No credit card required
          </Tag>
        </Space>

        <Row
          gutter={[12, 12]}
          style={{
            background: "#fafafa",
            border: "1px solid #f0f0f0",
            borderRadius: 8,
            padding: "12px 14px",
            marginBottom: 16,
          }}
        >
          <Col xs={24} sm={12}>
            <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
              <CalendarOutlined /> Trial Start Date
            </Text>
            <Text strong>{formatDate(trialStartDate)}</Text>
          </Col>
          <Col xs={24} sm={12}>
            <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
              <CalendarOutlined /> Trial Expiry Date
            </Text>
            <Text strong>{formatDate(trialExpiryDate)}</Text>
          </Col>
        </Row>

        <Text strong style={{ display: "block", marginBottom: 10, fontSize: 14 }}>
          Your trial is non-chargeable. No payment method is required, and no paid subscription or automatic charge starts when it ends.
        </Text>

        {plans.length > 0 ? (
          <div style={{ marginBottom: 16 }}>
            <Space align="center" wrap style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
              <Text strong>Compare plans</Text>
              <Radio.Group
                value={interval}
                onChange={(event) => onIntervalChange?.(event.target.value)}
                buttonStyle="solid"
                aria-label="Upgrade billing interval"
                size="small"
              >
                <Radio.Button value="MONTH">Monthly</Radio.Button>
                <Radio.Button value="YEAR">Annual</Radio.Button>
              </Radio.Group>
            </Space>
            <div style={{ paddingRight: 4 }}>
              <Row gutter={[12, 12]}>
                {plans.map((plan) => {
                  const selectedPrice = plan.prices?.find((price) => price.interval === interval);
                  const isBasic = plan.code === "BASIC";
                  const isBusiness = plan.code === "BUSINESS";
                  const policy = getCustomerPlanPolicy(plan);
                  return (
                    <Col xs={24} md={8} key={plan.code}>
                      <div
                        style={{
                          border: isBasic ? `2px solid ${BURGUNDY}` : "1px solid #e5e7eb",
                          borderRadius: 10,
                          padding: 14,
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          background: isBasic ? "#fdf2f6" : "#ffffff",
                        }}
                      >
                        <div>
                          <Space style={{ marginBottom: 4 }}>
                            <Text strong style={{ fontSize: 15 }}>{plan.name}</Text>
                            {isBasic && <Tag color="magenta">Active Trial</Tag>}
                            {isBusiness && <Tag color="blue">Recommended</Tag>}
                          </Space>
                          {plan.description ? (
                            <Text type="secondary" style={{ display: "block", minHeight: 38, fontSize: 12, marginBottom: 8 }}>
                              {plan.description}
                            </Text>
                          ) : <div style={{ minHeight: 38 }} />}
                          <div style={{ fontSize: 17, fontWeight: 700, color: BURGUNDY, marginBottom: 4 }}>
                            {isBasic ? "Free while trial is active" : selectedPrice
                              ? <>{formatPrice(selectedPrice.amountMinor, selectedPrice.currency)} <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>/ {interval === "MONTH" ? "month" : "year"}</Text></>
                              : plan.contactSales ? "Custom pricing" : "Unavailable"}
                          </div>
                          {isBasic && selectedPrice ? (
                            <Text type="secondary" style={{ display: "block", fontSize: 11, marginBottom: 8 }}>
                              Paid activation is optional: {formatPrice(selectedPrice.amountMinor, selectedPrice.currency)} / {interval === "MONTH" ? "month" : "year"}. No automatic conversion.
                            </Text>
                          ) : <div style={{ minHeight: 20, marginBottom: 4 }} />}

                          <Text strong style={{ display: "block", fontSize: 12, marginBottom: 4 }}>Limits and included services</Text>
                          <ul style={{ margin: "0 0 8px", paddingLeft: 16, fontSize: 11, lineHeight: 1.55, color: "#4b5563" }}>
                            <li>Vendors: {formatCustomerPlanLimit(plan, "maxVendors")}</li>
                            <li>Organization admins: {formatCustomerPlanLimit(plan, "maxSuperAdmins")}</li>
                            <li>Employees: {formatCustomerPlanLimit(plan, "maxEmployees")}</li>
                            <li>Published Buyer RFQs: {formatCustomerPlanLimit(plan, "monthlyBidLimit")} / month</li>
                            <li>Storage: {formatStorageFromMb(policy ? policy.limits.storageMb : plan.limits?.storageMb ?? null)}</li>
                            <li>Iravya Procurement: {isBasic
                              ? entitlements?.unlimitedIravya ? "Included · Unlimited" : "Unavailable during this trial"
                              : policy?.procurement.included ? "Included · Unlimited" : "Not included"}</li>
                            <li>Support: {plan.supportTier ? formatSupportTier(plan.supportTier) : "Not configured"}</li>
                          </ul>

                          <Text strong style={{ display: "block", fontSize: 12, marginBottom: 4 }}>Plan features</Text>
                          <div aria-label={`${plan.name} plan features`}>
                            {CUSTOMER_PLAN_FEATURE_DEFS.map((feature) => {
                              const enabled = isCustomerPlanFeatureIncluded(plan, feature.key);
                              return (
                                <div key={feature.key} style={{ display: "flex", alignItems: "flex-start", gap: 6, fontSize: 11, lineHeight: 1.45, paddingBlock: 2 }}>
                                  {enabled
                                    ? <CheckCircleFilled aria-label="Included" style={{ color: "#389e0d", marginTop: 2 }} />
                                    : <CloseCircleOutlined aria-label="Not included" style={{ color: "#bfbfbf", marginTop: 2 }} />}
                                  <Text type={enabled ? undefined : "secondary"} style={{ fontSize: 11 }}>{feature.label}</Text>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        <Button
                          type={isBasic ? "default" : "primary"}
                          size="small"
                          block
                          loading={loading}
                          disabled={isBasic || (!selectedPrice && !plan.contactSales)}
                          onClick={() => onSelectPlan?.(plan, interval)}
                          style={{
                            marginTop: "auto",
                            ...(isBasic ? {} : { background: BURGUNDY, borderColor: BURGUNDY }),
                          }}
                        >
                          {isBasic ? "Current Basic Trial" : plan.contactSales && !selectedPrice ? "View contact options" : `Upgrade to ${plan.name}`}
                        </Button>
                      </div>
                    </Col>
                  );
                })}
              </Row>
            </div>
          </div>
        ) : entitlements ? (
          <div style={{ marginBottom: 12 }}>
            <Text strong>Included in your verified Basic trial</Text>
            <ul style={{ margin: "8px 0", paddingLeft: 20 }}>
              {entitlements.employees != null ? <li>{entitlements.employees} employees</li> : null}
              {entitlements.superAdmins != null ? <li>{entitlements.superAdmins} organization Super Admin</li> : null}
              {entitlements.monthlyRfqs != null ? <li>{entitlements.monthlyRfqs} published Buyer RFQs per month</li> : null}
              {entitlements.vendorsUnlimited ? <li>Unlimited vendors</li> : null}
              <li>{formatStorageFromMb(entitlements.storageMb ?? null)}</li>
              {entitlements.unlimitedIravya ? <li>Unlimited Iravya Procurement</li> : null}
            </ul>
            {entitlements.commonCapabilities?.length ? <Text type="secondary">Common capabilities: {entitlements.commonCapabilities.join(", ")}.</Text> : null}
          </div>
        ) : null}

        <Divider style={{ margin: "18px 0 14px 0" }} />

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <Text type="secondary" style={{ fontSize: 12 }}>
            Manage your subscription anytime from Billing.
          </Text>
          <Space>
            <Button
              autoFocus
              loading={loading}
              onClick={onGetStarted}
            >
              Continue with Free Basic Trial
            </Button>
            {onViewPlanDetails && (
              <Button
                type="primary"
                loading={loading}
                onClick={onViewPlanDetails}
                style={{
                  background: BURGUNDY,
                  borderColor: BURGUNDY,
                  fontWeight: 600,
                }}
              >
                Upgrade / Activate
              </Button>
            )}
          </Space>
        </div>
      </div>
    </Modal>
  );
}

export default TrialWelcomeModal;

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
  const formatPrice = (amountMinor, currency = "INR") => {
    const hasPaise = Math.round(amountMinor) % 100 !== 0;
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(amountMinor / 100);
  };
  const baseMinor = (price) => {
    if (!price || !Number.isSafeInteger(price.amountMinor)) return null;
    if (price.taxInclusive && price.taxRateBasisPoints) {
      return Math.round((price.amountMinor * 10000) / (10000 + price.taxRateBasisPoints));
    }
    return price.amountMinor;
  };
  return (
    <Modal
      open={open}
      onCancel={onGetStarted}
      footer={null}
      width="100vw"
      style={{ top: 0, maxWidth: "100vw", margin: 0, paddingBottom: 0 }}
      closable
      keyboard
      maskClosable
      aria-labelledby="trial-welcome-title"
      styles={{
        content: {
          height: "100vh",
          borderRadius: 0,
          padding: 0,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        },
        body: {
          flex: 1,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "12px 28px 14px 28px",
        },
      }}
    >
      <div
        style={{
          background: `linear-gradient(135deg, ${BURGUNDY} 0%, #5a0016 100%)`,
          padding: "12px 28px",
          color: "#fff",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div>
          <Space align="center" size={8} style={{ marginBottom: 2 }}>
            <RocketOutlined style={{ fontSize: 18, color: "#ffd6e0" }} />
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
            <Tag color="green" icon={<SafetyCertificateOutlined />} style={{ margin: 0 }}>
              No payment required
            </Tag>
            <Tag color="green" icon={<SafetyCertificateOutlined />} style={{ margin: 0 }}>
              No credit card required
            </Tag>
          </Space>
          <Title
            id="trial-welcome-title"
            level={4}
            style={{ color: "#fff", margin: "2px 0 0 0" }}
          >
            Welcome to BID MI! Your 30-day Basic free trial is active ({formatDate(trialStartDate)} – {formatDate(trialExpiryDate)}).
          </Title>
        </div>
      </div>

      <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between", overflow: "hidden", padding: "12px 28px 14px 28px" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
          <Text type="secondary" style={{ fontSize: 13 }}>
            No automatic charges when your trial ends. Activate a paid plan anytime below (ends trial and starts subscription immediately).
          </Text>
          <Radio.Group
            value={interval}
            onChange={(event) => onIntervalChange?.(event.target.value)}
            buttonStyle="solid"
            aria-label="Upgrade billing interval"
            size="small"
          >
            <Radio.Button value="MONTH">Monthly</Radio.Button>
            <Radio.Button value="YEAR">Annual (5% off)</Radio.Button>
          </Radio.Group>
        </div>

        {plans.length > 0 ? (
          <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ flex: 1, minHeight: 0 }}>
              <Row gutter={[12, 12]} style={{ height: "100%" }}>
                {plans.map((plan) => {
                  const selectedPrice = plan.prices?.find((price) => price.interval === interval);
                  const displayBase = baseMinor(selectedPrice);
                  const isBasic = plan.code === "BASIC";
                  const isBusiness = plan.code === "BUSINESS";
                  const policy = getCustomerPlanPolicy(plan);
                  return (
                    <Col xs={24} md={8} key={plan.code} style={{ height: "100%" }}>
                      <div
                        style={{
                          border: isBasic ? `2px solid ${BURGUNDY}` : "1px solid #e5e7eb",
                          borderRadius: 10,
                          padding: 12,
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          background: isBasic ? "#fdf2f6" : "#ffffff",
                        }}
                      >
                        <div>
                          <Space style={{ marginBottom: 2 }}>
                            <Text strong style={{ fontSize: 15 }}>{plan.name}</Text>
                            {isBasic && <Tag color="magenta">Active Trial</Tag>}
                            {isBusiness && <Tag color="blue">Recommended</Tag>}
                          </Space>
                          {plan.description ? (
                            <Text type="secondary" style={{ display: "block", fontSize: 11.5, marginBottom: 6, lineHeight: 1.35 }}>
                              {plan.description}
                            </Text>
                          ) : null}
                          <div style={{ fontSize: 17, fontWeight: 700, color: BURGUNDY, marginBottom: 2 }}>
                            {displayBase != null
                              ? <>{formatPrice(displayBase, selectedPrice.currency)} <Text type="secondary" style={{ fontSize: 11.5, fontWeight: 400 }}>/ {interval === "MONTH" ? "month" : "year"} + 18% GST</Text></>
                              : isBasic ? "Free while trial is active" : plan.contactSales ? "Custom pricing" : "Unavailable"}
                          </div>
                          {selectedPrice?.taxInclusive && selectedPrice?.amountMinor ? (
                            <Text type="secondary" style={{ display: "block", fontSize: 11, marginBottom: 6 }}>
                              Checkout total incl. 18% GST: {formatPrice(selectedPrice.amountMinor, selectedPrice.currency)}
                            </Text>
                          ) : <div style={{ minHeight: 16, marginBottom: 4 }} />}

                          <Text strong style={{ display: "block", fontSize: 11.5, marginBottom: 2 }}>Limits and included services</Text>
                          <ul style={{ margin: "0 0 6px", paddingLeft: 16, fontSize: 11, lineHeight: 1.4, color: "#4b5563" }}>
                            <li>Vendors: {formatCustomerPlanLimit(plan, "maxVendors")} · Admins: {formatCustomerPlanLimit(plan, "maxSuperAdmins")} · Employees: {formatCustomerPlanLimit(plan, "maxEmployees")}</li>
                            <li>Published Buyer RFQs: {formatCustomerPlanLimit(plan, "monthlyBidLimit")} / month</li>
                            <li>Storage: {formatStorageFromMb(policy ? policy.limits.storageMb : plan.limits?.storageMb ?? null)} · Support: {plan.supportTier ? formatSupportTier(plan.supportTier) : "Not configured"}</li>
                            <li>Iravya Procurement: {isBasic
                              ? entitlements?.unlimitedIravya ? "Included · Unlimited" : "Unavailable during this trial"
                              : policy?.procurement.included ? "Included · Unlimited" : "Not included"}</li>
                          </ul>

                          <Text strong style={{ display: "block", fontSize: 11.5, marginBottom: 2 }}>Plan features</Text>
                          <div aria-label={`${plan.name} plan features`} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 6, rowGap: 2, marginBottom: 8 }}>
                            {CUSTOMER_PLAN_FEATURE_DEFS.map((feature) => {
                              const enabled = isCustomerPlanFeatureIncluded(plan, feature.key);
                              return (
                                <div key={feature.key} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, lineHeight: 1.3 }}>
                                  {enabled
                                    ? <CheckCircleFilled aria-label="Included" style={{ color: "#389e0d", fontSize: 11 }} />
                                    : <CloseCircleOutlined aria-label="Not included" style={{ color: "#bfbfbf", fontSize: 11 }} />}
                                  <Text type={enabled ? undefined : "secondary"} style={{ fontSize: 10.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{feature.label}</Text>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        <Button
                          type="primary"
                          size="small"
                          block
                          loading={loading}
                          disabled={!selectedPrice && !plan.contactSales}
                          onClick={() => onSelectPlan?.(plan, interval)}
                          style={{
                            marginTop: "auto",
                            background: BURGUNDY,
                            borderColor: BURGUNDY,
                            fontWeight: 600,
                          }}
                        >
                          {isBasic
                            ? `Activate Basic ${interval === "MONTH" ? "Monthly" : "Yearly"}`
                            : plan.contactSales && !selectedPrice
                              ? "View contact options"
                              : `Upgrade to ${plan.name}`}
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

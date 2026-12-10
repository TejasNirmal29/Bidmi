import React from "react";
import { Modal, Typography, Button, Space, Tag, Divider, Row, Col } from "antd";
import {
  RocketOutlined,
  SafetyCertificateOutlined,
  CalendarOutlined,
} from "@ant-design/icons";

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
  onGetStarted,
  onViewPlanDetails,
  loading = false,
}) {
  return (
    <Modal
      open={open}
      onCancel={onGetStarted}
      footer={null}
      centered
      width={plans.length > 0 ? 780 : 560}
      closable
      keyboard
      maskClosable
      aria-labelledby="trial-welcome-title"
      styles={{
        content: { borderRadius: 12, padding: 0, overflow: "hidden" },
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
            <Text strong style={{ display: "block", marginBottom: 10 }}>
              Choose a plan anytime or continue with your 30-day Basic trial
            </Text>
            <Row gutter={[12, 12]}>
              {plans.map((plan) => {
                const monthly = plan.prices?.find((p) => p.interval === "MONTH");
                const priceLabel = monthly?.amountMinor
                  ? `₹${(monthly.amountMinor / 100).toLocaleString("en-IN")}/mo`
                  : "Custom";
                const isBasic = plan.code === "BASIC";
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
                        justifyContent: "space-between",
                        background: isBasic ? "#fdf2f6" : "#ffffff",
                      }}
                    >
                      <div>
                        <Space style={{ marginBottom: 4 }}>
                          <Text strong style={{ fontSize: 15 }}>
                            {plan.name}
                          </Text>
                          {isBasic && <Tag color="magenta">Active Trial</Tag>}
                        </Space>
                        <div style={{ fontSize: 18, fontWeight: 700, color: BURGUNDY, marginBottom: 8 }}>
                          {priceLabel}
                        </div>
                        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: "#4b5563" }}>
                          <li>{plan.limits?.maxSuperAdmins ?? "Custom"} Super Admin(s)</li>
                          <li>{plan.limits?.maxEmployees ?? "Custom"} Employees</li>
                          <li>{plan.limits?.monthlyBidLimit ?? "Unlimited"} RFQs/mo</li>
                        </ul>
                      </div>
                      <Button
                        type={isBasic ? "default" : "primary"}
                        size="small"
                        block
                        loading={loading}
                        onClick={onViewPlanDetails}
                        style={{
                          marginTop: 12,
                          ...(isBasic ? {} : { background: BURGUNDY, borderColor: BURGUNDY }),
                        }}
                      >
                        {isBasic ? "Activate Monthly" : `Upgrade to ${plan.name}`}
                      </Button>
                    </div>
                  </Col>
                );
              })}
            </Row>
          </div>
        ) : entitlements ? (
          <div style={{ marginBottom: 12 }}>
            <Text strong>Included in your verified Basic trial</Text>
            <ul style={{ margin: "8px 0", paddingLeft: 20 }}>
              {entitlements.employees != null ? <li>{entitlements.employees} employees</li> : null}
              {entitlements.superAdmins != null ? <li>{entitlements.superAdmins} organization Super Admin</li> : null}
              {entitlements.monthlyRfqs != null ? <li>{entitlements.monthlyRfqs} published Buyer RFQs per month</li> : null}
              {entitlements.vendorsUnlimited ? <li>Unlimited vendors</li> : null}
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
              Skip for now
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

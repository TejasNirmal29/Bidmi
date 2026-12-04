import React from "react";
import { Alert, Typography, Button, Space, Tag } from "antd";
import { ThunderboltOutlined, RocketOutlined } from "@ant-design/icons";

const { Text } = Typography;

export function TrialActiveBanner({
  trialDaysRemaining,
  trialEndsAt,
  onUpgradeClick,
}) {
  const endDateStr = trialEndsAt
    ? new Date(trialEndsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
    : null;

  return (
    <Alert
      type="info"
      showIcon
      icon={<RocketOutlined style={{ color: "#1677ff" }} />}
      message={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <Space>
              <Text strong style={{ fontSize: 14 }}>Free Trial Active</Text>
              <Tag color="processing">
                {trialDaysRemaining != null ? `${trialDaysRemaining} days remaining` : "Active"}
              </Tag>
            </Space>
            <div style={{ fontSize: 13, marginTop: 2, color: "#595959" }}>
              Your Basic free trial is active until {endDateStr || "the end date shown in Billing"}. No payment is required and it will not automatically convert to a paid plan.
            </div>
          </div>
          {onUpgradeClick && (
            <Button type="primary" size="small" icon={<ThunderboltOutlined />} onClick={onUpgradeClick}>
              View Plans
            </Button>
          )}
        </div>
      }
      style={{
        marginBottom: 16,
        paddingBottom: 24,
        borderRadius: 8,
        border: "1px solid #91caff",
        backgroundColor: "#f5f9ff",
        backgroundImage: "linear-gradient(rgba(22, 119, 255, 0.018) 1px, transparent 1px), linear-gradient(90deg, rgba(22, 119, 255, 0.018) 1px, transparent 1px)",
        backgroundSize: "24px 24px",
      }}
    />
  );
}

export default TrialActiveBanner;

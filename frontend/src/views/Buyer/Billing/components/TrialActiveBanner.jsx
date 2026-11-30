import React from "react";
import { Alert, Typography, Button, Space, Tag } from "antd";
import { ThunderboltOutlined, RocketOutlined } from "@ant-design/icons";

const { Text } = Typography;

export function TrialActiveBanner({
  trialDaysRemaining,
  trialEndsAt,
  trialDurationDays = 30,
  onUpgradeClick,
}) {
  const endDateStr = trialEndsAt
    ? new Date(trialEndsAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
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
              Your {trialDurationDays}-day free trial gives you full access to Basic procurement features until {endDateStr || "the end of your trial"}.
              No automatic charge will occur. Paid plan changes are available after the trial ends.
            </div>
          </div>
          {onUpgradeClick && (
            <Button type="primary" size="small" icon={<ThunderboltOutlined />} onClick={onUpgradeClick}>
              View paid plans
            </Button>
          )}
        </div>
      }
      style={{ marginBottom: 16, borderRadius: 8, border: "1px solid #91caff", background: "#e6f4ff" }}
    />
  );
}

export default TrialActiveBanner;

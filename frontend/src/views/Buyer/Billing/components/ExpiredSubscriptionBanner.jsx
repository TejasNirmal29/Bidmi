import React from "react";
import { Alert, Typography, Button, Space } from "antd";
import { WarningOutlined, ReloadOutlined } from "@ant-design/icons";

const { Text } = Typography;

export function ExpiredSubscriptionBanner({
  planName,
  onRenewClick,
}) {
  return (
    <Alert
      type="warning"
      showIcon
      icon={<WarningOutlined style={{ color: "#faad14" }} />}
      message={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <Text strong style={{ fontSize: 14 }}>Subscription Expired</Text>
            <div style={{ fontSize: 13, marginTop: 2, color: "#595959" }}>
              Your {planName || "previous"} subscription has ended its billing term. Advanced procurement capabilities are paused.
              Select an eligible plan below to renew your access immediately.
            </div>
          </div>
          {onRenewClick && (
            <Button type="primary" size="small" icon={<ReloadOutlined />} onClick={onRenewClick}>
              Renew Access
            </Button>
          )}
        </div>
      }
      style={{ marginBottom: 16, borderRadius: 8, border: "1px solid #ffe58f", background: "#fffbe6" }}
    />
  );
}

export default ExpiredSubscriptionBanner;

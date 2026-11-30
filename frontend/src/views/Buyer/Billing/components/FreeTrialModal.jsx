import React from "react";
import { Modal, Typography, Space, Alert, List, Button } from "antd";
import { CheckCircleFilled, SafetyCertificateOutlined } from "@ant-design/icons";
import { useStartBillingTrialMutation } from "@/redux/api/billingApi";

const { Text, Title, Paragraph } = Typography;

export function FreeTrialModal({
  open,
  onClose,
  plan,
  interval = "MONTH",
  onSuccess,
  notify,
}) {
  const [startTrial, { isLoading }] = useStartBillingTrialMutation();

  if (!open || !plan) return null;

  const trialDays = plan.trialDurationDays || 30;

  const handleStartTrial = async () => {
    try {
      const idempotencyKey = `trial-enroll-${plan.code}-${Date.now()}`;
      await startTrial({
        planCode: plan.code,
        interval,
        idempotencyKey,
      }).unwrap();

      if (notify) {
        notify("success", "Free Trial Activated!", `Your ${trialDays}-day free trial for ${plan.name} has been activated. Enjoy exploring BID MI!`);
      }
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      const msg = err?.data?.message || err?.message || "Failed to start free trial.";
      if (notify) {
        notify("error", "Trial Enrollment Error", msg);
      }
    }
  };

  const trialFeatures = [
    `Full access to ${plan.name} plan capabilities for ${trialDays} days`,
    "Up to 15 RFQs and procurement workflow access",
    "Silver procurement status badge for supplier discovery",
    "Encrypted document storage and compliance audit trail",
    "No credit card or upfront payment authorization required",
    "No automatic charges when the trial ends — access simply pauses until you choose to subscribe",
  ];

  return (
    <Modal
      title={
        <Space>
          <SafetyCertificateOutlined style={{ color: "#52c41a", fontSize: 20 }} />
          <span>Start Your {trialDays}-Day Free Trial</span>
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={isLoading}>
          Maybe Later
        </Button>,
        <Button
          key="start"
          type="primary"
          loading={isLoading}
          onClick={handleStartTrial}
          style={{ background: "#52c41a", borderColor: "#52c41a" }}
        >
          Activate Free Trial Now
        </Button>,
      ]}
      width={520}
      destroyOnClose
    >
      <div style={{ marginTop: 12 }}>
        <Paragraph type="secondary" style={{ fontSize: 14 }}>
          Experience the full power of BID MI risk-free. Explore reverse auctions, vendor bids, and automated RFQ management with zero commitment.
        </Paragraph>

        <div style={{ background: "#f6ffed", border: "1px solid #b7eb8f", borderRadius: 8, padding: 16, marginBottom: 16 }}>
          <Text strong style={{ color: "#389e0d", fontSize: 15, display: "block", marginBottom: 8 }}>
            Included in Your Free Trial:
          </Text>
          <List
            size="small"
            dataSource={trialFeatures}
            renderItem={(item) => (
              <List.Item style={{ padding: "4px 0", border: "none" }}>
                <Space align="start">
                  <CheckCircleFilled style={{ color: "#52c41a", marginTop: 3 }} />
                  <Text style={{ fontSize: 13 }}>{item}</Text>
                </Space>
              </List.Item>
            )}
          />
        </div>

        <Alert
          type="info"
          showIcon
          message="Zero Risk & No Auto-Renew"
          description="We do not ask for payment details. When your trial concludes, your account transitions to read-only until you decide to purchase a paid subscription."
        />
      </div>
    </Modal>
  );
}

export default FreeTrialModal;

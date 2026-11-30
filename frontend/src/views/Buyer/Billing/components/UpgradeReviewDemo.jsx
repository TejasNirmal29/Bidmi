import React from "react";
import { Alert, Descriptions, Drawer, Space, Tag, Typography } from "antd";
import { getSyntheticUpgradeReview } from "./upgradeReviewDemoData.mjs";

const { Text, Title, Paragraph } = Typography;

function formatCurrency(minor) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(minor / 100);
}

/** Static synthetic illustration only. This component has no API or payment actions. */
export function UpgradeReviewDemo({ open, onClose, currentPlan, destinationPlan, interval }) {
  const source = String(currentPlan?.code || "").toUpperCase();
  const destination = String(destinationPlan?.code || "").toUpperCase();
  const cadence = interval === "YEAR" ? "YEAR" : "MONTH";
  const review = getSyntheticUpgradeReview(source, destination, cadence);

  return (
    <Drawer
      title={<Space><span>Upgrade review example</span><Tag color="gold">DEMONSTRATION ONLY</Tag></Space>}
      open={open}
      onClose={onClose}
      width={Math.min(560, typeof window === "undefined" ? 560 : window.innerWidth)}
      data-testid="upgrade-review-demo"
    >
      <Alert
        type="warning"
        showIcon
        message="Synthetic example — not a quote"
        description="These figures are demonstration data only. They are not based on your subscription, payment, invoice, tax profile, or Razorpay state. No payment or subscription action is available here."
      />
      {review ? (
        <>
          <Title level={5} style={{ marginTop: 24 }}>Illustrative same-interval upgrade</Title>
          <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label="Current plan">{currentPlan?.name || source} · {cadence === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
            <Descriptions.Item label="Destination plan">{destinationPlan?.name || destination} · {cadence === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
            <Descriptions.Item label="Remaining billing period">{review.remainingPeriodPercent}% (synthetic fixture)</Descriptions.Item>
            <Descriptions.Item label="Proposed unused credit">{formatCurrency(review.unusedSourceMinor)} (illustration only)</Descriptions.Item>
            <Descriptions.Item label="Proposed prorated destination cost">{formatCurrency(review.destinationRemainderMinor)} (illustration only)</Descriptions.Item>
            <Descriptions.Item label="Proposed amount payable"><Text strong>{formatCurrency(review.proposedPayableMinor)}</Text> · before unresolved tax treatment</Descriptions.Item>
            <Descriptions.Item label="GST / tax">Not calculated. Finance/Tax policy is pending.</Descriptions.Item>
            <Descriptions.Item label="Next renewal">Not determined. Provider period/anniversary behavior is unverified.</Descriptions.Item>
            <Descriptions.Item label="Payment authorization">Any real additional payment or mandate change would require explicit Buyer consent; provider flow is not enabled.</Descriptions.Item>
          </Descriptions>
          <Paragraph type="secondary" style={{ marginTop: 16 }}>
            Example assumes exactly half of a synthetic provider period remains. Actual treatment depends on approved financial rules and provider-confirmed period data.
          </Paragraph>
        </>
      ) : (
        <Alert style={{ marginTop: 16 }} type="info" message="No eligible synthetic upgrade example for this selection" />
      )}
    </Drawer>
  );
}

export default UpgradeReviewDemo;

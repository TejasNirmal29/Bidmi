import React from "react";
import { Steps, Typography } from "antd";
import { BID_FLOW_STEPS, bidFlowStepIndex } from "@utils/rfq/lifecycle";

const { Text } = Typography;

export default function RfqLifecycleSteps({ status }) {
  const current = bidFlowStepIndex(status);

  if (status === "CANCELLED") {
    return (
      <Text type="danger">This RFQ was cancelled — lifecycle ended.</Text>
    );
  }

  return (
    <Steps
      size="small"
      current={Math.max(current, 0)}
      status={status === "COMPLETED" ? "finish" : "process"}
      items={BID_FLOW_STEPS.map((step) => ({
        title: step.title,
        description: step.description,
      }))}
      style={{ marginBottom: 8 }}
    />
  );
}

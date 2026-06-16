import React from "react";
import { Steps, Typography } from "antd";

const { Text } = Typography;

const LIFECYCLE_STEPS = [
  { key: "DRAFT", title: "Draft", description: "Create & configure RFQ" },
  { key: "PUBLISHED", title: "Published", description: "Notify invited vendors" },
  { key: "OPEN", title: "Open", description: "Quotes & clarifications" },
  { key: "CLOSED", title: "Closed", description: "Bidding closed, quotes unsealed" },
  {
    key: "EVALUATION",
    title: "Evaluation",
    description: "Rank, negotiate, decide",
  },
  { key: "AWARDED", title: "Awarded", description: "PO & documents" },
];

function statusToStepIndex(status) {
  if (!status || status === "CANCELLED") return -1;
  const idx = LIFECYCLE_STEPS.findIndex((step) => step.key === status);
  if (idx >= 0) return idx;
  return 0;
}

export default function RfqLifecycleSteps({ status }) {
  const current = statusToStepIndex(status);

  if (status === "CANCELLED") {
    return (
      <Text type="danger">
        This RFQ was cancelled — lifecycle ended.
      </Text>
    );
  }

  return (
    <Steps
      size="small"
      current={current}
      items={LIFECYCLE_STEPS.map((step) => ({
        title: step.title,
        description: step.description,
      }))}
      style={{ marginBottom: 8 }}
    />
  );
}

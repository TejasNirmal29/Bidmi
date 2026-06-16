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
  {
    key: "AWARD_RECOMMENDATION",
    title: "Award Rec.",
    description: "Rankings approved",
  },
  { key: "AWARDED", title: "Awarded", description: "Winner selected" },
  { key: "CONTRACTING", title: "Contracting", description: "PO generated & issued" },
  { key: "COMPLETED", title: "Completed", description: "Procurement closed" },
];

/** Map any RFQ status to the nearest lifecycle step index. */
function statusToStepIndex(status) {
  if (!status || status === "CANCELLED") return -1;

  const direct = LIFECYCLE_STEPS.findIndex((step) => step.key === status);
  if (direct >= 0) return direct;

  const aliases = {
    CLARIFICATION: "OPEN",
    NEGOTIATION: "EVALUATION",
    FINAL_EVALUATION: "EVALUATION",
    RE_EVALUATION: "EVALUATION",
  };

  const mapped = aliases[status];
  if (mapped) {
    return LIFECYCLE_STEPS.findIndex((step) => step.key === mapped);
  }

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

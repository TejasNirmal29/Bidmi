import React from "react";
import { Flex, Spin, Typography } from "antd";

/**
 * Dedicated loading UI — prefer this over EmptyState for in-flight fetches.
 */
export default function LoadingState({
  tip = "Loading...",
  minHeight = 200,
}) {
  return (
    <Flex
      align="center"
      justify="center"
      vertical
      gap={12}
      style={{ minHeight, width: "100%", padding: 24 }}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <Spin size="large" />
      <Typography.Text type="secondary">{tip}</Typography.Text>
    </Flex>
  );
}

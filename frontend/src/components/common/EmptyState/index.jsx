import React from "react";
import { Empty, Button, Flex } from "antd";

export default function EmptyState({
  description = "No data found",
  actionLabel,
  actionIcon,
  onAction,
}) {
  return (
    <Flex align="center" justify="center" style={{ padding: "48px 16px" }}>
      <Empty description={description}>
        {actionLabel && onAction && (
          <Button type="primary" icon={actionIcon} onClick={onAction}>
            {actionLabel}
          </Button>
        )}
      </Empty>
    </Flex>
  );
}

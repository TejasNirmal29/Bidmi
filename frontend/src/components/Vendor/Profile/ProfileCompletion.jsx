import React from "react";
import { Alert, Card, List, Typography } from "antd";

const { Text } = Typography;

export default function ProfileCompletion({ profileCompletion }) {
  if (!profileCompletion) return null;

  const { percentage, missing = [], recommendedMissing = [] } =
    profileCompletion;

  return (
    <Card
      title="Profile completion"
      style={{ borderRadius: 12, marginBottom: 24 }}
      extra={<Text strong>{percentage}% complete</Text>}
    >
      {missing.length > 0 ? (
        <>
          <Text type="secondary">Missing to reach a complete profile:</Text>
          <List
            size="small"
            style={{ marginTop: 8 }}
            dataSource={missing.slice(0, 8)}
            renderItem={(item) => <List.Item>{item}</List.Item>}
          />
        </>
      ) : (
        <Alert
          type="success"
          showIcon
          title="Profile complete"
          description="All required profile fields and documents are on file."
        />
      )}
      {recommendedMissing.length > 0 && (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 16 }}
          title="Recommended uploads"
          description={recommendedMissing.join(" · ")}
        />
      )}
    </Card>
  );
}

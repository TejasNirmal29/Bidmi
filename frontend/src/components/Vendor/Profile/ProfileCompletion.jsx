import React from "react";
import { Alert, Card, List, Typography } from "antd";
import { VENDOR_PROFILE_SECTIONS } from "@contracts/vendor";

const { Text } = Typography;

export default function ProfileCompletion({ profileCompletion }) {
  if (!profileCompletion) return null;

  const {
    percentage,
    missing = [],
    missingBySection = [],
    recommendedMissing = [],
  } = profileCompletion;

  const groupedMissing =
    missingBySection.length > 0
      ? missingBySection
      : VENDOR_PROFILE_SECTIONS.map((section) => ({
          sectionKey: section.key,
          sectionLabel: section.label,
          items: missing
            .filter((item) => item.startsWith(`${section.label} — `))
            .map((item) => item.slice(section.label.length + 3)),
        })).filter((section) => section.items.length > 0);

  return (
    <Card
      title="Profile completion"
      style={{ borderRadius: 12, marginBottom: 0 }}
      extra={<Text strong>{percentage}% complete</Text>}
    >
      {groupedMissing.length > 0 ? (
        <>
          <Text type="secondary">Missing to reach a complete profile:</Text>
          {groupedMissing.map((section) => (
            <div key={section.sectionKey} style={{ marginTop: 12 }}>
              <Text strong style={{ fontSize: 12 }}>
                {section.sectionLabel}
              </Text>
              <List
                size="small"
                dataSource={section.items}
                renderItem={(item) => <List.Item>{item}</List.Item>}
              />
            </div>
          ))}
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

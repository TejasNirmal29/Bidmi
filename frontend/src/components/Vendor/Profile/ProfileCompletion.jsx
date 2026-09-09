import React from "react";
import { Alert, Card, Progress, Space, Tag, Typography } from "antd";
import { CheckCircleFilled, WarningFilled } from "@ant-design/icons";
import { VENDOR_PROFILE_SECTIONS } from "@contracts/vendor";

const { Text } = Typography;
const BRAND = "#701a40";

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

  const complete = percentage >= 100 && groupedMissing.length === 0;

  return (
    <Card
      size="small"
      className="vendor-profile-completion-card"
      title="What buyers need"
      extra={
        <Tag color={complete ? "success" : percentage >= 70 ? "gold" : "orange"}>
          {percentage}%
        </Tag>
      }
    >
      <Progress
        percent={percentage}
        showInfo={false}
        strokeColor={complete ? "#52c41a" : BRAND}
        style={{ marginBottom: 12 }}
      />

      {complete ? (
        <Alert
          type="success"
          showIcon
          icon={<CheckCircleFilled />}
          title="Profile looks complete"
          description="Required company details and documents are on file."
        />
      ) : (
        <>
          <Text type="secondary" style={{ display: "block", marginBottom: 8 }}>
            Finish these to improve trust with buyers:
          </Text>
          <Space direction="vertical" size={10} style={{ width: "100%" }}>
            {groupedMissing.map((section) => (
              <div key={section.sectionKey}>
                <a
                  href={`#section-${section.sectionKey}`}
                  className="vendor-profile-completion-link"
                >
                  <WarningFilled style={{ color: "#d97706", marginRight: 6 }} />
                  {section.sectionLabel}
                </a>
                <ul className="vendor-profile-completion-list">
                  {section.items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </Space>
        </>
      )}

      {recommendedMissing.length > 0 ? (
        <Alert
          type="info"
          showIcon
          style={{ marginTop: 12 }}
          title="Optional but useful"
          description={recommendedMissing.join(" · ")}
        />
      ) : null}
    </Card>
  );
}

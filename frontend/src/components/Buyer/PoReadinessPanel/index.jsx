import React, { useMemo } from "react";
import { Button, Card, Flex, Progress, Space, Tag, Typography } from "antd";
import {
  CheckCircleFilled,
  ExclamationCircleFilled,
  InfoCircleOutlined,
} from "@ant-design/icons";
import { Link } from "react-router-dom";
import { BUYER_ROUTES } from "@constants/buyer";
import { formatDate } from "@utils/buyer/format";
import {
  LEGACY_PO_REQUIREMENTS,
  LIVE_PO_REQUIREMENTS,
  poNextStepTitle,
  poWorkflowMessage,
  requirementPreview,
  scrollToPoSection,
} from "@utils/buyer/poCompleteness";

const { Text } = Typography;

function previewLabel(item, preview) {
  if (preview == null || preview === "") return null;
  if (item.key === "expectedDeliveryDate") return formatDate(preview);
  return String(preview);
}

function RequirementRow({ item, complete, preview, vendorId, onFixField }) {
  const detail = complete ? previewLabel(item, preview) : null;

  let action = null;
  if (!complete) {
    if (item.external && vendorId) {
      action = (
        <Link to={BUYER_ROUTES.editVendor(vendorId)}>
          <Button size="small" type="link">
            Edit vendor
          </Button>
        </Link>
      );
    } else if (item.sectionId) {
      action = (
        <Button
          size="small"
          type="link"
          onClick={() => {
            if (item.field && onFixField) onFixField(item.field);
            scrollToPoSection(item.sectionId);
          }}
        >
          Go to section
        </Button>
      );
    }
  }

  return (
    <Flex
      align="flex-start"
      justify="space-between"
      gap={12}
      style={{
        padding: "10px 12px",
        borderRadius: 10,
        background: complete ? "rgba(82, 196, 26, 0.06)" : "rgba(250, 173, 20, 0.06)",
        border: `1px solid ${complete ? "rgba(82, 196, 26, 0.25)" : "rgba(250, 173, 20, 0.25)"}`,
      }}
    >
      <Space align="start" size={10} style={{ flex: 1, minWidth: 0 }}>
        {complete ? (
          <CheckCircleFilled style={{ color: "#52c41a", fontSize: 18, marginTop: 1 }} />
        ) : (
          <ExclamationCircleFilled style={{ color: "#faad14", fontSize: 18, marginTop: 1 }} />
        )}
        <div style={{ minWidth: 0 }}>
          <Flex align="center" gap={8} wrap="wrap">
            <Text strong={!complete} type={complete ? "secondary" : undefined}>
              {item.label}
            </Text>
            {complete ? (
              <Tag color="success" style={{ margin: 0 }}>
                Done
              </Tag>
            ) : null}
          </Flex>
          {complete && detail ? (
            <Text type="secondary" style={{ fontSize: 12, display: "block", marginTop: 2 }}>
              {detail}
            </Text>
          ) : null}
          {!complete && item.hint ? (
            <Text type="secondary" style={{ fontSize: 12, display: "block", marginTop: 2 }}>
              {item.hint}
            </Text>
          ) : null}
        </div>
      </Space>
      {action}
    </Flex>
  );
}

export default function PoReadinessPanel({
  po,
  workflow = {},
  missingKeys = [],
  formValues = null,
  sent = false,
  onFixField,
  extraActions = null,
}) {
  const requirements =
    po?.origin === "LEGACY" ? LEGACY_PO_REQUIREMENTS : LIVE_PO_REQUIREMENTS;
  const missingSet = new Set(missingKeys);
  const completeCount = requirements.filter((item) => !missingSet.has(item.key)).length;
  const progress =
    requirements.length > 0
      ? Math.round((completeCount / requirements.length) * 100)
      : 100;
  const allComplete = missingKeys.length === 0;
  const workflowMessage = poWorkflowMessage({
    status: po?.status,
    approvalRequired: workflow.approvalRequired,
    sent,
  });
  const nextTitle = poNextStepTitle({
    workflow,
    status: po?.status,
    approvalRequired: workflow.approvalRequired,
  });

  const statusLabel = useMemo(() => {
    if (sent) return "Sent to vendor";
    if (po?.status === "PENDING_APPROVAL") return "Awaiting approval";
    if (po?.status === "APPROVED") return "Ready to send";
    return "Draft — not sent";
  }, [po?.status, sent]);

  const values = formValues ?? {};

  if (sent) return null;

  return (
    <Card style={{ borderRadius: 12 }}>
      <Flex justify="space-between" align="flex-start" wrap="wrap" gap={16}>
        <div style={{ flex: 1, minWidth: 240 }}>
          <Space size={8} wrap align="center">
            <Text strong style={{ fontSize: 16 }}>
              {nextTitle ?? "Prepare purchase order"}
            </Text>
            <Text type="secondary">· {statusLabel}</Text>
            {allComplete ? (
              <Tag color="success" icon={<CheckCircleFilled />}>
                All ready
              </Tag>
            ) : null}
          </Space>
          {workflowMessage ? (
            <div style={{ marginTop: 8 }}>
              <Space align="start" size={8}>
                <InfoCircleOutlined style={{ color: "#1677ff", marginTop: 3 }} />
                <Text type="secondary">
                  {allComplete
                    ? "Everything looks good. Save your draft, then submit or send."
                    : workflowMessage}
                </Text>
              </Space>
            </div>
          ) : null}
          <Progress
            percent={progress}
            size="small"
            status={allComplete ? "success" : "active"}
            strokeColor={allComplete ? "#52c41a" : undefined}
            style={{ marginTop: 12, maxWidth: 420 }}
            format={() => `${completeCount}/${requirements.length} ready`}
          />
          <Space direction="vertical" size={8} style={{ width: "100%", marginTop: 12 }}>
            {requirements.map((item) => (
              <RequirementRow
                key={item.key}
                item={item}
                complete={!missingSet.has(item.key)}
                preview={requirementPreview(item, values, po)}
                vendorId={po?.vendorId}
                onFixField={onFixField}
              />
            ))}
          </Space>
        </div>
        {extraActions ? (
          <Space direction="vertical" align="end" size={8}>
            {extraActions}
          </Space>
        ) : null}
      </Flex>
    </Card>
  );
}

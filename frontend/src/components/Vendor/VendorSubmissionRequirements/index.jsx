import React from "react";
import { Alert, List, Space, Tag, Typography } from "antd";
import { CheckCircleOutlined, FileOutlined } from "@ant-design/icons";
import { getVendorSubmissionChecklist } from "@utils/documents";

const { Text } = Typography;

export default function VendorSubmissionRequirements({
  rfq,
  commercialDocs = [],
  compact = false,
  showUploadStatus = false,
}) {
  const { rows, requiredMissing } = getVendorSubmissionChecklist(
    rfq,
    commercialDocs,
  );

  if (!rows.length) {
    return (
      <Alert
        type="info"
        showIcon
        title="No vendor document requirements configured"
        description="Upload your commercial proposal and supporting files with your quotation."
      />
    );
  }

  const requiredCount = rows.filter((row) => row.isRequired).length;

  return (
    <div>
      {!compact && (
        <Alert
          type={requiredMissing.length ? "warning" : "info"}
          showIcon
          style={{ marginBottom: 12, borderRadius: 8 }}
          title="Documents required by the buyer"
          description={
            requiredCount
              ? `You must upload all ${requiredCount} mandatory document type(s) before submitting your quotation.`
              : "The buyer has listed optional document types for this RFQ."
          }
        />
      )}

      <List
        size="small"
        dataSource={rows}
        renderItem={(row) => (
          <List.Item
            style={{
              padding: compact ? "6px 0" : "10px 0",
              borderBottom: "1px solid #f1f5f9",
            }}
          >
            <Space wrap>
              <FileOutlined style={{ color: "#7a003c" }} />
              <Text>{row.documentType}</Text>
              {row.isRequired ? (
                <Tag color="red">Mandatory</Tag>
              ) : (
                <Tag>Optional</Tag>
              )}
              {row.isTechnical ? <Tag color="blue">Technical</Tag> : null}
              {showUploadStatus && row.uploaded ? (
                <Tag color="success" icon={<CheckCircleOutlined />}>
                  Uploaded
                </Tag>
              ) : null}
              {showUploadStatus && row.isRequired && !row.uploaded ? (
                <Tag color="warning">Missing</Tag>
              ) : null}
            </Space>
          </List.Item>
        )}
      />

      {showUploadStatus && requiredMissing.length > 0 && (
        <Text type="danger" style={{ display: "block", marginTop: 8, fontSize: 12 }}>
          Still required: {requiredMissing.join(", ")}
        </Text>
      )}
    </div>
  );
}

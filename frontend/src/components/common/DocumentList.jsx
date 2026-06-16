import React from "react";
import { Alert, Button, Card, Space, Table, Tag, Typography } from "antd";
import {
  DownloadOutlined,
  EyeOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileImageOutlined,
} from "@ant-design/icons";
import EmptyState from "@components/common/EmptyState";
import { formatDateTime } from "@utils/buyer/format";
import {
  fileTypeLabel,
  formatFileSize,
  resolveUploadUrl,
} from "@utils/documents";

const { Text } = Typography;

function FileIcon({ mimeType, displayName }) {
  const mime = String(mimeType ?? "").toLowerCase();
  if (mime.includes("pdf")) return <FilePdfOutlined style={{ color: "#c0392b" }} />;
  if (mime.includes("image")) return <FileImageOutlined style={{ color: "#2563eb" }} />;
  return <FileOutlined style={{ color: "#6b7280" }} />;
}

function DocumentActions({ record }) {
  const href = resolveUploadUrl(record.fileUrl);
  if (!href) return "—";

  return (
    <Space size={4}>
      <Button
        size="small"
        icon={<EyeOutlined />}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
      >
        View
      </Button>
      <Button
        size="small"
        icon={<DownloadOutlined />}
        href={href}
        download={record.displayName}
        target="_blank"
        rel="noopener noreferrer"
      >
        Download
      </Button>
    </Space>
  );
}

const baseColumns = [
  {
    title: "File",
    key: "file",
    render: (_, record) => (
      <Space>
        <FileIcon mimeType={record.mimeType} displayName={record.displayName} />
        <div>
          <div>{record.displayName}</div>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {record.documentType}
          </Text>
        </div>
      </Space>
    ),
  },
  {
    title: "Type",
    key: "type",
    width: 80,
    render: (_, record) => (
      <Tag>{fileTypeLabel(record.mimeType, record.displayName)}</Tag>
    ),
  },
  {
    title: "Size",
    dataIndex: "fileSizeBytes",
    width: 90,
    render: (v) => formatFileSize(v),
  },
  {
    title: "Uploaded",
    dataIndex: "uploadedAt",
    width: 160,
    render: (v) => formatDateTime(v),
  },
  {
    title: "Actions",
    key: "actions",
    width: 180,
    render: (_, record) => <DocumentActions record={record} />,
  },
];

export default function DocumentList({
  sections = [],
  showVendorColumn = false,
  emptyDescription = "No documents uploaded yet",
}) {
  const total = sections.reduce(
    (sum, section) => sum + (section.documents?.length ?? 0),
    0,
  );

  if (!sections.length || (total === 0 && !sections.some((s) => s.sealed))) {
    return <EmptyState description={emptyDescription} />;
  }

  const columns = [...baseColumns];
  if (showVendorColumn) {
    columns.splice(1, 0, {
      title: "Vendor",
      dataIndex: "vendorName",
      width: 160,
      render: (v) => v || "—",
    });
  }

  return (
    <Space orientation="vertical" size={16} style={{ width: "100%" }}>
      {sections.map((section) => (
        <Card
          key={section.key}
          title={section.title}
          style={{ borderRadius: 12 }}
          extra={
            section.sealed ? (
              <Tag color="orange">Sealed</Tag>
            ) : (
              <Text type="secondary">
                {(section.documents?.length ?? section.sealedCount ?? 0) || 0}{" "}
                file(s)
              </Text>
            )
          }
        >
          {section.description && (
            <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
              {section.description}
            </Text>
          )}
          {section.sealed ? (
            <Alert
              type="info"
              showIcon
              title="Documents sealed"
              description={
                section.sealedCount
                  ? `${section.sealedCount} vendor file(s) will be visible after the RFQ is closed.`
                  : "Vendor submission documents are hidden until bidding closes."
              }
            />
          ) : (
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              dataSource={section.documents ?? []}
              locale={{
                emptyText: <EmptyState description="No files in this section" />,
              }}
              columns={columns}
            />
          )}
        </Card>
      ))}
    </Space>
  );
}

import React from "react";
import { Alert, Button, Card, Space, Tag, Typography } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileOutlined,
  FilePdfOutlined,
  FileImageOutlined,
} from "@ant-design/icons";
import EmptyState from "@components/common/EmptyState";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import {
  fileTypeLabel,
  formatFileSize,
  resolveUploadUrl,
} from "@utils/documents";
import AppTable from "@components/common/AppTable";

const { Text } = Typography;

function FileIcon({ mimeType }) {
  const mime = String(mimeType ?? "").toLowerCase();
  if (mime.includes("pdf")) return <FilePdfOutlined style={{ color: "#c0392b" }} />;
  if (mime.includes("image")) return <FileImageOutlined style={{ color: "#2563eb" }} />;
  return <FileOutlined style={{ color: "#6b7280" }} />;
}

function DocumentActions({ record, canDelete, onDelete }) {
  const href = resolveUploadUrl(record.fileUrl);

  const handleDelete = async () => {
    const ok = await confirmDeleteSoft({
      title: "Delete this file?",
      content: `Remove “${record.displayName}”? This cannot be undone.`,
    });
    if (!ok) return;
    await onDelete?.(record);
  };

  return (
    <Space size={4}>
      {href ? (
        <>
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
        </>
      ) : null}
      {canDelete && onDelete ? (
        <Button
          size="small"
          danger
          icon={<DeleteOutlined />}
          onClick={handleDelete}
        >
          Delete
        </Button>
      ) : null}
    </Space>
  );
}

export default function DocumentList({
  sections = [],
  showVendorColumn = false,
  emptyDescription = "No documents uploaded yet",
  /** (record) => boolean — when true, show Delete with one confirmation */
  canDeleteDocument,
  /** async (record) => void */
  onDeleteDocument,
  extraColumns = [],
  /** Skip the outer Card when this list already sits inside another card */
  embedded = false,
}) {
  const total = sections.reduce(
    (sum, section) => sum + (section.documents?.length ?? 0),
    0,
  );

  if (!sections.length || (total === 0 && !sections.some((s) => s.sealed))) {
    return <EmptyState description={emptyDescription} />;
  }

  const columns = [
    {
      title: "File",
      key: "file",
      dataIndex: "displayName",
      render: (_, record) => (
        <Space>
          <FileIcon mimeType={record.mimeType} />
          <div>
            <div>{record.displayName}</div>
            <Text type="secondary">
              {record.documentType}
            </Text>
          </div>
        </Space>
      ),
    },
    ...(showVendorColumn
      ? [
          {
            title: "Vendor",
            dataIndex: "vendorName",
            width: 160,
            render: (v) => v || "—",
          },
        ]
      : []),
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
    ...extraColumns,
    {
      title: "Actions",
      key: "actions",
      width: canDeleteDocument || onDeleteDocument ? 260 : 180,
      render: (_, record) => (
        <DocumentActions
          record={record}
          canDelete={
            typeof canDeleteDocument === "function"
              ? canDeleteDocument(record)
              : Boolean(canDeleteDocument)
          }
          onDelete={onDeleteDocument}
        />
      ),
    },
  ];

  const table = (section) =>
    section.sealed ? (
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
      <AppTable
        rowKey="id"
        size="small"
        pagination={false}
        dataSource={section.documents ?? []}
        locale={{
          emptyText: <EmptyState description="No files in this section" />,
        }}
        columns={columns}
      />
    );

  if (embedded) {
    return (
      <Space orientation="vertical" size={16} style={{ width: "100%" }}>
        {sections.map((section) => (
          <div key={section.key}>
            {section.description ? (
              <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
                {section.description}
              </Text>
            ) : null}
            {table(section)}
          </div>
        ))}
      </Space>
    );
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
          {table(section)}
        </Card>
      ))}
    </Space>
  );
}

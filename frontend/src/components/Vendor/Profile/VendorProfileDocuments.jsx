import React, { useMemo } from "react";
import {
  Button,
  Card,
  List,
  Space,
  Tag,
  Typography,
  Upload,
} from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  FileOutlined,
  InboxOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import useUpload from "@hooks/useUpload";
import { VENDOR_DOCUMENT_TYPES } from "@contracts/vendor";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import { resolveUploadUrl } from "@utils/documents";

const { Dragger } = Upload;
const { Text } = Typography;

const STATUS_COLOR = {
  UPLOADED: "processing",
  VERIFIED: "success",
  EXPIRED: "error",
  REJECTED: "error",
};

export default function VendorProfileDocuments({
  vendorId,
  documents = [],
  onAdd,
  onDelete,
  adding,
  deletingId,
}) {
  const { upload, uploading } = useUpload("vendor");

  const docsByType = useMemo(() => {
    const map = new Map();
    for (const doc of documents) {
      if (!map.has(doc.documentType)) map.set(doc.documentType, doc);
    }
    return map;
  }, [documents]);

  const handleUpload = async (documentType, file) => {
    try {
      const { url } = await upload([file]);
      if (!url) return;
      await onAdd({
        vendorId,
        documentType,
        displayName: file.name,
        fileUrl: url,
        mimeType: file.type,
        fileSizeBytes: file.size,
      });
    } catch {
      // useUpload records the error state
    }
  };

  return (
    <Card
      id="section-documents"
      className="vendor-profile-section"
      title="Vendor Documents"
      style={{ borderRadius: 12 }}
    >
      <Text type="secondary" style={{ display: "block", marginBottom: 16 }}>
        Upload compliance documents. Drag and drop or click to upload each type.
      </Text>

      <List
        className="vendor-profile-doc-row"
        itemLayout="vertical"
        dataSource={VENDOR_DOCUMENT_TYPES}
        renderItem={(docType) => {
          const existing = docsByType.get(docType);
          return (
            <List.Item
              actions={[
                existing ? (
                  <Space key="actions">
                    <Button
                      type="link"
                      icon={<DownloadOutlined />}
                      href={resolveUploadUrl(existing.fileUrl)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Download
                    </Button>
                    <Button
                      type="link"
                      danger
                      icon={<DeleteOutlined />}
                      loading={deletingId === existing.id}
                      onClick={async () => {
                        const ok = await confirmDeleteSoft({
                          title: "Remove this document?",
                          content: `Delete “${existing.displayName}”? This cannot be undone.`,
                        });
                        if (!ok) return;
                        onDelete({ vendorId, id: existing.id });
                      }}
                    >
                      Remove
                    </Button>
                  </Space>
                ) : null,
              ]}
            >
              <List.Item.Meta
                avatar={<FileOutlined style={{ fontSize: 22, color: "#7a003c" }} />}
                title={
                  <Space>
                    {docType}
                    {existing ? (
                      <Tag color={STATUS_COLOR[existing.status] ?? "default"}>
                        {existing.status ?? "UPLOADED"}
                      </Tag>
                    ) : (
                      <Tag>Not uploaded</Tag>
                    )}
                  </Space>
                }
                description={
                  existing ? (
                    <Space orientation="vertical" size={0}>
                      <Text>{existing.displayName}</Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        Uploaded {formatDateTime(existing.uploadedAt)}
                        {existing.expiresAt
                          ? ` · Expires ${formatDateTime(existing.expiresAt)}`
                          : ""}
                      </Text>
                    </Space>
                  ) : (
                    <Dragger
                      multiple={false}
                      showUploadList={false}
                      disabled={uploading || adding}
                      beforeUpload={(file) => {
                        handleUpload(docType, file);
                        return false;
                      }}
                      style={{ marginTop: 8, padding: 12 }}
                    >
                      <p className="ant-upload-drag-icon">
                        <InboxOutlined />
                      </p>
                      <p className="ant-upload-text">
                        Drop file here or click to upload
                      </p>
                    </Dragger>
                  )
                }
              />
              {existing ? (
                <Upload
                  showUploadList={false}
                  beforeUpload={(file) => {
                    handleUpload(docType, file);
                    return false;
                  }}
                >
                  <Button icon={<UploadOutlined />} loading={uploading || adding}>
                    Replace
                  </Button>
                </Upload>
              ) : null}
            </List.Item>
          );
        }}
      />
    </Card>
  );
}

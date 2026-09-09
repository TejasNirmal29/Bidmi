import React, { useMemo } from "react";
import {
  Button,
  Card,
  Col,
  Flex,
  Row,
  Space,
  Tag,
  Typography,
  Upload,
} from "antd";
import {
  CheckCircleFilled,
  DeleteOutlined,
  FileOutlined,
  InboxOutlined,
  UploadOutlined,
} from "@ant-design/icons";
import useUpload from "@hooks/useUpload";
import {
  VENDOR_DOCUMENT_TYPES,
  VENDOR_REQUIRED_DOCUMENTS,
} from "@contracts/vendor";
import { formatDateTime } from "@utils/buyer/format";
import { confirmDeleteSoft } from "@utils/confirmDelete";
import AuthenticatedFileButton from "@components/common/AuthenticatedFileButton";

const { Dragger } = Upload;
const { Text, Title } = Typography;
const BRAND = "#701a40";

const STATUS_COLOR = {
  UPLOADED: "processing",
  VERIFIED: "success",
  EXPIRED: "error",
  REJECTED: "error",
};

function DocumentSlot({
  docType,
  required,
  existing,
  uploading,
  adding,
  deletingId,
  vendorId,
  onUpload,
  onDelete,
}) {
  return (
    <Card
      size="small"
      className={`vendor-profile-doc-card${existing ? " is-uploaded" : ""}${required ? " is-required" : ""}`}
    >
      <Flex justify="space-between" align="flex-start" gap={12} wrap="wrap">
        <Flex gap={10} align="flex-start" style={{ minWidth: 0, flex: 1 }}>
          <div className="vendor-profile-doc-icon">
            {existing ? (
              <CheckCircleFilled style={{ color: "#52c41a" }} />
            ) : (
              <FileOutlined style={{ color: BRAND }} />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <Space wrap size={6}>
              <Text strong>{docType}</Text>
              {required ? <Tag color="orange">Required</Tag> : <Tag>Optional</Tag>}
              {existing ? (
                <Tag color={STATUS_COLOR[existing.status] ?? "default"}>
                  {existing.status ?? "UPLOADED"}
                </Tag>
              ) : null}
            </Space>
            {existing ? (
              <>
                <div>
                  <Text ellipsis style={{ display: "block", maxWidth: 360 }}>
                    {existing.displayName}
                  </Text>
                </div>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Uploaded {formatDateTime(existing.uploadedAt)}
                  {existing.expiresAt
                    ? ` · Expires ${formatDateTime(existing.expiresAt)}`
                    : ""}
                </Text>
              </>
            ) : (
              <Text type="secondary" style={{ fontSize: 12 }}>
                {required
                  ? "Needed for a complete, buyer-ready profile"
                  : "Upload if available"}
              </Text>
            )}
          </div>
        </Flex>

        {existing ? (
          <Space wrap>
            <AuthenticatedFileButton
              type="link"
              fileUrl={existing.fileUrl}
              fileName={existing.displayName}
              download
            >
              Download
            </AuthenticatedFileButton>
            <Upload
              showUploadList={false}
              beforeUpload={(file) => {
                onUpload(docType, file);
                return false;
              }}
            >
              <Button
                size="small"
                icon={<UploadOutlined />}
                loading={uploading || adding}
              >
                Replace
              </Button>
            </Upload>
            <Button
              size="small"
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
        ) : null}
      </Flex>

      {!existing ? (
        <Dragger
          multiple={false}
          showUploadList={false}
          disabled={uploading || adding}
          beforeUpload={(file) => {
            onUpload(docType, file);
            return false;
          }}
          className="vendor-profile-doc-dragger"
        >
          <p className="ant-upload-drag-icon" style={{ marginBottom: 4 }}>
            <InboxOutlined style={{ color: BRAND }} />
          </p>
          <p className="ant-upload-text" style={{ fontSize: 13, margin: 0 }}>
            Drop file or click to upload
          </p>
        </Dragger>
      ) : null}
    </Card>
  );
}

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

  const requiredSet = useMemo(
    () => new Set(VENDOR_REQUIRED_DOCUMENTS),
    [],
  );

  const requiredTypes = VENDOR_DOCUMENT_TYPES.filter((t) => requiredSet.has(t));
  const optionalTypes = VENDOR_DOCUMENT_TYPES.filter((t) => !requiredSet.has(t));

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

  const requiredDone = requiredTypes.filter((t) => docsByType.has(t)).length;

  return (
    <Card
      id="section-documents"
      className="vendor-profile-section"
      title="Documents"
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginBottom: 16 }}>
        <Text type="secondary">
          Upload compliance files buyers expect before awarding work.
        </Text>
        <Tag color={requiredDone === requiredTypes.length ? "success" : "orange"}>
          Required {requiredDone}/{requiredTypes.length}
        </Tag>
      </Flex>

      <Title level={5} style={{ marginTop: 0, marginBottom: 10 }}>
        Required
      </Title>
      <Row gutter={[12, 12]} style={{ marginBottom: 20 }}>
        {requiredTypes.map((docType) => (
          <Col xs={24} lg={12} key={docType}>
            <DocumentSlot
              docType={docType}
              required
              existing={docsByType.get(docType)}
              uploading={uploading}
              adding={adding}
              deletingId={deletingId}
              vendorId={vendorId}
              onUpload={handleUpload}
              onDelete={onDelete}
            />
          </Col>
        ))}
      </Row>

      <Title level={5} style={{ marginTop: 0, marginBottom: 10 }}>
        Optional
      </Title>
      <Row gutter={[12, 12]}>
        {optionalTypes.map((docType) => (
          <Col xs={24} lg={12} key={docType}>
            <DocumentSlot
              docType={docType}
              required={false}
              existing={docsByType.get(docType)}
              uploading={uploading}
              adding={adding}
              deletingId={deletingId}
              vendorId={vendorId}
              onUpload={handleUpload}
              onDelete={onDelete}
            />
          </Col>
        ))}
      </Row>
    </Card>
  );
}

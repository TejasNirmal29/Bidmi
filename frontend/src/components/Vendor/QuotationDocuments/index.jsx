import React, { useMemo } from "react";
import { Divider, Typography } from "antd";
import DocumentUploads, {
  validateDocuments,
} from "@components/common/DocumentUploads";
import { resolveVendorDocumentConfig } from "@utils/documents";
import AuthenticatedFileButton from "@components/common/AuthenticatedFileButton";
import VendorSubmissionRequirements from "@components/Vendor/VendorSubmissionRequirements";

const { Paragraph, Text } = Typography;

const INTRO =
  "Upload technical proposals, commercial proposals, and supporting documents related to your quotation. Supported formats: PDF, DOCX, XLSX, PNG, and JPG (maximum 10 MB per file).";

export default function QuotationDocuments({
  rfq,
  readOnly,
  commercialDocs,
  onCommercialDocsChange,
  onFileRemove,
  onUploadComplete,
  onReplaceComplete,
}) {
  const docConfig = useMemo(
    () => resolveVendorDocumentConfig(rfq),
    [rfq],
  );

  const sections = useMemo(() => {
    if (docConfig.technicalTypes.length > 0 && docConfig.requiredTechnical.length > 0) {
      return [
        {
          key: "technical",
          title: "Technical proposal",
          docTypes: docConfig.technicalTypes,
          requiredDocTypes: docConfig.requiredTechnical,
          allowCustomTypes: false,
        },
        {
          key: "commercial",
          title: "Commercial & supporting documents",
          docTypes: docConfig.commercialTypes,
          requiredDocTypes: docConfig.requiredCommercial,
          allowCustomTypes: true,
        },
      ];
    }
    return [
      {
        key: "submission",
        title: null,
        docTypes: docConfig.allTypes,
        requiredDocTypes: docConfig.requiredTypes,
        allowCustomTypes: true,
      },
    ];
  }, [docConfig]);

  const { valid, missing } = validateDocuments(
    commercialDocs,
    docConfig.requiredTypes,
    { requireLinked: Boolean(onUploadComplete) },
  );

  if (readOnly) {
    const rows = commercialDocs.flatMap((entry) =>
      (entry.files ?? [])
        .filter((f) => f.fileUrl)
        .map((file) => ({ type: entry.type, file })),
    );
    if (!rows.length) {
      return <Text type="secondary">No documents attached.</Text>;
    }
    return (
      <div style={{ display: "grid", gap: 8 }}>
        {rows.map(({ type, file }) => (
          <div
            key={`${type}-${file.fileUrl}`}
            style={{
              display: "flex",
              justifyContent: "space-between",
              gap: 12,
              padding: "10px 12px",
              border: "1px solid #e5e7eb",
              borderRadius: 8,
              background: "#fafafa",
            }}
          >
            <Text>{type}</Text>
            <AuthenticatedFileButton
              fileUrl={file.fileUrl}
              fileName={file.name}
            >
              {file.name}
            </AuthenticatedFileButton>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div>
      <VendorSubmissionRequirements
        rfq={rfq}
        commercialDocs={commercialDocs}
        showUploadStatus={!readOnly}
        compact
      />

      <Paragraph type="secondary" style={{ margin: "16px 0" }}>
        {INTRO}
      </Paragraph>

      {!valid && missing.length > 0 && (
        <Paragraph type="danger" style={{ marginBottom: 16 }}>
          Required: {missing.join(", ")}
        </Paragraph>
      )}

      {sections.map((section, index) => (
        <div key={section.key}>
          {index > 0 && <Divider style={{ margin: "20px 0" }} />}
          {section.title && (
            <Text
              strong
              style={{ display: "block", marginBottom: 12 }}
            >
              {section.title}
            </Text>
          )}
          <DocumentUploads
            value={commercialDocs}
            onChange={onCommercialDocsChange}
            docTypes={section.docTypes}
            requiredDocTypes={section.requiredDocTypes}
            strictDocTypes
            allowCustomTypes={section.allowCustomTypes}
            showRequiredToggle={false}
            hideHeader
            singleFilePerType
            preventDuplicates
            label=""
            entity="quotation"
            onFileRemove={onFileRemove}
            onUploadComplete={onUploadComplete}
            onReplaceComplete={onReplaceComplete}
          />
        </div>
      ))}
    </div>
  );
}

export { validateDocuments };

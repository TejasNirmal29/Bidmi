import React, { useMemo } from "react";
import { Divider, Typography } from "antd";
import DocumentUploads, {
  validateDocuments,
} from "@components/common/DocumentUploads";
import { resolveVendorDocumentConfig } from "@utils/documents";
import AuthenticatedFileButton from "@components/common/AuthenticatedFileButton";

const { Paragraph, Text } = Typography;

const INTRO =
  "Supported formats: PDF, DOCX, XLSX, PNG, and JPG (max 10 MB per file).";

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
    <div className="quotation-docs-wrap">
      <style>{`
        .quotation-docs-wrap .quotation-docs-grid > div > div:first-child {
          display: grid !important;
          grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
          gap: 12px !important;
        }
        @media (max-width: 768px) {
          .quotation-docs-wrap .quotation-docs-grid > div > div:first-child {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
      <Paragraph type="secondary" style={{ margin: "0 0 12px", fontSize: 13 }}>
        {INTRO}
      </Paragraph>

      {sections.map((section, index) => (
        <div key={section.key} className="quotation-docs-grid">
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

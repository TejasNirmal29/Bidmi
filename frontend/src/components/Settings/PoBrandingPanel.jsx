import React, { useEffect, useState } from "react";
import { Alert, Button, Card, Col, Flex, Form, Input, InputNumber, Row, Space, Switch, Typography, Upload } from "antd";
import { DeleteOutlined, HomeOutlined, PictureOutlined } from "@ant-design/icons";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import useUpload from "@hooks/useUpload";
import rfqOptionsAPI from "@services/rfqOptionsApi";
import AuthenticatedImage from "@components/common/AuthenticatedImage";
import { PO_BRANDING_SLOTS } from "@utils/buyer/poBrandingSpec";
import { DEFAULT_PO_TERMS } from "@utils/buyer/poTerms";
import TermsClausesEditor from "@components/common/TermsClausesEditor";

const { Text } = Typography;

function readImageDimensions(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The selected file is not a valid image."));
    };
    image.src = url;
  });
}

async function validateBrandingFile(file, spec, label) {
  if (file.size > spec.maxFileMb * 1024 * 1024) {
    throw new Error(`${label} must be ${spec.maxFileMb} MB or smaller.`);
  }
  await readImageDimensions(file);
}

function brandingFilename(relativePath) {
  if (!relativePath) return null;
  return String(relativePath).split(/[/\\]/).pop();
}

function sizeHint(spec, specKind) {
  if (specKind === "letterhead") {
    return (
      <>
        Recommended slim letterhead size:{" "}
        <Text strong>
          {spec.recommendedUploadPx.width} × {spec.recommendedUploadPx.height} px
        </Text>{" "}
        ({spec.aspectRatio}). Other image dimensions are accepted.
        <div style={{ marginTop: 6 }}>
          Saved without cropping. In the PDF it spans the full A4 page width and
          keeps its original aspect ratio.
        </div>
      </>
    );
  }
  if (specKind === "footer") {
    return (
      <>
        Optional PDF footer banner. Recommended upload:{" "}
        <Text strong>
          {spec.recommendedUploadPx.width} × {spec.recommendedUploadPx.height} px
        </Text>{" "}
        ({spec.aspectRatio}). Like the header, it spans the complete A4 page width.
      </>
    );
  }
  return (
    <>
      Fallback logo on the PDF when no letterhead is set. Recommended upload:{" "}
      <Text strong>
        {spec.recommendedUploadPx.width} × {spec.recommendedUploadPx.height} px
      </Text>{" "}
      ({spec.aspectRatio}).
    </>
  );
}

function BrandingSlot({
  label,
  currentPath,
  disabled,
  uploading,
  removing,
  spec,
  specKind,
  onUpload,
  onRemove,
}) {
  const filename = brandingFilename(currentPath);

  return (
    <Card size="small" style={{ marginBottom: 12, borderRadius: 12 }}>
      <Flex justify="space-between" align="flex-start" gap={16} wrap="wrap">
        <div style={{ minWidth: 0, flex: 1 }}>
          <Space size={8} wrap>
            <PictureOutlined />
            <Text strong>{label}</Text>
          </Space>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary">
              {spec.formats}. Max {spec.maxFileMb} MB.
            </Text>
          </div>
          <div style={{ marginTop: 8 }}>
            <Text type="secondary">{sizeHint(spec, specKind)}</Text>
          </div>
          {filename ? (
            <Text type="secondary" style={{ display: "block", marginTop: 8 }}>
              Current file: {filename}
            </Text>
          ) : (
            <Text type="secondary" style={{ display: "block", marginTop: 8 }}>
              No image uploaded yet.
            </Text>
          )}
        </div>
        <Space>
          <Upload
            accept="image/png,image/jpeg,image/webp"
            showUploadList={false}
            disabled={disabled || uploading}
            beforeUpload={(file) => {
              onUpload(file);
              return false;
            }}
          >
            <Button loading={uploading} disabled={disabled}>
              {currentPath ? "Replace" : "Upload"}
            </Button>
          </Upload>
          {currentPath ? (
            <Button
              danger
              icon={<DeleteOutlined />}
              loading={removing}
              disabled={disabled}
              onClick={onRemove}
            >
              Remove
            </Button>
          ) : null}
        </Space>
      </Flex>
      {currentPath ? (
        <AuthenticatedImage
          fileUrl={currentPath}
          alt={label}
          style={{
            display: "block",
            marginTop: 12,
            maxWidth: "100%",
            maxHeight: specKind === "logo" ? 80 : 96,
            width: specKind === "logo" ? 160 : "100%",
            height: specKind === "logo" ? 80 : 96,
            objectFit: "contain",
            background: "#f5f5f5",
            borderRadius: 8,
          }}
        />
      ) : null}
    </Card>
  );
}

const ADDRESS_FIELDS = [
  { name: "companyName", label: "Company name", span: 24 },
  { name: "companyWebsite", label: "Company website", span: 24 },
  { name: "companyContactName", label: "Contact person", span: 12 },
  { name: "companyPhone", label: "Phone", span: 12 },
  { name: "companyAddress", label: "Street address", span: 24, textarea: true },
  { name: "companyCity", label: "City", span: 8 },
  { name: "companyState", label: "State", span: 8 },
  { name: "companyPincode", label: "PIN code", span: 8 },
  { name: "companyGstNumber", label: "GSTIN", span: 12 },
];

function CompanyAddressCard({ branding, loading, onSave, busyField }) {
  const [form] = Form.useForm();
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!branding) return;
    const values = {};
    ADDRESS_FIELDS.forEach(({ name }) => {
      values[name] = branding[name] ?? "";
    });
    form.setFieldsValue(values);
    setDirty(false);
  }, [branding, form]);

  const handleSave = async () => {
    const values = form.getFieldsValue();
    const patch = {};
    ADDRESS_FIELDS.forEach(({ name }) => {
      patch[name] = values[name]?.trim() || null;
    });
    await onSave(patch);
    setDirty(false);
  };

  return (
    <Card
      loading={loading}
      title={
        <Space>
          <HomeOutlined />
          Company address
        </Space>
      }
      style={{ borderRadius: 12 }}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="Auto-filled on every new purchase order"
        description="Set your company billing address here. When a new PO is generated, these fields pre-populate the Bill-to section so buyers don't have to type them each time."
      />
      <Form form={form} layout="vertical" onValuesChange={() => setDirty(true)}>
        <Row gutter={12}>
          {ADDRESS_FIELDS.map(({ name, label, span, textarea }) => (
            <Col xs={24} sm={span} key={name}>
              <Form.Item name={name} label={label}>
                {textarea ? (
                  <Input.TextArea rows={2} maxLength={500} placeholder={label} />
                ) : (
                  <Input maxLength={200} placeholder={label} />
                )}
              </Form.Item>
            </Col>
          ))}
        </Row>
        <Button
          type="primary"
          disabled={!dirty || Boolean(busyField)}
          loading={busyField === "companyAddress"}
          onClick={handleSave}
        >
          Save company address
        </Button>
      </Form>
    </Card>
  );
}

export default function PoBrandingPanel() {
  const notify = useNotifier();
  const { upload, uploading } = useUpload("po");
  const [branding, setBranding] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyField, setBusyField] = useState(null);
  const [thresholdDraft, setThresholdDraft] = useState(null);
  const [termsDraft, setTermsDraft] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await rfqOptionsAPI.getPoBranding();
      setBranding(data);
    } catch (err) {
      notify("error", {
        message: "Could not load PO branding",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const saveField = async (field, value, successMessage = "Purchase order PDF branding saved") => {
    setBusyField(field);
    try {
      const updated = await rfqOptionsAPI.updatePoBranding({ [field]: value });
      setBranding(updated);
      notify("success", { message: successMessage });
    } catch (err) {
      notify("error", {
        message: "Save failed",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setBusyField(null);
    }
  };

  const handleUpload = async (slot, file) => {
    setBusyField(slot.field);
    try {
      await validateBrandingFile(file, slot.spec, slot.label);
      const { url } = await upload([file]);
      if (!url) return;
      const updated = await rfqOptionsAPI.updatePoBranding({ [slot.field]: url });
      setBranding(updated);
      notify("success", { message: "Purchase order PDF branding saved" });
    } catch (err) {
      notify("error", {
        message: "Upload failed",
        description: err?.message ?? Helpers.errorHandler(err),
      });
    } finally {
      setBusyField(null);
    }
  };

  const requireApproval = branding?.poRequireApproval !== false;
  const threshold =
    thresholdDraft ?? Number(branding?.poApprovalThreshold ?? 0);
  const defaultTerms =
    termsDraft ?? branding?.poDefaultTerms ?? DEFAULT_PO_TERMS;

  const saveMultipleFields = async (patch) => {
    setBusyField("companyAddress");
    try {
      const updated = await rfqOptionsAPI.updatePoBranding(patch);
      setBranding(updated);
      notify("success", { message: "Company address saved" });
    } catch (err) {
      notify("error", {
        message: "Save failed",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setBusyField(null);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <CompanyAddressCard
        branding={branding}
        loading={loading}
        onSave={saveMultipleFields}
        busyField={busyField}
      />
      <Card loading={loading} title="Purchase order approval" style={{ borderRadius: 12 }}>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="POs are never sent to vendors automatically."
          description="Create and save stay as drafts. After approval, Send to vendor is a separate confirmed action."
        />
        <Flex justify="space-between" align="center" gap={16} wrap="wrap">
          <div>
            <Text strong>Require internal approval</Text>
            <div>
              <Text type="secondary">
                When off, submitting a complete draft marks it PO Ready immediately.
              </Text>
            </div>
          </div>
          <Switch
            checked={requireApproval}
            disabled={Boolean(busyField)}
            loading={busyField === "poRequireApproval"}
            onChange={(checked) =>
              saveField(
                "poRequireApproval",
                checked,
                "Purchase order approval settings saved",
              )
            }
          />
        </Flex>
        {requireApproval ? (
          <div style={{ marginTop: 16 }}>
            <Text strong>Approval threshold (₹)</Text>
            <div style={{ marginTop: 4, marginBottom: 8 }}>
              <Text type="secondary">
                POs at or above this amount need approval. 0 means every PO needs approval.
              </Text>
            </div>
            <InputNumber
              min={0}
              step={1000}
              style={{ width: 220 }}
              value={threshold}
              disabled={Boolean(busyField)}
              onChange={(value) => setThresholdDraft(value ?? 0)}
              onBlur={() => {
                if (thresholdDraft === null) return;
                saveField(
                  "poApprovalThreshold",
                  Number(thresholdDraft),
                  "Purchase order approval settings saved",
                );
                setThresholdDraft(null);
              }}
            />
          </div>
        ) : null}
      </Card>
      <Card loading={loading} title="Default Terms of Purchase" style={{ borderRadius: 12 }}>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          title="Applied to every new purchase order"
          description="These print at the bottom of the PO PDF. Buyers can edit them on a draft PO before approval. Payment terms from the awarded quote stay separate."
        />
        <TermsClausesEditor
          format="plain"
          template="po"
          value={defaultTerms}
          disabled={Boolean(busyField)}
          onChange={(next) => setTermsDraft(next)}
        />
        <Button
          type="primary"
          style={{ marginTop: 12 }}
          loading={busyField === "poDefaultTerms"}
          disabled={Boolean(busyField) && busyField !== "poDefaultTerms"}
          onClick={() => {
            saveField(
              "poDefaultTerms",
              defaultTerms,
              "Purchase order terms saved",
            );
            setTermsDraft(null);
          }}
        >
          Save terms
        </Button>
      </Card>
      <Card loading={loading} title="Purchase order PDF" style={{ borderRadius: 12 }}>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="These images appear on generated purchase order PDFs sent to vendors."
        description="Upload a wide letterhead for the header. If none is set, the logo (or company name) is used. Footer is optional."
      />
      {PO_BRANDING_SLOTS.map((slot) => (
        <BrandingSlot
          key={slot.field}
          label={slot.label}
          currentPath={branding?.[slot.field]}
          spec={slot.spec}
          specKind={slot.specKind}
          disabled={Boolean(busyField)}
          uploading={uploading && busyField === slot.field}
          removing={busyField === slot.field}
          onUpload={(file) => handleUpload(slot, file)}
          onRemove={() => saveField(slot.field, null)}
        />
      ))}
    </Card>
    </Space>
  );
}

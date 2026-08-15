import React, { useMemo } from "react";
import dayjs from "dayjs";
import {
  Button,
  Card,
  Checkbox,
  Col,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Tag,
  Typography,
  Alert,
} from "antd";
import QuotationDocuments, {
  validateDocuments,
} from "@components/Vendor/QuotationDocuments";
import { resolveVendorDocumentConfig } from "@utils/documents";
import { formatCurrency } from "@utils/buyer/format";
import {
  computeQuotationLineTotal,
  computeQuotationTotals,
  formatWarrantyMonths,
  minLineWarrantyMonths,
  quotationStatusLabel,
  validateQuotationForSubmit,
} from "@utils/vendor/format";

const { Text } = Typography;

const PAYMENT_TERMS = [
  "Net 30",
  "Net 45",
  "Net 60",
  "Advance",
  "Milestone based",
  "Monthly retainer",
];

const YEAR_OPTIONS = [1, 2, 3, 4, 5].map((n) => ({
  value: n,
  label: `${n} year${n > 1 ? "s" : ""}`,
}));

function quotationStatusColor(status) {
  if (status === "DRAFT") return "gold";
  if (status === "SUBMITTED") return "success";
  if (status === "REVISED") return "processing";
  return "default";
}

function LinePricingCard({
  item,
  line,
  currency,
  readOnly,
  onChange,
  showErrors,
}) {
  const totals = computeQuotationLineTotal(line);
  const update = (patch) => onChange({ ...line, ...patch });

  return (
    <Card
      size="small"
      style={{ background: "#fafafa", borderRadius: 12, border: "1px solid #f0f0f0" }}
      styles={{ body: { padding: 16 } }}
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap={8} style={{ marginBottom: 12 }}>
        <div>
          <Text strong>{item.name}</Text>
          <Text type="secondary" style={{ marginLeft: 8 }}>
            {item.lineCode} · Qty {line.quantity} {item.uom}
          </Text>
          {item.description ? (
            <div>
              <Text type="secondary">{item.description}</Text>
            </div>
          ) : null}
        </div>
        <Text strong style={{ color: "var(--primary)" }}>
          {formatCurrency(totals.total, currency)}
        </Text>
      </Flex>

      <Row gutter={[12, 12]}>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item label="Unit price" required={!readOnly} style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{formatCurrency(line.unitPrice, currency)}</Text>
            ) : (
              <InputNumber
                min={0}
                style={{ width: "100%" }}
                value={line.unitPrice}
                status={showErrors && !(Number(line.unitPrice) > 0) ? "error" : undefined}
                onChange={(v) => update({ unitPrice: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item label="GST %" style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{line.gstPercent ?? 18}%</Text>
            ) : (
              <InputNumber
                min={0}
                max={100}
                style={{ width: "100%" }}
                value={line.gstPercent ?? 18}
                onChange={(v) => update({ gstPercent: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item label="Discount %" style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{line.discountPercent ?? 0}%</Text>
            ) : (
              <InputNumber
                min={0}
                max={100}
                style={{ width: "100%" }}
                value={line.discountPercent ?? 0}
                onChange={(v) => update({ discountPercent: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item label="Freight" style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{formatCurrency(line.freightAmount ?? 0, currency)}</Text>
            ) : (
              <InputNumber
                min={0}
                style={{ width: "100%" }}
                value={line.freightAmount ?? 0}
                onChange={(v) => update({ freightAmount: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item
            label="Warranty (months)"
            required={!readOnly}
            style={{ marginBottom: 0 }}
          >
            {readOnly ? (
              <Text>{formatWarrantyMonths(line.warrantyMonths)}</Text>
            ) : (
              <InputNumber
                min={1}
                style={{ width: "100%" }}
                value={line.warrantyMonths}
                status={
                  showErrors &&
                    Number(line.unitPrice) > 0 &&
                    !(Number(line.warrantyMonths) >= 1)
                    ? "error"
                    : undefined
                }
                placeholder="e.g. 12"
                onChange={(v) => update({ warrantyMonths: v ?? undefined })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} lg={8}>
          <Form.Item label="Brand / model offered" style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{line.brandOffered || "—"}</Text>
            ) : (
              <Input
                placeholder="Brand or model"
                value={line.brandOffered ?? ""}
                onChange={(e) => update({ brandOffered: e.target.value })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24}>
          <Form.Item label="Item remarks" style={{ marginBottom: 0 }}>
            {readOnly ? (
              <Text>{line.lineRemarks || "—"}</Text>
            ) : (
              <Input
                placeholder="Model, specs, or deviations for this line"
                value={line.lineRemarks ?? ""}
                onChange={(e) => update({ lineRemarks: e.target.value })}
              />
            )}
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );
}

function DescriptionsCompact({ rows }) {
  return (
    <div
      style={{
        padding: 12,
        background: "#fafafa",
        borderRadius: 8,
        border: "1px solid #f0f0f0",
      }}
    >
      {rows.map(([label, value]) => (
        <Flex key={label} justify="space-between" style={{ marginBottom: 6 }}>
          <Text type="secondary">{label}</Text>
          <Text strong={label === "Documents" && value !== "Complete"}>{value}</Text>
        </Flex>
      ))}
    </div>
  );
}

export default function VendorQuoteSubmission({
  rfq,
  ownQuotation,
  canSubmit,
  isPriceRevisionMode = false,
  pendingPriceRevision = null,
  lineItems,
  onLineItemsChange,
  form,
  commercialDocs,
  onCommercialDocsChange,
  onSaveDraft,
  onSubmit,
  onSubmitRevision,
  submitting,
  showValidationErrors = false,
  lastSavedAt,
  onFormChange,
  onFileRemove,
  onUploadComplete,
  onReplaceComplete,
}) {
  const readOnly = !canSubmit;
  const currency = rfq?.currency ?? "INR";
  const docConfig = useMemo(
    () => resolveVendorDocumentConfig(rfq),
    [rfq],
  );
  const totals = useMemo(() => computeQuotationTotals(lineItems), [lineItems]);
  const supportYears = Form.useWatch("supportYears", form);
  const paymentTerms = Form.useWatch("paymentTerms", form);
  const deliveryLeadDays = Form.useWatch("deliveryLeadDays", form);
  const quoteValidUntil = Form.useWatch("quoteValidUntil", form);
  const isTechnicallyCompliant = Form.useWatch("isTechnicallyCompliant", form);
  const requireLinkedDocs = Boolean(onUploadComplete);
  const { valid: docsValid, missing: docsMissing } = validateDocuments(
    commercialDocs,
    docConfig.requiredTypes,
    { requireLinked: requireLinkedDocs },
  );
  const submitBlockers = useMemo(
    () =>
      validateQuotationForSubmit(
        lineItems,
        {
          supportYears,
          paymentTerms,
          deliveryLeadDays,
          quoteValidUntil,
          isTechnicallyCompliant,
        },
        {
          commercialDocs,
          requiredDocTypes: docConfig.requiredTypes,
          rfqLineCount: rfq?.lineItems?.length ?? 0,
          requireTechnicalBid: Boolean(rfq?.requireTechnicalBid),
          requireLinkedDocs,
        },
      ),
    [
      lineItems,
      supportYears,
      paymentTerms,
      deliveryLeadDays,
      quoteValidUntil,
      isTechnicallyCompliant,
      commercialDocs,
      docConfig.requiredTypes,
      rfq?.lineItems?.length,
      rfq?.requireTechnicalBid,
      requireLinkedDocs,
    ],
  );
  const canSubmitQuote = submitBlockers.length === 0;
  const minWarranty = useMemo(
    () => minLineWarrantyMonths({ lines: lineItems }),
    [lineItems],
  );

  const updateLine = (key, patch) => {
    onLineItemsChange((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  };

  const lineCards = (rfq?.lineItems ?? []).map((item) => {
    const line =
      lineItems.find((row) => row.rfqLineItemId === item.id) ?? {
        key: item.id,
        rfqLineItemId: item.id,
        quantity: item.quantity,
        unitPrice: 0,
        gstPercent: 18,
      };
    return (
      <LinePricingCard
        key={item.id}
        item={item}
        line={line}
        currency={currency}
        readOnly={readOnly}
        showErrors={showValidationErrors}
        onChange={(next) => updateLine(line.key, next)}
      />
    );
  });

  const summarySidebar = (
    <Card
      title="Quote summary"
      style={{ borderRadius: 12, position: "sticky", top: 20 }}
      extra={
        ownQuotation?.version ? (
          <Tag color="default">v{ownQuotation.version}</Tag>
        ) : null
      }
    >
      {ownQuotation && (
        <Tag
          color={quotationStatusColor(ownQuotation.status)}
          style={{ marginBottom: 12 }}
        >
          {quotationStatusLabel(ownQuotation.status)}
        </Tag>
      )}

      <Space direction="vertical" size={6} style={{ width: "100%", marginBottom: 12 }}>
        {(rfq?.lineItems ?? []).map((item) => {
          const line = lineItems.find((row) => row.rfqLineItemId === item.id);
          if (!line) return null;
          return (
            <Flex key={item.id} justify="space-between" gap={8}>
              <Text type="secondary" ellipsis style={{ maxWidth: 140 }}>
                {item.name}
              </Text>
              <Text strong>
                {formatCurrency(computeQuotationLineTotal(line).total, currency)}
              </Text>
            </Flex>
          );
        })}
      </Space>

      <Flex
        justify="space-between"
        style={{ paddingTop: 12, borderTop: "1px solid #f0f0f0", marginBottom: 16 }}
      >
        <Text strong>Grand total</Text>
        <Text strong style={{ color: "var(--primary)" }}>
          {formatCurrency(ownQuotation?.grandTotal ?? totals.grandTotal, currency)}
        </Text>
      </Flex>

      <DescriptionsCompact
        rows={[
          ["Min warranty", formatWarrantyMonths(minWarranty) || "—"],
          ["Support", `${supportYears ?? 1} yr${(supportYears ?? 1) > 1 ? "s" : ""}`],
          ["Payment", paymentTerms ?? "Net 30"],
          ["Documents", docsValid ? "Complete" : `Missing ${docsMissing.length}`],
        ]}
      />

      {canSubmit && (
        <Space direction="vertical" size={8} style={{ width: "100%", marginTop: 16 }}>
          {submitBlockers.length > 0 && (
            <Alert
              type="warning"
              showIcon
              title="Before you can submit"
              description={
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {submitBlockers.map((msg) => (
                    <li key={msg}>{msg}</li>
                  ))}
                </ul>
              }
            />
          )}
          <Button
            type="primary"
            block
            size="large"
            loading={submitting}
            disabled={!canSubmitQuote}
            onClick={isPriceRevisionMode ? onSubmitRevision : onSubmit}
          >
            {isPriceRevisionMode
              ? "Submit revised pricing"
              : ownQuotation &&
                  ["SUBMITTED", "REVISED"].includes(ownQuotation.status)
                ? "Submit revision"
                : "Submit quotation"}
          </Button>
          <Button block loading={submitting} onClick={onSaveDraft}>
            {ownQuotation &&
            ["SUBMITTED", "REVISED"].includes(ownQuotation.status)
              ? "Save changes"
              : "Save draft"}
          </Button>
          {lastSavedAt && (
            <Text type="secondary" style={{ textAlign: "center" }}>
              Last saved {lastSavedAt}
            </Text>
          )}
        </Space>
      )}
    </Card>
  );

  return (
    <Row gutter={[24, 24]} align="top">
      <Col xs={24} xl={16}>
        <Space direction="vertical" size={24} style={{ width: "100%" }}>
          {isPriceRevisionMode && (
            <Alert
              type="info"
              showIcon
              title="Revise your commercial offer"
              description={
                <>
                  Adjust unit prices, discounts, freight, or commercial terms as
                  requested
                  {pendingPriceRevision?.reasonText
                    ? `: ${pendingPriceRevision.reasonText}`
                    : ""}
                  . Your technical submission stays unchanged unless you also
                  replace documents below.
                </>
              }
            />
          )}
          <Card
            title="Line pricing"
            style={{ borderRadius: 12 }}
            styles={{ header: { borderBottom: "1px solid #f0f0f0" } }}
          >
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              {lineCards}
            </Space>
          </Card>

          <Card
            title="Commercial terms"
            style={{ borderRadius: 12 }}
            styles={{ header: { borderBottom: "1px solid #f0f0f0" } }}
          >
            <Form form={form} layout="vertical" disabled={readOnly} onValuesChange={onFormChange}>
              <Row gutter={[16, 0]}>
                <Col xs={24} md={8}>
                  <Form.Item name="supportYears" label="Support (years)">
                    <Select options={YEAR_OPTIONS} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name="deliveryLeadDays"
                    label="Delivery lead (days)"
                    required={!readOnly}
                    rules={[{ required: !readOnly, message: "Required" }]}
                  >
                    <InputNumber min={1} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={8}>
                  <Form.Item
                    name="quoteValidUntil"
                    label="Quote valid until"
                    rules={[
                      {
                        validator: (_, value) => {
                          if (!value) return Promise.resolve();
                          if (dayjs(value).isAfter(dayjs())) return Promise.resolve();
                          return Promise.reject(
                            new Error("Quote validity date must be in the future"),
                          );
                        },
                      },
                    ]}
                  >
                    <DatePicker style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    name="paymentTerms"
                    label="Payment terms"
                    required={!readOnly}
                    rules={[{ required: !readOnly, message: "Required" }]}
                  >
                    <Select options={PAYMENT_TERMS.map((v) => ({ value: v, label: v }))} />
                  </Form.Item>
                </Col>
                <Col xs={24}>
                  <Form.Item name="commercialRemarks" label="Proposal remarks">
                    <Input.TextArea rows={3} placeholder="Optional commercial notes" />
                  </Form.Item>
                </Col>
                {rfq?.requireTechnicalBid && (
                  <>
                    <Col xs={24}>
                      <Form.Item
                        name="isTechnicallyCompliant"
                        valuePropName="checked"
                        required={!readOnly}
                        rules={[
                          {
                            validator: (_, checked) =>
                              readOnly || checked
                                ? Promise.resolve()
                                : Promise.reject(
                                  new Error(
                                    "Confirm technical compliance before submitting",
                                  ),
                                ),
                          },
                          { required: !readOnly, message: "Required" },
                        ]}
                      >
                        <Checkbox>
                          I confirm this bid meets all technical specifications in the RFQ
                        </Checkbox>
                      </Form.Item>
                    </Col>
                    <Col xs={24}>
                      <Form.Item name="technicalComplianceNote" label="Technical notes">
                        <Input.TextArea rows={2} placeholder="Optional deviations or clarifications" />
                      </Form.Item>
                    </Col>
                  </>
                )}
              </Row>
            </Form>
          </Card>

          <Card
            title={
              docConfig.requiredTypes.length > 0 ? (
                <span>
                  Quotation documents{" "}
                  <Text type="danger" style={{ fontWeight: 400 }}>
                    * required types marked below
                  </Text>
                </span>
              ) : (
                "Quotation documents"
              )
            }
            style={{ borderRadius: 12 }}
            styles={{ header: { borderBottom: "1px solid #f0f0f0" } }}
          >
            <QuotationDocuments
              rfq={rfq}
              readOnly={readOnly}
              commercialDocs={commercialDocs}
              onCommercialDocsChange={onCommercialDocsChange}
              onFileRemove={onFileRemove}
              onUploadComplete={onUploadComplete}
              onReplaceComplete={onReplaceComplete}
            />
          </Card>
        </Space>
      </Col>

      <Col xs={24} xl={8}>
        {summarySidebar}
      </Col>
    </Row>
  );
}

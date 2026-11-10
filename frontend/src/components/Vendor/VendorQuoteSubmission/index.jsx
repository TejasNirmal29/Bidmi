import React, { useMemo } from "react";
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
import dayjs from "dayjs";
import { resolveVendorDocumentConfig } from "@utils/documents";
import { formatCurrency } from "@utils/buyer/format";
import {
  resolveCommercialComparisonConfig,
  describeVendorQuoteRequirements,
} from "@utils/rfq/commercial-comparison";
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
  pricingConfig,
}) {
  const { includesFreight, unitPriceIncludesGst, unitPriceLabel, comparisonTotalLabel } =
    pricingConfig;
  const totals = computeQuotationLineTotal(line, { unitPriceIncludesGst });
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
            {item.lineCode} · Requested {item.quantity} {item.uom}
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
        <Col xs={24} sm={12} md={8}>
          <Form.Item
            label="Quantity"
            required={!readOnly}
            extra={
              readOnly ? undefined : `Up to ${item.quantity} ${item.uom}`
            }
            style={{ marginBottom: 0 }}
          >
            {readOnly ? (
              <Text>
                {line.quantity} {item.uom}
              </Text>
            ) : (
              <InputNumber
                min={0.001}
                precision={3}
                max={Math.min(Number(item.quantity) || 999_999_999.999, 999_999_999.999)}
                style={{ width: "100%" }}
                value={line.quantity}
                addonAfter={item.uom}
                status={
                  showErrors &&
                  Number(line.unitPrice) > 0 &&
                  (!(Number(line.quantity) > 0) ||
                    Number(line.quantity) > Number(item.quantity))
                    ? "error"
                    : undefined
                }
                onChange={(v) => update({ quantity: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={8}>
          <Form.Item
            label={unitPriceLabel}
            required={!readOnly}
            style={{ marginBottom: 0 }}
          >
            {readOnly ? (
              <Text>{formatCurrency(line.unitPrice, currency)}</Text>
            ) : (
              <InputNumber
                min={0}
                max={9_999_999_999.99}
                precision={2}
                style={{ width: "100%" }}
                value={line.unitPrice}
                status={showErrors && !(Number(line.unitPrice) > 0) ? "error" : undefined}
                onChange={(v) => update({ unitPrice: v ?? 0 })}
              />
            )}
          </Form.Item>
        </Col>
        <Col xs={24} sm={12} md={8}>
          <Form.Item
            label="GST %"
            extra={readOnly ? undefined : "Used to calculate tax on your quote"}
            style={{ marginBottom: 0 }}
          >
            {readOnly ? (
              <Text>{line.gstPercent ?? 18}%</Text>
            ) : (
              <InputNumber
                min={0}
                max={100}
                style={{ width: "100%" }}
                value={line.gstPercent ?? 18}
                onChange={(v) => update({ gstPercent: v ?? 18 })}
              />
            )}
          </Form.Item>
        </Col>
        {includesFreight ? (
          <Col xs={24} sm={12} md={8}>
            <Form.Item
              label="Freight (this line)"
              required={!readOnly}
              style={{ marginBottom: 0 }}
            >
              {readOnly ? (
                <Text>{formatCurrency(line.freightAmount ?? 0, currency)}</Text>
              ) : (
                <InputNumber
                  min={0}
                  max={99_999_999.99}
                  precision={2}
                  style={{ width: "100%" }}
                  value={line.freightAmount ?? 0}
                  status={
                    showErrors && line.freightAmount === undefined
                      ? "error"
                      : undefined
                  }
                  onChange={(v) => update({ freightAmount: v ?? 0 })}
                />
              )}
            </Form.Item>
          </Col>
        ) : null}
        <Col xs={24} sm={12} md={8}>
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
                max={2_147_483_647}
                precision={0}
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
        <Col xs={24}>
          <Form.Item
            label="Item remarks"
            extra={
              readOnly
                ? undefined
                : "Optional notes for this item — specs, brand, deviations, or delivery details"
            }
            style={{ marginBottom: 0 }}
          >
            {readOnly ? (
              <Text>{line.lineRemarks || "—"}</Text>
            ) : (
              <Input.TextArea
                rows={2}
                maxLength={500}
                showCount
                placeholder="Add remarks for this item"
                value={line.lineRemarks ?? ""}
                onChange={(e) => update({ lineRemarks: e.target.value })}
              />
            )}
          </Form.Item>
        </Col>
      </Row>

      {Number(line.unitPrice) > 0 ? (
        <div
          style={{
            marginTop: 12,
            padding: "8px 12px",
            background: "#fff",
            borderRadius: 8,
            border: "1px solid #f0f0f0",
          }}
        >
          <Flex wrap="wrap" gap={16}>
            {!unitPriceIncludesGst ? (
              <Text type="secondary">
                Ex-GST subtotal:{" "}
                <Text>{formatCurrency(totals.subtotal, currency)}</Text>
              </Text>
            ) : null}
            <Text type="secondary">
              GST: <Text>{formatCurrency(totals.gstAmount, currency)}</Text>
            </Text>
            {includesFreight ? (
              <Text type="secondary">
                Freight:{" "}
                <Text>{formatCurrency(totals.freightAmount ?? 0, currency)}</Text>
              </Text>
            ) : null}
            <Text type="secondary">
              {comparisonTotalLabel}:{" "}
              <Text strong>{formatCurrency(totals.total, currency)}</Text>
            </Text>
          </Flex>
        </div>
      ) : null}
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
  const pricingConfig = useMemo(
    () => resolveCommercialComparisonConfig(rfq?.commercialComparisonMode),
    [rfq?.commercialComparisonMode],
  );
  const { includesFreight, unitPriceIncludesGst, comparisonTotalLabel } = pricingConfig;
  const docConfig = useMemo(
    () => resolveVendorDocumentConfig(rfq),
    [rfq],
  );
  const totals = useMemo(
    () =>
      computeQuotationTotals(lineItems, {
        unitPriceIncludesGst,
      }),
    [lineItems, unitPriceIncludesGst],
  );
  const paymentTerms = Form.useWatch("paymentTerms", form);
  const deliveryLeadDays = Form.useWatch("deliveryLeadDays", form);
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
          paymentTerms,
          deliveryLeadDays,
        },
        {
          commercialDocs,
          requiredDocTypes: docConfig.requiredTypes,
          rfqLineCount: rfq?.lineItems?.length ?? 0,
          requireLinkedDocs,
          pricingBasis: { includesFreight, unitPriceIncludesGst },
        },
      ),
    [
      lineItems,
      paymentTerms,
      deliveryLeadDays,
      commercialDocs,
      docConfig.requiredTypes,
      rfq?.lineItems?.length,
      requireLinkedDocs,
      includesFreight,
      unitPriceIncludesGst,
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
        requestedQuantity: item.quantity,
        unitPrice: 0,
        gstPercent: 18,
        freightAmount: includesFreight ? 0 : undefined,
      };
    const normalizedLine = includesFreight
      ? { ...line, freightAmount: line.freightAmount ?? 0 }
      : { ...line, freightAmount: undefined };
    return (
      <LinePricingCard
        key={item.id}
        item={item}
        line={normalizedLine}
        currency={currency}
        readOnly={readOnly}
        showErrors={showValidationErrors}
        pricingConfig={pricingConfig}
        onChange={(next) => updateLine(line.key, next)}
      />
    );
  });

  const totalFreight = lineItems.reduce(
    (sum, row) => sum + (Number(row.freightAmount) || 0),
    0,
  );
  const lineCount = (rfq?.lineItems ?? []).length;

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

      <div style={{ marginBottom: 16 }}>
        <Text type="secondary" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5 }}>
          Line items ({lineCount})
        </Text>
        <Space direction="vertical" size={4} style={{ width: "100%", marginTop: 8 }}>
          {(rfq?.lineItems ?? []).map((item) => {
            const line = lineItems.find((row) => row.rfqLineItemId === item.id);
            if (!line) return null;
            const lineTotals = computeQuotationLineTotal(line, { unitPriceIncludesGst });
            return (
              <Flex key={item.id} justify="space-between" gap={8} align="center"
                style={{
                  padding: "6px 10px",
                  borderRadius: 8,
                  background: Number(line.unitPrice) > 0 ? "#fafafa" : "#fff7e6",
                  border: `1px solid ${Number(line.unitPrice) > 0 ? "#f0f0f0" : "#ffe58f"}`,
                }}
              >
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text ellipsis style={{ fontSize: 13, display: "block" }}>
                    {item.name}
                  </Text>
                  <Text type="secondary" style={{ fontSize: 11 }}>
                    {line.quantity} {item.uom} × {formatCurrency(line.unitPrice, currency)}
                  </Text>
                </div>
                <Text strong style={{ fontSize: 13, whiteSpace: "nowrap" }}>
                  {formatCurrency(lineTotals.total, currency)}
                </Text>
              </Flex>
            );
          })}
        </Space>
      </div>

      <div
        style={{
          padding: "14px 12px",
          borderRadius: 10,
          background: "linear-gradient(135deg, #f6f8ff 0%, #f0f5ff 100%)",
          border: "1px solid #d6e4ff",
          marginBottom: 16,
        }}
      >
        <Text type="secondary" style={{ fontSize: 12, textTransform: "uppercase", letterSpacing: 0.5, display: "block", marginBottom: 10 }}>
          Price breakdown
        </Text>

        <Flex justify="space-between" style={{ marginBottom: 6 }}>
          <Text type="secondary">Subtotal (ex-GST)</Text>
          <Text>{formatCurrency(totals.subtotal, currency)}</Text>
        </Flex>

        <Flex justify="space-between" style={{ marginBottom: 6 }}>
          <Text type="secondary">GST</Text>
          <Text>{formatCurrency(totals.gst, currency)}</Text>
        </Flex>

        {includesFreight ? (
          <Flex justify="space-between" style={{ marginBottom: 6 }}>
            <Text type="secondary">Freight</Text>
            <Text>{formatCurrency(totalFreight, currency)}</Text>
          </Flex>
        ) : null}

        <div
          style={{
            marginTop: 10,
            paddingTop: 10,
            borderTop: "2px solid #1677ff",
          }}
        >
          <Flex justify="space-between" align="center">
            <Text strong style={{ fontSize: 14 }}>{comparisonTotalLabel}</Text>
            <Text strong style={{ fontSize: 18, color: "#1677ff" }}>
              {formatCurrency(ownQuotation?.grandTotal ?? totals.grandTotal, currency)}
            </Text>
          </Flex>
        </div>
      </div>

      <DescriptionsCompact
        rows={[
          ["Min warranty", formatWarrantyMonths(minWarranty) || "—"],
          ["Delivery lead", deliveryLeadDays ? `${deliveryLeadDays} days` : "—"],
          ["Payment", paymentTerms ?? "Net 30"],
          ["Documents", docsValid ? "✓ Complete" : `${docsMissing.length} missing`],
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
          {!isPriceRevisionMode && (
            <Button block loading={submitting} onClick={onSaveDraft}>
              {ownQuotation &&
              ["SUBMITTED", "REVISED"].includes(ownQuotation.status)
                ? "Save changes"
                : "Save draft"}
            </Button>
          )}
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
          {isPriceRevisionMode && pendingPriceRevision?.offeredAmount == null && (
            <Alert
              type="info"
              showIcon
              title="Revise your commercial offer"
              description={
                <>
                  Adjust unit prices, freight, or commercial terms as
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
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 16 }}
              title={`Pricing basis: ${pricingConfig.rankingAmountLabel}`}
              description={describeVendorQuoteRequirements(pricingConfig.mode)}
            />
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
                <Col xs={24} md={12}>
                  <Form.Item
                    name="deliveryLeadDays"
                    label="Delivery lead (days)"
                    required={!readOnly}
                    rules={[{ required: !readOnly, message: "Required" }]}
                  >
                    <InputNumber min={1} max={2_147_483_647} precision={0} style={{ width: "100%" }} />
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
                <Col xs={24} md={12}>
                  <Form.Item
                    name="quoteValidUntil"
                    label="Quotation valid until"
                    extra="Optional. Leave blank if your price has no separate validity date."
                  >
                    <DatePicker
                      style={{ width: "100%" }}
                      format="DD MMM YYYY"
                      disabledDate={(date) => date && date.endOf("day").isBefore(dayjs().startOf("day"))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} md={12}>
                  <Form.Item
                    name="supportYears"
                    label="Support period (years)"
                    extra="Optional support period after delivery; warranty is entered for each item above."
                  >
                    <InputNumber min={0} max={100} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item
                    name="commercialRemarks"
                    label="Commercial notes"
                    extra="Optional terms, assumptions, or conditions relevant to your quotation."
                  >
                    <Input.TextArea rows={3} maxLength={2000} showCount />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item
                    name="isTechnicallyCompliant"
                    valuePropName="checked"
                    style={{ marginBottom: isTechnicallyCompliant === false ? 8 : 0 }}
                  >
                    <Checkbox>I confirm that my offer meets the RFQ technical requirements</Checkbox>
                  </Form.Item>
                  {isTechnicallyCompliant === false && (
                    <Form.Item
                      name="technicalComplianceNote"
                      label="Technical deviations or clarifications"
                      extra="Describe any exceptions so the buyer can review them clearly."
                    >
                      <Input.TextArea rows={3} maxLength={2000} showCount />
                    </Form.Item>
                  )}
                </Col>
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

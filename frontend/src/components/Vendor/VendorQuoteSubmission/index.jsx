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
  Table,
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

  const lineTableRows = (rfq?.lineItems ?? []).map((item, idx) => {
    const line =
      lineItems.find((row) => row.rfqLineItemId === item.id) ?? {
        key: item.id,
        rfqLineItemId: item.id,
        quantity: item.quantity,
        requestedQuantity: item.quantity,
        unitPrice: 0,
        gstPercent: 18,
        freightAmount: includesFreight ? 0 : undefined,
        warrantyMonths: undefined,
      };
    const normalizedLine = includesFreight
      ? { ...line, freightAmount: line.freightAmount ?? 0 }
      : { ...line, freightAmount: undefined };
    return {
      key: item.id,
      index: idx,
      item,
      line: normalizedLine,
    };
  });

  const lineTableColumns = [
    {
      title: "S.No",
      key: "sno",
      width: 56,
      align: "center",
      render: (_, record) => record.index + 1,
    },
    {
      title: "Product",
      key: "product",
      width: 220,
      render: (_, { item, index }) => (
        <div>
          <Text strong style={{ display: "block" }}>
            {item.name}
          </Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            L{index + 1} · Req: {item.quantity} {item.uom}
          </Text>
        </div>
      ),
    },
    {
      title: "Quantity",
      key: "quantity",
      width: 130,
      render: (_, { item, line }) => (
        <InputNumber
          size="small"
          min={0}
          max={item.quantity}
          precision={3}
          disabled={readOnly}
          value={line.quantity}
          addonAfter={item.uom}
          style={{ width: "100%" }}
          onChange={(val) =>
            updateLine(line.key, { ...line, quantity: val ?? 0 })
          }
        />
      ),
    },
    {
      title: pricingConfig.unitPriceLabel || "Unit Price",
      key: "unitPrice",
      width: 130,
      render: (_, { line }) => {
        const hasError = showValidationErrors && !(Number(line.unitPrice) > 0);
        return (
          <InputNumber
            aria-label={pricingConfig.unitPriceLabel || "Unit price"}
            size="small"
            min={0}
            precision={2}
            disabled={readOnly}
            value={line.unitPrice}
            status={hasError ? "error" : undefined}
            style={{ width: "100%" }}
            onChange={(val) =>
              updateLine(line.key, { ...line, unitPrice: val ?? 0 })
            }
          />
        );
      },
    },
    {
      title: "GST %",
      key: "gstPercent",
      width: 90,
      render: (_, { line }) => (
        <InputNumber
          size="small"
          min={0}
          max={100}
          precision={2}
          disabled={readOnly}
          value={line.gstPercent}
          style={{ width: "100%" }}
          onChange={(val) =>
            updateLine(line.key, { ...line, gstPercent: val ?? 0 })
          }
        />
      ),
    },
    {
      title: "Warranty (months)",
      key: "warrantyMonths",
      width: 140,
      render: (_, { line }) => {
        const hasError =
          showValidationErrors &&
          Number(line.unitPrice) > 0 &&
          !(Number(line.warrantyMonths) >= 1);
        return readOnly ? (
          <Text>{formatWarrantyMonths(line.warrantyMonths)}</Text>
        ) : (
          <InputNumber
            aria-label="Warranty (months)"
            size="small"
            min={1}
            max={2_147_483_647}
            precision={0}
            disabled={readOnly}
            value={line.warrantyMonths}
            status={hasError ? "error" : undefined}
            placeholder="e.g. 12"
            style={{ width: "100%" }}
            onChange={(val) =>
              updateLine(line.key, { ...line, warrantyMonths: val ?? undefined })
            }
          />
        );
      },
    },
    {
      title: "Total Amount",
      key: "totalAmount",
      width: 130,
      align: "right",
      render: (_, { line }) => {
        const lineTotals = computeQuotationLineTotal(line, { unitPriceIncludesGst });
        return (
          <Text strong style={{ whiteSpace: "nowrap" }}>
            {formatCurrency(lineTotals.total, currency)}
          </Text>
        );
      },
    },
  ];

  const grandTotal = totals.grandTotal;

  return (
    <Space direction="vertical" size={20} style={{ width: "100%" }}>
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
        <Text type="secondary" style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
          Pricing basis: {pricingConfig.rankingAmountLabel}
        </Text>
        <Table
          bordered
          size="small"
          pagination={false}
          scroll={{ x: "max-content" }}
          dataSource={lineTableRows}
          columns={lineTableColumns}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={5} align="right">
                <Text strong>Gross Total</Text>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="right">
                <Text strong style={{ fontSize: 15, color: "#701a40", whiteSpace: "nowrap" }}>
                  {formatCurrency(grandTotal, currency)}
                </Text>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          )}
        />
      </Card>

          <Card
            title="Commercial terms"
            style={{ borderRadius: 12 }}
            styles={{ header: { borderBottom: "1px solid #f0f0f0" } }}
          >
            <Form form={form} layout="vertical" disabled={readOnly} onValuesChange={onFormChange}>
              <Row gutter={[16, 0]}>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item
                    name="deliveryLeadDays"
                    label="Delivery lead (days)"
                    required={!readOnly}
                    rules={[{ required: !readOnly, message: "Required" }]}
                  >
                    <InputNumber min={1} max={2_147_483_647} precision={0} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item
                    name="paymentTerms"
                    label="Payment terms"
                    required={!readOnly}
                    rules={[{ required: !readOnly, message: "Required" }]}
                  >
                    <Select options={PAYMENT_TERMS.map((v) => ({ value: v, label: v }))} />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item
                    name="quoteValidUntil"
                    label="Quotation valid until"
                  >
                    <DatePicker
                      style={{ width: "100%" }}
                      format="DD MMM YYYY"
                      disabledDate={(date) => date && date.endOf("day").isBefore(dayjs().startOf("day"))}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12} md={6}>
                  <Form.Item
                    name="supportYears"
                    label="Support period (years)"
                  >
                    <InputNumber min={0} max={100} style={{ width: "100%" }} />
                  </Form.Item>
                </Col>
                <Col span={24}>
                  <Form.Item
                    name="commercialRemarks"
                    label="Commercial notes"
                  >
                    <Input.TextArea rows={2} maxLength={2000} showCount />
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

      {canSubmit && (
        <Card style={{ borderRadius: 12 }}>
          <Flex justify="space-between" align="center" wrap="wrap" gap={12}>
            <div>
              <Text strong style={{ fontSize: 16 }}>
                {comparisonTotalLabel}: {formatCurrency(grandTotal, currency)}
              </Text>
              {lastSavedAt && (
                <Text type="secondary" style={{ display: "block", fontSize: 12 }}>
                  Last saved {lastSavedAt}
                </Text>
              )}
            </div>
            <Space>
              {!isPriceRevisionMode && (
                <Button loading={submitting} onClick={onSaveDraft}>
                  {ownQuotation &&
                  ["SUBMITTED", "REVISED"].includes(ownQuotation.status)
                    ? "Save changes"
                    : "Save draft"}
                </Button>
              )}
              <Button
                type="primary"
                size="large"
                loading={submitting}
                onClick={isPriceRevisionMode ? onSubmitRevision : onSubmit}
                style={{ background: "#701a40", borderColor: "#701a40" }}
              >
                {isPriceRevisionMode
                  ? "Submit revised pricing"
                  : ownQuotation &&
                      ["SUBMITTED", "REVISED"].includes(ownQuotation.status)
                    ? "Submit revision"
                    : "Submit quotation"}
              </Button>
            </Space>
          </Flex>
        </Card>
      )}
    </Space>
  );
}

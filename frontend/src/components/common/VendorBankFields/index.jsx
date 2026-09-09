import React from "react";
import { Alert, Col, Form, Input, Row, Typography } from "antd";
import { BankOutlined } from "@ant-design/icons";

const { Text } = Typography;

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
const ACCOUNT_RE = /^[0-9]{9,18}$/;
const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/i;

export function validateVendorBankFields(data = {}) {
  const errors = {};
  const ifsc = String(data.bankIfscCode ?? "").trim();
  const account = String(data.bankAccountNumber ?? "").trim();
  const swift = String(data.bankSwiftCode ?? "").trim();

  if (ifsc && !IFSC_RE.test(ifsc)) {
    errors.bankIfscCode = "Enter a valid IFSC (e.g. HDFC0001234)";
  }
  if (account && !ACCOUNT_RE.test(account.replace(/\s/g, ""))) {
    errors.bankAccountNumber = "Account number should be 9–18 digits";
  }
  if (swift && !SWIFT_RE.test(swift)) {
    errors.bankSwiftCode = "Enter a valid SWIFT / BIC code";
  }
  return errors;
}

/**
 * Shared banking fields for buyer Create/Edit Vendor and Vendor Profile.
 */
export default function VendorBankFields({
  maskedAccount = null,
  optionalHint = true,
}) {
  return (
    <div className="vendor-bank-fields">
      {optionalHint ? (
        <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
          Optional now — add settlement details so payments and remittances
          are ready without a follow-up.
        </Text>
      ) : null}

      {maskedAccount ? (
        <Alert
          type="info"
          showIcon
          icon={<BankOutlined />}
          style={{ marginBottom: 16 }}
          title={`Saved account: ${maskedAccount}`}
          description="Leave Account number blank to keep the saved value. Enter a full number only to replace it."
        />
      ) : null}

      <Row gutter={[16, 0]}>
        <Col xs={24} md={12}>
          <Form.Item
            name="bankAccountHolder"
            label="Account holder name"
            extra="Usually the registered legal name"
          >
            <Input placeholder="As printed on the cheque / passbook" maxLength={200} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="bankName" label="Bank name">
            <Input placeholder="e.g. HDFC Bank" maxLength={120} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="bankAccountNumber"
            label="Account number"
            rules={[
              {
                validator: (_, value) => {
                  const v = String(value ?? "").replace(/\s/g, "");
                  if (!v) return Promise.resolve();
                  return ACCOUNT_RE.test(v)
                    ? Promise.resolve()
                    : Promise.reject(new Error("Account number should be 9–18 digits"));
                },
              },
            ]}
          >
            <Input.Password
              visibilityToggle
              placeholder={maskedAccount ? "Enter new number to replace" : "9–18 digits"}
              maxLength={40}
              autoComplete="off"
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="bankIfscCode"
            label="IFSC code"
            normalize={(value) =>
              String(value ?? "")
                .toUpperCase()
                .replace(/\s/g, "")
            }
            rules={[
              {
                validator: (_, value) => {
                  if (!value?.trim()) return Promise.resolve();
                  return IFSC_RE.test(value.trim())
                    ? Promise.resolve()
                    : Promise.reject(new Error("Invalid IFSC (e.g. HDFC0001234)"));
                },
              },
            ]}
          >
            <Input placeholder="HDFC0001234" maxLength={11} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item name="bankBranchName" label="Branch name">
            <Input placeholder="e.g. Bandra West" maxLength={120} />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item
            name="bankSwiftCode"
            label="SWIFT / BIC (optional)"
            normalize={(value) =>
              String(value ?? "")
                .toUpperCase()
                .replace(/\s/g, "")
            }
            rules={[
              {
                validator: (_, value) => {
                  if (!value?.trim()) return Promise.resolve();
                  return SWIFT_RE.test(value.trim())
                    ? Promise.resolve()
                    : Promise.reject(new Error("Invalid SWIFT / BIC code"));
                },
              },
            ]}
          >
            <Input placeholder="For international remittance" maxLength={11} />
          </Form.Item>
        </Col>
      </Row>
    </div>
  );
}

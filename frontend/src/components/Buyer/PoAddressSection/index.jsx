import React, { useEffect } from "react";
import { Card, Checkbox, Col, Form, Input, Row, Typography } from "antd";
import {
  BILLING_KEYS,
  SHIPPING_KEYS,
  billingValuesToShipping,
} from "@utils/buyer/poAddress";

const { Text } = Typography;

function AddressFields({ prefix, disabled = false }) {
  const company = `${prefix}CompanyName`;
  const contact = `${prefix}ContactName`;
  const phone = `${prefix}Phone`;
  const address = `${prefix}Address`;
  const city = `${prefix}City`;
  const state = `${prefix}State`;
  const pincode = `${prefix}Pincode`;
  const gst = `${prefix}GstNumber`;

  return (
    <>
      <Form.Item name={company} label="Company">
        <Input disabled={disabled} maxLength={200} placeholder="Company name" />
      </Form.Item>
      <Row gutter={12}>
        <Col xs={24} sm={12}>
          <Form.Item name={contact} label="Contact person">
            <Input disabled={disabled} maxLength={120} placeholder="POC name" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={12}>
          <Form.Item name={phone} label="Phone">
            <Input disabled={disabled} maxLength={30} placeholder="Contact phone" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name={address} label="Street address">
        <Input.TextArea
          disabled={disabled}
          rows={2}
          maxLength={500}
          placeholder="Building, street, area"
        />
      </Form.Item>
      <Row gutter={12}>
        <Col xs={24} sm={8}>
          <Form.Item name={city} label="City">
            <Input disabled={disabled} maxLength={100} placeholder="City" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          <Form.Item name={state} label="State">
            <Input disabled={disabled} maxLength={100} placeholder="State" />
          </Form.Item>
        </Col>
        <Col xs={24} sm={8}>
          <Form.Item name={pincode} label="PIN code">
            <Input disabled={disabled} maxLength={12} placeholder="PIN" />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item name={gst} label="GSTIN">
        <Input disabled={disabled} maxLength={15} placeholder="15-character GST number" />
      </Form.Item>
    </>
  );
}

export default function PoAddressSection({ form, disabled = false }) {
  const shippingSameAsBilling =
    Form.useWatch("shippingSameAsBilling", form) !== false;
  const billingSnapshot = Form.useWatch(BILLING_KEYS, form);

  useEffect(() => {
    if (!shippingSameAsBilling || !billingSnapshot) return;
    const current = form.getFieldsValue(SHIPPING_KEYS);
    const next = billingValuesToShipping(
      Object.fromEntries(BILLING_KEYS.map((key, index) => [key, billingSnapshot[index]])),
    );
    const changed = SHIPPING_KEYS.some((key) => current[key] !== next[key]);
    if (changed) form.setFieldsValue(next);
  }, [billingSnapshot, shippingSameAsBilling, form]);

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} lg={12}>
        <Card title="Bill to" style={{ borderRadius: 12, height: "100%" }}>
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
            Buyer company address on the purchase order.
          </Text>
          <AddressFields prefix="billing" disabled={disabled} />
        </Card>
      </Col>
      <Col xs={24} lg={12}>
        <Card
          title="Ship to"
          style={{ borderRadius: 12, height: "100%" }}
          extra={
            <Form.Item name="shippingSameAsBilling" valuePropName="checked" noStyle>
              <Checkbox disabled={disabled}>Same as bill to</Checkbox>
            </Form.Item>
          }
        >
          <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
            Delivery / consignee address. Prefills from the RFQ delivery location.
          </Text>
          <AddressFields prefix="shipping" disabled={disabled || shippingSameAsBilling} />
        </Card>
      </Col>
    </Row>
  );
}

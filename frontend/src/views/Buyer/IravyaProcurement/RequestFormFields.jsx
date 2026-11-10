import {
  Button,
  Card,
  Col,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  Row,
  Select,
  Typography,
} from "antd";
import { PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { UOM_OPTIONS } from "@constants/buyer";

const { Text } = Typography;
const { TextArea } = Input;

export default function RequestFormFields({ categories, catalogRows, industry, user }) {
  const form = Form.useFormInstance();
  return (
    <>
      <Card title="Request details" style={{ borderRadius: 12, marginBottom: 16 }}>
        <Form.Item name="industry" hidden rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="title" label="RFQ title" rules={[{ required: true, whitespace: true, min: 3, message: "Enter a title with at least 3 characters" }]}>
          <Input maxLength={200} placeholder="e.g. Office equipment for new branch" />
        </Form.Item>
      </Card>

      <Card title="Requested items" style={{ borderRadius: 12, marginBottom: 16 }}>
        <Form.List name="items">
          {(fields, { add, remove }) => (
            <Flex vertical gap={10}>
              {fields.map((field, index) => (
                <Card size="small" key={field.key} title={`Item ${index + 1}`} extra={fields.length > 1 ? <Button type="link" danger onClick={() => remove(field.name)}>Remove</Button> : null}>
                  <Row gutter={10}>
                    <Col xs={24} md={8}><Form.Item name={[field.name, "category"]} label="Category" rules={[{ required: true, message: "Choose a category" }]}><Select showSearch optionFilterProp="label" options={categories} placeholder={industry ? "Select category" : "Industry catalog is not configured"} disabled={!industry} onChange={() => form.setFieldValue(["items", field.name, "itemName"], undefined)} /></Form.Item></Col>
                    <Col xs={24} md={8}><Form.Item noStyle shouldUpdate={(previous, current) => previous.items?.[field.name]?.category !== current.items?.[field.name]?.category}>
                      {({ getFieldValue }) => {
                        const selectedCategory = getFieldValue(["items", field.name, "category"]);
                        const options = catalogRows.filter((row) => row.category === selectedCategory).map((row) => ({ value: row.item, label: row.item }));
                        return <Form.Item name={[field.name, "itemName"]} label="Item" rules={[{ required: true, message: "Choose an item from the selected category" }]}><Select showSearch optionFilterProp="label" options={options} placeholder="Select catalog item" disabled={!selectedCategory} /></Form.Item>;
                      }}
                    </Form.Item></Col>
                    <Col xs={12} md={4}><Form.Item name={[field.name, "quantity"]} label="Quantity" rules={[{ required: true, message: "Enter a quantity" }, { type: "number", min: 0.001, message: "Quantity must be greater than zero" }]}><InputNumber min={0.001} max={100000000} precision={3} style={{ width: "100%" }} /></Form.Item></Col>
                    <Col xs={12} md={4}><Form.Item name={[field.name, "unit"]} label="Unit" rules={[{ required: true }]}><Select options={UOM_OPTIONS.map((value) => ({ value, label: value }))} /></Form.Item></Col>
                    <Col span={24}><Form.Item name={[field.name, "specification"]} label="Specifications"><TextArea rows={2} maxLength={10000} showCount placeholder="Brand, model, dimensions, standards, or other requirements" /></Form.Item></Col>
                  </Row>
                </Card>
              ))}
              <Button icon={<PlusOutlined />} onClick={() => add({ quantity: 1, unit: "Nos" })}>Add another item</Button>
            </Flex>
          )}
        </Form.List>
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={15}>
          <Card
            title="Delivery address"
            style={{ height: "100%", borderRadius: 12 }}
            styles={{ body: { paddingTop: 12 } }}
          >
            <Text type="secondary" style={{ display: "block", marginBottom: 14, fontSize: 13 }}>
              Enter the ship-to contact and complete address for this request.
            </Text>
            <Form.Item name="deliveryCompany" label="Company / site" rules={[{ required: true, whitespace: true, message: "Enter the company or site name" }]}>
              <Input size="large" maxLength={150} placeholder="Company, office, or site name" />
            </Form.Item>
            <Row gutter={12}>
              <Col xs={24} sm={12}>
                <Form.Item name="deliveryContact" label="Contact person" rules={[{ required: true, whitespace: true, message: "Enter the on-site contact person" }]}>
                  <Input size="large" maxLength={120} placeholder="On-site contact" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="deliveryPhone" label="Phone" rules={[{ required: true, whitespace: true, message: "Enter a contact phone number" }, { pattern: /^\+?[\d\s().-]+$/, message: "Use digits and standard phone characters only" }, { validator: (_, value) => {
                  if (!value) return Promise.resolve();
                  const digits = value.replace(/\D/g, "").length;
                  return digits >= 7 && digits <= 15 ? Promise.resolve() : Promise.reject(new Error("Enter between 7 and 15 digits"));
                } }]}>
                  <Input size="large" maxLength={24} placeholder="e.g. +91 98765 43210" />
                </Form.Item>
              </Col>
            </Row>
            <Form.Item name="deliveryStreet" label="Street address" rules={[{ required: true, whitespace: true, message: "Enter the street address" }]}>
              <TextArea rows={2} maxLength={300} placeholder="Building, street, area" />
            </Form.Item>
            <Row gutter={12}>
              <Col xs={24} sm={8}>
                <Form.Item name="deliveryCity" label="City" rules={[{ required: true, whitespace: true, message: "Enter the city" }]}>
                  <Input size="large" maxLength={100} placeholder="City" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="deliveryState" label="State" rules={[{ required: true, whitespace: true, message: "Enter the state" }]}>
                  <Input size="large" maxLength={100} placeholder="State" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={8}>
                <Form.Item name="deliveryPincode" label="PIN code" rules={[{ required: true, message: "Enter the delivery PIN code" }, { pattern: /^\d{6}$/, message: "Enter a 6-digit PIN code" }]}>
                  <Input size="large" maxLength={6} inputMode="numeric" placeholder="6-digit PIN code" />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Col>
        <Col xs={24} lg={9}>
          <Card title="Schedule & instructions" style={{ height: "100%", borderRadius: 12 }} styles={{ body: { paddingTop: 12 } }}>
            <Form.Item name="requiredBy" label="Delivery date">
              <DatePicker style={{ width: "100%" }} disabledDate={(date) => date && date.isBefore(dayjs(), "day")} />
            </Form.Item>
            <Form.Item name="urgency" label="Urgency" rules={[{ required: true }]}>
              <Select options={[{ value: "STANDARD", label: "Standard" }, { value: "URGENT", label: "Urgent" }]} />
            </Form.Item>
            <Form.Item name="description" label="Request details">
              <TextArea rows={5} maxLength={10000} showCount placeholder="Delivery instructions, access notes, or other requirements" />
            </Form.Item>
          </Card>
        </Col>
      </Row>

      <Text type="secondary">Requester: {user?.name ?? "Current user"}</Text>
    </>
  );
}

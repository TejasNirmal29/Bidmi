import {
  Button,
  Card,
  Col,
  DatePicker,
  Flex,
  Form,
  Input,
  InputNumber,
  List,
  Row,
  Select,
  Typography,
  Upload,
} from "antd";
import { DeleteOutlined, InboxOutlined, PaperClipOutlined, PlusOutlined } from "@ant-design/icons";
import dayjs from "dayjs";
import { UOM_OPTIONS } from "@constants/buyer";

const { Text } = Typography;
const { TextArea } = Input;
const { Dragger } = Upload;

function formatFileSize(size = 0) {
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export default function RequestFormFields({ categories, catalogRows, industry, attachments, setAttachments, uploadAttachment, uploading, user }) {
  return (
    <>
      <Card title="Request details" style={{ borderRadius: 12, marginBottom: 16 }}>
        <Form.Item name="industry" hidden rules={[{ required: true }]}><Input /></Form.Item>
        <Form.Item name="title" label="Request title" rules={[{ required: true, min: 3 }]}>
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
                    <Col xs={24} md={8}><Form.Item name={[field.name, "category"]} label="Category" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={categories} placeholder={industry ? "Select category" : "Industry catalog is not configured"} disabled={!industry} /></Form.Item></Col>
                    <Col xs={24} md={8}><Form.Item noStyle shouldUpdate={(previous, current) => previous.items?.[field.name]?.category !== current.items?.[field.name]?.category}>
                      {({ getFieldValue }) => {
                        const selectedCategory = getFieldValue(["items", field.name, "category"]);
                        const options = catalogRows.filter((row) => row.category === selectedCategory).map((row) => ({ value: row.item, label: row.item }));
                        return <Form.Item name={[field.name, "itemName"]} label="Item" rules={[{ required: true }]}><Select showSearch optionFilterProp="label" options={options} placeholder="Select catalog item" disabled={!selectedCategory} /></Form.Item>;
                      }}
                    </Form.Item></Col>
                    <Col xs={12} md={4}><Form.Item name={[field.name, "quantity"]} label="Quantity" rules={[{ required: true }]}><InputNumber min={0.001} style={{ width: "100%" }} /></Form.Item></Col>
                    <Col xs={12} md={4}><Form.Item name={[field.name, "unit"]} label="Unit" rules={[{ required: true }]}><Select options={UOM_OPTIONS.map((value) => ({ value, label: value }))} /></Form.Item></Col>
                    <Col span={24}><Form.Item name={[field.name, "specification"]} label="Specifications"><Input maxLength={10000} placeholder="Brand, model, dimensions, standards, or other requirements" /></Form.Item></Col>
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
                <Form.Item name="deliveryContact" label="Contact person">
                  <Input size="large" maxLength={120} placeholder="On-site contact" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="deliveryPhone" label="Phone">
                  <Input size="large" maxLength={30} placeholder="Contact phone" />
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
                <Form.Item name="deliveryPincode" label="PIN code">
                  <Input size="large" maxLength={12} placeholder="PIN code" />
                </Form.Item>
              </Col>
            </Row>
          </Card>
        </Col>
        <Col xs={24} lg={9}>
          <Card title="Schedule & instructions" style={{ height: "100%", borderRadius: 12 }} styles={{ body: { paddingTop: 12 } }}>
            <Form.Item name="requiredBy" label="Required by">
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

      <Card title="Supporting files" style={{ borderRadius: 12, marginBottom: 16 }}>
        <Text type="secondary" style={{ display: "block", marginBottom: 12 }}>
          Add a quote, specification, image, or other file to help the procurement team review this request.
        </Text>
        <Dragger
          multiple
          maxCount={10}
          accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.xls,.xlsx,.zip"
          beforeUpload={uploadAttachment}
          showUploadList={false}
          disabled={uploading || attachments.length >= 10}
          style={{ borderRadius: 10, padding: "10px 12px" }}
        >
          <p className="ant-upload-drag-icon" style={{ marginBottom: 8 }}>
            <InboxOutlined style={{ color: "var(--primary)", fontSize: 28 }} />
          </p>
          <p className="ant-upload-text" style={{ marginBottom: 4 }}>
            {uploading ? "Uploading file…" : attachments.length >= 10 ? "File limit reached" : "Drop files here or click to browse"}
          </p>
          <p className="ant-upload-hint" style={{ margin: 0 }}>
            PDF, JPG, PNG, WebP, Word, Excel, or ZIP · Up to 10 files · 10 MB per file
          </p>
        </Dragger>
        {attachments.length > 0 && (
          <List
            style={{ marginTop: 14 }}
            size="small"
            bordered
            dataSource={attachments}
            renderItem={(file, index) => (
              <List.Item
                key={`${file.fileUrl}-${index}`}
                actions={[
                  <Button
                    key="remove"
                    type="text"
                    danger
                    size="small"
                    aria-label={`Remove ${file.displayName}`}
                    icon={<DeleteOutlined />}
                    onClick={() => setAttachments((current) => current.filter((_, currentIndex) => currentIndex !== index))}
                  >
                    Remove
                  </Button>,
                ]}
              >
                <Flex align="center" gap={10} style={{ minWidth: 0 }}>
                  <PaperClipOutlined style={{ color: "var(--primary)" }} />
                  <div style={{ minWidth: 0 }}>
                    <Text ellipsis style={{ display: "block", maxWidth: 460 }}>{file.displayName}</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>{formatFileSize(file.fileSizeBytes)}</Text>
                  </div>
                </Flex>
              </List.Item>
            )}
          />
        )}
      </Card>
      <Text type="secondary">Requester: {user?.name ?? "Current user"}</Text>
    </>
  );
}

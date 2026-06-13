import React, { useState } from "react";
import {
  Form,
  Input,
  Select,
  Button,
  Card,
  Row,
  Col,
  Divider,
  Typography,
  Space,
  Tag,
} from "antd";
import {
  ThunderboltOutlined,
  UserOutlined,
  PlusOutlined,
  InfoCircleOutlined,
} from "@ant-design/icons";

const { Title, Text } = Typography;
const { TextArea } = Input;
const ACCENT_BLUE = "#2874f0";

export default function TicketForm({
  onFinish,
  loading,
  isAdmin,
  serviceOptions,
  branchOptions,
  loadingOptions,
}) {
  const [form] = Form.useForm();
  const [showOtherService, setShowOtherService] = useState(false);

  const handleServiceChange = (value, option) => {
    const isOther = option?.label?.toLowerCase?.().includes("other");
    setShowOtherService(Boolean(isOther));

    if (!isOther) {
      form.setFieldsValue({ otherService: undefined });
    }
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={onFinish}
      size="large"
      requiredMark="optional"
      initialValues={{ priority: "MEDIUM" }}
    >
      <Card
        bordered={false}
        style={{ borderRadius: 20, boxShadow: "0 4px 20px rgba(0,0,0,0.05)" }}
      >
        {/* SECTION 1: ISSUE DETAILS */}
        <Space style={{ marginBottom: 20 }}>
          <div
            style={{
              background: "#701a40",
              padding: "8px",
              borderRadius: 8,
              display: "flex",
            }}
          >
            <ThunderboltOutlined style={{ color: "#fff" }} />
          </div>
          <Title level={4} style={{ margin: 0 }}>
            Issue Specification
          </Title>
        </Space>

        <Row gutter={[24, 0]}>
          <Col span={24}>
            <Form.Item
              name="issueBrief"
              label={<Text strong>Brief Summary</Text>}
              rules={[{ required: true }, { min: 5 }]}
            >
              <Input placeholder="e.g., HVAC system showing Error 404" />
            </Form.Item>
          </Col>

          <Col xs={24} md={12}>
            <Form.Item
              name="serviceCatalogId"
              label={<Text strong>Category</Text>}
              rules={[{ required: true }]}
            >
              <Select
                placeholder="Select service type"
                loading={loadingOptions}
                showSearch
                options={serviceOptions}
                onChange={handleServiceChange}
              />
            </Form.Item>
          </Col>

          <Col xs={24} md={12}>
            <Form.Item name="priority" label={<Text strong>Urgency</Text>}>
              <Select
                options={[
                  { label: <Tag color="success">Low</Tag>, value: "LOW" },
                  { label: <Tag color="warning">Medium</Tag>, value: "MEDIUM" },
                  { label: <Tag color="error">High</Tag>, value: "HIGH" },
                ]}
              />
            </Form.Item>
          </Col>

          {showOtherService && (
            <Col span={24}>
              <Form.Item
                name="otherService"
                label={<Text strong>Specify Other Service</Text>}
                rules={[
                  {
                    required: true,
                    message: "Please specify the service name",
                  },
                  { min: 2, message: "Minimum 2 characters required" },
                ]}
                extra="Since you selected 'Others', please define the specific requirement."
              >
                <Input
                  placeholder="e.g., Furniture Repair, Pest Control, etc."
                  prefix={<InfoCircleOutlined style={{ color: ACCENT_BLUE }} />}
                />
              </Form.Item>
            </Col>
          )}

          {/* Render branch selection ONLY for Super Admin */}
          {isAdmin && (
            <Col span={24}>
              <Form.Item
                name="branchId"
                label={<Text strong>Assign to Branch</Text>}
                rules={[{ required: true }]}
              >
                <Select
                  placeholder="Select branch location"
                  loading={loadingOptions}
                  showSearch
                  optionFilterProp="label"
                  options={branchOptions}
                />
              </Form.Item>
            </Col>
          )}

          <Col span={24}>
            <Form.Item
              name="description"
              label={<Text strong>Detailed Description</Text>}
              rules={[{ required: true, min: 10 }]}
            >
              <TextArea
                rows={4}
                placeholder="Provide specific details..."
                showCount
              />
            </Form.Item>
          </Col>
        </Row>

        <Divider style={{ margin: "24px 0" }} />

        {/* SECTION 2: POC DETAILS */}
        <Space style={{ marginBottom: 12 }}>
          <UserOutlined />
          <Title level={4} style={{ margin: 0 }}>
            On-site Contact
          </Title>
        </Space>

        <Row gutter={[16, 16]}>
          <Col xs={24} md={8}>
            <Form.Item
              name={["poc", "name"]}
              label="Name"
              rules={[{ required: true }]}
            >
              <Input placeholder="Contact Person" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name={["poc", "email"]}
              label="Email"
              rules={[{ required: true, type: "email" }]}
            >
              <Input placeholder="email@company.com" />
            </Form.Item>
          </Col>
          <Col xs={24} md={8}>
            <Form.Item
              name={["poc", "phone"]}
              label="Phone"
              rules={[{ required: true, pattern: /^[6-9]\d{9}$/ }]}
            >
              <Input addonBefore="+91" placeholder="Phone Number" />
            </Form.Item>
          </Col>
        </Row>

        <div
          style={{
            marginTop: 32,
            display: "flex",
            justifyContent: "flex-end",
            gap: 12,
          }}
        >
          <Button
            type="primary"
            htmlType="submit"
            loading={loading}
            icon={<PlusOutlined />}
            style={{ background: "#701a40", borderColor: "#701a40" }}
          >
            Submit Ticket
          </Button>
        </div>
      </Card>
    </Form>
  );
}

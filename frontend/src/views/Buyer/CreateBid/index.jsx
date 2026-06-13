import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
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
  Steps,
  Switch,
  Typography,
} from "antd";
import {
  ArrowLeftOutlined,
  CheckOutlined,
  DeleteOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import {
  BUYER_ROUTES,
  CURRENCIES,
  DEPARTMENTS,
  RFQ_CATEGORIES,
  TIMER_UNITS,
  UOM_OPTIONS,
} from "@constants/buyer";
import {
  useCreateRfqMutation,
  useListVendorsQuery,
} from "@redux/features/bid/bidApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useDebouncedValue from "@hooks/useDebouncedValue";
import { buildCreateRfqPayload } from "@utils/buyer/format";
import { validateCreateRfqForm } from "@utils/buyer/validation";
import Helpers from "@helpers/common";

const { TextArea } = Input;
const { Text } = Typography;

const STEPS = [
  { title: "Basic Info" },
  { title: "Vendors" },
  { title: "Line Items" },
  { title: "Options" },
  { title: "Review" },
];

const defaultLineItem = () => ({
  key: Date.now(),
  lineCode: "",
  name: "",
  description: "",
  quantity: 1,
  uom: "Unit",
});

export default function CreateBid() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { skipQuery, canCreateRfq } = useBuyerAuth();
  const [step, setStep] = useState(0);
  const [vendorSearch, setVendorSearch] = useState("");
  const debouncedVendorSearch = useDebouncedValue(vendorSearch);
  const [selectedVendorIds, setSelectedVendorIds] = useState([]);
  const [lineItems, setLineItems] = useState([defaultLineItem()]);
  const [form, setForm] = useState({
    title: "",
    description: "",
    category: RFQ_CATEGORIES[0],
    requestingDept: DEPARTMENTS[0],
    projectReference: "",
    currency: "INR",
    deliveryLocation: "",
    submissionDeadline: null,
    expectedDelivery: null,
    allowQuotationRevisions: true,
    allowClarifications: true,
    isBlindBidding: false,
    isMultiRoundNegotiation: false,
    requireTechnicalBid: false,
    timerDurationValue: 7,
    timerDurationUnit: "DAYS",
  });

  const { data: vendorsData, isLoading: vendorsLoading } = useListVendorsQuery(
    { limit: 100, search: debouncedVendorSearch || undefined },
    { skip: skipQuery },
  );
  const [createRfq, { isLoading: creating }] = useCreateRfqMutation();

  const vendors = vendorsData?.data ?? [];

  const setField = (key, value) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const toggleVendor = (id) => {
    setSelectedVendorIds((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  };

  const validationErrors = useMemo(
    () =>
      validateCreateRfqForm(
        form,
        lineItems.filter((item) => item.name?.trim()),
        selectedVendorIds,
      ),
    [form, lineItems, selectedVendorIds],
  );

  const stepValidators = useMemo(
    () => [
      () => form.title.trim().length >= 5 && form.submissionDeadline,
      () => selectedVendorIds.length > 0,
      () =>
        lineItems.some(
          (item) => item.name?.trim() && item.name.trim().length >= 2,
        ),
      () => true,
      () => validationErrors.length === 0,
    ],
    [form, selectedVendorIds, lineItems, validationErrors],
  );

  const canProceed = stepValidators[step]();

  const handleCreate = async () => {
    if (!canCreateRfq) {
      notify("error", {
        message: "Permission denied",
        description: "Your account cannot create RFQs.",
      });
      return;
    }

    if (validationErrors.length) {
      notify("error", {
        message: "Validation failed",
        description: validationErrors[0],
      });
      return;
    }

    try {
      const payload = buildCreateRfqPayload(
        form,
        lineItems.filter((item) => item.name?.trim()),
        selectedVendorIds,
      );
      const result = await createRfq(payload).unwrap();
      notify("success", {
        message: "RFQ Created",
        description: `${result.rfqCode ?? "Draft RFQ"} saved successfully.`,
      });
      navigate(BUYER_ROUTES.bidDetail(result.id));
    } catch (error) {
      notify("error", {
        message: "Create failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  const renderBasicInfo = () => (
    <Card title="RFQ Details" style={{ borderRadius: 12 }}>
      <Row gutter={[16, 8]}>
        <Col span={24}>
          <Form.Item label="RFQ Title" required>
            <Input
              value={form.title}
              onChange={(e) => setField("title", e.target.value)}
              placeholder="e.g. Server Hardware Procurement Q3 2026"
              size="large"
            />
          </Form.Item>
        </Col>
        <Col span={24}>
          <Form.Item label="Description">
            <TextArea
              rows={3}
              value={form.description}
              onChange={(e) => setField("description", e.target.value)}
              placeholder="Detailed requirements..."
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Category" required>
            <Select
              value={form.category}
              onChange={(v) => setField("category", v)}
              options={RFQ_CATEGORIES.map((c) => ({ value: c, label: c }))}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Department" required>
            <Select
              value={form.requestingDept}
              onChange={(v) => setField("requestingDept", v)}
              options={DEPARTMENTS.map((d) => ({ value: d, label: d }))}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={8}>
          <Form.Item label="Currency">
            <Select
              value={form.currency}
              onChange={(v) => setField("currency", v)}
              options={CURRENCIES.map((c) => ({ value: c, label: c }))}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Project Reference">
            <Input
              value={form.projectReference}
              onChange={(e) => setField("projectReference", e.target.value)}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Delivery Location">
            <Input
              value={form.deliveryLocation}
              onChange={(e) => setField("deliveryLocation", e.target.value)}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Submission Deadline" required>
            <DatePicker
              style={{ width: "100%" }}
              value={form.submissionDeadline}
              onChange={(v) => setField("submissionDeadline", v)}
              disabledDate={(d) => d && d < dayjs().startOf("day")}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="Expected Delivery">
            <DatePicker
              style={{ width: "100%" }}
              value={form.expectedDelivery}
              onChange={(v) => setField("expectedDelivery", v)}
            />
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );

  const renderVendors = () => (
    <Card
      title="Invite Vendors"
      loading={vendorsLoading}
      style={{ borderRadius: 12 }}
      extra={<Text type="secondary">{selectedVendorIds.length} selected</Text>}
    >
      <Input.Search
        placeholder="Search vendors..."
        value={vendorSearch}
        onChange={(e) => setVendorSearch(e.target.value)}
        onSearch={setVendorSearch}
        style={{ marginBottom: 16 }}
        allowClear
      />
      <Space direction="vertical" style={{ width: "100%" }} size={8}>
        {vendors.length === 0 ? (
          <Alert type="info" message="No active vendors found." showIcon />
        ) : (
          vendors.map((vendor) => (
            <Card
              key={vendor.id}
              size="small"
              hoverable
              onClick={() => toggleVendor(vendor.id)}
              style={{
                borderColor: selectedVendorIds.includes(vendor.id)
                  ? "#1677ff"
                  : undefined,
                background: selectedVendorIds.includes(vendor.id)
                  ? "#e6f4ff"
                  : undefined,
              }}
            >
              <Flex justify="space-between" align="center">
                <Space>
                  <span onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selectedVendorIds.includes(vendor.id)}
                      onChange={() => toggleVendor(vendor.id)}
                    />
                  </span>
                  <div>
                    <Text strong>{vendor.tradingName}</Text>
                    <br />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {vendor.vendorCode} · {vendor.supplyCategory}
                      {vendor.city ? ` · ${vendor.city}` : ""}
                    </Text>
                  </div>
                </Space>
                <Text type="secondary">★ {vendor.rating ?? "—"}</Text>
              </Flex>
            </Card>
          ))
        )}
      </Space>
    </Card>
  );

  const renderLineItems = () => (
    <Card title="Line Items" style={{ borderRadius: 12 }}>
      <Space direction="vertical" style={{ width: "100%" }} size={12}>
        {lineItems.map((item, index) => (
          <Card key={item.key} size="small" style={{ background: "#fafafa" }}>
            <Flex justify="space-between" style={{ marginBottom: 12 }}>
              <Text strong>Item {index + 1}</Text>
              {lineItems.length > 1 && (
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() =>
                    setLineItems((prev) =>
                      prev.filter((row) => row.key !== item.key),
                    )
                  }
                />
              )}
            </Flex>
            <Row gutter={[12, 12]}>
              <Col xs={24} md={4}>
                <Input
                  placeholder="Code"
                  value={item.lineCode}
                  onChange={(e) =>
                    setLineItems((prev) =>
                      prev.map((row) =>
                        row.key === item.key
                          ? { ...row, lineCode: e.target.value }
                          : row,
                      ),
                    )
                  }
                />
              </Col>
              <Col xs={24} md={8}>
                <Input
                  placeholder="Item name *"
                  value={item.name}
                  onChange={(e) =>
                    setLineItems((prev) =>
                      prev.map((row) =>
                        row.key === item.key
                          ? { ...row, name: e.target.value }
                          : row,
                      ),
                    )
                  }
                />
              </Col>
              <Col xs={24} md={6}>
                <InputNumber
                  min={0.01}
                  style={{ width: "100%" }}
                  value={item.quantity}
                  onChange={(v) =>
                    setLineItems((prev) =>
                      prev.map((row) =>
                        row.key === item.key ? { ...row, quantity: v } : row,
                      ),
                    )
                  }
                />
              </Col>
              <Col xs={24} md={6}>
                <Select
                  style={{ width: "100%" }}
                  value={item.uom}
                  onChange={(v) =>
                    setLineItems((prev) =>
                      prev.map((row) =>
                        row.key === item.key ? { ...row, uom: v } : row,
                      ),
                    )
                  }
                  options={UOM_OPTIONS.map((u) => ({ value: u, label: u }))}
                />
              </Col>
              <Col span={24}>
                <Input
                  placeholder="Description"
                  value={item.description}
                  onChange={(e) =>
                    setLineItems((prev) =>
                      prev.map((row) =>
                        row.key === item.key
                          ? { ...row, description: e.target.value }
                          : row,
                      ),
                    )
                  }
                />
              </Col>
            </Row>
          </Card>
        ))}
        <Button
          type="dashed"
          block
          icon={<PlusOutlined />}
          onClick={() => setLineItems((prev) => [...prev, defaultLineItem()])}
        >
          Add Line Item
        </Button>
      </Space>
    </Card>
  );

  const renderOptions = () => (
    <Card title="Procurement Options" style={{ borderRadius: 12 }}>
      <Row gutter={[16, 16]}>
        {[
          ["allowQuotationRevisions", "Allow vendor revisions"],
          ["allowClarifications", "Allow clarifications"],
          ["isBlindBidding", "Blind bidding"],
          ["isMultiRoundNegotiation", "Multi-round negotiation"],
          ["requireTechnicalBid", "Require technical bid"],
        ].map(([key, label]) => (
          <Col xs={24} md={12} key={key}>
            <Flex justify="space-between" align="center">
              <Text>{label}</Text>
              <Switch checked={form[key]} onChange={(v) => setField(key, v)} />
            </Flex>
          </Col>
        ))}
        <Col xs={24} md={12}>
          <Form.Item label="Bidding timer">
            <Space.Compact style={{ width: "100%" }}>
              <InputNumber
                min={1}
                value={form.timerDurationValue}
                onChange={(v) => setField("timerDurationValue", v)}
                style={{ width: "40%" }}
              />
              <Select
                value={form.timerDurationUnit}
                onChange={(v) => setField("timerDurationUnit", v)}
                style={{ width: "60%" }}
                options={TIMER_UNITS}
              />
            </Space.Compact>
          </Form.Item>
        </Col>
      </Row>
    </Card>
  );

  const renderReview = () => (
    <Space direction="vertical" style={{ width: "100%" }} size={16}>
      {validationErrors.length > 0 && (
        <Alert
          type="error"
          showIcon
          message="Please fix the following before creating the RFQ."
          description={
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {validationErrors.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
          }
        />
      )}
      <Card title="Summary" style={{ borderRadius: 12 }}>
        <Row gutter={[16, 8]}>
          <Col span={12}>
            <Text type="secondary">Title</Text>
            <div>{form.title}</div>
          </Col>
          <Col span={12}>
            <Text type="secondary">Category</Text>
            <div>
              {form.category} · {form.requestingDept}
            </div>
          </Col>
          <Col span={12}>
            <Text type="secondary">Vendors</Text>
            <div>{selectedVendorIds.length} invited</div>
          </Col>
          <Col span={12}>
            <Text type="secondary">Line items</Text>
            <div>{lineItems.filter((i) => i.name?.trim()).length} items</div>
          </Col>
        </Row>
      </Card>
    </Space>
  );

  const stepContent = [
    renderBasicInfo,
    renderVendors,
    renderLineItems,
    renderOptions,
    renderReview,
  ];

  if (!canCreateRfq && !skipQuery) {
    return (
      <AppLayout>
        <PageShell
          title="Create Bid"
          subtitle="You do not have permission to create RFQs"
          backPath={BUYER_ROUTES.allBids}
        >
          <Alert
            type="warning"
            showIcon
            message="Viewer accounts can browse bids but cannot create new RFQs."
          />
        </PageShell>
      </AppLayout>
    );
  }

  return (
    <AppLayout>
      <PageShell
        title="Create Bid"
        subtitle="Create a new RFQ and invite vendors"
        backPath={BUYER_ROUTES.allBids}
      >
        <Steps
          current={step}
          items={STEPS}
          style={{ marginBottom: 24 }}
          onChange={(s) => s < step && setStep(s)}
        />

        {stepContent[step]()}

        <Flex justify="space-between" style={{ marginTop: 24 }}>
          <Button
            icon={<ArrowLeftOutlined />}
            disabled={step === 0}
            onClick={() => setStep((s) => s - 1)}
          >
            Previous
          </Button>
          {step < STEPS.length - 1 ? (
            <Button
              type="primary"
              disabled={!canProceed}
              onClick={() => setStep((s) => s + 1)}
            >
              Next
            </Button>
          ) : (
            <Button
              type="primary"
              icon={<CheckOutlined />}
              loading={creating}
              disabled={validationErrors.length > 0}
              onClick={handleCreate}
            >
              Create RFQ
            </Button>
          )}
        </Flex>
      </PageShell>
    </AppLayout>
  );
}

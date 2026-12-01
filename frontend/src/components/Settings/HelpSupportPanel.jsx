import React, { useMemo, useState } from "react";
import {
  Button,
  Card,
  Col,
  Collapse,
  Form,
  Input,
  Rate,
  Row,
  Space,
  Typography,
  message,
} from "antd";
import {
  BugOutlined,
  CheckOutlined,
  CustomerServiceOutlined,
  ExportOutlined,
  MailOutlined,
  MessageOutlined,
  PhoneOutlined,
  QuestionCircleOutlined,
  SearchOutlined,
  StarOutlined,
  VideoCameraOutlined,
} from "@ant-design/icons";
import YouTubeVideosPanel from "./YouTubeVideosPanel";

const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;

const FAQ_CATEGORIES = [
  { key: "all", label: "All questions" },
  { key: "getting-started", label: "Getting started" },
  { key: "bids", label: "Bids & RFQs" },
  { key: "vendors", label: "Vendors & POs" },
  { key: "security", label: "Account & security" },
];

const FAQ_DATA = [
  {
    key: "1",
    category: "getting-started",
    question: "How do I sign in to BidMI?",
    answer:
      "Use your registered organization email and password on the BidMI login page. If MFA is enabled for your organization, enter the 6-digit code from your authenticator app.",
  },
  {
    key: "2",
    category: "getting-started",
    question: "Why can't I see a page or action in BidMI?",
    answer:
      "Access to modules and actions depends on your assigned role and organization plan. Contact your organization admin if you need additional permissions.",
  },
  {
    key: "3",
    category: "bids",
    question: "How do I create and publish a new Bid / RFQ?",
    answer:
      "Go to Create Bid from the home dashboard, fill in your requirement details, line items, and deadline, then publish it to invite vendors.",
  },
  {
    key: "4",
    category: "vendors",
    question: "How do I invite or manage vendors?",
    answer:
      "Open the Vendors module from the home dashboard to add, review, or invite suppliers to your organization's vendor directory.",
  },
  {
    key: "5",
    category: "vendors",
    question: "How do Purchase Orders and billing plans work?",
    answer:
      "Approved bids can be converted into Purchase Orders. You can view your current subscription, usage limits, and invoices under Settings → Plan & usage.",
  },
  {
    key: "6",
    category: "security",
    question: "How do I enable Two-Factor Authentication (MFA)?",
    answer:
      "Open Settings → Security to enroll an authenticator app and generate backup codes for your account.",
  },
];

const FEEDBACK_TYPES = [
  { key: "idea", label: "Share an idea", icon: <StarOutlined /> },
  { key: "bug", label: "Report a problem", icon: <BugOutlined /> },
  { key: "general", label: "General feedback", icon: <MessageOutlined /> },
];

function SectionHeader({ badgeIcon, badgeText, title, subtitle }) {
  return (
    <div style={{ marginBottom: 20 }}>
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "4px 12px",
          borderRadius: 999,
          background: "#fdf2f6",
          color: "#701a40",
          fontSize: 12,
          fontWeight: 600,
          marginBottom: 10,
        }}
      >
        {badgeIcon}
        {badgeText}
      </span>
      <Title level={2} style={{ margin: "0 0 4px 0", fontWeight: 700 }}>
        {title}
      </Title>
      <Text type="secondary">{subtitle}</Text>
    </div>
  );
}

function FeedbackReviewsTab({ onNavigate }) {
  const [form] = Form.useForm();
  const [feedbackType, setFeedbackType] = useState("idea");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (values) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          type: feedbackType,
          rating: values.rating ?? null,
          subject: values.subject,
          details: values.details,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        message.error(data?.message || "Failed to submit feedback. Please try again.");
        return;
      }
      message.success(data?.message || "Thank you for your feedback! Our team will review it.");
      form.resetFields();
    } catch {
      message.error("Network error while submitting feedback. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <SectionHeader
        badgeIcon={<StarOutlined />}
        badgeText="We're listening"
        title="Feedback & Reviews"
        subtitle="Tell us what is working well or how we can make Iravya better for your team."
      />

      <Row gutter={[20, 20]}>
        <Col xs={24} lg={16}>
          <Card style={{ borderRadius: 16, border: "1px solid #eceef2" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 10,
                  background: "#701a40",
                  color: "#ffffff",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 18,
                }}
              >
                <MessageOutlined />
              </div>
              <div>
                <Title level={5} style={{ margin: 0 }}>
                  Share your feedback
                </Title>
                <Text type="secondary" style={{ fontSize: 13 }}>
                  A little detail helps us understand what matters to you.
                </Text>
              </div>
            </div>

            <Form form={form} layout="vertical" onFinish={handleSubmit}>
              <Form.Item label="What would you like to share?">
                <Space wrap>
                  {FEEDBACK_TYPES.map((item) => {
                    const active = feedbackType === item.key;
                    return (
                      <Button
                        key={item.key}
                        icon={item.icon}
                        onClick={() => setFeedbackType(item.key)}
                        style={{
                          borderRadius: 10,
                          borderColor: active ? "#701a40" : "#d9d9d9",
                          color: active ? "#701a40" : "#374151",
                          background: active ? "#fdf2f6" : "#ffffff",
                          fontWeight: active ? 600 : 400,
                        }}
                      >
                        {item.label}
                        {active && <CheckOutlined style={{ marginLeft: 6, fontSize: 12 }} />}
                      </Button>
                    );
                  })}
                </Space>
              </Form.Item>

              <Form.Item name="rating" label="How would you rate your experience? (optional)">
                <Rate />
              </Form.Item>

              <Form.Item
                name="subject"
                label="Subject"
                rules={[{ required: true, message: "Please enter a short summary" }]}
              >
                <Input placeholder="A short summary" style={{ borderRadius: 10 }} />
              </Form.Item>

              <Form.Item
                name="details"
                label="Your feedback"
                rules={[{ required: true, message: "Please enter your feedback" }]}
              >
                <TextArea
                  rows={4}
                  placeholder="Share what happened, what you expected, or what would make your experience better..."
                  style={{ borderRadius: 10 }}
                />
              </Form.Item>

              <Button
                type="primary"
                htmlType="submit"
                loading={submitting}
                style={{
                  background: "#701a40",
                  borderColor: "#701a40",
                  borderRadius: 10,
                  paddingInline: 20,
                }}
              >
                Submit Feedback
              </Button>
            </Form>
          </Card>
        </Col>

        <Col xs={24} lg={8}>
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Card
              style={{
                borderRadius: 16,
                background: "#6b1339",
                border: "none",
                color: "#ffffff",
              }}
            >
              <Title level={5} style={{ color: "#ffffff", marginTop: 0 }}>
                Your feedback moves us forward
              </Title>
              <Paragraph style={{ color: "rgba(255,255,255,0.85)", fontSize: 13 }}>
                Your ideas and comments help us make procurement simpler for every team.
              </Paragraph>
              <Space direction="vertical" size={8} style={{ color: "rgba(255,255,255,0.92)", fontSize: 13 }}>
                <div>
                  <CheckOutlined style={{ marginRight: 8 }} />
                  Tell us which page or feature you used.
                </div>
                <div>
                  <CheckOutlined style={{ marginRight: 8 }} />
                  For a problem, include the steps that led to it.
                </div>
                <div>
                  <CheckOutlined style={{ marginRight: 8 }} />
                  Share what outcome you expected.
                </div>
              </Space>
            </Card>

            <Card style={{ borderRadius: 16, border: "1px solid #eceef2" }}>
              <Title level={5} style={{ marginTop: 0, marginBottom: 6 }}>
                Need help right now?
              </Title>
              <Text type="secondary" style={{ fontSize: 13, display: "block", marginBottom: 12 }}>
                For account, access, or procurement questions, explore our FAQs or speak with an expert.
              </Text>
              <Space size={12}>
                <Button type="link" style={{ padding: 0, color: "#701a40" }} onClick={() => onNavigate("faq")}>
                  FAQs
                </Button>
                <Text type="secondary">·</Text>
                <Button type="link" style={{ padding: 0, color: "#701a40" }} onClick={() => onNavigate("expert")}>
                  Talk to an Expert
                </Button>
              </Space>
            </Card>
          </Space>
        </Col>
      </Row>
    </div>
  );
}

function FaqTab() {
  const [category, setCategory] = useState("all");
  const [search, setSearch] = useState("");

  const filteredFaqs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FAQ_DATA.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.answer.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  return (
    <div>
      <SectionHeader
        badgeIcon={<QuestionCircleOutlined />}
        badgeText="Help & support"
        title="Frequently Asked Questions"
        subtitle="Browse answers to common questions about using BidMI."
      />

      <Card style={{ borderRadius: 16, border: "1px solid #eceef2" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: "#701a40",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 18,
              }}
            >
              <QuestionCircleOutlined />
            </div>
            <div>
              <Title level={5} style={{ margin: 0 }}>
                BidMI FAQs
              </Title>
              <Text type="secondary" style={{ fontSize: 13 }}>
                Answers for common tasks and account questions.
              </Text>
            </div>
          </div>

          <Input
            prefix={<SearchOutlined style={{ color: "#9ca3af" }} />}
            placeholder="Search FAQs"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            allowClear
            style={{ width: 240, borderRadius: 10 }}
          />
        </div>

        <Space wrap style={{ marginBottom: 16 }}>
          {FAQ_CATEGORIES.map((cat) => {
            const active = category === cat.key;
            return (
              <Button
                key={cat.key}
                size="small"
                onClick={() => setCategory(cat.key)}
                style={{
                  borderRadius: 999,
                  paddingInline: 14,
                  height: 32,
                  background: active ? "#701a40" : "#ffffff",
                  borderColor: active ? "#701a40" : "#e5e7eb",
                  color: active ? "#ffffff" : "#4b5563",
                  fontWeight: active ? 600 : 400,
                }}
              >
                {cat.label}
              </Button>
            );
          })}
        </Space>

        <Collapse
          accordion
          items={filteredFaqs.map((item) => ({
            key: item.key,
            label: (
              <span style={{ fontWeight: 600, color: "#111827" }}>
                <QuestionCircleOutlined style={{ color: "#701a40", marginRight: 8 }} />
                {item.question}
              </span>
            ),
            children: <Text type="secondary">{item.answer}</Text>,
          }))}
        />
      </Card>
    </div>
  );
}

function TalkToExpertTab() {
  return (
    <div>
      <SectionHeader
        badgeIcon={<CustomerServiceOutlined />}
        badgeText="Help & support"
        title="Talk to an Expert"
        subtitle="Contact the Racca Infotech support team for help with BidMI."
      />

      <Card style={{ borderRadius: 16, border: "1px solid #eceef2" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
          <div
            style={{
              width: 40,
              height: 40,
              borderRadius: 10,
              background: "#701a40",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
            }}
          >
            <CustomerServiceOutlined />
          </div>
          <div>
            <Title level={5} style={{ margin: 0 }}>
              Contact support
            </Title>
            <Text type="secondary" style={{ fontSize: 13 }}>
              Choose phone or email and our team will help you.
            </Text>
          </div>
        </div>

        <Row gutter={[16, 16]}>
          <Col xs={24} md={12}>
            <Card style={{ borderRadius: 14, border: "1px solid #eceef2", height: "100%" }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "#fdf2f6",
                  color: "#701a40",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 12,
                }}
              >
                <PhoneOutlined />
              </div>
              <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                Phone support
              </Text>
              <Title level={5} style={{ margin: "4px 0 6px 0" }}>
                +91 9326730094
              </Title>
              <Text type="secondary" style={{ fontSize: 13, display: "block", marginBottom: 16 }}>
                Call the support team to discuss your BidMI question.
              </Text>
              <Button
                type="primary"
                icon={<PhoneOutlined />}
                href="tel:+919326730094"
                style={{
                  background: "#701a40",
                  borderColor: "#701a40",
                  borderRadius: 10,
                }}
              >
                Call support
              </Button>
            </Card>
          </Col>

          <Col xs={24} md={12}>
            <Card style={{ borderRadius: 14, border: "1px solid #eceef2", height: "100%" }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 10,
                  background: "#fdf2f6",
                  color: "#701a40",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  marginBottom: 12,
                }}
              >
                <MailOutlined />
              </div>
              <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                Email support
              </Text>
              <Title level={5} style={{ margin: "4px 0 6px 0" }}>
                bhakti.mane@raccainfotech.com
              </Title>
              <Text type="secondary" style={{ fontSize: 13, display: "block", marginBottom: 16 }}>
                Send a message with details about what you need help with.
              </Text>
              <Button
                icon={<MailOutlined />}
                href="mailto:bhakti.mane@raccainfotech.com?subject=BidMI%20Support%20Request"
                style={{ borderRadius: 10 }}
              >
                Email support <ExportOutlined style={{ fontSize: 11, marginLeft: 4 }} />
              </Button>
            </Card>
          </Col>
        </Row>
      </Card>
    </div>
  );
}

export default function HelpSupportPanel({ defaultTab = "youtube" }) {
  const [activeSubTab, setActiveSubTab] = useState(defaultTab);

  return (
    <div>
      {activeSubTab === "feedback" && (
        <FeedbackReviewsTab onNavigate={setActiveSubTab} />
      )}
      {activeSubTab === "youtube" && (
        <div>
          <SectionHeader
            badgeIcon={<VideoCameraOutlined />}
            badgeText="Help & support"
            title="YouTube Videos"
            subtitle="Watch BidMI walkthroughs and product guides from Racca Infotech."
          />
          <YouTubeVideosPanel />
        </div>
      )}
      {activeSubTab === "faq" && <FaqTab />}
      {activeSubTab === "expert" && <TalkToExpertTab />}
    </div>
  );
}

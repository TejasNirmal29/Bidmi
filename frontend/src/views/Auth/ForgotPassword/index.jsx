import React, { useState } from "react";
import { Form, Input, Button, Card, Typography, Flex } from "antd";
import { MailOutlined, ArrowLeftOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import Logo from "@components/Logo";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";

const { Text, Title } = Typography;

const BRAND = "#701a40";
const DARK = "#2d0a1a";
const GOLD = "#f5b041";

export default function ForgotPassword() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [loading, setLoading] = useState(false);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await Services.forgotPassword(values);
      notify("success", {
        message: "Check your email",
        description:
          "If your account exists, a reset link has been sent to your email.",
      });
    } catch (err) {
      notify("error", {
        message: "Request failed",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Flex
      align="center"
      justify="center"
      style={{
        height: "100dvh",
        background: `radial-gradient(circle at 50% 0%, ${BRAND} 0%, ${DARK} 100%)`,
        padding: "16px",
      }}
    >
      <Card
        style={{
          width: "100%",
          maxWidth: 380,
          borderRadius: 20,
          background: "rgba(255, 255, 255, 0.98)",
          boxShadow:
            "0 24px 48px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.1) inset",
        }}
        styles={{ body: { padding: "30px 28px" } }}
      >
        <Flex vertical align="center" style={{ marginBottom: 24 }}>
          <Logo size="large" />
          <Title level={4} style={{ margin: "16px 0 0 0" }}>
            Forgot Password
          </Title>
          <Text
            style={{
              color: "#888",
              fontSize: 13,
              marginTop: 4,
              textAlign: "center",
            }}
          >
            Enter your email to receive a password reset link.
          </Text>
        </Flex>

        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item
            name="email"
            label="Email Address"
            rules={[
              { required: true, message: "Email is required" },
              { type: "email", message: "Please enter a valid email" },
            ]}
          >
            <Input
              size="large"
              placeholder="you@example.com"
              prefix={<MailOutlined style={{ color: "#bfbfbf" }} />}
              style={{ borderRadius: 10, height: 46, background: "#f9fafb" }}
            />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            block
            loading={loading}
            style={{
              background: BRAND,
              borderColor: BRAND,
              borderRadius: 10,
              height: 46,
              fontWeight: 600,
              marginTop: 4,
            }}
          >
            Send Reset Link
          </Button>

          <Button
            type="link"
            block
            icon={<ArrowLeftOutlined />}
            onClick={() => navigate("/auth/manager-login")}
            style={{ marginTop: 8 }}
          >
            Back to Sign In
          </Button>
        </Form>
      </Card>
    </Flex>
  );
}

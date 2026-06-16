import React, { useState } from "react";
import { Form, Input, Button } from "antd";
import { MailOutlined, ArrowLeftOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import AuthPageShell from "@layouts/AuthPageShell";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import { BRAND, BUYER_LOGIN_PATH } from "@constants/buyer";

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
    <AuthPageShell
      title="Forgot Password"
      subtitle="Enter your email to receive a password reset link."
      titleLevel={4}
      bodyPadding="30px 28px"
    >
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
          onClick={() => navigate(BUYER_LOGIN_PATH)}
          style={{ marginTop: 8 }}
        >
          Back to Sign In
        </Button>
      </Form>
    </AuthPageShell>
  );
}

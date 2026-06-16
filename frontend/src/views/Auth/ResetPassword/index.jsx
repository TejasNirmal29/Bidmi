import React, { useState } from "react";
import { Form, Input, Button, Typography } from "antd";
import {
  LockOutlined,
  EyeInvisibleOutlined,
  EyeTwoTone,
} from "@ant-design/icons";
import { useNavigate, useSearchParams } from "react-router-dom";
import AuthPageShell from "@layouts/AuthPageShell";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import { BRAND, BUYER_LOGIN_PATH } from "@constants/buyer";

const { Text } = Typography;

export default function ResetPassword() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const tokenFromUrl = searchParams.get("token") || "";

  const onFinish = async (values) => {
    if (!tokenFromUrl) {
      notify("error", {
        message: "Invalid reset link",
        description: "Open the reset link sent to your email and try again.",
      });
      return;
    }

    setLoading(true);
    try {
      const payload = {
        ...values,
        token: tokenFromUrl,
      };

      await Services.resetPassword(payload);
      notify("success", {
        message: "Password reset successful",
        description: "You can now sign in with your new password.",
      });
      navigate(BUYER_LOGIN_PATH);
    } catch (err) {
      notify("error", {
        message: "Reset failed",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPageShell
      title="Reset Password"
      subtitle="Open the link from your email and choose a new strong password."
      titleLevel={4}
      maxWidth={420}
      bodyPadding="30px 28px"
      footer={false}
    >
      {!!tokenFromUrl && (
        <Text
          style={{
            color: "#52c41a",
            fontSize: 12,
            display: "block",
            textAlign: "center",
            marginBottom: 16,
          }}
        >
          Reset token detected from link
        </Text>
      )}
      {!tokenFromUrl && (
        <Text
          style={{
            color: "#ff4d4f",
            fontSize: 12,
            display: "block",
            textAlign: "center",
            marginBottom: 16,
          }}
        >
          Missing token in URL. Please use the reset link from your email.
        </Text>
      )}

      <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
        <Form.Item
          name="password"
          label="New Password"
          rules={[
            { required: true, message: "New password is required" },
            { min: 8, message: "Minimum 8 characters" },
          ]}
        >
          <Input.Password
            size="large"
            placeholder="New password"
            prefix={<LockOutlined style={{ color: "#bfbfbf" }} />}
            iconRender={(v) =>
              v ? (
                <EyeTwoTone twoToneColor={BRAND} />
              ) : (
                <EyeInvisibleOutlined style={{ color: "#bfbfbf" }} />
              )
            }
            style={{ borderRadius: 10, height: 46, background: "#f9fafb" }}
          />
        </Form.Item>

        <Form.Item
          name="confirmPassword"
          label="Confirm New Password"
          dependencies={["password"]}
          rules={[
            { required: true, message: "Confirm password is required" },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue("password") === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error("Passwords do not match"));
              },
            }),
          ]}
        >
          <Input.Password
            size="large"
            placeholder="Confirm new password"
            prefix={<LockOutlined style={{ color: "#bfbfbf" }} />}
            iconRender={(v) =>
              v ? (
                <EyeTwoTone twoToneColor={BRAND} />
              ) : (
                <EyeInvisibleOutlined style={{ color: "#bfbfbf" }} />
              )
            }
            style={{ borderRadius: 10, height: 46, background: "#f9fafb" }}
          />
        </Form.Item>

        <Button
          type="primary"
          htmlType="submit"
          block
          loading={loading}
          disabled={!tokenFromUrl}
          style={{
            background: BRAND,
            borderColor: BRAND,
            borderRadius: 10,
            height: 46,
            fontWeight: 600,
            marginTop: 4,
          }}
        >
          Reset Password
        </Button>
      </Form>
    </AuthPageShell>
  );
}

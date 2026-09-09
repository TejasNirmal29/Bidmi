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
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const { Text } = Typography;

export default function ResetPassword() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const tokenFromUrl = searchParams.get("token") || "";
  const portal = (searchParams.get("portal") ?? "").toLowerCase();
  const orgSlug = (searchParams.get("org") ?? "").trim().toLowerCase();
  const isInvite = searchParams.get("invite") === "1";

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
        message: isInvite
          ? "Password set successfully"
          : "Password reset successful",
        description: isInvite
          ? "Sign in to the vendor portal with your email and new password."
          : "You can now sign in with your new password.",
      });
      const loginPath =
        portal === "vendor"
          ? orgSlug
            ? `${VENDOR_LOGIN_PATH}/${orgSlug}`
            : VENDOR_LOGIN_PATH
          : portal === "platform"
            ? "/auth/platform"
            : BUYER_LOGIN_PATH;
      navigate(loginPath);
    } catch (err) {
      notify("error", {
        message: isInvite ? "Could not set password" : "Reset failed",
        description: Helpers.errorHandler(err).includes("already used")
          ? isInvite
            ? "This link was already used or expired. Ask your buyer to resend the invite."
            : "This link was already used or expired. Request a new password reset email."
          : Helpers.errorHandler(err),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPageShell
      title={isInvite ? "Set your password" : "Reset password"}
      subtitle={
        isInvite
          ? "Create a password to activate your Bidmi vendor account"
          : "Choose a new strong password for your account"
      }
      maxWidth={360}
      footer={false}
    >
      {!!tokenFromUrl && (
        <Text
          style={{
            color: "#52c41a",
            display: "block",
            textAlign: "center",
            marginBottom: 16,
          }}
        >
          {isInvite
            ? "Invite link verified — set your password below"
            : "Reset token detected from link"}
        </Text>
      )}
      {!tokenFromUrl && (
        <Text
          style={{
            color: "#ff4d4f",
            display: "block",
            textAlign: "center",
            marginBottom: 16,
          }}
        >
          Missing token in URL. Please use the link from your email.
        </Text>
      )}

      <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
        <Form.Item
          name="password"
          label={isInvite ? "Password" : "New Password"}
          rules={[
            { required: true, message: "Password is required" },
            { min: 8, message: "Minimum 8 characters" },
          ]}
        >
          <Input.Password
            size="large"
            placeholder={isInvite ? "Create a password" : "New password"}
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
          label={isInvite ? "Confirm password" : "Confirm New Password"}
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
            placeholder="Confirm password"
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
          {isInvite ? "Set password & continue" : "Reset Password"}
        </Button>
      </Form>
    </AuthPageShell>
  );
}

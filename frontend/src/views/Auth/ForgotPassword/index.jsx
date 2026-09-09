import React, { useState } from "react";
import { Form, Input, Button } from "antd";
import { MailOutlined, ArrowLeftOutlined } from "@ant-design/icons";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import AuthPageShell from "@layouts/AuthPageShell";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import { BRAND, BUYER_LOGIN_PATH } from "@constants/buyer";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

export default function ForgotPassword() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { orgSlug: orgSlugParam } = useParams();
  const urlOrgSlug = orgSlugParam?.trim().toLowerCase() || null;
  const [searchParams] = useSearchParams();
  const isVendor = searchParams.get("portal") === "vendor";
  const [loading, setLoading] = useState(false);

  const loginBasePath = isVendor ? VENDOR_LOGIN_PATH : BUYER_LOGIN_PATH;
  const backToLoginPath = urlOrgSlug
    ? `${loginBasePath}/${urlOrgSlug}`
    : loginBasePath;

  const onFinish = async (values) => {
    const orgSlug = urlOrgSlug ?? values.orgSlug?.trim().toLowerCase() ?? null;
    setLoading(true);
    try {
      await Services.forgotPassword({
        email: values.email,
        actorType: isVendor ? "VENDOR" : "BUYER",
        ...(orgSlug ? { orgSlug } : {}),
      });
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
      title="Forgot password"
      subtitle="We'll email a reset link if that account exists"
    >
      <Form layout="vertical" onFinish={onFinish} requiredMark={false} size="middle">
        {urlOrgSlug ? null : (
          <Form.Item name="orgSlug" label="Organization">
            <Input placeholder="org-slug" />
          </Form.Item>
        )}

        <Form.Item
          name="email"
          label="Email"
          rules={[
            { required: true, message: "Email is required" },
            { type: "email", message: "Please enter a valid email" },
          ]}
        >
          <Input
            placeholder="you@example.com"
            prefix={<MailOutlined />}
            autoComplete="username"
            autoFocus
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
            marginTop: 4,
          }}
        >
          Send reset link
        </Button>

        <Button
          type="link"
          block
          icon={<ArrowLeftOutlined />}
          onClick={() => navigate(backToLoginPath)}
          style={{ marginTop: 8 }}
        >
          Back to Sign In
        </Button>
      </Form>
    </AuthPageShell>
  );
}

import React, { useState } from "react";
import { Button, Form, Input, Select, Typography } from "antd";
import { useNotifier } from "@components/NotificationProvider";

const ORGANIZATION_TYPE_OPTIONS = [
  { value: "Manufacturing", label: "Manufacturing" },
  { value: "Construction & Infrastructure", label: "Construction & Infrastructure" },
  { value: "IT & Software Services", label: "IT & Software Services" },
  { value: "Healthcare & Pharma", label: "Healthcare & Pharma" },
  { value: "Retail & E-Commerce", label: "Retail & E-Commerce" },
  { value: "Logistics & Supply Chain", label: "Logistics & Supply Chain" },
  { value: "Energy & Utilities", label: "Energy & Utilities" },
  { value: "Automotive & Engineering", label: "Automotive & Engineering" },
  { value: "FMCG & Food Processing", label: "FMCG & Food Processing" },
  { value: "Education & Research", label: "Education & Research" },
  { value: "Government / Public Sector", label: "Government / Public Sector" },
  { value: "Other", label: "Other" },
];
import { Link, useNavigate } from "react-router-dom";
import AuthPageShell from "@layouts/AuthPageShell";
import Services from "@services";
import { BRAND } from "@constants/buyer";

const { Text } = Typography;

export default function BuyerRegister() {
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [resending, setResending] = useState(false);
  const navigate = useNavigate();
  const notify = useNotifier();

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await Services.startCustomerRegistration({
        name: values.name,
        email: values.email,
        password: values.password,
        organizationName: values.organizationName,
        organizationSlug: values.organizationSlug,
        ...(values.companyType ? { companyType: values.companyType } : {}),
      });
      setSubmittedEmail(values.email.trim());
      setSubmitted(true);
    } catch (error) {
      notify("error", {
        message: "Registration failed",
        description:
          error?.data?.message ||
          error?.response?.data?.message ||
          "Registration could not be started. Check the details and try again.",
      });
    } finally {
      setLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!submittedEmail) return;
    setResending(true);
    try {
      await Services.resendCustomerRegistration({ email: submittedEmail });
      notify("success", {
        message: "Verification email requested",
        description: "If a pending registration is eligible, a new verification email will be sent.",
      });
    } catch (error) {
      notify("error", {
        message: "Unable to resend verification",
        description:
          error?.data?.message ||
          error?.response?.data?.message ||
          "Unable to request another verification email right now.",
      });
    } finally {
      setResending(false);
    }
  };

  if (submitted) {
    return (
      <AuthPageShell title="Check your email" subtitle="If your details are eligible, a verification email will be sent." maxWidth={440}>
        <Text>Use the secure link in the email to verify your address and complete setup. The link expires after 24 hours. No trial or product access is activated before billing policy is approved.</Text>
        <Button type="default" block loading={resending} onClick={resendVerification} style={{ marginTop: 18 }}>Resend verification email</Button>
        <Text type="secondary" style={{ display: "block", marginTop: 12 }}>If you already have an account, sign in or reset its password. If no email arrives, check spam or contact support.</Text>
        <Button type="link" block onClick={() => navigate("/auth/buyer-login")} style={{ color: BRAND, marginTop: 8 }}>Back to login</Button>
        <Link to="/auth/forgot-password?portal=buyer">Forgot password?</Link>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell title="Create a buyer profile" subtitle="Create your organization and admin account, then verify your email to start an eligible 30-day Basic trial. No plan selection or payment method is required." maxWidth={480}>
      <Form layout="vertical" onFinish={onFinish} requiredMark={false} autoComplete="on">
        <Form.Item label="Your name" name="name" rules={[{ required: true }, { max: 120 }]}>
          <Input autoComplete="name" maxLength={120} />
        </Form.Item>
        <Form.Item label="Work email" name="email" rules={[{ required: true }, { type: "email" }, { max: 200 }]}>
          <Input autoComplete="email" maxLength={200} />
        </Form.Item>
        <Form.Item label="Organization name" name="organizationName" rules={[{ required: true }, { min: 2 }, { max: 160 }]}>
          <Input maxLength={160} />
        </Form.Item>
        <Form.Item label="Company Portal ID" name="organizationSlug" extra="Used in your private login link (e.g. /auth/buyer-login/acme-corp). Lowercase letters, numbers, and hyphens only." rules={[{ required: true }, { pattern: /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/, message: "Use 3–60 lowercase letters, numbers or hyphens; start and end with a letter or number." }]}>
          <Input autoCapitalize="none" maxLength={60} placeholder="e.g. acme-corp" />
        </Form.Item>
        <Form.Item label="Organization type (optional)" name="companyType" rules={[{ max: 80 }]}>
          <Select allowClear showSearch placeholder="Select organization type" options={ORGANIZATION_TYPE_OPTIONS} />
        </Form.Item>
        <Form.Item label="Password" name="password" extra="At least 8 characters with uppercase, lowercase, number and symbol." rules={[{ required: true }, { min: 8 }, { max: 72 }, { pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,72}$/, message: "Use uppercase, lowercase, a number and a symbol." }]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Form.Item label="Confirm password" name="confirmPassword" dependencies={["password"]} rules={[{ required: true }, ({ getFieldValue }) => ({ validator(_, value) { return !value || getFieldValue("password") === value ? Promise.resolve() : Promise.reject(new Error("Passwords do not match.")); } })]}>
          <Input.Password autoComplete="new-password" />
        </Form.Item>
        <Button htmlType="submit" type="primary" block loading={loading} style={{ height: 46, background: BRAND, borderColor: BRAND }}>Send verification email</Button>
        <Text type="secondary" style={{ display: "block", marginTop: 14 }}>
          Vendor accounts join an organization by invitation. <Link to="/auth/vendor-login">Vendor login</Link>
        </Text>
        <Text type="secondary" style={{ display: "block", marginTop: 8 }}>After verification, sign in to see your Basic trial welcome and plan options. Trial access is activated only when the configured trial and entitlement rules are ready.</Text>
        <Button type="link" block onClick={() => navigate("/auth/buyer-login")} style={{ color: BRAND, marginTop: 8 }}>Already registered? Sign in</Button>
      </Form>
    </AuthPageShell>
  );
}

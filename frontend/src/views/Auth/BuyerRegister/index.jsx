import React, { useState } from "react";
import { Button, Form, Input, Select, Typography, message } from "antd";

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
  const navigate = useNavigate();

  const toSlug = (name = "") => {
    const base = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 52);
    const suffix = Math.random().toString(36).slice(2, 6);
    const candidate = base.length >= 3 ? base : `org-${base || "team"}`;
    return `${candidate}-${suffix}`.slice(0, 60);
  };

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await Services.startCustomerRegistration({
        name: values.name,
        email: values.email,
        password: values.password,
        organizationName: values.organizationName,
        organizationSlug: values.organizationSlug || toSlug(values.organizationName),
        ...(values.companyType ? { companyType: values.companyType } : {}),
      });
      setSubmitted(true);
    } catch (error) {
      message.error(error?.response?.data?.message || "Registration could not be started. Check the details and try again.");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <AuthPageShell title="Check your email" subtitle="If your details are eligible, a verification email has been sent." maxWidth={440}>
        <Text>Please use the secure link in the email to verify your address and complete setup. The link expires after 24 hours. No trial or product access is activated before billing policy is approved.</Text>
        <Button type="link" block onClick={() => navigate("/auth/buyer-login")} style={{ color: BRAND, marginTop: 16 }}>Back to login</Button>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell title="Create a buyer profile" subtitle="Set up your organization, verify your email, then review the available plans" maxWidth={520}>
      <Form layout="vertical" size="large" onFinish={onFinish} requiredMark={false} autoComplete="on">
        <Form.Item label="Your name" name="name" rules={[{ required: true }, { max: 120 }]}>
          <Input autoComplete="name" maxLength={120} placeholder="Enter your full name" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Form.Item label="Work email" name="email" rules={[{ required: true }, { type: "email" }, { max: 200 }]}>
          <Input autoComplete="email" maxLength={200} placeholder="name@company.com" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Form.Item label="Organization name" name="organizationName" rules={[{ required: true }, { min: 2 }, { max: 160 }]}>
          <Input maxLength={160} placeholder="Enter your organization name" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Form.Item label="Organization URL name" name="organizationSlug" extra="Use lowercase letters, numbers and hyphens." rules={[{ required: true }, { pattern: /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/, message: "Use 3–60 lowercase letters, numbers or hyphens; start and end with a letter or number." }]}>
          <Input autoCapitalize="none" maxLength={60} placeholder="e.g. acme-procurement" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Form.Item label="Organization type (optional)" name="companyType" rules={[{ max: 80 }]}>
          <Select allowClear showSearch placeholder="Select organization type" options={ORGANIZATION_TYPE_OPTIONS} />
        </Form.Item>
        <Form.Item label="Password" name="password" extra="At least 8 characters with uppercase, lowercase, number and symbol." rules={[{ required: true }, { min: 8 }, { max: 72 }, { pattern: /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,72}$/, message: "Use uppercase, lowercase, a number and a symbol." }]}>
          <Input.Password autoComplete="new-password" placeholder="Create a strong password" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Form.Item label="Confirm password" name="confirmPassword" dependencies={["password"]} rules={[{ required: true }, ({ getFieldValue }) => ({ validator(_, value) { return !value || getFieldValue("password") === value ? Promise.resolve() : Promise.reject(new Error("Passwords do not match.")); } })]}>
          <Input.Password autoComplete="new-password" placeholder="Re-enter your password" style={{ borderRadius: 10 }} />
        </Form.Item>
        <Button htmlType="submit" type="primary" block loading={loading} style={{ height: 46, borderRadius: 10, background: BRAND, borderColor: BRAND }}>Send verification email</Button>
        <Text type="secondary" style={{ display: "block", marginTop: 14 }}>
          Vendor accounts join an organization by invitation. <Link to="/auth/vendor-login">Vendor login</Link>
        </Text>
        <Text type="secondary" style={{ display: "block", marginTop: 8 }}>After email verification, sign in to review available plans. A trial appears only when the plan price, trial terms, and entitlement activation are approved. Paid checkout also requires approved Razorpay Test Mode configuration.</Text>
        <Button type="link" block onClick={() => navigate("/auth/buyer-login")} style={{ color: BRAND, marginTop: 8 }}>Already registered? Sign in</Button>
      </Form>
    </AuthPageShell>
  );
}

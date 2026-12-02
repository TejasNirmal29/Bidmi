import React, { useEffect, useRef, useState } from "react";
import { Button, Form, Input, Result, Spin, Typography, message } from "antd";
import { Link } from "react-router-dom";
import AuthPageShell from "@layouts/AuthPageShell";
import Services from "@services";

const { Text } = Typography;

export default function VerifyEmail() {
  const [state, setState] = useState("loading");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [trialEndsAt, setTrialEndsAt] = useState("");
  const [trialStarted, setTrialStarted] = useState(false);
  const [resending, setResending] = useState(false);
  const requested = useRef(false);
  const token = new URLSearchParams(window.location.hash.slice(1)).get("token");

  useEffect(() => {
    if (requested.current) return undefined;
    requested.current = true;
    if (!token) {
      setState("invalid");
      return undefined;
    }
    Services.verifyCustomerRegistration({ token })
      .then((response) => {
        // The shared HTTP interceptor already unwraps AxiosResponse.data.
        const data = response?.data;
        setOrganizationSlug(data?.organizationSlug || "");
        setTrialStarted(data?.trialStarted === true);
        setTrialEndsAt(data?.trialEndsAt || "");
        setState(data?.completed ? "complete" : "invalid");
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      })
      .catch(() => setState("invalid"));
    return undefined;
  }, [token]);

  const onResend = async ({ email, organizationSlug }) => {
    setResending(true);
    try {
      await Services.resendCustomerRegistration({ email, organizationSlug });
      message.success("If a pending registration exists, a new verification email has been sent.");
    } catch (error) {
      message.error(error?.response?.data?.message || "Unable to resend the verification email right now.");
    } finally {
      setResending(false);
    }
  };

  if (state === "loading") {
    return <AuthPageShell title="Verifying your email" subtitle="Please wait" maxWidth={420}><Spin aria-label="Verifying email" /></AuthPageShell>;
  }

  if (state === "complete") {
    return (
      <AuthPageShell title="Email verified" subtitle="Your organization setup is complete" maxWidth={440}>
        <Result status="success" title={trialStarted ? "Your BASIC trial is active" : "Buyer profile created"}
          subTitle={trialStarted ? `Your 30-day trial started after email verification${trialEndsAt ? ` and ends ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(trialEndsAt))}` : ""}. No payment method is required, and the trial will not automatically convert to paid.` : "Sign in to continue your organization setup."} />
        <Button type="primary" block href={`/auth/buyer-login/${encodeURIComponent(organizationSlug)}`}>{trialStarted ? "Sign in and open your dashboard" : "Sign in and view plans"}</Button>
      </AuthPageShell>
    );
  }

  return (
    <AuthPageShell title="Verification link unavailable" subtitle="The link may have expired or already been replaced." maxWidth={440}>
      <Text>Enter the registration email to request another link. For your security, the response does not confirm whether an account exists.</Text>
      <Form layout="vertical" onFinish={onResend} style={{ marginTop: 18 }}>
        <Form.Item label="Registration email" name="email" rules={[{ required: true }, { type: "email" }]}>
          <Input autoComplete="email" />
        </Form.Item>
        <Form.Item label="Company Portal ID" name="organizationSlug" extra="Enter the portal ID used for this registration so the link is sent for the correct organization." rules={[{ required: true }, { pattern: /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/i, message: "Enter the 3–60 character Company Portal ID." }]}>
          <Input autoCapitalize="none" maxLength={60} />
        </Form.Item>
        <Button htmlType="submit" type="primary" block loading={resending}>Resend verification email</Button>
      </Form>
      <Link to="/auth/buyer-login">Return to login</Link>
    </AuthPageShell>
  );
}

import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Card, Flex, Form, Input, Typography } from "antd";
import { KeyOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import AuthPageShell from "@layouts/AuthPageShell";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import { BRAND } from "@constants/buyer";
import { useDispatch } from "react-redux";
import { mfaLoginComplete } from "@redux/features/auth/slice";

const { Text, Link } = Typography;

export default function MfaVerifyPage({
  mfaToken,
  user,
  onCancelPath,
  successPath,
}) {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notify = useNotifier();
  const [loading, setLoading] = useState(false);
  const [useBackup, setUseBackup] = useState(false);
  const [form] = Form.useForm();

  const onFinish = async (values) => {
    setLoading(true);
    try {
      const res = await Services.verifyMfaLogin({
        mfaToken,
        code: values.code,
        useBackupCode: useBackup,
      });
      dispatch(mfaLoginComplete(res.data));
      notify("success", {
        message: "Verification successful",
        description: "Welcome back.",
      });
      navigate(successPath, { replace: true });
    } catch (error) {
      const description = Helpers.errorHandler(error);
      const challengeExpired =
        /two-factor check expired|authenticator check expired|sign in again and enter/i.test(
          description,
        );
      notify("error", {
        message: challengeExpired ? "Verification timed out" : "Verification failed",
        description: challengeExpired
          ? "Your authenticator prompt expired. Return to sign-in and try again — this is not a full session timeout."
          : description,
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthPageShell
      title="Two-Factor Authentication"
      subtitle={
        useBackup
          ? `Enter one of your one-time backup codes${user?.email ? ` for ${user.email}` : ""}`
          : `Enter the code from your authenticator app${user?.email ? ` for ${user.email}` : ""}`
      }
    >
      <Card style={{ borderRadius: 12, border: "1px solid #f0f0f0" }}>
        <Flex align="center" gap={8} style={{ marginBottom: 16 }}>
          <SafetyCertificateOutlined style={{ color: BRAND, fontSize: 20 }} />
          <Text strong>{useBackup ? "Recovery code" : "Authenticator code"}</Text>
        </Flex>

        <Form form={form} layout="vertical" onFinish={onFinish}>
          <Form.Item
            name="code"
            rules={[{ required: true, message: "Enter your verification code" }]}
          >
            <Input
              size="large"
              prefix={<KeyOutlined />}
              placeholder={useBackup ? "XXXX-XXXX" : "000000"}
              autoComplete="one-time-code"
              inputMode={useBackup ? "text" : "numeric"}
              maxLength={useBackup ? 16 : 8}
              style={{ height: 48, borderRadius: 10 }}
            />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            block
            loading={loading}
            style={{
              height: 48,
              borderRadius: 10,
              fontWeight: 600,
              background: BRAND,
              borderColor: BRAND,
            }}
          >
            Verify and continue
          </Button>
        </Form>

        <Flex justify="space-between" style={{ marginTop: 16 }}>
          <Link onClick={() => setUseBackup((prev) => !prev)}>
            {useBackup ? "Use authenticator app instead" : "Use a backup code"}
          </Link>
          <Link onClick={() => navigate(onCancelPath, { replace: true })}>
            Back to login
          </Link>
        </Flex>
      </Card>
    </AuthPageShell>
  );
}

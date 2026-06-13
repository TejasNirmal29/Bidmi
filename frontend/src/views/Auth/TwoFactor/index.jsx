import React, { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Button, Card, Flex, Form, Input, Typography } from "antd";
import { SafetyOutlined } from "@ant-design/icons";
import Logo from "@components/Logo";
import AuthAPI from "@redux/features/auth/api";
import Helpers from "@helpers/common";
import Constant from "@constants";
import { useNotifier } from "@components/NotificationProvider";

const { Text, Title } = Typography;

const BRAND = "#701a40";
const DARK = "#2d0a1a";

export default function TwoFactorLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notify = useNotifier();

  const { loading, token, user, challengeToken, requiresTwoFactor } =
    useSelector((state) => state.auth);

  useEffect(() => {
    if (token && user?.role) {
      if (Helpers.hasRole(user, Constant.Role.SUPER_ADMIN)) {
        navigate("/super-admin/home", { replace: true });
      } else {
        navigate("/manager/home", { replace: true });
      }
    }
  }, [token, user, navigate]);

  useEffect(() => {
    if (!requiresTwoFactor || !challengeToken) {
      navigate("/auth/manager-login", { replace: true });
    }
  }, [requiresTwoFactor, challengeToken, navigate]);

  const onFinish = async (values) => {
    try {
      await dispatch(
        AuthAPI.verifyTwoFactorLogin({
          challengeToken,
          code: String(values.code || "").trim(),
          method: isRecovery ? "recovery" : "otp",
        }),
      ).unwrap();
    } catch (error) {
      notify("error", {
        message: "Verification failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  const [isRecovery, setIsRecovery] = useState(false);

  return (
    <Flex
      align="center"
      justify="center"
      style={{
        minHeight: "100dvh",
        background: `radial-gradient(circle at 50% 0%, ${BRAND} 0%, ${DARK} 100%)`,
        padding: 16,
      }}
    >
      <Card
        style={{
          width: "100%",
          maxWidth: 420,
          borderRadius: 20,
          background: "rgba(255,255,255,0.98)",
          boxShadow: "0 24px 48px rgba(0,0,0,0.3)",
        }}
        styles={{ body: { padding: 28 } }}
      >
        <Flex vertical align="center" style={{ marginBottom: 24 }}>
          <Logo size="large" />
          <Title level={3} style={{ marginTop: 12, marginBottom: 0 }}>
            Verify Sign In
          </Title>
          <Text style={{ color: "#888", marginTop: 4, textAlign: "center" }}>
            Enter the 6-digit code from any TOTP-compatible authenticator app
            (Google Authenticator, Authy, Microsoft Authenticator). If you lost
            your authenticator, use a recovery code via the toggle below.
          </Text>
        </Flex>

        <Card
          size="small"
          style={{
            borderRadius: 14,
            background: "#faf5f7",
            marginBottom: 20,
          }}
        >
          <Text style={{ display: "block", fontSize: 13, color: "#5f5f5f" }}>
            Confirming account
          </Text>
          <Text strong style={{ display: "block", fontSize: 15, marginTop: 4 }}>
            {user?.name || "Your account"}
          </Text>
          <Text style={{ display: "block", fontSize: 12, color: "#8a8a8a" }}>
            {user?.email || user?.phone || "Password accepted. OTP required."}
          </Text>
        </Card>

        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item>
            <Button
              type="link"
              onClick={() => setIsRecovery((s) => !s)}
              style={{ padding: 0, marginBottom: 8, display: "block" }}
            >
              {isRecovery
                ? "Use authenticator app instead"
                : "Use a recovery code"}
            </Button>
          </Form.Item>

          <Form.Item
            name="code"
            rules={
              isRecovery
                ? [{ required: true, message: "Enter the recovery code" }]
                : [
                    { required: true, message: "Enter the 6-digit code" },
                    { min: 6, message: "Enter the 6-digit code" },
                  ]
            }
          >
            {isRecovery ? (
              <Input size="large" placeholder="Enter recovery code" />
            ) : (
              <Input.OTP
                size="large"
                length={6}
                formatter={(value) => value.replace(/\D/g, "")}
                style={{ justifyContent: "center" }}
              />
            )}
          </Form.Item>

          <Form.Item name="isRecovery" hidden initialValue={isRecovery}>
            <input type="hidden" />
          </Form.Item>

          <Button
            type="primary"
            htmlType="submit"
            block
            loading={loading}
            icon={<SafetyOutlined />}
            style={{
              background: BRAND,
              borderColor: BRAND,
              borderRadius: 10,
              height: 46,
              fontWeight: 600,
            }}
          >
            Verify Code
          </Button>

          <Button
            block
            type="link"
            onClick={() => navigate("/auth/manager-login", { replace: true })}
            style={{ marginTop: 10 }}
          >
            Back to login
          </Button>
        </Form>
      </Card>
    </Flex>
  );
}

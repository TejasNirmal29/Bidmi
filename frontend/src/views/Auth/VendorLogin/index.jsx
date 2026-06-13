import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Form, Input, Button, Card, Typography, Flex } from "antd";
import {
  UserOutlined,
  LockOutlined,
  EyeInvisibleOutlined,
  EyeTwoTone,
} from "@ant-design/icons";

import Logo from "@components/Logo";
import AuthAPI from "@redux/features/auth/api";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";

const { Text, Title } = Typography;

// Cohesive Branding Theme Tokens
const BRAND = "#701a40";
const DARK = "#2d0a1a";

export default function VendorLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notify = useNotifier();

  // Single Source of Truth sub-tree extraction from auth slice
  const { loading, accessToken, user } = useSelector((state) => state.auth);

  /**
   * Post-Authentication Route Sentinel
   * Blocks access to the login gate when tokens/user payloads exist.
   * Leverages safe case-insensitive role boundaries.
   */
  useEffect(() => {
    if (!accessToken || !user) return;

    switch (user?.role?.toUpperCase()) {
      case "BUYER":
        navigate("/buyer/home", { replace: true });
        break;

      case "VENDOR":
        navigate("/vendor/home", { replace: true });
        break;

      default:
        break;
    }
  }, [accessToken, user, navigate]);

  /**
   * Handles Form Submission
   * Dispatches the explicit VendorLogin Thunk and handles errors with unwrapped promises.
   */
  const onFinish = async (values) => {
    try {
      const res = await dispatch(
        AuthAPI.vendorLogin({
          email: values.email,
          password: values.password,
        }),
      ).unwrap();
      
      console.log("Vendor Login Response:", res);

      notify("success", {
        message: "Login Successful",
        description: res?.message || "Welcome back to your Vendor dashboard",
      });

      navigate("/vendor/home", { replace: true });
    } catch (error) {
      notify("error", {
        message: "Authentication Failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  return (
    <Flex
      align="center"
      justify="center"
      style={{
        minHeight: "100vh",
        background: `radial-gradient(circle at 50% 0%, ${BRAND} 0%, ${DARK} 100%)`,
        padding: 16,
      }}
    >
      <Card
        style={{
          width: "100%",
          maxWidth: 380,
          borderRadius: 20,
          background: "rgba(255,255,255,0.98)",
          boxShadow:
            "0 24px 48px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.1) inset",
        }}
        styles={{
          body: {
            padding: "32px 28px",
          },
        }}
      >
        {/* Header Block */}
        <Flex vertical align="center" style={{ marginBottom: 28 }}>
          <Logo size="large" />

          <Title level={3} style={{ marginTop: 12, marginBottom: 0 }}>
            Vendor Login
          </Title>

          <Text
            style={{
              color: "#888",
              fontSize: 13,
              marginTop: 4,
            }}
          >
            Sign in to manage your store and products
          </Text>
        </Flex>

        {/* Input Form Module */}
        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          {/* Email Input */}
          <Form.Item
            name="email"
            rules={[
              {
                required: true,
                message: "Email is required",
              },
              {
                type: "email",
                message: "Enter a valid email address",
              },
            ]}
          >
            <Input
              size="large"
              placeholder="Vendor Email Address"
              prefix={<UserOutlined />}
              style={{
                height: 48,
                borderRadius: 10,
                background: "#f9fafb",
              }}
            />
          </Form.Item>

          {/* Password Input */}
          <Form.Item
            name="password"
            rules={[
              {
                required: true,
                message: "Password is required",
              },
            ]}
          >
            <Input.Password
              size="large"
              placeholder="Password"
              autoComplete="current-password"
              prefix={<LockOutlined />}
              style={{
                height: 48,
                borderRadius: 10,
                background: "#f9fafb",
              }}
              iconRender={(visible) =>
                visible ? (
                  <EyeTwoTone twoToneColor={BRAND} />
                ) : (
                  <EyeInvisibleOutlined />
                )
              }
            />
          </Form.Item>

          {/* Forgot Password Link */}
          <Flex justify="end" style={{ marginBottom: 16 }}>
            <Button
              type="link"
              style={{
                padding: 0,
                color: BRAND,
              }}
              onClick={() => navigate("/auth/forgot-password")}
            >
              Forgot Password?
            </Button>
          </Flex>

          {/* Action Call Button */}
          <Button
            htmlType="submit"
            type="primary"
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
            Sign In
          </Button>

          {/* Alternative Target Portal Redirect */}
          <Flex justify="center" style={{ marginTop: 18 }}>
            <Text style={{ color: "#888" }}>
              Are you a Buyer?{" "}
              <Button
                type="link"
                style={{
                  padding: 0,
                  color: BRAND,
                  fontWeight: 600,
                }}
                onClick={() => navigate("/auth/buyer-login")}
              >
                Login Here
              </Button>
            </Text>
          </Flex>
        </Form>

        {/* Branding Footer */}
        <Flex justify="center" style={{ marginTop: 24 }}>
          <Text
            style={{
              color: "#bbb",
              fontSize: 11,
            }}
          >
            Powered by <strong>Iravya</strong>
          </Text>
        </Flex>
      </Card>
    </Flex>
  );
}
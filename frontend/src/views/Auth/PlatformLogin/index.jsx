import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { Form, Input, Button, Typography, Flex } from "antd";
import {
  UserOutlined,
  LockOutlined,
  EyeInvisibleOutlined,
  EyeTwoTone,
} from "@ant-design/icons";

import AuthPageShell from "@layouts/AuthPageShell";
import AuthAPI from "@redux/features/auth/api";
import { useNotifier } from "@components/NotificationProvider";
import Helpers from "@helpers/common";
import Constants from "@constants";
import { BRAND } from "@constants/buyer";

const { Text } = Typography;

export default function PlatformLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notify = useNotifier();

  const { loading, accessToken, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (
      accessToken &&
      user?.role?.toUpperCase() === Constants.Role.PLATFORM_SUPER_ADMIN
    ) {
      navigate(Constants.Paths.PLATFORM_HOME, { replace: true });
    }
  }, [accessToken, user, navigate]);

  const onFinish = async (values) => {
    try {
      const res = await dispatch(
        AuthAPI.platformLogin({
          email: values.email.trim().toLowerCase(),
          password: values.password,
        }),
      ).unwrap();

      const data = res?.data;
      if (data?.mfaRequired || data?.mfaSetupRequired) {
        navigate("/auth/platform-mfa", {
          replace: true,
          state: {
            mfaToken: data.mfaToken,
            mfaRequired: data.mfaRequired,
            mfaSetupRequired: data.mfaSetupRequired,
            user: data.user,
          },
        });
        return;
      }

      notify("error", {
        message: "Authenticator required",
        description:
          "Platform operators must enroll an authenticator app before accessing tenants. Sign in again.",
      });
    } catch (error) {
      notify("error", {
        message: "Login Failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  return (
    <AuthPageShell
      title="Platform Super Admin"
      subtitle="Authenticator app enrollment is required before you can access tenant data."
    >
      <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
        <Form.Item
          name="email"
          rules={[
            { required: true, message: "Email is required" },
            { type: "email", message: "Enter a valid email address" },
          ]}
        >
          <Input
            size="large"
            placeholder="Email Address"
            prefix={<UserOutlined />}
            autoComplete="username"
            autoFocus
            style={{
              height: 48,
              borderRadius: 10,
              background: "#f9fafb",
            }}
          />
        </Form.Item>

        <Form.Item
          name="password"
          rules={[{ required: true, message: "Password is required" }]}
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
            marginTop: 8,
          }}
        >
          Sign In
        </Button>

        <Flex justify="center" style={{ marginTop: 18 }}>
          <Text style={{ color: "#888" }}>
            Organization user?{" "}
            <Button
              type="link"
              style={{ padding: 0, color: BRAND, fontWeight: 600 }}
              onClick={() => navigate("/auth/buyer-login")}
            >
              Buyer login
            </Button>
          </Text>
        </Flex>
      </Form>
    </AuthPageShell>
  );
}

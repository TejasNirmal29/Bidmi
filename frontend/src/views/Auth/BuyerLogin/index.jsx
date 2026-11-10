import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useLocation, useNavigate, useParams } from "react-router-dom";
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
import { BRAND } from "@constants/buyer";
import { buyerReturnToFromLoginSearch } from "@utils/auth/buyerReturnTo.mjs";

const { Text } = Typography;

export default function BuyerLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const notify = useNotifier();
  const { orgSlug: orgSlugParam } = useParams();
  const urlOrgSlug = orgSlugParam?.trim().toLowerCase() || null;
  const orgSlugRequired = import.meta.env.PROD;
  const returnTo = buyerReturnToFromLoginSearch(location.search) ?? "/buyer/home";

  const { loading, accessToken, user } = useSelector((state) => state.auth);

  useEffect(() => {
    if (!accessToken || !user) return;

    switch (user?.role?.toUpperCase()) {
      case "BUYER":
        navigate(
          user?.billingEnforced && !user?.hasBillingAccess
            ? "/buyer/billing"
            : returnTo,
          { replace: true },
        );
        break;

      case "VENDOR":
        navigate("/vendor/home", { replace: true });
        break;

      case "PLATFORM_SUPER_ADMIN":
        navigate("/platform/home", { replace: true });
        break;

      default:
        break;
    }
  }, [accessToken, user, navigate, returnTo]);

  const onFinish = async (values) => {
    const orgSlug = urlOrgSlug ?? values.orgSlug?.trim().toLowerCase() ?? null;
    try {
      const res = await dispatch(
        AuthAPI.buyerLogin({
          email: values.email,
          password: values.password,
          ...(orgSlug ? { orgSlug } : {}),
        }),
      ).unwrap();

      const data = res?.data;
      if (data?.mfaRequired || data?.mfaSetupRequired) {
        navigate("/auth/buyer-mfa", {
          replace: true,
          state: {
            mfaToken: data.mfaToken,
            mfaRequired: data.mfaRequired,
            mfaSetupRequired: data.mfaSetupRequired,
            user: data.user,
            orgSlug: urlOrgSlug,
            returnTo,
          },
        });
        return;
      }

      notify("success", {
        message: "Login Successful",
        description: res?.message || "Welcome Back",
      });

      navigate(returnTo, { replace: true });
    } catch (error) {
      notify("error", {
        message: "Login Failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  return (
    <AuthPageShell
      title="Buyer Login"
      subtitle="Sign in to access your buyer account"
    >
      <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
        {urlOrgSlug ? null : (
          <Form.Item
            name="orgSlug"
            rules={orgSlugRequired ? [{ required: true, whitespace: true, message: "Organization slug is required" }] : []}
          >
            <Input
              size="large"
              placeholder={orgSlugRequired ? "Organization slug" : "Organization slug (optional)"}
              aria-label="Organization slug"
              style={{
                height: 48,
                borderRadius: 10,
                background: "#f9fafb",
              }}
            />
          </Form.Item>
        )}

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
            placeholder="Email Address"
            prefix={<UserOutlined />}
            style={{
              height: 48,
              borderRadius: 10,
              background: "#f9fafb",
            }}
          />
        </Form.Item>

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

        <Flex justify="end" style={{ marginBottom: 16 }}>
          <Button
            type="link"
            style={{
              padding: 0,
              color: BRAND,
            }}
            onClick={() =>
              navigate(
                urlOrgSlug
                  ? `/auth/forgot-password/${urlOrgSlug}?portal=buyer`
                  : "/auth/forgot-password?portal=buyer",
              )
            }
          >
            Forgot Password?
          </Button>
        </Flex>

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

        <Flex justify="center" style={{ marginTop: 18 }}>
          <Text style={{ color: "#888" }}>
            New to Bidmi?{" "}
            <Button
              type="link"
              style={{ padding: 0, color: BRAND, fontWeight: 600 }}
              onClick={() => navigate("/auth/buyer-register")}
            >
              Create an organization
            </Button>
          </Text>
        </Flex>

        <Flex justify="center" style={{ marginTop: 12 }}>
          <Text style={{ color: "#888" }}>
            Are you a Vendor?{" "}
            <Button
              type="link"
              style={{
                padding: 0,
                color: BRAND,
                fontWeight: 600,
              }}
              onClick={() =>
                navigate(
                  urlOrgSlug
                    ? `/auth/vendor-login/${urlOrgSlug}`
                    : "/auth/vendor-login",
                )
              }
            >
              Login Here
            </Button>
          </Text>
        </Flex>
      </Form>
    </AuthPageShell>
  );
}

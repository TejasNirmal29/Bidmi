import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate, useParams } from "react-router-dom";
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

const { Text } = Typography;

export default function VendorLogin() {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const notify = useNotifier();
  const { orgSlug: orgSlugParam } = useParams();
  const urlOrgSlug = orgSlugParam?.trim().toLowerCase() || null;
  const isIravyaSupplierLogin = urlOrgSlug?.startsWith("iravya-supplier-") ?? false;
  const orgSlugRequired = import.meta.env.PROD;

  const { loading, accessToken, user } = useSelector((state) => state.auth);
  const vendorHomePath = "/vendor/home";

  useEffect(() => {
    if (!accessToken || !user) return;

    switch (user?.role?.toUpperCase()) {
      case "BUYER":
        navigate("/buyer/home", { replace: true });
        break;

      case "VENDOR":
        navigate(vendorHomePath, { replace: true });
        break;

      default:
        break;
    }
  }, [accessToken, user, navigate, vendorHomePath]);

  const onFinish = async (values) => {
    const orgSlug = urlOrgSlug ?? values.orgSlug?.trim().toLowerCase() ?? null;
    try {
      const res = await dispatch(
        AuthAPI.vendorLogin({
          email: values.email,
          password: values.password,
          ...(orgSlug ? { orgSlug } : {}),
        }),
      ).unwrap();

      const data = res?.data;
      if (data?.mfaRequired || data?.mfaSetupRequired) {
        navigate("/auth/vendor-mfa", {
          replace: true,
          state: {
            mfaToken: data.mfaToken,
            mfaRequired: data.mfaRequired,
            mfaSetupRequired: data.mfaSetupRequired,
            user: data.user,
            orgSlug,
          },
        });
        return;
      }

      notify("success", {
        message: "Login Successful",
        description: res?.message || "Welcome back to your Vendor dashboard",
      });

      navigate(
        "/vendor/home",
        { replace: true },
      );
    } catch (error) {
      notify("error", {
        message: "Authentication Failed",
        description: Helpers.errorHandler(error),
      });
    }
  };

  return (
    <AuthPageShell
      title={isIravyaSupplierLogin ? "Iravya Vendor Portal" : "Vendor Login"}
      subtitle={isIravyaSupplierLogin
        ? "Sign in to your Iravya Vendor Portal."
        : "Sign in to manage your vendor account and requests."}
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
            placeholder="Vendor Email Address"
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
                  ? `/auth/forgot-password/${urlOrgSlug}?portal=vendor`
                  : "/auth/forgot-password?portal=vendor",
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

        {!isIravyaSupplierLogin && <Flex justify="center" style={{ marginTop: 18 }}>
          <Text style={{ color: "#888" }}>
            Are you a Buyer?{" "}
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
                    ? `/auth/buyer-login/${urlOrgSlug}`
                    : "/auth/buyer-login",
                )
              }
            >
              Login Here
            </Button>
          </Text>
        </Flex>}
      </Form>
    </AuthPageShell>
  );
}

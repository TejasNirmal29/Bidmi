import React, { useState } from "react";
import { Form, Input, Button, Card, Typography, Flex } from "antd";
import {
  LockOutlined,
  EyeInvisibleOutlined,
  EyeTwoTone,
  ArrowLeftOutlined,
} from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import Logo from "@components/Logo";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";

const { Text, Title } = Typography;

const BRAND = "#701a40";
const DARK = "#2d0a1a";
const GOLD = "#f5b041";

export default function ChangePassword() {
  const navigate = useNavigate();
  const notify = useNotifier();
  const [loading, setLoading] = useState(false);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await Services.changePassword(values);
      notify("success", {
        message: "Password changed",
        description: "Your password has been updated successfully.",
      });
      navigate(-1);
    } catch (err) {
      notify("error", {
        message: "Change failed",
        description: Helpers.errorHandler(err),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <AppLayout>
      <PageShell
        title="Change Password"
        subtitle="Update your account password"
        backPath="/"
      >
        <Flex align="center" justify="center" style={{ padding: "16px" }}>
          <Card
            style={{
              width: "100%",
              maxWidth: 420,
              borderRadius: 20,
              background: "rgba(255, 255, 255, 0.98)",
              boxShadow:
                "0 24px 48px rgba(0,0,0,0.3), 0 0 0 1px rgba(255,255,255,0.1) inset",
            }}
            styles={{ body: { padding: "30px 28px" } }}
          >
            <Flex vertical align="center" style={{ marginBottom: 24 }}>
              <Logo size="large" />
              <Title level={4} style={{ margin: "16px 0 0 0" }}>
                Change Password
              </Title>
              <Text
                style={{
                  color: "#888",
                  fontSize: 13,
                  marginTop: 4,
                  textAlign: "center",
                }}
              >
                Enter your current password and set a new password.
              </Text>
            </Flex>

            <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
              <Form.Item
                name="currentPassword"
                label="Current Password"
                rules={[
                  { required: true, message: "Current password is required" },
                ]}
              >
                <Input.Password
                  size="large"
                  placeholder="Current password"
                  prefix={<LockOutlined style={{ color: "#bfbfbf" }} />}
                  iconRender={(v) =>
                    v ? (
                      <EyeTwoTone twoToneColor={BRAND} />
                    ) : (
                      <EyeInvisibleOutlined style={{ color: "#bfbfbf" }} />
                    )
                  }
                  style={{
                    borderRadius: 10,
                    height: 46,
                    background: "#f9fafb",
                  }}
                />
              </Form.Item>

              <Form.Item
                name="password"
                label="New Password"
                rules={[
                  { required: true, message: "New password is required" },
                  { min: 8, message: "Minimum 8 characters" },
                ]}
              >
                <Input.Password
                  size="large"
                  placeholder="New password"
                  prefix={<LockOutlined style={{ color: "#bfbfbf" }} />}
                  iconRender={(v) =>
                    v ? (
                      <EyeTwoTone twoToneColor={BRAND} />
                    ) : (
                      <EyeInvisibleOutlined style={{ color: "#bfbfbf" }} />
                    )
                  }
                  style={{
                    borderRadius: 10,
                    height: 46,
                    background: "#f9fafb",
                  }}
                />
              </Form.Item>

              <Form.Item
                name="confirmPassword"
                label="Confirm New Password"
                dependencies={["password"]}
                rules={[
                  { required: true, message: "Confirm password is required" },
                  ({ getFieldValue }) => ({
                    validator(_, value) {
                      if (!value || getFieldValue("password") === value) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error("Passwords do not match"),
                      );
                    },
                  }),
                ]}
              >
                <Input.Password
                  size="large"
                  placeholder="Confirm new password"
                  prefix={<LockOutlined style={{ color: "#bfbfbf" }} />}
                  iconRender={(v) =>
                    v ? (
                      <EyeTwoTone twoToneColor={BRAND} />
                    ) : (
                      <EyeInvisibleOutlined style={{ color: "#bfbfbf" }} />
                    )
                  }
                  style={{
                    borderRadius: 10,
                    height: 46,
                    background: "#f9fafb",
                  }}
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
                  borderRadius: 10,
                  height: 46,
                  fontWeight: 600,
                  marginTop: 4,
                }}
              >
                Update Password
              </Button>

              <Button
                type="link"
                block
                icon={<ArrowLeftOutlined />}
                onClick={() => navigate(-1)}
                style={{ marginTop: 8 }}
              >
                Go Back
              </Button>
            </Form>
          </Card>
        </Flex>
      </PageShell>
    </AppLayout>
  );
}

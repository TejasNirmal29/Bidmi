import React, { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Space,
  Tabs,
  Typography,
} from "antd";
import { LockOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import HelpSupportPanel from "@components/Settings/HelpSupportPanel";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import Constants from "@constants";
import { BRAND } from "@constants/buyer";
import { useSearchParams } from "react-router-dom";

const { Text, Paragraph } = Typography;

function PasswordTab() {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);

  const onFinish = async (values) => {
    setLoading(true);
    try {
      await Services.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
        confirmNewPassword: values.confirmPassword,
      });
      notify("success", {
        message: "Password updated",
        description: "Your password has been changed successfully.",
      });
      form.resetFields();
    } catch (error) {
      notify("error", {
        message: "Update failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card title="Change Password" style={{ borderRadius: 12, maxWidth: 520 }}>
      <Form form={form} layout="vertical" onFinish={onFinish}>
        <Form.Item
          name="currentPassword"
          label="Current Password"
          rules={[{ required: true, message: "Enter current password" }]}
        >
          <Input.Password prefix={<LockOutlined />} />
        </Form.Item>
        <Form.Item
          name="newPassword"
          label="New Password"
          rules={[
            { required: true, message: "Enter new password" },
            { min: 8, message: "Minimum 8 characters" },
            { max: 72, message: "Maximum 72 characters" },
          ]}
        >
          <Input.Password prefix={<LockOutlined />} />
        </Form.Item>
        <Form.Item
          name="confirmPassword"
          label="Confirm Password"
          dependencies={["newPassword"]}
          rules={[
            { required: true, message: "Confirm your password" },
            ({ getFieldValue }) => ({
              validator(_, value) {
                if (!value || getFieldValue("newPassword") === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error("Passwords do not match"));
              },
            }),
          ]}
        >
          <Input.Password prefix={<LockOutlined />} />
        </Form.Item>
        <Form.Item>
          <Button
            type="primary"
            htmlType="submit"
            loading={loading}
            style={{ background: BRAND, borderColor: BRAND }}
          >
            Update password
          </Button>
        </Form.Item>
      </Form>
    </Card>
  );
}

export default function PlatformSettings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tabItems = [
    { key: "security", label: "Security / MFA", children: <MfaSecurityPanel /> },
    { key: "password", label: "Password", children: <PasswordTab /> },
    { key: "help-support", label: "Help & support", children: <HelpSupportPanel /> },
  ];
  const requestedTab = searchParams.get("tab");
  const activeTab = tabItems.some((tab) => tab.key === requestedTab) ? requestedTab : "security";

  return (
    <AppLayout>
      <PageShell
        title="Settings"
        subtitle="Security and account preferences for your platform operator"
        backPath={Constants.Paths.PLATFORM_HOME}
      >
        <Space orientation="vertical" size={16} style={{ width: "100%" }}>
          <Alert
            type="info"
            showIcon
            icon={<SafetyCertificateOutlined />}
            title="Platform account security"
            description={
              <Paragraph style={{ marginBottom: 0 }}>
                Two-factor authentication is enforced for platform operators outside development, and may also be enabled in local development. When policy requires MFA, it cannot be disabled. Use the Security / MFA tab to enroll or manage your authenticator and backup codes.
              </Paragraph>
            }
          />
          <Tabs
            activeKey={activeTab}
            onChange={(tab) => setSearchParams({ tab })}
            items={tabItems}
          />
        </Space>
      </PageShell>
    </AppLayout>
  );
}

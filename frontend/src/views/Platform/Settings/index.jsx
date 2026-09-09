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
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import Constants from "@constants";
import { BRAND } from "@constants/buyer";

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
            title="MFA is optional for platform operators"
            description={
              <Paragraph style={{ marginBottom: 0 }}>
                Enable two-factor authentication to protect high-privilege access.
                If MFA is enabled, you will be asked for a code (or backup code) at
                login. You can disable it again from this page.
              </Paragraph>
            }
          />
          <Tabs
            items={[
              {
                key: "security",
                label: "Security / MFA",
                children: <MfaSecurityPanel />,
              },
              {
                key: "password",
                label: "Password",
                children: <PasswordTab />,
              },
            ]}
          />
        </Space>
      </PageShell>
    </AppLayout>
  );
}

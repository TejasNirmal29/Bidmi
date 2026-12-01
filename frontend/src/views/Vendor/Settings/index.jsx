import React from "react";
import { Card, Form, Input, Button, Alert } from "antd";
import { LockOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import HelpSupportPanel from "@components/Settings/HelpSupportPanel";
import { VENDOR_ROUTES } from "@constants/vendor";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";

function PasswordTab() {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [loading, setLoading] = React.useState(false);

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
          <Alert
            type="info"
            showIcon
            title="Use a strong password with uppercase, lowercase, numbers, and symbols."
            style={{ marginBottom: 16 }}
          />
          <Button type="primary" htmlType="submit" loading={loading}>
            Update Password
          </Button>
        </Form.Item>
      </Form>
    </Card>
  );
}

export default function VendorSettings() {
  return (
    <AppLayout>
      <PageShell
        title="Account Settings"
        subtitle="Manage your security and password"
        backPath={VENDOR_ROUTES.home}
      >
        <MfaSecurityPanel />
        <PasswordTab />
        <Card style={{ borderRadius: 12, marginTop: 16 }}>
          <HelpSupportPanel />
        </Card>
      </PageShell>
    </AppLayout>
  );
}

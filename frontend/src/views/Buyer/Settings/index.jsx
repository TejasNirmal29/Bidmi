import React, { useState } from "react";
import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  Row,
  Tabs,
  Typography,
  message,
} from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import EmptyState from "@components/common/EmptyState";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import RfqListsPanel from "@components/Settings/RfqListsPanel";
import PoBrandingPanel from "@components/Settings/PoBrandingPanel";
import { BUYER_ROUTES, BRAND } from "@constants/buyer";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { canManageMfaPolicy } from "@utils/auth/roles";
import Services from "@services";
import Helpers from "@helpers/common";
import { formatDateTime } from "@utils/buyer/format";
import { useSearchParams } from "react-router-dom";

const { Text, Title } = Typography;
function ProfileTab({ profile, loading }) {
  return (
    <Card loading={loading} style={{ borderRadius: 12 }}>
      <Row gutter={[24, 24]} align="middle">
        <Col>
          <Avatar
            size={72}
            style={{ background: BRAND, fontSize: 28 }}
            icon={<UserOutlined />}
          >
            {profile?.name?.[0]?.toUpperCase()}
          </Avatar>
        </Col>
        <Col flex={1}>
          <Title level={4} style={{ margin: 0 }}>
            {profile?.name ?? "—"}
          </Title>
          <Text type="secondary">{profile?.jobTitle ?? "Buyer user"}</Text>
        </Col>
      </Row>

      <Descriptions
        column={{ xs: 1, md: 2 }}
        bordered
        size="small"
        style={{ marginTop: 24 }}
      >
        <Descriptions.Item label="Email">
          {profile?.email ?? "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Phone">
          {profile?.phone ?? "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Role">
          {profile?.role ?? "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Permission">
          {profile?.buyerPermission ?? "—"}
        </Descriptions.Item>
        <Descriptions.Item label="Last Login">
          {formatDateTime(profile?.lastLoginAt)}
        </Descriptions.Item>
        <Descriptions.Item label="Actor Type">
          {profile?.actorType ?? "—"}
        </Descriptions.Item>
      </Descriptions>
    </Card>
  );
}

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

export default function Settings() {
  const { skipQuery } = useBuyerAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "profile";
  const {
    data: profile,
    isLoading,
    isError,
    refetch,
  } = useGetMeQuery(undefined, {
    skip: skipQuery,
  });

  const tabItems = [
    {
      key: "profile",
      label: "Profile",
      children: <ProfileTab profile={profile} loading={isLoading} />,
    },
    {
      key: "security",
      label: "Security",
      children: (
        <>
          <MfaSecurityPanel />
          <PasswordTab />
        </>
      ),
    },
  ];

  if (canManageMfaPolicy(profile)) {
    tabItems.push({
      key: "lists",
      label: "Departments & Categories",
      children: <RfqListsPanel />,
    });
    tabItems.push({
      key: "po-pdf",
      label: "Purchase orders",
      children: <PoBrandingPanel />,
    });
    tabItems.push({
      key: "mfa-policy",
      label: "MFA Policy",
      children: <MfaSecurityPanel showPolicyControls policyOnly />,
    });
  }

  return (
    <AppLayout>
      <PageShell
        title="Settings"
        subtitle="Manage your profile, PO letterhead, lists, and account security"
        backPath={BUYER_ROUTES.home}
      >
        {isError ? (
          <EmptyState
            description="Failed to load profile"
            actionLabel="Retry"
            onAction={refetch}
          />
        ) : (
          <Tabs
            activeKey={tabItems.some((item) => item.key === activeTab) ? activeTab : "profile"}
            onChange={(key) => setSearchParams({ tab: key })}
            items={tabItems}
          />
        )}
      </PageShell>
    </AppLayout>
  );
}

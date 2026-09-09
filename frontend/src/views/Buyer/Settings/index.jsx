import React, { useEffect, useMemo, useState } from "react";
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
  Space,
  Tabs,
  Typography,
} from "antd";
import {
  CopyOutlined,
  GlobalOutlined,
  LinkOutlined,
  LockOutlined,
  UserOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import EmptyState from "@components/common/EmptyState";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import RfqListsPanel from "@components/Settings/RfqListsPanel";
import PoBrandingPanel from "@components/Settings/PoBrandingPanel";
import PlanUsageCard from "@components/PlanUsageCard";
import { BUYER_ROUTES, BRAND } from "@constants/buyer";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { canManageMfaPolicy, hasPlanFeature } from "@utils/auth/roles";
import Services from "@services";
import Helpers from "@helpers/common";
import { formatDateTime } from "@utils/buyer/format";
import { useSearchParams } from "react-router-dom";
import rfqOptionsAPI from "@services/rfqOptionsApi";

const { Text, Title, Link } = Typography;

function normalizeWebsiteHref(url) {
  if (!url) return null;
  const trimmed = String(url).trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed.replace(/^\/+/, "")}`;
}

function ProfileTab({ profile, loading, canEditCompany, onProfileRefresh }) {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [savingWebsite, setSavingWebsite] = useState(false);

  useEffect(() => {
    form.setFieldsValue({
      companyWebsite: profile?.companyWebsite ?? "",
    });
  }, [profile?.companyWebsite, form]);

  const portalLoginUrl = useMemo(() => {
    const slug = profile?.organizationSlug?.trim();
    if (!slug || typeof window === "undefined") return null;
    return `${window.location.origin}/auth/buyer-login/${encodeURIComponent(slug)}`;
  }, [profile?.organizationSlug]);

  const websiteHref = normalizeWebsiteHref(profile?.companyWebsite);

  const copyPortalUrl = async () => {
    if (!portalLoginUrl) return;
    try {
      await navigator.clipboard.writeText(portalLoginUrl);
      notify("success", { message: "Portal login link copied" });
    } catch {
      notify("error", { message: "Could not copy link" });
    }
  };

  const saveWebsite = async (values) => {
    setSavingWebsite(true);
    try {
      const updated = await rfqOptionsAPI.updatePoBranding({
        companyWebsite: values.companyWebsite?.trim() || null,
      });
      notify("success", { message: "Company website saved" });
      form.setFieldsValue({
        companyWebsite: updated?.companyWebsite ?? values.companyWebsite ?? "",
      });
      onProfileRefresh?.();
    } catch (error) {
      notify("error", {
        message: "Could not save website",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setSavingWebsite(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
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
            {profile?.organizationName ? (
              <div>
                <Text strong style={{ color: BRAND }}>
                  {profile.organizationName}
                </Text>
              </div>
            ) : null}
          </Col>
        </Row>

        <Descriptions
          column={{ xs: 1, md: 2 }}
          bordered
          size="small"
          style={{ marginTop: 24 }}
        >
          <Descriptions.Item label="Company">
            {profile?.organizationName || profile?.companyName || "—"}
          </Descriptions.Item>
          <Descriptions.Item label="Company website">
            {websiteHref ? (
              <Link href={websiteHref} target="_blank" rel="noopener noreferrer">
                <GlobalOutlined /> {profile.companyWebsite}
              </Link>
            ) : (
              "—"
            )}
          </Descriptions.Item>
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

      <Card
        title={
          <Space>
            <LinkOutlined />
            Company URLs
          </Space>
        }
        style={{ borderRadius: 12 }}
        loading={loading}
      >
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          {portalLoginUrl ? (
            <div>
              <Text type="secondary" style={{ display: "block", marginBottom: 6 }}>
                Buyer portal login link
              </Text>
              <FlexRowCopy
                value={portalLoginUrl}
                onCopy={copyPortalUrl}
              />
            </div>
          ) : null}

          {canEditCompany ? (
            <Form
              form={form}
              layout="vertical"
              onFinish={saveWebsite}
              style={{ maxWidth: 520 }}
            >
              <Form.Item
                name="companyWebsite"
                label="Company website"
                extra="Public company site (https://…). Shown on your profile."
                rules={[
                  {
                    validator: (_, value) => {
                      const v = String(value || "").trim();
                      if (!v) return Promise.resolve();
                      if (/^https?:\/\/.+/i.test(v) || /^www\./i.test(v)) {
                        return Promise.resolve();
                      }
                      return Promise.reject(
                        new Error("Enter a valid URL (https://… or www.…)"),
                      );
                    },
                  },
                ]}
              >
                <Input
                  prefix={<GlobalOutlined style={{ color: "#bfbfbf" }} />}
                  placeholder="https://www.example.com"
                  allowClear
                />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={savingWebsite}>
                Save website
              </Button>
            </Form>
          ) : !websiteHref ? (
            <Text type="secondary">
              Ask a procurement admin to add your company website.
            </Text>
          ) : null}
        </Space>
      </Card>
    </Space>
  );
}

function FlexRowCopy({ value, onCopy }) {
  return (
    <Space.Compact style={{ width: "100%", maxWidth: 640 }}>
      <Input value={value} readOnly />
      <Button icon={<CopyOutlined />} onClick={onCopy}>
        Copy
      </Button>
    </Space.Compact>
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
  const { skipQuery, user } = useBuyerAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "profile";
  const showPurchaseOrders = hasPlanFeature(user, "purchaseOrders");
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
      children: (
        <ProfileTab
          profile={profile}
          loading={isLoading}
          canEditCompany={canManageMfaPolicy(profile)}
          onProfileRefresh={refetch}
        />
      ),
    },
    {
      key: "plan",
      label: "Plan & usage",
      children: <PlanUsageCard />,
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
    if (showPurchaseOrders) {
      tabItems.push({
        key: "po-pdf",
        label: "Purchase orders",
        children: <PoBrandingPanel />,
      });
    }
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

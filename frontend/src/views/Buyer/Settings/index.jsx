import React, { useEffect, useMemo, useState } from "react";
import { useGetIravyaCatalogQuery } from "@redux/api/iravyaProcurementApi";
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
  Select,
  Space,
  Switch,
  Tabs,
  Typography,
  Divider,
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
import HelpSupportPanel from "@components/Settings/HelpSupportPanel";
import PlanUsageCard from "@components/PlanUsageCard";
import { BUYER_ROUTES, BRAND } from "@constants/buyer";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { canManageMfaPolicy, hasPlanFeature, isBuyerAdmin } from "@utils/auth/roles";
import Services from "@services";
import https from "@services/https";
import Helpers from "@helpers/common";
import { formatDateTime } from "@utils/buyer/format";
import { Link as RouterLink, useSearchParams } from "react-router-dom";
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
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const { data: iravyaCatalogData } = useGetIravyaCatalogQuery();
  const industryCatalogs = Array.isArray(iravyaCatalogData?.catalogs)
    ? iravyaCatalogData.catalogs
    : Array.isArray(iravyaCatalogData?.data?.catalogs)
      ? iravyaCatalogData.data.catalogs
      : Array.isArray(iravyaCatalogData)
        ? iravyaCatalogData
        : [];
  const mappedCatalogs = industryCatalogs
    .map((c) => c?.name || c?.title || c?.label)
    .filter(Boolean);
  const organizationTypeOptions = mappedCatalogs.length
    ? mappedCatalogs.map((name) => ({ value: name, label: name }))
    : [
        { value: "Manufacturing", label: "Manufacturing" },
        { value: "Construction & Infrastructure", label: "Construction & Infrastructure" },
        { value: "IT & Software Services", label: "IT & Software Services" },
        { value: "Healthcare & Pharma", label: "Healthcare & Pharma" },
        { value: "Retail & E-Commerce", label: "Retail & E-Commerce" },
        { value: "Logistics & Supply Chain", label: "Logistics & Supply Chain" },
        { value: "Energy & Utilities", label: "Energy & Utilities" },
        { value: "Automotive & Engineering", label: "Automotive & Engineering" },
        { value: "FMCG & Food Processing", label: "FMCG & Food Processing" },
        { value: "Education & Research", label: "Education & Research" },
        { value: "Government / Public Sector", label: "Government / Public Sector" },
        { value: "Other", label: "Other" },
      ];
  const [profileForm] = Form.useForm();

  const startEditing = () => {
    profileForm.setFieldsValue({
      name: profile?.name ?? "",
      jobTitle: profile?.jobTitle ?? "",
      phone: profile?.phone ?? "",
    });
    setEditing(true);
  };

  const handleSaveProfile = async (values) => {
    setSaving(true);
    try {
      await https.patch("/auth/me", {
        name: values.name?.trim(),
        jobTitle: values.jobTitle?.trim() || null,
        phone: values.phone?.trim() || null,
      });
      notify("success", { message: "Profile updated" });
      setEditing(false);
      onProfileRefresh?.();
    } catch (error) {
      notify("error", { message: error?.response?.data?.message || "Could not update profile" });
    } finally {
      setSaving(false);
    }
  };

  const portalLoginUrl = useMemo(() => {
    return typeof window === "undefined" ? null : `${window.location.origin}/auth/buyer-login`;
  }, []);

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
          <Col>
            {!editing && (
              <Button onClick={startEditing} style={{ borderRadius: 10 }}>
                Edit Profile
              </Button>
            )}
          </Col>
        </Row>

        {editing ? (
          <Form
            form={profileForm}
            layout="vertical"
            onFinish={handleSaveProfile}
            style={{ marginTop: 24 }}
          >
            <Row gutter={[16, 0]}>
              <Col xs={24} md={8}>
                <Form.Item
                  name="name"
                  label="Full name"
                  rules={[{ required: true, message: "Please enter your name" }, { max: 120 }]}
                >
                  <Input placeholder="Enter your full name" maxLength={120} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="jobTitle" label="Job title" rules={[{ max: 120 }]}>
                  <Input placeholder="e.g. Procurement Manager" maxLength={120} />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item name="phone" label="Phone" rules={[{ max: 40 }]}>
                  <Input placeholder="e.g. +91 98765 43210" maxLength={40} />
                </Form.Item>
              </Col>
            </Row>
            <Space>
              <Button
                type="primary"
                htmlType="submit"
                loading={saving}
                style={{ background: BRAND, borderColor: BRAND, borderRadius: 10 }}
              >
                Save changes
              </Button>
              <Button onClick={() => setEditing(false)} style={{ borderRadius: 10 }}>
                Cancel
              </Button>
            </Space>
          </Form>
        ) : null}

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

          {!websiteHref ? (
            <Text type="secondary">
              {canEditCompany ? "Add the company website in Organization settings." : "Ask an organization admin to add the company website."}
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

function OrganizationSettingsTab({ canEdit, canManageSelfApproval, profile, onProfileRefresh }) {
  const notify = useNotifier();
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allowAdminSelfApproval, setAllowAdminSelfApproval] = useState(false);
  const [savingSelfApproval, setSavingSelfApproval] = useState(false);
  const [selfApprovalLoaded, setSelfApprovalLoaded] = useState(false);
  const { data: iravyaCatalogData } = useGetIravyaCatalogQuery();
  const industryCatalogs = Array.isArray(iravyaCatalogData?.catalogs)
    ? iravyaCatalogData.catalogs
    : Array.isArray(iravyaCatalogData?.data?.catalogs)
      ? iravyaCatalogData.data.catalogs
      : Array.isArray(iravyaCatalogData)
        ? iravyaCatalogData
        : [];
  const mappedCatalogs = industryCatalogs
    .map((c) => c?.name || c?.title || c?.label)
    .filter(Boolean);
  const organizationTypeOptions = mappedCatalogs.length
    ? mappedCatalogs.map((name) => ({ value: name, label: name }))
    : [
        { value: "Manufacturing", label: "Manufacturing" },
        { value: "Construction & Infrastructure", label: "Construction & Infrastructure" },
        { value: "IT & Software Services", label: "IT & Software Services" },
        { value: "Healthcare & Pharma", label: "Healthcare & Pharma" },
        { value: "Retail & E-Commerce", label: "Retail & E-Commerce" },
        { value: "Logistics & Supply Chain", label: "Logistics & Supply Chain" },
        { value: "Energy & Utilities", label: "Energy & Utilities" },
        { value: "Automotive & Engineering", label: "Automotive & Engineering" },
        { value: "FMCG & Food Processing", label: "FMCG & Food Processing" },
        { value: "Education & Research", label: "Education & Research" },
        { value: "Government / Public Sector", label: "Government / Public Sector" },
        { value: "Other", label: "Other" },
      ];
  const [loadError, setLoadError] = useState(false);

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const data = await rfqOptionsAPI.getPoBranding();
      setAllowAdminSelfApproval(data.allowAdminSelfApproval === true);
      setSelfApprovalLoaded(true);
      form.setFieldsValue({
        companyName: data.companyName ?? profile?.companyName ?? profile?.organizationName ?? "",
        companyType: data.companyType ?? "",
        companyWebsite: data.companyWebsite ?? "",
        companyAddress: data.companyAddress ?? "",
        companyCity: data.companyCity ?? "",
        companyState: data.companyState ?? "",
        companyPincode: data.companyPincode ?? "",
        companyPhone: data.companyPhone ?? "",
        companyGstNumber: data.companyGstNumber ?? "",
        companyContactName: data.companyContactName ?? "",
        billingEmail: data.billingEmail ?? "",
      });
    } catch (error) {
      setLoadError(true);
      setSelfApprovalLoaded(false);
      notify("error", { message: "Organization settings unavailable", description: Helpers.errorHandler(error) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, [profile?.organizationId]);

  const save = async (values) => {
    setSaving(true);
    try {
      const data = await rfqOptionsAPI.updatePoBranding({
        companyName: values.companyName?.trim() || null,
        companyType: values.companyType?.trim() || null,
        companyWebsite: values.companyWebsite?.trim() || null,
        companyAddress: values.companyAddress?.trim() || null,
        companyCity: values.companyCity?.trim() || null,
        companyState: values.companyState?.trim() || null,
        companyPincode: values.companyPincode?.trim() || null,
        companyPhone: values.companyPhone?.trim() || null,
        companyGstNumber: values.companyGstNumber?.trim() || null,
        companyContactName: values.companyContactName?.trim() || null,
        billingEmail: values.billingEmail?.trim() || null,
      });
      form.setFieldsValue(data);
      notify("success", { message: "Organization profile saved" });
      onProfileRefresh?.();
    } catch (error) {
      notify("error", { message: "Organization profile was not saved", description: Helpers.errorHandler(error) });
    } finally {
      setSaving(false);
    }
  };

  const saveSelfApprovalPolicy = async (enabled) => {
    setSavingSelfApproval(true);
    try {
      const data = await rfqOptionsAPI.updatePoBranding({ allowAdminSelfApproval: enabled });
      setAllowAdminSelfApproval(data.allowAdminSelfApproval === true);
      notify("success", { message: "Approval workflow setting saved" });
    } catch (error) {
      notify("error", { message: "Approval workflow setting was not saved", description: Helpers.errorHandler(error) });
    } finally {
      setSavingSelfApproval(false);
    }
  };

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Card title="Organization profile" loading={loading} style={{ borderRadius: 12 }}>
        <Text type="secondary">Manage the company information used by BID MI and purchase-order documents.</Text>
        {loadError ? <Alert style={{ marginTop: 16 }} type="error" showIcon message="Could not load organization settings" action={<Button onClick={load}>Retry</Button>} /> : null}
        <Form form={form} layout="vertical" onFinish={save} style={{ marginTop: 20 }} disabled={!canEdit}>
          <Row gutter={[16, 0]}>
            <Col xs={24} md={12}><Form.Item name="companyName" label="Legal/business name" rules={[{ max: 200 }]}><Input maxLength={200} /></Form.Item></Col>
            <Col xs={24} md={12}>
              <Form.Item name="companyType" label="Industry type">
                <Select
                  allowClear
                  showSearch
                  placeholder="Select industry type"
                  options={organizationTypeOptions}
                />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}><Form.Item name="companyContactName" label="Primary contact" rules={[{ max: 200 }]}><Input maxLength={200} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="companyWebsite" label="Website" rules={[{ type: "url", warningOnly: false, message: "Enter a valid website URL" }]}><Input placeholder="https://example.com" /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="companyPhone" label="Business phone"><Input maxLength={30} /></Form.Item></Col>
            <Col xs={24}><Form.Item name="companyAddress" label="Business address"><Input.TextArea maxLength={500} rows={2} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="companyCity" label="City"><Input maxLength={200} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="companyState" label="State"><Input maxLength={200} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="companyPincode" label="Postal code"><Input maxLength={20} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="companyGstNumber" label="GSTIN"><Input maxLength={30} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="billingEmail" label="Billing email" rules={[{ type: "email", message: "Enter a valid billing email" }]}><Input type="email" autoComplete="email" maxLength={200} /></Form.Item></Col>
          </Row>
          {canEdit ? <Button type="primary" htmlType="submit" loading={saving}>Save organization</Button> : <Alert type="info" showIcon message="Organization administrators can edit these details." />}
        </Form>
      </Card>
      <Card title="Approval Workflow" loading={loading} style={{ borderRadius: 12 }}>
        <Space direction="vertical" size={14} style={{ width: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            <div>
              <Text strong>Allow administrator self-approval</Text>
              <div>
                <Text type="secondary">
                  Allow authorized organization administrators to approve Purchase Orders they created themselves. This does not bypass the organization’s configured approval threshold or required approval workflow.
                </Text>
              </div>
            </div>
            <Switch
              aria-label="Allow administrator self-approval"
              checked={allowAdminSelfApproval}
              loading={savingSelfApproval}
              disabled={!canManageSelfApproval || loading || savingSelfApproval || !selfApprovalLoaded}
              onChange={saveSelfApprovalPolicy}
            />
          </div>
          {loadError ? <Alert type="error" showIcon message="The saved approval setting could not be loaded. Retry organization settings before changing it." action={<Button onClick={load}>Retry</Button>} /> : null}
          {!canManageSelfApproval ? <Alert type="info" showIcon message="Only an organization Super Admin can change this setting." /> : null}
          {allowAdminSelfApproval ? (
            <Alert type="warning" showIcon message="Administrator self-approval is enabled for this organization." />
          ) : (
            <Alert type="info" showIcon message="Self-approval is disabled. An independent authorized approver must approve the creator’s Purchase Order." />
          )}
        </Space>
      </Card>
      <Card title="Workspace management" style={{ borderRadius: 12 }}>
        <Space wrap>
          {canEdit ? <RouterLink to={BUYER_ROUTES.team}>Manage team members</RouterLink> : <Text type="secondary">Team management is available to organization administrators.</Text>}
          <RouterLink to={BUYER_ROUTES.billing}>Subscription &amp; billing</RouterLink>
        </Space>
        <Divider />
        <Alert type="info" showIcon message="Billing and trial policies" description="Trial enrollment, paid plan changes, and entitlements follow approved server-side billing policy. Unapproved commercial terms remain unavailable for checkout." />
      </Card>
    </Space>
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
  const [helpSubTab, setHelpSubTab] = useState("youtube");
  const [helpHover, setHelpHover] = useState(false);
  const showPurchaseOrders = hasPlanFeature(user, "purchaseOrders");
  const canManageBilling = isBuyerAdmin(user);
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
    ...(canManageBilling
      ? [
          {
            key: "organization",
            label: "Organization",
            children: (
              <OrganizationSettingsTab
                canEdit={canManageMfaPolicy(profile)}
                canManageSelfApproval={
                  canManageMfaPolicy(profile) &&
                  profile?.actorType === "BUYER" &&
                  profile?.role === "BUYER" &&
                  profile?.superAdminLevel === "PROCUREMENT_ADMIN" &&
                  Boolean(profile?.organizationId)
                }
                profile={profile}
                onProfileRefresh={refetch}
              />
            ),
          },
        ]
      : []),
    ...(canManageBilling
      ? [
          {
            key: "plan",
            label: "Plan & usage",
            children: <PlanUsageCard />,
          },
        ]
      : []),
    ...(canManageMfaPolicy(profile)
      ? [
          {
            key: "lists",
            label: "Departments & Categories",
            children: <RfqListsPanel />,
          },
          ...(showPurchaseOrders
            ? [
                {
                  key: "po-pdf",
                  label: "Purchase orders",
                  children: <PoBrandingPanel />,
                },
              ]
            : []),
        ]
      : []),
    {
      key: "security",
      label: "Security",
      children: (
        <>
          <MfaSecurityPanel showPolicyControls={canManageMfaPolicy(profile)} />
          <PasswordTab />
        </>
      ),
    },
    {
      key: "help-support",
      label: "Help & support",
      children: <HelpSupportPanel key={helpSubTab} defaultTab={helpSubTab} />,
    },
  ];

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
          <div style={{ display: "flex", alignItems: "flex-start", gap: 24, flexWrap: "wrap" }}>
            <div
              style={{
                width: 240,
                flexShrink: 0,
                background: "#ffffff",
                border: "1px solid #eceef2",
                borderRadius: 16,
                padding: 10,
                boxShadow: "0 2px 10px rgba(0,0,0,0.03)",
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              {tabItems.map((item) => {
                const currentKey = tabItems.some((t) => t.key === activeTab) ? activeTab : "profile";
                const isActive = item.key === currentKey;
                const isHelp = item.key === "help-support";
                const btn = (
                  <button
                    key={item.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setSearchParams({ tab: item.key })}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      width: "100%",
                      padding: "11px 14px",
                      border: "none",
                      borderRadius: 10,
                      cursor: "pointer",
                      textAlign: "left",
                      fontSize: 14,
                      fontWeight: isActive ? 600 : 500,
                      background: isActive ? "#701a40" : "transparent",
                      color: isActive ? "#ffffff" : "#262626",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>{item.label}</span>
                    <span style={{ opacity: isActive ? 0.9 : 0.45, fontSize: 12 }}>›</span>
                  </button>
                );

                if (!isHelp) return btn;

                const helpSubItems = [
                  { key: "youtube", label: "YouTube Videos" },
                  { key: "faq", label: "FAQ" },
                  { key: "expert", label: "Talk to an Expert" },
                ];

                return (
                  <div
                    key={item.key}
                    style={{ position: "relative" }}
                    onMouseEnter={() => setHelpHover(true)}
                    onMouseLeave={() => setHelpHover(false)}
                  >
                    {btn}
                    {helpHover && (
                      <div
                        style={{
                          position: "absolute",
                          top: 0,
                          left: "100%",
                          paddingLeft: 8,
                          zIndex: 50,
                        }}
                      >
                        <div
                          style={{
                            width: 220,
                            background: "#ffffff",
                            border: "1px solid #eceef2",
                            borderRadius: 14,
                            padding: 8,
                            boxShadow: "0 10px 28px rgba(0,0,0,0.10)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                          }}
                        >
                          {helpSubItems.map((sub) => {
                            const subActive = isActive && helpSubTab === sub.key;
                            return (
                              <button
                                key={sub.key}
                                type="button"
                                onClick={() => {
                                  setHelpSubTab(sub.key);
                                  setSearchParams({ tab: "help-support" });
                                  setHelpHover(false);
                                }}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  width: "100%",
                                  padding: "9px 12px",
                                  border: "none",
                                  borderRadius: 8,
                                  background: subActive ? "#fdf2f6" : "transparent",
                                  color: subActive ? "#701a40" : "#374151",
                                  fontWeight: subActive ? 600 : 500,
                                  fontSize: 13.5,
                                  cursor: "pointer",
                                  textAlign: "left",
                                }}
                              >
                                <span>{sub.label}</span>
                                {subActive && <span style={{ fontSize: 12 }}>›</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div
              style={{
                flex: 1,
                minWidth: 300,
                background: "#ffffff",
                border: "1px solid #eceef2",
                borderRadius: 16,
                padding: 24,
                boxShadow: "0 2px 10px rgba(0,0,0,0.03)",
              }}
            >
              {(tabItems.find((item) => item.key === activeTab) ?? tabItems[0])?.children}
            </div>
          </div>
        )}
      </PageShell>
    </AppLayout>
  );
}

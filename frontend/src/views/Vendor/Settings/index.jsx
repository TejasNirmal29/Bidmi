import React from "react";
import { useSearchParams } from "react-router-dom";
import { Card, Form, Input, Button, Alert } from "antd";
import { LockOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import HelpSupportPanel from "@components/Settings/HelpSupportPanel";
import VendorProfilePage from "../Profile";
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
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get("tab") || "company-profile";
  const [helpSubTab, setHelpSubTab] = React.useState("youtube");
  const [helpHover, setHelpHover] = React.useState(false);

  const tabItems = [
    {
      key: "company-profile",
      label: "Company Profile",
      children: <VendorProfilePage embedded />,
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
    {
      key: "help-support",
      label: "Help & support",
      children: <HelpSupportPanel key={helpSubTab} defaultTab={helpSubTab} />,
    },
  ];

  const helpSubItems = [
    { key: "youtube", label: "YouTube Videos" },
    { key: "faq", label: "FAQ" },
    { key: "expert", label: "Talk to an Expert" },
  ];

  const currentKey = tabItems.some((item) => item.key === activeTab) ? activeTab : "company-profile";
  const currentTab = tabItems.find((item) => item.key === currentKey) ?? tabItems[0];

  return (
    <AppLayout>
      <PageShell
        title="Settings"
        subtitle="Manage your account security and support"
        backPath={VENDOR_ROUTES.home}
      >
        <div style={{ display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div
            role="tablist"
            aria-orientation="vertical"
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
                          width: 200,
                          background: "#ffffff",
                          border: "1px solid #eceef2",
                          borderRadius: 14,
                          padding: 8,
                          boxShadow: "0 10px 28px rgba(0,0,0,0.12)",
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
            {currentTab?.children}
          </div>
        </div>
      </PageShell>
    </AppLayout>
  );
}

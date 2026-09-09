import React, { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Form,
  Input,
  Modal,
  Space,
  Switch,
  Tag,
  Typography,
} from "antd";
import {
  CopyOutlined,
  DownloadOutlined,
  KeyOutlined,
  SafetyCertificateOutlined,
} from "@ant-design/icons";
import { useNotifier } from "@components/NotificationProvider";
import Services from "@services";
import Helpers from "@helpers/common";
import { BRAND } from "@constants/buyer";
import { useGetMeQuery } from "@redux/features/auth/authApi";

const { Text, Paragraph, Title } = Typography;

function BackupCodesModal({ codes, open, onClose, requireAck = false }) {
  const notify = useNotifier();

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      notify("success", {
        message: "Copied",
        description: "Backup codes copied to clipboard.",
      });
    } catch {
      notify("error", {
        message: "Copy failed",
        description: "Could not copy codes. Save them manually.",
      });
    }
  };

  const downloadTxt = () => {
    const body = [
      "Bidmi MFA backup codes",
      `Generated: ${new Date().toISOString()}`,
      "",
      "Each code can be used once if you lose access to your authenticator app.",
      "",
      ...codes.map((code, i) => `${i + 1}. ${code}`),
      "",
    ].join("\n");
    const blob = new Blob([body], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bidmi-mfa-backup-codes-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      open={open}
      title="Save your MFA backup codes"
      closable={!requireAck}
      maskClosable={!requireAck}
      keyboard={!requireAck}
      onCancel={requireAck ? undefined : onClose}
      footer={[
        <Button key="copy" icon={<CopyOutlined />} onClick={copyAll}>
          Copy all
        </Button>,
        <Button key="download" icon={<DownloadOutlined />} onClick={downloadTxt}>
          Download .txt
        </Button>,
        <Button key="done" type="primary" onClick={onClose}>
          I saved these codes
        </Button>,
      ]}
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 16 }}
        title="Store these codes somewhere safe. Each works once, then is removed."
        description="You will need one if you lose your authenticator device."
      />
      <Space orientation="vertical" style={{ width: "100%" }} size={6}>
        {codes.map((code, index) => (
          <Text key={`${code}-${index}`} code style={{ fontSize: 15 }}>
            {index + 1}. {code}
          </Text>
        ))}
      </Space>
    </Modal>
  );
}

export default function MfaSecurityPanel({
  showPolicyControls = false,
  policyOnly = false,
  onLoginComplete,
  mfaToken = null,
  setupMode = false,
  requiredCopy,
}) {
  const notify = useNotifier();
  const { data: profile, refetch } = useGetMeQuery(undefined, {
    skip: Boolean(mfaToken),
  });

  const [mfaStatus, setMfaStatus] = useState(null);
  const [statusLoading, setStatusLoading] = useState(!mfaToken && !setupMode);
  const [setupData, setSetupData] = useState(null);
  const [setupLoading, setSetupLoading] = useState(false);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [disableLoading, setDisableLoading] = useState(false);
  const [regenLoading, setRegenLoading] = useState(false);
  const [backupCodes, setBackupCodes] = useState([]);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [pendingLoginData, setPendingLoginData] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [policyLoading, setPolicyLoading] = useState(false);
  const [confirmForm] = Form.useForm();
  const [disableForm] = Form.useForm();
  const [regenForm] = Form.useForm();

  const loadMfaStatus = useCallback(async () => {
    if (mfaToken) {
      setMfaStatus({ mfaEnabled: false, enforced: false, backupCodesRemaining: 0 });
      setStatusLoading(false);
      return;
    }
    setStatusLoading(true);
    try {
      const res = await Services.getMfaStatus();
      setMfaStatus(res?.data ?? res);
    } catch {
      setMfaStatus(null);
    } finally {
      setStatusLoading(false);
    }
  }, [mfaToken]);

  useEffect(() => {
    void loadMfaStatus();
  }, [loadMfaStatus]);

  useEffect(() => {
    if (!showPolicyControls) return;
    Services.getMfaPolicy()
      .then((res) => setPolicy(res.data))
      .catch(() => {});
  }, [showPolicyControls]);

  const status = {
    mfaEnabled: mfaStatus?.mfaEnabled ?? profile?.mfaEnabled,
    mfaEnforced: mfaStatus?.enforced ?? profile?.mfaEnforced,
    backupCodesRemaining:
      mfaStatus?.backupCodesRemaining ?? profile?.backupCodesRemaining,
  };
  const isEnabled = setupMode ? false : Boolean(status.mfaEnabled);
  const isEnforced = Boolean(status.mfaEnforced);

  const refreshAll = async () => {
    await Promise.all([loadMfaStatus(), refetch?.()]);
  };

  const finishBackupModal = () => {
    setBackupModalOpen(false);
    const loginData = pendingLoginData;
    setPendingLoginData(null);
    if (loginData && onLoginComplete) {
      onLoginComplete(loginData);
      return;
    }
    void refreshAll();
  };

  const startSetup = async () => {
    setSetupLoading(true);
    try {
      const res = await Services.initMfaSetup(mfaToken ? { mfaToken } : {});
      setSetupData(res.data);
      notify("success", {
        message: "Setup started",
        description: "Scan the QR code or enter the secret manually.",
      });
    } catch (error) {
      const message = Helpers.errorHandler(error);
      if (/already enabled/i.test(message)) {
        await refreshAll();
        notify("info", {
          message: "MFA already enabled",
          description: "Your authenticator is already linked to this account.",
        });
      } else {
        notify("error", {
          message: "Setup failed",
          description: message,
        });
      }
    } finally {
      setSetupLoading(false);
    }
  };

  const confirmSetup = async (values) => {
    setConfirmLoading(true);
    try {
      const res = await Services.confirmMfaSetup({
        code: values.code,
        ...(mfaToken ? { mfaToken } : {}),
      });
      const codes = res.data?.backupCodes ?? [];
      setSetupData(null);
      confirmForm.resetFields();
      notify("success", {
        message: "MFA enabled",
        description: "Authenticator app linked. Save your backup codes now.",
      });

      if (codes.length) {
        setBackupCodes(codes);
        setBackupModalOpen(true);
        setMfaStatus((prev) => ({
          ...(prev ?? {}),
          mfaEnabled: true,
          backupCodesRemaining: codes.length,
        }));
        if (onLoginComplete && res.data?.tokens) {
          setPendingLoginData(res.data);
        } else {
          setPendingLoginData(null);
        }
      } else if (onLoginComplete && res.data?.tokens) {
        onLoginComplete(res.data);
      } else {
        void refreshAll();
      }
    } catch (error) {
      notify("error", {
        message: "Verification failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setConfirmLoading(false);
    }
  };

  const disableMfa = async (values) => {
    setDisableLoading(true);
    try {
      await Services.disableMfa(values);
      disableForm.resetFields();
      await refreshAll();
      notify("success", {
        message: "MFA disabled",
        description: "Two-factor authentication has been turned off.",
      });
    } catch (error) {
      notify("error", {
        message: "Disable failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setDisableLoading(false);
    }
  };

  const regenerateCodes = async (values) => {
    setRegenLoading(true);
    try {
      const res = await Services.regenerateMfaBackupCodes(values);
      setBackupCodes(res.data?.backupCodes ?? []);
      setPendingLoginData(null);
      setBackupModalOpen(true);
      regenForm.resetFields();
      await refreshAll();
      notify("success", {
        message: "New backup codes ready",
        description: "Previous codes no longer work. Save these now.",
      });
    } catch (error) {
      notify("error", {
        message: "Regeneration failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setRegenLoading(false);
    }
  };

  const savePolicy = async (checked, field) => {
    if (!policy) return;
    setPolicyLoading(true);
    const next = { ...policy, [field]: checked };
    try {
      const res = await Services.updateMfaPolicy(next);
      setPolicy(res.data);
      notify("success", {
        message: "Policy updated",
        description: "MFA enforcement settings saved.",
      });
    } catch (error) {
      notify("error", {
        message: "Update failed",
        description: Helpers.errorHandler(error),
      });
    } finally {
      setPolicyLoading(false);
    }
  };

  return (
    <>
      {!policyOnly ? (
        <Card
          loading={statusLoading}
          title={
            <Flex align="center" gap={8}>
              <SafetyCertificateOutlined style={{ color: BRAND }} />
              <span>Two-Factor Authentication</span>
            </Flex>
          }
          style={{ borderRadius: 12, marginBottom: 16 }}
        >
          <Descriptions column={1} size="small" bordered>
            <Descriptions.Item label="Status">
              {isEnabled ? (
                <Tag color="success">Enabled</Tag>
              ) : (
                <Tag color="default">Not configured</Tag>
              )}
              {isEnforced ? (
                <Tag color="orange">Required by organization</Tag>
              ) : null}
            </Descriptions.Item>
            {!setupMode && status.backupCodesRemaining != null ? (
              <Descriptions.Item label="Backup codes remaining">
                {status.backupCodesRemaining}
              </Descriptions.Item>
            ) : null}
          </Descriptions>

          {setupMode || !isEnabled ? (
            <div style={{ marginTop: 20 }}>
              {setupMode ? (
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 16 }}
                  title={
                    requiredCopy ||
                    "MFA is required. Set up an authenticator app, then save the backup codes shown after verification."
                  }
                />
              ) : null}

              {!setupData ? (
                <Button
                  type="primary"
                  loading={setupLoading || statusLoading}
                  disabled={statusLoading}
                  onClick={startSetup}
                >
                  Set up authenticator app
                </Button>
              ) : (
                <Space orientation="vertical" size="large" style={{ width: "100%" }}>
                  <Flex gap={24} wrap="wrap">
                    <img
                      src={setupData.qrCodeDataUrl}
                      alt="MFA QR code"
                      width={180}
                      height={180}
                      style={{ borderRadius: 8, border: "1px solid #eee" }}
                    />
                    <div style={{ flex: 1, minWidth: 220 }}>
                      <Title level={5}>Manual entry</Title>
                      <Paragraph copyable={{ text: setupData.manualSecret }}>
                        <Text code>{setupData.manualSecret}</Text>
                      </Paragraph>
                      <Text type="secondary">
                        Use Google Authenticator, Microsoft Authenticator, or any
                        TOTP app.
                      </Text>
                    </div>
                  </Flex>

                  <Form form={confirmForm} layout="vertical" onFinish={confirmSetup}>
                    <Form.Item
                      name="code"
                      label="Verification code"
                      rules={[
                        { required: true, message: "Enter the 6-digit code" },
                      ]}
                    >
                      <Input
                        prefix={<KeyOutlined />}
                        placeholder="000000"
                        maxLength={8}
                        inputMode="numeric"
                      />
                    </Form.Item>
                    <Button
                      type="primary"
                      htmlType="submit"
                      loading={confirmLoading}
                    >
                      Verify and enable MFA
                    </Button>
                  </Form>
                </Space>
              )}
            </div>
          ) : (
            <Space
              orientation="vertical"
              size="large"
              style={{ width: "100%", marginTop: 20 }}
            >
              {!isEnforced ? (
                <Card type="inner" title="Disable MFA" size="small">
                  <Form form={disableForm} layout="vertical" onFinish={disableMfa}>
                    <Form.Item
                      name="password"
                      label="Current password"
                      rules={[{ required: true, message: "Enter your password" }]}
                    >
                      <Input.Password />
                    </Form.Item>
                    <Form.Item
                      name="code"
                      label="Authenticator code"
                      rules={[
                        { required: true, message: "Enter verification code" },
                      ]}
                    >
                      <Input placeholder="000000" maxLength={8} />
                    </Form.Item>
                    <Button danger htmlType="submit" loading={disableLoading}>
                      Disable MFA
                    </Button>
                  </Form>
                </Card>
              ) : (
                <Alert
                  type="info"
                  showIcon
                  title="MFA is enforced by your administrator and cannot be disabled."
                />
              )}

              <Card type="inner" title="Backup codes" size="small">
                <Paragraph type="secondary">
                  You get 10 one-time recovery codes when MFA is enabled. Regenerate
                  them if you lose the list or run low (
                  {status.backupCodesRemaining ?? 0} remaining).
                </Paragraph>
                <Form form={regenForm} layout="vertical" onFinish={regenerateCodes}>
                  <Form.Item
                    name="password"
                    label="Current password"
                    rules={[{ required: true, message: "Enter your password" }]}
                  >
                    <Input.Password />
                  </Form.Item>
                  <Form.Item
                    name="code"
                    label="Authenticator code"
                    rules={[
                      { required: true, message: "Enter verification code" },
                    ]}
                  >
                    <Input placeholder="000000" maxLength={8} />
                  </Form.Item>
                  <Button htmlType="submit" loading={regenLoading}>
                    Regenerate backup codes
                  </Button>
                </Form>
              </Card>
            </Space>
          )}
        </Card>
      ) : null}

      {showPolicyControls && policy ? (
        <Card title="MFA enforcement policy" style={{ borderRadius: 12 }}>
          <Space orientation="vertical" size="large" style={{ width: "100%" }}>
            <Flex justify="space-between" align="center">
              <div>
                <Text strong>Require MFA for all buyers</Text>
                <br />
                <Text type="secondary">
                  Buyers must set up MFA before accessing the platform.
                </Text>
              </div>
              <Switch
                checked={policy.requireMfaBuyers}
                loading={policyLoading}
                onChange={(checked) => savePolicy(checked, "requireMfaBuyers")}
              />
            </Flex>
            <Flex justify="space-between" align="center">
              <div>
                <Text strong>Require MFA for all vendors</Text>
                <br />
                <Text type="secondary">
                  Vendors must set up MFA before accessing the platform.
                </Text>
              </div>
              <Switch
                checked={policy.requireMfaVendors}
                loading={policyLoading}
                onChange={(checked) => savePolicy(checked, "requireMfaVendors")}
              />
            </Flex>
          </Space>
        </Card>
      ) : null}

      <BackupCodesModal
        codes={backupCodes}
        open={backupModalOpen}
        requireAck={Boolean(pendingLoginData)}
        onClose={finishBackupModal}
      />
    </>
  );
}

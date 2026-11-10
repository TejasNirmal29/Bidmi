import { useState } from "react";
import { Alert, Button, Card, Descriptions, Input, Modal, Space, Table, Tag, Typography, message } from "antd";
import { ReloadOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import {
  useGetPlatformBillingTestModeQuery,
  useLazyGetPlatformBillingTestModeMappingsQuery,
  useVerifyPlatformBillingTestProviderMutation,
  useEnablePlatformBillingTestCheckoutMutation,
  useDisablePlatformBillingTestCheckoutMutation,
} from "@redux/api/platformApi";

const { Text } = Typography;
const CONFIRMATIONS = {
  enable: "ENABLE RAZORPAY TEST CHECKOUT",
  disable: "DISABLE RAZORPAY TEST CHECKOUT",
  verify: "VERIFY RAZORPAY TEST CONNECTION",
};

export default function TestModeControls() {
  const statusQuery = useGetPlatformBillingTestModeQuery();
  const [getMappings, mappingsState] = useLazyGetPlatformBillingTestModeMappingsQuery();
  const [verifyProvider, verifyState] = useVerifyPlatformBillingTestProviderMutation();
  const [enableCheckout, enableState] = useEnablePlatformBillingTestCheckoutMutation();
  const [disableCheckout, disableState] = useDisablePlatformBillingTestCheckoutMutation();
  const [action, setAction] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const status = statusQuery.data ?? {};
  const mappings = mappingsState.data?.mappings ?? status.mappings ?? [];
  const requiredConfirmation = action ? CONFIRMATIONS[action] : "";

  function open(actionName) {
    setAction(actionName);
    setConfirmation("");
    setError("");
  }

  async function submit() {
    setError("");
    try {
      const body = { confirmation };
      if (action === "enable") await enableCheckout(body).unwrap();
      if (action === "disable") await disableCheckout(body).unwrap();
      if (action === "verify") await verifyProvider(body).unwrap();
      setAction(null);
      setConfirmation("");
      message.success(action === "verify" ? "Provider Test Mode verification completed" : `Test checkout ${action === "enable" ? "enabled" : "disabled"}`);
      await statusQuery.refetch();
    } catch (requestError) {
      setError(requestError?.data?.message ?? "The requested action was rejected. Check the current configuration and approval gates.");
    }
  }

  const mappingColumns = [
    { title: "Plan and interval", dataIndex: "key" },
    { title: "Local validation", dataIndex: "status", render: (value) => <Tag color={value === "VALID" ? "green" : "gold"}>{value}</Tag> },
    { title: "Database price", key: "databasePrice", render: (_, row) => row.amountMinor == null ? "—" : `${row.currency} ${(row.amountMinor / 100).toFixed(2)}` },
    { title: "Provider Plan ID", dataIndex: "providerPlanId", render: (value) => value ?? "—" },
  ];

  return <Space direction="vertical" size={16} style={{ width: "100%" }}>
    <Card title={<Space><SafetyCertificateOutlined />Razorpay Test Mode controls</Space>} loading={statusQuery.isLoading}>
      {statusQuery.isError ? <Alert type="error" showIcon message="Configuration status could not be loaded." /> : null}
      <Descriptions bordered size="small" column={{ xs: 1, md: 2 }}>
        <Descriptions.Item label="Environment scope">{status.environment ?? <Tag color="red">Not configured</Tag>}</Descriptions.Item>
        <Descriptions.Item label="New checkout">{status.enabled ? <Tag color="green">Enabled</Tag> : <Tag>Disabled</Tag>}</Descriptions.Item>
        <Descriptions.Item label="Provider mode">{status.provider?.mode ?? "Unknown"}</Descriptions.Item>
        <Descriptions.Item label="Test credentials">{status.provider?.credentialsStructurallyValid ? "Present and structurally valid" : "Missing or invalid"}</Descriptions.Item>
        <Descriptions.Item label="Server checkout gate">{status.provider?.checkoutEnvironmentGateEnabled ? "Enabled" : "Disabled"}</Descriptions.Item>
        <Descriptions.Item label="Provider verification">{status.provider?.credentialsIndependentlyVerified ? "Six plan mappings verified" : "Not independently verified"}</Descriptions.Item>
        <Descriptions.Item label="Provider verification time">{status.provider?.credentialsVerifiedAt ? new Date(status.provider.credentialsVerifiedAt).toLocaleString() : "—"}</Descriptions.Item>
        <Descriptions.Item label="Webhook">{status.provider?.webhookSecretConfigured && status.provider?.webhookIngressEnabled ? "Configured and enabled" : "Missing or disabled"}</Descriptions.Item>
        <Descriptions.Item label="Webhook endpoint routing">{status.provider?.webhookHttpsRoutingVerified ? "Approval evidence recorded" : "Not verified"}</Descriptions.Item>
        <Descriptions.Item label="Activation approval">{status.approvalRef ?? "—"}</Descriptions.Item>
        <Descriptions.Item label="Last change">{status.changedAt ? new Date(status.changedAt).toLocaleString() : "—"}</Descriptions.Item>
      </Descriptions>
      <Alert style={{ marginTop: 16 }} type="info" showIcon message="Check Configuration is status only" description="Status and local mapping checks do not contact Razorpay. Provider verification is a separate, explicitly authorized action. Test checkout activation never enables Live Mode." />
      {status.blockers?.length ? <Alert style={{ marginTop: 16 }} type="warning" showIcon message="Test checkout is blocked" description={<ul style={{ marginBottom: 0, paddingLeft: 20 }}>{status.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>} /> : <Alert style={{ marginTop: 16 }} type="success" showIcon message="All activation gates passed for this environment." />}
      <Space wrap style={{ marginTop: 16 }}>
        <Button icon={<ReloadOutlined />} onClick={() => statusQuery.refetch()} loading={statusQuery.isFetching}>Check Configuration</Button>
        <Button onClick={() => getMappings().unwrap().catch(() => message.error("Local plan mapping check failed."))} loading={mappingsState.isFetching}>Verify Plan Mappings</Button>
        <Button disabled={!status.provider?.externalVerificationAuthorized} onClick={() => open("verify")} loading={verifyState.isLoading}>Verify Provider Connection</Button>
        {!status.enabled
          ? <Button type="primary" disabled={!status.enableAllowed} onClick={() => open("enable")} loading={enableState.isLoading}>Enable Test Checkout</Button>
          : <Button danger onClick={() => open("disable")} loading={disableState.isLoading}>Disable Test Checkout</Button>}
      </Space>
      {!status.provider?.externalVerificationAuthorized ? <Text type="secondary" style={{ display: "block", marginTop: 8 }}>Provider verification is disabled until a separate Test Mode verification approval is configured server side.</Text> : null}
    </Card>

    <Card title="Approved plan mapping checks">
      <Table size="small" rowKey="key" columns={mappingColumns} dataSource={mappings} pagination={false} locale={{ emptyText: "Run Verify Plan Mappings to inspect the six required plan and interval combinations." }} />
    </Card>

    <Card title="Test checkout activation history">
      <Table size="small" rowKey={(row) => `${row.action}-${row.occurredAt}`} pagination={false}
        columns={[{ title: "Action", dataIndex: "action", render: (value) => value.replace("PlatformBilling.RazorpayTestCheckout", "") }, { title: "Operator", dataIndex: "operatorId" }, { title: "Approval reference", dataIndex: "approvalRef", render: (value) => value ?? "—" }, { title: "Time", dataIndex: "occurredAt", render: (value) => value ? new Date(value).toLocaleString() : "—" }]}
        dataSource={status.auditHistory ?? []} locale={{ emptyText: "No manual activation changes have been recorded." }} />
    </Card>

    <Modal title={action === "verify" ? "Verify Razorpay Test Mode" : `${action === "enable" ? "Enable" : "Disable"} Test Checkout`}
      open={Boolean(action)} onCancel={() => setAction(null)} onOk={submit} okText={action === "verify" ? "Contact Razorpay Test Mode" : "Confirm"}
      okButtonProps={{ disabled: confirmation !== requiredConfirmation }} confirmLoading={verifyState.isLoading || enableState.isLoading || disableState.isLoading}>
      {action === "verify" ? <Alert type="warning" showIcon message="This makes six read-only requests to Razorpay Test Mode." description="It verifies provider credentials and the six approved Plan IDs, amounts, currencies, and intervals. It does not create a customer, subscription, or charge." /> : null}
      {action === "enable" ? <Alert type="warning" showIcon message="This enables new Test Mode checkout only for the displayed environment." description="Existing subscriptions are not changed. Live Mode remains unavailable." /> : null}
      {action === "disable" ? <Alert type="info" showIcon message="This immediately blocks new checkout." description="Existing subscriptions, payment records, and webhook reconciliation remain available." /> : null}
      <Text style={{ display: "block", margin: "16px 0 8px" }}>Type <Text code>{requiredConfirmation}</Text> to continue.</Text>
      <Input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="off" />
      {error ? <Alert style={{ marginTop: 12 }} type="error" showIcon message={error} /> : null}
    </Modal>
  </Space>;
}

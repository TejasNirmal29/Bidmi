import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Input,
  Modal,
  Pagination,
  Row,
  Select,
  Space,
  Spin,
  Statistic,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import { DownloadOutlined, LinkOutlined, ReloadOutlined, SafetyCertificateOutlined } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import Constants from "@constants";
import https from "@services/https";
import {
  useGetPlatformBillingReadinessQuery,
  useListPlatformBillingTrialsQuery,
  useRecoverPlatformBillingTrialMutation,
  useGetPlatformBillingOperationQuery,
  useGetPlatformBillingSubscriptionQuery,
  useGetPlatformBillingSummaryQuery,
  useListPlatformBillingAuditQuery,
  useListPlatformBillingInvoiceReconciliationQuery,
  useListPlatformBillingOperationsQuery,
  useListPlatformBillingOrganizationsQuery,
  useListPlatformBillingPaymentsQuery,
  useListPlatformBillingPlanChangeRequestsQuery,
  useListPlatformBillingReconciliationRunsQuery,
  useListPlatformBillingSubscriptionsQuery,
  useListPlatformBillingWebhooksQuery,
  useReconcilePlatformBillingMutation,
  useDecidePlatformBillingPlanChangeRequestMutation,
} from "@redux/api/platformApi";
import EnterpriseInquiries from "./EnterpriseInquiries";
import TestModeControls from "./TestModeControls";

const { Text } = Typography;
const PAGE_SIZE = 20;

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function formatMoney(amountMinor, currency) {
  if (!Number.isSafeInteger(amountMinor) || !currency) return "—";
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amountMinor / 100); } catch { return "—"; }
}

function StatusTag({ value }) {
  const status = String(value ?? "UNKNOWN");
  const color = ["ACTIVE", "SUCCEEDED", "RECONCILED", "ISSUED", "PAID"].includes(status.toUpperCase()) ? "green"
    : ["PAST_DUE", "FAILED", "AMBIGUOUS", "QUARANTINED", "RECONCILIATION_REQUIRED", "PARTIAL", "POLICY_BLOCKED"].includes(status.toUpperCase()) ? "red"
      : ["PENDING", "PENDING_AUTHORIZATION", "PROCESSING", "RECEIVED", "RUNNING", "SUBMITTED", "RETRYING", "RETRY"].includes(status.toUpperCase()) ? "gold" : "default";
  return <Tag color={color}>{status.replaceAll("_", " ")}</Tag>;
}

export default function PlatformBilling() {
  const navigate = useNavigate();
  const [tab, setTab] = useState("subscriptions");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(undefined);
  const [offset, setOffset] = useState(0);
  const [detailId, setDetailId] = useState(null);
  const [operationId, setOperationId] = useState(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [reconcileError, setReconcileError] = useState("");
  const [reconcileResult, setReconcileResult] = useState(null);
  const [planChangeReview, setPlanChangeReview] = useState(null);
  const [planChangeReviewReason, setPlanChangeReviewReason] = useState("");
  const [planChangeReviewError, setPlanChangeReviewError] = useState("");
  const [trialRecovery, setTrialRecovery] = useState(null);
  const [trialRecoveryReason, setTrialRecoveryReason] = useState("");
  const [trialRecoveryError, setTrialRecoveryError] = useState("");

  const query = useMemo(() => ({ limit: PAGE_SIZE, offset, ...(search ? { search } : {}), ...(status ? { status } : {}) }), [offset, search, status]);
  const summaryQuery = useGetPlatformBillingSummaryQuery();
  const readinessQuery = useGetPlatformBillingReadinessQuery();
  const organizationsQuery = useListPlatformBillingOrganizationsQuery(query, { skip: tab !== "organizations" });
  const subscriptionsQuery = useListPlatformBillingSubscriptionsQuery(query, { skip: tab !== "subscriptions" });
  const operationsQuery = useListPlatformBillingOperationsQuery(query, { skip: tab !== "operations" });
  const paymentsQuery = useListPlatformBillingPaymentsQuery(query, { skip: tab !== "payments" });
  const planChangeRequestsQuery = useListPlatformBillingPlanChangeRequestsQuery(query, { skip: tab !== "planChanges" });
  const webhooksQuery = useListPlatformBillingWebhooksQuery(query, { skip: tab !== "webhooks" });
  const invoiceReconciliationQuery = useListPlatformBillingInvoiceReconciliationQuery({ limit: 50, offset: 0 }, { skip: tab !== "invoiceReconciliation" });
  const runsQuery = useListPlatformBillingReconciliationRunsQuery(query, { skip: tab !== "reconciliation" });
  const auditQuery = useListPlatformBillingAuditQuery(query, { skip: tab !== "audit" });
  const trialsQuery = useListPlatformBillingTrialsQuery(query, { skip: tab !== "trials" });
  const detailQuery = useGetPlatformBillingSubscriptionQuery(detailId, { skip: !detailId });
  const operationDetailQuery = useGetPlatformBillingOperationQuery(operationId, { skip: !operationId });
  const [reconcile, reconcileState] = useReconcilePlatformBillingMutation();
  const [decidePlanChange, decidePlanChangeState] = useDecidePlatformBillingPlanChangeRequestMutation();
  const [recoverTrial, recoverTrialState] = useRecoverPlatformBillingTrialMutation();

  async function downloadPlatformInvoice(invoiceId, invoiceNumber) {
    try {
      const response = await https.get(`/platform/billing/invoices/${encodeURIComponent(invoiceId)}/download`, { responseType: "blob" });
      const BlobCtor = typeof window !== "undefined" && window.Blob ? window.Blob : globalThis.Blob;
      const blob = new BlobCtor([response.data], { type: response.headers["content-type"] ?? "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `invoice-${invoiceNumber || invoiceId}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      // Errors are surfaced by the API layer without exposing internal storage paths.
    }
  }

  function setTabAndReset(value) {
    setTab(value);
    setOffset(0);
    setStatus(undefined);
  }

  const activeQuery = {
    organizations: organizationsQuery,
    subscriptions: subscriptionsQuery,
    operations: operationsQuery,
    payments: paymentsQuery,
    planChanges: planChangeRequestsQuery,
    webhooks: webhooksQuery,
    invoiceReconciliation: invoiceReconciliationQuery,
    reconciliation: runsQuery,
    audit: auditQuery,
    trials: trialsQuery,
  }[tab];
  const result = activeQuery?.data;
  const tableItems = Array.isArray(result) ? result : (result?.items ?? []);
  const columns = {
    organizations: [
      { title: "Organization", dataIndex: "name", key: "name" },
      { title: "Slug", dataIndex: "slug", key: "slug" },
      { title: "Organization status", dataIndex: "organizationStatus", render: (value) => <StatusTag value={value} /> },
      { title: "Legacy plan", key: "plan", render: (_, row) => `${row.planName ?? "—"} (${row.planCode ?? "—"})` },
      { title: "Billing customer", dataIndex: "billingCustomerExists", render: (value) => value ? <Tag color="green">Record exists</Tag> : <Tag>Missing</Tag> },
      { title: "Provider mapping", dataIndex: "providerCustomerMapped", render: (value) => value ? <Tag color="green">Mapped</Tag> : <Tag color="gold">Missing</Tag> },
      { title: "Core subscription", dataIndex: "hasSubscription", render: (value) => value ? "Present" : <Tag>Legacy assignment</Tag> },
    ],
    subscriptions: [
      { title: "Organization", dataIndex: "organizationName", key: "organizationName" },
      { title: "Plan", key: "plan", render: (_, row) => `${row.planName} (${row.planCode})` },
      { title: "Local subscription / access", dataIndex: "status", render: (value) => <StatusTag value={value} /> },
      { title: "Last provider status", dataIndex: "providerStatus", render: (value) => value ? <StatusTag value={value} /> : <Tag>Not verified</Tag> },
      { title: "Interval", dataIndex: "interval", render: (value) => value ?? "—" },
      { title: "Approved amount", key: "amount", render: (_, row) => formatMoney(row.amountMinor, row.currency) },
      { title: "Period ends", dataIndex: "currentPeriodEnd", render: formatDate },
      { title: "Latest payment", dataIndex: "latestPaymentStatus", render: (value) => value ? <StatusTag value={value} /> : "—" },
      { title: "Provider customer", dataIndex: "providerCustomerMapped", render: (value) => value ? "Mapped" : <Tag color="gold">Missing</Tag> },
      { title: "Details", key: "details", render: (_, row) => <Button type="link" onClick={() => setDetailId(row.id)}>View</Button> },
    ],
    operations: [
      { title: "Organization", dataIndex: "organizationName" },
      { title: "Product", dataIndex: "product", render: (value) => <Tag>{value}</Tag> },
      { title: "Operation", dataIndex: "operationType" },
      { title: "Provider mode", dataIndex: "providerMode" },
      { title: "State", dataIndex: "state", render: (value) => <StatusTag value={value} /> },
      { title: "Reconciliation", dataIndex: "reconciliationStatus", render: (value) => <StatusTag value={value} /> },
      { title: "Attempts", dataIndex: "attemptCount" },
      { title: "Diagnostic", dataIndex: "lastErrorCategory", render: (value) => value ?? "—" },
      { title: "Updated", dataIndex: "updatedAt", render: formatDate },
      { title: "Review", key: "review", render: (_, row) => <Button type="link" onClick={() => setOperationId(row.id)}>Details</Button> },
    ],
    payments: [
      {
        title: "Buyer organization",
        key: "organization",
        render: (_, row) => (
          <Space direction="vertical" size={0}>
            <Text strong>{row.organizationName}</Text>
            <Text type="secondary" style={{ fontSize: 11 }}>{row.organizationSlug}</Text>
          </Space>
        ),
      },
      {
        title: "Plan & interval",
        key: "plan",
        render: (_, row) => row.planName ? (
          <Space direction="vertical" size={2}>
            <Text>{row.planName} ({row.planCode})</Text>
            <Tag color="purple" style={{ width: "fit-content" }}>{row.interval === "YEAR" ? "Annual" : row.interval === "MONTH" ? "Monthly" : "—"}</Tag>
          </Space>
        ) : "—",
      },
      {
        title: "Amount & GST",
        key: "amount",
        render: (_, row) => (
          <Space direction="vertical" size={0}>
            <Text strong>{formatMoney(row.amountMinor, row.currency)}</Text>
            {Number.isSafeInteger(row.invoiceSubtotalMinor) && Number.isSafeInteger(row.invoiceTaxMinor) ? (
              <Text type="secondary" style={{ fontSize: 11 }}>
                Base {formatMoney(row.invoiceSubtotalMinor, row.currency)} + GST {formatMoney(row.invoiceTaxMinor, row.currency)}
              </Text>
            ) : null}
          </Space>
        ),
      },
      {
        title: "Payment",
        key: "paymentStatus",
        render: (_, row) => (
          <Space direction="vertical" size={2}>
            <StatusTag value={row.status} />
            <Text code style={{ fontSize: 11 }}>{row.providerReference || "Not supplied"}</Text>
          </Space>
        ),
      },
      {
        title: "Razorpay invoice",
        key: "razorpayInvoice",
        render: (_, row) => row.razorpayInvoiceId ? (
          <Space direction="vertical" size={2}>
            <Text code style={{ fontSize: 11 }}>{row.razorpayInvoiceId}</Text>
            <Space size={4} wrap>
              {row.razorpayInvoiceStatus ? <StatusTag value={row.razorpayInvoiceStatus} /> : null}
              {row.razorpayUrl ? (
                <Tooltip title="Razorpay hosted payment receipt (non-GST)">
                  <Button size="small" type="link" style={{ padding: 0, height: "auto" }} icon={<LinkOutlined />} href={row.razorpayUrl} target="_blank" rel="noopener noreferrer">
                    View Receipt ↗
                  </Button>
                </Tooltip>
              ) : null}
            </Space>
          </Space>
        ) : <Text type="secondary">Unavailable</Text>,
      },
      {
        title: "BID MI invoice",
        key: "invoice",
        render: (_, row) => row.invoiceNumber ? (
          <Space direction="vertical" size={2}>
            <Text strong style={{ fontSize: 12 }}>{row.invoiceNumber}</Text>
            <Space size={4} wrap>
              <StatusTag value={row.invoiceStatus} />
              {row.invoiceDocumentAvailable && row.invoiceId ? (
                <Button size="small" type="link" style={{ padding: 0, height: "auto" }} icon={<DownloadOutlined />} onClick={() => downloadPlatformInvoice(row.invoiceId, row.invoiceNumber)}>
                  Download PDF
                </Button>
              ) : null}
            </Space>
          </Space>
        ) : row.reconciliationJobStatus ? (
          <Space direction="vertical" size={2}>
            <StatusTag value={row.reconciliationJobStatus} />
            {row.reconciliationErrorCode ? <Text type="danger" style={{ fontSize: 11 }}>{row.reconciliationErrorCode}</Text> : null}
          </Space>
        ) : <Text type="secondary">None</Text>,
      },
      {
        title: "Reconciliation",
        key: "invoiceRecon",
        render: (_, row) => row.reconciliationJobStatus ? (
          <Space direction="vertical" size={2}>
            <StatusTag value={row.reconciliationJobStatus} />
            {row.reconciliationErrorCode ? <Text type="danger" style={{ fontSize: 11 }}>{row.reconciliationErrorCode}</Text> : null}
          </Space>
        ) : "—",
      },
      { title: "Created", dataIndex: "createdAt", render: formatDate },
    ],
    invoiceReconciliation: [
      {
        title: "Buyer organization",
        key: "org",
        render: (_, row) => (
          <Space direction="vertical" size={0}>
            <Text strong>{row.organizationName ?? row.organizationId?.slice(0, 8)}</Text>
            {row.organizationSlug ? <Text type="secondary" style={{ fontSize: 11 }}>{row.organizationSlug}</Text> : null}
          </Space>
        ),
      },
      {
        title: "Plan & interval",
        key: "plan",
        render: (_, row) => row.planName ? `${row.planName} (${row.interval ?? "—"})` : "—",
      },
      {
        title: "Payment ID",
        dataIndex: "providerPaymentId",
        render: (value, row) => <Text code style={{ fontSize: 11 }}>{value || row.paymentId?.slice(0, 8) || "—"}</Text>,
      },
      {
        title: "Amount",
        key: "amount",
        render: (_, row) => formatMoney(row.amountMinor, row.currency),
      },
      {
        title: "Razorpay invoice",
        key: "rzpInv",
        render: (_, row) => row.razorpayInvoiceId ? (
          <Space size={4} wrap>
            <Text code style={{ fontSize: 11 }}>{row.razorpayInvoiceId}</Text>
            {row.razorpayUrl ? (
              <Button size="small" type="link" style={{ padding: 0, height: "auto" }} icon={<LinkOutlined />} href={row.razorpayUrl} target="_blank" rel="noopener noreferrer">
                View ↗
              </Button>
            ) : null}
          </Space>
        ) : <Text type="secondary">—</Text>,
      },
      {
        title: "BID MI invoice",
        key: "bidmiInv",
        render: (_, row) => row.invoiceNumber ? (
          <Space size={4} wrap>
            <Tag color="green">{row.invoiceNumber}</Tag>
            {row.invoiceId ? (
              <Button size="small" type="link" style={{ padding: 0, height: "auto" }} icon={<DownloadOutlined />} onClick={() => downloadPlatformInvoice(row.invoiceId, row.invoiceNumber)}>
                PDF
              </Button>
            ) : null}
          </Space>
        ) : <Text type="secondary">Pending</Text>,
      },
      { title: "Job status", dataIndex: "status", render: (value) => <StatusTag value={value} /> },
      { title: "Attempts", dataIndex: "attemptCount" },
      { title: "Failure code", dataIndex: "lastErrorCode", render: (value) => value ? <Text type="danger" code style={{ fontSize: 11 }}>{value}</Text> : "—" },
      { title: "Updated", dataIndex: "updatedAt", render: formatDate },
    ],
    planChanges: [
      { title: "Organization", dataIndex: "organizationName" },
      { title: "Requested change", key: "change", render: (_, row) => `${row.fromPlanCode} (${row.fromInterval}) → ${row.toPlanCode} (${row.toInterval})` },
      { title: "Approved target price", key: "target", render: (_, row) => formatMoney(row.toAmountMinor, row.toCurrency) },
      { title: "Status", dataIndex: "status", render: (value) => <StatusTag value={value} /> },
      { title: "Requested", dataIndex: "createdAt", render: formatDate },
      { title: "Review", key: "review", render: (_, row) => row.status === "REQUESTED" ? <Space><Button size="small" onClick={() => openPlanChangeReview(row, "REJECTED")}>Reject</Button><Button size="small" type="primary" onClick={() => openPlanChangeReview(row, "APPROVED")}>Approve for review</Button></Space> : "—" },
    ],
    webhooks: [
      { title: "Event type", dataIndex: "eventType" },
      { title: "Processing", dataIndex: "status", render: (value) => <StatusTag value={value} /> },
      { title: "Attempts", dataIndex: "attemptCount" },
      { title: "Diagnostic", key: "diagnostic", render: (_, row) => row.diagnosticsCode ?? row.lastErrorCode ?? "—" },
      { title: "Received", dataIndex: "receivedAt", render: formatDate },
      { title: "Processed", dataIndex: "processedAt", render: formatDate },
    ],
    reconciliation: [
      { title: "Run", dataIndex: "id", render: (value) => value.slice(0, 8) },
      { title: "Status", dataIndex: "status", render: (value) => <StatusTag value={value} /> },
      { title: "Scanned", dataIndex: "scannedCount" },
      { title: "Mismatches", dataIndex: "mismatchCount" },
      { title: "Failure code", dataIndex: "failureCode", render: (value) => value ?? "—" },
      { title: "Started", dataIndex: "startedAt", render: formatDate },
      { title: "Completed", dataIndex: "completedAt", render: formatDate },
    ],
    audit: [
      { title: "Action", dataIndex: "action" },
      { title: "Organization", dataIndex: "organizationName" },
      { title: "Trial activation diagnostic", key: "trialDiagnostic", render: (_, row) => row.action === "TRIAL_ACTIVATION_UNAVAILABLE" ? row.details?.reason ?? row.details?.outcome ?? "Retry required" : "—" },
      { title: "Entity", key: "entity", render: (_, row) => `${row.entityType} · ${String(row.entityId).slice(0, 8)}` },
      { title: "Occurred", dataIndex: "occurredAt", render: formatDate },
    ],
    trials: [
      { title: "Organization", key: "organization", render: (_, row) => <Space direction="vertical" size={0}><Text strong>{row.organizationName}</Text><Text type="secondary">{row.slug}</Text></Space> },
      { title: "Registered / verified", key: "registered", render: (_, row) => <>{formatDate(row.registeredAt)}<br /><Text type="secondary">{formatDate(row.verifiedAt)}</Text></> },
      { title: "Trial status", dataIndex: "trialManagementStatus", render: (value) => <StatusTag value={value} /> },
      { title: "Trial dates", key: "trialDates", render: (_, row) => row.trialEndsAt ? <>{formatDate(row.trialStartedAt)}<br /><Text type="secondary">Ends {formatDate(row.trialEndsAt)}</Text></> : "—" },
      { title: "Policy", key: "policy", render: (_, row) => row.trialCode ? `${row.trialCode} v${row.trialVersion} · ${row.policyVersion}` : "—" },
      { title: "History", dataIndex: "previousTrialCount" },
      { title: "Activation diagnostic", key: "diagnostic", render: (_, row) => row.activationFailure?.reason ?? row.activationFailure?.outcome ?? row.recoveryBlocker ?? "—" },
      { title: "Recovery", key: "recovery", render: (_, row) => row.recoveryEligible ? <Button type="primary" size="small" onClick={() => { setTrialRecovery(row); setTrialRecoveryReason(""); setTrialRecoveryError(""); }}>Recover eligible trial</Button> : "—" },
    ],
  }[tab] ?? [];

  const summary = summaryQuery.data ?? {};
  const readiness = readinessQuery.data ?? {};
  const canReconcile = readiness.provider?.testModeSelected && readiness.provider?.testCredentialsConfigured && readiness.provider?.testApprovalConfigured;

  async function submitReconciliation() {
    setReconcileError("");
    try {
      const data = await reconcile({ reason, limit: 50 }).unwrap();
      setReconcileResult(data);
      setReason("");
    } catch (error) {
      setReconcileError(error?.data?.message ?? "Reconciliation could not be started. No manual payment or entitlement action was performed.");
    }
  }

  function openPlanChangeReview(row, decision) {
    setPlanChangeReview({ ...row, decision });
    setPlanChangeReviewReason("");
    setPlanChangeReviewError("");
  }

  async function submitPlanChangeReview() {
    if (!planChangeReview || planChangeReviewReason.trim().length < 10) return;
    setPlanChangeReviewError("");
    try {
      await decidePlanChange({ requestId: planChangeReview.id, decision: planChangeReview.decision, reason: planChangeReviewReason.trim() }).unwrap();
      setPlanChangeReview(null);
      setPlanChangeReviewReason("");
    } catch (error) {
      setPlanChangeReviewError(error?.data?.message ?? "The request could not be reviewed. No provider or entitlement change was made.");
    }
  }

  const readinessGroups = [
    { title: "Prices and provider plan mapping", blockers: [...(readiness.prices?.blockers ?? []), ...(readiness.prices?.approvedMissingProviderPlanCount ? [`${readiness.prices.approvedMissingProviderPlanCount} approved price mappings missing`] : [])] },
    { title: "Customer mapping", blockers: readiness.customers?.organizationsWithoutProviderCustomer ? [`${readiness.customers.organizationsWithoutProviderCustomer} organizations lack a provider customer mapping`] : [] },
    { title: "Provider configuration", blockers: readiness.provider?.blockers ?? [] },
    { title: "Commercial approvals", blockers: readiness.approvals?.checkoutBlockers ?? [] },
    { title: "Approval references", blockers: readiness.approvals?.missingApprovalReferences?.map((section) => `${section} approval reference is missing`) ?? [] },
    { title: "Renewal and grace policy", blockers: readiness.approvals?.renewalBlockers ?? [] },
    { title: "Cancellation policy", blockers: readiness.approvals?.cancellationBlockers ?? [] },
    { title: "Plan change policy", blockers: readiness.approvals?.planChangeBlockers ?? [] },
    { title: "Entitlement bridge", blockers: readiness.approvals?.entitlementBridgeEnabled ? [] : (readiness.approvals?.entitlementBridgeBlockers ?? ["Disabled"]) },
    { title: "Migration and restore readiness", blockers: readiness.migrationReadiness?.blockers ?? ["Per-environment migration and backup readiness has not been verified."] },
  ];

  const tabs = [
    { key: "pricing", label: "Plan pricing" },
    { key: "testMode", label: "Razorpay Test Mode" },
    { key: "subscriptions", label: "Core subscriptions" },
    { key: "trials", label: "Basic trials" },
    { key: "organizations", label: "Customers and legacy plans" },
    { key: "operations", label: "Provider operations" },
    { key: "payments", label: "Payments & invoices" },
    { key: "invoiceReconciliation", label: "Invoice reconciliation" },
    { key: "planChanges", label: "Plan change requests" },
    { key: "webhooks", label: "Webhooks" },
    { key: "reconciliation", label: "Reconciliation" },
    { key: "audit", label: "Billing audit" },
    { key: "enterprise", label: "Enterprise enquiries" },
  ];

  return (
    <AppLayout>
      <PageShell title="Core billing operations" subtitle="Billing oversight, environment-scoped Test Mode activation, and approved reconciliation." backPath={Constants.Paths.PLATFORM_DASHBOARD}>
        <Space direction="vertical" size={16} style={{ width: "100%" }}>
          <Alert type="info" showIcon message="BID MI Core billing only" description="Manage plan definitions and monthly or yearly prices directly from Platform Plans. Razorpay Test Mode is verified when a linked price is saved; existing subscriptions keep their price version." />
          {summaryQuery.isError || readinessQuery.isError ? <Alert type="warning" message="Billing operations data is temporarily unavailable." /> : null}
          <Row gutter={[12, 12]}>
            {[
              ["Billing customers", summary.billingCustomers],
              ["Provider mappings", summary.mappedBillingCustomers],
              ["Current subscriptions", summary.currentSubscriptions],
              ["Past due", summary.pastDueSubscriptions],
              ["Pending provider operations", summary.pendingProviderOperations],
              ["Billing discrepancies", summary.billingDiscrepancies],
              ["Failed payments", summary.failedPayments],
              ["Webhook attention", summary.webhookAttention],
              ["Legacy plan assignments", summary.legacyPlanOrganizations],
            ].map(([title, value]) => <Col xs={12} md={6} key={title}><Card loading={summaryQuery.isLoading}><Statistic title={title} value={value ?? 0} /></Card></Col>)}
          </Row>

          <Card title={<Space><SafetyCertificateOutlined />Commercial and integration readiness</Space>} loading={readinessQuery.isLoading}>
            <Row gutter={[12, 12]}>
              {readinessGroups.map((group) => <Col xs={24} md={12} xl={8} key={group.title}>
                <Card size="small" title={group.title} extra={<Tag color={group.blockers.length ? "gold" : "green"}>{group.blockers.length ? "Blocked" : "Ready"}</Tag>}>
                  {group.blockers.length ? <ul style={{ marginBottom: 0, paddingLeft: 20 }}>{group.blockers.map((item) => <li key={item}>{item}</li>)}</ul> : <Text type="secondary">No blocker reported.</Text>}
                </Card>
              </Col>)}
            </Row>
            <Text type="secondary" style={{ display: "block", marginTop: 12 }}>Only readiness states are shown. Provider secrets, webhook secrets, and raw webhook payloads are never returned.</Text>
          </Card>

          <Card
            title={tab === "pricing" ? "Plan catalog and prices" : tab === "testMode" ? "Razorpay Test Mode setup and control" : "Billing records"}
            extra={tab === "pricing" || tab === "testMode" ? null : <Space wrap>
              <Input.Search aria-label="Search billing records" allowClear placeholder="Search organization or record" value={searchInput} onChange={(event) => { setSearchInput(event.target.value); setOffset(0); }} onSearch={(value) => { setSearch(value.trim()); setOffset(0); }} style={{ width: 260 }} />
              <Select aria-label="Filter billing status" allowClear placeholder="All statuses" value={status} onChange={(value) => { setStatus(value); setOffset(0); }} style={{ width: 180 }} options={["ACTIVE", "ACTIVE_TRIAL", "ELIGIBLE_MISSING_TRIAL", "ACTIVATION_FAILURE", "EXPIRED", "PAID", "INELIGIBLE", "PAST_DUE", "PENDING_AUTHORIZATION", "REQUESTED", "APPROVED", "REJECTED", "PROCESSING", "COMPLETED", "WITHDRAWN", "AMBIGUOUS", "RECONCILIATION_REQUIRED", "FAILED", "QUARANTINED", "SUCCEEDED", "RUNNING", "PARTIAL"].map((value) => ({ value, label: value.replaceAll("_", " ") }))} />
              <Button icon={<ReloadOutlined />} onClick={() => activeQuery?.refetch()} loading={activeQuery?.isFetching}>Refresh</Button>
              <Button type="primary" disabled={!canReconcile} onClick={() => { setReconcileOpen(true); setReconcileResult(null); }} loading={reconcileState.isLoading}>Run test-mode reconciliation</Button>
            </Space>}
          >
            <Tabs activeKey={tab} items={tabs} onChange={setTabAndReset} />
            {tab === "testMode" ? <TestModeControls /> : tab === "pricing" ? (
              <Alert
                type="info"
                showIcon
                message="Plan prices are managed with the plan"
                description="Create or edit the plan, configure its monthly and yearly prices, and choose whether each price is linked to Razorpay from Platform Plans. A positive connected price is activated only after its provider terms match. ₹0 prices stay local and cannot start Razorpay checkout."
                action={<Button type="primary" onClick={() => navigate("/platform/plans")}>Open Plans</Button>}
              />
            ) : tab === "enterprise" ? <EnterpriseInquiries /> : <>
              {tab === "trials" ? <Alert type="info" showIcon message="Trial recovery is restricted to verified organizations with no subscription, payment, legacy procurement subscription, or prior trial. Recovery starts a new 30-day period only when current approved policy and catalog gates pass; it cannot extend an existing trial." /> : null}
              {activeQuery?.isError ? <Alert type="warning" message="Could not load this billing view. Retry after checking the platform connection." /> : null}
              <Table
                rowKey="id"
                size="small"
                columns={columns}
                dataSource={tableItems}
                loading={activeQuery?.isLoading || activeQuery?.isFetching}
                pagination={false}
                scroll={{ x: 900 }}
                locale={{ emptyText: <Empty description="No matching billing records." /> }}
              />
              {result?.total > PAGE_SIZE ? <Pagination style={{ marginTop: 16, textAlign: "right" }} current={Math.floor(offset / PAGE_SIZE) + 1} pageSize={PAGE_SIZE} total={result.total} onChange={(page) => setOffset((page - 1) * PAGE_SIZE)} showSizeChanger={false} /> : null}
            </>}
          </Card>
        </Space>

        <Modal
          title={`Recover Basic trial${trialRecovery ? ` for ${trialRecovery.organizationName}` : ""}`}
          open={Boolean(trialRecovery)}
          confirmLoading={recoverTrialState.isLoading}
          okText="Start 30-day trial"
          okButtonProps={{ disabled: trialRecoveryReason.trim().length < 10 }}
          onCancel={() => { if (!recoverTrialState.isLoading) setTrialRecovery(null); }}
          onOk={async () => {
            if (!trialRecovery || trialRecoveryReason.trim().length < 10) return;
            try {
              await recoverTrial({ organizationId: trialRecovery.organizationId, reason: trialRecoveryReason.trim() }).unwrap();
              setTrialRecovery(null);
              await trialsQuery.refetch();
            } catch (error) {
              setTrialRecoveryError(error?.data?.message || "Trial recovery was rejected by the current eligibility or approval checks.");
            }
          }}
          destroyOnClose
        >
          <Space direction="vertical" style={{ width: "100%" }}>
            <Alert type="warning" showIcon message="This starts one approved 30-day trial from the recovery time. It does not extend or replace a paid or previously consumed trial." />
            <Text>Record the reason for this recovery. The action is transactional and audited.</Text>
            <Input.TextArea rows={4} maxLength={500} value={trialRecoveryReason} onChange={(event) => setTrialRecoveryReason(event.target.value)} aria-label="Trial recovery reason" />
            {trialRecoveryError ? <Alert type="error" message={trialRecoveryError} /> : null}
          </Space>
        </Modal>

        <Modal title="Core subscription detail" open={Boolean(detailId)} onCancel={() => setDetailId(null)} footer={<Button onClick={() => setDetailId(null)}>Close</Button>} width={900} destroyOnClose>
          {detailQuery.isLoading ? <Spin /> : detailQuery.data ? <Space direction="vertical" style={{ width: "100%" }}>
            <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }}>
              <Descriptions.Item label="Organization">{detailQuery.data.organizationName} ({detailQuery.data.organizationSlug})</Descriptions.Item>
              <Descriptions.Item label="Plan">{detailQuery.data.planName} · {detailQuery.data.planCode}</Descriptions.Item>
              <Descriptions.Item label="Local subscription / access state"><StatusTag value={detailQuery.data.status} /></Descriptions.Item>
              <Descriptions.Item label="Last stored provider state">{detailQuery.data.providerStatus ? <StatusTag value={detailQuery.data.providerStatus} /> : "No matching verified provider snapshot"}</Descriptions.Item>
              <Descriptions.Item label="Payment">{formatMoney(detailQuery.data.amountMinor, detailQuery.data.currency)} · {detailQuery.data.interval}</Descriptions.Item>
              <Descriptions.Item label="Current period">{formatDate(detailQuery.data.currentPeriodStart)} – {formatDate(detailQuery.data.currentPeriodEnd)}</Descriptions.Item>
              <Descriptions.Item label="Next provider charge">{formatDate(detailQuery.data.providerChargeAt)}</Descriptions.Item>
              <Descriptions.Item label="Provider cycles">{detailQuery.data.providerPaidCount == null && detailQuery.data.providerTotalCount == null ? "Not verified" : `${detailQuery.data.providerPaidCount ?? "—"} / ${detailQuery.data.providerTotalCount ?? "—"}`}</Descriptions.Item>
              <Descriptions.Item label="Provider snapshot last verified">{formatDate(detailQuery.data.providerSnapshotVerifiedAt)}</Descriptions.Item>
              <Descriptions.Item label="Provider customer mapping">{detailQuery.data.providerCustomerMapped ? "Mapped" : "Missing"}</Descriptions.Item>
            </Descriptions>
            <Text strong>Subscription history</Text>
            <Table size="small" rowKey="id" pagination={{ pageSize: 5 }} dataSource={detailQuery.data.history ?? []} columns={[{ title: "When", dataIndex: "occurredAt", render: formatDate }, { title: "Transition", render: (_, row) => `${row.fromStatus ?? "Created"} → ${row.toStatus}` }, { title: "Source", dataIndex: "source" }, { title: "Reason", dataIndex: "reason" }]} />
            <Text strong>Provider operations</Text>
            <Table size="small" rowKey="id" pagination={{ pageSize: 5 }} dataSource={detailQuery.data.operations ?? []} columns={[{ title: "Type", dataIndex: "operationType" }, { title: "Product", dataIndex: "product" }, { title: "Mode", dataIndex: "providerMode" }, { title: "State", dataIndex: "state", render: (value) => <StatusTag value={value} /> }, { title: "Updated", dataIndex: "updatedAt", render: formatDate }]} />
            <Text strong>Recent payment and audit records</Text>
            <Table size="small" rowKey="id" pagination={{ pageSize: 5 }} dataSource={[...(detailQuery.data.payments ?? []), ...(detailQuery.data.auditEvents ?? [])]} columns={[{ title: "Record", render: (_, row) => row.action ? `Audit: ${row.action}` : `Payment: ${row.status}` }, { title: "Reference", dataIndex: "id", render: (value) => value.slice(0, 8) }, { title: "When", render: (_, row) => formatDate(row.occurredAt ?? row.createdAt) }]} />
          </Space> : <Alert type="warning" message="Subscription details are unavailable." />}
        </Modal>

        <Modal title="Core provider operation review" open={Boolean(operationId)} onCancel={() => setOperationId(null)} footer={<Button onClick={() => setOperationId(null)}>Close</Button>} destroyOnClose>
          {operationDetailQuery.isLoading ? <Spin /> : operationDetailQuery.data ? <Descriptions bordered size="small" column={1}>
            <Descriptions.Item label="Organization">{operationDetailQuery.data.organizationName} ({operationDetailQuery.data.organizationSlug})</Descriptions.Item>
            <Descriptions.Item label="Product / operation">{operationDetailQuery.data.product} · {operationDetailQuery.data.operationType}</Descriptions.Item>
            <Descriptions.Item label="Provider mode">{operationDetailQuery.data.providerMode}</Descriptions.Item>
            <Descriptions.Item label="Operation state"><StatusTag value={operationDetailQuery.data.state} /></Descriptions.Item>
            <Descriptions.Item label="Reconciliation"><StatusTag value={operationDetailQuery.data.reconciliationStatus} /></Descriptions.Item>
            <Descriptions.Item label="Attempts">{operationDetailQuery.data.attemptCount}</Descriptions.Item>
            <Descriptions.Item label="Safe diagnostic">{operationDetailQuery.data.lastErrorCategory ?? operationDetailQuery.data.reconciliationNote ?? "No diagnostic available."}</Descriptions.Item>
            <Descriptions.Item label="Related subscription status">{operationDetailQuery.data.subscriptionStatus ? <StatusTag value={operationDetailQuery.data.subscriptionStatus} /> : "No matching Core subscription"}</Descriptions.Item>
            <Descriptions.Item label="Updated">{formatDate(operationDetailQuery.data.updatedAt)}</Descriptions.Item>
            <Descriptions.Item label="Provider identifiers and payloads">Withheld from the admin response.</Descriptions.Item>
          </Descriptions> : <Alert type="warning" message="Operation details are unavailable." />}
        </Modal>

        <Modal title="Run billing reconciliation" open={reconcileOpen} onCancel={() => setReconcileOpen(false)} onOk={submitReconciliation} okText="Start bounded reconciliation" confirmLoading={reconcileState.isLoading} okButtonProps={{ disabled: reason.trim().length < 10 || !canReconcile }} destroyOnClose>
          <Space direction="vertical" style={{ width: "100%" }}>
            <Alert type="warning" showIcon message="Provider reads and billing ledger updates will run for up to 50 pending test-mode records. No charge, refund, or manual payment-success action will be created." />
            <Input.TextArea aria-label="Reconciliation reason" rows={4} maxLength={500} showCount value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Record why this reconciliation is required (at least 10 characters)." />
            {reconcileError ? <Alert type="error" message={reconcileError} /> : null}
            {reconcileResult ? <Alert type={reconcileResult.failureCount || reconcileResult.mismatchCount ? "warning" : "success"} message={`Run ${reconcileResult.runId}: ${reconcileResult.scannedCount} scanned, ${reconcileResult.mismatchCount} mismatches, ${reconcileResult.failureCount} failures.`} /> : null}
          </Space>
        </Modal>
        <Modal
          title={`${planChangeReview?.decision === "APPROVED" ? "Approve" : "Reject"} plan change request`}
          open={Boolean(planChangeReview)}
          onCancel={() => setPlanChangeReview(null)}
          onOk={submitPlanChangeReview}
          okText={planChangeReview?.decision === "APPROVED" ? "Approve for review" : "Record rejection"}
          confirmLoading={decidePlanChangeState.isLoading}
          okButtonProps={{ disabled: planChangeReviewReason.trim().length < 10 || decidePlanChangeState.isLoading }}
          destroyOnClose
        >
          <Space direction="vertical" style={{ width: "100%" }}>
            <Alert type={planChangeReview?.decision === "APPROVED" ? "warning" : "info"} showIcon message="Review decision only" description="Approval records that the destination price and policy were reviewed. It does not call Razorpay, change the provider subscription, update the local plan, or alter entitlements. A separate supported provider-confirmed workflow is still required." />
            {planChangeReview ? <Text>{planChangeReview.organizationName}: {planChangeReview.fromPlanCode} ({planChangeReview.fromInterval}) → {planChangeReview.toPlanCode} ({planChangeReview.toInterval}), {formatMoney(planChangeReview.toAmountMinor, planChangeReview.toCurrency)}.</Text> : null}
            <Input.TextArea aria-label="Plan change review reason" rows={4} maxLength={500} showCount value={planChangeReviewReason} onChange={(event) => setPlanChangeReviewReason(event.target.value)} placeholder="Enter the review basis (at least 10 characters)." />
            {planChangeReviewError ? <Alert type="error" message={planChangeReviewError} /> : null}
          </Space>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

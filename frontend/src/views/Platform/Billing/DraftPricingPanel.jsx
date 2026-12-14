import { useMemo, useState } from "react";
import { Alert, Button, Card, Descriptions, Empty, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography } from "antd";
import { CheckOutlined, CloseOutlined, EditOutlined, LinkOutlined, ReloadOutlined, SendOutlined, SyncOutlined } from "@ant-design/icons";
import { PLAN_FEATURE_DEFS, formatStorageFromMb, formatSupportTier } from "@config/planFeatures";
import { useDecidePlatformBillingPriceDraftMutation, useGetPlatformBillingPricesQuery, useLinkPlatformBillingProviderPlanMutation, useSavePlatformBillingPriceDraftMutation, useSubmitPlatformBillingPriceDraftMutation, useSyncPlatformBillingRazorpayPlanMutation } from "@redux/api/platformApi";

const { Text, Paragraph } = Typography;

function money(amountMinor, currency = "INR", startingAt = false) {
  if (!Number.isSafeInteger(amountMinor)) return "—";
  const formatted = new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amountMinor / 100);
  return startingAt ? `Starting at ${formatted}` : formatted;
}

function mutationErrorMessage(error, fallback) {
  const payload = error?.data;
  const message = payload?.message ?? (Array.isArray(payload?.messages) ? payload.messages[0] : null) ?? error?.message;
  return typeof message === "string" && message.trim() ? message : fallback;
}

function StatusTag({ status }) {
  const color = status === "LINKED_UNVERIFIED" ? "blue" : status === "APPROVED_UNLINKED" || status === "OFFLINE_CUSTOM" ? "green" : status === "PENDING_APPROVAL" ? "gold" : status === "REJECTED" ? "red" : "default";
  const label = String(status ?? "UNKNOWN").replaceAll("_", " ");
  return <Tag color={color}>{label}</Tag>;
}

function FeatureValue({ plan, keyName }) {
  if (!plan) return <Text type="secondary">Plan pending</Text>;
  return plan.features?.[keyName] === true ? <Tag color="green">Included</Tag> : <Tag>Not included</Tag>;
}

export default function DraftPricingPanel() {
  const catalog = useGetPlatformBillingPricesQuery();
  const [saveDraft, saveState] = useSavePlatformBillingPriceDraftMutation();
  const [submitDraft, submitState] = useSubmitPlatformBillingPriceDraftMutation();
  const [decideDraft, decisionState] = useDecidePlatformBillingPriceDraftMutation();
  const [linkProviderPlan, linkState] = useLinkPlatformBillingProviderPlanMutation();
  const [syncRazorpayPlan, syncState] = useSyncPlatformBillingRazorpayPlanMutation();
  const [editing, setEditing] = useState(null);
  const [amountRupees, setAmountRupees] = useState(null);
  const [submitting, setSubmitting] = useState(null);
  const [approvalReason, setApprovalReason] = useState("");
  const [actionError, setActionError] = useState("");
  const [reviewing, setReviewing] = useState(null);
  const [reviewDecision, setReviewDecision] = useState("APPROVE");
  const [approvalRef, setApprovalRef] = useState("");
  const [reviewReason, setReviewReason] = useState("");
  const [linking, setLinking] = useState(null);
  const [providerPlanId, setProviderPlanId] = useState("");
  const [providerApprovalRef, setProviderApprovalRef] = useState("");
  const [syncing, setSyncing] = useState(null);
  const [syncConfirmation, setSyncConfirmation] = useState("");
  const [syncApprovalRef, setSyncApprovalRef] = useState("");
  const plans = catalog.data?.plans ?? [];

  const rows = useMemo(() => plans.flatMap((plan) => plan.proposals.map((proposal) => ({
    key: `${plan.code}-${proposal.interval}`,
    plan,
    proposal,
  }))), [plans]);
  const featureRows = useMemo(() => PLAN_FEATURE_DEFS.map((feature) => ({ key: feature.key, feature: feature.label, featureKey: feature.key })), []);
  const featureColumns = useMemo(() => [
    { title: "Capability", dataIndex: "feature", key: "feature", fixed: "left" },
    ...plans.map((plan) => ({ title: plan.label, key: plan.code, render: (_, row) => <FeatureValue plan={plan.plan} keyName={row.featureKey} /> })),
  ], [plans]);

  function openDraft(row) {
    const current = row.proposal.draft;
    setEditing(row);
    setAmountRupees(current ? current.amountMinor / 100 : null);
    setActionError("");
  }

  async function save() {
    if (!editing || !Number.isFinite(amountRupees) || amountRupees <= 0) return;
    setActionError("");
    try {
      await saveDraft({ planCode: editing.plan.code, interval: editing.proposal.interval, amountMinor: Math.round(amountRupees * 100) }).unwrap();
      setEditing(null);
    } catch (error) {
      setActionError(mutationErrorMessage(error, "Draft price could not be saved. No approved price or subscription was changed."));
    }
  }

  async function submit() {
    if (!submitting || approvalReason.trim().length < 10) return;
    setActionError("");
    try {
      await submitDraft({ priceId: submitting.priceId, reason: approvalReason.trim() }).unwrap();
      setSubmitting(null);
      setApprovalReason("");
    } catch (error) {
      setActionError(mutationErrorMessage(error, "The price could not be submitted for approval."));
    }
  }

  async function reviewPrice() {
    if (!reviewing || reviewReason.trim().length < 10 || (reviewDecision === "APPROVE" && !approvalRef.trim())) return;
    setActionError("");
    try {
      await decideDraft({ priceId: reviewing.priceId, decision: reviewDecision, reason: reviewReason.trim(), ...(reviewDecision === "APPROVE" ? { approvalRef: approvalRef.trim() } : {}) }).unwrap();
      setReviewing(null);
      setApprovalRef("");
      setReviewReason("");
    } catch (error) { setActionError(mutationErrorMessage(error, "The price review could not be recorded.")); }
  }

  async function linkPrice() {
    if (!linking || !providerPlanId.trim() || !providerApprovalRef.trim()) return;
    setActionError("");
    try {
      await linkProviderPlan({ priceId: linking.priceId, razorpayPlanId: providerPlanId.trim(), approvalRef: providerApprovalRef.trim() }).unwrap();
      setLinking(null);
      setProviderPlanId("");
      setProviderApprovalRef("");
    } catch (error) { setActionError(mutationErrorMessage(error, "The local provider mapping could not be saved.")); }
  }

  async function handleSyncRazorpay() {
    if (!syncing || syncConfirmation.trim() !== "SYNCHRONIZE RAZORPAY TEST PLAN" || !syncApprovalRef.trim()) return;
    setActionError("");
    try {
      await syncRazorpayPlan({
        priceId: syncing.priceId,
        confirmation: syncConfirmation.trim(),
        approvalRef: syncApprovalRef.trim(),
      }).unwrap();
      setSyncing(null);
      setSyncConfirmation("");
      setSyncApprovalRef("");
    } catch (error) {
      setActionError(mutationErrorMessage(error, "Razorpay plan synchronization failed."));
    }
  }

  const pricingColumns = [
    { title: "Plan", key: "plan", render: (_, row) => <Space direction="vertical" size={2}><Text strong>{row.plan.label} · {row.proposal.interval === "MONTH" ? "Monthly" : "Annual"}</Text><Text type="secondary">{row.plan.code} · {row.plan.summary}</Text></Space> },
    { title: "Current proposal", key: "proposal", render: (_, row) => {
      const current = row.proposal.draft ?? row.proposal.approved ?? row.proposal.offline;
      const note = current?.status === "LINKED_UNVERIFIED" ? "Locally linked; independent provider verification remains required"
        : current?.status === "APPROVED_UNLINKED" ? "Commercially approved; provider mapping is still required"
          : current?.status === "OFFLINE_CUSTOM" ? "Offline / Custom · no Razorpay plan or recurring charge"
          : current ? "Draft is not approved or chargeable" : "No price entered";
      return <Space direction="vertical" size={2}><Text strong>{current ? money(current.amountMinor, current.currency) : "No price entered"}</Text><Text type="secondary">{note}</Text></Space>;
    } },
    { title: "Draft / approval status", key: "status", render: (_, row) => {
      const latest = row.proposal.draft ?? row.proposal.approved ?? row.proposal.offline;
      return <Space direction="vertical" size={3}><StatusTag status={row.proposal.status} />{row.proposal.versions?.length ? row.proposal.versions.map((version) => <Text key={version.id} type="secondary">v{version.version} {version.status.replaceAll("_", " ")}{version.effectiveFrom ? ` · effective ${new Date(version.effectiveFrom).toLocaleString()}` : ""}{version.effectiveUntil ? ` until ${new Date(version.effectiveUntil).toLocaleString()}` : ""}</Text>) : null}{latest?.reviewedByUserId ? <Text type="secondary">Reviewed by {latest.reviewedByUserId} · {latest.reviewedAt ? new Date(latest.reviewedAt).toLocaleString() : ""}</Text> : null}</Space>;
    } },
    { title: "Provider linkage", key: "provider", render: (_, row) => { const linked = row.proposal.versions?.find((version) => version.providerPlanLinked); return linked ? <Space direction="vertical" size={2}><Tag color="blue">Linked · provider verification separate</Tag><Text code>{linked.razorpayPlanId}</Text></Space> : <Tag>Not linked</Tag>; } },
    { title: "Active subscriptions", key: "subscriptions", align: "right", render: (_, row) => row.proposal.approved?.activeSubscriptionCount ?? 0 },
    { title: "Actions", key: "actions", render: (_, row) => {
      if (row.proposal.offline) return <Tag color="green">Offline / Custom · no provider plan</Tag>;
      const draft = row.proposal.draft;
      const approved = row.proposal.approved;
      return <Space wrap>
      <Button icon={<EditOutlined />} disabled={draft?.status === "PENDING_APPROVAL" || approved?.status === "APPROVED_UNLINKED"} onClick={() => openDraft(row)}>{draft ? "Create revised draft" : "Add price draft"}</Button>
        {draft?.status === "DRAFT" ? <Button icon={<SendOutlined />} onClick={() => { setSubmitting({ priceId: draft.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}` }); setApprovalReason(""); setActionError(""); }}>Submit for approval</Button> : null}
        {draft?.status === "PENDING_APPROVAL" ? <>
          <Button type="primary" icon={<CheckOutlined />} onClick={() => { setReviewing({ priceId: draft.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}`, commercialApprovalRef: row.proposal.commercialApprovalRef }); setReviewDecision("APPROVE"); setApprovalRef(row.proposal.commercialApprovalRef ?? ""); setReviewReason(""); setActionError(""); }}>Review price</Button>
          <Button danger icon={<CloseOutlined />} onClick={() => { setReviewing({ priceId: draft.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}` }); setReviewDecision("REJECT"); setApprovalRef(""); setReviewReason(""); setActionError(""); }}>Reject</Button>
        </> : null}
        {approved?.status === "APPROVED_UNLINKED" ? (
          <>
            <Button icon={<LinkOutlined />} onClick={() => { setLinking({ priceId: approved.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}`, expectedProviderPlanId: row.proposal.expectedProviderPlanId }); setProviderPlanId(approved.requestedRazorpayPlanId ?? row.proposal.expectedProviderPlanId ?? ""); setProviderApprovalRef(""); setActionError(""); }}>Link Test Mode Plan</Button>
            <Button type="primary" icon={<SyncOutlined />} onClick={() => { setSyncing({ priceId: approved.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}` }); setSyncConfirmation(""); setSyncApprovalRef(row.proposal.commercialApprovalRef ?? ""); setActionError(""); }}>Synchronize Razorpay</Button>
          </>
        ) : null}
        {approved?.status === "LINKED_UNVERIFIED" ? (
          <Button icon={<SyncOutlined />} onClick={() => { setSyncing({ priceId: approved.id, label: `${row.plan.label} ${row.proposal.interval.toLowerCase()}` }); setSyncConfirmation(""); setSyncApprovalRef(row.proposal.commercialApprovalRef ?? ""); setActionError(""); }}>Re-verify with Razorpay</Button>
        ) : null}
      </Space>;
    } },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: "100%" }}>
      <Alert type="warning" showIcon message="Approval and provider verification are separate" description="Submitted prices require a different Platform Admin and the approved policy reference. Test Mode Plan linking only records a local mapping; independent Razorpay verification and all tax/invoice gates remain required. Draft prices are never customer prices." />
      {catalog.isError ? <Alert type="error" message="Pricing review catalog could not be loaded." /> : null}
      {actionError ? <Alert type="error" message={actionError} closable onClose={() => setActionError("")} /> : null}
      <Card title="Plan price drafts" extra={<Button icon={<ReloadOutlined />} onClick={() => catalog.refetch()} loading={catalog.isFetching}>Refresh</Button>}>
        <Table rowKey="key" size="small" columns={pricingColumns} dataSource={rows} loading={catalog.isLoading || catalog.isFetching} pagination={false} scroll={{ x: 1150 }} locale={{ emptyText: <Empty description="Create a plan before adding its price drafts." /> }} />
      </Card>
      <Card title="Current catalog feature comparison">
        <Paragraph type="secondary">This matrix reflects stored plan records. It does not change existing organization access or authorize a new entitlement.</Paragraph>
        <Table rowKey="key" size="small" columns={featureColumns} dataSource={featureRows} pagination={false} scroll={{ x: 760 }} />
        <Descriptions size="small" bordered column={{ xs: 1, sm: 3 }} style={{ marginTop: 16 }}>
          {plans.map((plan) => <Descriptions.Item key={plan.code} label={`${plan.label} limits`}>
            {plan.plan ? `Super admins ${plan.plan.maxSuperAdmins ?? "—"} · Employees ${plan.plan.maxEmployees ?? "—"}` : "Plan and enforcement limits are not configured."}
          </Descriptions.Item>)}
        </Descriptions>
      </Card>

      <Modal title={`Save ${editing?.plan.label ?? "plan"} ${editing?.proposal.interval === "YEAR" ? "annual" : "monthly"} draft`} open={Boolean(editing)} onCancel={() => setEditing(null)} onOk={save} confirmLoading={saveState.isLoading} okText="Save new draft version" destroyOnClose>
        {editing ? <Space direction="vertical" style={{ width: "100%" }}>
          <Alert type="info" showIcon message="This creates an unapproved version" description="Existing prices and subscriptions remain unchanged. No provider plan is linked and checkout stays blocked." />
          <Text strong>{editing.plan.code} · {editing.proposal.interval === "MONTH" ? "Monthly" : "Annual"} · INR</Text>
          <InputNumber aria-label="Draft amount in rupees" style={{ width: "100%" }} min={0.01} precision={2} value={amountRupees} onChange={setAmountRupees} addonBefore="₹" />
        </Space> : null}
      </Modal>
      <Modal title="Submit price for commercial approval" open={Boolean(submitting)} onCancel={() => setSubmitting(null)} onOk={submit} confirmLoading={submitState.isLoading} okText="Submit for approval" okButtonProps={{ disabled: approvalReason.trim().length < 10 }} destroyOnClose>
        {submitting ? <Space direction="vertical" style={{ width: "100%" }}>
          <Alert type="warning" showIcon message={`${submitting.label}: submission does not approve or activate the price.`} />
          <Input.TextArea aria-label="Approval submission reason" rows={4} maxLength={500} showCount value={approvalReason} onChange={(event) => setApprovalReason(event.target.value)} placeholder="State what commercial approval is requested (10 characters minimum)." />
        </Space> : null}
      </Modal>
      <Modal title={`Review ${reviewing?.label ?? "submitted price"}`} open={Boolean(reviewing)} onCancel={() => setReviewing(null)} onOk={reviewPrice} confirmLoading={decisionState.isLoading} okText={reviewDecision === "APPROVE" ? "Approve price" : "Reject price"} okButtonProps={{ danger: reviewDecision === "REJECT", disabled: reviewReason.trim().length < 10 || (reviewDecision === "APPROVE" && !approvalRef.trim()) }} destroyOnClose>
        {reviewing ? <Space direction="vertical" style={{ width: "100%" }}>
          <Alert type="warning" showIcon message="Separate Platform Admin review required" description="The submitter cannot review this price. Approval records an immutable audit event and leaves provider linking and checkout disabled." />
          <Select aria-label="Price review decision" value={reviewDecision} onChange={setReviewDecision} options={[{ value: "APPROVE", label: "Approve" }, { value: "REJECT", label: "Reject" }]} />
          {reviewDecision === "APPROVE" ? <><Text type="secondary">Reference must match the approved server-side commercial policy.</Text><Input aria-label="Commercial approval reference" value={approvalRef} onChange={(event) => setApprovalRef(event.target.value)} /></> : null}
          <Input.TextArea aria-label="Price review reason" rows={3} maxLength={500} showCount value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} placeholder="Record the decision rationale (10 characters minimum)." />
        </Space> : null}
      </Modal>
      <Modal title={`Link ${linking?.label ?? "Test Mode Plan"}`} open={Boolean(linking)} onCancel={() => setLinking(null)} onOk={linkPrice} confirmLoading={linkState.isLoading} okText="Save local mapping" okButtonProps={{ disabled: !providerPlanId.trim() || !providerApprovalRef.trim() }} destroyOnClose>
        {linking ? <Space direction="vertical" style={{ width: "100%" }}>
          <Alert type="warning" showIcon message="Local mapping only" description="The ID must exactly match the approved BID MI Test Mode policy. This action does not contact Razorpay or prove plan ownership, amount, interval, or provider verification." />
          <Text type="secondary">Approved candidate: {linking.expectedProviderPlanId || "No approved mapping loaded"}</Text>
          <Input aria-label="Razorpay Test Mode Plan ID" value={providerPlanId} onChange={(event) => setProviderPlanId(event.target.value)} />
          <Input aria-label="External verification authorization reference" value={providerApprovalRef} onChange={(event) => setProviderApprovalRef(event.target.value)} placeholder="Must match the configured owner authorization reference" />
        </Space> : null}
      </Modal>
      <Modal title={`Synchronize ${syncing?.label ?? "plan price"} with Razorpay Test Mode`} open={Boolean(syncing)} onCancel={() => setSyncing(null)} onOk={handleSyncRazorpay} confirmLoading={syncState.isLoading} okText="Synchronize with Razorpay" okButtonProps={{ disabled: syncConfirmation.trim() !== "SYNCHRONIZE RAZORPAY TEST PLAN" || !syncApprovalRef.trim() }} destroyOnClose>
        {syncing ? <Space direction="vertical" style={{ width: "100%" }} size={12}>
          <Alert type="warning" showIcon message="Active Provider Verification Gate" description="This contacts the authorized Razorpay Test Mode account to verify plan ID, currency (INR), amount, interval, and period. An immutable audit record will be written upon success." />
          <Text strong>Type exact phrase to authorize:</Text>
          <Text code>SYNCHRONIZE RAZORPAY TEST PLAN</Text>
          <Input aria-label="Confirmation phrase" value={syncConfirmation} onChange={(e) => setSyncConfirmation(e.target.value)} placeholder="SYNCHRONIZE RAZORPAY TEST PLAN" />
          <Text strong>Owner / Commercial Approval Reference:</Text>
          <Input aria-label="Approval reference" value={syncApprovalRef} onChange={(e) => setSyncApprovalRef(e.target.value)} placeholder="e.g. docs/billing/..." />
        </Space> : null}
      </Modal>
    </Space>
  );
}

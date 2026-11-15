import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Flex,
  Grid,
  Modal,
  Pagination,
  Radio,
  Row,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import { BRAND, BUYER_ROUTES } from "@constants/buyer";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { PLAN_FEATURE_DEFS, formatStorageFromMb } from "@config/planFeatures";
import { getPlannedProcurementTier } from "@utils/billing/procurementTierForPlan";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import {
  useCreateBillingCheckoutMutation,
  useStartBillingTrialMutation,
  useGetBillingPaymentsQuery,
  useGetBillingInvoicesQuery,
  useLazyGetBillingInvoiceDocumentQuery,
  useGetBillingPlansQuery,
  useGetBillingSubscriptionQuery,
  useGetBillingUsageQuery,
  useVerifyBillingCheckoutMutation,
  useGetBillingCancellationPreviewQuery,
  useRequestBillingCancellationMutation,
} from "@redux/api/billingApi";

const { Text, Title, Paragraph } = Typography;
const { useBreakpoint } = Grid;
const CURRENT_STATUSES = new Set(["TRIALING", "PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"]);

function formatMoney(amountMinor, currency) {
  if (!Number.isSafeInteger(amountMinor) || !currency) return "—";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amountMinor / 100);
  } catch {
    return "—";
  }
}

/** Split an inclusive-GST gross into base + tax using integer arithmetic (rounds half-up). */
function splitGst(grossMinor, rateBasisPoints) {
  if (!Number.isSafeInteger(grossMinor) || grossMinor <= 0 || !rateBasisPoints) return null;
  const denominator = 10000 + rateBasisPoints;
  const base = Math.round((grossMinor * 10000) / denominator);
  const tax = grossMinor - base;
  return { base, tax, gross: grossMinor };
}

function GstBreakdown({ amountMinor, currency, rateBasisPoints, style }) {
  const split = splitGst(amountMinor, rateBasisPoints);
  if (!split) return null;
  const pct = rateBasisPoints / 100;
  return (
    <Space direction="vertical" size={2} style={style}>
      <Flex justify="space-between" gap={24}>
        <Text type="secondary" style={{ fontSize: 12 }}>Taxable value (excl. GST)</Text>
        <Text style={{ fontSize: 12 }}>{formatMoney(split.base, currency)}</Text>
      </Flex>
      <Flex justify="space-between" gap={24}>
        <Text type="secondary" style={{ fontSize: 12 }}>GST ({pct}% — included)</Text>
        <Text style={{ fontSize: 12 }}>{formatMoney(split.tax, currency)}</Text>
      </Flex>
      <Flex justify="space-between" gap={24}>
        <Text strong style={{ fontSize: 12 }}>Total (incl. {pct}% GST)</Text>
        <Text strong style={{ fontSize: 12 }}>{formatMoney(split.gross, currency)}</Text>
      </Flex>
    </Space>
  );
}

function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
}

function statusColor(status) {
  if (["ACTIVE", "SUCCEEDED", "PAID_ACCESS_ACTIVE"].includes(status)) return "green";
  if (["PENDING_AUTHORIZATION", "PENDING", "TRIALING", "SUBMITTED", "PAYMENT_VERIFICATION_PENDING"].includes(status)) return "gold";
  if (["FAILED", "PAYMENT_FAILED", "PAST_DUE", "AMBIGUOUS", "RECONCILIATION_REQUIRED"].includes(status)) return "red";
  return "default";
}

function customerStatus(status) {
  return ({
    ACTIVE: "Active", PAID_ACCESS_ACTIVE: "Paid access active", SUCCEEDED: "Successful",
    PENDING_AUTHORIZATION: "Payment processing", PAYMENT_VERIFICATION_PENDING: "Payment processing",
    TRIALING: "Trial active", TRIAL_EXPIRED: "Trial ended", TRIAL_ACCESS_UNAVAILABLE: "Trial unavailable", PAST_DUE: "Payment needs attention", PAYMENT_FAILED: "Payment failed",
    FAILED: "Failed", SCHEDULED_CANCELLATION: "Cancellation scheduled", CANCELED: "Cancelled", EXPIRED: "Expired",
  })[status] ?? "Updated";
}

function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  const src = "https://checkout.razorpay.com/v1/checkout.js";
  let script = document.querySelector(`script[src="${src}"]`);
  if (!script) {
    script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.crossOrigin = "anonymous";
    document.head.appendChild(script);
  }
  return new Promise((resolve, reject) => {
    script.addEventListener("load", () => window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Checkout unavailable")), { once: true });
    script.addEventListener("error", () => reject(new Error("Checkout unavailable")), { once: true });
  });
}

function TrialNote({ trial }) {
  if (!trial?.approved || !trial.durationDays) return null;
  return <Alert type="info" showIcon message={`${trial.durationDays}-day trial available on eligible plans.`} description="Trial terms are confirmed before enrollment." />;
}

function PlanCard({ plan, interval, canManageBilling, checkoutAvailable, hasCurrentSubscription, onCheckout, onStartTrial, trialBusy, busy, selected }) {
  const price = plan.prices?.find((item) => item.interval === interval);
  const checkoutAllowed = Boolean(price?.checkoutAvailable && checkoutAvailable && canManageBilling && !hasCurrentSubscription && !plan.current);
  return (
    <Card
      style={{ height: "100%", borderRadius: 14, borderColor: plan.current ? BRAND : undefined }}
      title={<Flex justify="space-between" align="center" gap={8}><span>{plan.name}</span><Flex gap={4}>{selected ? <Tag color="blue">Selected</Tag> : null}{plan.current ? <Tag color="purple">{plan.currentLabel}</Tag> : null}</Flex></Flex>}
    >
      <Space direction="vertical" size={14} style={{ width: "100%" }}>
        {plan.description ? <Paragraph type="secondary" style={{ minHeight: 44, marginBottom: 0 }}>{plan.description}</Paragraph> : <div style={{ minHeight: 44 }} />}
        {price ? (
          <div>
            <Title level={3} style={{ margin: 0, color: BRAND }}>{formatMoney(price.amountMinor, price.currency)}</Title>
            <Flex align="center" gap={6} style={{ marginTop: 2 }}>
              <Text type="secondary">{plan.currentPaid && plan.currentInterval !== interval ? `${interval === "MONTH" ? "Monthly" : "Annual"} option` : `per ${interval === "MONTH" ? "month" : "year"}`}</Text>
              {price.taxInclusive && price.taxRateBasisPoints ? <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>Incl. {price.taxRateBasisPoints / 100}% GST</Tag> : null}
            </Flex>
            {price.taxInclusive && price.taxRateBasisPoints ? (
              <GstBreakdown amountMinor={price.amountMinor} currency={price.currency} rateBasisPoints={price.taxRateBasisPoints} style={{ marginTop: 8 }} />
            ) : null}
            {plan.currentPaid ? <div><Tag color="green">Active subscription</Tag>{plan.currentRenewalDate ? <Text type="secondary">Renews {formatDate(plan.currentRenewalDate)}</Text> : null}</div> : null}
          </div>
        ) : plan.contactSales ? (
          <div><Title level={3} style={{ margin: 0 }}>Custom</Title><Text type="secondary">Contact sales for availability</Text></div>
        ) : (
          <div><Title level={3} style={{ margin: 0 }}>Pricing unavailable</Title><Text type="secondary">A price is not available right now.</Text></div>
        )}
        <Descriptions size="small" column={1}>
          <Descriptions.Item label="Vendors">{plan.limits?.maxVendors ?? "Unlimited"}</Descriptions.Item>
          <Descriptions.Item label="Employees">{plan.limits?.maxEmployees ?? "Unlimited"}</Descriptions.Item>
          <Descriptions.Item label="Storage">{plan.limits?.storageMb == null ? "Unlimited" : formatStorageFromMb(plan.limits.storageMb)}</Descriptions.Item>
        </Descriptions>
        <div aria-label={`${plan.name} included features`}>
          {PLAN_FEATURE_DEFS.map((feature) => {
            const enabled = plan.features?.[feature.key] === true;
            return (
              <Flex key={feature.key} align="center" gap={8} style={{ paddingBlock: 4 }}>
                {enabled ? <CheckCircleFilled style={{ color: "#389e0d" }} /> : <span aria-hidden="true" style={{ width: 14, textAlign: "center", color: "#999" }}>—</span>}
                <Text type={enabled ? undefined : "secondary"}>{feature.label}</Text>
              </Flex>
            );
          })}
        </div>
        {plan.contactSales ? (
          plan.contactSalesUrl ? <Button block href={plan.contactSalesUrl} target="_blank" rel="noopener noreferrer">Contact sales</Button> : <Text type="secondary">Contact sales for plan details.</Text>
        ) : price ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            {plan.current && hasCurrentSubscription ? <Button block disabled>Your current plan</Button> : null}
            {checkoutAllowed ? <Button type="primary" block loading={busy} onClick={() => onCheckout(plan, price)}>Continue to checkout</Button> : null}
          </Space>
        ) : <Text type="secondary">Pricing is currently unavailable.</Text>}
        {plan.trialAvailable && plan.trialDurationDays && plan.capabilities?.trial && canManageBilling && !hasCurrentSubscription ? <Button block loading={trialBusy} disabled={trialBusy} onClick={() => onStartTrial(plan)}>Start {plan.trialDurationDays}-day free trial</Button> : null}
        {!canManageBilling && !plan.contactSales ? <Text type="secondary" style={{ fontSize: 12 }}>Billing changes are limited to organization administrators.</Text> : null}
      </Space>
    </Card>
  );
}

export default function BillingPortal() {
  const notify = useNotifier();
  const { user } = useBuyerAuth();
  const [searchParams] = useSearchParams();
  const screens = useBreakpoint();
  const canManageBilling = user?.buyerPermission === "PROCUREMENT_ADMIN";
  const selectedPlanCode = /^[A-Z0-9_-]{1,40}$/.test(searchParams.get("planCode")?.trim().toUpperCase() ?? "")
    ? searchParams.get("planCode").trim().toUpperCase()
    : null;
  const requestedInterval = ["MONTH", "YEAR"].includes(searchParams.get("interval")) ? searchParams.get("interval") : "MONTH";
  const [interval, setInterval] = useState(requestedInterval);
  const [paymentOffset, setPaymentOffset] = useState(0);
  const [invoiceOffset, setInvoiceOffset] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);
  const idempotencyRef = useRef({ fingerprint: null, key: null });
  const trialIdempotencyRef = useRef({ fingerprint: null, key: null });
  const busyRef = useRef(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [checkoutPreviewTarget, setCheckoutPreviewTarget] = useState(null);

  const plansQuery = useGetBillingPlansQuery();
  const usageQuery = useGetBillingUsageQuery();
  const procurementSummaryQuery = useGetIravyaSubscriptionSummaryQuery();
  const subscriptionQuery = useGetBillingSubscriptionQuery(
    { limit: 10, offset: historyOffset },
    {
      skip: !canManageBilling,
      pollingInterval: canManageBilling ? 8000 : 0,
      refetchOnFocus: true,
    },
  );
  const subscription = subscriptionQuery.data?.subscription;
  const organizationPlan = subscriptionQuery.data?.organizationPlan;
  const paidEntitlementPlan = usageQuery.data?.plan;
  const currentPlanCode = subscription?.entitlementActive
    ? subscription.planCode
    : plansQuery.data?.currentPlanCode ?? paidEntitlementPlan?.code;
  const currentPlanInterval = subscription?.entitlementActive
    ? subscription.interval
    : plansQuery.data?.currentPlanInterval ?? null;
  const currentPlanIsEntitled = subscription?.entitlementActive ?? plansQuery.data?.currentPlanEntitled ?? false;
  const currentPlanIsPaid = subscription?.paidAccessActive ?? plansQuery.data?.currentPlanIsPaid ?? false;
  const paidPlanCode = currentPlanIsPaid
    ? subscription?.paidAccessActive ? subscription.planCode : plansQuery.data?.currentPlanCode
    : null;
  const pending = subscription?.status === "PENDING_AUTHORIZATION";
  const paymentsQuery = useGetBillingPaymentsQuery(
    { limit: 10, offset: paymentOffset },
    { skip: !canManageBilling },
  );
  const invoicesQuery = useGetBillingInvoicesQuery(
    { limit: 10, offset: invoiceOffset },
    { skip: !canManageBilling },
  );
  const [createCheckout] = useCreateBillingCheckoutMutation();
  const [startTrial] = useStartBillingTrialMutation();
  const [verifyCheckout] = useVerifyBillingCheckoutMutation();
  const [getInvoiceDocument] = useLazyGetBillingInvoiceDocumentQuery();
  const [requestCancellation, cancellationState] = useRequestBillingCancellationMutation();
  const cancellationPreviewQuery = useGetBillingCancellationPreviewQuery(undefined, { skip: !canManageBilling || !subscription });
  const [cancelModalOpen, setCancelModalOpen] = useState(false);

  async function downloadInvoice(invoice) {
    try {
      const blob = await getInvoiceDocument(invoice.id).unwrap();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `invoice-${invoice.invoiceNumber}.pdf`;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      notify("warning", { message: "The issued invoice document is not currently available. Retry later or contact support." });
    }
  }

  async function enrollTrial(plan) {
    if (!canManageBilling || plansQuery.data?.capabilities?.trial !== true || activeSubscriptionExists || !plan?.trialAvailable || !globalThis.crypto?.randomUUID) return;
    const fingerprint = `${plan.code}:${interval}`;
    if (trialIdempotencyRef.current.fingerprint !== fingerprint || !trialIdempotencyRef.current.key) {
      trialIdempotencyRef.current = { fingerprint, key: `trial-${globalThis.crypto.randomUUID()}` };
    }
    setTrialLoading(true);
    try {
      const result = await startTrial({ planCode: plan.code, interval, idempotencyKey: trialIdempotencyRef.current.key }).unwrap();
      notify("success", { message: `Your ${plan.trialDurationDays}-day trial has started`, description: `Trial access ends ${formatDate(result.trialEndsAt)}.` });
      trialIdempotencyRef.current = { fingerprint: null, key: null };
      await Promise.all([subscriptionQuery.refetch(), plansQuery.refetch(), usageQuery.refetch()]);
    } catch (error) {
      notify("warning", { message: error?.data?.message || "Trial enrollment is unavailable for this organization or plan." });
    } finally { setTrialLoading(false); }
  }

  const operationTerminal = ["CANCELED", "EXPIRED"].includes(subscription?.status);
  const activeSubscriptionExists = CURRENT_STATUSES.has(subscription?.status);
  const plans = plansQuery.data?.plans ?? [];
  // Disposable browser fixtures are not commercial customer offers.
  const customerPlans = plans.filter((plan) => !plan.code.startsWith("PHASE31_")).map((plan) => {
    const isCurrent = plan.code === currentPlanCode;
    return {
      ...plan,
      current: isCurrent,
      currentPaid: isCurrent && currentPlanIsPaid,
      currentLabel: currentPlanIsPaid
        ? currentPlanInterval && currentPlanInterval !== interval ? `Current paid plan · ${currentPlanInterval === "MONTH" ? "Monthly" : "Annual"}` : "Current paid plan"
        : currentPlanIsEntitled ? "Current subscription" : "Current organization plan",
      currentRenewalDate: isCurrent && currentPlanIsPaid ? subscription?.currentPeriodEnd : null,
      currentInterval: currentPlanInterval,
      capabilities: plansQuery.data?.capabilities,
    };
  });
  const approvedIntervals = [...new Set(customerPlans.flatMap((plan) => plan.prices?.map((price) => price.interval) ?? []))];
  useEffect(() => {
    if (approvedIntervals.length && !approvedIntervals.includes(interval)) {
      setInterval(approvedIntervals.includes("MONTH") ? "MONTH" : approvedIntervals[0]);
    }
  }, [approvedIntervals.join("|"), interval]);
  const selectedPlan = customerPlans.find((plan) => plan.code === selectedPlanCode);
  const featureRows = useMemo(() => PLAN_FEATURE_DEFS, []);

  useEffect(() => {
    if (operationTerminal) {
      idempotencyRef.current = { fingerprint: null, key: null };
    }
  }, [operationTerminal]);

  async function openCheckout(plan, price) {
    if (busyRef.current || !canManageBilling || plansQuery.data?.capabilities?.checkout !== true || !price?.checkoutAvailable || activeSubscriptionExists) return;
    busyRef.current = true;
    setCheckoutLoading(true);
    const fingerprint = `${plan.code}:${price.interval}`;
    if (idempotencyRef.current.fingerprint !== fingerprint || !idempotencyRef.current.key) {
      if (!globalThis.crypto?.randomUUID) {
        notify("error", { message: "Secure checkout is unavailable in this browser" });
        busyRef.current = false;
        setCheckoutLoading(false);
        return;
      }
      idempotencyRef.current = {
        fingerprint,
        key: `bidmi-core-${globalThis.crypto.randomUUID()}`,
      };
    }
    try {
      const intent = await createCheckout({ planCode: plan.code, interval: price.interval, idempotencyKey: idempotencyRef.current.key }).unwrap();
      await subscriptionQuery.refetch();
      const Razorpay = await loadRazorpayCheckout();
      const gstSplit = price.taxInclusive && price.taxRateBasisPoints ? splitGst(price.amountMinor, price.taxRateBasisPoints) : null;
      const checkout = new Razorpay({
        key: intent.keyId,
        subscription_id: intent.subscriptionId,
        name: "BID MI",
        description: `${intent.sandbox ? "TEST / NOT REAL MONEY · " : ""}${plan.name} subscription authorization`,
        notes: gstSplit ? {
          gst_treatment: `GST inclusive (${price.taxRateBasisPoints / 100}%)`,
          taxable_value: String(Math.round(gstSplit.base / 100)),
          gst_amount: String(Math.round(gstSplit.tax / 100)),
          total_incl_gst: String(Math.round(gstSplit.gross / 100)),
          currency: price.currency,
        } : undefined,
        modal: {
          ondismiss: () => {
            // Closing the provider modal is not evidence of payment failure.
            void subscriptionQuery.refetch();
            notify("info", { message: "Checkout is still awaiting provider confirmation" });
          },
        },
        handler: async (response) => {
          try {
            const verified = await verifyCheckout({
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_subscription_id: response.razorpay_subscription_id,
              razorpay_signature: response.razorpay_signature,
            }).unwrap();
            const activationBlocked = verified.entitlementActivation?.status === "BLOCKED";
            notify(activationBlocked ? "warning" : verified.status === "ACTIVE" ? "success" : "info", {
              message: activationBlocked
                ? "Payment was verified, but the organization plan remains unchanged until entitlement activation is approved."
                : verified.entitlementActivation?.status === "ACTIVATED"
                  ? "Payment and organization plan activation were verified."
                  : verified.status === "ACTIVE" ? "Subscription authorization verified" : "Payment received; subscription is being verified",
              ...(activationBlocked && verified.entitlementActivation?.blockers?.length ? { description: verified.entitlementActivation.blockers.join(" · ") } : {}),
            });
          } catch {
            notify("warning", { message: "We could not confirm the checkout yet. Your billing status will refresh after provider verification." });
          } finally {
            await Promise.all([subscriptionQuery.refetch(), paymentsQuery.refetch(), plansQuery.refetch()]);
          }
        },
      });
      checkout.on("payment.failed", () => {
        notify("warning", { message: "The payment was not confirmed. The subscription will remain pending until provider verification." });
        void subscriptionQuery.refetch();
      });
      checkout.open();
    } catch {
      notify("error", { message: "Checkout could not be completed. Check the subscription status before trying again." });
      await subscriptionQuery.refetch();
    } finally {
      busyRef.current = false;
      setCheckoutLoading(false);
    }
  }

  function reviewCheckout(plan, price) {
    if (!canManageBilling || plansQuery.data?.capabilities?.checkout !== true || activeSubscriptionExists || !price?.checkoutAvailable || !plansQuery.data?.checkoutAvailable) return;
    setCheckoutPreviewTarget({ plan, price });
  }

  const paymentColumns = [
    { title: "Date", dataIndex: "createdAt", key: "createdAt", render: formatDate },
    { title: "Amount", dataIndex: "amountMinor", key: "amountMinor", render: (_, row) => formatMoney(row.amountMinor, row.currency) },
    { title: "Status", dataIndex: "status", key: "status", render: (status) => <Tag color={statusColor(status)}>{customerStatus(status)}</Tag> },
    { title: "Provider reference", dataIndex: "providerReference", key: "providerReference", render: (value) => value || "Not supplied" },
  ];
  const invoiceColumns = [
    { title: "Invoice #", dataIndex: "invoiceNumber", key: "invoiceNumber", render: (value) => value || "Not issued" },
    { title: "Date", dataIndex: "issuedAt", key: "issuedAt", render: (value, row) => formatDate(value || row.createdAt) },
    { title: "Taxable base (excl. GST)", dataIndex: "subtotalMinor", key: "subtotalMinor", render: (value, row) => formatMoney(value, row.currency) },
    { title: "GST (18% incl.)", dataIndex: "taxMinor", key: "taxMinor", render: (value, row) => value == null ? "Not recorded" : formatMoney(value, row.currency) },
    { title: "Total (incl. GST)", dataIndex: "totalMinor", key: "totalMinor", render: (_, row) => formatMoney(row.totalMinor, row.currency) },
    { title: "Status", dataIndex: "status", key: "status", render: (status) => <Tag color={statusColor(status)}>{status}</Tag> },
    { title: "Document", dataIndex: "documentAvailable", key: "documentAvailable", render: (available, row) => available
      ? <Button size="small" onClick={() => downloadInvoice(row)}>Download PDF</Button>
      : <Text type="secondary">Not issued</Text> },
  ];
  const historyColumns = [
    { title: "Date", dataIndex: "occurredAt", key: "occurredAt", render: formatDate },
    { title: "Change", key: "change", render: (_, row) => `${row.fromStatus ? customerStatus(row.fromStatus) : "Created"} → ${customerStatus(row.toStatus)}` },
  ];
  const subscriptionPaymentFailed = subscription?.paymentStatus === "FAILED" || subscription?.status === "PAST_DUE";
  const usageAccessBlocked = usageQuery.error?.status === 402 || usageQuery.error?.data?.status === 402;
  const procurementAccessBlocked = procurementSummaryQuery.error?.status === 402 || procurementSummaryQuery.error?.data?.status === 402;
  const latestPayment = paymentsQuery.data?.items?.[0] ?? null;
  const plannedProcurementTier = getPlannedProcurementTier(paidPlanCode ?? currentPlanCode);
  const legacyProcurementTier = paidPlanCode && paidPlanCode !== organizationPlan?.code
    ? getPlannedProcurementTier(organizationPlan?.code)
    : null;
  const procurementSubscription = procurementSummaryQuery.data;

  return (
    <AppLayout>
      <PageShell
        title="Plans & billing"
        subtitle="See your current subscription, available plans, and payment history."
        backPath={BUYER_ROUTES.settings}
      >
        <Space direction="vertical" size={18} style={{ width: "100%" }}>
          {!canManageBilling ? <Alert type="info" showIcon message="You can review plans and usage. Billing history and checkout actions are available to organization administrators." /> : null}
          {plansQuery.isError || (usageQuery.isError && !usageAccessBlocked) ? <Alert type="warning" showIcon message="Billing information is temporarily unavailable. Existing organization entitlements are unchanged." /> : null}
          {selectedPlanCode && (!selectedPlan || !selectedPlan.current) ? <Alert type={selectedPlan ? "info" : "warning"} showIcon message={selectedPlan ? `${selectedPlan.name} selected` : "Selected plan is no longer available"} description={selectedPlan ? "Review the available price below." : "Choose an available plan below."} /> : null}

          <Card loading={usageQuery.isLoading || subscriptionQuery.isLoading} title={paidPlanCode ? "Current paid subscription" : "Current organization plan"} style={{ borderRadius: 14 }}>
            <Flex justify="space-between" align="flex-start" wrap="wrap" gap={12}>
              <div>
                <Title level={4} style={{ margin: 0, color: BRAND }}>{paidPlanCode ? paidEntitlementPlan?.name ?? paidPlanCode : organizationPlan?.name ?? paidEntitlementPlan?.name ?? "—"}</Title>
                <Text type="secondary">{paidPlanCode ?? organizationPlan?.code ?? paidEntitlementPlan?.code ?? "Plan details unavailable"}</Text>
                {paidPlanCode ? <div><Text strong>Current paid plan: {paidPlanCode}</Text></div> : null}
                {paidPlanCode && organizationPlan?.code && paidPlanCode !== organizationPlan.code ? <div><Text type="secondary">Legacy organization plan: {organizationPlan.code}</Text></div> : null}
              </div>
              {subscription ? <Tag color={statusColor(subscription.paidAccessStatus ?? subscription.status)}>{customerStatus(subscription.paidAccessStatus ?? subscription.status)}</Tag> : <Tag>Legacy plan assignment</Tag>}
            </Flex>
            {subscription && !subscription.paidAccessActive && ["ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"].includes(subscription.status) ? (
              <Alert style={{ marginTop: 12 }} type={subscriptionPaymentFailed ? "error" : "info"} showIcon
                message={subscriptionPaymentFailed ? "Payment failed" : "Payment verification pending"}
                description="Paid access is not active until BID MI verifies a successful payment for the approved plan and current billing period." />
            ) : null}
            {subscription?.trialActive ? <Alert style={{ marginTop: 12 }} type="success" showIcon
              message={`Your BASIC trial is active${Number.isInteger(subscription.trialDaysRemaining) ? ` — ${subscription.trialDaysRemaining} days remaining` : ""}.`}
              description={`Your trial ends ${formatDate(subscription.trialEndsAt)}. It will not automatically convert to a paid plan.${plansQuery.data?.checkoutAvailable ? " You can choose an available paid plan during your trial." : " Paid upgrades are not available yet."}`} /> : null}
            {subscription?.paidAccessStatus === "TRIAL_EXPIRED" ? <Alert style={{ marginTop: 12 }} type="warning" showIcon
              message="Your free trial has ended" description="Your organization data is retained. Paid features require an authorized plan; no payment or renewal was made." /> : null}
            {subscription ? (
              <Descriptions size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 16 }}>
                <Descriptions.Item label="Billing interval">{subscription.interval ?? "—"}</Descriptions.Item>
                <Descriptions.Item label="Payment status">{subscription.paymentStatus ? <Tag color={statusColor(subscription.paymentStatus)}>{customerStatus(subscription.paymentStatus)}</Tag> : "No payment record"}</Descriptions.Item>
                <Descriptions.Item label="Current period starts">{formatDate(subscription.currentPeriodStart)}</Descriptions.Item>
                <Descriptions.Item label="Current period ends">{formatDate(subscription.currentPeriodEnd)}</Descriptions.Item>
                <Descriptions.Item label="Trial ends">{subscription.trialEndsAt ? formatDate(subscription.trialEndsAt) : "—"}</Descriptions.Item>
                <Descriptions.Item label="Renewal date">{subscription.paidAccessActive && subscription.status === "ACTIVE" ? formatDate(subscription.currentPeriodEnd) : "Not available"}</Descriptions.Item>
                <Descriptions.Item label="Authorized billing cycles">
                  {subscription.interval === "YEAR" ? "1 billing cycle (Annual)" : subscription.interval === "MONTH" ? "12 billing cycles (Monthly finite term)" : "Finite approved term"}
                </Descriptions.Item>
                <Descriptions.Item label="Cancellation">
                  <Flex align="center" gap={8} wrap="wrap">
                    <span>{subscription.cancelAtPeriodEnd ? `Scheduled for ${formatDate(subscription.currentPeriodEnd)}` : "Not scheduled"}</span>
                    {canManageBilling && ["ACTIVE", "PAST_DUE"].includes(subscription.status) && !subscription.cancelAtPeriodEnd ? (
                      <Button size="small" danger onClick={() => setCancelModalOpen(true)}>
                        Cancel subscription
                      </Button>
                    ) : null}
                  </Flex>
                </Descriptions.Item>
                <Descriptions.Item label={subscription.paidAccessActive ? "Current paid plan price" : "Current approved price"}>{subscription.amountMinor == null ? "Not published" : `${formatMoney(subscription.amountMinor, subscription.currency)} per ${subscription.interval === "YEAR" ? "year" : "month"}`}</Descriptions.Item>
              </Descriptions>
            ) : <Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>No paid Core subscription record exists. Your existing organization plan remains the source of feature access.</Paragraph>}
            <Row gutter={[16, 12]} style={{ marginTop: 16 }}>
              <Col xs={24} sm={12}>
                <Text type="secondary">{paidPlanCode ? "Paid plan Procurement mapping" : "Bundled Procurement tier (plan mapping)"}</Text>
                <div><Tag>{plannedProcurementTier ? `${plannedProcurementTier} · planned` : "Not mapped"}</Tag></div>
                {legacyProcurementTier ? <div style={{ marginTop: 6 }}><Text type="secondary">Legacy organization-plan mapping: </Text><Tag>{legacyProcurementTier} · stored from {organizationPlan?.code}</Tag></div> : null}
              </Col>
              <Col xs={24} sm={12}>
                <Text type="secondary">Existing Procurement subscription record</Text>
                <div>
                  {procurementSummaryQuery.isLoading ? <Text>Checking current record…</Text> : procurementAccessBlocked || procurementSubscription?.status === "NOT_CONFIGURED" ? <Text type="secondary">No active Procurement subscription or approved trial.</Text> : procurementSummaryQuery.isError ? <Text type="secondary">Current record is temporarily unavailable.</Text> : procurementSubscription?.tier ? <Tag color={statusColor(procurementSubscription.status)}>{procurementSubscription.tier} · {procurementSubscription.status.replaceAll("_", " ")}</Tag> : <Tag>{procurementSubscription?.status ?? "Not available"}</Tag>}
                </div>
              </Col>
            </Row>
            <Alert
              style={{ marginTop: 12 }}
              type="info"
              showIcon
              message="Current Procurement access follows its existing authorization record"
              description="The bundled tier is a plan mapping only. It does not replace legacy Procurement access or activate a new entitlement; no automatic transition is applied."
            />
            {pending ? <Alert style={{ marginTop: 16 }} type="info" showIcon message="Payment processing" description="Your access will update after the payment is confirmed." /> : null}
            {subscription?.status === "PAST_DUE" ? <Alert style={{ marginTop: 16 }} type="warning" showIcon message="Payment needs attention" description={`${latestPayment?.status === "FAILED" ? `The latest payment failed on ${formatDate(latestPayment.createdAt)}. ` : "A renewal payment issue was recorded. "}Contact billing support to review recovery options.`} /> : null}
            {subscription?.cancelAtPeriodEnd ? <Alert style={{ marginTop: 16 }} type="info" showIcon message="Cancellation is scheduled" description={`The provider-confirmed period-end date is ${formatDate(subscription.currentPeriodEnd)}.`} /> : null}
          </Card>

          <Card title="Plan options" style={{ borderRadius: 14 }} extra={approvedIntervals.length > 1 ? <Radio.Group value={approvedIntervals.includes(interval) ? interval : approvedIntervals[0]} onChange={(event) => setInterval(event.target.value)} buttonStyle="solid" aria-label="Billing interval">{approvedIntervals.includes("MONTH") ? <Radio.Button value="MONTH">Monthly</Radio.Button> : null}{approvedIntervals.includes("YEAR") ? <Radio.Button value="YEAR">Annual</Radio.Button> : null}</Radio.Group> : null}>
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              {plansQuery.data?.sandbox ? <Alert type="warning" showIcon message="TEST / NOT REAL MONEY" description="This isolated local environment uses Razorpay Test Mode. No real-money payment will be made, and no legal tax invoice will be issued." /> : null}
              {plansQuery.data?.capabilities?.trial === true && customerPlans.some((plan) => plan.trialAvailable) ? <TrialNote trial={plansQuery.data?.trial} /> : null}
              {plansQuery.isLoading ? <Flex justify="center"><Spin /></Flex> : customerPlans.length ? (
                <Row gutter={[16, 16]}>
                  {customerPlans.map((plan) => <Col xs={24} md={12} xl={8} key={plan.code}>
                    <PlanCard
                      plan={plan}
                      interval={interval}
                      canManageBilling={canManageBilling}
                      checkoutAvailable={plansQuery.data?.capabilities?.checkout === true && plansQuery.data?.checkoutAvailable === true && !subscriptionQuery.isError}
                      hasCurrentSubscription={activeSubscriptionExists}
                      onCheckout={reviewCheckout}
                      onStartTrial={enrollTrial}
                      trialBusy={trialLoading}
                      busy={checkoutLoading}
                      selected={plan.code === selectedPlanCode}
                    />
                  </Col>)}
                </Row>
              ) : <Empty description="No active public plans are configured." />}
              {plansQuery.data?.checkoutAvailable === false && !activeSubscriptionExists ? <Text type="secondary">New subscriptions are temporarily unavailable. Your current access is unchanged.</Text> : null}
            </Space>
          </Card>

          <Card title="Feature and usage summary" style={{ borderRadius: 14 }} loading={usageQuery.isLoading}>
            {usageAccessBlocked ? (
              <Alert type="info" showIcon message="Usage details require active billing access" description={pending ? "This subscription is awaiting authorization. Usage and paid features remain unavailable until payment is verified; no new checkout is needed for this pending subscription." : "An active subscription or approved trial is required to view paid feature usage. Existing entitlements are unchanged."} />
            ) : <>
              <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }} bordered>
                <Descriptions.Item label="Vendors">{usageQuery.data?.usage?.vendors ?? "—"} / {usageQuery.data?.plan?.limits?.maxVendors ?? "Unlimited"}</Descriptions.Item>
                <Descriptions.Item label="Employees">{usageQuery.data?.usage?.employees ?? "—"} / {usageQuery.data?.plan?.limits?.maxEmployees ?? "Unlimited"}</Descriptions.Item>
                <Descriptions.Item label="Super admins">{usageQuery.data?.usage?.superAdmins ?? "—"} / {usageQuery.data?.plan?.limits?.maxSuperAdmins ?? "Unlimited"}</Descriptions.Item>
                <Descriptions.Item label="Storage">{usageQuery.data?.usage?.storageUsedMb ?? "—"} MB / {usageQuery.data?.plan?.limits?.storageMb == null ? "Unlimited" : formatStorageFromMb(usageQuery.data.plan.limits.storageMb)}</Descriptions.Item>
              </Descriptions>
              <Row gutter={[8, 8]} style={{ marginTop: 16 }}>
                {featureRows.map((feature) => {
                  const normalizedKey = feature.key.replace(/^feature/, "");
                  const sessionKey = normalizedKey.charAt(0).toLowerCase() + normalizedKey.slice(1);
                  const enabled = (usageQuery.data?.plan?.features?.[feature.key] ?? usageQuery.data?.plan?.features?.[sessionKey]) === true;
                  return <Col xs={24} sm={12} lg={8} key={feature.key}><Flex align="center" gap={8}><Tag color={enabled ? "green" : "default"}>{enabled ? "Included" : "Not included"}</Tag><Text>{feature.label}</Text></Flex></Col>;
                })}
              </Row>
            </>}
          </Card>

          {canManageBilling ? (
            <>
              <Card title="Payment history" style={{ borderRadius: 14 }}>
                <Table
                  rowKey="id"
                  size={screens.md ? "middle" : "small"}
                  columns={paymentColumns}
                  dataSource={paymentsQuery.data?.items ?? []}
                  loading={paymentsQuery.isLoading || paymentsQuery.isFetching}
                  pagination={false}
                  scroll={{ x: 520 }}
                  locale={{ emptyText: "No recorded payments." }}
                />
                {paymentsQuery.data?.total > 10 ? <Pagination style={{ marginTop: 16, textAlign: "right" }} current={Math.floor(paymentOffset / 10) + 1} pageSize={10} total={paymentsQuery.data.total} onChange={(page) => setPaymentOffset((page - 1) * 10)} showSizeChanger={false} /> : null}
              </Card>
              <Card title="Invoice history" style={{ borderRadius: 14 }}>
                <Table rowKey="id" size={screens.md ? "middle" : "small"} columns={invoiceColumns}
                  dataSource={invoicesQuery.data?.items ?? []} loading={invoicesQuery.isLoading || invoicesQuery.isFetching}
                  pagination={false} scroll={{ x: 620 }} locale={{ emptyText: "No invoice records." }} />
                <Alert style={{ marginTop: 12 }} type="info" showIcon message="Only issued invoice PDFs can be downloaded" description="A download action appears after an invoice PDF has been securely stored and issued. Draft or unissued invoice records do not have a downloadable document." />
                {invoicesQuery.data?.total > 10 ? <Pagination style={{ marginTop: 16, textAlign: "right" }} current={Math.floor(invoiceOffset / 10) + 1} pageSize={10} total={invoicesQuery.data.total} onChange={(page) => setInvoiceOffset((page - 1) * 10)} showSizeChanger={false} /> : null}
              </Card>
              <Card title="Subscription history" style={{ borderRadius: 14 }}>
                <Table
                  rowKey="id"
                  size={screens.md ? "middle" : "small"}
                  columns={historyColumns}
                  dataSource={subscriptionQuery.data?.history?.items ?? []}
                  loading={subscriptionQuery.isFetching}
                  pagination={false}
                  scroll={{ x: 520 }}
                  locale={{ emptyText: "No recorded subscription changes." }}
                />
                {subscriptionQuery.data?.history?.total > 10 ? <Pagination style={{ marginTop: 16, textAlign: "right" }} current={Math.floor(historyOffset / 10) + 1} pageSize={10} total={subscriptionQuery.data.history.total} onChange={(page) => setHistoryOffset((page - 1) * 10)} showSizeChanger={false} /> : null}
              </Card>
            </>
          ) : null}
        </Space>
        <Modal
          title={checkoutPreviewTarget ? `Review ${checkoutPreviewTarget.plan.name}` : "Review checkout"}
          open={Boolean(checkoutPreviewTarget)}
          onCancel={() => setCheckoutPreviewTarget(null)}
          onOk={() => {
            const target = checkoutPreviewTarget;
            setCheckoutPreviewTarget(null);
            if (target) void openCheckout(target.plan, target.price);
          }}
          okText={plansQuery.data?.sandbox ? "Continue to test checkout" : "Continue to checkout"}
          confirmLoading={checkoutLoading}
          okButtonProps={{ disabled: !checkoutPreviewTarget?.price?.checkoutAvailable || plansQuery.data?.capabilities?.checkout !== true || !canManageBilling || activeSubscriptionExists }}
          destroyOnClose
        >
          {checkoutPreviewTarget ? (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Alert type="info" showIcon
                message={`${formatMoney(checkoutPreviewTarget.price.amountMinor, checkoutPreviewTarget.price.currency)} per ${checkoutPreviewTarget.price.interval === "MONTH" ? "month" : "year"}`}
                description="You will review and authorize payment on the secure checkout page." />
              {checkoutPreviewTarget.price.taxInclusive && checkoutPreviewTarget.price.taxRateBasisPoints ? (
                <div style={{ background: "#f6f8fa", borderRadius: 8, padding: "12px 16px" }}>
                  <Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>GST breakdown (prices inclusive of GST)</Text>
                  <GstBreakdown
                    amountMinor={checkoutPreviewTarget.price.amountMinor}
                    currency={checkoutPreviewTarget.price.currency}
                    rateBasisPoints={checkoutPreviewTarget.price.taxRateBasisPoints}
                  />
                </div>
              ) : null}
              {plansQuery.data?.commercialTerms?.invoice?.approved ? (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  A formal tax invoice will be issued after payment verification, showing the GST breakdown as per Indian GST regulations.
                </Text>
              ) : (
                <Text type="secondary" style={{ fontSize: 12 }}>
                  Payment receipt will be available after verification. Formal tax invoices require approved billing configuration.
                </Text>
              )}
            </Space>
          ) : null}
        </Modal>
        <Modal
          title="Cancel subscription"
          open={cancelModalOpen}
          onCancel={() => setCancelModalOpen(false)}
          onOk={async () => {
            if (!globalThis.crypto?.randomUUID) return;
            const key = `cancel-${globalThis.crypto.randomUUID()}`;
            try {
              await requestCancellation({ idempotencyKey: key }).unwrap();
              notify("info", {
                message: "Cancellation scheduled",
                description: "Your subscription cancellation is confirmed and will take effect at the end of the current billing period.",
              });
              setCancelModalOpen(false);
              await subscriptionQuery.refetch();
            } catch (error) {
              notify("error", {
                message: error?.data?.message || "Cancellation could not be scheduled. Contact support.",
              });
            }
          }}
          okText="Confirm cancellation"
          okButtonProps={{ danger: true, loading: cancellationState.isLoading, disabled: cancellationPreviewQuery.data?.allowed === false }}
          confirmLoading={cancellationState.isLoading}
          destroyOnClose
        >
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Alert
              type="warning"
              showIcon
              message="Your subscription will remain active until the period ends"
              description={`Access will continue until ${formatDate(subscription?.currentPeriodEnd)}. After this date, paid features will be suspended.`}
            />
            {cancellationPreviewQuery.data?.allowed === false && cancellationPreviewQuery.data?.blockers?.length ? (
              <Alert
                type="error"
                showIcon
                message="Cancellation is currently blocked"
                description={cancellationPreviewQuery.data.blockers.join(" · ")}
              />
            ) : null}
            <Text type="secondary" style={{ fontSize: 13 }}>
              Are you sure you want to cancel? No real-money refunds are processed automatically, and you can re-subscribe anytime with fresh authorization.
            </Text>
          </Space>
        </Modal>
      </PageShell>
    </AppLayout>
  );
}

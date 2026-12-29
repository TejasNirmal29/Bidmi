import React, { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import {
  Alert,
  Badge,
  Button,
  Card,
  Col,
  Descriptions,
  Divider,
  Empty,
  Flex,
  Grid,
  Input,
  Modal,
  Pagination,
  Radio,
  Row,
  Space,
  Spin,
  Statistic,
  Table,
  Tag,
  Timeline,
  Tooltip,
  Typography,
} from "antd";
import {
  CheckCircleFilled,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloseCircleOutlined,
  CloseOutlined,
  DashboardOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileTextOutlined,
  InfoCircleOutlined,
  LinkOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SyncOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { useNotifier } from "@components/NotificationProvider";
import { BRAND, BUYER_ROUTES } from "@constants/buyer";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { CUSTOMER_PLAN_FEATURE_DEFS, formatCustomerPlanLimit, getCustomerPlanPolicy, isCustomerPlanFeatureIncluded } from "@config/planFeatures";
import https from "@services/https";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import {
  useCreateBillingCheckoutMutation,
  useStartBillingTrialMutation,
  useGetBillingPaymentsQuery,
  useGetBillingInvoicesQuery,
  useGetBillingPlansQuery,
  useGetBillingSubscriptionQuery,
  useGetBillingUsageQuery,
  useVerifyBillingCheckoutMutation,
  useReconcileBillingSubscriptionMutation,
  useGetBillingCancellationPreviewQuery,
  useRequestBillingCancellationMutation,
  useAbandonBillingCheckoutMutation,
  useVerifyBillingPlanChangeReplacementMutation,
  useStartBillingSubscriptionRenewalMutation,
  useCancelBillingSubscriptionRenewalMutation,
  useGetScheduledBillingPlanChangeQuery,
  useCancelScheduledBillingPlanChangeMutation,
  useGetRazorpayBillingHistoryQuery,
  useSimulateCaptureMutation,
  useSimulateFailMutation,
  useGetAnnualPlanRequestsQuery,
  useCreateAnnualPlanRequestMutation,
} from "@redux/api/billingApi";
import { PlanComparisonTable } from "./components/PlanComparisonTable";
import { PlanChangeModal } from "./components/PlanChangeModal";
import { FreeTrialModal } from "./components/FreeTrialModal";
import { ExpiredSubscriptionBanner } from "./components/ExpiredSubscriptionBanner";
import {
  CUSTOMER_PLAN_TIER_RANK,
  activePlanUsageWarnings,
  displayIntervalForPlan,
  hasActivePaidPeriod,
  targetPlanUsageWarnings,
  visibleCustomerPlans,
} from "./billing-plan-visibility.mjs";

const { Text, Title, Paragraph } = Typography;
const { useBreakpoint } = Grid;

const CURRENT_STATUSES = new Set(["TRIALING", "PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"]);

function formatMoney(amountMinor, currency = "INR") {
  if (amountMinor == null || !Number.isFinite(amountMinor)) return "—";
  const hasPaise = Math.round(amountMinor) % 100 !== 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(amountMinor / 100);
}

function splitGst(grossMinor, rateBasisPoints) {
  if (!Number.isSafeInteger(grossMinor) || grossMinor <= 0 || !rateBasisPoints) return null;
  const denominator = 10000 + rateBasisPoints;
  const base = Math.round((grossMinor * 10000) / denominator);
  const tax = grossMinor - base;
  return { base, tax, gross: grossMinor };
}

function GstBreakdown({ amountMinor, currency = "INR", rateBasisPoints, style }) {
  if (!rateBasisPoints) {
    return (
      <Text type="secondary" style={{ fontSize: 12, ...style }}>
        Tax: Calculated at checkout
      </Text>
    );
  }
  const split = splitGst(amountMinor, rateBasisPoints);
  if (!split) return null;
  const pct = rateBasisPoints / 100;
  return (
    <Space direction="vertical" size={2} style={{ width: "100%", ...style }}>
      <Flex justify="space-between" gap={16}>
        <Text type="secondary" style={{ fontSize: 12 }}>Taxable value (excl. GST)</Text>
        <Text style={{ fontSize: 12 }}>{formatMoney(split.base, currency)}</Text>
      </Flex>
      <Flex justify="space-between" gap={16}>
        <Text type="secondary" style={{ fontSize: 12 }}>GST ({pct}%)</Text>
        <Text style={{ fontSize: 12 }}>{formatMoney(split.tax, currency)}</Text>
      </Flex>
      <Flex justify="space-between" gap={16}>
        <Text strong style={{ fontSize: 12 }}>Total (incl. {pct}% GST)</Text>
        <Text strong style={{ fontSize: 12 }}>{formatMoney(split.gross, currency)}</Text>
      </Flex>
    </Space>
  );
}

function formatDate(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric" }).format(parsed);
}

function formatLongDate(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "long", year: "numeric" }).format(parsed);
}

function formatDateTime(value) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function invoiceStatusPresentation(row = {}) {
  if ((row.documentAvailable === true || row.invoiceDocumentAvailable === true) && (row.id || row.invoiceId) && row.invoiceNumber) {
    return { label: "Invoice issued", detail: row.invoiceNumber, color: "green" };
  }
  const status = String(row.invoiceReconciliationStatus ?? row.reconciliationStatus ?? "").toUpperCase();
  const code = String(row.invoiceReconciliationErrorCode ?? row.reconciliationErrorCode ?? row.issuanceErrorCode ?? "").toUpperCase();
  if (status === "POLICY_BLOCKED" && code === "HISTORICAL_PAYMENT_CONTEXT_PENDING") {
    return {
      label: "Not issued",
      detail: "BidMI did not issue an invoice PDF for this payment. Check Razorpay invoices for provider-issued documents.",
      color: "default",
    };
  }
  if (status === "POLICY_BLOCKED" && code === "NON_LIVE_PAYMENT_LEGAL_INVOICE_BLOCKED") {
    return { label: "No BidMI invoice", detail: "No BidMI invoice PDF is available. Check Razorpay invoices for provider-issued documents.", color: "default" };
  }
  if (status === "POLICY_BLOCKED") {
    return { label: "Not issued", detail: "No BidMI invoice PDF is available for this payment.", color: "default" };
  }
  if (status === "RETRY") {
    return { label: "Retrying", detail: "A previous invoice attempt failed. BidMI will retry issuance.", color: "gold" };
  }
  if (status === "FAILED" || code) {
    return { label: "Issuance failed", detail: "Invoice issuance did not complete. No downloadable PDF is available.", color: "red" };
  }
  if (status === "ISSUED") {
    return { label: "Needs reconciliation", detail: "BidMI has no verified stored PDF for this invoice record.", color: "orange" };
  }
  if (["PENDING", "PROCESSING"].includes(status) || row.status === "DRAFT") {
    return { label: "Invoice processing", detail: "No verified invoice PDF is available yet.", color: "gold" };
  }
  return { label: "Not issued", detail: "No verified invoice PDF is available for this payment.", color: "default" };
}

function statusColor(status) {
  if (!status) return "default";
  const normalized = String(status).toUpperCase();
  if (["ACTIVE", "SUCCEEDED", "PAID", "ISSUED"].includes(normalized)) return "green";
  if (["PENDING_AUTHORIZATION", "PENDING", "PROCESSING", "TRIALING"].includes(normalized)) return "gold";
  if (["PAST_DUE", "FAILED", "REJECTED"].includes(normalized)) return "error";
  if (["SCHEDULED_CANCELLATION", "CANCELED", "CANCELLED", "EXPIRED", "VOIDED"].includes(normalized)) return "default";
  return "blue";
}

function customerStatus(status) {
  if (!status) return "Unknown";
  const map = {
    ACTIVE: "Subscription active",
    PAID_ACCESS_ACTIVE: "Paid access active",
    PENDING_AUTHORIZATION: "Awaiting payment",
    PAST_DUE: "Payment unsuccessful",
    FAILED: "Payment unsuccessful",
    SUCCEEDED: "Payment successful",
    TRIALING: "Trial active",
    SCHEDULED_CANCELLATION: "Cancellation scheduled",
    EXPIRED: "Subscription expired",
    CANCELED: "Subscription cancelled",
    CANCELLED: "Subscription cancelled",
    ISSUED: "Issued",
    DRAFT: "Draft",
    CREATED: "Created",
  };
  return map[status] || status.replaceAll("_", " ");
}

function loadRazorpayCheckout() {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener("load", () => resolve(window.Razorpay ?? null), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(window.Razorpay ?? null);
    script.onerror = () => resolve(null);
    document.body.appendChild(script);
  });
}

function PlanCard({
  plan,
  interval,
  canManageBilling,
  checkoutAvailable,
  hasCurrentSubscription,
  hasPaidSubscription,
  cancellationScheduled,
  cancellationEffectiveDate,
  renewalAlreadyScheduled,
  renewalAuthorizationPending,
  scheduledPlanChangeActive,
  scheduledPlanTarget,
  scheduledPlanEffectiveAt,
  isTrialing,
  onCheckout,
  onPlanChange,
  currentPlanCode,
  currentInterval,
  onStartTrial,
  trialBusy,
  busy,
  selected,
  annualRequestPending,
  onRequestAnnualInvoice,
  isFiniteLegacyTerm,
}) {
  const price = plan.prices?.find((item) => item?.interval === interval);
  const exceedsOnlineCheckoutLimit = Boolean(price && !price.checkoutAvailable && price.amountMinor > 50_000_000);
  const checkoutAllowed = Boolean(price?.checkoutAvailable && checkoutAvailable && canManageBilling && (!hasCurrentSubscription || !hasPaidSubscription || isTrialing) && !plan.currentPaid);
  const isCurrentPlanInterval = plan.code === currentPlanCode && interval === currentInterval;
  const targetTierRank = CUSTOMER_PLAN_TIER_RANK[plan.code] ?? 0;
  const currentTierRank = CUSTOMER_PLAN_TIER_RANK[currentPlanCode] ?? 0;
  const isTierDowngrade = targetTierRank > 0 && currentTierRank > 0 && targetTierRank < currentTierRank;
  const isIntervalDowngrade = plan.code === currentPlanCode && currentInterval === "YEAR" && interval === "MONTH";
  const activePlanChangeBlocked = hasPaidSubscription && hasCurrentSubscription && !isTrialing && (isTierDowngrade || isIntervalDowngrade);
  const isScheduledTargetPlan = Boolean(scheduledPlanChangeActive && scheduledPlanTarget?.code === plan.code && scheduledPlanTarget?.interval === interval);
  const buyerPlanChangeAllowed = canManageBilling && hasPaidSubscription && hasCurrentSubscription && !isTrialing && !scheduledPlanChangeActive && !isCurrentPlanInterval && !activePlanChangeBlocked && !exceedsOnlineCheckoutLimit;
  const effectiveGstBasisPoints = price?.taxRateBasisPoints ?? null;

  return (
    <Card
      style={{
        height: "100%",
        borderRadius: 14,
        borderColor: plan.currentPaid ? BRAND : undefined,
        boxShadow: plan.currentPaid ? "0 4px 14px rgba(114, 46, 209, 0.12)" : undefined,
      }}
      title={
        <Flex justify="space-between" align="center" gap={8}>
          <Text strong style={{ fontSize: 16 }}>{plan.name}</Text>
          <Flex gap={4}>
            {selected ? <Tag color="blue">Selected</Tag> : null}
            {plan.currentPaid ? (
              <Tag color="purple">{plan.currentLabel}</Tag>
            ) : plan.current ? (
              <Tag>{plan.currentLabel || "Current organization plan"}</Tag>
            ) : null}
          </Flex>
        </Flex>
      }
    >
      <Space direction="vertical" size={14} style={{ width: "100%" }}>
        {plan.description ? (
          <Paragraph type="secondary" style={{ minHeight: 44, marginBottom: 0 }}>
            {plan.description}
          </Paragraph>
        ) : (
          <div style={{ minHeight: 44 }} />
        )}

        {price ? (
          <div>
            <Title level={3} style={{ margin: 0, color: BRAND }}>
              {effectiveGstBasisPoints
                ? formatMoney(splitGst(price.amountMinor, effectiveGstBasisPoints)?.base ?? price.amountMinor, price.currency)
                : formatMoney(price.amountMinor, price.currency)}
            </Title>
            <Flex align="center" gap={6} wrap="wrap" style={{ marginTop: 2 }}>
              <Text type="secondary">
                {plan.currentPaid && plan.currentInterval !== interval
                  ? `${interval === "MONTH" ? "Monthly" : "Annual"} option`
                  : `/${interval === "MONTH" ? "month" : "year"}`}
              </Text>
              {effectiveGstBasisPoints ? (
                <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>
                  + {effectiveGstBasisPoints / 100}% GST ({formatMoney(price.amountMinor, price.currency)} at checkout)
                </Tag>
              ) : (
                <Tag color="default" style={{ fontSize: 11, margin: 0 }}>
                  + applicable GST
                </Tag>
              )}
            </Flex>
            <Flex align="center" gap={6} wrap="wrap" style={{ marginTop: 6 }}>
              <Tag color="default" style={{ fontSize: 11, margin: 0 }}>
                {interval === "YEAR" ? "Renews yearly until cancelled" : "Renews monthly until cancelled"}
              </Tag>
              {interval === "YEAR" ? <Tag color="green" style={{ fontSize: 11, margin: 0 }}>5% annual discount</Tag> : null}
              <Tag color="default" style={{ fontSize: 11, margin: 0 }}>Fixed price</Tag>
            </Flex>
            {effectiveGstBasisPoints ? (
              <GstBreakdown
                amountMinor={price.amountMinor}
                currency={price.currency}
                rateBasisPoints={effectiveGstBasisPoints}
                style={{ marginTop: 8 }}
              />
            ) : null}
            {plan.currentPaid ? (
              <div style={{ marginTop: 8 }}>
                <Tag color="green">Active subscription</Tag>
                  {plan.currentRenewalDate ? (
                   <Text type="secondary">{cancellationScheduled || isFiniteLegacyTerm ? "Access through" : "Renews"} {formatDate(plan.currentRenewalDate)}</Text>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : (
          <div>
            <Title level={3} style={{ margin: 0 }}>Pricing unavailable</Title>
            <Text type="secondary">A price is not available right now.</Text>
          </div>
        )}

        <Descriptions size="small" column={1} style={{ marginTop: 4 }}>
          <Descriptions.Item label="Vendors">
            {formatCustomerPlanLimit(plan, "maxVendors")}
          </Descriptions.Item>
          <Descriptions.Item label="Organization Super Admins">
            {formatCustomerPlanLimit(plan, "maxSuperAdmins")}
          </Descriptions.Item>
          <Descriptions.Item label="Employees">
            {formatCustomerPlanLimit(plan, "maxEmployees")}
          </Descriptions.Item>
          <Descriptions.Item label="Published Buyer RFQs per month">
            {formatCustomerPlanLimit(plan, "monthlyBidLimit")}
          </Descriptions.Item>
        </Descriptions>

        <div aria-label={`${plan.name} included features`}>
          {CUSTOMER_PLAN_FEATURE_DEFS.map((feature) => {
            const enabled = getCustomerPlanPolicy(plan)
              ? isCustomerPlanFeatureIncluded(plan, feature.key)
              : plan.features?.[feature.key] === true;
            return (
              <Flex key={feature.key} align="center" gap={8} style={{ paddingBlock: 3 }}>
                {enabled ? (
                  <CheckCircleFilled style={{ color: "#389e0d" }} />
                ) : (
                  <span aria-hidden="true" style={{ width: 14, textAlign: "center", color: "#bbb" }}>—</span>
                )}
                <Text type={enabled ? undefined : "secondary"}>{feature.label}</Text>
              </Flex>
            );
          })}
        </div>

        {price ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            {plan.currentPaid && isCurrentPlanInterval ? (
              <>
                <Button block disabled style={{ borderColor: "#389e0d", color: "#389e0d", fontWeight: 600 }}>
                  Active subscription
                </Button>
                <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                   Current paid plan · {renewalAlreadyScheduled ? "Renewal scheduled" : cancellationScheduled ? "Access through" : "Renews"} {formatDate(plan.currentRenewalDate)}
                </Text>
              </>
            ) : null}
            {checkoutAllowed ? (
              <Button type="primary" block loading={busy} onClick={() => onCheckout(plan, price)}>
                {isTrialing
                  ? plan.code === "BASIC" && interval === "MONTH"
                    ? "Activate"
                    : plan.code === "BASIC" && interval === "YEAR"
                      ? "Switch to Annual"
                      : `Upgrade to ${plan.name}`
                  : plan.renewalAvailable ? `Renew ${plan.name}` : `Activate ${plan.name}`}
              </Button>
            ) : null}
            {!checkoutAllowed && buyerPlanChangeAllowed ? (
              isTrialing ? (
                <>
                  <Button block disabled>Checkout unavailable</Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    Checkout is currently unavailable. Resolve any pending order above or retry after billing becomes available.
                  </Text>
                </>
              ) : canManageBilling && onPlanChange ? (
                <>
                  <Button
                    type="primary"
                    ghost
                    block
                    onClick={() => onPlanChange(plan, price)}
                  >
                    {plan.code === currentPlanCode && interval !== currentInterval
                      ? `Switch to ${interval === "YEAR" ? "Annual" : "Monthly"}`
                      : `Upgrade to ${plan.name}`}
                  </Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    {plan.code === currentPlanCode && interval !== currentInterval
                      ? "Complete checkout now; annual billing starts at renewal"
                      : "Upgrade features & limits"}
                  </Text>
                </>
              ) : (
                <>
                  <Button block disabled>Plan change unavailable</Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    {cancellationScheduled
                      ? `Cancellation is scheduled for ${formatDate(cancellationEffectiveDate)}. Renew after the current period ends to continue service.`
                      : "Your plan changes take effect through Razorpay after you choose the effective date."}
                  </Text>
                </>
              )
            ) : null}
            {!checkoutAllowed && activePlanChangeBlocked ? (
              <>
                <Button block disabled>Downgrade unavailable</Button>
                <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                  Active paid subscriptions are upgrade-only. Cancel auto-renewal, keep your current access through the paid period, then choose a lower plan after the subscription ends.
                </Text>
              </>
            ) : null}
            {!checkoutAllowed && hasCurrentSubscription && !isTrialing && scheduledPlanChangeActive && !isCurrentPlanInterval && !activePlanChangeBlocked ? (
              <>
                <Button block disabled>
                  {isScheduledTargetPlan ? `Scheduled for ${formatDate(scheduledPlanEffectiveAt)}` : "Upgrade unavailable"}
                </Button>
                <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                  {isScheduledTargetPlan
                    ? `Upgrade to ${plan.name} (${interval === "YEAR" ? "Annual" : "Monthly"}) is scheduled. Cancel the scheduled change above to switch plans.`
                    : `An upgrade to ${scheduledPlanTarget?.name || scheduledPlanTarget?.code || "another plan"} (${scheduledPlanTarget?.interval === "YEAR" ? "Annual" : "Monthly"}) is already scheduled for ${formatDate(scheduledPlanEffectiveAt)}. Cancel it above to choose another plan.`}
                </Text>
              </>
            ) : null}
            {!checkoutAllowed && !plan.currentPaid && exceedsOnlineCheckoutLimit ? (
              annualRequestPending ? (
                <>
                  <Button block disabled>Request submitted</Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    Your annual invoice request is pending. Our billing team will reach out and activate your plan.
                  </Text>
                </>
              ) : (
                <>
                  <Button
                    type="primary"
                    block
                    disabled={!canManageBilling}
                    onClick={() => onRequestAnnualInvoice?.(plan, price)}
                  >
                    Request Annual Invoice
                  </Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    Exceeds Razorpay's ₹5,00,000 limit. Submit an annual invoice request to our billing team.
                  </Text>
                </>
              )
            ) : null}
            {!checkoutAllowed && !plan.currentPaid && !hasCurrentSubscription && !exceedsOnlineCheckoutLimit ? (
              <Button block disabled>Checkout unavailable</Button>
            ) : null}
          </Space>
        ) : (
          <Text type="secondary">Pricing is currently unavailable.</Text>
        )}

        {plan.trialAvailable && plan.trialDurationDays && canManageBilling && !hasCurrentSubscription ? (
          <Button block loading={trialBusy} disabled={trialBusy} onClick={() => onStartTrial(plan)}>
            Start {plan.trialDurationDays}-day free trial
          </Button>
        ) : null}
        {!canManageBilling ? (
          <Text type="secondary" style={{ fontSize: 12 }}>
            Billing changes are limited to organization administrators.
          </Text>
        ) : null}
      </Space>
    </Card>
  );
}

class BillingErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <Card style={{ borderRadius: 14, margin: 24 }}>
          <Alert
            type="error"
            showIcon
            message="Billing portal is temporarily unavailable"
            description="We were unable to load your billing configuration. Existing entitlements are unaffected."
          />
        </Card>
      );
    }
    return this.props.children;
  }
}

function BillingPortalInner() {
  const screens = useBreakpoint();
  const [searchParams] = useSearchParams();
  const requestedInterval = String(searchParams.get("interval") ?? "").toUpperCase();
  const requestedBillingInterval = requestedInterval === "MONTH" || requestedInterval === "YEAR"
    ? requestedInterval
    : null;
  const rawPlanCode = searchParams.get("planCode") || searchParams.get("plan");
  const selectedPlanCode = rawPlanCode && /^[A-Z0-9_-]{1,40}$/i.test(rawPlanCode.trim())
    ? rawPlanCode.trim().toUpperCase()
    : null;
  const notifier = useNotifier();
  const notify = typeof notifier === "function" ? notifier : (notifier?.notify || (() => {}));
  const { user, refreshProfile } = useBuyerAuth();
  const canManageBilling = user?.buyerPermission === "PROCUREMENT_ADMIN";

  const [cancellationError, setCancellationError] = useState(null);
  const [interval, setInterval] = useState(requestedBillingInterval ?? "MONTH");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [renewalModalOpen, setRenewalModalOpen] = useState(false);
  const [checkoutPreviewTarget, setCheckoutPreviewTarget] = useState(null);
  const [planChangeModal, setPlanChangeModal] = useState({ open: false, targetPlan: null, targetPrice: null });
  const [trialModal, setTrialModal] = useState({ open: false, plan: null, interval: "MONTH" });
  const plansSectionRef = useRef(null);
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState(null);
  const [dismissedSuccess, setDismissedSuccess] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    setInterval(requestedBillingInterval ?? "MONTH");
  }, [requestedBillingInterval]);

  const [paymentOffset, setPaymentOffset] = useState(0);
  const [invoiceOffset, setInvoiceOffset] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);

  const idempotencyRef = useRef({ fingerprint: null, key: null });
  const busyRef = useRef(false);

  const plansQuery = useGetBillingPlansQuery(undefined, { pollingInterval: 60_000 });
  const subscriptionQuery = useGetBillingSubscriptionQuery({ limit: 10, offset: historyOffset }, { skip: !canManageBilling, pollingInterval: 30_000 });
  const usageQuery = useGetBillingUsageQuery(undefined, { pollingInterval: 60_000 });
  const procurementSummaryQuery = useGetIravyaSubscriptionSummaryQuery(undefined, {
    skip: user?.billingEnforced && !user?.hasBillingAccess,
    pollingInterval: 60_000,
  });
  const paymentsQuery = useGetBillingPaymentsQuery({ limit: 10, offset: paymentOffset }, { skip: !canManageBilling });
  const invoicesQuery = useGetBillingInvoicesQuery({ limit: 10, offset: invoiceOffset }, { skip: !canManageBilling });
  const providerHistoryQuery = useGetRazorpayBillingHistoryQuery(undefined, { skip: !canManageBilling });
  const usageRequiresPaidAccess = usageQuery.isError && Number(usageQuery.error?.status) === 402;
  const featureRows = useMemo(() => CUSTOMER_PLAN_FEATURE_DEFS, []);

  const [createCheckout] = useCreateBillingCheckoutMutation();
  const [verifyCheckout] = useVerifyBillingCheckoutMutation();
  const [reconcileSubscription, { isLoading: reconciling }] = useReconcileBillingSubscriptionMutation();
  const [startTrial] = useStartBillingTrialMutation();
  const [requestCancellation, cancellationState] = useRequestBillingCancellationMutation();
  const [abandonCheckout] = useAbandonBillingCheckoutMutation();
  const [verifyReplacementPlanChange] = useVerifyBillingPlanChangeReplacementMutation();
  const [startSubscriptionRenewal, renewalState] = useStartBillingSubscriptionRenewalMutation();
  const [cancelSubscriptionRenewal, renewalCancelState] = useCancelBillingSubscriptionRenewalMutation();
  const cancellationPreviewQuery = useGetBillingCancellationPreviewQuery(undefined, {
    skip: !cancelModalOpen,
  });
  const [cancelScheduledPlanChange, cancellingScheduledPlanChange] = useCancelScheduledBillingPlanChangeMutation();
  const annualRequestsQuery = useGetAnnualPlanRequestsQuery(undefined, { skip: !canManageBilling });
  const [createAnnualPlanRequest, { isLoading: annualRequestSubmitting }] = useCreateAnnualPlanRequestMutation();
  const [annualRequestModal, setAnnualRequestModal] = useState({ open: false, plan: null, price: null, note: "" });
  const pendingAnnualPlanCodes = useMemo(
    () => new Set((annualRequestsQuery.data ?? []).filter((r) => r.status === "PENDING").map((r) => r.planCode)),
    [annualRequestsQuery.data],
  );

  const subscription = subscriptionQuery.data?.subscription ?? null;
  const scheduledPlanChangeQuery = useGetScheduledBillingPlanChangeQuery(undefined, { skip: !subscription?.paidAccessActive, pollingInterval: 30_000 });
  const scheduledReplacementKind = scheduledPlanChangeQuery.data?.replacementKind ?? null;
  const renewalAuthorizationPending = scheduledReplacementKind === "RENEWAL" && scheduledPlanChangeQuery.data?.replacementAuthorizationPending === true;
  const renewalAlreadyScheduled = scheduledReplacementKind === "RENEWAL" && scheduledPlanChangeQuery.data?.hasScheduledChanges === true;
  const scheduledPlanChangeActive = Boolean(
    scheduledReplacementKind === "PLAN_CHANGE" &&
    (scheduledPlanChangeQuery.data?.hasScheduledChanges || scheduledPlanChangeQuery.data?.replacementAuthorizationPending),
  );
  const scheduledPlanTarget = scheduledPlanChangeActive ? scheduledPlanChangeQuery.data?.target ?? null : null;
  const scheduledPlanEffectiveAt = scheduledPlanChangeActive ? scheduledPlanChangeQuery.data?.changeScheduledAt ?? null : null;
  const organizationPlan = subscriptionQuery.data?.organizationPlan ?? null;
  const assignedPlanPrice = organizationPlan?.assignedPlanPrice ?? null;
  const assignmentError = organizationPlan?.assignmentError ?? null;
  const platformAccessUntil = organizationPlan?.platformAccessUntil ?? null;
  const platformAccessActive = Boolean(platformAccessUntil && new Date(platformAccessUntil).getTime() > Date.now());
  const provisionedPaidTrial = Boolean(platformAccessActive && assignedPlanPrice?.amountMinor > 0 &&
    !subscription?.paidAccessActive && !subscription?.trialCatalogEntryId);
  const platformManagedPlan = Boolean(platformAccessUntil && !assignedPlanPrice?.amountMinor && !assignmentError && !subscription?.trialCatalogEntryId &&
    !["TRIALING", "EXPIRED"].includes(subscription?.status) && !subscription?.trialActive && !subscription?.paidAccessActive);
  const procurementSubscription = procurementSummaryQuery.data?.subscription ?? null;
  const pendingCheckout = subscriptionQuery.data?.pendingCheckout ?? null;
  const pending = subscription?.status === "PENDING_AUTHORIZATION";
  const cancellingPending = pending || Boolean(pendingCheckout);
  const paidPeriodActive = hasActivePaidPeriod(subscription);
  const currentPeriodEnded = Boolean(subscription?.currentPeriodEnd &&
    new Date(subscription.currentPeriodEnd).getTime() <= Date.now());
  const periodEndCancellationExpired = Boolean(subscription?.cancelAtPeriodEnd && currentPeriodEnded);
  const effectiveSubscriptionExpired = Boolean(subscription?.status === "EXPIRED" ||
    subscription?.paidAccessStatus === "SUBSCRIPTION_EXPIRED" ||
    (currentPeriodEnded && !paidPeriodActive && !subscription?.trialActive));
  // FIX: Define trial status for checkout and plan-change handlers
  const isTrialing = subscription?.trialActive === true;
  const activeSubscriptionExists = Boolean(subscription && CURRENT_STATUSES.has(subscription.status) &&
    !currentPeriodEnded && (subscription.status !== "TRIALING" || isTrialing));
  const assignedPaidAwaitingAuthorization = Boolean(
    (assignedPlanPrice?.amountMinor > 0 || assignmentError) && !subscription &&
    user?.billingEnforced && !user?.hasBillingAccess,
  );
  const displayedInterval = assignedPaidAwaitingAuthorization && assignedPlanPrice?.interval
    ? assignedPlanPrice.interval : interval;

  const plans = plansQuery.data?.plans ?? [];
  const currentPlanCode = (activeSubscriptionExists ? subscription?.planCode : null) ?? organizationPlan?.code ?? "BASIC";
  const currentPlanIsEntitled = Boolean(subscription?.entitlementActive);
  const currentPlanIsPaid = paidPeriodActive;
  const activeBasicTrial = subscription?.status === "TRIALING" && subscription?.trialActive === true;
  const trialEndMs = subscription?.trialEndsAt ? new Date(subscription.trialEndsAt).getTime() : null;
  const trialEnded = trialEndMs != null && Number.isFinite(trialEndMs) && trialEndMs <= Date.now();
  const expiredBasicTrial = (subscription?.status === "EXPIRED" ||
    (subscription?.status === "TRIALING" && subscription?.trialActive === false && trialEnded)) &&
    subscription?.planCode === "BASIC" && Boolean(subscription?.trialCatalogEntryId);
  const billingAccessLocked = Boolean(user?.billingEnforced && !user?.hasBillingAccess);
  const basicTrialHistory = activeBasicTrial || expiredBasicTrial;
  const currentPlanInterval = (activeSubscriptionExists ? subscription?.interval : null) ?? assignedPlanPrice?.interval ?? organizationPlan?.approvedPrice?.interval ?? null;
  const paidPlanCode = currentPlanIsPaid ? currentPlanCode : null;
  const providerCycleProgressAvailable = Number.isSafeInteger(subscription?.providerPaidCount) &&
    Number.isSafeInteger(subscription?.providerTotalCount) &&
    subscription.providerTotalCount >= subscription.providerPaidCount &&
    Boolean(subscription?.providerSnapshotVerifiedAt);
  const paidEntitlementPlan = plans.find((plan) => plan.code === paidPlanCode) ?? null;
  const isFiniteLegacyTerm = Number.isSafeInteger(subscription?.providerTotalCount) &&
    ((subscription?.interval === "YEAR" && subscription.providerTotalCount <= 1) ||
     (subscription?.interval === "MONTH" && subscription.providerTotalCount <= 12));
  const isSingleCycleCompleted = Boolean(
    subscription?.paidAccessActive && (
      subscription?.providerStatus?.toLowerCase() === "completed" ||
      (subscription?.interval === "YEAR" && subscription?.providerTotalCount === 1)
    )
  );

  const latestPayment = paymentsQuery.data?.items?.[0] ?? null;
  const confirmedPayment = paymentsQuery.data?.items?.find((payment) =>
    payment.status === "SUCCEEDED" && payment.subscriptionId === subscription?.id && payment.providerReference &&
    payment.amountMinor === subscription?.amountMinor && payment.currency === subscription?.currency &&
    payment.planCode === subscription?.planCode && payment.interval === subscription?.interval &&
    (!payment.providerCreatedAt || !subscription?.currentPeriodStart ||
      new Date(payment.providerCreatedAt).getTime() >= new Date(subscription.currentPeriodStart).getTime() - 300_000) &&
    (!payment.providerCreatedAt || !subscription?.currentPeriodEnd ||
      new Date(payment.providerCreatedAt).getTime() <= new Date(subscription.currentPeriodEnd).getTime() + 300_000)
  ) ?? paymentsQuery.data?.items?.find((payment) =>
    payment.status === "SUCCEEDED" && payment.subscriptionId === subscription?.id
  ) ?? null;
  const pendingCheckoutPayment = paymentsQuery.data?.items?.find((payment) =>
    payment.status === "PENDING" && payment.subscriptionId === subscription?.id && payment.providerReference
  ) ?? null;
  const confirmedInvoice = invoicesQuery.data?.items?.find((invoice) =>
    invoice.documentAvailable === true && invoice.id && (
      (confirmedPayment && invoice.paymentId === confirmedPayment.id) ||
      (subscription && invoice.subscriptionId === subscription.id)
    )
  ) ?? null;
  const confirmedPlanLabel = subscription
    ? `${subscription.planName || subscription.planCode} ${subscription.interval === "YEAR" ? "Annual" : "Monthly"}`
    : "Subscription";
  const confirmedAmountLabel = confirmedPayment
    ? formatMoney(confirmedPayment.amountMinor, confirmedPayment.currency).replace(/\.00$/, "")
    : "—";
  const showPaymentSuccessCard = !dismissedSuccess && Boolean(
    subscription?.status === "ACTIVE" && currentPlanIsPaid && confirmedPayment
  );
  const pendingPaymentId = verificationStatus?.paymentId || pendingCheckoutPayment?.providerReference;
  const showVerificationPending = verificationStatus?.phase === "verifying" || verificationStatus?.phase === "timeout" ||
    Boolean(pendingCheckoutPayment && !confirmedPayment);
  const customerPlans = visibleCustomerPlans(plans, { currentPlanCode, activePaidPeriod: paidPeriodActive })
    .filter((plan) => !assignedPaidAwaitingAuthorization ||
      String(plan.code).toUpperCase() === String(currentPlanCode).toUpperCase())
    .map((plan) => {
      const isCurrent = plan.code === currentPlanCode;
      const exactAssignedPrice = assignedPaidAwaitingAuthorization && isCurrent &&
        assignedPlanPrice?.available && assignedPlanPrice?.amountMinor > 0 &&
        assignedPlanPrice?.interval && assignedPlanPrice?.razorpayPlanId
        ? {
            ...plan.prices?.find((price) => price.interval === assignedPlanPrice.interval &&
              price.amountMinor === assignedPlanPrice.amountMinor &&
              price.razorpayPlanId === assignedPlanPrice.razorpayPlanId),
            interval: assignedPlanPrice.interval,
            currency: assignedPlanPrice.currency,
            amountMinor: assignedPlanPrice.amountMinor,
            razorpayPlanId: assignedPlanPrice.razorpayPlanId,
            checkoutAvailable: true,
          }
        : null;
      return {
        ...plan,
        ...(assignedPaidAwaitingAuthorization && { prices: exactAssignedPrice ? [exactAssignedPrice] : [] }),
        trialAvailable: !subscription && !platformAccessUntil && !assignedPaidAwaitingAuthorization && plan.trialAvailable,
        current: isCurrent && (currentPlanIsPaid || currentPlanIsEntitled || platformAccessActive),
        currentPaid: isCurrent && currentPlanIsPaid,
        renewalAvailable: isCurrent && ["EXPIRED", "CANCELED"].includes(subscription?.status) &&
          Boolean(subscription?.providerSubscriptionId) && !subscription?.trialCatalogEntryId,
        currentLabel: currentPlanIsPaid
          ? currentPlanInterval && currentPlanInterval !== interval
            ? `Current paid plan · ${currentPlanInterval === "MONTH" ? "Monthly" : "Annual"}`
            : "Current paid subscription"
          : currentPlanIsEntitled
          ? "Current subscription"
          : "Current organization plan",
        currentRenewalDate: isCurrent && currentPlanIsPaid ? subscription?.currentPeriodEnd : null,
        currentInterval: currentPlanInterval,
        capabilities: plansQuery.data?.capabilities,
      };
    });

  const selectedPlan = customerPlans.find((plan) => plan.code === selectedPlanCode);
  const currentPlanLimits = usageQuery.data?.plan?.limits ?? paidEntitlementPlan?.limits ??
    plans.find((plan) => plan.code === currentPlanCode)?.limits ?? null;
  const activeUsageWarnings = currentPlanIsEntitled
    ? activePlanUsageWarnings(usageQuery.data?.usage, currentPlanLimits)
    : [];
  const checkoutUsageWarnings = targetPlanUsageWarnings(
    usageQuery.data?.usage,
    checkoutPreviewTarget?.plan?.limits,
  );

  async function downloadInvoice(invoice) {
    try {
      const response = await https.get(`/billing/invoices/${encodeURIComponent(invoice.id)}/download`, { responseType: "blob" });
      const BlobCtor = typeof window !== "undefined" && window.Blob ? window.Blob : globalThis.Blob;
      const blob = new BlobCtor([response.data], { type: response.headers["content-type"] ?? "application/pdf" });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `invoice-${invoice.invoiceNumber || invoice.id}.pdf`;
      anchor.click();
      window.URL.revokeObjectURL(url);
    } catch {
      notify("warning", { message: "The issued invoice document is not currently available. Retry later or contact support." });
    }
  }

  function handleOpenPlanChange(plan, price) {
    // Trials and complimentary/platform-assigned plans have access but no paid
    // Razorpay subscription to mutate. Route them through normal checkout.
    if (!currentPlanIsPaid) {
      reviewCheckout(plan, price);
      return;
    }
    setPlanChangeModal({ open: true, targetPlan: plan, targetPrice: price });
  }

  async function handleOpenTrial(plan) {
    if (trialLoading) return;
    try {
      setTrialLoading(true);
      const idempotencyKey = `trial-enroll-${plan.code}-${Date.now()}`;
      await startTrial({
        planCode: plan.code,
        interval,
        idempotencyKey,
      }).unwrap();
      const [subscriptionRefresh] = await Promise.all([
        subscriptionQuery.refetch(),
        plansQuery.refetch(),
      ]);
      if (subscriptionRefresh.data?.subscription?.trialActive !== true) {
        throw new Error("The trial has not been confirmed yet. Refresh Billing to check its status.");
      }
      const profileRefresh = await refreshProfile();
      if (profileRefresh.data?.hasBillingAccess !== true) {
        throw new Error("Your trial started, but workspace access is still updating. Refresh Billing to check its status.");
      }
      notify("success", {
        message: "Free Trial Activated!",
        description: `Your ${plan.trialDurationDays || 30}-day free trial for ${plan.name} has been activated. Enjoy exploring BID MI!`,
      });
      navigate("/buyer/home");
    } catch (err) {
      notify("error", {
        message: "Trial Enrollment Error",
        description: err?.data?.messages?.[0] || err?.data?.message || err?.message || "Failed to start free trial.",
      });
    } finally {
      setTrialLoading(false);
    }
  }

  async function handleManualReconcile() {
    const paymentId = pendingPaymentId;
    if (!paymentId || !subscription?.providerSubscriptionId) {
      notify("info", { message: "Verification needs a payment reference", description: "Return to the checkout confirmation or contact support with the payment reference." });
      return;
    }
    try {
      const result = await reconcileSubscription(
        { providerSubscriptionId: subscription.providerSubscriptionId, razorpayPaymentId: paymentId }
      ).unwrap();
      notify("success", {
        message: "Subscription Synchronized",
        description: result?.activated || result?.status === "ACTIVE"
          ? "Subscription is active and up to date!"
          : result?.message || "Provider synchronization complete.",
      });
      await Promise.all([
        subscriptionQuery.refetch(),
        paymentsQuery.refetch(),
        invoicesQuery.refetch(),
        plansQuery.refetch(),
      ]);
    } catch (err) {
      notify("error", {
        message: "Synchronization Failed",
        description: err?.data?.messages?.[0] || err?.data?.message || "Could not synchronize with billing provider.",
      });
    }
  }

  async function launchRazorpayModal({ keyId, razorpaySubscriptionId, planName, amountMinor, currency, interval: subInterval }) {
    if (!razorpaySubscriptionId || !keyId) {
      notify("error", { message: "Secure billing configuration is unavailable. Please contact support before continuing." });
      return;
    }

    const RazorpayCtor = await loadRazorpayCheckout();
    if (!RazorpayCtor) {
      notify("error", { message: "Unable to load the secure Razorpay checkout script. Please check your network connection." });
      return;
    }

    await new Promise((resolve, reject) => {
      try {
        let authorizationReturned = false;
        const rzp = new RazorpayCtor({
          key: keyId,
          subscription_id: razorpaySubscriptionId,
          name: "BID MI",
          description: `${planName || "BID MI"} Subscription`,
          handler: async (paymentResponse) => {
            // Razorpay closes its modal after success too. Do not abandon a
            // mandate once the success callback has begun verification.
            authorizationReturned = true;
            const paymentId = paymentResponse.razorpay_payment_id;
            const providerSubscriptionId = paymentResponse.razorpay_subscription_id;
            const targetPlanName = planName || subscription?.planName || subscription?.planCode;
            const targetAmountMinor = amountMinor ?? subscription?.amountMinor;
            const targetCurrency = currency || subscription?.currency || "INR";
            if (!paymentId || !providerSubscriptionId || !targetPlanName || !Number.isSafeInteger(targetAmountMinor) || !targetCurrency) {
              setVerificationStatus({ phase: "timeout", attempt: 0, maxAttempts: 10 });
              notify("warning", { message: "Payment verification is processing", description: "We could not match this checkout to the current subscription yet. Retry status from Billing." });
              resolve(paymentResponse);
              return;
            }

            try {
              setVerificationStatus({
                phase: "verifying",
                planName: targetPlanName,
                amountMinor: targetAmountMinor,
                currency: targetCurrency,
                paymentId,
                providerSubscriptionId,
                attempt: 1,
                maxAttempts: 10,
              });

              // 1. Submit transaction-specific verification.
              let activated = false;
              try {
                const verified = await verifyCheckout({
                  razorpay_payment_id: paymentId,
                  razorpay_subscription_id: providerSubscriptionId,
                  razorpay_signature: paymentResponse.razorpay_signature,
                }).unwrap();
                if (verified?.paymentStatus === "SUCCEEDED" && verified?.status === "ACTIVE") activated = true;
              } catch (vCheckErr) {
                console.warn("verifyCheckout is still processing:", vCheckErr);
              }

              // 2. Start bounded polling loop for local activation
              const MAX_ATTEMPTS = 10;
              for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
                setVerificationStatus((prev) => (prev ? { ...prev, attempt } : null));
                await new Promise((r) => setTimeout(r, 1200));

                const subRes = await subscriptionQuery.refetch();
                const curSub = subRes.data?.subscription;
                if (curSub?.status === "ACTIVE" && curSub?.paidAccessActive &&
                    curSub?.providerSubscriptionId === providerSubscriptionId) {
                  activated = true;
                  break;
                }

                // If still not active after 2 attempts, trigger customer reconciliation
                if (attempt === 2 || attempt === 4) {
                  try {
                    await reconcileSubscription({ providerSubscriptionId, razorpayPaymentId: paymentId }).unwrap();
                    const recRes = await subscriptionQuery.refetch();
                    if (recRes.data?.subscription?.status === "ACTIVE" && recRes.data?.subscription?.paidAccessActive &&
                        recRes.data?.subscription?.providerSubscriptionId === providerSubscriptionId) {
                      activated = true;
                      break;
                    }
                  } catch {
                    // Ignore background reconcile error and continue polling
                  }
                }
              }

              const [subscriptionRefresh, paymentRefresh] = await Promise.all([
                subscriptionQuery.refetch(),
                paymentsQuery.refetch(),
                invoicesQuery.refetch(),
                plansQuery.refetch(),
              ]);

              const finalSub = subscriptionRefresh.data?.subscription;
              const refreshedPayments = paymentRefresh.data?.items ?? [];
              const matchingPayment = refreshedPayments.find((item) => item.providerReference === paymentId &&
                item.status === "SUCCEEDED" && item.subscriptionId === finalSub?.id);
              const isConfirmed = activated && finalSub?.status === "ACTIVE" && finalSub?.paidAccessActive &&
                finalSub?.providerSubscriptionId === providerSubscriptionId && Boolean(matchingPayment);

              if (isConfirmed) {
                await refreshProfile().catch(() => undefined);
                setVerificationStatus({
                  phase: "success",
                  planName: targetPlanName,
                  amountMinor: targetAmountMinor,
                  currency: targetCurrency,
                  paymentId,
                  providerSubscriptionId,
                  attempt: 10,
                  maxAttempts: 10,
                });
                notify("success", {
                  message: "Payment Successful",
                  description: `${formatMoney(targetAmountMinor, targetCurrency).replace(/\.00$/, "")} received successfully. Your ${targetPlanName} subscription is active until ${formatLongDate(finalSub?.currentPeriodEnd)}.`,
                });
              } else {
                setVerificationStatus({
                  phase: "timeout",
                  planName: targetPlanName,
                  amountMinor: targetAmountMinor,
                  currency: targetCurrency,
                  paymentId,
                  providerSubscriptionId,
                  attempt: 10,
                  maxAttempts: 10,
                });
                notify("warning", {
                  message: "Payment Received — Processing Activation",
                  description: "Payment was captured, but provider synchronization is still processing. Click 'Sync Status' to refresh.",
                });
              }
              resolve(paymentResponse);
            } catch (vErr) {
              console.error("Payment verification processing error:", vErr);
              // Provider already captured payment; do not notify failure!
              setVerificationStatus({
                phase: "timeout",
                planName: targetPlanName,
                amountMinor: targetAmountMinor,
                currency: targetCurrency,
                paymentId,
                providerSubscriptionId,
                attempt: 10,
                maxAttempts: 10,
              });
              notify("warning", {
                message: "Payment Captured — Finalizing Activation",
                description: "Provider captured payment. Synchronizing status...",
              });
              resolve(paymentResponse);
            }
          },
          modal: {
            ondismiss: () => {
              if (authorizationReturned) {
                resolve(null);
                return;
              }
              void (async () => {
                try {
                  if (!globalThis.crypto?.randomUUID) throw new Error("Secure checkout cancellation is unavailable in this browser.");
                  await abandonCheckout({
                    razorpaySubscriptionId,
                    idempotencyKey: `dismissed-checkout-${razorpaySubscriptionId}-${globalThis.crypto.randomUUID()}`,
                  }).unwrap();
                  await Promise.all([subscriptionQuery.refetch(), plansQuery.refetch()]);
                  // A dismissed authorization belongs to a closed provider subscription.
                  // Do not replay its idempotency key when the buyer starts again.
                  idempotencyRef.current = { fingerprint: null, key: null };
                  notify("info", {
                    message: "Checkout closed",
                    description: "No payment was confirmed. The pending authorization was cleared and your current trial or plan remains active.",
                  });
                } catch (error) {
                  const latest = await subscriptionQuery.refetch();
                  const refreshedSubscription = latest?.data?.subscription;
                  const authorizationMayHaveCompleted =
                    refreshedSubscription?.providerSubscriptionId === razorpaySubscriptionId &&
                    ["ACTIVE", "PENDING_AUTHORIZATION", "PAST_DUE"].includes(refreshedSubscription?.status);
                  notify(authorizationMayHaveCompleted ? "info" : "warning", {
                    message: authorizationMayHaveCompleted ? "Checking Razorpay authorization" : "Checkout status needs a refresh",
                    description: authorizationMayHaveCompleted
                      ? "Razorpay may have completed authorization as the window closed. Billing has refreshed; check payment status before retrying."
                      : error?.data?.messages?.[0] || error?.data?.message || "Razorpay may have completed authorization as the window closed. Check payment status before retrying; your current access is unchanged.",
                  });
                } finally {
                  resolve(null);
                }
              })();
            },
          },
        });
        rzp.open();
      } catch (openErr) {
        reject(openErr);
      }
    });
  }

  async function authorizeReplacementPlanChange(checkout) {
    const RazorpayCtor = await loadRazorpayCheckout();
    if (!RazorpayCtor) throw new Error("Unable to load the Razorpay Checkout script. Check your connection and retry.");
    return new Promise((resolve, reject) => {
      let authorizationReturned = false;
      try {
        const razorpay = new RazorpayCtor({
          key: checkout.keyId,
          subscription_id: checkout.subscriptionId,
          name: "BID MI",
          description: `${checkout.planName} subscription starts at renewal`,
          handler: async (payment) => {
            authorizationReturned = true;
            try {
              const result = await verifyReplacementPlanChange({
                razorpay_payment_id: payment.razorpay_payment_id,
                razorpay_subscription_id: payment.razorpay_subscription_id,
                razorpay_signature: payment.razorpay_signature,
              }).unwrap();
              await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch(), plansQuery.refetch()]);
              notify("success", { message: checkout.kind === "RENEWAL" ? "Subscription renewal authorized" : "Plan change scheduled", description: `${checkout.planName} will start at renewal on ${formatDate(result.effectiveAt)}. Your current plan remains active until then.` });
              resolve(result);
            } catch (error) {
              reject(new Error(error?.data?.message || error?.message || "Razorpay could not verify the replacement subscription."));
            }
          },
          modal: { ondismiss: () => {
            if (authorizationReturned) return;
            void (async () => {
              try {
                if (!globalThis.crypto?.randomUUID) throw new Error("Secure checkout cancellation is unavailable in this browser.");
                if (checkout.kind === "RENEWAL") {
                  await cancelSubscriptionRenewal({ idempotencyKey: `dismissed-renewal-${checkout.subscriptionId}-${globalThis.crypto.randomUUID()}` }).unwrap();
                } else {
                  await cancelScheduledPlanChange({ idempotencyKey: `dismissed-plan-change-${checkout.subscriptionId}-${globalThis.crypto.randomUUID()}` }).unwrap();
                }
                await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch(), plansQuery.refetch()]);
                resolve({ dismissed: true });
              } catch (error) {
                await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch()]);
                reject(new Error(error?.data?.message || error?.message || "Razorpay did not confirm checkout cancellation. Refresh Billing before retrying."));
              }
            })();
          } },
          theme: { color: BRAND },
        });
        razorpay.on("payment.failed", (event) => reject(new Error(event?.error?.description || "Razorpay could not authorize this subscription.")));
        razorpay.open();
      } catch (error) { reject(error); }
    });
  }

  async function handleRenewSubscription() {
    if (!globalThis.crypto?.randomUUID) {
      notify("error", { message: "Secure renewal is unavailable in this browser." });
      return;
    }
    try {
      const checkout = await startSubscriptionRenewal({ idempotencyKey: `renew-${subscription?.id || "org"}-${globalThis.crypto.randomUUID()}` }).unwrap();
      setRenewalModalOpen(false);
      if (checkout.completed) {
        await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch()]);
        notify("success", { message: "Renewal already authorized", description: `${checkout.planName} remains scheduled for ${formatDate(checkout.effectiveAt)}.` });
        return;
      }
      await new Promise((resolve) => globalThis.setTimeout(resolve, 180));
      const authorizationResult = await authorizeReplacementPlanChange(checkout);
      if (authorizationResult?.dismissed) {
        setRenewalModalOpen(false);
        return;
      }
      setRenewalModalOpen(false);
      await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch(), plansQuery.refetch()]);
    } catch (error) {
      notify("error", { message: "Could not renew subscription", description: error?.data?.message || error?.message || "Razorpay could not confirm the renewal authorization." });
    }
  }

  async function handleCancelScheduledRenewal() {
    if (!globalThis.crypto?.randomUUID) {
      notify("error", { message: "Secure renewal management is unavailable in this browser." });
      return;
    }
    try {
      const result = await cancelSubscriptionRenewal({ idempotencyKey: `cancel-renewal-${subscription?.id || "org"}-${globalThis.crypto.randomUUID()}` }).unwrap();
      await Promise.all([subscriptionQuery.refetch(), scheduledPlanChangeQuery.refetch(), plansQuery.refetch()]);
      notify("success", {
        message: "Scheduled renewal cancelled",
        description: result?.alreadyCanceled
          ? "No future renewal mandate is active. Your current paid access remains through the cancellation date."
          : `Razorpay confirmed that the next renewal will not start on ${formatDate(result?.effectiveAt)}. Your current paid access remains unchanged through ${formatDate(subscription?.currentPeriodEnd)}.`,
      });
    } catch (error) {
      notify("error", { message: "Could not cancel scheduled renewal", description: error?.data?.message || "Razorpay could not confirm cancellation. Refresh Billing before retrying." });
    }
  }

  async function resumePendingCheckout() {
    const checkout = pendingCheckout ?? subscription;
    if (busyRef.current || !canManageBilling || !checkout?.providerSubscriptionId) return;
    busyRef.current = true;
    setCheckoutLoading(true);
    try {
      const keyId = subscriptionQuery.data?.keyId || plansQuery.data?.keyId;
      await launchRazorpayModal({
        keyId,
        razorpaySubscriptionId: checkout.providerSubscriptionId,
        planName: checkout.planName || checkout.planCode,
        amountMinor: checkout.amountMinor,
        currency: checkout.currency,
        interval: checkout.interval,
      });
    } catch (err) {
      notify("error", { message: err?.data?.messages?.[0] || err?.data?.message || "Checkout could not be completed. Check subscription status before trying again." });
      await subscriptionQuery.refetch();
    } finally {
      busyRef.current = false;
      setCheckoutLoading(false);
    }
  }

  async function openCheckout(plan, price) {
    if (busyRef.current || pendingCheckout || !canManageBilling || plansQuery.data?.capabilities?.checkout !== true || !price?.checkoutAvailable || (activeSubscriptionExists && subscription?.status !== "TRIALING")) return;
    busyRef.current = true;
    setCheckoutLoading(true);
    const fingerprint = `${plan.code}:${price?.interval}`;
    if (idempotencyRef.current.fingerprint !== fingerprint || !idempotencyRef.current.key) {
      if (!globalThis.crypto?.randomUUID) {
        notify("error", { message: "Secure checkout is unavailable in this browser" });
        busyRef.current = false;
        setCheckoutLoading(false);
        return;
      }
      idempotencyRef.current = { fingerprint, key: globalThis.crypto.randomUUID() };
    }
    const idempotencyKey = idempotencyRef.current.key;

    try {
      const response = await createCheckout({
        planCode: plan.code,
        interval: price.interval,
        idempotencyKey,
      }).unwrap();

      const razorpaySubscriptionId =
        response?.subscriptionId ||
        response?.subscription?.razorpaySubscriptionId ||
        response?.razorpaySubscriptionId;
      const keyId = response?.keyId || subscriptionQuery.data?.keyId || plansQuery.data?.keyId;

      await launchRazorpayModal({
        keyId,
        razorpaySubscriptionId,
        planName: plan.name,
        amountMinor: price.amountMinor,
        currency: price.currency,
        interval: price.interval,
      });
    } catch (err) {
      notify("error", { message: err?.data?.messages?.[0] || err?.data?.message || "Checkout could not be completed. Check subscription status before trying again." });
      await subscriptionQuery.refetch();
    } finally {
      busyRef.current = false;
      setCheckoutLoading(false);
    }
  }

  function reviewCheckout(plan, price) {
    if (pendingCheckout || !canManageBilling || plansQuery.data?.capabilities?.checkout !== true || (activeSubscriptionExists && !isTrialing) || !price?.checkoutAvailable || !plansQuery.data?.checkoutAvailable) {
      notify("warning", { message: pendingCheckout ? "Resolve the pending checkout before choosing another plan." : "Checkout is currently unavailable. Refresh billing and try again." });
      return;
    }
    setCheckoutPreviewTarget({ plan, price });
  }

  // Deduplicate and format subscription history for visual timeline
  const formattedTimeline = useMemo(() => {
    const rawItems = subscriptionQuery.data?.history?.items ?? [];
    const events = [];

    rawItems.forEach((item) => {
      let title = "Subscription event";
      let desc = item.reason || "";
      let dotColor = "blue";

      if (!item.fromStatus && item.toStatus === "PENDING_AUTHORIZATION") {
        title = "Subscription created";
        desc = "Subscription order initiated & awaiting payment authorization";
        dotColor = "gold";
      } else if (item.fromStatus === "PENDING_AUTHORIZATION" && item.toStatus === "ACTIVE") {
        title = "Payment verified & subscription active";
        desc = item.reason || "Authoritative Razorpay state active. Paid entitlements unlocked.";
        dotColor = "green";
      } else if (item.fromStatus === "ACTIVE" && item.toStatus === "ACTIVE") {
        title = "Billing period renewal";
        desc = item.reason || "Provider billing cycle validated";
        dotColor = "green";
      } else if (item.toStatus === "SCHEDULED_CANCELLATION") {
        title = "Cancellation scheduled";
        desc = "Cancellation effective at the end of the billing period";
        dotColor = "gray";
      } else if (item.toStatus === "PAST_DUE" || item.toStatus === "FAILED") {
        title = "Payment issue recorded";
        desc = item.reason || "Provider payment was unsuccessful";
        dotColor = "red";
      }

      events.push({
        id: item.id,
        title,
        desc,
        dotColor,
        date: formatDate(item.occurredAt),
        dateTime: formatDateTime(item.occurredAt),
        source: item.source,
      });
    });

    // Add upcoming event if active
    if (subscription?.paidAccessActive && subscription?.status === "ACTIVE" && !subscription?.cancelAtPeriodEnd) {
      events.unshift({
        id: "upcoming-renewal",
        title: "Next scheduled billing event",
        desc: `Scheduled renewal charge for cycle 2 of 12 (${formatDate(subscription.currentPeriodEnd)})`,
        dotColor: "blue",
        date: formatDate(subscription.currentPeriodEnd),
        dateTime: "Scheduled",
        source: "PROVIDER_SCHEDULE",
      });
    }

    return events;
  }, [subscriptionQuery.data?.history?.items, subscription]);

  const invoiceHistoryRows = useMemo(() => invoicesQuery.data?.items ?? [], [invoicesQuery.data?.items]);
  const paidRazorpayInvoices = useMemo(() => (providerHistoryQuery.data?.invoices ?? []).filter((invoice) =>
    String(invoice?.status ?? "").toLowerCase() === "paid" &&
    Boolean(invoice?.paymentId) && Number(invoice?.amountPaidMinor ?? 0) > 0,
  ), [providerHistoryQuery.data?.invoices]);

  const paymentColumns = [
    {
      title: "Date",
      dataIndex: "createdAt",
      key: "createdAt",
      width: 150,
      render: formatDateTime,
    },
    {
      title: "Plan",
      key: "plan",
      width: 165,
      render: (_, row) => {
        const rowInterval = row.interval || subscription?.interval;
        const isUpgradeDifferential =
          row.providerPayload?.executionClass === "RAZORPAY_ADAPTER_MOCK" ||
          row.providerPayload?.collectionKind === "upgrade_differential" ||
          row.amountMinor === 9996;
        if (isUpgradeDifferential) {
          return <Tag color="blue">Basic → Business Upgrade (Differential)</Tag>;
        }
        return (
          <Tag color="purple">
            {row.planName || "Business"} ({rowInterval === "YEAR" ? "Annual" : "Monthly"})
          </Tag>
        );
      },
    },
    {
      title: "Amount",
      dataIndex: "amountMinor",
      key: "amountMinor",
      width: 125,
      render: (_, row) => <Text strong>{formatMoney(row.amountMinor, row.currency)}</Text>,
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      width: 145,
      render: (status) => (
        <Tag color={statusColor(status)}>{customerStatus(status)}</Tag>
      ),
    },
    {
      title: "Provider reference",
      dataIndex: "providerReference",
      key: "providerReference",
      width: 185,
      render: (value) => (value ? <Text code>{value}</Text> : "Not supplied"),
    },
    {
      title: "Documents & Status",
      key: "documentsStatus",
      width: 245,
      render: (_, row) => (
        <Space direction="vertical" size={4}>
          <Space size={4} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>BID MI:</Text>
            {row.invoiceDocumentAvailable && row.invoiceNumber ? (
              <Tag color="green" style={{ margin: 0 }}>{row.invoiceNumber}</Tag>
            ) : row.status === "SUCCEEDED" ? (
              <Tag color={invoiceStatusPresentation(row).color} style={{ margin: 0 }}>{invoiceStatusPresentation(row).label}</Tag>
            ) : (
              <Tag style={{ margin: 0 }}>Unavailable</Tag>
            )}
          </Space>
        </Space>
      ),
    },
    {
      title: "Actions",
      key: "action",
      width: 270,
      render: (_, row) => (
        <Space size={6} wrap>
          {row.invoiceDocumentAvailable && row.invoiceId ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<DownloadOutlined />}
              onClick={() => downloadInvoice({ id: row.invoiceId, invoiceNumber: row.invoiceNumber })}
            >
              Download BID MI Invoice PDF <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}>Download PDF</span>
            </Button>
          ) : null}
          {row.razorpayUrl ? (
            <Button size="small" icon={<LinkOutlined />} href={row.razorpayUrl} target="_blank" rel="noopener noreferrer">
              View Razorpay receipt ↗
            </Button>
          ) : null}
          <Button size="small" icon={<EyeOutlined />} onClick={() => setSelectedPayment(row)}>
            View details
          </Button>
        </Space>
      ),
    },
  ];

  const invoiceColumns = [
    {
      title: "BID MI Invoice #",
      dataIndex: "invoiceNumber",
      key: "invoiceNumber",
      width: 210,
      render: (value, row) => (
        <Space direction="vertical" size={2}>
          {value ? <Text strong>{value}</Text> : <Text type="secondary">No issued invoice</Text>}
          <Tag color={invoiceStatusPresentation(row).color} style={{ width: "fit-content" }}>
            {invoiceStatusPresentation(row).label}
          </Tag>
        </Space>
      ),
    },
    {
      title: "Date",
      dataIndex: "issuedAt",
      key: "issuedAt",
      width: 120,
      render: (value, row) => formatDate(value || row.createdAt),
    },
    {
      title: "Taxable base",
      dataIndex: "subtotalMinor",
      key: "subtotalMinor",
      width: 150,
      render: (value, row) => formatMoney(value, row.currency),
    },
    {
      title: "GST (incl.)",
      dataIndex: "taxMinor",
      key: "taxMinor",
      width: 130,
      render: (value, row) => (value == null ? "Not recorded" : formatMoney(value, row.currency)),
    },
    {
      title: "Total",
      dataIndex: "totalMinor",
      key: "totalMinor",
      width: 130,
      render: (_, row) => <Text strong>{formatMoney(row.totalMinor, row.currency)}</Text>,
    },
    {
      title: "Documents",
      key: "documentAvailable",
      width: 300,
      fixed: screens.md ? "right" : undefined,
      render: (_, row) => (
        <Space size={6} wrap>
          {row.documentAvailable ? (
            <Button
              size="small"
              type="primary"
              ghost
              icon={<DownloadOutlined />}
              onClick={() => downloadInvoice(row)}
            >
              Download BID MI Invoice PDF <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}>Download PDF</span>
            </Button>
          ) : (
            <Tag color={invoiceStatusPresentation(row).color} style={{ margin: 0 }}>{invoiceStatusPresentation(row).label}</Tag>
          )}
          {row.razorpayUrl ? (
            <Button size="small" icon={<LinkOutlined />} href={row.razorpayUrl} target="_blank" rel="noopener noreferrer">
              View Razorpay receipt ↗
            </Button>
          ) : null}
        </Space>
      ),
    },
  ];

  const razorpayInvoiceColumns = [
    { title: "Razorpay invoice", key: "invoice", width: 220, render: (_, row) => <Space direction="vertical" size={1}>{row.invoiceNumber ? <Text strong>{row.invoiceNumber}</Text> : <Text code>{row.id}</Text>}<Text type="secondary" style={{ fontSize: 12 }}>{row.subscriptionId}</Text></Space> },
    { title: "Date", key: "date", width: 140, render: (_, row) => formatDateTime(row.paidAt || row.createdAt) },
    { title: "Billing period", key: "period", width: 220, render: (_, row) => row.billingStart || row.billingEnd ? `${formatDate(row.billingStart)} – ${formatDate(row.billingEnd)}` : "—" },
    { title: "Amount", key: "amount", width: 140, render: (_, row) => <Text strong>{formatMoney(row.amountPaidMinor ?? row.amountMinor, row.currency)}</Text> },
    { title: "Status", dataIndex: "status", key: "status", width: 120, render: (value) => <Tag color={statusColor(value)}>{customerStatus(String(value ?? "").toUpperCase())}</Tag> },
    { title: "Payment ID", dataIndex: "paymentId", key: "paymentId", width: 185, render: (value) => value ? <Text code>{value}</Text> : "No payment recorded" },
    { title: "Invoice", key: "url", width: 180, fixed: screens.md ? "right" : undefined, render: (_, row) => row.url ? <Button size="small" icon={<LinkOutlined />} href={row.url} target="_blank" rel="noopener noreferrer">Open Razorpay invoice</Button> : <Text type="secondary">No invoice link</Text> },
  ];

  const historyColumns = [
    { title: "Date & Time", dataIndex: "occurredAt", key: "occurredAt", render: formatDateTime, width: 170 },
    {
      title: "Event",
      key: "change",
      render: (_, row) => `${row.fromStatus ? customerStatus(row.fromStatus) : "Subscription initiated"} → ${customerStatus(row.toStatus)}`,
    },
    { title: "Reason", dataIndex: "reason", key: "reason" },
    { title: "Source", dataIndex: "source", key: "source", width: 150, render: (src) => <Tag>{src || "SYSTEM"}</Tag> },
  ];

  const matchingSubPlanPrice = subscription
    ? (plansQuery.data?.plans || [])
        .find((p) => p.code === subscription.planCode)
        ?.prices?.find((pr) => pr.interval === subscription.interval) ?? null
    : null;
  const subTaxRate = subscription?.taxRateBasisPoints
    ?? subscription?.planPrice?.taxRateBasisPoints
    ?? matchingSubPlanPrice?.taxRateBasisPoints
    ?? null;
  const subGst = (subscription?.amountMinor && subTaxRate) ? splitGst(subscription.amountMinor, subTaxRate) : null;
  const isOnboardingPending = !subscription && !paidPlanCode && !platformManagedPlan && !effectiveSubscriptionExpired && !expiredBasicTrial;

  return (
    <AppLayout>
      <PageShell
        title="Plans & billing"
        subtitle="Manage your plan and review subscription activity, payments, and invoices."
        backPath={user?.billingEnforced && !user?.hasBillingAccess ? "/buyer/help" : BUYER_ROUTES.settings}
        extra={
          <Button icon={<DashboardOutlined />} onClick={() => navigate(user?.billingEnforced && !user?.hasBillingAccess ? "/buyer/help" : "/buyer/home")}>
            {user?.billingEnforced && !user?.hasBillingAccess ? "Help & support" : "Return to dashboard"}
          </Button>
        }
      >
        <Space direction="vertical" size={24} style={{ width: "100%" }}>
          {provisionedPaidTrial ? (
            <Alert
              type="info"
              showIcon
              message={`${organizationPlan?.name ?? "Assigned"} trial is active`}
              description={`Your platform-assigned plan has trial access through ${formatDate(platformAccessUntil)}. Razorpay billing starts only after you authorize the assigned subscription.`}
            />
          ) : platformManagedPlan ? (
            <Alert
              type={platformAccessActive ? "success" : "warning"}
              showIcon
              message={platformAccessActive ? `${organizationPlan?.name ?? "Custom"} plan is active` : "Platform-managed access has ended"}
              description={platformAccessActive
                ? `${organizationPlan?.name ?? "Your custom"} plan is active through ${formatDate(platformAccessUntil)}. Your access was provisioned by the platform administrator; no trial or Razorpay renewal is active.`
                : `Your platform-managed access ended on ${formatDate(platformAccessUntil)}. Your organization data is retained. Choose a standard plan below or contact your platform administrator.`}
              action={<Button size="small" onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Choose a different plan</Button>}
            />
          ) : null}
          {!canManageBilling ? (
            <Alert
              type="info"
              showIcon
              message={expiredBasicTrial || effectiveSubscriptionExpired || billingAccessLocked
                ? "Your organization’s trial or subscription has ended. Please ask an organization administrator to renew access."
                : "You can review plans and usage. Billing history and checkout actions are available to organization administrators."}
            />
          ) : null}
          {assignedPaidAwaitingAuthorization ? (
            <Alert
              type={assignmentError ? "error" : "info"}
              showIcon
              message={assignmentError ? "Assigned plan needs platform attention" : "Authorize your assigned subscription"}
              description={assignmentError || `Your platform administrator assigned ${organizationPlan?.name ?? currentPlanCode} (${assignedPlanPrice.interval === "YEAR" ? "Yearly" : "Monthly"}). Authorize this exact Razorpay plan to unlock your organization's workspace.`}
            />
          ) : null}

          {pendingCheckout && !pending ? (
            <Alert type="info" showIcon message={`Pending checkout - ${pendingCheckout.planName}`}
              description={
                <Space direction="vertical">
                  <Text>
                    {formatMoney(pendingCheckout.amountMinor, pendingCheckout.currency)} per {pendingCheckout.interval === "YEAR" ? "year" : "month"}. {isTrialing
                      ? "Your Basic trial stays active; the paid plan starts only after Razorpay authorization is verified."
                      : "Your current access continues through its existing expiry while payment is pending."}
                  </Text>
                  <Space wrap>
                    <Button loading={checkoutLoading} disabled={!pendingCheckout.providerSubscriptionId} onClick={() => resumePendingCheckout()}>Resume checkout</Button>
                    <Button
                      loading={checkingStatus}
                      onClick={async () => {
                        setCheckingStatus(true);
                        try {
                          const res = await subscriptionQuery.refetch();
                          const sub = res?.data;
                          if (sub?.status === "ACTIVE") {
                            notify("success", {
                              message: "Payment Confirmed",
                              description: `Your ${sub?.planName || sub?.planCode || "subscription"} is now active.`,
                            });
                          } else if (sub?.pendingCheckout || sub?.status === "PENDING_AUTHORIZATION") {
                            notify("info", {
                              message: "Payment Still Pending",
                              description: "Your checkout order has not been authorized yet. You can resume checkout or cancel the pending order.",
                            });
                          } else {
                            notify("info", {
                              message: "Status Updated",
                              description: "Billing status has been refreshed.",
                            });
                          }
                        } finally {
                          setCheckingStatus(false);
                        }
                      }}
                    >
                      Check payment status
                    </Button>
                    <Button onClick={() => setCancelModalOpen(true)}>Cancel pending order</Button>
                  </Space>
                </Space>
              } />
          ) : null}
          {plansQuery.isError || (usageQuery.isError && !usageRequiresPaidAccess) ? (
            <Alert
              type="warning"
              showIcon
              message="Billing information is temporarily unavailable. Existing organization entitlements are unchanged."
            />
          ) : null}
          {!plansQuery.isError && usageRequiresPaidAccess ? (
            <Alert
              type="info"
              showIcon
              message="Usage details are available after an active subscription or approved trial. Choose an eligible plan below; paid access begins only after payment is verified."
            />
          ) : null}

          {selectedPlanCode && (!selectedPlan || !selectedPlan.current) ? (
            <Alert
              type={selectedPlan ? "info" : "warning"}
              showIcon
              message={selectedPlan ? `${selectedPlan.name} selected` : "Selected plan is no longer available"}
              description={selectedPlan ? "Review the available price below." : "Choose an available plan below."}
            />
          ) : null}

          {/* ─────────────────────────────────────────────────────────────────
              1. CURRENT SUBSCRIPTION OVERVIEW
             ───────────────────────────────────────────────────────────────── */}

          {verificationStatus?.phase === "verifying" ? (
            <Card style={{ borderRadius: 14, borderColor: "#1890ff", background: "#e6f7ff", marginBottom: 20 }}>
              <Flex justify="space-between" align="center" wrap="wrap" gap={16}>
                <Flex align="center" gap={16}>
                  <Spin indicator={<SyncOutlined spin style={{ fontSize: 28, color: "#1890ff" }} />} />
                  <div>
                    <Title level={5} style={{ margin: 0, color: "#096dd9" }}>
                      Verifying Payment &amp; Activating Subscription...
                    </Title>
                    <Text type="secondary" style={{ fontSize: 13 }}>
                      Payment <Text code>{verificationStatus.paymentId}</Text> received. Verifying provider status (Attempt {verificationStatus.attempt} of {verificationStatus.maxAttempts}). Entitlements and invoices are being prepared.
                    </Text>
                  </div>
                </Flex>
                <Button
                  type="primary"
                  size="small"
                  loading={reconciling}
                  onClick={handleManualReconcile}
                >
                  Check &amp; Reconcile Status
                </Button>
              </Flex>
            </Card>
          ) : null}

          {showVerificationPending && verificationStatus?.phase !== "verifying" ? (
            <Alert
              style={{ borderRadius: 14, marginBottom: 20 }}
              type="warning"
              showIcon
              closable
              onClose={() => setVerificationStatus(null)}
              message={<Text strong style={{ fontSize: 15 }}>Payment Verification In Progress</Text>}
              description={
                <Flex justify="space-between" align="center" wrap="wrap" gap={12} style={{ marginTop: 4 }}>
                  <Text>
                    {pendingPaymentId ? <>Payment <Text code>{pendingPaymentId}</Text> is being checked against the provider. </> : null}Webhook processing may still be finalizing.
                  </Text>
                  <Button
                    type="primary"
                    size="small"
                    loading={reconciling}
                    onClick={handleManualReconcile}
                  >
                    Check &amp; Reconcile Status
                  </Button>
                </Flex>
              }
            />
          ) : null}

          <Card
            loading={usageQuery.isLoading || subscriptionQuery.isLoading}
            title={
              <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                <Flex align="center" gap={10}>
                  <SafetyCertificateOutlined style={{ color: BRAND, fontSize: 18 }} />
                  <Title level={5} style={{ margin: 0 }}>
                    <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0,0,0,0)" }}>Current subscription overview</span>
                    <span>{basicTrialHistory ? "Basic free trial" : paidPlanCode ? "Current paid subscription" : platformManagedPlan ? "Platform-managed plan" : "Current organization plan"}</span>
                  </Title>
                </Flex>
                <Space wrap>
                  {!basicTrialHistory ? <Button
                    size="small"
                    icon={<ReloadOutlined spin={reconciling} />}
                    loading={reconciling}
                    onClick={handleManualReconcile}
                  >
                    Sync Status
                  </Button> : null}
                  {platformManagedPlan ? (
                    <Tag color={platformAccessActive ? "green" : "default"} style={{ fontSize: 13, padding: "2px 10px" }}>
                      {platformAccessActive ? "Active · no trial" : "Access ended"}
                    </Tag>
                  ) : paidPlanCode ? (
                    <Tag color="green" style={{ fontSize: 13, padding: "2px 10px" }}>
                      Subscription active
                    </Tag>
                  ) : activeBasicTrial ? (
                    <Tag color="green" style={{ fontSize: 13, padding: "2px 10px" }}>Trial active</Tag>
                  ) : expiredBasicTrial ? (
                    <Tag color="default" style={{ fontSize: 13, padding: "2px 10px" }}>Trial expired</Tag>
                  ) : effectiveSubscriptionExpired ? (
                    <Tag color="red" style={{ fontSize: 13, padding: "2px 10px" }}>Subscription expired</Tag>
                  ) : !canManageBilling && billingAccessLocked ? (
                    <Tag color="red" style={{ fontSize: 13, padding: "2px 10px" }}>Access expired</Tag>
                  ) : pending ? (
                    <Tag color="gold" style={{ fontSize: 13, padding: "2px 10px" }}>
                      Awaiting payment
                    </Tag>
                  ) : (
                    <Tag style={{ fontSize: 13, padding: "2px 10px" }}>{subscription ? customerStatus(subscription.status) : "No paid subscription"}</Tag>
                  )}
                </Space>
              </Flex>
            }
            style={{ borderRadius: 14 }}
          >

            {expiredBasicTrial ? (
              <Alert
                style={{ marginBottom: 20 }}
                type="warning"
                showIcon
                message="Basic free trial expired"
                description={`Your trial ended on ${formatDate(subscription.trialEndsAt)}. Trial access is suspended. No payment was required, and no automatic payment or paid conversion occurred.`}
              />
            ) : subscription?.status === "PAST_DUE" && !effectiveSubscriptionExpired ? (
              <Alert
                style={{ marginBottom: 20 }}
                type="error"
                showIcon
                message="Subscription payment needs attention"
                description="Razorpay reported a failed or halted payment. BID MI will restore paid access only after a successful payment is verified. Check the latest provider status; if Razorpay has halted the subscription, contact support for the approved recovery path."
                action={canManageBilling ? (
                  <Button size="small" onClick={handleManualReconcile} loading={reconciling}>
                    Check Razorpay status
                  </Button>
                ) : null}
              />
            ) : effectiveSubscriptionExpired ? (
              <ExpiredSubscriptionBanner
                planName={subscription.planName || subscription.planCode}
                onRenewClick={() => plansSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
              />
            ) : null}

            {activeUsageWarnings.length > 0 ? (
              <Alert
                style={{ marginBottom: 20 }}
                type="warning"
                showIcon
                message="Your organization is over one or more current plan limits"
                description={
                  <Space direction="vertical" size={4}>
                    {activeUsageWarnings.map((item) => (
                      <Text key={item.label}>
                        {item.label}: {item.current} in use, {item.limit} allowed (reduce by {item.excess} — {item.remediationLabel}).
                      </Text>
                    ))}
                    <Text type="secondary">
                      Existing records are preserved. New quota-increasing actions are blocked until usage is within limits or you upgrade.
                    </Text>
                    <Space wrap style={{ marginTop: 4 }}>
                      <Button size="small" onClick={() => navigate(BUYER_ROUTES.settings)}>Manage team &amp; settings</Button>
                      <Button size="small" onClick={() => navigate(BUYER_ROUTES.vendors)}>Manage vendors</Button>
                    </Space>
                  </Space>
                }
              />
            ) : null}

            {pending ? (
              <Alert
                style={{ marginBottom: 20 }}
                type="warning"
                showIcon
                message="Subscription payment pending authorization"
                description={
                  <Space direction="vertical" size={6} style={{ width: "100%", marginTop: 4 }}>
                    <Text>
                      An upgrade order for{" "}
                      <strong>
                        {subscription?.planName || subscription?.planCode} ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"})
                      </strong>{" "}
                      at <strong>{formatMoney(subscription?.amountMinor, subscription?.currency)}</strong> is awaiting payment. Your organization continues on the <strong>{organizationPlan?.name ?? "Basic"}</strong> plan until payment is verified.
                    </Text>
                    <Flex gap={8} wrap="wrap" style={{ marginTop: 6 }}>
                      {canManageBilling && subscription?.providerSubscriptionId ? (
                        <Button
                          size="small"
                          type="primary"
                          loading={checkoutLoading}
                          onClick={resumePendingCheckout}
                        >
                          Authorize &amp; Complete Payment
                        </Button>
                      ) : null}
                      <Button
                        size="small"
                        icon={<SyncOutlined spin={reconciling} />}
                        loading={reconciling}
                        onClick={handleManualReconcile}
                      >
                        Check &amp; Reconcile Status
                      </Button>
                      <Button size="small" danger onClick={() => setCancelModalOpen(true)}>
                        Cancel Pending Order
                      </Button>
                    </Flex>
                  </Space>
                }
              />
            ) : null}

            {/* KPI Summary Cards */}
            {basicTrialHistory ? (
              <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
                <Col xs={24} sm={12} lg={6}><Card size="small"><Statistic title="Plan" value="Basic — Free Trial" /></Card></Col>
                <Col xs={24} sm={12} lg={6}><Card size="small"><Statistic title="Status" value={activeBasicTrial ? "Trial Active" : "Trial Expired"} valueStyle={{ color: activeBasicTrial ? "#389e0d" : undefined }} /></Card></Col>
                <Col xs={24} sm={12} lg={6}><Card size="small"><Statistic title={activeBasicTrial ? "Trial ends" : "Trial ended"} value={formatDate(subscription.trialEndsAt)} /></Card></Col>
                <Col xs={24} sm={12} lg={6}><Card size="small"><Statistic title={activeBasicTrial ? "Remaining" : "Access"} value={activeBasicTrial ? `${subscription.trialDaysRemaining ?? 0} days` : "Suspended"} /></Card></Col>
              </Row>
            ) : <Row gutter={[16, 16]} style={{ marginBottom: 20 }}>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Current Plan</Text>}
                    value={paidPlanCode ? (paidEntitlementPlan?.name ?? paidPlanCode) : (organizationPlan?.name ?? "Basic")}
                    valueStyle={{ fontSize: 18, fontWeight: 700, color: BRAND }}
                    prefix={<SafetyCertificateOutlined style={{ fontSize: 16 }} />}
                  />
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>{platformManagedPlan ? "Billing Mode" : subGst ? "Total Price (incl. GST)" : "Subscription amount"}</Text>}
                    value={platformManagedPlan ? "Offline / Invoice" : (subscription?.amountMinor != null ? formatMoney(subscription.amountMinor, subscription.currency) : "—")}
                    valueStyle={{ fontSize: 18, fontWeight: 700 }}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {platformManagedPlan
                      ? "Platform-managed access"
                      : subGst
                        ? `Taxable ${formatMoney(subGst.base, subscription?.currency)} + GST ${formatMoney(subGst.tax, subscription?.currency)}`
                        : "Tax breakdown unavailable"}
                  </Text>
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Billing Term &amp; Renewal</Text>}
                    value={
                      platformManagedPlan
                        ? "Platform-provisioned"
                        : isFiniteLegacyTerm && providerCycleProgressAvailable
                          ? `${subscription.providerPaidCount} of ${subscription.providerTotalCount} cycles`
                          : subscription?.interval === "YEAR"
                            ? "Yearly recurring"
                            : subscription?.interval === "MONTH"
                              ? "Monthly recurring"
                              : "—"
                    }
                    valueStyle={{ fontSize: 18, fontWeight: 700 }}
                    prefix={<ClockCircleOutlined style={{ fontSize: 16 }} />}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {platformManagedPlan
                      ? (platformAccessActive ? `Access through ${formatDate(platformAccessUntil)}` : `Ended on ${formatDate(platformAccessUntil)}`)
                      : isFiniteLegacyTerm
                        ? (subscription?.interval === "YEAR" ? "Legacy annual finite term" : "Legacy monthly finite term")
                        : subscription?.interval === "YEAR"
                          ? "Renews yearly until cancelled"
                          : subscription?.interval === "MONTH"
                            ? "Renews monthly until cancelled"
                            : "Base tier term"}
                  </Text>
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Entitlement Status</Text>}
                    value={
                      platformManagedPlan
                        ? (platformAccessActive ? "Active" : "Access Expired")
                        : subscription?.paidAccessActive
                          ? "Paid Access Active"
                          : isOnboardingPending
                            ? "Setup Required"
                            : effectiveSubscriptionExpired || billingAccessLocked
                              ? "Access Expired"
                              : pending
                                ? "Awaiting Payment"
                                : "Base Plan"
                    }
                    valueStyle={{
                      fontSize: 18,
                      fontWeight: 700,
                      color: (platformManagedPlan ? platformAccessActive : subscription?.paidAccessActive)
                        ? "#389e0d"
                        : isOnboardingPending
                          ? "#1677ff"
                          : effectiveSubscriptionExpired || billingAccessLocked
                            ? "#cf1322"
                            : pending
                              ? "#d48806"
                              : undefined,
                    }}
                    prefix={(platformManagedPlan ? platformAccessActive : subscription?.paidAccessActive) ? <CheckCircleOutlined style={{ color: "#389e0d" }} /> : undefined}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {platformManagedPlan
                      ? (platformAccessActive ? `Active through ${formatDate(platformAccessUntil)}` : "Administrator renewal required")
                      : subscription?.currentPeriodEnd
                        ? (effectiveSubscriptionExpired ? `Ended on ${formatDate(subscription.currentPeriodEnd)}` : `Active through ${formatDate(subscription.currentPeriodEnd)}`)
                        : isOnboardingPending
                          ? "Choose a plan to activate access"
                          : (billingAccessLocked ? "Administrator renewal required" : "Standard base capabilities")}
                  </Text>
                </Card>
              </Col>
            </Row>}

            {platformManagedPlan ? <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="Current plan">{organizationPlan?.name ?? "Custom plan"}</Descriptions.Item>
              <Descriptions.Item label="Billing status">{platformAccessActive ? "Active · platform provisioned" : "Access ended"}</Descriptions.Item>
              <Descriptions.Item label="Activated">Platform administrator assignment</Descriptions.Item>
              <Descriptions.Item label={platformAccessActive ? "Access through" : "Access ended"}>{formatDate(platformAccessUntil)}</Descriptions.Item>
              <Descriptions.Item label="Trial">No trial</Descriptions.Item>
              <Descriptions.Item label="Razorpay renewal">None · offline / custom plan</Descriptions.Item>
              <Descriptions.Item label="Features">Full access to the features included in this plan</Descriptions.Item>
              <Descriptions.Item label="Available action">
                <Button type="primary" onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Choose a different plan</Button>
              </Descriptions.Item>
            </Descriptions> : activeBasicTrial ? <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="Current plan">Basic — Free Trial</Descriptions.Item>
              <Descriptions.Item label="Trial amount">INR 0</Descriptions.Item>
              <Descriptions.Item label="Trial start">{formatDate(subscription.currentPeriodStart)}</Descriptions.Item>
              <Descriptions.Item label="Trial expiry">{formatDate(subscription.trialEndsAt)}</Descriptions.Item>
              <Descriptions.Item label="Remaining time">{subscription.trialDaysRemaining ?? 0} days</Descriptions.Item>
              <Descriptions.Item label="Payment">No payment required</Descriptions.Item>
              <Descriptions.Item label="Automatic renewal">None. No automatic charges.</Descriptions.Item>
              <Descriptions.Item label="Employee usage">{usageQuery.data?.usage?.employees ?? "—"} / {usageQuery.data?.plan?.limits?.maxEmployees ?? 2}</Descriptions.Item>
              <Descriptions.Item label="Organization Super Admins">{usageQuery.data?.usage?.superAdmins ?? "—"} / {usageQuery.data?.plan?.limits?.maxSuperAdmins ?? 1}</Descriptions.Item>
              <Descriptions.Item label="Published Buyer RFQs this month">{usageQuery.data?.usage?.monthlyBids ?? "—"} / {usageQuery.data?.plan?.limits?.monthlyBidLimit ?? 250}</Descriptions.Item>
              <Descriptions.Item label="RFQs remaining this month">{usageQuery.data?.remaining?.monthlyBids ?? "—"}</Descriptions.Item>
              <Descriptions.Item label="Next RFQ quota reset">{formatDate(usageQuery.data?.monthlyBidWindow?.resetAt)}</Descriptions.Item>
              <Descriptions.Item label="Vendors">Unlimited</Descriptions.Item>
            </Descriptions> : expiredBasicTrial ? <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }}>
              <Descriptions.Item label="Current plan">Basic — Free Trial</Descriptions.Item>
              <Descriptions.Item label="Trial status">Expired</Descriptions.Item>
              <Descriptions.Item label="Trial amount">INR 0</Descriptions.Item>
              <Descriptions.Item label="Trial start">{formatDate(subscription.currentPeriodStart)}</Descriptions.Item>
              <Descriptions.Item label="Trial expiry">{formatDate(subscription.trialEndsAt)}</Descriptions.Item>
              <Descriptions.Item label="Access">Suspended after trial expiry</Descriptions.Item>
              <Descriptions.Item label="Payment">No payment required</Descriptions.Item>
              <Descriptions.Item label="Automatic conversion">None. No automatic charges.</Descriptions.Item>
            </Descriptions> : <Descriptions
              size="small"
              bordered
              column={{ xs: 1, sm: 2, lg: 3 }}
            >
              <Descriptions.Item label="Current paid plan">
                <strong>{paidPlanCode ? `${paidEntitlementPlan?.name ?? paidPlanCode} (${paidPlanCode})` : isOnboardingPending ? "None (No active subscription)" : effectiveSubscriptionExpired || billingAccessLocked ? "None (Access expired)" : "None (Base plan active)"}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Billing interval">
                {subscription?.interval === "YEAR"
                  ? (isFiniteLegacyTerm ? "Annual (Legacy finite 1 cycle)" : "Yearly (Renews until cancelled)")
                  : subscription?.interval === "MONTH"
                    ? (isFiniteLegacyTerm ? "Monthly (Legacy finite 12 cycles)" : "Monthly (Renews until cancelled)")
                    : "Monthly"}
              </Descriptions.Item>
              <Descriptions.Item label={subGst ? "Total price (incl. GST)" : "Subscription amount"}>
                <Text strong style={{ color: BRAND }}>
                  {subscription?.amountMinor != null
                    ? `${formatMoney(subscription.amountMinor, subscription.currency)} / ${subscription?.interval === "YEAR" ? "year" : "month"}`
                    : "—"}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="Taxable value (excl. GST)">
                {subGst ? formatMoney(subGst.base, subscription.currency) : "Unavailable"}
              </Descriptions.Item>
              <Descriptions.Item label={subTaxRate ? `GST (${subTaxRate / 100}%)` : "GST"}>
                {subGst ? formatMoney(subGst.tax, subscription.currency) : "Unavailable"}
              </Descriptions.Item>
              <Descriptions.Item label="Subscription status">
                <Space wrap={false} style={{ whiteSpace: "nowrap" }}>
                  <Tag style={{ whiteSpace: "nowrap" }} color={isOnboardingPending ? "blue" : effectiveSubscriptionExpired || billingAccessLocked ? "red" : scheduledPlanChangeActive || renewalAlreadyScheduled ? "blue" : statusColor(subscription?.status || "ACTIVE")}>
                    {isOnboardingPending ? "NOT_STARTED" : effectiveSubscriptionExpired || billingAccessLocked ? "EXPIRED" : scheduledPlanChangeActive ? "UPGRADE_SCHEDULED" : renewalAlreadyScheduled ? "RENEWAL_SCHEDULED" : (subscription?.status || "ACTIVE")}
                  </Tag>
                  <Text type="secondary" style={{ whiteSpace: "nowrap" }}>
                    {isOnboardingPending ? "No active plan yet" : effectiveSubscriptionExpired || billingAccessLocked ? "Subscription expired" : scheduledPlanChangeActive ? "Active · Upgrade scheduled" : renewalAlreadyScheduled ? "Active · Renewal scheduled" : customerStatus(subscription?.status || "ACTIVE")}
                  </Text>
                </Space>
              </Descriptions.Item>
              {subscription?.providerStatus ? (
                <Descriptions.Item label="Razorpay subscription status">
                  {subscription.cancelAtPeriodEnd && subscription.providerStatus.toLowerCase() === "authenticated"
                    ? "Cancelled"
                    : customerStatus(subscription.providerStatus.toUpperCase())}
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label="Current billing period">
                {subscription?.currentPeriodStart
                  ? `${formatDate(subscription.currentPeriodStart)} – ${formatDate(subscription.currentPeriodEnd)}`
                  : "—"}
              </Descriptions.Item>
              {subscription?.trialEndsAt ? (
                <Descriptions.Item label="Trial ends">
                  {formatDate(subscription.trialEndsAt)}
                </Descriptions.Item>
              ) : null}
              <Descriptions.Item label="Next scheduled charge">
                {isSingleCycleCompleted ? (
                  <Text type="secondary">None (Single-cycle finite term)</Text>
                ) : scheduledPlanChangeActive ? (
                  <Text type="secondary">
                    Upgrade to {scheduledPlanTarget?.name || scheduledPlanTarget?.code || "new plan"} ({scheduledPlanTarget?.interval === "YEAR" ? "Annual" : "Monthly"}) scheduled for {formatDate(scheduledPlanEffectiveAt ?? subscription?.currentPeriodEnd)}
                  </Text>
                ) : renewalAlreadyScheduled ? (
                  <Text type="secondary">Renewal scheduled for {formatDate(subscription.currentPeriodEnd)}</Text>
                ) : subscription?.cancelAtPeriodEnd ? (
                  <Text type="danger">Cancellation scheduled for {formatDate(subscription.currentPeriodEnd)} (No further charges)</Text>
                ) : subscription?.paidAccessActive && subscription?.status === "ACTIVE" ? (
                  formatDate(subscription.providerChargeAt ?? subscription.currentPeriodEnd)
                ) : (
                  "Not scheduled"
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Payment status">
                <Tag color={statusColor(subscription?.paymentStatus || (pending ? "PENDING" : "NONE"))}>
                  {subscription?.paymentStatus
                    ? customerStatus(subscription.paymentStatus)
                    : pending
                    ? "Awaiting payment"
                    : "No payment recorded"}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Authorized billing term">
                {isFiniteLegacyTerm && providerCycleProgressAvailable
                  ? `${subscription.providerTotalCount} provider-authorized cycles (legacy finite)`
                  : subscription?.interval === "YEAR"
                    ? "Yearly recurring until cancelled (provider max 100 cycles)"
                    : subscription?.interval === "MONTH"
                      ? "Monthly recurring until cancelled (provider max 1200 cycles)"
                      : "Recurring until cancelled"}
              </Descriptions.Item>
              <Descriptions.Item label="Billing progress">
                {subscription?.paidAccessActive
                  ? providerCycleProgressAvailable
                    ? `${subscription.providerPaidCount} cycle(s) paid${isFiniteLegacyTerm ? ` of ${subscription.providerTotalCount}` : ""}; verified ${formatDateTime(subscription.providerSnapshotVerifiedAt)}`
                    : "Provider cycle count is not available yet"
                  : "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Cancellation status">
                {scheduledPlanChangeActive ? (
                  <Tag color="blue">Upgrade scheduled for {formatDate(scheduledPlanEffectiveAt ?? subscription?.currentPeriodEnd)}</Tag>
                ) : renewalAlreadyScheduled ? (
                  <Tag color="blue">Renewal scheduled for {formatDate(subscription.currentPeriodEnd)}</Tag>
                ) : subscription?.cancelAtPeriodEnd ? (
                  <Tag color="orange">Scheduled for {formatDate(subscription.currentPeriodEnd)}</Tag>
                ) : isSingleCycleCompleted ? (
                  <Tag color="blue">Non-renewing finite term</Tag>
                ) : (
                  <Tag color="green">Not scheduled</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Paid entitlement status">
                {subscription?.paidAccessActive ? (
                  <Tag color="green">Paid access active</Tag>
                ) : (
                  <Tag color="orange">Pending payment</Tag>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="Provider reference">
                {subscription?.providerSubscriptionId ? (
                  <Text code>{subscription.providerSubscriptionId}</Text>
                ) : (
                  "—"
                )}
              </Descriptions.Item>
            </Descriptions>}

          </Card>


          {/* ─────────────────────────────────────────────────────────────────
              2. SUBSCRIPTION MANAGEMENT
             ───────────────────────────────────────────────────────────────── */}
          {!basicTrialHistory ? <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                2. Subscription management
              </Title>
            }
            style={{ borderRadius: 14 }}
          >
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              {isSingleCycleCompleted ? (
                <Alert
                  type="info"
                  showIcon
                  message="Single-Cycle Finite Term Subscription (Non-Renewing)"
                  description={
                    <Space direction="vertical" size={4} style={{ width: "100%", marginTop: 4 }}>
                      <Text>
                        Your <strong>{paidEntitlementPlan?.name ?? paidPlanCode} ({subscription?.interval === "YEAR" ? "Annual" : "Finite Term"})</strong> subscription was authorized for a single finite billing cycle. Full platform access and features remain active through <strong>{formatDate(subscription?.currentPeriodEnd)}</strong>.
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        No recurring renewal charges will occur at period end, so cancellation is neither needed nor applicable.
                      </Text>
                    </Space>
                  }
                />
              ) : subscription?.cancelAtPeriodEnd && !(scheduledPlanChangeQuery.data?.hasScheduledChanges || scheduledPlanChangeQuery.data?.replacementAuthorizationPending) ? (
                <Alert
                  type="warning"
                  showIcon
                  message={renewalAlreadyScheduled ? "Subscription renewal scheduled" : renewalAuthorizationPending ? "Renewal authorization needed" : periodEndCancellationExpired ? "Paid subscription period ended" : "Cancellation scheduled"}
                  description={<Space direction="vertical" size={8}>
                    <span>{renewalAlreadyScheduled
                      ? `Your ${paidEntitlementPlan?.name ?? "subscription"} renewal is authorized to start on ${formatDate(subscription?.currentPeriodEnd)}. Your current paid access continues until then.`
                      : renewalAuthorizationPending
                        ? `Your ${paidEntitlementPlan?.name ?? "subscription"} will end on ${formatDate(subscription?.currentPeriodEnd)} unless you authorize the renewal with Razorpay.`
                        : periodEndCancellationExpired
                      ? `Your ${paidEntitlementPlan?.name ?? "subscription"} paid period ended on ${formatDate(subscription?.currentPeriodEnd)}. No further renewal charge will occur. Choose a plan below to restore paid access.`
                      : `Your ${paidEntitlementPlan?.name ? `${paidEntitlementPlan.name} plan` : "subscription"} is scheduled to end on ${formatDate(subscription?.currentPeriodEnd)}. Paid access remains active until then. No further renewal charge will occur.`}</span>
                    {canManageBilling && scheduledPlanChangeQuery.isSuccess && subscription?.cancelAtPeriodEnd && !periodEndCancellationExpired && !renewalAlreadyScheduled && !renewalAuthorizationPending && !scheduledPlanChangeQuery.data?.hasScheduledChanges && !scheduledPlanChangeQuery.data?.replacementAuthorizationPending ? <Button type="primary" loading={renewalState.isLoading} onClick={() => setRenewalModalOpen(true)}>Renew subscription</Button> : null}
                    {canManageBilling && (["CANCELED", "EXPIRED"].includes(subscription?.status) || effectiveSubscriptionExpired) ? <Button type="primary" onClick={() => plansSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>Choose a plan</Button> : null}
                  </Space>}
                />
              ) : (
                <Flex justify="space-between" align="center" wrap="wrap" gap={16} style={{ padding: "16px 20px", background: "#fcfcfc", borderRadius: 8, border: "1px solid #f0f0f0" }}>
                  <div>
                    <Title level={5} style={{ margin: 0 }}>Subscription Renewal &amp; Cancellation Policy</Title>
                    <Paragraph type="secondary" style={{ margin: "4px 0 0", maxWidth: 680 }}>
                      {pending ? (
                        <>
                          Your upgrade order for{" "}
                          <strong>
                            {subscription?.planName || subscription?.planCode} ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"})
                          </strong>{" "}
                          is awaiting payment authorization. Paid entitlements and renewal terms begin once Razorpay confirms the payment.
                        </>
                      ) : paidPlanCode ? (
                        <>
                          Your <strong>{paidEntitlementPlan?.name ?? paidPlanCode} ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"})</strong> subscription is active through <strong>{formatDate(subscription?.currentPeriodEnd)}</strong>. We confirm a cancellation with Razorpay before showing it as scheduled. Your paid access remains active while the provider has not confirmed a change.
                        </>
                      ) : (
                        <>
                          No active paid subscription yet. Select an eligible plan below to begin; under approved period-end terms, future cancellation requests take effect at the conclusion of the billing cycle.
                        </>
                      )}
                    </Paragraph>
                  </div>
                  {canManageBilling && ["ACTIVE", "PAST_DUE"].includes(subscription?.status) && !subscription?.cancelAtPeriodEnd ? (
                    <Button danger onClick={() => setCancelModalOpen(true)}>
                      Cancel auto-renewal
                    </Button>
                  ) : null}
                </Flex>
              )}

              {scheduledPlanChangeQuery.data?.hasScheduledChanges || scheduledPlanChangeQuery.data?.replacementAuthorizationPending ? (() => {
                const scheduledPlan = scheduledPlanChangeQuery.data?.target;
                const awaitingReplacementAuthorization = scheduledPlanChangeQuery.data?.replacementAuthorizationPending;
                const isRenewalReplacement = scheduledPlanChangeQuery.data?.replacementKind === "RENEWAL";
                return <Alert type={awaitingReplacementAuthorization ? "warning" : "info"} showIcon message={isRenewalReplacement
                  ? awaitingReplacementAuthorization ? "Authorize subscription renewal" : "Subscription renewal scheduled"
                  : awaitingReplacementAuthorization ? "Authorize the plan change" : "Plan change scheduled for renewal"} description={<Space direction="vertical" size={8}>
                  <span>{scheduledPlan ? `${scheduledPlan.name} · ${scheduledPlan.interval === "YEAR" ? "Annual" : "Monthly"}` : isRenewalReplacement ? "Your subscription renewal" : "A subscription plan change"}{scheduledPlanChangeQuery.data.changeScheduledAt ? ` ${awaitingReplacementAuthorization ? "will start" : "starts"} ${formatDate(scheduledPlanChangeQuery.data.changeScheduledAt)}` : ` for renewal`}. Your current plan and limits remain in effect until then.</span>
                  {canManageBilling && awaitingReplacementAuthorization && scheduledPlanChangeQuery.data?.replacementCheckout ? <Button type="primary" onClick={async () => {
                    try {
                      await authorizeReplacementPlanChange(scheduledPlanChangeQuery.data.replacementCheckout);
                      await Promise.all([scheduledPlanChangeQuery.refetch(), subscriptionQuery.refetch()]);
                    } catch (error) { notify("error", { message: isRenewalReplacement ? "Renewal authorization failed" : "Plan authorization failed", description: error?.message || "Retry the Razorpay authorization." }); }
                  }}>{isRenewalReplacement ? "Authorize renewal with Razorpay" : "Authorize with Razorpay"}</Button> : null}
                  {canManageBilling && isRenewalReplacement && (awaitingReplacementAuthorization || scheduledPlanChangeQuery.data?.hasScheduledChanges) ? <Button danger loading={renewalCancelState.isLoading} onClick={handleCancelScheduledRenewal}>Cancel scheduled renewal</Button> : null}
                  {canManageBilling && !isRenewalReplacement ? <Button danger loading={cancellingScheduledPlanChange.isLoading} onClick={async () => {
                    try {
                      await cancelScheduledPlanChange({ idempotencyKey: `cancel-scheduled-change-${globalThis.crypto.randomUUID()}` }).unwrap();
                      notify("success", { message: "Scheduled plan change cancelled", description: "Razorpay confirmed the cancellation. Your current plan remains active through the end of the billing period." });
                      await Promise.all([scheduledPlanChangeQuery.refetch(), subscriptionQuery.refetch()]);
                    } catch (error) {
                      notify("error", { message: "Could not cancel scheduled plan change", description: error?.data?.message || "Refresh billing and check Razorpay before retrying." });
                    }
                  }}>Cancel scheduled change</Button> : null}
                </Space>} />;
              })() : null}

              <Descriptions size="small" column={{ xs: 1, sm: 2 }}>
                <Descriptions.Item label="Cancellation effective timing">
                  Period end, subject to Razorpay confirmation ({formatDate(subscription?.currentPeriodEnd)})
                </Descriptions.Item>
                <Descriptions.Item label="Plan changes">
                  Active paid subscriptions are upgrade-only. Upgrades can start now with a prorated amount or at renewal; lower tiers are available after your current paid period ends.
                </Descriptions.Item>
                <Descriptions.Item label="Data retention after period end">
                  Indefinite (Base organization data and vendor records retained)
                </Descriptions.Item>
              </Descriptions>
            </Space>
          </Card> : null}

          {/* ─────────────────────────────────────────────────────────────────
              3. AVAILABLE PLANS AND PRICING
             ───────────────────────────────────────────────────────────────── */}
          <div id="billing-plans-section" ref={plansSectionRef} data-testid="billing-plans-section" style={{ scrollMarginTop: 88 }}>
          <Card
            title={
              <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                <Title level={5} style={{ margin: 0 }}>
                  3. Available plans and pricing
                </Title>
              </Flex>
            }
            extra={
              <Radio.Group
                value={displayedInterval}
                onChange={(event) => setInterval(event.target.value)}
                buttonStyle="solid"
                aria-label="Billing interval"
                disabled={assignedPaidAwaitingAuthorization}
              >
                <Radio.Button value="MONTH">Monthly</Radio.Button>
                <Radio.Button value="YEAR">Yearly</Radio.Button>
              </Radio.Group>
            }
            style={{ borderRadius: 14 }}
          >
            <Space direction="vertical" size={16} style={{ width: "100%" }}>
              {plansQuery.data?.sandbox ? (
                <Alert
                  type="warning"
                  showIcon
                  message="TEST / NOT REAL MONEY"
                  description="This isolated local environment uses a deterministic local payment simulator. No Razorpay request or real-money payment will be made, and no legal tax invoice will be issued."
                />
              ) : null}

              {plansQuery.isLoading ? (
                <Flex justify="center" style={{ padding: 40 }}><Spin size="large" /></Flex>
              ) : customerPlans.length ? (
                <>
                  {plansQuery.data?.capabilities?.checkout !== true || plansQuery.data?.checkoutAvailable !== true ? (
                    <Alert
                      type="warning"
                      showIcon
                      message="Plan checkout is not enabled in this environment"
                      description={plansQuery.data?.policyBlockers?.join(" ") || "Billing setup must be completed before a Razorpay checkout can start."}
                    />
                  ) : null}
                  <Row gutter={[16, 16]}>
                    {customerPlans.map((plan) => (
                      <Col xs={24} md={12} xl={8} key={plan.code}>
                        <PlanCard
                          plan={plan}
                          interval={displayIntervalForPlan({
                            planCode: plan.code,
                            currentPlanCode,
                            currentInterval: currentPlanInterval,
                            selectedInterval: displayedInterval,
                            activePaidPeriod: paidPeriodActive,
                          })}
                          canManageBilling={canManageBilling}
                          checkoutAvailable={
                            plansQuery.data?.capabilities?.checkout === true &&
                            plansQuery.data?.checkoutAvailable === true &&
                            !subscriptionQuery.isError && !pendingCheckout
                          }
                          hasCurrentSubscription={activeSubscriptionExists || Boolean(pendingCheckout)}
                          hasPaidSubscription={currentPlanIsPaid}
                          cancellationScheduled={subscription?.cancelAtPeriodEnd === true && !periodEndCancellationExpired}
                          cancellationEffectiveDate={subscription?.currentPeriodEnd}
                          renewalAlreadyScheduled={renewalAlreadyScheduled}
                          renewalAuthorizationPending={renewalAuthorizationPending}
                          scheduledPlanChangeActive={scheduledPlanChangeActive}
                          scheduledPlanTarget={scheduledPlanTarget}
                          scheduledPlanEffectiveAt={scheduledPlanEffectiveAt}
                          isTrialing={isTrialing}
                          onCheckout={reviewCheckout}
                          onPlanChange={handleOpenPlanChange}
                          currentPlanCode={currentPlanCode}
                          currentInterval={currentPlanInterval}
                          onStartTrial={handleOpenTrial}
                          trialBusy={trialLoading}
                          busy={checkoutLoading}
                          selected={plan.code === selectedPlanCode}
                          annualRequestPending={pendingAnnualPlanCodes.has(plan.code)}
                          onRequestAnnualInvoice={(targetPlan, targetPrice) =>
                            setAnnualRequestModal({ open: true, plan: targetPlan, price: targetPrice, note: "" })
                          }
                          isFiniteLegacyTerm={isFiniteLegacyTerm}
                        />
                      </Col>
                    ))}
                  </Row>
                </>
              ) : (
                <Empty description="No active public plans are configured." />
              )}

            </Space>
          </Card>
          </div>

          {/* ─────────────────────────────────────────────────────────────────
              4. PAYMENT & INVOICE HISTORY
             ───────────────────────────────────────────────────────────────── */}
          <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                4. Billing history
              </Title>
            }
            style={{ borderRadius: 14 }}
          >
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              {providerHistoryQuery.data?.partial ? <Alert type="warning" showIcon message="Some paid invoices could not be retrieved" description="The available paid invoices are shown below. Refresh this page to retry." /> : null}
              {providerHistoryQuery.isError || providerHistoryQuery.data?.available === false ? <Alert type="info" showIcon message="Paid invoice history is unavailable" description="Paid invoices appear here when Razorpay returns verified payment records." /> : null}
              <Table rowKey="id" size={screens.md ? "middle" : "small"} columns={razorpayInvoiceColumns}
                dataSource={paidRazorpayInvoices} loading={providerHistoryQuery.isLoading || providerHistoryQuery.isFetching}
                pagination={{ pageSize: 10, showSizeChanger: false }} scroll={{ x: 1250 }} locale={{ emptyText: "No paid invoices yet." }} />
            </Space>
          </Card>

        </Space>

        {/* ─────────────────────────────────────────────────────────────────
            CHECKOUT REVIEW MODAL
           ───────────────────────────────────────────────────────────────── */}
        <Modal
          title={checkoutPreviewTarget ? `Review ${checkoutPreviewTarget.plan.name}` : "Review checkout"}
          open={Boolean(checkoutPreviewTarget)}
          onCancel={() => setCheckoutPreviewTarget(null)}
          onOk={() => {
            const target = checkoutPreviewTarget;
            setCheckoutPreviewTarget(null);
            if (target) void openCheckout(target.plan, target.price);
          }}
          okText="Continue to checkout"
          confirmLoading={checkoutLoading}
          okButtonProps={{
            disabled:
              !checkoutPreviewTarget?.price?.checkoutAvailable ||
              plansQuery.data?.capabilities?.checkout !== true ||
              !canManageBilling ||
              Boolean(pendingCheckout) || (activeSubscriptionExists && subscription?.status !== "TRIALING"),
          }}
          destroyOnClose
        >
          {checkoutPreviewTarget ? (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Alert
                type="info"
                showIcon
                message={`${formatMoney(checkoutPreviewTarget?.price?.amountMinor, checkoutPreviewTarget?.price?.currency)} per ${checkoutPreviewTarget?.price?.interval === "MONTH" ? "month" : "year"}`}
                description={isTrialing
                  ? "The first paid cycle begins after verified payment. Your existing trial access continues while checkout is pending."
                  : "The selected plan begins after Razorpay confirms payment. Existing organization records are preserved."}
              />
              {!paidPeriodActive && !isTrialing && checkoutUsageWarnings.length ? (
                <Alert
                  type="warning"
                  showIcon
                  message="Your existing usage exceeds this plan's limits"
                  description={
                    <Space direction="vertical" size={4}>
                      {checkoutUsageWarnings.map((item) => (
                        <Text key={item.label}>
                          {item.label}: {item.current} in use, {item.limit} allowed (reduce by {item.excess}).
                        </Text>
                      ))}
                      <Text>Checkout remains available. After activation, new accounts, vendors, storage, and other quota-increasing actions are blocked until usage is within this plan's limits. Existing records remain available.</Text>
                    </Space>
                  }
                />
              ) : null}
              {!paidPeriodActive && !isTrialing && checkoutPreviewTarget?.plan?.limits?.monthlyBidLimit != null ? (
                <Text type="secondary">The {checkoutPreviewTarget.plan.limits.monthlyBidLimit} monthly RFQ limit starts with the new verified billing cycle. Earlier RFQs remain in your history.</Text>
              ) : null}
              {checkoutPreviewTarget.price.taxRateBasisPoints ? (
                <div style={{ background: "#f6f8fa", borderRadius: 8, padding: "12px 16px" }}>
                  <Text type="secondary" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>
                    GST breakdown (prices inclusive of {checkoutPreviewTarget.price.taxRateBasisPoints / 100}% GST)
                  </Text>
                  <GstBreakdown
                    amountMinor={checkoutPreviewTarget.price.amountMinor}
                    currency={checkoutPreviewTarget.price.currency}
                    rateBasisPoints={checkoutPreviewTarget.price.taxRateBasisPoints}
                  />
                </div>
              ) : (
                <div style={{ background: "#f6f8fa", borderRadius: 8, padding: "12px 16px" }}>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    Price shown is before GST (+ applicable GST). GST calculation is not configured for this environment.
                  </Text>
                </div>
              )}
              <Text type="secondary" style={{ fontSize: 12 }}>
                Payment status and issued invoice documents will appear in Billing after verification and invoice issuance.
              </Text>
            </Space>
          ) : null}
        </Modal>

        {/* ─────────────────────────────────────────────────────────────────
            PAYMENT TRANSACTION DETAILS MODAL
           ───────────────────────────────────────────────────────────────── */}
        <Modal
          title="Payment Transaction Details"
          open={Boolean(selectedPayment)}
          onCancel={() => setSelectedPayment(null)}
          footer={[
            selectedPayment?.invoiceDocumentAvailable && selectedPayment?.invoiceId ? (
              <Button
                key="download-pdf"
                type="primary"
                ghost
                icon={<DownloadOutlined />}
                onClick={() => {
                  downloadInvoice({ id: selectedPayment.invoiceId, invoiceNumber: selectedPayment.invoiceNumber });
                }}
              >
                Download BID MI Invoice PDF
              </Button>
            ) : null,
            selectedPayment?.razorpayUrl ? (
              <Button
                key="razorpay-doc"
                icon={<LinkOutlined />}
                href={selectedPayment.razorpayUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                View Razorpay Invoice ↗
              </Button>
            ) : null,
            <Button key="close" onClick={() => setSelectedPayment(null)}>
              Close
            </Button>,
          ]}
          destroyOnClose
        >
          {selectedPayment ? (
            <Space direction="vertical" size={14} style={{ width: "100%" }}>
              <Descriptions size="small" bordered column={1}>
                <Descriptions.Item label="Provider Reference">
                  <Text code strong>{selectedPayment.providerReference}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="Date &amp; Time">
                  {formatDateTime(selectedPayment.createdAt)}
                </Descriptions.Item>
                <Descriptions.Item label="Status">
                  <Tag color={statusColor(selectedPayment.status)}>
                    {customerStatus(selectedPayment.status)}
                  </Tag>
                </Descriptions.Item>
                <Descriptions.Item label="Plan">
                  <strong>{selectedPayment.planName || "Business"} ({(selectedPayment.interval || subscription?.interval) === "YEAR" ? "Annual" : "Monthly"})</strong>
                </Descriptions.Item>
                <Descriptions.Item label="Total Amount">
                  <Text strong style={{ color: BRAND, fontSize: 15 }}>
                    {formatMoney(selectedPayment.amountMinor, selectedPayment.currency)}
                  </Text>
                </Descriptions.Item>
                {selectedPayment.taxRateBasisPoints ? (
                  <>
                    <Descriptions.Item label="Taxable Value (excl. GST)">
                      {formatMoney(splitGst(selectedPayment.amountMinor, selectedPayment.taxRateBasisPoints)?.base, selectedPayment.currency)}
                    </Descriptions.Item>
                    <Descriptions.Item label={`GST (${selectedPayment.taxRateBasisPoints / 100}%)`}>
                      {formatMoney(splitGst(selectedPayment.amountMinor, selectedPayment.taxRateBasisPoints)?.tax, selectedPayment.currency)}
                    </Descriptions.Item>
                  </>
                ) : (
                  <Descriptions.Item label="Tax breakdown">
                    {selectedPayment.invoiceDocumentAvailable && selectedPayment.invoiceNumber
                      ? "Itemized on issued invoice"
                      : "No verified BID MI invoice PDF is available."}
                  </Descriptions.Item>
                )}
                <Descriptions.Item label="Linked Subscription ID">
                  <Text code>{selectedPayment.subscriptionId || subscription?.providerSubscriptionId || "—"}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="BID MI Invoice">
                  {selectedPayment.invoiceDocumentAvailable && selectedPayment.invoiceNumber ? (
                    <Space size={6}>
                      <Text strong>{selectedPayment.invoiceNumber}</Text>
                      <Tag color={statusColor(selectedPayment.invoiceStatus)}>{selectedPayment.invoiceStatus || "ISSUED"}</Tag>
                    </Space>
                  ) : selectedPayment.status === "SUCCEEDED" ? (
                    <Space direction="vertical" size={2}>
                      <Tag color={invoiceStatusPresentation(selectedPayment).color}>{invoiceStatusPresentation(selectedPayment).label}</Tag>
                      <Text type="secondary">{invoiceStatusPresentation(selectedPayment).detail}</Text>
                    </Space>
                  ) : (
                    <Text type="secondary">Unavailable</Text>
                  )}
                </Descriptions.Item>
                {selectedPayment.razorpayUrl && (
                <Descriptions.Item label="Razorpay receipt">
                  <Space size={6} wrap>
                    {selectedPayment.razorpayInvoiceId ? <Text code>{selectedPayment.razorpayInvoiceId}</Text> : null}
                    {selectedPayment.razorpayInvoiceStatus ? (
                      <Tag color="blue">{String(selectedPayment.razorpayInvoiceStatus).toUpperCase()} · Payment receipt</Tag>
                    ) : null}
                    <Button type="link" href={selectedPayment.razorpayUrl} target="_blank" rel="noopener noreferrer" style={{ padding: 0 }}>
                      Open verified Razorpay receipt
                    </Button>
                  </Space>
                </Descriptions.Item>
                )}
              </Descriptions>
            </Space>
          ) : null}
        </Modal>

        {/* ─────────────────────────────────────────────────────────────────
            CANCELLATION CONFIRMATION MODAL
           ───────────────────────────────────────────────────────────────── */}
        <Modal
          title={
            <Flex align="center" gap={8}>
              <WarningOutlined style={{ color: "#faad14", fontSize: 18 }} />
              <span>{cancellingPending ? "Cancel Pending Checkout Order" : "Cancel auto-renewal"}</span>
            </Flex>
          }
          open={cancelModalOpen}
          onCancel={() => setCancelModalOpen(false)}
          footer={[
            <Button key="keep" onClick={() => setCancelModalOpen(false)}>
              Keep Subscription
            </Button>,
            <Button
              key="confirm"
              danger
              type="primary"
              loading={cancellationState.isLoading}
              disabled={cancellationPreviewQuery.data?.allowed === false}
              onClick={async () => {
                if (!globalThis.crypto?.randomUUID) return;
                const key = `cancel-${globalThis.crypto.randomUUID()}`;
                try {
                  setCancellationError(null);
                  const result = await requestCancellation({ idempotencyKey: key }).unwrap();
                  notify("info", {
                    message: cancellingPending ? "Pending Order Cancelled" : result?.status === "CANCELED" ? "Subscription Cancelled" : "Cancellation Scheduled",
                    description: cancellingPending
                      ? "The pending subscription authorization has been cancelled. You can choose a new plan anytime."
                      : result?.status === "CANCELED"
                        ? "Razorpay confirmed the subscription cancellation. Refresh billing to review your access."
                        : `Razorpay confirmed the scheduled cancellation for ${formatDate(subscription?.currentPeriodEnd)}. Access continues until then.`,
                  });
                  setCancelModalOpen(false);
                  await Promise.all([subscriptionQuery.refetch(), plansQuery.refetch()]);
                } catch (error) {
                  setCancellationError(error?.data?.messages?.[0] || error?.data?.message || "Cancellation could not be confirmed. Refresh billing to check its status.");
                  notify("error", {
                    message: "Cancellation Failed",
                    description: error?.data?.messages?.[0] || error?.data?.message || "Cancellation could not be scheduled. Contact support.",
                  });
                }
              }}
            >
              Confirm Cancellation
            </Button>,
          ]}
          destroyOnClose
        >
          <Space direction="vertical" size={14} style={{ width: "100%", marginTop: 8 }}>
            {cancellationPreviewQuery.data?.allowed === false &&
            cancellationPreviewQuery.data?.blockers?.length ? (
              <Alert
                type="info"
                showIcon
                message="Cancellation Not Applicable"
                description={cancellationPreviewQuery.data.blockers.join(" · ")}
              />
            ) : (
              <Alert
                type="warning"
                showIcon
                message={
                  cancellingPending
                    ? "Pending checkout will be cleared after Razorpay status is checked"
                    : "Auto-renewal will stop at the end of this paid period"
                }
                description={
                  cancellingPending
                    ? "If Razorpay confirms the checkout is still unauthorised, BID MI will cancel it and keep your current trial or plan unchanged. If authorization already completed, BID MI leaves it untouched and asks you to check payment status."
                    : `We will request cancellation at the end of the current period (${formatDate(subscription?.currentPeriodEnd)}). Until Razorpay confirms it, your current plan and renewal schedule remain active.`
                }
              />
            )}
          {cancellationError ? <Alert type="error" showIcon message="Cancellation could not be confirmed" description={cancellationError} style={{ marginBottom: 16 }} /> : null}
          <Descriptions size="small" bordered column={1}>
              <Descriptions.Item label="Plan">
                <strong>{(pendingCheckout ?? subscription)?.planName || (pendingCheckout ?? subscription)?.planCode} ({(pendingCheckout ?? subscription)?.interval === "YEAR" ? "Annual" : "Monthly"})</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Effective Timing">
                {cancellingPending ? "Immediate (Pending order voided)" : `Requested period end (${formatDate(subscription?.currentPeriodEnd)})`}
              </Descriptions.Item>
              <Descriptions.Item label="Current paid period">
                Payments already captured for this cycle are not refunded. You keep the current plan and full access through the paid term.
              </Descriptions.Item>
            </Descriptions>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {cancellingPending
                ? "Are you sure you want to void this checkout? You can initiate a new checkout anytime."
                : "Send a cancellation request to Razorpay? Billing will show it as scheduled only after confirmation."}
            </Text>
          </Space>
        </Modal>

        <Modal
          title="Renew subscription"
          open={renewalModalOpen}
          onCancel={() => setRenewalModalOpen(false)}
          destroyOnClose
          footer={[
            <Button key="close" onClick={() => setRenewalModalOpen(false)}>Not now</Button>,
            <Button key="renew" type="primary" loading={renewalState.isLoading} onClick={handleRenewSubscription}>Continue to Razorpay</Button>,
          ]}
        >
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Text>
              Renew <strong>{paidEntitlementPlan?.name ?? subscription?.planName ?? subscription?.planCode}</strong> ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"}) from {formatDate(subscription?.currentPeriodEnd)}.
              Your current paid access stays active through that date, and the renewal will use the current plan price.
            </Text>
            <Alert
              type="info"
              showIcon
              message="Authorize recurring billing with Razorpay"
              description="Razorpay Checkout may show a temporary mandate verification charge (often ₹5 for cards). Razorpay handles the refund; the amount and refund status depend on the payment method. This is separate from the recurring subscription price, which starts on the renewal date shown above."
            />
          </Space>
        </Modal>

        <Modal
          title={annualRequestModal.plan ? `Request ${annualRequestModal.plan.name} Annual Invoice` : "Request Annual Invoice"}
          open={annualRequestModal.open}
          onCancel={() => setAnnualRequestModal({ open: false, plan: null, price: null, note: "" })}
          destroyOnClose
          okText="Submit Request"
          confirmLoading={annualRequestSubmitting}
          onOk={async () => {
            if (!annualRequestModal.plan) return;
            try {
              await createAnnualPlanRequest({
                planCode: annualRequestModal.plan.code,
                note: annualRequestModal.note?.trim() || undefined,
              }).unwrap();
              notify("success", {
                message: "Annual invoice request submitted",
                description: "Our team has been notified and will process your annual invoice.",
              });
              setAnnualRequestModal({ open: false, plan: null, price: null, note: "" });
            } catch (err) {
              notify("error", {
                message: "Could not submit request",
                description: err?.data?.message || err?.message || "Please try again.",
              });
              if (Number(err?.status) === 409) {
                annualRequestsQuery.refetch();
                setAnnualRequestModal({ open: false, plan: null, price: null, note: "" });
              }
            }
          }}
        >
          {annualRequestModal.plan && annualRequestModal.price ? (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Alert
                type="info"
                showIcon
                message="Invoice-based annual activation"
                description="This annual plan exceeds Razorpay's ₹5,00,000 online per-transaction limit. Submit this request to notify our billing team and receive a GST invoice."
              />
              <Descriptions size="small" bordered column={1}>
                <Descriptions.Item label="Plan">{annualRequestModal.plan.name} — Annual</Descriptions.Item>
                <Descriptions.Item label="Base price (excl. GST)">
                  {formatMoney(
                    splitGst(annualRequestModal.price.amountMinor, annualRequestModal.price.taxRateBasisPoints ?? 1800)?.base ?? annualRequestModal.price.amountMinor,
                    annualRequestModal.price.currency,
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="GST (18%)">
                  {formatMoney(
                    splitGst(annualRequestModal.price.amountMinor, annualRequestModal.price.taxRateBasisPoints ?? 1800)?.tax ?? 0,
                    annualRequestModal.price.currency,
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="Total payable (incl. GST)">
                  <strong>{formatMoney(annualRequestModal.price.amountMinor, annualRequestModal.price.currency)}</strong>
                </Descriptions.Item>
              </Descriptions>
              <div>
                <Text strong style={{ display: "block", marginBottom: 6 }}>
                  Billing note / GSTIN / PO reference (optional)
                </Text>
                <Input.TextArea
                  rows={3}
                  maxLength={500}
                  value={annualRequestModal.note}
                  onChange={(e) => setAnnualRequestModal((prev) => ({ ...prev, note: e.target.value }))}
                  placeholder="Optional: GSTIN, billing contact, or preferred invoice details"
                />
              </div>
            </Space>
          ) : null}
        </Modal>

        <PlanChangeModal
          open={planChangeModal.open}
          onClose={() => setPlanChangeModal({ open: false, targetPlan: null, targetPrice: null })}
          currentPlan={plans.find((p) => p.code === currentPlanCode) || { name: currentPlanCode, code: currentPlanCode }}
          currentInterval={subscription?.interval || interval}
          targetPlan={planChangeModal.targetPlan}
          targetPrice={planChangeModal.targetPrice}
          subscription={subscription}
          onAuthorizeReplacement={authorizeReplacementPlanChange}
          onSuccess={async () => {
            await Promise.all([
              subscriptionQuery.refetch(),
              scheduledPlanChangeQuery.refetch(),
              plansQuery.refetch(),
            ]);
          }}
          notify={(type, msg, desc) => {
            if (typeof msg === "object") notify(type, msg);
            else notify(type, { message: msg, description: desc });
          }}
        />

        <FreeTrialModal
          open={trialModal.open}
          onClose={() => setTrialModal({ open: false, plan: null, interval: "MONTH" })}
          plan={trialModal.plan}
          interval={trialModal.interval}
          onSuccess={async () => {
            await Promise.all([
              subscriptionQuery.refetch(),
              plansQuery.refetch(),
            ]);
          }}
          notify={(type, msg, desc) => {
            if (typeof msg === "object") notify(type, msg);
            else notify(type, { message: msg, description: desc });
          }}
        />
      </PageShell>
    </AppLayout>
  );
}

export default function BillingPortal() {
  const { user } = useBuyerAuth();
  if (user && user.buyerPermission && user.buyerPermission !== "PROCUREMENT_ADMIN") {
    return <Navigate to={BUYER_ROUTES.home} replace />;
  }
  return (
    <BillingErrorBoundary>
      <BillingPortalInner />
    </BillingErrorBoundary>
  );
}

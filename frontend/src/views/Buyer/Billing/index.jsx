import React, { useEffect, useMemo, useRef, useState } from "react";
import { useDispatch } from "react-redux";
import { useNavigate, useSearchParams } from "react-router-dom";
import { updateUser } from "@redux/features/auth/slice";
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
  Form,
  Grid,
  Input,
  Modal,
  Pagination,
  Radio,
  Row,
  Select,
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
import { getPlannedProcurementTier } from "@utils/billing/procurementTierForPlan";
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
  useGetPendingBillingPlanChangeQuery,
  useCreateEnterpriseInquiryMutation,
  useSimulateCaptureMutation,
  useSimulateFailMutation,
} from "@redux/api/billingApi";
import { PlanComparisonTable } from "./components/PlanComparisonTable";
import { PlanChangeModal } from "./components/PlanChangeModal";
import { FreeTrialModal } from "./components/FreeTrialModal";
import { PendingChangeBanner } from "./components/PendingChangeBanner";
import { ExpiredSubscriptionBanner } from "./components/ExpiredSubscriptionBanner";
import { shouldShowPlanChangeRecovery } from "./components/planChangePaymentStatus.mjs";
import { SyntheticUpgradePanel } from "./components/SyntheticUpgradePanel";

const { Text, Title, Paragraph } = Typography;
const { useBreakpoint } = Grid;
const { TextArea } = Input;

const CURRENT_STATUSES = new Set(["TRIALING", "PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"]);

function formatMoney(amountMinor, currency = "INR") {
  if (amountMinor == null || !Number.isFinite(amountMinor)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currency || "INR",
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
        <Text type="secondary" style={{ fontSize: 12 }}>GST ({pct}% — included)</Text>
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
  isTrialing,
  onCheckout,
  onPlanChange,
  currentPlanCode,
  currentInterval,
  onStartTrial,
  onContactSales,
  trialBusy,
  busy,
  selected,
}) {
  const price = plan.prices?.find((item) => item?.interval === interval);
  const checkoutAllowed = Boolean(price?.checkoutAvailable && checkoutAvailable && canManageBilling && !hasCurrentSubscription && !plan.currentPaid);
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
              {formatMoney(price.amountMinor, price.currency)}
            </Title>
            <Flex align="center" gap={6} wrap="wrap" style={{ marginTop: 2 }}>
              <Text type="secondary">
                {plan.currentPaid && plan.currentInterval !== interval
                  ? `${interval === "MONTH" ? "Monthly" : "Annual"} option`
                  : `per ${interval === "MONTH" ? "month" : "year"}`}
              </Text>
              {effectiveGstBasisPoints ? (
                <Tag color="blue" style={{ fontSize: 11, margin: 0 }}>
                  Incl. {effectiveGstBasisPoints / 100}% GST
                </Tag>
              ) : (
                <Tag color="default" style={{ fontSize: 11, margin: 0 }}>
                  Tax: Calculated at checkout
                </Tag>
              )}
            </Flex>
            <Flex align="center" gap={6} wrap="wrap" style={{ marginTop: 6 }}>
              <Tag color="default" style={{ fontSize: 11, margin: 0 }}>
                {interval === "YEAR" ? "1 billing cycle · Annual finite term" : "12 billing cycles · Monthly finite term"}
              </Tag>
              {plan.code === "ENTERPRISE" ? (
                plan.enterpriseCheckoutMode === "TEST_MODE_FLAG" ? (
                  <Tag color="gold" style={{ fontSize: 11, margin: 0 }}>Test Mode Self-Service Enabled</Tag>
                ) : plan.enterpriseCheckoutMode === "POLICY_APPROVED" ? (
                  <Tag color="green" style={{ fontSize: 11, margin: 0 }}>Approved Self-Service</Tag>
                ) : (
                  <Tag color="purple" style={{ fontSize: 11, margin: 0 }}>Contact Sales Policy</Tag>
                )
              ) : plan.priceApprovalStatus === "APPROVED" ? (
                <Tag color="green" style={{ fontSize: 11, margin: 0 }}>Approved Pricing</Tag>
              ) : (
                <Tag color="orange" style={{ fontSize: 11, margin: 0 }}>Pending Approval</Tag>
              )}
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
                  <Text type="secondary">Renews {formatDate(plan.currentRenewalDate)}</Text>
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

        {plan.contactSales ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            <Button
              type="primary"
              ghost
              block
              onClick={() => onContactSales(plan, price)}
            >
              Contact Sales
            </Button>
            <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
              Tailored onboarding &amp; dedicated procurement support
            </Text>
          </Space>
        ) : price ? (
          <Space direction="vertical" style={{ width: "100%" }}>
            {plan.currentPaid ? (
              <>
                <Button block disabled style={{ borderColor: "#389e0d", color: "#389e0d", fontWeight: 600 }}>
                  Active subscription
                </Button>
                <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                  Current paid plan · Renews {formatDate(plan.currentRenewalDate)}
                </Text>
              </>
            ) : null}
            {checkoutAllowed ? (
              <Button type="primary" block loading={busy} onClick={() => onCheckout(plan, price)}>
                Review and continue
              </Button>
            ) : null}
            {!checkoutAllowed && !plan.currentPaid && hasCurrentSubscription ? (
              isTrialing ? (
                <>
                  <Button block disabled>Available after trial</Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    Paid plan changes are unavailable during your active trial. No charge will be collected automatically.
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
                      : plan.code === "ENTERPRISE" || (currentPlanCode === "BASIC" && plan.code === "BUSINESS")
                      ? `Upgrade to ${plan.name}`
                      : `Downgrade to ${plan.name}`}
                  </Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    {plan.code === currentPlanCode && interval !== currentInterval
                      ? "Switch billing term for next cycle"
                      : plan.code === "ENTERPRISE" || (currentPlanCode === "BASIC" && plan.code === "BUSINESS")
                      ? "Upgrade features & limits"
                      : "Changes take effect at end of current billing period"}
                  </Text>
                </>
              ) : (
                <>
                  <Button block disabled>Plan change unavailable</Button>
                  <Text type="secondary" style={{ fontSize: 12, textAlign: "center", display: "block" }}>
                    Active subscription in progress. Plan switching is disabled mid-cycle.
                  </Text>
                </>
              )
            ) : null}
            {!checkoutAllowed && !plan.currentPaid && !hasCurrentSubscription ? (
              <Button block disabled>Checkout unavailable</Button>
            ) : null}
            {plan.contactSalesAvailable ? (
              <Button type="link" size="small" block onClick={() => onContactSales(plan, price)}>
                Need custom terms? Contact Sales
              </Button>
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
        {!canManageBilling && !plan.contactSales ? (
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
  const rawPlanCode = searchParams.get("planCode") || searchParams.get("plan");
  const selectedPlanCode = rawPlanCode && /^[A-Z0-9_-]{1,40}$/i.test(rawPlanCode.trim())
    ? rawPlanCode.trim().toUpperCase()
    : null;
  const notifier = useNotifier();
  const notify = typeof notifier === "function" ? notifier : (notifier?.notify || (() => {}));
  const { user } = useBuyerAuth();
  const canManageBilling = user?.buyerPermission === "PROCUREMENT_ADMIN";

  const [interval, setInterval] = useState("MONTH");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [trialLoading, setTrialLoading] = useState(false);
  const [cancelModalOpen, setCancelModalOpen] = useState(false);
  const [checkoutPreviewTarget, setCheckoutPreviewTarget] = useState(null);
  const [planChangeModal, setPlanChangeModal] = useState({ open: false, targetPlan: null, targetPrice: null });
  const [trialModal, setTrialModal] = useState({ open: false, plan: null, interval: "MONTH" });
  const plansSectionRef = useRef(null);
  const [selectedPayment, setSelectedPayment] = useState(null);
  const [verificationStatus, setVerificationStatus] = useState(null);
  const [dismissedSuccess, setDismissedSuccess] = useState(false);
  const navigate = useNavigate();
  const dispatch = useDispatch();

  // Enterprise Contact Sales Modal state
  const [contactSalesOpen, setContactSalesOpen] = useState(false);
  const [contactSalesPlan, setContactSalesPlan] = useState(null);
  const [contactSalesForm] = Form.useForm();
  const [createEnterpriseInquiry, { isLoading: enterpriseInquiryLoading }] = useCreateEnterpriseInquiryMutation();

  const [paymentOffset, setPaymentOffset] = useState(0);
  const [invoiceOffset, setInvoiceOffset] = useState(0);
  const [historyOffset, setHistoryOffset] = useState(0);

  const idempotencyRef = useRef({ fingerprint: null, key: null });
  const busyRef = useRef(false);

  const plansQuery = useGetBillingPlansQuery(undefined, { pollingInterval: 60_000 });
  const subscriptionQuery = useGetBillingSubscriptionQuery({ limit: 10, offset: historyOffset }, { pollingInterval: 30_000 });
  const pendingPlanChangeQuery = useGetPendingBillingPlanChangeQuery(undefined, { pollingInterval: 30_000 });
  const usageQuery = useGetBillingUsageQuery(undefined, { pollingInterval: 60_000 });
  const procurementSummaryQuery = useGetIravyaSubscriptionSummaryQuery(undefined, { pollingInterval: 60_000 });
  const paymentsQuery = useGetBillingPaymentsQuery({ limit: 10, offset: paymentOffset });
  const invoicesQuery = useGetBillingInvoicesQuery({ limit: 10, offset: invoiceOffset });
  const usageRequiresPaidAccess = usageQuery.isError && Number(usageQuery.error?.status) === 402;
  const featureRows = useMemo(() => CUSTOMER_PLAN_FEATURE_DEFS, []);

  const [createCheckout] = useCreateBillingCheckoutMutation();
  const [verifyCheckout] = useVerifyBillingCheckoutMutation();
  const [reconcileSubscription, { isLoading: reconciling }] = useReconcileBillingSubscriptionMutation();
  const [startTrial] = useStartBillingTrialMutation();
  const [requestCancellation, cancellationState] = useRequestBillingCancellationMutation();
  const cancellationPreviewQuery = useGetBillingCancellationPreviewQuery(undefined, {
    skip: !cancelModalOpen,
  });

  const subscription = subscriptionQuery.data?.subscription ?? null;
  const pendingPlanChange = pendingPlanChangeQuery.data?.pendingChange ??
    (shouldShowPlanChangeRecovery(
      pendingPlanChangeQuery.data?.latestChange?.status,
      pendingPlanChangeQuery.data?.latestChange?.paymentOperation?.status,
    ) ? pendingPlanChangeQuery.data.latestChange : null);
  const organizationPlan = subscriptionQuery.data?.organizationPlan ?? null;
  const procurementSubscription = procurementSummaryQuery.data?.subscription ?? null;
  const pending = subscription?.status === "PENDING_AUTHORIZATION";
  const activeSubscriptionExists = Boolean(subscription && CURRENT_STATUSES.has(subscription.status));

  const plans = plansQuery.data?.plans ?? [];
  const currentPlanCode = subscription?.planCode ?? organizationPlan?.code ?? "BASIC";
  const currentPlanIsEntitled = Boolean(subscription?.entitlementActive);
  const currentPlanIsPaid = Boolean(subscription?.paidAccessActive);
  const activeBasicTrial = subscription?.status === "TRIALING" && subscription?.trialActive === true;
  const expiredBasicTrial = subscription?.status === "EXPIRED" &&
    subscription?.planCode === "BASIC" && Boolean(subscription?.trialCatalogEntryId);
  const basicTrialHistory = activeBasicTrial || expiredBasicTrial;
  const currentPlanInterval = subscription?.interval ?? organizationPlan?.approvedPrice?.interval ?? null;
  const paidPlanCode = currentPlanIsPaid ? currentPlanCode : null;
  const providerCycleProgressAvailable = Number.isSafeInteger(subscription?.providerPaidCount) &&
    Number.isSafeInteger(subscription?.providerTotalCount) &&
    subscription.providerTotalCount >= subscription.providerPaidCount &&
    Boolean(subscription?.providerSnapshotVerifiedAt);
  const paidEntitlementPlan = plans.find((plan) => plan.code === paidPlanCode) ?? null;
  const isSingleCycleCompleted = Boolean(
    subscription?.paidAccessActive && (
      subscription?.interval === "YEAR" ||
      subscription?.providerStatus?.toLowerCase() === "completed"
    )
  );

  const latestInvoice = invoicesQuery.data?.items?.[0] ?? null;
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
    (confirmedPayment && invoice.paymentId === confirmedPayment.id) ||
    (subscription && invoice.subscriptionId === subscription.id)
  ) ?? latestInvoice ?? null;
  const confirmedPlanLabel = subscription
    ? `${subscription.planName || subscription.planCode} ${subscription.interval === "YEAR" ? "Annual" : "Monthly"}`
    : "Subscription";
  const confirmedAmountLabel = confirmedPayment
    ? formatMoney(confirmedPayment.amountMinor, confirmedPayment.currency).replace(/\.00$/, "")
    : "—";
  const showPaymentSuccessCard = !dismissedSuccess && Boolean(
    subscription?.status === "ACTIVE" && subscription?.paidAccessActive && confirmedPayment
  );
  const pendingPaymentId = verificationStatus?.paymentId || pendingCheckoutPayment?.providerReference;
  const showVerificationPending = verificationStatus?.phase === "verifying" || verificationStatus?.phase === "timeout" ||
    Boolean(pendingCheckoutPayment && !confirmedPayment);

  const customerPlans = plans
    .filter((plan) => !plan.code.startsWith("PHASE31_"))
    .map((plan) => {
      const isCurrent = plan.code === currentPlanCode;
      return {
        ...plan,
        current: isCurrent,
        currentPaid: isCurrent && currentPlanIsPaid,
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

  const approvedIntervals = [
    ...new Set(
      customerPlans.flatMap((plan) =>
        plan.prices?.filter(Boolean).map((price) => price?.interval).filter(Boolean) ?? []
      )
    ),
  ];

  useEffect(() => {
    if (approvedIntervals.length && !approvedIntervals.includes(interval)) {
      setInterval(approvedIntervals.includes("MONTH") ? "MONTH" : approvedIntervals[0]);
    }
  }, [approvedIntervals.join("|"), interval]);

  const selectedPlan = customerPlans.find((plan) => plan.code === selectedPlanCode);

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

  function handleOpenContactSales(plan, price) {
    setContactSalesPlan({ plan, price, interval });
    contactSalesForm.setFieldsValue({
      organization: user?.organization?.name || user?.organizationName || "BIDMI Organization",
      contactName: user?.name || user?.email || "Administrator",
      email: user?.email || "",
      phone: user?.phone || "",
      plan: plan?.code || "ENTERPRISE",
      interval: interval === "YEAR" ? "Annual" : "Monthly",
      message: `We are interested in the ${plan?.name || "Enterprise"} (${interval === "YEAR" ? "Annual" : "Monthly"}) plan for our organization. Please share commercial details and onboarding support.`,
    });
    setContactSalesOpen(true);
  }

  async function handleContactSalesSubmit(values) {
    try {
      const idempotencyKey = globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID()
        : `req-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

      await createEnterpriseInquiry({
        idempotencyKey,
        organization: values.organization?.trim(),
        contactName: values.contactName?.trim(),
        email: values.email?.trim().toLowerCase(),
        phone: values.phone?.trim() || undefined,
        selectedPlan: values.plan || "ENTERPRISE",
        interval: values.interval === "Annual" ? "YEAR" : "MONTH",
        message: values.message?.trim(),
      }).unwrap();

      notify("success", {
        message: "Enquiry submitted successfully",
        description: "Our enterprise sales team has received your enquiry and will contact you shortly.",
      });
      setContactSalesOpen(false);
      contactSalesForm.resetFields();
    } catch (err) {
      notify("error", {
        message: "Could not submit enquiry",
        description: err?.data?.message || "Please check the form details and try again.",
      });
    }
  }

  function handleOpenPlanChange(plan, price) {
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
      notify("success", {
        message: "Free Trial Activated!",
        description: `Your ${plan.trialDurationDays || 30}-day free trial for ${plan.name} has been activated. Enjoy exploring BID MI!`,
      });
      await Promise.all([
        subscriptionQuery.refetch(),
        plansQuery.refetch(),
      ]);
      dispatch(updateUser({ hasBillingAccess: true }));
      navigate("/buyer/home");
    } catch (err) {
      notify("error", {
        message: "Trial Enrollment Error",
        description: err?.data?.message || err?.message || "Failed to start free trial.",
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
        description: err?.data?.message || "Could not synchronize with billing provider.",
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
        const rzp = new RazorpayCtor({
          key: keyId,
          subscription_id: razorpaySubscriptionId,
          name: "BID MI",
          description: `${planName || "BID MI"} Subscription`,
          handler: async (paymentResponse) => {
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
              notify("info", { message: "Checkout dismissed. Your pending subscription remains awaiting payment." });
              resolve(null);
            },
          },
        });
        rzp.open();
      } catch (openErr) {
        reject(openErr);
      }
    });
  }

  async function resumePendingCheckout() {
    if (busyRef.current || !canManageBilling || !subscription?.providerSubscriptionId) return;
    busyRef.current = true;
    setCheckoutLoading(true);
    try {
      const keyId = subscriptionQuery.data?.keyId || plansQuery.data?.keyId;
      await launchRazorpayModal({
        keyId,
        razorpaySubscriptionId: subscription.providerSubscriptionId,
        planName: subscription.planName || subscription.planCode,
        amountMinor: subscription.amountMinor,
        currency: subscription.currency,
        interval: subscription.interval,
      });
    } catch (err) {
      notify("error", { message: err?.data?.message || "Checkout could not be completed. Check subscription status before trying again." });
      await subscriptionQuery.refetch();
    } finally {
      busyRef.current = false;
      setCheckoutLoading(false);
    }
  }

  async function openCheckout(plan, price) {
    if (busyRef.current || !canManageBilling || plansQuery.data?.capabilities?.checkout !== true || !price?.checkoutAvailable || activeSubscriptionExists) return;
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
      notify("error", { message: err?.data?.message || "Checkout could not be completed. Check subscription status before trying again." });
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

  const invoiceHistoryRows = useMemo(() => {
    const issued = invoicesQuery.data?.items ?? [];
    const issuedPaymentIds = new Set(issued.map((inv) => inv.paymentId).filter(Boolean));
    const pendingFromPayments = (paymentsQuery.data?.items ?? [])
      .filter((payment) => payment.status === "SUCCEEDED" && !payment.invoiceId && !issuedPaymentIds.has(payment.id))
      .map((payment) => {
        const gst = payment.taxRateBasisPoints ? splitGst(payment.amountMinor, payment.taxRateBasisPoints) : null;
        return {
          id: `pending-${payment.id}`,
          paymentId: payment.id,
          providerPaymentId: payment.providerReference,
          invoiceNumber: null,
          status: payment.invoiceReconciliationStatus === "POLICY_BLOCKED" ? "PENDING_ISSUANCE" : "PENDING_ISSUANCE",
          currency: payment.currency,
          subtotalMinor: gst?.base ?? payment.amountMinor,
          taxMinor: gst?.tax ?? null,
          totalMinor: payment.amountMinor,
          issuedAt: null,
          createdAt: payment.createdAt,
          documentAvailable: false,
          razorpayInvoiceId: payment.razorpayInvoiceId ?? null,
          razorpayInvoiceStatus: payment.razorpayInvoiceStatus ?? null,
          razorpayDocumentType: payment.razorpayDocumentType ?? null,
          razorpayUrl: payment.razorpayUrl ?? null,
          planName: payment.planName,
          planCode: payment.planCode,
          interval: payment.interval,
        };
      });
    return [...pendingFromPayments, ...issued];
  }, [invoicesQuery.data?.items, paymentsQuery.data?.items]);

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
              <Tag color="gold" style={{ margin: 0 }}>Pending issuance</Tag>
            ) : (
              <Tag style={{ margin: 0 }}>Unavailable</Tag>
            )}
          </Space>
          <Space size={4} wrap>
            <Text type="secondary" style={{ fontSize: 12 }}>Razorpay:</Text>
            {row.razorpayUrl ? (
              <Tag color="blue" style={{ margin: 0 }}>
                {row.razorpayInvoiceId ? `${row.razorpayInvoiceId} · ` : ""}
                {row.razorpayInvoiceStatus ? String(row.razorpayInvoiceStatus).toUpperCase() : "Available"} (Receipt)
              </Tag>
            ) : row.razorpayInvoiceId ? (
              <Tag color="default" style={{ margin: 0 }}>{row.razorpayInvoiceId} · No link</Tag>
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
            <Tooltip title="Opens official Razorpay hosted payment receipt (non-GST provider document)">
              <Button
                size="small"
                icon={<LinkOutlined />}
                href={row.razorpayUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                View Razorpay Invoice ↗
              </Button>
            </Tooltip>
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
          {value ? <Text strong>{value}</Text> : <Text type="secondary">Pending issuance</Text>}
          {row.status === "PENDING_ISSUANCE" ? (
            <Tag color="gold" style={{ width: "fit-content" }}>BID MI Invoice Pending</Tag>
          ) : (
            <Tag color={statusColor(row.status)} style={{ width: "fit-content" }}>BID MI: {row.status}</Tag>
          )}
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
      title: "Provider Receipt",
      key: "razorpayReceipt",
      width: 195,
      render: (_, row) => (
        <Space direction="vertical" size={2}>
          {row.razorpayInvoiceId ? <Text code style={{ fontSize: 12 }}>{row.razorpayInvoiceId}</Text> : <Text type="secondary">—</Text>}
          {row.razorpayUrl ? (
            <Tag color="blue" style={{ width: "fit-content" }}>
              {row.razorpayInvoiceStatus ? String(row.razorpayInvoiceStatus).toUpperCase() : "Available"} · Non-GST Receipt
            </Tag>
          ) : (
            <Tag style={{ width: "fit-content" }}>Unavailable</Tag>
          )}
        </Space>
      ),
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
            <Tag color="gold" style={{ margin: 0 }}>BID MI PDF Pending</Tag>
          )}
          {row.razorpayUrl ? (
            <Tooltip title="Opens official Razorpay hosted payment receipt (non-GST provider document)">
              <Button
                size="small"
                icon={<LinkOutlined />}
                href={row.razorpayUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                View Razorpay Invoice ↗
              </Button>
            </Tooltip>
          ) : null}
        </Space>
      ),
    },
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

  const plannedProcurementTier = getPlannedProcurementTier(paidPlanCode ?? currentPlanCode);
  const subTaxRate = subscription?.taxRateBasisPoints ?? subscription?.planPrice?.taxRateBasisPoints ?? null;
  const subGst = (subscription?.amountMinor && subTaxRate) ? splitGst(subscription.amountMinor, subTaxRate) : null;

  return (
    <AppLayout>
      <PageShell
        title="Plans & billing"
        subtitle="See your current subscription, available plans, and payment history."
        backPath={BUYER_ROUTES.settings}
      >
        <Space direction="vertical" size={24} style={{ width: "100%" }}>
          {!canManageBilling ? (
            <Alert
              type="info"
              showIcon
              message="You can review plans and usage. Billing history and checkout actions are available to organization administrators."
            />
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
          {showPaymentSuccessCard ? (
            <Card
              style={{
                borderRadius: 14,
                border: "2px solid #52c41a",
                background: "#f6ffed",
                marginBottom: 20,
                boxShadow: "0 4px 12px rgba(82, 196, 26, 0.12)",
              }}
            >
              <Flex justify="space-between" align="flex-start" wrap="wrap" gap={16}>
                <Space direction="vertical" size={10} style={{ flex: 1, minWidth: 280 }}>
                  <Flex align="center" gap={12}>
                    <CheckCircleFilled style={{ color: "#52c41a", fontSize: 32 }} />
                    <div>
                      <Title level={4} style={{ margin: 0, color: "#135200" }}>
                        Payment Successful
                      </Title>
                      <Text strong style={{ fontSize: 16, color: "#389e0d" }}>
                        {confirmedAmountLabel} received successfully.
                      </Text>
                    </div>
                  </Flex>
                  <Text style={{ fontSize: 14, color: "#262626" }}>
                    Your {confirmedPlanLabel} subscription is active until {formatLongDate(subscription?.currentPeriodEnd)}.
                  </Text>

                  <div style={{ marginTop: 6, padding: "12px 16px", background: "#ffffff", borderRadius: 8, border: "1px solid #d9f7be" }}>
                    <Row gutter={[16, 12]}>
                      <Col xs={24} sm={12} md={8}>
                        <Text type="secondary" style={{ fontSize: 12, display: "block" }}>Plan</Text>
                        <Text strong style={{ fontSize: 14 }}>{subscription?.planName || subscription?.planCode} {subscription?.interval === "YEAR" ? "Annual" : "Monthly"}</Text>
                      </Col>
                      <Col xs={24} sm={12} md={8}>
                        <Text type="secondary" style={{ fontSize: 12, display: "block" }}>Payment Status</Text>
                        <Tag color="green" style={{ fontSize: 12, marginTop: 2 }}>
                          Payment captured
                        </Tag>
                        <Text code style={{ fontSize: 11, display: "block", marginTop: 2 }}>
                          {confirmedPayment?.providerReference}
                        </Text>
                      </Col>
                      <Col xs={24} sm={12} md={8}>
                        <Text type="secondary" style={{ fontSize: 12, display: "block" }}>Invoice</Text>
                        <Text strong style={{ fontSize: 14 }}>{confirmedInvoice ? `Invoice ${confirmedInvoice.invoiceNumber?.split("/").at(-1)}` : "Invoice processing"}</Text>
                        <Text type="secondary" style={{ fontSize: 11, display: "block" }}>
                          {confirmedInvoice?.invoiceNumber || "Invoice details are not available yet"}
                        </Text>
                      </Col>
                    </Row>
                  </div>

                  <Flex gap={10} wrap="wrap" style={{ marginTop: 6 }}>
                    <Button
                      type="primary"
                      icon={<DownloadOutlined />}
                      style={{ background: "#52c41a", borderColor: "#52c41a" }}
                      onClick={() => {
                        if (confirmedInvoice) {
                          downloadInvoice(confirmedInvoice);
                        } else {
                          notify("info", { message: "The verified invoice document is not available yet. Retry from invoice history later." });
                        }
                      }}
                    >
                      Download invoice
                    </Button>
                    <Button
                      icon={<FileTextOutlined />}
                      disabled={!confirmedPayment?.razorpayUrl}
                      onClick={() => confirmedPayment?.razorpayUrl && window.open(confirmedPayment.razorpayUrl, "_blank", "noopener,noreferrer")}
                    >
                      {confirmedPayment?.razorpayUrl ? "View provider receipt" : "Provider receipt unavailable"}
                    </Button>
                    <Button
                      icon={<DashboardOutlined />}
                      onClick={() => {
                        navigate("/buyer/home");
                      }}
                    >
                      Return to dashboard
                    </Button>
                  </Flex>
                </Space>
                <Button
                  type="text"
                  size="small"
                  icon={<CloseOutlined />}
                  onClick={() => {
                    setDismissedSuccess(true);
                  }}
                />
              </Flex>
            </Card>
          ) : null}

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
                    <span>{basicTrialHistory ? "Basic free trial" : paidPlanCode ? "Current paid subscription" : "Current organization plan"}</span>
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
                  {paidPlanCode ? (
                    <Tag color="green" style={{ fontSize: 13, padding: "2px 10px" }}>
                      Subscription active
                    </Tag>
                  ) : activeBasicTrial ? (
                    <Tag color="green" style={{ fontSize: 13, padding: "2px 10px" }}>Trial active</Tag>
                  ) : expiredBasicTrial ? (
                    <Tag color="default" style={{ fontSize: 13, padding: "2px 10px" }}>Trial expired</Tag>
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
            {pendingPlanChange ? (
              <PendingChangeBanner
                pendingChange={pendingPlanChange}
                keyId={plansQuery.data?.keyId}
                canAuthorize={pendingPlanChangeQuery.data?.available === true}
                onWithdrawn={() => {
                  pendingPlanChangeQuery.refetch();
                  subscriptionQuery.refetch();
                }}
                onRefresh={() => {
                  pendingPlanChangeQuery.refetch();
                  subscriptionQuery.refetch();
                  invoicesQuery.refetch();
                  paymentsQuery.refetch();
                }}
                onCompleted={() => {
                  pendingPlanChangeQuery.refetch();
                  subscriptionQuery.refetch();
                  invoicesQuery.refetch();
                  paymentsQuery.refetch();
                }}
                notify={notify}
              />
            ) : null}

            {expiredBasicTrial ? (
              <Alert
                style={{ marginBottom: 20 }}
                type="warning"
                showIcon
                message="Basic free trial expired"
                description={`Your trial ended on ${formatDate(subscription.trialEndsAt)}. Trial access is suspended. No payment was required, and no automatic payment or paid conversion occurred.`}
              />
            ) : subscription?.status === "EXPIRED" ? (
              <ExpiredSubscriptionBanner
                planName={subscription.planName || subscription.planCode}
                onRenewClick={() => plansSectionRef.current?.scrollIntoView({ behavior: "smooth" })}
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
                  <div style={{ marginTop: 6 }}>
                    <Tag color={subscription?.paidAccessActive ? "green" : "cyan"} style={{ fontSize: 11, margin: 0 }}>
                      Procurement: {plannedProcurementTier} · {subscription?.paidAccessActive ? "active" : "planned"}
                    </Tag>
                  </div>
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Total Price (incl. GST)</Text>}
                    value={subscription?.amountMinor != null ? formatMoney(subscription.amountMinor, subscription.currency) : "—"}
                    valueStyle={{ fontSize: 18, fontWeight: 700 }}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {subGst ? `Taxable ${formatMoney(subGst.base, subscription?.currency)} + GST ${formatMoney(subGst.tax, subscription?.currency)}` : (subTaxRate ? "—" : "Tax: Calculated on invoice")}
                  </Text>
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Billing Term &amp; Cycles</Text>}
                    value={
                      providerCycleProgressAvailable
                        ? `${subscription.providerPaidCount} of ${subscription.providerTotalCount} cycles`
                        : subscription?.interval === "YEAR"
                          ? "Annual finite term"
                          : subscription?.interval === "MONTH"
                            ? "Monthly finite term"
                            : "—"
                    }
                    valueStyle={{ fontSize: 18, fontWeight: 700 }}
                    prefix={<ClockCircleOutlined style={{ fontSize: 16 }} />}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {subscription?.interval === "YEAR"
                      ? "Annual finite term (Non-renewing)"
                      : subscription?.interval === "MONTH"
                      ? "Monthly recurring finite term"
                      : "Base tier term"}
                  </Text>
                </Card>
              </Col>
              <Col xs={24} sm={12} lg={6}>
                <Card size="small" style={{ borderRadius: 10, background: "#fafafa", height: "100%", border: "1px solid #f0f0f0" }}>
                  <Statistic
                    title={<Text type="secondary" style={{ fontSize: 12 }}>Entitlement Status</Text>}
                    value={subscription?.paidAccessActive ? "Paid Access Active" : pending ? "Awaiting Payment" : "Base Plan"}
                    valueStyle={{
                      fontSize: 18,
                      fontWeight: 700,
                      color: subscription?.paidAccessActive ? "#389e0d" : pending ? "#d48806" : undefined,
                    }}
                    prefix={subscription?.paidAccessActive ? <CheckCircleOutlined style={{ color: "#389e0d" }} /> : undefined}
                  />
                  <Text type="secondary" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                    {subscription?.currentPeriodEnd ? `Active through ${formatDate(subscription.currentPeriodEnd)}` : "Standard base capabilities"}
                  </Text>
                </Card>
              </Col>
            </Row>}

            {activeBasicTrial ? <Descriptions size="small" bordered column={{ xs: 1, sm: 2, lg: 3 }}>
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
                <strong>{paidPlanCode ? `${paidEntitlementPlan?.name ?? paidPlanCode} (${paidPlanCode})` : "None (Base plan active)"}</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Billing interval">
                {subscription?.interval === "YEAR" ? "Annual (Finite 1 cycle)" : subscription?.interval === "MONTH" ? "Monthly (Finite 12 cycles)" : "Monthly"}
              </Descriptions.Item>
              <Descriptions.Item label="Total price (incl. GST)">
                <Text strong style={{ color: BRAND }}>
                  {subscription?.amountMinor != null
                    ? `${formatMoney(subscription.amountMinor, subscription.currency)} / ${subscription?.interval === "YEAR" ? "year" : "month"}`
                    : "—"}
                </Text>
              </Descriptions.Item>
              <Descriptions.Item label="Taxable value (excl. GST)">
                {subGst ? formatMoney(subGst.base, subscription.currency) : "—"}
              </Descriptions.Item>
              <Descriptions.Item label={subTaxRate ? `GST (${subTaxRate / 100}% — included)` : "GST"}>
                {subGst ? formatMoney(subGst.tax, subscription.currency) : (subTaxRate ? "—" : "Calculated on invoice")}
              </Descriptions.Item>
              <Descriptions.Item label="Subscription status">
                <Space>
                  <Tag color={statusColor(subscription?.status || "ACTIVE")}>
                    {subscription?.status || "ACTIVE"}
                  </Tag>
                  <Text type="secondary">
                    {customerStatus(subscription?.status || "ACTIVE")}
                  </Text>
                </Space>
              </Descriptions.Item>
              {subscription?.providerStatus ? (
                <Descriptions.Item label="Razorpay subscription status">
                  {customerStatus(subscription.providerStatus.toUpperCase())}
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
                {subscription?.interval === "YEAR" || subscription?.providerStatus === "completed" ? (
                  <Text type="secondary">None (Single-cycle finite term)</Text>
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
              <Descriptions.Item label="Authorized billing cycles">
                {providerCycleProgressAvailable
                  ? `${subscription.providerTotalCount} provider-authorized cycles`
                  : subscription?.interval === "YEAR"
                    ? "Annual finite term (provider count unavailable)"
                    : subscription?.interval === "MONTH"
                      ? "Monthly finite term (provider count unavailable)"
                      : "Finite approved term"}
              </Descriptions.Item>
              <Descriptions.Item label="Remaining billing cycles">
                {subscription?.paidAccessActive
                  ? providerCycleProgressAvailable
                    ? `${subscription.providerRemainingCount ?? Math.max(0, subscription.providerTotalCount - subscription.providerPaidCount)} remaining (${subscription.providerPaidCount} of ${subscription.providerTotalCount} paid); verified ${formatDateTime(subscription.providerSnapshotVerifiedAt)}`
                    : "Provider cycle count is not available yet"
                  : "—"}
              </Descriptions.Item>
              <Descriptions.Item label="Cancellation status">
                {subscription?.cancelAtPeriodEnd ? (
                  <Tag color="orange">Scheduled for {formatDate(subscription.currentPeriodEnd)}</Tag>
                ) : subscription?.interval === "YEAR" || subscription?.providerStatus === "completed" ? (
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
              <Descriptions.Item label="Procurement mapping">
                <Tag color="purple">{plannedProcurementTier ? `${plannedProcurementTier} · ${subscription?.paidAccessActive ? "active" : "planned"}` : "Not mapped"}</Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Provider reference">
                {subscription?.providerSubscriptionId ? (
                  <Text code>{subscription.providerSubscriptionId}</Text>
                ) : (
                  "—"
                )}
              </Descriptions.Item>
            </Descriptions>}

            {subscription?.paidAccessActive && paidPlanCode ? (
              <Alert
                style={{ marginTop: 16 }}
                type="info"
                showIcon
                message="Entitlement and Base Plan Distinction"
                description={`Your organization maintains its ${organizationPlan?.name ?? "base"} base plan record. The active ${paidEntitlementPlan?.name ?? paidPlanCode} subscription applies paid tier capabilities${plannedProcurementTier ? ` (${plannedProcurementTier} procurement mapping)` : ""} for the duration of the authorized billing period.`}
              />
            ) : null}
          </Card>

          {canManageBilling && subscription?.paidAccessActive && <SyntheticUpgradePanel />}

          <Card title="Feature and usage summary" style={{ borderRadius: 14 }} loading={usageQuery.isLoading}>
            {usageRequiresPaidAccess ? (
              <Alert
                type="info"
                showIcon
                message="Usage details require active billing access"
                description={
                  pending
                    ? "This subscription is awaiting authorization. Usage and paid features remain unavailable until payment is verified; no new checkout is needed for this pending subscription."
                    : "An active subscription or approved trial is required to view paid feature usage. Existing entitlements are unchanged."
                }
              />
            ) : (
              <>
                <Descriptions size="small" column={{ xs: 1, sm: 2, lg: 4 }} bordered>
                  <Descriptions.Item label="Vendors">{usageQuery.data?.usage?.vendors ?? "—"} / {usageQuery.data?.plan?.limits?.maxVendors ?? "Unlimited"}</Descriptions.Item>
                  <Descriptions.Item label="Employees">{usageQuery.data?.usage?.employees ?? "—"} / {usageQuery.data?.plan?.limits?.maxEmployees ?? "Unlimited"}</Descriptions.Item>
                  <Descriptions.Item label="Super admins">{usageQuery.data?.usage?.superAdmins ?? "—"} / {usageQuery.data?.plan?.limits?.maxSuperAdmins ?? "Unlimited"}</Descriptions.Item>
                  <Descriptions.Item label="Published Buyer RFQs this month">{usageQuery.data?.usage?.monthlyBids ?? "—"} / {usageQuery.data?.plan?.limits?.monthlyBidLimit ?? "Unlimited"}</Descriptions.Item>
                  <Descriptions.Item label="RFQs remaining this month">{usageQuery.data?.remaining?.monthlyBids ?? "Unlimited"}</Descriptions.Item>
                  <Descriptions.Item label="Next RFQ quota reset">{formatDate(usageQuery.data?.monthlyBidWindow?.resetAt)}</Descriptions.Item>
                </Descriptions>
                <Row gutter={[8, 8]} style={{ marginTop: 16 }}>
                  {featureRows.map((feature) => {
                    const normalizedKey = feature.key.replace(/^feature/, "");
                    const sessionKey = normalizedKey.charAt(0).toLowerCase() + normalizedKey.slice(1);
                    const enabled = (usageQuery.data?.plan?.features?.[feature.key] ?? usageQuery.data?.plan?.features?.[sessionKey]) === true;
                    return (
                      <Col xs={24} sm={12} lg={8} key={feature.key}>
                        <Flex align="center" gap={8}>
                          <Tag color={enabled ? "green" : "default"}>{enabled ? "Included" : "Not included"}</Tag>
                          <Text>{feature.label}</Text>
                        </Flex>
                      </Col>
                    );
                  })}
                </Row>
              </>
            )}
          </Card>

          {/* ─────────────────────────────────────────────────────────────────
              2. AVAILABLE PLANS AND PRICING
             ───────────────────────────────────────────────────────────────── */}
          <div id="billing-plans-section" ref={plansSectionRef} data-testid="billing-plans-section" style={{ scrollMarginTop: 88 }}>
          <Card
            title={
              <Flex justify="space-between" align="center" wrap="wrap" gap={8}>
                <Title level={5} style={{ margin: 0 }}>
                  2. Available plans and pricing
                </Title>
              </Flex>
            }
            extra={
              approvedIntervals.length > 1 ? (
                <Radio.Group
                  value={approvedIntervals.includes(interval) ? interval : approvedIntervals[0]}
                  onChange={(event) => setInterval(event.target.value)}
                  buttonStyle="solid"
                  aria-label="Billing interval"
                >
                  {approvedIntervals.includes("MONTH") ? <Radio.Button value="MONTH">Monthly</Radio.Button> : null}
                  {approvedIntervals.includes("YEAR") ? <Radio.Button value="YEAR">Annual</Radio.Button> : null}
                </Radio.Group>
              ) : null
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
                <Row gutter={[16, 16]}>
                  {customerPlans.map((plan) => (
                    <Col xs={24} md={12} xl={8} key={plan.code}>
                      <PlanCard
                        plan={plan}
                        interval={interval}
                        canManageBilling={canManageBilling}
                        checkoutAvailable={
                          plansQuery.data?.capabilities?.checkout === true &&
                          plansQuery.data?.checkoutAvailable === true &&
                          !subscriptionQuery.isError
                        }
                        hasCurrentSubscription={activeSubscriptionExists}
                        isTrialing={subscription?.status === "TRIALING"}
                        onCheckout={reviewCheckout}
                        onPlanChange={handleOpenPlanChange}
                        currentPlanCode={currentPlanCode}
                        currentInterval={currentPlanInterval}
                        onStartTrial={handleOpenTrial}
                        onContactSales={handleOpenContactSales}
                        trialBusy={trialLoading}
                        busy={checkoutLoading}
                        selected={plan.code === selectedPlanCode}
                      />
                    </Col>
                  ))}
                </Row>
              ) : (
                <Empty description="No active public plans are configured." />
              )}

              <PlanComparisonTable plans={plansQuery.data?.plans} />
            </Space>
          </Card>
          </div>

          {/* ─────────────────────────────────────────────────────────────────
              3. SUBSCRIPTION MANAGEMENT
             ───────────────────────────────────────────────────────────────── */}
          {!basicTrialHistory ? <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                3. Subscription management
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
                        Your <strong>{paidEntitlementPlan?.name ?? paidPlanCode} ({subscription?.interval === "YEAR" ? "Annual" : "Finite Term"})</strong> subscription was authorized for a single finite billing cycle. Full platform access, features, and your <strong>{plannedProcurementTier}</strong> procurement mapping remain active through <strong>{formatDate(subscription?.currentPeriodEnd)}</strong>.
                      </Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        No recurring renewal charges will occur at period end, so cancellation is neither needed nor applicable.
                      </Text>
                    </Space>
                  }
                />
              ) : subscription?.cancelAtPeriodEnd ? (
                <Alert
                  type="warning"
                  showIcon
                  message="Cancellation scheduled"
                  description={`Your ${paidEntitlementPlan?.name ?? "subscription"} is scheduled for cancellation at the end of the current period on ${formatDate(subscription?.currentPeriodEnd)}. Your paid access and ${plannedProcurementTier} Procurement tier remain fully active until that date. No further renewal charges will occur.`}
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
                          Your <strong>{paidEntitlementPlan?.name ?? paidPlanCode} ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"})</strong> subscription is active through <strong>{formatDate(subscription?.currentPeriodEnd)}</strong>. Under approved period-end terms, cancellation requests take effect at the conclusion of the billing cycle. Features and entitlements continue without interruption until the period end.
                        </>
                      ) : (
                        <>
                          No active paid subscription yet. Select an eligible plan above to begin; under approved period-end terms, future cancellation requests take effect at the conclusion of the billing cycle.
                        </>
                      )}
                    </Paragraph>
                  </div>
                  {canManageBilling && ["ACTIVE", "PAST_DUE"].includes(subscription?.status) && !subscription?.cancelAtPeriodEnd ? (
                    <Button danger onClick={() => setCancelModalOpen(true)}>
                      Schedule Period-End Cancellation
                    </Button>
                  ) : null}
                </Flex>
              )}

              <Descriptions size="small" column={{ xs: 1, sm: 2 }}>
                <Descriptions.Item label="Cancellation effective timing">
                  Period end ({formatDate(subscription?.currentPeriodEnd)})
                </Descriptions.Item>
                <Descriptions.Item label="Mid-cycle plan switching">
                  {subscription?.paidAccessActive && subscription?.planCode === "BASIC"
                    ? "Upward upgrades available via prorated replacement"
                    : "Disabled during active finite subscription"}
                </Descriptions.Item>
                <Descriptions.Item label="Proration treatment">
                  {subscription?.paidAccessActive && subscription?.planCode === "BASIC"
                    ? "Unused time credited toward Business upgrade"
                    : "None (Full access through paid period)"}
                </Descriptions.Item>
                <Descriptions.Item label="Data retention after period end">
                  Indefinite (Base organization data and vendor records retained)
                </Descriptions.Item>
              </Descriptions>
            </Space>
          </Card> : null}

          {/* ─────────────────────────────────────────────────────────────────
              4. PAYMENT HISTORY
             ───────────────────────────────────────────────────────────────── */}
          <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                Payment history
              </Title>
            }
            style={{ borderRadius: 14 }}
          >
            <Table
              rowKey="id"
              size={screens.md ? "middle" : "small"}
              columns={paymentColumns}
              dataSource={paymentsQuery.data?.items ?? []}
              loading={paymentsQuery.isLoading || paymentsQuery.isFetching}
              pagination={false}
              scroll={{ x: 950 }}
              locale={{ emptyText: "No recorded payments." }}
            />
            {paymentsQuery.data?.total > 10 ? (
              <Pagination
                style={{ marginTop: 16, textAlign: "right" }}
                current={Math.floor(paymentOffset / 10) + 1}
                pageSize={10}
                total={paymentsQuery.data.total}
                onChange={(page) => setPaymentOffset((page - 1) * 10)}
                showSizeChanger={false}
              />
            ) : null}
          </Card>

          {/* ─────────────────────────────────────────────────────────────────
              5. INVOICE HISTORY
             ───────────────────────────────────────────────────────────────── */}
          <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                Invoice history
              </Title>
            }
            style={{ borderRadius: 14 }}
          >
            <Alert
              style={{ marginBottom: 14 }}
              type="info"
              showIcon
              message="Only issued invoice PDFs can be downloaded"
              description="A download action appears after an invoice PDF has been securely stored and issued. Draft or unissued invoice records do not have a downloadable document."
            />
            <Table
              rowKey="id"
              size={screens.md ? "middle" : "small"}
              columns={invoiceColumns}
              dataSource={invoiceHistoryRows}
              loading={invoicesQuery.isLoading || invoicesQuery.isFetching}
              pagination={false}
              scroll={{ x: 1200 }}
              locale={{ emptyText: "No invoice records." }}
            />
            {invoicesQuery.data?.total > 10 ? (
              <Pagination
                style={{ marginTop: 16, textAlign: "right" }}
                current={Math.floor(invoiceOffset / 10) + 1}
                pageSize={10}
                total={invoicesQuery.data.total}
                onChange={(page) => setInvoiceOffset((page - 1) * 10)}
                showSizeChanger={false}
              />
            ) : null}
          </Card>

          {/* ─────────────────────────────────────────────────────────────────
              6. SUBSCRIPTION ACTIVITY / HISTORY
             ───────────────────────────────────────────────────────────────── */}
          <Card
            title={
              <Title level={5} style={{ margin: 0 }}>
                Subscription history
              </Title>
            }
            style={{ borderRadius: 14 }}
          >
            <Row gutter={[24, 24]}>
              <Col xs={24} lg={10}>
                <Title level={5} style={{ marginBottom: 16 }}>
                  Timeline of Events
                </Title>
                <Timeline
                  items={formattedTimeline.map((item) => ({
                    color: item.dotColor,
                    children: (
                      <div>
                        <Text strong style={{ fontSize: 13 }}>{item.title}</Text>
                        <div style={{ fontSize: 12, color: "#666" }}>{item.desc}</div>
                        <div style={{ fontSize: 11, color: "#999", marginTop: 2 }}>{item.dateTime}</div>
                      </div>
                    ),
                  }))}
                />
              </Col>
              <Col xs={24} lg={14}>
                <Title level={5} style={{ marginBottom: 16 }}>
                  Detailed Audit Log
                </Title>
                <Table
                  rowKey="id"
                  size="small"
                  columns={historyColumns}
                  dataSource={subscriptionQuery.data?.history?.items ?? []}
                  loading={subscriptionQuery.isFetching}
                  pagination={false}
                  scroll={{ x: 550 }}
                  locale={{ emptyText: "No recorded subscription changes." }}
                />
                {subscriptionQuery.data?.history?.total > 10 ? (
                  <Pagination
                    style={{ marginTop: 16, textAlign: "right" }}
                    current={Math.floor(historyOffset / 10) + 1}
                    pageSize={10}
                    total={subscriptionQuery.data.history.total}
                    onChange={(page) => setHistoryOffset((page - 1) * 10)}
                    showSizeChanger={false}
                  />
                ) : null}
              </Col>
            </Row>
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
          okText={plansQuery.data?.sandbox ? "Continue to test checkout" : "Continue to Razorpay test checkout"}
          confirmLoading={checkoutLoading}
          okButtonProps={{
            disabled:
              !checkoutPreviewTarget?.price?.checkoutAvailable ||
              plansQuery.data?.capabilities?.checkout !== true ||
              !canManageBilling ||
              activeSubscriptionExists,
          }}
          destroyOnClose
        >
          {checkoutPreviewTarget ? (
            <Space direction="vertical" size={12} style={{ width: "100%" }}>
              <Alert
                type="info"
                showIcon
                message={`${formatMoney(checkoutPreviewTarget?.price?.amountMinor, checkoutPreviewTarget?.price?.currency)} per ${checkoutPreviewTarget?.price?.interval === "MONTH" ? "month" : "year"}`}
                description="You will review and authorize payment on the official Razorpay test checkout page."
              />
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
                    Tax treatment: GST will be calculated and applied at checkout according to approved jurisdiction policy.
                  </Text>
                </div>
              )}
              <Text type="secondary" style={{ fontSize: 12 }}>
                Payment receipt and GST invoice document will be accessible in Invoice history immediately after payment verification.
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
                    <Descriptions.Item label={`GST (${selectedPayment.taxRateBasisPoints / 100}% — included)`}>
                      {formatMoney(splitGst(selectedPayment.amountMinor, selectedPayment.taxRateBasisPoints)?.tax, selectedPayment.currency)}
                    </Descriptions.Item>
                  </>
                ) : (
                  <Descriptions.Item label="Tax breakdown">
                    {selectedPayment.invoiceNumber ? "Itemized on issued invoice" : "Pending invoice issuance"}
                  </Descriptions.Item>
                )}
                <Descriptions.Item label="Linked Subscription ID">
                  <Text code>{selectedPayment.subscriptionId || subscription?.providerSubscriptionId || "—"}</Text>
                </Descriptions.Item>
                <Descriptions.Item label="BID MI Invoice">
                  {selectedPayment.invoiceNumber ? (
                    <Space size={6}>
                      <Text strong>{selectedPayment.invoiceNumber}</Text>
                      <Tag color={statusColor(selectedPayment.invoiceStatus)}>{selectedPayment.invoiceStatus || "ISSUED"}</Tag>
                    </Space>
                  ) : selectedPayment.status === "SUCCEEDED" ? (
                    <Tag color="gold">Pending issuance</Tag>
                  ) : (
                    <Text type="secondary">Unavailable</Text>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="Razorpay Invoice / Receipt">
                  {selectedPayment.razorpayInvoiceId ? (
                    <Space size={6} wrap>
                      <Text code>{selectedPayment.razorpayInvoiceId}</Text>
                      {selectedPayment.razorpayInvoiceStatus ? (
                        <Tag color="blue">{String(selectedPayment.razorpayInvoiceStatus).toUpperCase()} · Payment Receipt (Non-GST)</Tag>
                      ) : null}
                    </Space>
                  ) : (
                    <Text type="secondary">Unavailable</Text>
                  )}
                </Descriptions.Item>
              </Descriptions>
            </Space>
          ) : null}
        </Modal>

        {/* ─────────────────────────────────────────────────────────────────
            ENTERPRISE CONTACT SALES MODAL
           ───────────────────────────────────────────────────────────────── */}
        <Modal
          title={
            <Flex align="center" gap={8}>
              <SafetyCertificateOutlined style={{ color: BRAND, fontSize: 20 }} />
              <span>Contact Enterprise Sales</span>
            </Flex>
          }
          open={contactSalesOpen}
          onCancel={() => setContactSalesOpen(false)}
          footer={null}
          destroyOnClose
        >
          <Paragraph type="secondary" style={{ marginTop: 8 }}>
            Tell us about your organization’s procurement requirements. Our enterprise sales team will prepare a custom proposal and reach out within 1 business day.
          </Paragraph>
          <Form
            form={contactSalesForm}
            layout="vertical"
            onFinish={handleContactSalesSubmit}
            initialValues={{
              plan: "ENTERPRISE",
              interval: interval === "YEAR" ? "Annual" : "Monthly",
            }}
          >
            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="organization"
                  label="Organization Name"
                  rules={[{ required: true, message: "Please enter your organization name" }]}
                >
                  <Input placeholder="Company / Organization name" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="contactName"
                  label="Contact Person"
                  rules={[{ required: true, message: "Please enter your name" }]}
                >
                  <Input placeholder="Full name" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item
                  name="email"
                  label="Business Email"
                  rules={[
                    { required: true, message: "Please enter business email" },
                    { type: "email", message: "Enter a valid email" },
                  ]}
                >
                  <Input placeholder="name@company.com" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="phone" label="Phone Number (Optional)">
                  <Input placeholder="+91 98765 43210" />
                </Form.Item>
              </Col>
            </Row>

            <Row gutter={16}>
              <Col xs={24} sm={12}>
                <Form.Item name="plan" label="Selected Plan">
                  <Select
                    disabled
                    options={[{ label: "Enterprise Plan (Complete Automation)", value: "ENTERPRISE" }]}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12}>
                <Form.Item name="interval" label="Billing Interval">
                  <Select
                    options={[
                      { label: "Monthly — ₹35,400 / month (incl. GST)", value: "Monthly" },
                      { label: "Annual — ₹424,800 / year (incl. GST)", value: "Annual" },
                    ]}
                  />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item
              name="message"
              label="Requirements or Message"
              rules={[
                { required: true, message: "Please share a brief note about your requirements" },
                { min: 10, message: "Message must be at least 10 characters" },
              ]}
            >
              <TextArea
                rows={3}
                placeholder="Number of vendors, estimated RFP/tender volume, custom integrations needed..."
              />
            </Form.Item>

            <Flex justify="flex-end" gap={8} style={{ marginTop: 16 }}>
              <Button onClick={() => setContactSalesOpen(false)}>Cancel</Button>
              <Button type="primary" htmlType="submit" loading={enterpriseInquiryLoading}>
                Submit Enterprise Enquiry
              </Button>
            </Flex>
          </Form>
        </Modal>

        {/* ─────────────────────────────────────────────────────────────────
            CANCELLATION CONFIRMATION MODAL
           ───────────────────────────────────────────────────────────────── */}
        <Modal
          title={
            <Flex align="center" gap={8}>
              <WarningOutlined style={{ color: "#faad14", fontSize: 18 }} />
              <span>{pending ? "Cancel Pending Checkout Order" : "Schedule Subscription Cancellation"}</span>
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
                  await requestCancellation({ idempotencyKey: key }).unwrap();
                  notify("info", {
                    message: pending ? "Pending Order Cancelled" : "Cancellation Scheduled",
                    description: pending
                      ? "The pending subscription authorization has been cancelled. You can choose a new plan anytime."
                      : `Your cancellation is confirmed and will take effect on ${formatDate(subscription?.currentPeriodEnd)}. Access continues until then.`,
                  });
                  setCancelModalOpen(false);
                  await Promise.all([subscriptionQuery.refetch(), plansQuery.refetch()]);
                } catch (error) {
                  notify("error", {
                    message: "Cancellation Failed",
                    description: error?.data?.message || "Cancellation could not be scheduled. Contact support.",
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
                  pending
                    ? "Pending checkout will be cancelled immediately"
                    : "Paid access continues until the end of your billing period"
                }
                description={
                  pending
                    ? "This will cancel the pending checkout order. No payment was charged, and your organization will remain on the current base plan."
                    : `Your subscription will remain fully active with all features until ${formatDate(subscription?.currentPeriodEnd)}. On that date, paid access will conclude and no renewal charges will occur.`
                }
              />
            )}
            <Descriptions size="small" bordered column={1}>
              <Descriptions.Item label="Plan">
                <strong>{subscription?.planName || subscription?.planCode} ({subscription?.interval === "YEAR" ? "Annual" : "Monthly"})</strong>
              </Descriptions.Item>
              <Descriptions.Item label="Effective Timing">
                {pending ? "Immediate (Pending order voided)" : `Period-End (${formatDate(subscription?.currentPeriodEnd)})`}
              </Descriptions.Item>
              <Descriptions.Item label="Refund Policy">
                Payments already captured for the current cycle are non-refundable; you retain full access for the duration of the paid term.
              </Descriptions.Item>
            </Descriptions>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {pending
                ? "Are you sure you want to void this checkout? You can initiate a new checkout anytime."
                : "Are you sure you want to schedule cancellation? You can continue using all features until the end of your billing period."}
            </Text>
          </Space>
        </Modal>

        <PlanChangeModal
          open={planChangeModal.open}
          onClose={() => setPlanChangeModal({ open: false, targetPlan: null, targetPrice: null })}
          currentPlan={plans.find((p) => p.code === currentPlanCode) || { name: currentPlanCode, code: currentPlanCode }}
          currentInterval={subscription?.interval || interval}
          targetPlan={planChangeModal.targetPlan}
          targetPrice={planChangeModal.targetPrice}
          subscription={subscription}
          onSuccess={async () => {
            await Promise.all([
              pendingPlanChangeQuery.refetch(),
              subscriptionQuery.refetch(),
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
  return (
    <BillingErrorBoundary>
      <BillingPortalInner />
    </BillingErrorBoundary>
  );
}

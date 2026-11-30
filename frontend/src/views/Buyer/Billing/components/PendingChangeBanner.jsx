import React, { useState } from "react";
import { Alert, Space, Typography, Button, Popconfirm } from "antd";
import {
  ClockCircleOutlined,
  CloseCircleOutlined,
  CheckCircleOutlined,
  CalendarOutlined,
  CreditCardOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import {
  useWithdrawBillingPlanChangeMutation,
  useAuthorizeBillingPlanChangeMutation,
  useConfirmBillingPlanChangeMutation,
} from "@/redux/api/billingApi";
import { getPlanChangePaymentUiState } from "./planChangePaymentStatus.mjs";

const { Text } = Typography;

function formatInterval(interval) {
  return interval === "YEAR" ? "Annual" : "Monthly";
}

function loadRazorpayCheckout() {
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

function safeNotify(notify, type, title, description) {
  if (!notify) return;
  try {
    notify(type, { message: title, description });
  } catch {
    try {
      notify(type, title, description);
    } catch {}
  }
}

export function PendingChangeBanner({
  pendingChange,
  keyId,
  onWithdrawn,
  onCompleted,
  onRefresh,
  notify,
  canAuthorize = false,
}) {
  const [withdrawChange, { isLoading: isWithdrawing }] = useWithdrawBillingPlanChangeMutation();
  const [authorizePlanChange, { isLoading: isAuthorizing }] = useAuthorizeBillingPlanChangeMutation();
  const [confirmPlanChange, { isLoading: isConfirming }] = useConfirmBillingPlanChangeMutation();
  const [processingPayment, setProcessingPayment] = useState(false);

  if (!pendingChange) return null;

  const paymentUiState = getPlanChangePaymentUiState(pendingChange.paymentOperation, canAuthorize, pendingChange.status);

  const handleWithdraw = async () => {
    try {
      await withdrawChange(pendingChange.id).unwrap();
      safeNotify(notify, "success", "Request Withdrawn", "Your plan change request has been withdrawn. Existing plan remains unchanged.");
      if (onWithdrawn) onWithdrawn();
    } catch (err) {
      const msg = err?.data?.message || err?.message || "Failed to withdraw plan change request.";
      safeNotify(notify, "error", "Withdrawal Error", msg);
    }
  };

  const handleAuthorizeAndPay = async () => {
    if (!paymentUiState.canAuthorize) return;
    try {
      setProcessingPayment(true);
      const authData = await authorizePlanChange(pendingChange.id).unwrap();

      if (!authData?.providerOrder) {
        // Non-payable change (e.g. administrative entitlement change or scheduled)
        safeNotify(notify, "success", "Plan Change Authorized", "Plan change authorization established.");
        if (onCompleted) onCompleted();
        return;
      }

      const activeKeyId = keyId || window.RAZORPAY_KEY_ID || "rzp_test_placeholder";
      const RazorpayCtor = await loadRazorpayCheckout();

      if (!RazorpayCtor) {
        safeNotify(notify, "error", "Checkout Script Unavailable", "Unable to load the secure Razorpay checkout script. Please check your network connection.");
        setProcessingPayment(false);
        return;
      }

      const options = {
        key: activeKeyId,
        order_id: authData.providerOrder.id,
        amount: authData.providerOrder.amount,
        currency: authData.providerOrder.currency,
        name: "BID MI",
        description: `Upgrade to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)})`,
        handler: async (paymentResponse) => {
          try {
            await confirmPlanChange({
              requestId: pendingChange.id,
              payment: {
                paymentId: paymentResponse.razorpay_payment_id,
                orderId: paymentResponse.razorpay_order_id,
                signature: paymentResponse.razorpay_signature,
                amountMinor: authData.providerOrder.amount,
                currency: authData.providerOrder.currency,
              },
            }).unwrap();

            safeNotify(
              notify,
              "success",
              "Plan Upgrade Activated",
              `Your subscription has been successfully upgraded to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}). Entitlements are active.`
            );
            if (onCompleted) onCompleted();
          } catch (confirmErr) {
            // A checkout callback may follow a capture even when confirmation fails
            // or the network response is lost. Never invite a second payment here.
            safeNotify(
              notify,
              "warning",
              "Payment Verification Pending",
              "Your payment may have been received. Check your billing status or contact support before trying another payment."
            );
            if (onCompleted) onCompleted();
          } finally {
            setProcessingPayment(false);
          }
        },
        modal: {
          ondismiss: () => {
            safeNotify(notify, "info", "Payment Dismissed", "Plan change checkout was closed. You can complete authorization whenever you are ready.");
            setProcessingPayment(false);
          },
        },
      };

      const rzp = new RazorpayCtor(options);
      rzp.on("payment.failed", (resp) => {
        const errorDesc = resp?.error?.description || "Payment authorization failed. Please try again or use another payment method.";
        safeNotify(notify, "error", "Payment Failed", errorDesc);
        setProcessingPayment(false);
      });
      rzp.open();
    } catch (err) {
      const msg = err?.data?.message || err?.message || "Failed to authorize plan change payment.";
      safeNotify(notify, "error", "Authorization Failed", msg);
      setProcessingPayment(false);
    }
  };

  const requestedDate = pendingChange.createdAt
    ? new Date(pendingChange.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
    : "recently";

  let title = "Plan Change Request Pending Review";
  let description = `Requested switch from ${pendingChange.currentPlanCode} (${formatInterval(pendingChange.currentInterval)}) to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}) on ${requestedDate}. Your current subscription remains active during administrative review.`;
  let alertType = "warning";
  let icon = <ClockCircleOutlined />;
  let showPayButton = false;

  if (pendingChange.status === "APPROVED" || pendingChange.status === "AWAITING_AUTHORIZATION") {
    title = "Plan Change Request Approved (Payment Authorization Required)";
    description = `Your request to switch to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}) is approved. Complete payment authorization to activate your upgrade.`;
    alertType = "info";
    showPayButton = paymentUiState.canAuthorize;
  } else if (pendingChange.status === "SCHEDULED") {
    title = "Plan Downgrade Scheduled";
    description = `Your switch to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}) is scheduled. Existing higher-tier benefits remain active until the end of your current paid billing period.`;
    alertType = "info";
    icon = <CalendarOutlined />;
  } else if (pendingChange.status === "PAYMENT_PENDING") {
    title = "Payment Authorization Pending";
    description = `Awaiting payment confirmation for your switch to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}).`;
    alertType = "warning";
    showPayButton = paymentUiState.canAuthorize;
  } else if (pendingChange.status === "RECONCILIATION_REQUIRED") {
    const isManualReview =
      pendingChange.failureReason?.toLowerCase().includes("manual") ||
      pendingChange.failureReason?.toLowerCase().includes("administrative") ||
      pendingChange.requiresManualReview;
    title = isManualReview ? "Manual Review Required" : "Payment Verification Pending";
    description =
      "Your plan change payment is undergoing verification by our billing operations team. Please do not re-attempt payment. " +
      "If unresolved within 24 hours, please contact support with your payment reference.";
    alertType = "warning";
    showPayButton = false; // Do NOT show Pay button — prevents duplicate charges
  } else if (pendingChange.status === "EXECUTED" || pendingChange.status === "COMPLETED") {
    title = "Plan Change Completed";
    description = `Your subscription has transitioned to ${pendingChange.targetPlanCode} (${formatInterval(pendingChange.targetInterval)}).`;
    alertType = "success";
    icon = <CheckCircleOutlined />;
  }

  if (paymentUiState.kind === "RECONCILIATION") {
    title = "Payment Verification Pending";
    description = "We are checking the payment and subscription status. Do not authorize another payment while this check is unresolved.";
    alertType = "warning";
    showPayButton = false;
  } else if (paymentUiState.kind === "PROCESSING") {
    title = "Upgrade Status Processing";
    description = "Payment or provider confirmation is still processing. Your existing subscription remains in place until verification completes.";
    alertType = "warning";
    showPayButton = false;
  } else if (paymentUiState.kind === "REVIEW") {
    title = "Upgrade Requires Status Review";
    description = "The previous authorization is no longer available for reuse. Refresh the status before taking another action; do not retry payment from this page.";
    alertType = "warning";
    showPayButton = false;
  } else if (!canAuthorize && (pendingChange.status === "APPROVED" || pendingChange.status === "AWAITING_AUTHORIZATION" || pendingChange.status === "PAYMENT_PENDING")) {
    title = "Upgrade Authorization Unavailable";
    description = "Payment authorization is currently disabled. Your existing subscription remains active and no payment has been started.";
    alertType = "info";
    showPayButton = false;
  }

  const isBusy = isWithdrawing || isAuthorizing || isConfirming || processingPayment;

  return (
    <Alert
      type={alertType}
      showIcon
      icon={icon}
      message={
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <div>
            <Text strong>{title}</Text>
            <div style={{ fontSize: 13, marginTop: 2 }}>{description}</div>
          </div>
          <Space size="middle">
            {(paymentUiState.canRefresh || pendingChange.status === "RECONCILIATION_REQUIRED") && onRefresh && (
              <Button
                size="small"
                icon={<ReloadOutlined />}
                onClick={onRefresh}
                data-testid="refresh-plan-change-status"
              >
                Refresh Status
              </Button>
            )}
            {showPayButton && (
              <Button
                type="primary"
                size="small"
                icon={<CreditCardOutlined />}
                loading={isAuthorizing || isConfirming || processingPayment}
                disabled={isBusy}
                onClick={handleAuthorizeAndPay}
                data-testid="authorize-plan-change-button"
              >
                Authorize & Complete Upgrade
              </Button>
            )}
            {paymentUiState.canWithdraw && pendingChange.status !== "EXECUTED" && pendingChange.status !== "COMPLETED" && (
              <Popconfirm
                title="Withdraw Plan Change Request"
                description="Are you sure you want to withdraw this plan change request? Your current plan will remain intact."
                okText="Yes, Withdraw"
                cancelText="Keep Request"
                onConfirm={handleWithdraw}
                okButtonProps={{ danger: true, loading: isWithdrawing }}
                disabled={isBusy}
              >
                <Button size="small" danger icon={<CloseCircleOutlined />} loading={isWithdrawing} disabled={isBusy}>
                  Withdraw Request
                </Button>
              </Popconfirm>
            )}
          </Space>
        </div>
      }
      style={{ marginBottom: 16, borderRadius: 8 }}
    />
  );
}

export default PendingChangeBanner;

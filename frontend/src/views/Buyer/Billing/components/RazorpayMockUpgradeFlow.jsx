import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Button, Card, Descriptions, Space, Spin, Tag, Typography } from "antd";
import {
  useCompleteRazorpayMockAuthorizationMutation,
  useCreateRazorpayMockUpgradeQuoteMutation,
  useAbandonRazorpayMockUpgradeCheckoutMutation,
  useExecuteRazorpayMockUpgradeMutation,
  useGetLatestRazorpayMockUpgradeOperationQuery,
  useGetRazorpayMockUpgradeOperationQuery,
  useReconcileRazorpayMockUpgradeOperationMutation,
  useRecordRazorpayMockUpgradeConsentMutation,
} from "@redux/api/billingApi";

const { Text } = Typography;

function formatInrFromPaise(paise) {
  if (typeof paise !== "number" || !Number.isFinite(paise)) return "—";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

function formatIndianDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  }).format(date);
}

const STORAGE_KEY_PREFIX = "bidmi_rzp_mock_upgrade_op_";
const ONE_CHECKOUT_STRATEGY = "ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL";

const UPGRADE_STATUS_LABEL = {
  COMPLETED: "Upgrade complete",
  RECONCILIATION_REQUIRED: "Unable to complete",
  REPLACEMENT_CREATED: "Waiting for payment",
  ACCEPTED: "Waiting for payment",
  AWAITING_AUTHORIZATION: "Waiting for payment",
  AWAITING_PAYMENT: "Confirming payment",
  PAYMENT_CAPTURED: "Finalizing upgrade",
  CANCELLATION_PENDING: "Finalizing upgrade",
  SOURCE_CANCELLED: "Finalizing upgrade",
};

function friendlyUpgradeError(code) {
  switch (code) {
    case "SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN":
      return "Your current subscription isn't active with Razorpay right now (for example, if cancellation is scheduled). Please renew or keep your current plan first, or schedule this upgrade for renewal.";
    case "SOURCE_CANCELLATION_NOT_CONFIRMED_BY_PROVIDER":
    case "SOURCE_CANCELLATION_AMBIGUOUS":
      return "We're still confirming cancellation of your previous plan with Razorpay. Please check your status in a moment—no extra payment is needed.";
    case "QUOTE_CONSENT_EXPIRED_EVIDENCE_STALE_OR_SUBSCRIPTION_CHANGED":
      return "Your subscription details changed before checkout started. Please close this dialog and try again.";
    case "CAPTURED_PAYMENT_RECORD_MISSING":
      return "We're still verifying your payment with Razorpay. Please check your billing status shortly.";
    default:
      return "We couldn't complete this upgrade right now. Please check your billing status or try again.";
  }
}

export function RazorpayMockUpgradeFlow({
  organizationId = "default",
  destinationPlanCode = "BUSINESS",
  destinationInterval = "MONTH",
  executionClass: configuredExecutionClass,
  onCompleted,
  openCheckoutHarness: propOpenCheckoutHarness,
}) {
  const openCheckoutHarness =
    propOpenCheckoutHarness ??
    (import.meta.env.MODE !== "production" ? globalThis.__BIDMI_RZP_MOCK_CHECKOUT_HARNESS__ : undefined);
  const storageKey = `${STORAGE_KEY_PREFIX}${organizationId}_${destinationPlanCode}_${destinationInterval}`;
  const [operationId, setOperationId] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) || null;
    } catch {
      return null;
    }
  });
  const [quote, setQuote] = useState(null);
  const [quoteAttempt, setQuoteAttempt] = useState(0);
  const [consentRecorded, setConsentRecorded] = useState(false);
  const quoteRequested = useRef(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const completionHandled = useRef(false);

  // Stable idempotency keys per quote/consent/execution lifecycle
  const quoteIdempotencyKey = useMemo(
    () => globalThis.crypto?.randomUUID?.() ?? `rzp-mock-quote-${Date.now()}`,
    [destinationPlanCode, destinationInterval, quoteAttempt],
  );
  const consentIdempotencyKey = useMemo(
    () => (quote?.id ? `rzp-mock-consent-${quote.id}` : ""),
    [quote?.id],
  );
  const executeIdempotencyKey = useMemo(
    () => (quote?.id ? `rzp-mock-exec-${quote.id}` : ""),
    [quote?.id],
  );

  const [createQuote, quoteState] = useCreateRazorpayMockUpgradeQuoteMutation();
  const [recordConsent, consentState] = useRecordRazorpayMockUpgradeConsentMutation();
  const [executeUpgrade, executeState] = useExecuteRazorpayMockUpgradeMutation();
  const [completeAuth, authState] = useCompleteRazorpayMockAuthorizationMutation();
  const [reconcileOp, reconcileState] = useReconcileRazorpayMockUpgradeOperationMutation();
  const [abandonUpgradeCheckout] = useAbandonRazorpayMockUpgradeCheckoutMutation();

  const latestOperationQuery = useGetLatestRazorpayMockUpgradeOperationQuery(undefined, {
    skip: Boolean(operationId),
    refetchOnMountOrArgChange: true,
  });

  const latestOp = latestOperationQuery.data;
  const hasResumableLatest = Boolean(
    latestOp?.operationId &&
      latestOp.status !== "COMPLETED" &&
      latestOp.status !== "FAILED" &&
      latestOp.snapshot?.destinationPlanCode === destinationPlanCode &&
      (!latestOp.snapshot?.destinationInterval || latestOp.snapshot?.destinationInterval === destinationInterval),
  );

  useEffect(() => {
    if (!operationId && hasResumableLatest && latestOp?.operationId) {
      setOperationId(latestOp.operationId);
    }
  }, [operationId, hasResumableLatest, latestOp?.operationId]);

  const operationQuery = useGetRazorpayMockUpgradeOperationQuery(operationId, {
    skip: !operationId,
    // Provider webhooks and the reconciliation worker advance durable state
    // outside the browser. Poll the authenticated status endpoint so a Buyer
    // recovers visibly after delayed capture or a lost Checkout response.
    pollingInterval: operationId ? 3_000 : 0,
    refetchOnReconnect: true,
  });

  const activeOperation = operationQuery.data;
  const executionClass = activeOperation?.executionClass ?? quote?.executionClass ?? configuredExecutionClass;

  useEffect(() => {
    if (operationId) {
      try {
        sessionStorage.setItem(storageKey, operationId);
      } catch {
        // Ignore storage errors
      }
    }
  }, [operationId, storageKey]);

  // This buyer flow uses a single Razorpay subscription Checkout with the
  // quoted prorated amount attached as an upfront add-on. Older operations
  // used a second, standalone differential order; never resume that legacy
  // interaction from session storage or the latest-operation endpoint.
  useEffect(() => {
    if (!activeOperation?.snapshot?.collectionStrategy || activeOperation.snapshot.collectionStrategy === ONE_CHECKOUT_STRATEGY) return;
    try {
      sessionStorage.removeItem(storageKey);
    } catch {
      // Ignore storage errors; the server latest-operation query also filters legacy flows.
    }
    setOperationId(null);
    setQuote(null);
    setConsentRecorded(false);
    quoteRequested.current = false;
  }, [activeOperation?.snapshot?.collectionStrategy, storageKey]);

  useEffect(() => {
    if (!activeOperation) return;
    const isStaleFailed = activeOperation.status === "FAILED";
    const isDifferentTarget =
      activeOperation.snapshot?.destinationPlanCode &&
      (activeOperation.snapshot.destinationPlanCode !== destinationPlanCode ||
        (activeOperation.snapshot.destinationInterval && activeOperation.snapshot.destinationInterval !== destinationInterval));
    if (isStaleFailed || isDifferentTarget) {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // Ignore storage errors
      }
      setOperationId(null);
      setQuote(null);
      setConsentRecorded(false);
      quoteRequested.current = false;
    }
  }, [activeOperation, destinationPlanCode, destinationInterval, storageKey]);

  useEffect(() => {
    if (activeOperation?.status === "COMPLETED" && onCompleted && !completionHandled.current) {
      completionHandled.current = true;
      onCompleted(activeOperation);
    }
  }, [activeOperation, onCompleted]);

  const isBusy =
    quoteState.isLoading ||
    consentState.isLoading ||
    executeState.isLoading ||
    authState.isLoading ||
    reconcileState.isLoading ||
    operationQuery.isFetching;

  const handleRequestQuote = useCallback(async () => {
    setErrorMessage("");
    setStatusMessage("");
    try {
      const data = await createQuote({
        destinationPlanCode,
        destinationInterval,
        idempotencyKey: quoteIdempotencyKey,
      }).unwrap();
      setQuote(data);
      setConsentRecorded(false);
    } catch (err) {
      setErrorMessage(err?.data?.message || "Unable to prepare upgrade quote.");
    }
  }, [createQuote, destinationPlanCode, destinationInterval, quoteIdempotencyKey]);

  useEffect(() => {
    quoteRequested.current = false;
  }, [destinationPlanCode, destinationInterval]);

  useEffect(() => {
    if (activeOperation || hasResumableLatest || quote || quoteState.isLoading || latestOperationQuery.isLoading || quoteRequested.current) return;
    quoteRequested.current = true;
    void handleRequestQuote();
  }, [activeOperation, hasResumableLatest, quote, quoteState.isLoading, latestOperationQuery.isLoading, handleRequestQuote]);

  const handleConsentAndExecute = async () => {
    if (!quote) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      if (!consentRecorded) {
        await recordConsent({
          quoteId: quote.id,
          quoteFingerprint: quote.quoteFingerprint,
          idempotencyKey: consentIdempotencyKey,
        }).unwrap();
        setConsentRecorded(true);
      }
      const execData = await executeUpgrade({
        quoteId: quote.id,
        quoteFingerprint: quote.quoteFingerprint,
        idempotencyKey: executeIdempotencyKey,
      }).unwrap();
      setOperationId(execData.operationId);
      if (execData.replacementSubscriptionId) {
        setStatusMessage("Opening Razorpay Checkout for the prorated amount and recurring plan authorization.");
        await handleCompleteAuthorization(execData);
      } else {
        setStatusMessage("The subscription request could not be prepared. Refresh Billing and try again.");
      }
    } catch (err) {
      setErrorMessage(err?.data?.message || "Upgrade execution failed.");
    }
  };

  const handleCompleteAuthorization = async (operation = activeOperation) => {
    if (!operation?.operationId || !operation?.replacementSubscriptionId) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      const callbackPayload = openCheckoutHarness
        ? await openCheckoutHarness({
            type: "authorization",
            operation,
          })
        : await (async () => {
            if (!window.Razorpay) await new Promise((resolve, reject) => {
              const script = document.createElement("script");
              script.src = "https://checkout.razorpay.com/v1/checkout.js";
              script.onload = resolve;
              script.onerror = reject;
              document.head.appendChild(script);
            });
            return new Promise((resolve) => {
              const checkout = new window.Razorpay({
                key: operation.keyId,
                subscription_id: operation.replacementSubscriptionId,
                name: "BID MI",
                description: `Upgrade to ${destinationPlanCode} ${destinationInterval === "YEAR" ? "annual" : "monthly"} · prorated amount and recurring plan authorization`,
                handler: resolve,
                modal: { ondismiss: () => resolve(null) },
              });
              checkout.open();
            });
          })();
      if (!callbackPayload) {
        await abandonUpgradeCheckout(operation.operationId).unwrap();
        try { sessionStorage.removeItem(storageKey); } catch { /* ignore storage failures */ }
        setOperationId(null);
        setQuote(null);
        setConsentRecorded(false);
        quoteRequested.current = false;
        setStatusMessage("");
        setQuoteAttempt((attempt) => attempt + 1);
        return;
      }
      await completeAuth({
        operationId: operation.operationId,
        ...callbackPayload,
      }).unwrap();
      if (operation === activeOperation) await operationQuery.refetch();
    } catch (err) {
      setErrorMessage(err?.data?.message || "Authorization verification failed.");
    }
  };

  const handleReconcile = async () => {
    if (!activeOperation?.operationId) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      await reconcileOp(activeOperation.operationId).unwrap();
      await operationQuery.refetch();
      setStatusMessage("Operation reconciled with provider state.");
    } catch (err) {
      setErrorMessage(err?.data?.message || "Reconciliation failed.");
    }
  };

  const isSingleCheckout = quote?.snapshot?.collectionStrategy === ONE_CHECKOUT_STRATEGY ||
    activeOperation?.snapshot?.collectionStrategy === ONE_CHECKOUT_STRATEGY;

  return (
    <Card
      title="Immediate prorated upgrade"
      data-testid="razorpay-mock-upgrade-card"
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        {!activeOperation && !quote && (
          <Space align="center" data-testid="rzp-mock-quote-loading">
            {!errorMessage && <Spin size="small" />}
            <Text>{errorMessage ? "The prorated amount could not be prepared." : "Calculating your prorated amount…"}</Text>
            {errorMessage && (
              <Button size="small" onClick={() => { quoteRequested.current = false; void handleRequestQuote(); }}>
                Retry quote
              </Button>
            )}
          </Space>
        )}

        {quote && !activeOperation && (
          <>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Current plan">
                {quote.snapshot?.sourcePlanCode} · {quote.snapshot?.sourceInterval === "YEAR" ? "Annual" : "Monthly"}
              </Descriptions.Item>
              <Descriptions.Item label="New plan">
                {quote.snapshot?.destinationPlanCode} · {quote.snapshot?.destinationInterval === "YEAR" ? "Annual" : "Monthly"}
              </Descriptions.Item>
              <Descriptions.Item label="Effective date">
                {quote.snapshot?.periodEnd
                  ? `Plan access upgrades after successful checkout; recurring billing switches on ${formatIndianDate(quote.snapshot.periodEnd)}`
                  : "Immediately after Razorpay confirms the prorated payment and plan authorization"}
              </Descriptions.Item>
              <Descriptions.Item label="Unused current plan value">
                {formatInrFromPaise(quote.snapshot?.sourceCreditMinor)}
              </Descriptions.Item>
              <Descriptions.Item label="Target plan value for the remaining term">
                {formatInrFromPaise(quote.snapshot?.destinationRemainderMinor)}
              </Descriptions.Item>
              <Descriptions.Item label="Amount due now">
                <Text strong>{formatInrFromPaise(quote.snapshot?.payableMinor)}{quote.snapshot?.taxTreatment === "TAX_INCLUSIVE_18_GST" ? " (incl. GST)" : ""}</Text>
              </Descriptions.Item>
              {quote.snapshot?.taxTreatment === "TAX_INCLUSIVE_18_GST" && quote.snapshot?.taxableValueMinor != null ? (
                <>
                  <Descriptions.Item label="Taxable amount">{formatInrFromPaise(quote.snapshot.taxableValueMinor)}</Descriptions.Item>
                  <Descriptions.Item label="GST included">{formatInrFromPaise(quote.snapshot.gstAmountMinor)}</Descriptions.Item>
                </>
              ) : null}
              <Descriptions.Item label="Current paid period ends / next recurring charge">
                {formatIndianDate(quote.snapshot?.periodEnd)}
              </Descriptions.Item>
              <Descriptions.Item label="Quote Expires At">
                {quote.expiresAt ? new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(quote.expiresAt)) : "—"}
              </Descriptions.Item>
            </Descriptions>

            <Button
              type="primary"
              onClick={handleConsentAndExecute}
              disabled={isBusy}
              loading={consentState.isLoading || executeState.isLoading}
              data-testid="rzp-mock-execute-btn"
            >
              {Number(quote.snapshot?.payableMinor) > 0
                ? `Pay ${formatInrFromPaise(quote.snapshot.payableMinor)} and upgrade now`
                : `Authorize ${destinationPlanCode} in Razorpay Checkout`}
            </Button>
            <Text type="secondary">
              Razorpay Checkout collects the prorated amount and authorizes recurring billing at the selected plan price from the next billing period.
            </Text>
          </>
        )}

        {activeOperation && (
          <>
            <Alert
              type={
                activeOperation.status === "COMPLETED"
                  ? "success"
                  : activeOperation.status === "RECONCILIATION_REQUIRED"
                    ? "error"
                    : "info"
              }
              showIcon
              data-testid="rzp-mock-op-status"
              message={UPGRADE_STATUS_LABEL[activeOperation.status] || "Processing upgrade"}
              description={
                activeOperation.status === "RECONCILIATION_REQUIRED"
                  ? friendlyUpgradeError(activeOperation.lastErrorCode)
                  : activeOperation.status === "COMPLETED"
                    ? `Your ${destinationPlanCode} access is active. The selected plan will be billed from the next renewal.`
                    : undefined
              }
            />

            {(activeOperation.status === "REPLACEMENT_CREATED" || activeOperation.status === "ACCEPTED" || activeOperation.status === "AWAITING_AUTHORIZATION") && (
              <Button
                type="primary"
                onClick={() => handleCompleteAuthorization(activeOperation)}
                loading={authState.isLoading}
                disabled={isBusy}
                data-testid="rzp-mock-authorize-btn"
              >
                Resume Razorpay Checkout
              </Button>
            )}

            {activeOperation.status === "AWAITING_PAYMENT" && isSingleCheckout && (
              <Alert type="info" showIcon message="Confirming the prorated payment"
                description="Razorpay has accepted the checkout response. BidMI is verifying the captured payment and will activate the upgraded plan once the provider invoice confirms it."
                action={<Button size="small" onClick={handleReconcile} loading={reconcileState.isLoading}>Check payment status</Button>} />
            )}

            {["PAYMENT_CAPTURED", "CANCELLATION_PENDING", "SOURCE_CANCELLED"].includes(activeOperation.status) && (
              <Alert
                type="info"
                showIcon
                data-testid="rzp-mock-finalizing-notice"
                message={`Upgrade payment received. We are finalizing your ${destinationPlanCode} subscription. No additional payment is required.`}
              />
            )}

            {activeOperation.status === "RECONCILIATION_REQUIRED" && (
              <Button
                onClick={handleReconcile}
                loading={reconcileState.isLoading}
                disabled={isBusy}
                data-testid="rzp-mock-reconcile-btn"
              >
                Check billing status
              </Button>
            )}
          </>
        )}

        {isBusy && <Spin size="small" />}
        {statusMessage && <Alert type="info" message={statusMessage} showIcon />}
        {errorMessage && <Alert type="error" message={errorMessage} showIcon data-testid="rzp-mock-error" />}
      </Space>
    </Card>
  );
}

export default RazorpayMockUpgradeFlow;

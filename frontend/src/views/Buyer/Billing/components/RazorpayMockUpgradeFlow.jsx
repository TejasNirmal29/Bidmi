import React, { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Checkbox, Descriptions, Space, Spin, Steps, Tag, Typography } from "antd";
import {
  useCompleteRazorpayMockAuthorizationMutation,
  useCompleteRazorpayMockCheckoutMutation,
  useCreateRazorpayMockUpgradeQuoteMutation,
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

const STORAGE_KEY_PREFIX = "bidmi_rzp_mock_upgrade_op_";

export function RazorpayMockUpgradeFlow({
  organizationId = "default",
  destinationPlanCode = "BUSINESS",
  onCompleted,
  openCheckoutHarness: propOpenCheckoutHarness,
}) {
  const openCheckoutHarness =
    propOpenCheckoutHarness ??
    (import.meta.env.MODE !== "production" ? globalThis.__BIDMI_RZP_MOCK_CHECKOUT_HARNESS__ : undefined);
  const storageKey = `${STORAGE_KEY_PREFIX}${organizationId}_${destinationPlanCode}`;
  const [operationId, setOperationId] = useState(() => {
    try {
      return sessionStorage.getItem(storageKey) || null;
    } catch {
      return null;
    }
  });
  const [quote, setQuote] = useState(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [consentRecorded, setConsentRecorded] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  // Stable idempotency keys per quote/consent/execution lifecycle
  const quoteIdempotencyKey = useMemo(
    () => globalThis.crypto?.randomUUID?.() ?? `rzp-mock-quote-${Date.now()}`,
    [destinationPlanCode],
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
  const [completeCheckout, checkoutState] = useCompleteRazorpayMockCheckoutMutation();
  const [reconcileOp, reconcileState] = useReconcileRazorpayMockUpgradeOperationMutation();

  const latestOperationQuery = useGetLatestRazorpayMockUpgradeOperationQuery(undefined, {
    skip: Boolean(operationId),
  });

  useEffect(() => {
    if (!operationId && latestOperationQuery.data?.operationId) {
      setOperationId(latestOperationQuery.data.operationId);
    }
  }, [operationId, latestOperationQuery.data?.operationId]);

  const operationQuery = useGetRazorpayMockUpgradeOperationQuery(operationId, {
    skip: !operationId,
    // Provider webhooks and the reconciliation worker advance durable state
    // outside the browser. Poll the authenticated status endpoint so a Buyer
    // recovers visibly after delayed capture or a lost Checkout response.
    pollingInterval: operationId ? 3_000 : 0,
    refetchOnReconnect: true,
  });

  const activeOperation = operationQuery.data;

  useEffect(() => {
    if (operationId) {
      try {
        sessionStorage.setItem(storageKey, operationId);
      } catch {
        // Ignore storage errors
      }
    }
  }, [operationId, storageKey]);

  useEffect(() => {
    if (activeOperation?.status === "COMPLETED" && onCompleted) {
      onCompleted(activeOperation);
    }
  }, [activeOperation, onCompleted]);

  const isBusy =
    quoteState.isLoading ||
    consentState.isLoading ||
    executeState.isLoading ||
    authState.isLoading ||
    checkoutState.isLoading ||
    reconcileState.isLoading ||
    operationQuery.isFetching;

  const handleRequestQuote = async () => {
    setErrorMessage("");
    setStatusMessage("");
    try {
      const data = await createQuote({
        destinationPlanCode,
        idempotencyKey: quoteIdempotencyKey,
      }).unwrap();
      setQuote(data);
      setConsentRecorded(false);
      setConsentChecked(false);
    } catch (err) {
      setErrorMessage(err?.data?.message || "Unable to prepare upgrade quote.");
    }
  };

  const handleConsentAndExecute = async () => {
    if (!quote || !consentChecked) return;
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
      setStatusMessage("Replacement subscription created. Proceed to mandate authorization.");
    } catch (err) {
      setErrorMessage(err?.data?.message || "Upgrade execution failed.");
    }
  };

  const handleCompleteAuthorization = async () => {
    if (!activeOperation?.operationId) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      const callbackPayload = openCheckoutHarness
        ? await openCheckoutHarness({
            type: "authorization",
            operation: activeOperation,
          })
        : null;
      if (!callbackPayload) {
        setStatusMessage("Authorization cancelled. You may resume when ready.");
        return;
      }
      await completeAuth({
        operationId: activeOperation.operationId,
        ...callbackPayload,
      }).unwrap();
      await operationQuery.refetch();
    } catch (err) {
      setErrorMessage(err?.data?.message || "Authorization verification failed.");
    }
  };

  const handleCompleteDifferentialCheckout = async () => {
    if (!activeOperation?.operationId || !activeOperation?.checkout) return;
    setErrorMessage("");
    setStatusMessage("");
    try {
      const callbackPayload = openCheckoutHarness
        ? await openCheckoutHarness({
            type: "differential",
            operation: activeOperation,
            checkout: activeOperation.checkout,
          })
        : await (async () => {
            if (!window.Razorpay) {
              await new Promise((resolve, reject) => {
                const s = document.createElement("script");
                s.src = "https://checkout.razorpay.com/v1/checkout.js";
                s.onload = resolve;
                s.onerror = reject;
                document.head.appendChild(s);
              });
            }
            return new Promise((resolve) => {
              const rzp = new window.Razorpay({
                key: activeOperation.checkout.key,
                order_id: activeOperation.checkout.order_id,
                amount: activeOperation.checkout.amount,
                currency: activeOperation.checkout.currency,
                name: "BID MI",
                description: "Business Plan Differential Upgrade",
                handler: (response) => resolve(response),
                modal: { ondismiss: () => resolve(null) },
              });
              rzp.open();
            });
          })();
      if (!callbackPayload) {
        setStatusMessage("Checkout cancelled. Operation state is preserved.");
        return;
      }
      await completeCheckout({
        operationId: activeOperation.operationId,
        ...callbackPayload,
      }).unwrap();
      await operationQuery.refetch();
    } catch (err) {
      setErrorMessage(err?.data?.message || "Payment verification failed.");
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

  const stepIndex = useMemo(() => {
    const st = activeOperation?.status;
    if (!st) return quote ? 1 : 0;
    if (st === "ACCEPTED" || st === "REPLACEMENT_CREATED") return 2;
    if (st === "AUTHORIZED" || st === "AWAITING_PAYMENT" || st === "PAYMENT_CAPTURED") return 3;
    if (st === "CANCELLATION_PENDING" || st === "SOURCE_CANCELLED") return 3;
    if (st === "COMPLETED") return 4;
    return 2;
  }, [activeOperation?.status, quote]);

  return (
    <Card
      title="Razorpay Adapter Mock Upgrade (Isolated Local Execution)"
      extra={<Tag color="blue">RAZORPAY_ADAPTER_MOCK</Tag>}
      data-testid="razorpay-mock-upgrade-card"
    >
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Alert
          type="info"
          showIcon
          message="Isolated Mock Environment & Unresolved Synthetic Tax"
          description="This workflow uses local loopback mock provider responses and synthetic tax treatment. No external Razorpay calls or real charges occur."
        />

        <Steps
          size="small"
          current={stepIndex}
          items={[
            { title: "Quote" },
            { title: "Consent" },
            { title: "Authorize" },
            { title: "Pay" },
            { title: "Complete" },
          ]}
        />

        {!activeOperation && !quote && (
          <Button
            type="primary"
            onClick={handleRequestQuote}
            loading={quoteState.isLoading}
            disabled={isBusy}
            data-testid="rzp-mock-get-quote-btn"
          >
            Prepare {destinationPlanCode} Upgrade Quote
          </Button>
        )}

        {quote && !activeOperation && (
          <>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Unused Source Credit">
                {formatInrFromPaise(quote.snapshot?.unusedSourceCreditMinor)}
              </Descriptions.Item>
              <Descriptions.Item label="Remaining Target Value">
                {formatInrFromPaise(quote.snapshot?.destinationRemainderMinor)}
              </Descriptions.Item>
              <Descriptions.Item label="Differential Payable">
                <Text strong>{formatInrFromPaise(quote.snapshot?.differentialPayableMinor)}</Text>
              </Descriptions.Item>
              <Descriptions.Item label="Quote Expires At">
                {quote.expiresAt ? new Date(quote.expiresAt).toLocaleString("en-IN") : "—"}
              </Descriptions.Item>
            </Descriptions>

            <Checkbox
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              disabled={isBusy}
              data-testid="rzp-mock-consent-checkbox"
            >
              I authorize creating a replacement subscription and paying the server-calculated differential amount.
            </Checkbox>

            <Button
              type="primary"
              onClick={handleConsentAndExecute}
              disabled={!consentChecked || isBusy}
              loading={consentState.isLoading || executeState.isLoading}
              data-testid="rzp-mock-execute-btn"
            >
              Confirm & Start Replacement Upgrade
            </Button>
          </>
        )}

        {activeOperation && (
          <>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Operation ID">{activeOperation.operationId}</Descriptions.Item>
              <Descriptions.Item label="Status">
                <Tag
                  color={
                    activeOperation.status === "COMPLETED"
                      ? "green"
                      : activeOperation.status === "RECONCILIATION_REQUIRED"
                        ? "red"
                        : "processing"
                  }
                  data-testid="rzp-mock-op-status"
                >
                  {activeOperation.status}
                </Tag>
              </Descriptions.Item>
              {activeOperation.replacementSubscriptionId && (
                <Descriptions.Item label="Replacement Subscription">
                  {activeOperation.replacementSubscriptionId}
                </Descriptions.Item>
              )}
              {activeOperation.lastErrorCode && (
                <Descriptions.Item label="Last Error">{activeOperation.lastErrorCode}</Descriptions.Item>
              )}
            </Descriptions>

            {(quote?.sourceInterval === "YEAR" || activeOperation?.snapshot?.sourceInterval === "YEAR") && (
              <Alert
                type="info"
                showIcon
                data-testid="rzp-mock-annual-notice"
                message="Annual End-of-Term Entitlement Upgrade"
                description="No additional recurring billing cycle is created. Your original expiry date is preserved, and fresh authorization is required after expiry."
              />
            )}
            {(activeOperation.status === "REPLACEMENT_CREATED" || activeOperation.status === "ACCEPTED") &&
              activeOperation?.snapshot?.sourceInterval !== "YEAR" && (
              <Button
                type="primary"
                onClick={handleCompleteAuthorization}
                loading={authState.isLoading}
                disabled={isBusy}
                data-testid="rzp-mock-authorize-btn"
              >
                Authorize Replacement Mandate
              </Button>
            )}

            {activeOperation.status === "AWAITING_PAYMENT" && (
              <Button
                type="primary"
                onClick={handleCompleteDifferentialCheckout}
                loading={checkoutState.isLoading}
                disabled={isBusy}
                data-testid="rzp-mock-pay-btn"
              >
                Pay Differential ({formatInrFromPaise(activeOperation.checkout?.amount)})
              </Button>
            )}

            {["PAYMENT_CAPTURED", "CANCELLATION_PENDING", "SOURCE_CANCELLED"].includes(activeOperation.status) && (
              <Alert
                type="info"
                showIcon
                data-testid="rzp-mock-finalizing-notice"
                message="Upgrade payment received. We are finalizing your Business subscription. No additional payment is required."
              />
            )}

            {activeOperation.status === "RECONCILIATION_REQUIRED" && (
              <Button
                onClick={handleReconcile}
                loading={reconcileState.isLoading}
                disabled={isBusy}
                data-testid="rzp-mock-reconcile-btn"
              >
                Reconcile Operation State
              </Button>
            )}

            {activeOperation.status === "COMPLETED" && (
              <Alert
                type="success"
                showIcon
                message="Upgrade Completed"
                description="Your replacement subscription is active and your previous subscription is scheduled for cycle-end cancellation."
              />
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

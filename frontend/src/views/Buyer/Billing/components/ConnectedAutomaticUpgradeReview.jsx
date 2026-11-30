import React, { useEffect, useMemo, useState } from "react";
import {
  useGetBillingUpgradeAvailabilityQuery,
  useCreateBuyerUpgradeDemoQuoteMutation,
  useRecordBuyerUpgradeDemoConsentMutation,
  useGetBuyerUpgradeDemoOperationQuery,
  useGetLatestBuyerUpgradeDemoOperationQuery,
} from "@redux/api/billingApi";
import { AutomaticUpgradeReview } from "./AutomaticUpgradeReview";

/** Authenticated, read-only availability adapter used by the Buyer screen. */
export function ConnectedAutomaticUpgradeReview({ planCode, interval }) {
  const { data: availability, isFetching, refetch } = useGetBillingUpgradeAvailabilityQuery();
  const [createQuote, quoteState] = useCreateBuyerUpgradeDemoQuoteMutation();
  const [recordConsent, consentState] = useRecordBuyerUpgradeDemoConsentMutation();
  const [operationId, setOperationId] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");
  const operationQuery = useGetBuyerUpgradeDemoOperationQuery(operationId, { skip: !operationId });
  const latestOperationQuery = useGetLatestBuyerUpgradeDemoOperationQuery(undefined, { skip: !availability?.demonstrationPreparationAvailable });
  const idempotencyKey = useMemo(() => globalThis.crypto?.randomUUID?.() ?? `demo-${Date.now()}-${planCode}-${interval}`, [planCode, interval]);

  useEffect(() => {
    if (availability?.demonstrationPreparationAvailable && planCode && interval) {
      createQuote({ planCode, interval, idempotencyKey }).unwrap().catch((error) => {
        setErrorMessage(error?.data?.message || "A demonstration preview is unavailable for this subscription.");
      });
    }
  }, [availability?.demonstrationPreparationAvailable, planCode, interval, idempotencyKey, createQuote]);

  const refreshStatus = async () => {
    setErrorMessage("");
    if (operationId) await operationQuery.refetch();
    else if (availability?.demonstrationPreparationAvailable) await latestOperationQuery.refetch();
    if (!operationId && availability?.demonstrationPreparationAvailable) {
      await createQuote({ planCode, interval, idempotencyKey }).unwrap().catch((error) => {
        setErrorMessage(error?.data?.message || "A demonstration preview is unavailable for this subscription.");
      });
    }
    await refetch();
  };

  const acceptDemo = async (consent) => {
    setErrorMessage("");
    try {
      const result = await recordConsent({ ...consent }).unwrap();
      setOperationId(result.operationId);
    } catch (error) {
      setErrorMessage(error?.data?.message || "The demonstration acknowledgment could not be saved.");
    }
  };

  return (
    <>
      <AutomaticUpgradeReview
        quote={availability?.demonstrationPreparationAvailable ? quoteState.data : null}
        onAcceptQuote={acceptDemo}
        submitting={quoteState.isLoading || consentState.isLoading}
        availability={availability}
        isRefreshing={isFetching || quoteState.isLoading || operationQuery.isFetching || latestOperationQuery.isFetching}
        onRefreshStatus={refreshStatus}
        operation={operationQuery.data || latestOperationQuery.data}
      />
      {errorMessage && <div role="status" style={{ color: "#b42318", marginTop: 8 }}>{errorMessage}</div>}
    </>
  );
}

export default ConnectedAutomaticUpgradeReview;

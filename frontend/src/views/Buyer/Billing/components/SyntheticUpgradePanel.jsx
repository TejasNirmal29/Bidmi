import React, { useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Checkbox, Descriptions, Select, Space, Typography } from "antd";
import {
  useGetSyntheticUpgradeAvailabilityQuery,
  useCreateSyntheticUpgradeQuoteMutation,
  useConsentSyntheticUpgradeMutation,
  useExecuteSyntheticUpgradeMutation,
  useGetSyntheticUpgradeOperationQuery,
  useGetLatestSyntheticUpgradeOperationQuery,
} from "@redux/api/billingApi";

const { Text } = Typography;
const money = (minor, currency = "INR") => Number.isSafeInteger(minor)
  ? new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(minor / 100)
  : "Unavailable";

export function SyntheticUpgradePanel() {
  const availability = useGetSyntheticUpgradeAvailabilityQuery();
  const [createQuote, quoteState] = useCreateSyntheticUpgradeQuoteMutation();
  const [saveConsent, consentState] = useConsentSyntheticUpgradeMutation();
  const [executeUpgrade, executeState] = useExecuteSyntheticUpgradeMutation();
  const [quote, setQuote] = useState(null);
  const [operationId, setOperationId] = useState(null);
  const [destinationPlanCode, setDestinationPlanCode] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const latest = useGetLatestSyntheticUpgradeOperationQuery(undefined, { pollingInterval: 5_000 });
  const operation = useGetSyntheticUpgradeOperationQuery(operationId, { skip: !operationId, pollingInterval: 2_000 });
  const destinationOptions = availability.data?.destinations ?? [];
  const selectedDestination = destinationOptions.find((item) => item.planCode === destinationPlanCode) ?? destinationOptions[0];

  useEffect(() => {
    if (operation.data?.status === "COMPLETED") {
      setError("");
    }
  }, [operation.data?.status]);

  useEffect(() => {
    if (!operationId && latest.data?.operationId) setOperationId(latest.data.operationId);
  }, [operationId, latest.data?.operationId]);

  useEffect(() => {
    if (!destinationOptions.some((item) => item.planCode === destinationPlanCode) && destinationOptions[0]) {
      setDestinationPlanCode(destinationOptions[0].planCode);
    }
  }, [destinationOptions, destinationPlanCode]);

  const prepare = async () => {
    setError(""); setAccepted(false); setQuote(null);
    try { setQuote(await createQuote({ destinationPlanCode: selectedDestination.planCode,
      idempotencyKey: globalThis.crypto?.randomUUID?.() ?? `syn-quote-${Date.now()}` }).unwrap()); }
    catch (e) { setError(e?.data?.message || "Unable to prepare a synthetic-only quote."); }
  };

  const confirm = async () => {
    if (!quote || !accepted) return;
    setError("");
    try {
      await saveConsent({ quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint,
        consentVersion: "synthetic-upgrade-consent-v1", idempotencyKey: `consent-${quote.id}` }).unwrap();
      const result = await executeUpgrade({ quoteId: quote.id, quoteFingerprint: quote.quoteFingerprint,
        idempotencyKey: `execute-${quote.id}` }).unwrap();
      setOperationId(result.operationId);
    } catch (e) { setError(e?.data?.message || "Synthetic upgrade could not be completed. Refresh status before retrying."); }
  };

  const snapshot = quote?.snapshot;
  return (
    <Card title="Local synthetic subscription upgrade" style={{ borderRadius: 14 }} data-testid="synthetic-upgrade-panel">
      <Alert type="warning" showIcon message="Disposable test environment only" description="This workflow creates deterministic synthetic ledger entries. It never contacts Razorpay, collects real money, or issues a legal invoice." />
      {availability.data?.enabled ? (
        <>
          {!availability.data.supported && <Alert style={{ marginTop: 12 }} type="info" message={availability.data.blocker || "No eligible synthetic subscription is available."} />}
          {availability.data.supported && !quote && selectedDestination && (
            <Space direction="vertical" style={{ width: "100%", marginTop: 12 }}>
              <Text>{availability.data.subscription.planCode} {availability.data.subscription.interval === "MONTH" ? "Monthly" : "Annual"} upgrade</Text>
              <Select aria-label="Destination plan" value={selectedDestination.planCode} onChange={setDestinationPlanCode}
                options={destinationOptions.map((item) => ({ value: item.planCode, label: `${item.planCode} ${item.interval === "MONTH" ? "Monthly" : "Annual"} · ${money(item.amountMinor, item.currency)}` }))}
                data-testid="synthetic-upgrade-destination" />
              <Button type="primary" onClick={prepare} loading={quoteState.isLoading} data-testid="synthetic-upgrade-quote">Prepare synthetic quote</Button>
            </Space>
          )}
          {snapshot && (
            <>
              <Descriptions bordered size="small" column={{ xs: 1, sm: 2 }} style={{ marginTop: 12 }}>
                <Descriptions.Item label="Source">{snapshot.sourcePlanCode} · {snapshot.sourceInterval}</Descriptions.Item>
                <Descriptions.Item label="Destination">{snapshot.destinationPlanCode} · {snapshot.destinationInterval}</Descriptions.Item>
                <Descriptions.Item label="Verified synthetic source credit">{money(snapshot.sourceCreditMinor)}</Descriptions.Item>
                <Descriptions.Item label="Prorated destination remainder">{money(snapshot.destinationRemainderMinor)}</Descriptions.Item>
                <Descriptions.Item label="Synthetic payable difference">{money(snapshot.payableMinor)}</Descriptions.Item>
                <Descriptions.Item label="Future renewal">{money(snapshot.destinationPriceMinor)} · {new Date(snapshot.renewalAt).toLocaleDateString("en-IN")}</Descriptions.Item>
                <Descriptions.Item label="Remaining cycles">{snapshot.remainingCycles}</Descriptions.Item>
                <Descriptions.Item label="Tax">Unresolved; synthetic only</Descriptions.Item>
              </Descriptions>
              <Checkbox checked={accepted} onChange={(event) => setAccepted(event.target.checked)} style={{ marginTop: 12 }} data-testid="synthetic-upgrade-consent">
                I accept this synthetic test quote and understand it cannot authorize a real charge or subscription change.
              </Checkbox>
              <div style={{ marginTop: 12 }}>
                <Button type="primary" onClick={confirm} disabled={!accepted} loading={consentState.isLoading || executeState.isLoading} data-testid="synthetic-upgrade-execute">
                  Run synthetic authorization and upgrade
                </Button>
              </div>
            </>
          )}
          {quote && !snapshot && <Alert style={{ marginTop: 12 }} type="error" message="The server returned an incomplete quote." />}
          {operation.data && (
            <Alert style={{ marginTop: 12 }} type={operation.data.status === "COMPLETED" ? "success" : operation.data.status === "RECONCILIATION_REQUIRED" ? "warning" : "info"}
              data-testid="synthetic-upgrade-status" message={`Upgrade status: ${operation.data.status}`}
              description={operation.data.status === "COMPLETED"
                ? `${operation.data.currentPlanCode} ${operation.data.currentInterval === "MONTH" ? "Monthly" : "Annual"} is active. Synthetic payment ${operation.data.paymentId || "not required"}; invoice ledger ${operation.data.invoiceId}; renewed ${new Date(operation.data.renewalAt).toLocaleDateString("en-IN")}.`
                : "Status is persisted; refresh to reconcile this synthetic operation."} />
          )}
        </>
      ) : (
        <Alert style={{ marginTop: 12 }} type="info" message="Synthetic execution is disabled" description={availability.data?.blocker || "The server did not attest to a verified disposable PostgreSQL test environment. No executable action is available."} />
      )}
      {error && <Alert style={{ marginTop: 12 }} type="error" showIcon message={error} />}
      {(availability.isError || operation.isError || latest.isError) && <Button style={{ marginTop: 8 }} onClick={() => { void availability.refetch(); void latest.refetch(); void operation.refetch(); }}>Refresh status</Button>}
    </Card>
  );
}

export default SyntheticUpgradePanel;

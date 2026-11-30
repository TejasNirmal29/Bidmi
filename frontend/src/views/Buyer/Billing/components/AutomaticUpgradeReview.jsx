import React, { useMemo, useState } from "react";
import { Alert, Button, Checkbox, Descriptions, Space, Typography } from "antd";

const { Text } = Typography;

// This compile-time gate intentionally cannot be enabled by a Buyer, query
// parameter, local storage, or server response. Enabling it requires a reviewed
// policy/provider integration change after Finance/Tax approval.
const AUTOMATIC_UPGRADE_REVIEW_ENABLED = false;

function formatMinor(amountMinor, currency) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || !currency) return "Unavailable";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amountMinor / 100);
}

/**
 * Real review presentation contract. It accepts only a server-returned,
 * transaction-specific quote and deliberately exposes no provider/payment API.
 * `onAcceptQuote` is a future authenticated Buyer API seam, not wired today.
 */
export function AutomaticUpgradeReview({ quote = null, onAcceptQuote, submitting = false, availability = null, isRefreshing = false, onRefreshStatus, operation = null }) {
  const [consented, setConsented] = useState(false);
  const idempotencyKey = useMemo(() => globalThis.crypto?.randomUUID?.() ?? null, [quote?.id]);

  if (quote?.demonstrationOnly === true) {
    const acceptDemo = () => {
      if (consented && idempotencyKey && typeof onAcceptQuote === "function") {
        onAcceptQuote({ quoteId: quote.id, fingerprint: quote.fingerprint, acknowledgmentVersion: "upgrade-demo-ack-v1", idempotencyKey });
      }
    };
    return (
      <section aria-label="Demonstration upgrade preview" data-testid="automatic-upgrade-demo-review">
        <Alert type="warning" showIcon message="Demonstration only — no payment or plan change" description={quote.warning} />
        <Descriptions bordered size="small" column={1} style={{ marginTop: 12 }}>
          <Descriptions.Item label="Current plan">{quote.sourcePlanCode} · {quote.interval}</Descriptions.Item>
          <Descriptions.Item label="Destination plan">{quote.destinationPlanCode} · {quote.interval}</Descriptions.Item>
          <Descriptions.Item label="Paid period">{new Date(quote.sourcePeriodStart).toLocaleString()} – {new Date(quote.sourcePeriodEnd).toLocaleString()}</Descriptions.Item>
          <Descriptions.Item label="Proposed unused catalog value">{formatMinor(quote.proposedUnusedCatalogValueMinor, quote.currency)} · not verified paid credit</Descriptions.Item>
          <Descriptions.Item label="Proposed prorated destination value">{formatMinor(quote.proposedDestinationRemainderMinor, quote.currency)}</Descriptions.Item>
          <Descriptions.Item label="Proposed difference">{formatMinor(Math.max(0, quote.proposedDifferenceMinor), quote.currency)}</Descriptions.Item>
          <Descriptions.Item label="Tax">Unavailable — Finance/Tax approval required</Descriptions.Item>
          <Descriptions.Item label="Next renewal">Unavailable until provider behavior and policy are approved</Descriptions.Item>
          <Descriptions.Item label="Authorization">No payment or mandate authorization is available</Descriptions.Item>
        </Descriptions>
        <Checkbox checked={consented} onChange={(event) => setConsented(event.target.checked)} style={{ marginTop: 12 }}>
          <Text>I understand this is only a demonstration and does not authorize a charge or subscription change.</Text>
        </Checkbox>
        <Space style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
          <Button onClick={acceptDemo} loading={submitting} disabled={!consented || !idempotencyKey || typeof onAcceptQuote !== "function"}>
            Record demonstration acknowledgment
          </Button>
        </Space>
        {operation && <Alert style={{ marginTop: 12 }} type="info" showIcon data-testid="upgrade-preparation-status" message={`Status: ${operation.status}`} description="This durable status is read-only. No payment, provider mutation or entitlement activation occurred." />}
      </section>
    );
  }

  if (!AUTOMATIC_UPGRADE_REVIEW_ENABLED) {
    return (
      <Alert
        type="info"
        showIcon
        data-testid="automatic-upgrade-disabled"
        message="Self-service upgrades are not available yet"
        description={(
          <>
            <p>The upgrade flow is being prepared. No payment or subscription change can be started here.</p>
            <ul>{(availability?.blockers || ["Checking approved upgrade policy status…"]).map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
            <Button size="small" loading={isRefreshing} onClick={onRefreshStatus} disabled={typeof onRefreshStatus !== "function"}>Refresh upgrade status</Button>
          </>
        )}
      />
    );
  }

  const validQuote = quote?.authoritative === true && quote?.chargeable === true &&
    typeof quote.id === "string" && typeof quote.fingerprint === "string" &&
    Number.isSafeInteger(quote.payableMinor) && quote.payableMinor >= 0 &&
    quote.currency && quote.expiresAt && quote.sourcePeriodStart && quote.sourcePeriodEnd;

  if (!validQuote) {
    return <Alert type="warning" showIcon message="A verified upgrade quote is unavailable" description="Refresh the quote status. No payment authorization is available." />;
  }

  const expired = new Date(quote.expiresAt).getTime() <= Date.now();
  const accept = () => {
    if (!expired && consented && idempotencyKey && typeof onAcceptQuote === "function") {
      onAcceptQuote({ quoteId: quote.id, quoteFingerprint: quote.fingerprint, consentVersion: "upgrade-consent-v1", idempotencyKey });
    }
  };

  return (
    <section aria-label="Review subscription upgrade" data-testid="automatic-upgrade-review">
      <Alert type="warning" showIcon message="Review and authorize this upgrade" description="This quote is bound to your authenticated organization and expires at the time shown." />
      <Descriptions bordered size="small" column={1} style={{ marginTop: 16 }}>
        <Descriptions.Item label="Current plan">{quote.sourcePlanCode} · {quote.interval}</Descriptions.Item>
        <Descriptions.Item label="New plan">{quote.destinationPlanCode} · {quote.interval}</Descriptions.Item>
        <Descriptions.Item label="Current paid period">{new Date(quote.sourcePeriodStart).toLocaleString()} – {new Date(quote.sourcePeriodEnd).toLocaleString()}</Descriptions.Item>
        <Descriptions.Item label="Unused verified credit">{formatMinor(quote.unusedCreditMinor, quote.currency)}</Descriptions.Item>
        <Descriptions.Item label="Prorated destination value">{formatMinor(quote.destinationRemainderMinor, quote.currency)}</Descriptions.Item>
        <Descriptions.Item label="Tax">{quote.tax?.approved === true ? formatMinor(quote.tax.amountMinor, quote.currency) : "Unavailable — approved tax quote required"}</Descriptions.Item>
        <Descriptions.Item label="Additional amount">{formatMinor(quote.payableMinor, quote.currency)}</Descriptions.Item>
        <Descriptions.Item label="Next renewal">{quote.nextChargeAt ? new Date(quote.nextChargeAt).toLocaleString() : "Unavailable until provider confirmation"} · {quote.nextChargeAmountMinor == null ? "amount unavailable" : formatMinor(quote.nextChargeAmountMinor, quote.currency)}</Descriptions.Item>
        <Descriptions.Item label="Recurring authorization">{quote.mandateChangeRequired == null ? "Provider confirmation pending" : quote.mandateChangeRequired ? "Additional authorization required" : "No mandate change reported"}</Descriptions.Item>
        <Descriptions.Item label="Quote expires">{new Date(quote.expiresAt).toLocaleString()}</Descriptions.Item>
      </Descriptions>
      {expired && <Alert style={{ marginTop: 12 }} type="warning" message="This quote expired. Request a fresh quote before continuing." />}
      <Checkbox checked={consented} onChange={(event) => setConsented(event.target.checked)} disabled={expired} style={{ marginTop: 16 }}>
        <Text>I authorize the upgrade terms shown above. Any additional payment or mandate authorization will be presented separately.</Text>
      </Checkbox>
      <Space style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
        <Button type="primary" onClick={accept} loading={submitting} disabled={!consented || expired || !idempotencyKey || typeof onAcceptQuote !== "function"}>
          Review authorization
        </Button>
      </Space>
    </section>
  );
}

export default AutomaticUpgradeReview;

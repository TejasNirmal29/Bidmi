import React, { useEffect, useMemo, useState } from "react";
import { Alert, Button, Descriptions, List, Modal, Radio, Space, Spin, Tag, Typography } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, SwapOutlined } from "@ant-design/icons";
import { useGetBillingUpgradeAvailabilityQuery, usePreviewBillingPlanChangeMutation, useRequestBillingPlanChangeMutation } from "@/redux/api/billingApi";
import { RazorpayMockUpgradeFlow } from "./RazorpayMockUpgradeFlow";

const { Text } = Typography;
const money = (minor, currency = "INR") => minor == null ? "Unavailable" : new Intl.NumberFormat("en-IN", {
  style: "currency", currency, maximumFractionDigits: 2,
}).format(minor / 100);
const formatIndianDate = (value) => {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
  }).format(date);
};

export function PlanChangeModal({ open, onClose, currentPlan, currentInterval, targetPlan, targetPrice, subscription, onSuccess, notify }) {
  const [timing, setTiming] = useState("now");
  const [previewPlanChange, { data: preview, isLoading: isPreviewLoading, error: previewError }] = usePreviewBillingPlanChangeMutation();
  const [requestPlanChange, { isLoading: isRequesting }] = useRequestBillingPlanChangeMutation();
  const upgradeAvailability = useGetBillingUpgradeAvailabilityQuery(undefined, { skip: !open });

  useEffect(() => {
    if (open && targetPlan && targetPrice) {
      previewPlanChange({ planCode: targetPlan.code, interval: targetPrice.interval }).catch(() => {});
    }
  }, [open, targetPlan, targetPrice, previewPlanChange]);

  const planRank = { BASIC: 1, BUSINESS: 2, ENTERPRISE: 3 };
  const currentPlanCode = currentPlan?.code || preview?.current?.planCode;
  const targetIsHigherTier = (planRank[targetPlan?.code] ?? 0) > (planRank[currentPlanCode] ?? 0);
  const targetIsLowerTier = (planRank[targetPlan?.code] ?? 0) < (planRank[currentPlanCode] ?? 0);
  const sameOrHigherInterval = currentInterval === targetPrice?.interval || (currentInterval === "MONTH" && targetPrice?.interval === "YEAR");
  const immediateUpgradeSupported = targetIsHigherTier && sameOrHigherInterval;
  const suggestedTiming = useMemo(() => immediateUpgradeSupported ? "now" : "cycle_end", [immediateUpgradeSupported]);
  useEffect(() => { if (open) setTiming(suggestedTiming); }, [open, suggestedTiming]);

  if (!open || !targetPlan || !targetPrice) return null;
  const isDowngrade = targetIsLowerTier;
  const isUpgrade = targetIsHigherTier;
  const isIntervalChange = targetPlan.code === currentPlanCode && currentInterval !== targetPrice.interval;
  // Monthly-to-annual upgrades can collect a prorated top-up for the current
  // monthly period; the annual recurring plan begins at that period boundary.
  // Annual-to-monthly changes remain at renewal to preserve prepaid value.
  const effectiveDate = timing === "now" ? "Immediately after Razorpay confirms the change" : `At renewal${subscription?.currentPeriodEnd ? ` (${formatIndianDate(subscription.currentPeriodEnd)})` : ""}`;
  const scheduleLabel = isIntervalChange ? "Schedule interval change" : isDowngrade ? "Schedule downgrade" : "Upgrade at period end";

  const confirmScheduled = async () => {
    try {
      const idempotencyKey = `plan-change-${subscription?.id || "org"}-${targetPlan.code}-${targetPrice.interval}-${timing}-${globalThis.crypto.randomUUID()}`;
      await requestPlanChange({ planCode: targetPlan.code, interval: targetPrice.interval, timing: "cycle_end", idempotencyKey }).unwrap();
      notify?.("success", "Plan change scheduled", `${targetPlan.name} will take effect at renewal. Your current plan and limits remain active until then.`);
      onSuccess?.();
      onClose?.();
    } catch (error) {
      notify?.("error", "Plan change failed", error?.data?.message || error?.message || "Razorpay could not confirm this plan change.");
    }
  };

  return <Modal
    title={<Space>{isDowngrade ? <ArrowDownOutlined /> : preview?.direction === "INTERVAL_CHANGE" ? <SwapOutlined /> : <ArrowUpOutlined />} Change subscription plan</Space>}
    open={open} onCancel={onClose} destroyOnClose width={600}
    footer={<Space><Button onClick={onClose} disabled={isRequesting}>Close</Button>{timing === "cycle_end" && <Button type="primary" loading={isRequesting} disabled={isPreviewLoading || !preview?.requestAvailable || (isDowngrade && preview?.overQuota?.length > 0)} onClick={confirmScheduled}>{scheduleLabel}</Button>}</Space>}
  >
    {isPreviewLoading ? <div style={{ textAlign: "center", padding: 32 }}><Spin tip="Checking your plan and usage…" /></div> : previewError ? <Alert type="error" showIcon message="Could not load plan change details" description={previewError?.data?.message || "Reload the page and try again."} /> : <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Descriptions bordered size="small" column={1}>
        <Descriptions.Item label="Current plan">{currentPlan?.name || preview?.current?.planCode} · {currentInterval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="New plan">{targetPlan.name} · {targetPrice.interval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="Recurring price">{money(targetPrice.amountMinor, targetPrice.currency)} / {targetPrice.interval === "YEAR" ? "year" : "month"}</Descriptions.Item>
        <Descriptions.Item label="Effective date">{effectiveDate}</Descriptions.Item>
        <Descriptions.Item label="Amount due now">{timing === "cycle_end" ? "No plan-change payment now" : "The verified prorated quote appears below before confirmation"}</Descriptions.Item>
      </Descriptions>
      <Radio.Group value={timing} onChange={(event) => setTiming(event.target.value)} optionType="button" buttonStyle="solid">
        <Radio.Button value="now" disabled={!immediateUpgradeSupported}>Upgrade now</Radio.Button><Radio.Button value="cycle_end">At renewal</Radio.Button>
      </Radio.Group>
      {timing === "cycle_end" ? <Alert type="info" showIcon message="Current access stays in place until renewal" description={`Your current plan features and limits remain active until ${subscription?.currentPeriodEnd ? formatIndianDate(subscription.currentPeriodEnd) : "the current period ends"}. The new plan applies when Razorpay confirms the scheduled change.`} /> : isUpgrade ? upgradeAvailability.isLoading ? <Spin /> : upgradeAvailability.data?.razorpayMockUpgradeAvailable ? <RazorpayMockUpgradeFlow key={`${targetPlan.code}-${targetPrice.interval}`} organizationId={subscription?.id || "buyer"} destinationPlanCode={targetPlan.code} destinationInterval={targetPrice.interval} executionClass={upgradeAvailability.data?.upgradeExecutionClass} onCompleted={() => { onSuccess?.(); onClose?.(); }} /> : <Alert type="warning" showIcon message="Immediate upgrade is unavailable" description="BidMI needs a captured payment for this active subscription and a configured price for the selected plan and billing interval. You can schedule the change at renewal instead." /> : null}
      {preview?.overQuota?.length > 0 && <Alert type="warning" showIcon message="Current usage exceeds this plan’s limits" description={<><List size="small" dataSource={preview.overQuota} renderItem={(item) => <List.Item><Text>{item.resource}: {item.used} used; plan limit {item.targetLimit}</Text></List.Item>} />{isDowngrade ? "Reduce usage before scheduling this downgrade. BidMI will not remove organization data." : "The change can be applied, but quota use is already above the destination plan’s limit."}</>} />}
      {preview?.featureChanges?.length > 0 && <Alert type="info" showIcon message="Feature changes" description={preview.featureChanges.map((change) => `${change.targetEnabled ? "+" : "−"} ${change.feature}`).join(" · ")} />}
      {!preview?.requestAvailable && preview?.requestBlockers?.length > 0 && <Alert type="error" showIcon message="This subscription cannot be changed right now" description={preview.requestBlockers.join("; ")} />}
    </Space>}
  </Modal>;
}

export default PlanChangeModal;

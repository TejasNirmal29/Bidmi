import React, { useCallback, useEffect, useMemo, useState } from "react";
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

export function PlanChangeModal({ open, onClose, currentPlan, currentInterval, targetPlan, targetPrice, subscription, onSuccess, onAuthorizeReplacement, notify }) {
  const [timing, setTiming] = useState("now");
  const [authorizingReplacement, setAuthorizingReplacement] = useState(false);
  const [upgradeCompleted, setUpgradeCompleted] = useState(false);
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
  const isAnnualCommitmentUpgrade = targetPlan?.code === currentPlanCode && currentInterval === "MONTH" && targetPrice?.interval === "YEAR";
  const sameOrHigherInterval = currentInterval === targetPrice?.interval || (currentInterval === "MONTH" && targetPrice?.interval === "YEAR");
  const immediateUpgradeSupported = (targetIsHigherTier || isAnnualCommitmentUpgrade) && sameOrHigherInterval;
  const suggestedTiming = useMemo(() => immediateUpgradeSupported ? "now" : "cycle_end", [immediateUpgradeSupported]);
  useEffect(() => { if (open) setTiming(suggestedTiming); }, [open, suggestedTiming]);
  useEffect(() => { if (open) setUpgradeCompleted(false); }, [open, targetPlan?.code, targetPrice?.interval]);

  const handleImmediateUpgradeCompleted = useCallback((operation) => {
    const completedPlan = operation?.snapshot?.destinationPlanCode || targetPlan?.name || "selected";
    setUpgradeCompleted(true);
    notify?.("success", {
      message: "Upgrade complete",
      description: `Your ${completedPlan} plan is active. The upgraded features and limits are now available.`,
    });
    void Promise.resolve(onSuccess?.());
    onClose?.();
  }, [notify, onClose, onSuccess, targetPlan?.name]);

  if (!open || !targetPlan || !targetPrice) return null;
  const isIntervalDowngrade = targetPlan.code === currentPlanCode && currentInterval === "YEAR" && targetPrice.interval === "MONTH";
  const isDowngrade = targetIsLowerTier || isIntervalDowngrade;
  const isUpgrade = targetIsHigherTier || isAnnualCommitmentUpgrade;
  const isIntervalChange = targetPlan.code === currentPlanCode && currentInterval !== targetPrice.interval;
  // Monthly-to-annual upgrades can collect a prorated top-up for the current
  // monthly period; the annual recurring plan begins at that period boundary.
  // Annual-to-monthly changes remain at renewal to preserve prepaid value.
  const effectiveDate = timing === "now"
    ? isAnnualCommitmentUpgrade
      ? `Checkout now; annual billing starts at renewal${subscription?.currentPeriodEnd ? ` (${formatIndianDate(subscription.currentPeriodEnd)})` : ""}`
      : "After Razorpay confirms the upgrade"
    : `At renewal${subscription?.currentPeriodEnd ? ` (${formatIndianDate(subscription.currentPeriodEnd)})` : ""}`;
  const scheduleLabel = isIntervalChange ? "Schedule interval change" : isDowngrade ? "Schedule downgrade" : "Upgrade at period end";

  const confirmScheduled = async () => {
    setAuthorizingReplacement(true);
    try {
      const idempotencyKey = `plan-change-${subscription?.id || "org"}-${targetPlan.code}-${targetPrice.interval}-${timing}-${globalThis.crypto.randomUUID()}`;
      const result = await requestPlanChange({ planCode: targetPlan.code, interval: targetPrice.interval, timing: "cycle_end", idempotencyKey }).unwrap();
      if (result?.replacementRequired && result?.subscriptionId) {
        if (!onAuthorizeReplacement) throw new Error("Secure Razorpay authorization is unavailable. Your existing plan is unchanged.");
        const authorizationResult = await onAuthorizeReplacement(result);
        if (authorizationResult?.dismissed) {
          onClose?.();
          return;
        }
      } else if (result?.status !== "SCHEDULED") {
        throw new Error("Razorpay did not confirm that the replacement subscription is scheduled.");
      }
      setUpgradeCompleted(true);
      onSuccess?.();
      onClose?.();
    } catch (error) {
      notify?.("error", "Plan change failed", error?.data?.message || error?.message || "Razorpay could not confirm this plan change.");
    } finally {
      setAuthorizingReplacement(false);
    }
  };

  const isBlocked = Boolean(!isPreviewLoading && preview && !preview.requestAvailable && preview.requestBlockers?.length > 0);

  return <Modal
    title={<Space>{isDowngrade ? <ArrowDownOutlined /> : preview?.direction === "ANNUAL_COMMITMENT_UPGRADE" ? <SwapOutlined /> : <ArrowUpOutlined />} Change subscription plan</Space>}
    open={open && !upgradeCompleted} onCancel={onClose} destroyOnClose width={600}
    footer={<Space><Button onClick={onClose} disabled={isRequesting || authorizingReplacement}>Close</Button>{!isBlocked && timing === "cycle_end" && <Button type="primary" loading={isRequesting || authorizingReplacement} disabled={isPreviewLoading || !preview?.requestAvailable || authorizingReplacement || (isDowngrade && preview?.overQuota?.length > 0)} onClick={confirmScheduled}>{scheduleLabel}</Button>}</Space>}
  >
    {isPreviewLoading ? <div style={{ textAlign: "center", padding: 32 }}><Spin tip="Checking your plan and usage…" /></div> : previewError ? <Alert type="error" showIcon message="Could not load plan change details" description={previewError?.data?.message || "Reload the page and try again."} /> : isBlocked ? (
      <Alert type="error" showIcon message="This subscription cannot be changed right now" description={preview.requestBlockers.join("; ")} />
    ) : <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Descriptions bordered size="small" column={1}>
        <Descriptions.Item label="Current plan">{currentPlan?.name || preview?.current?.planCode} · {currentInterval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="New plan">{targetPlan.name} · {targetPrice.interval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="Recurring price">{money(targetPrice.amountMinor, targetPrice.currency)} / {targetPrice.interval === "YEAR" ? "year" : "month"}</Descriptions.Item>
        <Descriptions.Item label="Effective date">{effectiveDate}</Descriptions.Item>
        <Descriptions.Item label="Amount due now">{timing === "cycle_end" ? "No plan-change payment now" : "The verified prorated quote appears below before confirmation"}</Descriptions.Item>
      </Descriptions>
      <Radio.Group value={timing} onChange={(event) => setTiming(event.target.value)} optionType="button" buttonStyle="solid">
        <Radio.Button value="now" disabled={!immediateUpgradeSupported}>{isAnnualCommitmentUpgrade ? "Switch to annual now" : "Upgrade now"}</Radio.Button><Radio.Button value="cycle_end">At renewal</Radio.Button>
      </Radio.Group>
      {timing === "cycle_end" ? <Alert type="info" showIcon message="Authorize the new plan to schedule it for renewal" description={`Razorpay will authorize a replacement mandate now, but will not charge the new recurring price until ${subscription?.currentPeriodEnd ? formatIndianDate(subscription.currentPeriodEnd) : "the current period ends"}. Your current plan stays active through that date.`} /> : isUpgrade ? upgradeAvailability.isLoading ? <Spin /> : upgradeAvailability.data?.razorpayMockUpgradeAvailable ? <RazorpayMockUpgradeFlow key={`${targetPlan.code}-${targetPrice.interval}`} organizationId={subscription?.id || "buyer"} destinationPlanCode={targetPlan.code} destinationInterval={targetPrice.interval} executionClass={upgradeAvailability.data?.upgradeExecutionClass} onCompleted={handleImmediateUpgradeCompleted} /> : <Alert type="warning" showIcon message="Immediate upgrade is unavailable" description="BidMI needs a captured payment for this active subscription and a configured price for the selected plan and billing interval. You can schedule the change at renewal instead." /> : null}
      {preview?.overQuota?.length > 0 && <Alert type="warning" showIcon message="Current usage exceeds this plan’s limits" description={<><List size="small" dataSource={preview.overQuota} renderItem={(item) => <List.Item><Text>{item.resource}: {item.used} used; plan limit {item.targetLimit}</Text></List.Item>} />{isDowngrade ? "Reduce usage before scheduling this downgrade. BidMI will not remove organization data." : "The change can be applied, but quota use is already above the destination plan’s limit."}</>} />}
      {preview?.featureChanges?.length > 0 && <Alert type="info" showIcon message="Feature changes" description={preview.featureChanges.map((change) => `${change.targetEnabled ? "+" : "−"} ${change.feature}`).join(" · ")} />}
    </Space>}
  </Modal>;
}

export default PlanChangeModal;

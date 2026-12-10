import React, { useEffect, useMemo, useState } from "react";
import { Alert, Button, Descriptions, List, Modal, Radio, Space, Spin, Tag, Typography } from "antd";
import { ArrowDownOutlined, ArrowUpOutlined, SwapOutlined } from "@ant-design/icons";
import { usePreviewBillingPlanChangeMutation, useRequestBillingPlanChangeMutation } from "@/redux/api/billingApi";

const { Text } = Typography;
const money = (minor, currency = "INR") => minor == null ? "Unavailable" : new Intl.NumberFormat("en-IN", {
  style: "currency", currency, maximumFractionDigits: 2,
}).format(minor / 100);

export function PlanChangeModal({ open, onClose, currentPlan, currentInterval, targetPlan, targetPrice, subscription, onSuccess, notify }) {
  const [timing, setTiming] = useState("now");
  const [previewPlanChange, { data: preview, isLoading: isPreviewLoading, error: previewError }] = usePreviewBillingPlanChangeMutation();
  const [requestPlanChange, { isLoading: isRequesting }] = useRequestBillingPlanChangeMutation();

  useEffect(() => {
    if (open && targetPlan && targetPrice) {
      previewPlanChange({ planCode: targetPlan.code, interval: targetPrice.interval }).catch(() => {});
    }
  }, [open, targetPlan, targetPrice, previewPlanChange]);

  const suggestedTiming = useMemo(() => preview?.direction === "DOWNGRADE_OR_MIXED" ? "cycle_end" : "now", [preview?.direction]);
  useEffect(() => { if (open) setTiming(suggestedTiming); }, [open, suggestedTiming]);

  if (!open || !targetPlan || !targetPrice) return null;
  const isDowngrade = preview?.direction === "DOWNGRADE_OR_MIXED";
  const effectiveDate = timing === "now" ? "Immediately after Razorpay confirms the change" : `At renewal${subscription?.currentPeriodEnd ? ` (${new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN")})` : ""}`;

  const confirm = async () => {
    try {
      const idempotencyKey = `plan-change-${subscription?.id || "org"}-${targetPlan.code}-${targetPrice.interval}-${timing}-${globalThis.crypto.randomUUID()}`;
      const result = await requestPlanChange({ planCode: targetPlan.code, interval: targetPrice.interval, timing, idempotencyKey }).unwrap();
      const scheduled = result?.status === "SCHEDULED";
      notify?.("success", scheduled ? "Plan change scheduled" : "Plan changed", scheduled
        ? `${targetPlan.name} will take effect at renewal. Your current plan and limits remain active until then.`
        : `Razorpay confirmed the change to ${targetPlan.name}.`);
      onSuccess?.();
      onClose?.();
    } catch (error) {
      notify?.("error", "Plan change failed", error?.data?.message || error?.message || "Razorpay could not confirm this plan change.");
    }
  };

  return <Modal
    title={<Space>{isDowngrade ? <ArrowDownOutlined /> : preview?.direction === "INTERVAL_CHANGE" ? <SwapOutlined /> : <ArrowUpOutlined />} Change subscription plan</Space>}
    open={open} onCancel={onClose} destroyOnClose width={600}
    footer={<Space><Button onClick={onClose} disabled={isRequesting}>Keep current plan</Button><Button type="primary" loading={isRequesting} disabled={isPreviewLoading || !preview?.requestAvailable || (isDowngrade && preview?.overQuota?.length > 0)} onClick={confirm}>{timing === "now" ? "Apply now" : "Schedule for renewal"}</Button></Space>}
  >
    {isPreviewLoading ? <div style={{ textAlign: "center", padding: 32 }}><Spin tip="Checking your plan and usage…" /></div> : previewError ? <Alert type="error" showIcon message="Could not load plan change details" description={previewError?.data?.message || "Reload the page and try again."} /> : <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      <Descriptions bordered size="small" column={1}>
        <Descriptions.Item label="Current plan">{currentPlan?.name || preview?.current?.planCode} · {currentInterval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="New plan">{targetPlan.name} · {targetPrice.interval === "YEAR" ? "Annual" : "Monthly"}</Descriptions.Item>
        <Descriptions.Item label="Recurring price">{money(targetPrice.amountMinor, targetPrice.currency)} / {targetPrice.interval === "YEAR" ? "year" : "month"}</Descriptions.Item>
        <Descriptions.Item label="Effective date">{effectiveDate}</Descriptions.Item>
        <Descriptions.Item label="Amount due now">{timing === "cycle_end" ? "No plan-change payment now" : "Razorpay will apply the subscription’s current billing rules; BidMI does not add a separate full-plan charge."}</Descriptions.Item>
      </Descriptions>
      <Radio.Group value={timing} onChange={(event) => setTiming(event.target.value)} optionType="button" buttonStyle="solid">
        <Radio.Button value="now" disabled={isDowngrade}>Apply now</Radio.Button><Radio.Button value="cycle_end">At renewal</Radio.Button>
      </Radio.Group>
      {timing === "cycle_end" ? <Alert type="info" showIcon message="Current access stays in place until renewal" description={`Your current plan features and limits remain active until ${subscription?.currentPeriodEnd ? new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN") : "the current period ends"}. The new plan applies when Razorpay confirms the scheduled change.`} /> : <Alert type="info" showIcon message="Provider-confirmed change" description="BidMI will show the change as complete only after Razorpay confirms the subscription update. Any amount or mandate behavior is determined by Razorpay for this subscription." />}
      {preview?.overQuota?.length > 0 && <Alert type="warning" showIcon message="Current usage exceeds this plan’s limits" description={<><List size="small" dataSource={preview.overQuota} renderItem={(item) => <List.Item><Text>{item.resource}: {item.used} used; plan limit {item.targetLimit}</Text></List.Item>} />{isDowngrade ? "Reduce usage before scheduling this downgrade. BidMI will not remove organization data." : "The change can be applied, but quota use is already above the destination plan’s limit."}</>} />}
      {preview?.featureChanges?.length > 0 && <Alert type="info" showIcon message="Feature changes" description={preview.featureChanges.map((change) => `${change.targetEnabled ? "+" : "−"} ${change.feature}`).join(" · ")} />}
      {!preview?.requestAvailable && preview?.requestBlockers?.length > 0 && <Alert type="error" showIcon message="This subscription cannot be changed right now" description={preview.requestBlockers.join("; ")} />}
    </Space>}
  </Modal>;
}

export default PlanChangeModal;

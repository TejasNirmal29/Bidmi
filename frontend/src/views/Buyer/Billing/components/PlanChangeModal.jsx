import React, { useEffect, useState } from "react";
import { Modal, Typography, Space, Alert, Tag, Divider, Row, Col, Button, Spin, List } from "antd";
import { ArrowRightOutlined, CheckCircleOutlined, ExclamationCircleOutlined, ArrowUpOutlined, ArrowDownOutlined, SwapOutlined, InfoCircleOutlined } from "@ant-design/icons";
import { useGetBillingUpgradeAvailabilityQuery, usePreviewBillingPlanChangeMutation, useRequestBillingPlanChangeMutation } from "@/redux/api/billingApi";
import { UpgradeReviewDemo } from "./UpgradeReviewDemo";
import { ConnectedAutomaticUpgradeReview } from "./ConnectedAutomaticUpgradeReview";
import { RazorpayMockUpgradeFlow } from "./RazorpayMockUpgradeFlow";

const { Text, Title, Paragraph } = Typography;

function formatCurrency(minor, currency = "INR") {
  if (minor == null) return "—";
  const major = minor / 100;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(major);
}

export function PlanChangeModal({
  open,
  onClose,
  currentPlan,
  currentInterval,
  targetPlan,
  targetPrice,
  subscription,
  onSuccess,
  notify,
}) {
  const [demoOpen, setDemoOpen] = useState(false);
  const [previewPlanChange, { data: preview, isLoading: isPreviewLoading, error: previewError }] = usePreviewBillingPlanChangeMutation();
  const [requestPlanChange, { isLoading: isRequesting }] = useRequestBillingPlanChangeMutation();
  const availabilityQuery = useGetBillingUpgradeAvailabilityQuery(undefined, {
    skip: !open,
  });

  useEffect(() => {
    if (open && targetPlan && targetPrice) {
      previewPlanChange({
        planCode: targetPlan.code,
        interval: targetPrice.interval,
      }).catch(() => {});
    }
  }, [open, targetPlan, targetPrice, previewPlanChange]);

  if (!open || !targetPlan || !targetPrice) return null;

  const handleConfirm = async () => {
    try {
      const idempotencyKey = `plan-change-${subscription?.id || "org"}-${targetPlan.code}-${targetPrice.interval}-${Date.now()}`;
      await requestPlanChange({
        planCode: targetPlan.code,
        interval: targetPrice.interval,
        idempotencyKey,
      }).unwrap();

      if (notify) {
        notify("success", "Plan Change Requested", `Your request to change to ${targetPlan.name} (${targetPrice.interval === "YEAR" ? "Annual" : "Monthly"}) has been submitted.`);
      }
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      const msg = err?.data?.message || err?.message || "Failed to submit plan change request.";
      if (notify) {
        notify("error", "Plan Change Failed", msg);
      }
    }
  };

  const isUpgrade = preview?.direction === "UPGRADE_OR_MIXED";
  const isDowngrade = preview?.direction === "DOWNGRADE_OR_MIXED";
  const isIntervalChange = preview?.direction === "INTERVAL_CHANGE";

  const directionTag = isUpgrade ? (
    <Tag color="green" icon={<ArrowUpOutlined />}>Upgrade</Tag>
  ) : isDowngrade ? (
    <Tag color="orange" icon={<ArrowDownOutlined />}>Downgrade (Period-End)</Tag>
  ) : (
    <Tag color="blue" icon={<SwapOutlined />}>Billing Term Switch</Tag>
  );

  return (
    <>
    <Modal
      title={
        <Space>
          <span>Confirm Subscription Plan Change</span>
          {preview ? directionTag : null}
        </Space>
      }
      open={open}
      onCancel={onClose}
      footer={[
        <Button key="cancel" onClick={onClose} disabled={isRequesting}>
          Cancel
        </Button>,
        isUpgrade ? (
          <Button key="demo" icon={<InfoCircleOutlined />} onClick={() => setDemoOpen(true)}>
            View upgrade example
          </Button>
        ) : null,
        !isUpgrade ? (
          <Button
            key="submit"
            type="primary"
            loading={isRequesting}
            disabled={isPreviewLoading || !preview?.requestAvailable || preview?.overQuota?.length > 0}
            onClick={handleConfirm}
          >
            Submit Plan Change Request
          </Button>
        ) : null,
      ]}
      width={560}
      destroyOnClose
    >
      {isPreviewLoading ? (
        <div style={{ textAlign: "center", padding: "40px 0" }}>
          <Spin size="large" tip="Calculating plan change preview..." />
        </div>
      ) : previewError ? (
        <Alert
          type="error"
          showIcon
          message="Unable to preview plan change"
          description={previewError?.data?.message || "Could not retrieve change terms for this plan selection."}
          style={{ marginTop: 16 }}
        />
      ) : (
        <div style={{ marginTop: 12 }}>
          {/* Plan Comparison Summary */}
          <div style={{ background: "#fafafa", padding: 16, borderRadius: 8, border: "1px solid #f0f0f0" }}>
            <Row align="middle" justify="space-between">
              <Col span={10}>
                <Text type="secondary" style={{ fontSize: 12 }}>Current Plan</Text>
                <div>
                  <Text strong style={{ fontSize: 15 }}>{currentPlan?.name || preview?.current?.planCode}</Text>
                  <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                    {currentInterval === "YEAR" ? "Annual" : "Monthly"} billing
                  </Text>
                </div>
              </Col>
              <Col span={4} style={{ textAlign: "center" }}>
                <ArrowRightOutlined style={{ fontSize: 18, color: "#1677ff" }} />
              </Col>
              <Col span={10} style={{ textAlign: "right" }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Target Plan</Text>
                <div>
                  <Text strong style={{ fontSize: 15, color: "#1677ff" }}>{targetPlan?.name || preview?.target?.planCode}</Text>
                  <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                    {targetPrice?.interval === "YEAR" ? "Annual" : "Monthly"} billing
                  </Text>
                </div>
              </Col>
            </Row>
          </div>

          {/* Pricing & GST details */}
          <div style={{ marginTop: 16, padding: "12px 16px", background: "#f6ffed", border: "1px solid #b7eb8f", borderRadius: 8 }}>
            <Row justify="space-between" align="middle">
              <Col>
                <Text strong style={{ color: "#389e0d" }}>Target Plan Rate:</Text>
                <Text style={{ display: "block", fontSize: 11, color: "#52c41a" }}>
                  {targetPrice?.taxRateBasisPoints ? `Includes ${targetPrice.taxRateBasisPoints / 100}% GST` : "Tax calculated at checkout"}
                </Text>
              </Col>
              <Col style={{ textAlign: "right" }}>
                <Text strong style={{ fontSize: 16, color: "#237804" }}>
                  {formatCurrency(targetPrice?.amountMinor, targetPrice?.currency)}
                </Text>
                <Text type="secondary" style={{ fontSize: 12, display: "block" }}>
                  / {targetPrice?.interval === "YEAR" ? "year" : "month"}
                </Text>
              </Col>
            </Row>
          </div>

          {/* Effective Timing & Terms */}
          <div style={{ marginTop: 16 }}>
            {isDowngrade ? (
              <Alert
                type="info"
                showIcon
                icon={<ExclamationCircleOutlined />}
                message="Downgrade Takes Effect at Period End"
                description={
                  <span>
                    Your current plan capabilities remain <strong>fully active</strong> until{" "}
                    <strong>{subscription?.currentPeriodEnd ? new Date(subscription.currentPeriodEnd).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "the end of your current cycle"}</strong>.
                    No immediate credit or refund applies. The new plan rate will begin on your next cycle.
                  </span>
                }
              />
            ) : isUpgrade ? (
              <Alert
                type="info"
                showIcon
                icon={<CheckCircleOutlined />}
                message="Upgrade preparation only"
                description="The connected preview can record a non-chargeable demonstration acknowledgment. It does not request Platform Admin approval, authorize payment, or change your subscription."
              />
            ) : (
              <Alert
                type="info"
                showIcon
                message="Billing Term Switch"
                description={`Switching from ${currentInterval === "YEAR" ? "Annual" : "Monthly"} to ${targetPrice.interval === "YEAR" ? "Annual" : "Monthly"} billing will apply at the start of your next billing term.`}
              />
            )}
          </div>

          {/* Quota warnings if any */}
          {preview?.overQuota && preview.overQuota.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Alert
                type="warning"
                showIcon
                message="Usage Exceeds Target Plan Quotas"
                description={
                  <div>
                    <Text>Your current organization usage exceeds the limits of the target plan:</Text>
                    <List
                      size="small"
                      dataSource={preview.overQuota}
                      renderItem={(item) => (
                        <List.Item>
                          <Text type="danger">{item.resource}:</Text> Using {item.used} (Target limit: {item.targetLimit})
                        </List.Item>
                      )}
                    />
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      Please resolve excess usage before this plan change can be finalized.
                    </Text>
                  </div>
                }
              />
            </div>
          )}

          {/* Feature differences if any */}
          {preview?.featureChanges && preview.featureChanges.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <Text strong style={{ fontSize: 13 }}>Feature Adjustments:</Text>
              <List
                size="small"
                dataSource={preview.featureChanges}
                renderItem={(item) => (
                  <List.Item style={{ padding: "4px 0" }}>
                    <Space>
                      {item.targetEnabled ? (
                        <Tag color="green">+ Added</Tag>
                      ) : (
                        <Tag color="volcano">- Removed</Tag>
                      )}
                      <Text style={{ fontSize: 13 }}>{item.feature}</Text>
                    </Space>
                  </List.Item>
                )}
              />
            </div>
          )}

          {/* Request blockers if any */}
          {!preview?.requestAvailable && preview?.requestBlockers && (
            <div style={{ marginTop: 16 }}>
              <Alert
                type="warning"
                showIcon
                message="Plan Change Currently Blocked"
                description={preview.requestBlockers.join("; ")}
              />
            </div>
          )}
        </div>
      )}
      {isUpgrade && <ConnectedAutomaticUpgradeReview planCode={targetPlan.code} interval={targetPrice.interval} />}
      {isUpgrade &&
        import.meta.env.MODE !== "production" &&
        (targetPlan?.code === "BUSINESS" || targetPlan?.code === "ENTERPRISE") &&
        (targetPrice?.interval === "MONTH" || targetPrice?.interval === "YEAR") &&
        availabilityQuery.isSuccess &&
        !availabilityQuery.isError &&
        availabilityQuery.data?.razorpayMockUpgradeAvailable === true && (
        <div style={{ marginTop: 16 }}>
          <RazorpayMockUpgradeFlow
            organizationId={currentPlan?.organizationId || preview?.organizationId || "default"}
            destinationPlanCode={targetPlan.code}
            onCompleted={() => onClose?.()}
          />
        </div>
      )}
    </Modal>
    <UpgradeReviewDemo
      open={demoOpen}
      onClose={() => setDemoOpen(false)}
      currentPlan={currentPlan || { code: preview?.current?.planCode, name: preview?.current?.planCode }}
      destinationPlan={targetPlan}
      interval={targetPrice.interval}
    />
    </>
  );
}

export default PlanChangeModal;

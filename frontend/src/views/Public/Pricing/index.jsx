import React, { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { Alert, Button, Card, Col, Empty, Flex, Grid, Row, Segmented, Skeleton, Space, Tag, Typography } from "antd";
import { CheckCircleFilled } from "@ant-design/icons";
import { CUSTOMER_PLAN_FEATURE_DEFS, formatCustomerPlanLimit, getCustomerPlanPolicy, isCustomerPlanFeatureIncluded } from "@config/planFeatures";
import { useGetBillingPlansQuery, useGetPublicBillingCatalogQuery } from "@redux/api/billingApi";

const { Title, Text, Paragraph } = Typography;
const { useBreakpoint } = Grid;
function money(price) {
  if (!Number.isSafeInteger(price?.amountMinor) || !price?.currency) return null;
  try {
    const locale = price.currency === "INR" ? "en-IN" : undefined;
    const hasPaise = price.amountMinor % 100 !== 0;
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: price.currency,
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(price.amountMinor / 100);
  } catch {
    return null;
  }
}

function buyerBillingTarget(code, interval) {
  const query = new URLSearchParams({ planCode: code });
  if (interval === "MONTH" || interval === "YEAR") query.set("interval", interval);
  return `/buyer/billing?${query.toString()}`;
}

export default function PublicPricing() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const screens = useBreakpoint();
  const auth = useSelector((state) => state.auth);
  const catalogQuery = useGetPublicBillingCatalogQuery();
  const isBuyer = Boolean(auth.accessToken && auth.user?.role?.toUpperCase() === "BUYER");
  const buyerCatalogQuery = useGetBillingPlansQuery(undefined, { skip: !isBuyer });
  const catalog = catalogQuery.data;
  const availableIntervals = catalog?.availableIntervals ?? [];
  const currentPlanCode = isBuyer ? buyerCatalogQuery.data?.currentPlanCode : null;
  const currentPlanInterval = isBuyer ? buyerCatalogQuery.data?.currentPlanInterval : null;
  const [interval, setInterval] = useState(() => availableIntervals.includes("MONTH") ? "MONTH" : availableIntervals[0] ?? "MONTH");
  const requestedPlanCode = searchParams.get("planCode")?.trim().toUpperCase();
  const selectedPlanCode = /^[A-Z0-9_-]{1,40}$/.test(requestedPlanCode ?? "") ? requestedPlanCode : null;

  React.useEffect(() => {
    if (availableIntervals.length && !availableIntervals.includes(interval)) {
      setInterval(availableIntervals.includes("MONTH") ? "MONTH" : availableIntervals[0]);
    }
  }, [availableIntervals.join("|"), interval]);

  const plans = useMemo(() => catalog?.plans ?? [], [catalog?.plans]);

  function selectPlan(plan) {
    if (!plan) return;
    const selectedInterval = plan.prices?.some((price) => price.interval === interval)
      ? interval
      : plan.prices?.[0]?.interval;
    const target = buyerBillingTarget(plan.code, selectedInterval);
    if (auth.accessToken && auth.user?.role?.toUpperCase() === "BUYER") {
      navigate(target);
      return;
    }
    // New buyers must create and verify their organization profile before
    // choosing a plan. The verified buyer login flow routes billing-enforced
    // organizations to /buyer/billing, where approved prices can be checked
    // and checkout is still guarded by the server-side billing policy.
    navigate("/auth/buyer-register");
  }

  return (
    <main style={{ minHeight: "100vh", padding: screens.md ? "48px 24px" : "28px 14px", background: "#f7f5f6" }}>
      <div style={{ maxWidth: 1200, margin: "0 auto" }}>
        <Flex vertical align="center" style={{ textAlign: "center", marginBottom: 28 }}>
          <Tag color="purple">BID MI organization plans</Tag>
          <Title level={1} style={{ fontSize: screens.md ? undefined : 30, margin: "12px 0 4px" }}>Choose a plan for your team</Title>
          <Paragraph type="secondary" style={{ maxWidth: 720 }}>
            Compare currently published BID MI plans. Prices and entitlements come from the approved plan catalog.
          </Paragraph>
          {catalog?.trial?.approved ? <Alert type="info" showIcon message={`Trial terms are approved for ${catalog.trial.durationDays} days.`} description="Trial access is offered only where the plan and server-side trial policy permit enrollment." /> : null}
        </Flex>

        {catalogQuery.isLoading ? (
          <Row gutter={[16, 16]}>{[0, 1, 2].map((key) => <Col key={key} xs={24} md={8}><Card><Skeleton active /></Card></Col>)}</Row>
        ) : catalogQuery.isError ? (
          <Alert type="warning" showIcon message="Plan information could not be loaded" description="No plan or pricing assumptions are being shown. Retry after the billing catalog is available." />
        ) : (
          <Space direction="vertical" size={20} style={{ width: "100%" }}>
            {availableIntervals.length > 1 ? (
              <Flex justify="center"><Segmented value={availableIntervals.includes(interval) ? interval : availableIntervals[0]} onChange={setInterval} options={availableIntervals.map((value) => ({ value, label: value === "MONTH" ? "Monthly" : "Yearly (5% off)" }))} /></Flex>
            ) : null}
            {catalog?.checkoutReady !== true ? (
              <Alert type="warning" showIcon message="Checkout is not available yet" description={catalog?.policyBlockers?.length ? catalog.policyBlockers.join(" · ") : "Commercial approval or provider test-mode readiness is pending. No payment can be started from this page."} />
            ) : null}
            {plans.length === 0 ? <Empty description="No published plans are available yet." /> : null}
            <Row gutter={[16, 16]} align="stretch">
              {plans.map((plan) => {
                const price = plan.prices?.find((item) => item.interval === interval);
                const gstBps = price?.taxInclusive && price?.taxRateBasisPoints ? price.taxRateBasisPoints : null;
                const basePrice = price && gstBps
                  ? { ...price, amountMinor: Math.round((price.amountMinor * 10000) / (10000 + gstBps)) }
                  : price;
                const formattedPrice = money(basePrice);
                const formattedTotal = gstBps ? money(price) : null;
                const configured = plan.planDefinitionConfigured !== false;
                return (
                  <Col key={plan.code} xs={24} md={8}>
                    <Card style={{ height: "100%", borderRadius: 14, borderColor: selectedPlanCode === plan.code || plan.isDefault ? "#701a40" : undefined }}>
                      <Space direction="vertical" size={14} style={{ width: "100%" }}>
                        <Flex align="center" justify="space-between" gap={8}>
                          <Title level={2} style={{ margin: 0 }}>{plan.name}</Title>
                          <Flex gap={4}>{plan.isDefault ? <Tag color="purple">Default</Tag> : null}{selectedPlanCode === plan.code ? <Tag color="blue">Selected</Tag> : null}{currentPlanCode === plan.code && (!currentPlanInterval || currentPlanInterval === interval) ? <Tag color="purple">Current plan</Tag> : null}</Flex>
                        </Flex>
                        <Paragraph type="secondary" style={{ minHeight: 44, margin: 0 }}>
                          {configured ? plan.description || "Plan details are managed by BID MI." : "Plan details are currently unavailable."}
                        </Paragraph>
                        <div>
                          <Text strong>Iravya Procurement</Text>
                          <div><Tag color="green">Included · Unlimited</Tag></div>
                        </div>
                        <div>
                          <Title level={3} style={{ margin: 0, color: "#701a40" }}>
                            {formattedPrice ? `${formattedPrice}/${interval === "MONTH" ? "month" : "year"}` : "Pricing unavailable"}
                          </Title>
                          {formattedPrice ? (
                            <Space size={6} wrap style={{ marginTop: 4 }}>
                              <Text type="secondary">
                                {formattedTotal ? `+ ${gstBps / 100}% GST (${formattedTotal} at checkout)` : "+ applicable GST"}
                              </Text>
                              {interval === "YEAR" ? <Tag color="green" style={{ margin: 0 }}>5% annual discount</Tag> : null}
                            </Space>
                          ) : null}
                        </div>
                        {configured ? (
                          <>
                            <div><Text strong>Plan allowances</Text><div>Vendors: {formatCustomerPlanLimit(plan, "maxVendors")}</div><div>Super Admins: {formatCustomerPlanLimit(plan, "maxSuperAdmins")}</div><div>Employees: {formatCustomerPlanLimit(plan, "maxEmployees")}</div><div>Published Buyer RFQs per month: {formatCustomerPlanLimit(plan, "monthlyBidLimit")}</div></div>
                            <div aria-label={`${plan.name} included features`}>
                              <Text strong>Included features</Text>
                              {CUSTOMER_PLAN_FEATURE_DEFS.map((feature) => {
                                const included = getCustomerPlanPolicy(plan)
                                  ? isCustomerPlanFeatureIncluded(plan, feature.key)
                                  : plan.features?.[feature.key] === true;
                                return <Flex key={feature.key} align="center" gap={8} style={{ paddingBlock: 3 }}><CheckCircleFilled style={{ color: included ? "#389e0d" : "#bfbfbf" }} /><Text type={included ? undefined : "secondary"}>{feature.label}</Text></Flex>;
                              })}
                            </div>
                          </>
                        ) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Plan features and limits have not been approved for publication." />}
                        <Button type="primary" block disabled={!configured || (isBuyer && !price)} onClick={() => selectPlan(plan)}>
                          {!configured ? "Plan unavailable" : isBuyer ? (price ? "Select plan" : "Pricing unavailable") : "Create buyer profile to view plans"}
                        </Button>
                      </Space>
                    </Card>
                  </Col>
                );
              })}
            </Row>
          </Space>
        )}
      </div>
    </main>
  );
}

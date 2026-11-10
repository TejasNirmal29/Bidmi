import { RAZORPAY_PLAN_CANDIDATES } from "../domain/razorpay-plan-candidates.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";

export interface ReadOnlyPlanProvider {
  fetchPlan(planId: string): Promise<Record<string, unknown>>;
}

/** Read-only provider verification cannot coexist with checkout, ingress, entitlements, or Live Mode. */
export function assertReadOnlyVerificationRuntime(env: NodeJS.ProcessEnv): string {
  if (!isRazorpayTestMode(env) || env.BILLING_LIVE_MODE_AUTHORIZED === "true" ||
      env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" || env.BILLING_RAZORPAY_WEBHOOK_ENABLED === "true" ||
      env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true") {
    throw new Error("Plan verification requires Test Mode with checkout, webhook ingress, entitlement activation, and Live Mode disabled");
  }
  const config = readRazorpayConfig(env);
  if (!config.enabled || !config.keyId?.startsWith("rzp_test_") || config.mode !== "razorpay_test") {
    throw new Error("A valid Razorpay Test Mode credential is required");
  }
  const accountId = env.RAZORPAY_ACCOUNT_ID?.trim() ?? "";
  if (!/^acc_[A-Za-z0-9]+$/.test(accountId)) throw new Error("A valid Razorpay merchant Account ID is required");
  if (env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED !== "true" || !env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF?.trim()) {
    throw new Error("Separate read-only provider verification authorization is required");
  }
  return accountId;
}

/** Validate local policy before any provider request. Provider plans carry gross paise amounts. */
export function validateReadOnlyPlanPolicy(policy: CommercialPolicy): void {
  if (policy.prices.length !== RAZORPAY_PLAN_CANDIDATES.length) {
    throw new Error("Commercial policy must contain exactly the six BID MI plan mappings");
  }
  if (!policy.subscriptionTerm.approved ||
      policy.subscriptionTerm.decisionRef !== "docs/billing/BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md" ||
      policy.subscriptionTerm.cycleCounts.MONTH !== 12 || policy.subscriptionTerm.cycleCounts.YEAR !== 1) {
    throw new Error("The owner-approved finite subscription cycle policy is missing or inconsistent");
  }
  if (policy.enterpriseSelfService.enabled !== false) {
    throw new Error("Enterprise self-service must remain disabled during the initial Test Mode verification");
  }
  for (const expected of RAZORPAY_PLAN_CANDIDATES) {
    const matches = policy.prices.filter((price) => price.planCode === expected.planCode && price.interval === expected.interval);
    const price = matches[0];
    if (matches.length !== 1 || !price?.approved || !price.approvalRef || price.currency !== "INR" ||
        price.amountMinor !== expected.grossAmountMinor || price.razorpayPlanId !== expected.razorpayPlanId) {
      throw new Error(`Approved policy mapping is missing or inconsistent for ${expected.key}`);
    }
  }
  if (new Set(policy.prices.map((price) => price.razorpayPlanId)).size !== RAZORPAY_PLAN_CANDIDATES.length) {
    throw new Error("Razorpay Plan IDs must be unique across the six BID MI mappings");
  }
}

/** This path performs provider GETs only; it never creates subscriptions, payments, or plans. */
export async function verifySixPlansReadOnly(provider: ReadOnlyPlanProvider, policy: CommercialPolicy): Promise<string[]> {
  validateReadOnlyPlanPolicy(policy);
  const verified: string[] = [];
  for (const expected of RAZORPAY_PLAN_CANDIDATES) {
    const policyPrice = policy.prices.find((price) => price.planCode === expected.planCode && price.interval === expected.interval)!;
    const remote = await provider.fetchPlan(policyPrice.razorpayPlanId);
    const item = remote.item as Record<string, unknown> | undefined;
    const expectedPeriod = expected.interval === "MONTH" ? "monthly" : "yearly";
    if (remote.id !== expected.razorpayPlanId || item?.amount !== expected.grossAmountMinor || item?.currency !== "INR" ||
        remote.period !== expectedPeriod || remote.interval !== 1) {
      throw new Error(`Razorpay Plan ID does not match the approved ${expected.key} price, currency, or interval`);
    }
    verified.push(expected.key);
  }
  return verified;
}

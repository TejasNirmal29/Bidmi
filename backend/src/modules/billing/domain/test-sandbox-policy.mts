import { assertCommercialPolicyReady, type CommercialPolicy } from "./commercial-policy.mts";

export const LOCAL_TEST_SANDBOX_MARKER = "BIDMI_LOCAL_TEST_SANDBOX_V1_NOT_REAL_MONEY";
export const LOCAL_TEST_SANDBOX_AUTH_REF = "LOCAL_TEST_SANDBOX_OWNER_AUTHORIZATION_ONLY";

const expectedPlans = [
  ["BASIC", "MONTH", 1_180_000, "plan_Tvc4oiPXLmRGAv"],
  ["BASIC", "YEAR", 14_160_000, "plan_Tvc75n4yVR7qjF"],
  ["BUSINESS", "MONTH", 2_360_000, "plan_Tvc97TN170jln4"],
  ["BUSINESS", "YEAR", 28_320_000, "plan_TvcBEI2cTJOFAs"],
  ["ENTERPRISE", "MONTH", 3_540_000, "plan_TvcE02k1frJswL"],
  ["ENTERPRISE", "YEAR", 42_480_000, "plan_TvcGQZNV9Ss9Nc"],
] as const;

/** This marker is set only by the explicit local launcher option after DB identity checks. */
export function isLocalTestSandbox(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BIDMI_LOCAL_TEST_SANDBOX_POLICY !== LOCAL_TEST_SANDBOX_MARKER ||
    env.NODE_ENV !== "test" || env.BILLING_MODE !== "test" || env.HOST !== "127.0.0.1" ||
    env.BILLING_CONTROL_ENVIRONMENT !== "local-billing-test-synthetic" ||
    env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER" ||
    env.BIDMI_TEST_EXPECTED_DATABASE !== "bidmi_test_localbilling" ||
    env.BIDMI_TEST_EXPECTED_SYSTEM_ID == null || !/^\d{8,}$/.test(env.BIDMI_TEST_EXPECTED_SYSTEM_ID) ||
    env.BIDMI_LOCAL_TEST_SANDBOX_PROVIDER_WRITE !== "enabled" ||
    env.BIDMI_LOCAL_TEST_SANDBOX_CREDENTIAL_ROTATION_CONFIRMED !== "true" ||
    env.BIDMI_LOCAL_TEST_SANDBOX_MERCHANT_CONFIRMED !== "true" ||
    env.BIDMI_LOCAL_TEST_SANDBOX_WEBHOOK_CONFIRMED !== "true" ||
    env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED !== "true" || env.BILLING_RAZORPAY_TEST_APPROVED !== "true" ||
    env.BILLING_RAZORPAY_TEST_APPROVAL_REF !== LOCAL_TEST_SANDBOX_AUTH_REF ||
    env.BILLING_RAZORPAY_WEBHOOK_ENABLED !== "true" || env.BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED !== "true" ||
    !env.BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF?.startsWith("LOCAL_TEST_SANDBOX_") ||
    env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true" || env.BILLING_INVOICE_INTEGRATION_ENABLED === "true" ||
    env.BILLING_LIVE_MODE_AUTHORIZED === "true" || env.BILLING_LIVE_MODE_APPROVED === "true") return false;
  try {
    const database = new URL(env.DATABASE_URL ?? "");
    return ["127.0.0.1", "localhost", "::1"].includes(database.hostname) &&
      database.pathname.slice(1) === "bidmi_test_localbilling" &&
      database.port === env.BIDMI_TEST_EXPECTED_PORT &&
      decodeURIComponent(database.username) === env.BIDMI_TEST_EXPECTED_USER;
  } catch { return false; }
}

/** Finance fields must remain pending; only synthetic prices and lifecycle rules are allowed here. */
export function localTestSandboxPolicyBlockers(policy: CommercialPolicy): string[] {
  const blockers: string[] = [];
  if (!policy.checkoutEnabled) blockers.push("sandbox checkout policy is disabled");
  if (policy.tax.approved || policy.tax.decisionRef || policy.invoice.approved || policy.invoice.decisionRef) {
    blockers.push("sandbox policy must not carry Finance or invoice approval evidence");
  }
  if (policy.enterpriseSelfService.enabled !== false) blockers.push("Enterprise must remain Contact Sales only in the sandbox");
  if (policy.subscriptionTerm.cycleCounts.MONTH !== 12 || policy.subscriptionTerm.cycleCounts.YEAR !== 1) {
    blockers.push("sandbox subscription cycles must be monthly=12 and yearly=1");
  }
  if (policy.prices.length !== expectedPlans.length) blockers.push("sandbox policy must contain exactly the six approved synthetic plan mappings");
  for (const [planCode, interval, amountMinor, razorpayPlanId] of expectedPlans) {
    const rows = policy.prices.filter((price) => price.planCode === planCode && price.interval === interval);
    if (rows.length !== 1 || rows[0]?.currency !== "INR" || rows[0]?.amountMinor !== amountMinor ||
      rows[0]?.razorpayPlanId !== razorpayPlanId || rows[0]?.approved !== true ||
      !rows[0]?.approvalRef?.startsWith("LOCAL_TEST_SANDBOX_")) {
      blockers.push(`sandbox mapping is not an exact synthetic match for ${planCode} ${interval}`);
    }
  }
  return blockers;
}

/** Persistence may bypass operational Finance policy only under the independently revalidated local sandbox marker. */
export function assertCheckoutCommercialPolicyReady(
  policy: CommercialPolicy,
  sandboxRequested: boolean,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (!sandboxRequested) {
    assertCommercialPolicyReady(policy);
    return;
  }
  if (!isLocalTestSandbox(env)) throw new Error("Local Test Sandbox runtime marker is missing or invalid");
  const blockers = localTestSandboxPolicyBlockers(policy);
  if (blockers.length) throw new Error(`Local Test Sandbox policy is invalid: ${blockers.join("; ")}`);
}

export function canActivateLocalTestSandboxPayment(input: {
  enabled: boolean;
  policy: CommercialPolicy;
  currentStatus: string;
  providerTargetStatus: string;
  persistedPaymentStatus: string | undefined;
  providerPaymentStatus: string;
}): boolean {
  return input.enabled && localTestSandboxPolicyBlockers(input.policy).length === 0 &&
    input.policy.entitlementActivation.approved === true &&
    input.policy.entitlementActivation.enabled === true &&
    input.policy.entitlementActivation.decisionRef === "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY" &&
    input.currentStatus === "PENDING_AUTHORIZATION" && input.providerTargetStatus === "ACTIVE" &&
    input.persistedPaymentStatus === "SUCCEEDED" && input.providerPaymentStatus === "captured";
}

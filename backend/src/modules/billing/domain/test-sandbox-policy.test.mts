import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import { assertCheckoutCommercialPolicyReady, canActivateLocalTestSandboxPayment, isLocalTestSandbox, LOCAL_TEST_SANDBOX_MARKER, localTestSandboxPolicyBlockers } from "./test-sandbox-policy.mts";

const safeEnv: NodeJS.ProcessEnv = {
  NODE_ENV: "test", BILLING_MODE: "test", HOST: "127.0.0.1",
  BILLING_CONTROL_ENVIRONMENT: "local-billing-test-synthetic",
  BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER", BIDMI_TEST_EXPECTED_DATABASE: "bidmi_test_localbilling",
  BIDMI_TEST_EXPECTED_USER: "bidmi_test_role", BIDMI_TEST_EXPECTED_PORT: "51487",
  BIDMI_TEST_EXPECTED_SYSTEM_ID: "7654321098765432100",
  BIDMI_LOCAL_TEST_SANDBOX_POLICY: LOCAL_TEST_SANDBOX_MARKER,
  BIDMI_LOCAL_TEST_SANDBOX_PROVIDER_WRITE: "enabled",
  BIDMI_LOCAL_TEST_SANDBOX_CREDENTIAL_ROTATION_CONFIRMED: "true",
  BIDMI_LOCAL_TEST_SANDBOX_MERCHANT_CONFIRMED: "true",
  BIDMI_LOCAL_TEST_SANDBOX_WEBHOOK_CONFIRMED: "true",
  BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true", BILLING_RAZORPAY_TEST_APPROVED: "true",
  BILLING_RAZORPAY_TEST_APPROVAL_REF: "LOCAL_TEST_SANDBOX_OWNER_AUTHORIZATION_ONLY",
  BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED: "true",
  BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF: "LOCAL_TEST_SANDBOX_OPERATOR_CONFIRMED_ENDPOINT_ONLY",
  BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true", BILLING_INVOICE_INTEGRATION_ENABLED: "false",
  DATABASE_URL: "postgresql://bidmi_test_role@127.0.0.1:51487/bidmi_test_localbilling",
  BILLING_LIVE_MODE_AUTHORIZED: "false", BILLING_LIVE_MODE_APPROVED: "false",
};

function sandboxPolicy() {
  const policy = structuredClone(APPROVED_TEST_COMMERCIAL_POLICY);
  policy.prices = [
    ["BASIC", "MONTH", 1_180_000, "plan_Tvc4oiPXLmRGAv"], ["BASIC", "YEAR", 14_160_000, "plan_Tvc75n4yVR7qjF"],
    ["BUSINESS", "MONTH", 2_360_000, "plan_Tvc97TN170jln4"], ["BUSINESS", "YEAR", 28_320_000, "plan_TvcBEI2cTJOFAs"],
    ["ENTERPRISE", "MONTH", 3_540_000, "plan_TvcE02k1frJswL"], ["ENTERPRISE", "YEAR", 42_480_000, "plan_TvcGQZNV9Ss9Nc"],
  ].map(([planCode, interval, amountMinor, razorpayPlanId]) => ({
    planCode: String(planCode), interval: interval as "MONTH" | "YEAR", amountMinor: Number(amountMinor), razorpayPlanId: String(razorpayPlanId),
    currency: "INR", approved: true, approvalRef: `LOCAL_TEST_SANDBOX_${planCode}_${interval}`,
  }));
  policy.tax = { approved: false, decisionRef: null, pricingMode: null, placeOfSupplyRule: null, taxRateSource: null, complianceReference: null };
  policy.invoice = { approved: false, decisionRef: null, issuer: null, authoritativeDocument: null, numberingPolicy: null, complianceReference: null };
  policy.enterpriseSelfService = { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTERPRISE_CONTACT_SALES_ONLY", enabled: false };
  policy.entitlementActivation = { approved: true, decisionRef: "LOCAL_TEST_SANDBOX_ENTITLEMENT_ACTIVATION_ONLY", enabled: true };
  return policy;
}

test("local TEST_SANDBOX requires explicit owner confirmations and the exact loopback disposable DB identity", () => {
  assert.equal(isLocalTestSandbox(safeEnv), true);
  assert.equal(isLocalTestSandbox({ ...safeEnv, BILLING_MODE: "live" }), false);
  assert.equal(isLocalTestSandbox({ ...safeEnv, BIDMI_LOCAL_TEST_SANDBOX_CREDENTIAL_ROTATION_CONFIRMED: "false" }), false);
  assert.equal(isLocalTestSandbox({ ...safeEnv, BIDMI_TEST_EXPECTED_DATABASE: "bidmi_phase5_ui_9fc8c8ad" }), false);
  assert.equal(isLocalTestSandbox({ ...safeEnv, DATABASE_URL: "postgresql://bidmi_test_role@10.1.2.3:51487/bidmi_test_localbilling" }), false);
  assert.equal(isLocalTestSandbox({ ...safeEnv, BIDMI_LOCAL_TEST_SANDBOX_POLICY: undefined }), false);
});

test("sandbox permits only the exact six synthetic mappings and keeps Finance and Enterprise self-service disabled", () => {
  const safePolicy = sandboxPolicy();
  assert.deepEqual(localTestSandboxPolicyBlockers(safePolicy), []);
  assert.doesNotThrow(() => assertCheckoutCommercialPolicyReady(safePolicy, true, safeEnv));
  assert.throws(() => assertCheckoutCommercialPolicyReady(safePolicy, true, { ...safeEnv, BIDMI_LOCAL_TEST_SANDBOX_POLICY: undefined }), /runtime marker/);
  assert.throws(() => assertCheckoutCommercialPolicyReady(safePolicy, false, safeEnv), /Billing checkout is blocked/);
  const fakeFinanceApproval = sandboxPolicy();
  fakeFinanceApproval.tax = { ...fakeFinanceApproval.tax, approved: true, decisionRef: "LOCAL_TEST_SANDBOX_FAKE_TAX" };
  assert.ok(localTestSandboxPolicyBlockers(fakeFinanceApproval).some((blocker) => blocker.includes("Finance")));
  const enterprise = sandboxPolicy();
  enterprise.enterpriseSelfService.enabled = true;
  assert.ok(localTestSandboxPolicyBlockers(enterprise).some((blocker) => blocker.includes("Enterprise")));
  const mismapped = sandboxPolicy();
  mismapped.prices[0]!.amountMinor = 100;
  assert.ok(localTestSandboxPolicyBlockers(mismapped).some((blocker) => blocker.includes("BASIC MONTH")));
});

test("sandbox paid activation needs the initial subscription, captured persisted payment, and the sandbox marker", () => {
  const policy = sandboxPolicy();
  const evidence = {
    enabled: true, policy, currentStatus: "PENDING_AUTHORIZATION", providerTargetStatus: "ACTIVE",
    persistedPaymentStatus: "SUCCEEDED", providerPaymentStatus: "captured",
  };
  assert.equal(canActivateLocalTestSandboxPayment(evidence), true);
  assert.equal(canActivateLocalTestSandboxPayment({ ...evidence, enabled: false }), false);
  assert.equal(canActivateLocalTestSandboxPayment({ ...evidence, currentStatus: "PAST_DUE" }), false);
  assert.equal(canActivateLocalTestSandboxPayment({ ...evidence, providerPaymentStatus: "authorized" }), false);
  assert.equal(canActivateLocalTestSandboxPayment({ ...evidence, persistedPaymentStatus: "PENDING" }), false);
  const financeData = sandboxPolicy();
  financeData.tax = { ...financeData.tax, approved: true, decisionRef: "FAKE" };
  assert.equal(canActivateLocalTestSandboxPayment({ ...evidence, policy: financeData }), false);
});

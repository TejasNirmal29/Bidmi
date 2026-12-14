import assert from "node:assert/strict";
import test from "node:test";
import { evaluateReleaseConfigPreflight } from "./release-config-preflight.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import { REQUIRED_PLAN_MAPPINGS } from "./required-plan-mappings.mts";

test("release configuration preflight fails closed and never returns supplied secrets", () => {
  const marker = "synthetic-secret-do-not-print";
  const result = evaluateReleaseConfigPreflight({ RAZORPAY_KEY_SECRET: marker, SMTP_PASS: marker } as NodeJS.ProcessEnv);
  assert.equal(result.ready, false);
  assert.equal(result.checks.razorpayTestMode, "MISSING");
  assert.equal(result.checks.emailWorkerApprovalAndConfig, "DISABLED");
  assert.equal(result.checks.plan_basic_month, "MISSING");
  assert.equal(result.checks.plan_basic_year, "MISSING");
  assert.equal(result.checks.plan_business_month, "MISSING");
  assert.equal(result.checks.plan_business_year, "MISSING");
  assert.equal(result.checks.trialApproval, "MISSING");
  assert.equal(result.checks.cancellationApproval, "MISSING");
  assert.equal(result.checks.checkoutPolicyAndProviderGate, "MISSING");
  assert.equal(result.checks.cancellationPolicyAndProviderGate, "MISSING");
  assert.equal(JSON.stringify(result).includes(marker), false);
});

test("live mode and incomplete webhook security remain invalid", () => {
  const result = evaluateReleaseConfigPreflight({
    BILLING_PROVIDER_MODE: "razorpay_live", BILLING_LIVE_MODE_AUTHORIZED: "true",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_RAZORPAY_TEST_APPROVED: "false",
  } as NodeJS.ProcessEnv);
  assert.equal(result.checks.liveModeDisabled, "INVALID");
  assert.equal(result.checks.webhookSigning, "MISSING");
});

test("synthetic policy or evidence cannot satisfy preflight unless all six approved mappings and evidence exist", () => {
  const result = evaluateReleaseConfigPreflight({ BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ prices: [{ planCode: "TEST_ONLY" }] }) } as NodeJS.ProcessEnv, {});
  assert.equal(result.ready, false);
  assert.equal(result.checks.commercialPolicy, "MISSING");
  assert.equal(result.checks.sixPlanMappings, "INVALID");
  assert.equal(result.checks.backupRestoreEvidence, "MISSING");
  assert.equal(result.checks.databaseMigrationEvidence, "MISSING");
  assert.equal(result.checks.deploymentHostAndMonitoringEvidence, "MISSING");
});

test("the repository's synthetic commercial fixture is reported as unapproved", () => {
  const result = evaluateReleaseConfigPreflight({
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(APPROVED_TEST_COMMERCIAL_POLICY),
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "SYNTHETIC-TEST-APPROVAL",
  } as NodeJS.ProcessEnv, {});
  assert.equal(result.checks.testModeApproval, "MISSING");
  assert.equal(result.checks.plan_basic_month, "MISSING");
  assert.equal(result.checks.trialApproval, "INVALID");
  assert.equal(result.checks.cancellationApproval, "INVALID");
  assert.equal(result.checks.commercialPolicy, "MISSING");
});

test("complete synthetic isolated configuration reports statuses only and never echoes credentials", () => {
  const policy = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    intervals: { ...APPROVED_TEST_COMMERCIAL_POLICY.intervals, decisionRef: "COMM-APPROVAL-INTERVALS" },
    subscriptionTerm: { ...APPROVED_TEST_COMMERCIAL_POLICY.subscriptionTerm, decisionRef: "COMM-APPROVAL-TERM" },
    trial: { ...APPROVED_TEST_COMMERCIAL_POLICY.trial, decisionRef: "COMM-APPROVAL-TRIAL" },
    renewal: { ...APPROVED_TEST_COMMERCIAL_POLICY.renewal, decisionRef: "COMM-APPROVAL-RENEWAL" },
    cancellation: { ...APPROVED_TEST_COMMERCIAL_POLICY.cancellation, decisionRef: "COMM-APPROVAL-CANCEL" },
    tax: { ...APPROVED_TEST_COMMERCIAL_POLICY.tax, decisionRef: "COMM-APPROVAL-TAX" },
    invoice: { ...APPROVED_TEST_COMMERCIAL_POLICY.invoice, decisionRef: "COMM-APPROVAL-INVOICE" },
    planChanges: { ...APPROVED_TEST_COMMERCIAL_POLICY.planChanges, decisionRef: "COMM-APPROVAL-CHANGES" },
    entitlementActivation: { ...APPROVED_TEST_COMMERCIAL_POLICY.entitlementActivation, decisionRef: "COMM-APPROVAL-ENTITLEMENT" },
    enterpriseSelfService: { ...APPROVED_TEST_COMMERCIAL_POLICY.enterpriseSelfService, decisionRef: "COMM-APPROVAL-ENTERPRISE-SELF-SERVICE" },
    prices: REQUIRED_PLAN_MAPPINGS.map((variant, index) => {
      const { planCode, interval } = variant;
      return { ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode, interval,
        razorpayPlanId: `plan_fixture_${index}`, approvalRef: `COMM-APPROVAL-PRICE-${index}` };
    }),
  };
  const secret = "synthetic-only-secret";
  const env = {
    BILLING_PROVIDER_MODE: "razorpay_test", BILLING_LIVE_MODE_AUTHORIZED: "false",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "OP-TESTMODE-REF-001",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true", BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy), BILLING_RAZORPAY_WEBHOOK_ENABLED: "true",
    RAZORPAY_KEY_ID: "rzp_test_synthetic", RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: secret,
    EMAIL_OUTBOX_ENABLED: "true", EMAIL_OUTBOX_SMTP_ROTATED_APPROVED: "true",
    EMAIL_OUTBOX_SMTP_APPROVAL_REF: "synthetic-smtp-approval", SMTP_HOST: "localhost",
    SMTP_USER: "synthetic-user", SMTP_PASS: secret, SMTP_PORT: "2525", MAIL_FROM_ADDRESS: "noreply@example.invalid",
  } as NodeJS.ProcessEnv;
  const evidence = {
    backup: { approvalRef: "BACKUP-APPROVAL-REF", artifactAvailable: true, integrityVerified: true, isolatedRestoreVerified: true },
    migration: { approvalRef: "MIGRATION-APPROVAL-REF", targetIdentityVerified: true, ledgerComplete: true, driftReviewed: true, pendingReviewed: true },
    deployment: { approvalRef: "DEPLOY-APPROVAL-REF", hostAuthorized: true, dockerComposeValidated: true,
      nginxValidated: true, tlsValid: true, firewallReviewed: true, healthChecksVerified: true,
      workerStartupVerified: true, monitoringVerified: true, rollbackVerified: true },
    provider: { approvalRef: "OP-PLAN-VERIFY-REF", planIdsVerified: true },
  };
  const result = evaluateReleaseConfigPreflight(env, evidence);
  assert.equal(result.ready, false);
  assert.equal(result.checks.sixPlanMappings, "VALID");
  assert.equal("enterpriseSelfServiceApproval" in result.checks, false);
  assert.equal(result.checks.subscriptionTaxCollection, "MISSING");
  assert.equal(JSON.stringify(result).includes(secret), false);
  const duplicatePlanId = evaluateReleaseConfigPreflight({
    ...env,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({
      ...policy,
      prices: policy.prices.map((price, index) => index === 1 ? { ...price, razorpayPlanId: policy.prices[0]!.razorpayPlanId } : price),
    }),
  } as NodeJS.ProcessEnv, evidence);
  assert.equal(duplicatePlanId.checks.sixPlanMappings, "INVALID");
});

test("missing Enterprise periods and unexpected policy price entries block six-plan preflight", () => {
  const complete = REQUIRED_PLAN_MAPPINGS.map((variant, index) => ({
    ...APPROVED_TEST_COMMERCIAL_POLICY.prices[0]!, planCode: variant.planCode, interval: variant.interval,
    razorpayPlanId: `plan_six_${index}`, approvalRef: `COMM-SIX-${index}`,
  }));
  const baseEnv = { BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ ...APPROVED_TEST_COMMERCIAL_POLICY, prices: complete }) } as NodeJS.ProcessEnv;
  const missingEnterpriseYear = evaluateReleaseConfigPreflight({
    ...baseEnv,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ ...APPROVED_TEST_COMMERCIAL_POLICY, prices: complete.filter((price) => !(price.planCode === "ENTERPRISE" && price.interval === "YEAR")) }),
  } as NodeJS.ProcessEnv);
  assert.equal(missingEnterpriseYear.checks.plan_enterprise_year, "MISSING");
  assert.equal(missingEnterpriseYear.checks.sixPlanMappings, "MISSING");
  const unexpected = evaluateReleaseConfigPreflight({
    ...baseEnv,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ ...APPROVED_TEST_COMMERCIAL_POLICY, prices: [...complete, { ...complete[0]!, planCode: "CUSTOM" }] }),
  } as NodeJS.ProcessEnv);
  assert.equal(unexpected.checks.sixPlanMappings, "INVALID");
});

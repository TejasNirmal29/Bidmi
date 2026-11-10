import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import { REQUIRED_PLAN_MAPPINGS } from "../domain/required-plan-mappings.mts";
import { billingEnvironmentScope, readTestCheckoutControl, testCheckoutConfiguration } from "./test-checkout-control.mts";

function databaseFor(action?: string) {
  const calls: string[] = [];
  const database = {
    calls,
    async query(sql: string) {
      calls.push(sql);
      if (sql.includes('FROM audit_logs') && sql.includes('"entityType"=$1')) {
        return { rows: action ? [{ action, changePayload: { approvalRef: "synthetic-approval" }, occurredAt: new Date("2026-10-30T00:00:00Z"), performedByUserId: "synthetic-admin" }] : [], rowCount: action ? 1 : 0 };
      }
      if (sql.includes("FROM plan_prices")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
  };
  return { calls, database: database as unknown as Pool };
}

test("billing environment scope rejects missing and malformed values", () => {
  assert.equal(billingEnvironmentScope({}), null);
  assert.equal(billingEnvironmentScope({ BILLING_CONTROL_ENVIRONMENT: "Prod/Primary" }), null);
  assert.equal(billingEnvironmentScope({ BILLING_CONTROL_ENVIRONMENT: "synthetic-test_1" }), "synthetic-test_1");
});

test("manual checkout state is isolated to the configured environment and defaults disabled", async () => {
  const fixture = databaseFor("PlatformBilling.RazorpayTestCheckoutEnabled");
  const enabled = await readTestCheckoutControl(fixture.database, { BILLING_CONTROL_ENVIRONMENT: "qa-blue" });
  assert.equal(enabled.environment, "qa-blue");
  assert.equal(enabled.enabled, true);
  assert.equal(enabled.approvalRef, "synthetic-approval");
  assert.equal((await readTestCheckoutControl(fixture.database, {})).enabled, false);
  assert.equal(fixture.calls.length, 1);
});

test("disabled audit transition and status check perform no provider operation", async () => {
  const fixture = databaseFor("PlatformBilling.RazorpayTestCheckoutDisabled");
  const disabled = await readTestCheckoutControl(fixture.database, { BILLING_CONTROL_ENVIRONMENT: "qa-blue" });
  assert.equal(disabled.enabled, false);
  const status = await testCheckoutConfiguration(fixture.database, { BILLING_CONTROL_ENVIRONMENT: "qa-blue" });
  assert.equal(status.enableAllowed, false);
  assert.equal(status.provider.mode, "disabled");
  assert.ok(status.blockers.some((blocker) => blocker.includes("Test Mode")));
  assert.equal(fixture.calls.some((sql) => /INSERT|UPDATE|DELETE|https?:\/\//i.test(sql)), false);
});

test("synthetic configuration stays blocked until independently verified provider evidence and approved tax policies exist", async () => {
  const variants = REQUIRED_PLAN_MAPPINGS;
  const prices = variants.map((variant, index) => {
    const { planCode, interval } = variant;
    return { planCode, interval, currency: "INR", amountMinor: 1000 + index, razorpayPlanId: `plan_synthetic_${index}`, approved: true, approvalRef: "synthetic-only-approval" };
  });
  const policy = { ...APPROVED_TEST_COMMERCIAL_POLICY, prices };
  const env = {
    BILLING_CONTROL_ENVIRONMENT: "synthetic-checkout",
    BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
    BILLING_RAZORPAY_TEST_APPROVED: "true",
    BILLING_RAZORPAY_TEST_APPROVAL_REF: "synthetic-commercial-approval",
    BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF: "synthetic-activation-approval",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "true",
    BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: "synthetic-provider-verification-approval",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true",
    BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED: "true",
    BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF: "synthetic-webhook-approval",
    BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED: "true",
    BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF: "synthetic-operations-approval",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
    RAZORPAY_KEY_ID: "rzp_test_synthetic",
    RAZORPAY_KEY_SECRET: "synthetic-provider-secret",
    RAZORPAY_WEBHOOK_SECRET: "synthetic-webhook-secret",
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy),
  } as NodeJS.ProcessEnv;
  let verification: { changePayload: Record<string, unknown>; occurredAt: Date; performedByUserId: string } | null = null;
  const calls: string[] = [];
  const database = {
    async query(sql: string) {
      calls.push(sql);
      if (sql.includes("FROM plan_prices")) return { rows: prices.map(({ planCode, interval, currency, amountMinor, razorpayPlanId }) => ({ planCode, interval, currency, amountMinor, razorpayPlanId })), rowCount: 6 };
      if (sql.includes("RazorpayTestProviderVerification")) return { rows: verification ? [verification] : [], rowCount: verification ? 1 : 0 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;

  const beforeExternalEvidence = await testCheckoutConfiguration(database, env);
  assert.equal(beforeExternalEvidence.enableAllowed, false);
  assert.ok(beforeExternalEvidence.blockers.some((blocker) => blocker.includes("Independent Razorpay")));
  verification = {
    changePayload: {
      verifiedVariants: variants.map(({ key }) => key),
      verificationFingerprint: beforeExternalEvidence.verificationFingerprint,
      approvalRef: env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF,
      syntheticProviderResponse: true,
    },
    occurredAt: new Date("2026-10-30T00:00:00Z"),
    performedByUserId: "synthetic-platform-admin",
  };
  const ready = await testCheckoutConfiguration(database, env);
  assert.equal(ready.enableAllowed, false);
  assert.ok(ready.blockers.some((blocker) => blocker.includes("Independent Razorpay")));
  assert.ok(ready.blockers.some((blocker) => blocker.includes("Approved subscription GST collection and authoritative tax invoice policies")));
  assert.deepEqual(ready.mappings.map((mapping) => mapping.status), Array(6).fill("VALID"));
  assert.equal(JSON.stringify(ready).includes("synthetic-provider-secret"), false);
  assert.equal(JSON.stringify(ready).includes("synthetic-webhook-secret"), false);
  assert.equal(calls.some((sql) => /INSERT|UPDATE|DELETE|https?:\/\//i.test(sql)), false);

  verification.changePayload.syntheticProviderResponse = false;
  const externalEvidenceOnly = await testCheckoutConfiguration(database, env);
  assert.equal(externalEvidenceOnly.provider.credentialsIndependentlyVerified, true);
  assert.equal(externalEvidenceOnly.enableAllowed, false);
  assert.ok(externalEvidenceOnly.blockers.some((blocker) => blocker.includes("Approved subscription GST collection and authoritative tax invoice policies")));

  const liveModeStatus = await testCheckoutConfiguration(database, { ...env, BILLING_PROVIDER_MODE: "razorpay_live" });
  assert.equal(liveModeStatus.enableAllowed, false);
  assert.ok(liveModeStatus.blockers.some((blocker) => blocker.includes("Live Mode is not supported")));

  const duplicatePrices = prices.map((price, index) => ({ ...price, razorpayPlanId: index < 2 ? "plan_synthetic_duplicate" : price.razorpayPlanId }));
  const duplicatePolicy = { ...policy, prices: duplicatePrices };
  const duplicateDatabase = {
    async query(sql: string) {
      if (sql.includes("FROM plan_prices")) return { rows: duplicatePrices.map(({ planCode, interval, currency, amountMinor, razorpayPlanId }) => ({ planCode, interval, currency, amountMinor, razorpayPlanId })), rowCount: 6 };
      if (sql.includes("RazorpayTestProviderVerification")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  const duplicateStatus = await testCheckoutConfiguration(duplicateDatabase, { ...env, BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(duplicatePolicy) });
  assert.equal(duplicateStatus.enableAllowed, false);
  assert.deepEqual(duplicateStatus.mappings.slice(0, 2).map((mapping) => mapping.status), ["DUPLICATE_PLAN_ID", "DUPLICATE_PLAN_ID"]);

  const invalidPrices = prices.map((price, index) => index === 0 ? { ...price, razorpayPlanId: "invalid-provider-id" } : price);
  const invalidDatabase = {
    async query(sql: string) {
      if (sql.includes("FROM plan_prices")) return { rows: invalidPrices.map(({ planCode, interval, currency, amountMinor, razorpayPlanId }) => ({ planCode, interval, currency, amountMinor, razorpayPlanId })), rowCount: 6 };
      if (sql.includes("RazorpayTestProviderVerification")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  const invalidStatus = await testCheckoutConfiguration(invalidDatabase, {
    ...env,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ ...policy, prices: invalidPrices }),
  });
  assert.equal(invalidStatus.enableAllowed, false);
  assert.equal(invalidStatus.mappings[0].status, "INVALID");

  const missingEnterpriseYear = prices.filter((price) => !(price.planCode === "ENTERPRISE" && price.interval === "YEAR"));
  const missingEnterpriseDatabase = {
    async query(sql: string) {
      if (sql.includes("FROM plan_prices")) return { rows: missingEnterpriseYear.map(({ planCode, interval, currency, amountMinor, razorpayPlanId }) => ({ planCode, interval, currency, amountMinor, razorpayPlanId })), rowCount: 5 };
      if (sql.includes("RazorpayTestProviderVerification")) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  const missingEnterpriseStatus = await testCheckoutConfiguration(missingEnterpriseDatabase, {
    ...env,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({ ...policy, prices: missingEnterpriseYear }),
  });
  assert.equal(missingEnterpriseStatus.enableAllowed, false);
  assert.equal(missingEnterpriseStatus.mappings.find((mapping) => mapping.key === "ENTERPRISE_YEAR")?.status, "MISSING");
});

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  createExternalTestRazorpayUpgradeProvider,
  DurableExternalTestExposureGuard,
  evaluateExternalTestExperimentGates,
  EXTERNAL_TEST_SUBSCRIPTION_AUTH_TOKEN_ALLOWANCE_MINOR,
} from "./razorpay-external-test-upgrade.service.mts";

const validEnv = (): NodeJS.ProcessEnv => ({
  NODE_ENV: "test",
  BILLING_MODE: "test",
  BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
  BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED: "true",
  RAZORPAY_KEY_ID: "rzp_test_localonly",
  RAZORPAY_KEY_SECRET: "secret_test_only",
  BIDMI_RAZORPAY_EXTERNAL_TEST_MERCHANT_ID: "merch_test_123",
  BIDMI_RAZORPAY_EXTERNAL_TEST_MANIFEST_REF: "manifest-a-monthly-v1",
  BIDMI_RAZORPAY_EXTERNAL_TEST_EXPIRES_AT: new Date(Date.now() + 3600_000).toISOString(),
  BIDMI_RAZORPAY_EXTERNAL_TEST_ORG_IDS: "org-1",
  BIDMI_RAZORPAY_EXTERNAL_TEST_PLAN_IDS: "plan_test_basic,plan_test_biz",
  BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_SUBSCRIPTIONS: "2",
  BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_ORDERS: "1",
  BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_EXPOSURE_MINOR: "41000",
});

test("evaluateExternalTestExperimentGates requires all 10 gates and fails closed", () => {
  assert.equal(evaluateExternalTestExperimentGates(validEnv()).enabled, true);

  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), NODE_ENV: "production" }), { enabled: false, reason: "PRODUCTION_DISABLED" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BILLING_MODE: "mock" }), { enabled: false, reason: "BILLING_MODE_NOT_TEST" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED: "false" }), { enabled: false, reason: "EXTERNAL_EXPERIMENT_DISABLED" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), RAZORPAY_KEY_ID: "rzp_live_123" }), { enabled: false, reason: "TEST_KEY_IDENTITY_INVALID" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_MERCHANT_ID: "" }), { enabled: false, reason: "MERCHANT_ACCOUNT_UNVERIFIED" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_MANIFEST_REF: "" }), { enabled: false, reason: "MANIFEST_NOT_APPROVED" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_EXPIRES_AT: new Date(Date.now() - 1000).toISOString() }), { enabled: false, reason: "EXPERIMENT_AUTHORIZATION_EXPIRED" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_ORG_IDS: "" }), { enabled: false, reason: "ALLOWLIST_EMPTY" });
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_EXPOSURE_MINOR: "0" }), { enabled: false, reason: "EXPOSURE_LIMITS_INVALID" });

  // Ordinary Test Checkout alone must not authorize external upgrade experiments
  assert.equal(createExternalTestRazorpayUpgradeProvider({ NODE_ENV: "test", BILLING_MODE: "test", BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true", RAZORPAY_KEY_ID: "rzp_test_only", RAZORPAY_KEY_SECRET: "sec" }), null);
  assert.deepEqual(evaluateExternalTestExperimentGates({ ...validEnv(), RAZORPAY_ACCOUNT_ID: "acc_other" }), { enabled: false, reason: "MERCHANT_ACCOUNT_MISMATCH" });
});

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl, max: 6 }) : undefined;
after(async () => {
  await pool?.end();
});

test("DurableExternalTestExposureGuard enforces allowlists, idempotency, concurrency, restart persistence, and limits on disposable DB", { skip: !pool && "Set BILLING_TEST_DATABASE_URL to a disposable PostgreSQL database" }, async () => {
  assert.ok(pool);
  const manifestRef = `manifest-guard-test-${randomUUID().slice(0, 8)}`;
  const env = (): NodeJS.ProcessEnv => ({
    ...process.env,
    NODE_ENV: "test",
    BILLING_MODE: "test",
    BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
    BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED: "true",
    RAZORPAY_KEY_ID: "rzp_test_localonly",
    RAZORPAY_KEY_SECRET: "secret_test_only",
    RAZORPAY_ACCOUNT_ID: "acc_Tp05sgGeg7h56k",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MERCHANT_ID: "acc_Tp05sgGeg7h56k",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MANIFEST_REF: manifestRef,
    BIDMI_RAZORPAY_EXTERNAL_TEST_EXPIRES_AT: new Date(Date.now() + 3600_000).toISOString(),
    BIDMI_RAZORPAY_EXTERNAL_TEST_ORG_IDS: "org-allowed",
    BIDMI_RAZORPAY_EXTERNAL_TEST_PLAN_IDS: "plan_basic,plan_biz",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_SUBSCRIPTIONS: "2",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_AUTHORIZATIONS: "2",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_ORDERS: "1",
    BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_EXPOSURE_MINOR: "41000",
  });

  const guard = new DurableExternalTestExposureGuard(pool, env());

  // Unauthorized org & plan rejected before reserving
  await assert.rejects(
    guard.reserveSourceSubscription({ organizationId: "org-other", razorpayPlanId: "plan_basic", amountMinor: 10000, idempotencyKey: "k-bad-org" }),
    /ORGANIZATION_NOT_ALLOWLISTED_FOR_EXPERIMENT/,
  );
  await assert.rejects(
    guard.reserveSourceSubscription({ organizationId: "org-allowed", razorpayPlanId: "plan_other", amountMinor: 10000, idempotencyKey: "k-bad-plan" }),
    /PLAN_NOT_ALLOWLISTED_FOR_EXPERIMENT/,
  );

  // Reserve source subscription (10000 + 500 auth allowance = 10500)
  await guard.reserveSourceSubscription({ organizationId: "org-allowed", razorpayPlanId: "plan_basic", amountMinor: 10000, idempotencyKey: "k-sub-1" });
  // Idempotent retry does NOT double-increment counters
  await guard.reserveSourceSubscription({ organizationId: "org-allowed", razorpayPlanId: "plan_basic", amountMinor: 10000, idempotencyKey: "k-sub-1" });

  // Simulated restart: fresh guard instance reads durable PostgreSQL state
  const restartedGuard = new DurableExternalTestExposureGuard(pool, env());
  // Checkout and cancellation dispatches are separately accounted, durable,
  // and idempotent; neither adds new payment exposure.
  const duplicateCheckout = await Promise.allSettled([
    restartedGuard.recordCheckoutAttempt({ organizationId: "org-allowed", idempotencyKey: "order-1:checkout" }),
    restartedGuard.recordCheckoutAttempt({ organizationId: "org-allowed", idempotencyKey: "order-1:checkout" }),
  ]);
  assert.equal(duplicateCheckout.filter((result) => result.status === "fulfilled").length, 2, "concurrent duplicate checkout callbacks are idempotent");
  await restartedGuard.recordCheckoutAttempt({ organizationId: "org-allowed", idempotencyKey: "order-1:checkout" });
  await restartedGuard.reserveCancellationAttempt({ organizationId: "org-allowed", idempotencyKey: "sub-1:cancel" });
  await restartedGuard.reserveCancellationAttempt({ organizationId: "org-allowed", idempotencyKey: "sub-1:cancel" });
  await assert.rejects(restartedGuard.recordCheckoutAttempt({ organizationId: "org-allowed", idempotencyKey: "order-2:checkout" }), /EXPERIMENT_MAX_CHECKOUTS_EXCEEDED/);
  const rowAfterRestart = await pool.query<{ subscriptions_created: number; authorizations_attempted: number; orders_created: number; checkouts_attempted: number; cancellations_created: number; committed_exposure_minor: string }>(
    `SELECT subscriptions_created, authorizations_attempted, orders_created, checkouts_attempted, cancellations_created, committed_exposure_minor::text FROM billing_upgrade_external_test_counters WHERE manifest_ref=$1`,
    [manifestRef],
  );
  assert.equal(rowAfterRestart.rows[0]?.subscriptions_created, 1);
  assert.equal(rowAfterRestart.rows[0]?.authorizations_attempted, 1);
  assert.equal(rowAfterRestart.rows[0]?.orders_created, 0);
  assert.equal(rowAfterRestart.rows[0]?.checkouts_attempted, 1);
  assert.equal(rowAfterRestart.rows[0]?.cancellations_created, 1);
  assert.equal(Number(rowAfterRestart.rows[0]?.committed_exposure_minor), 10000 + EXTERNAL_TEST_SUBSCRIPTION_AUTH_TOKEN_ALLOWANCE_MINOR);

  // Concurrent requests with distinct keys: only 1 remaining subscription slot allowed (maxSubscriptions=2)
  const results = await Promise.allSettled([
    restartedGuard.reserveSourceSubscription({ organizationId: "org-allowed", razorpayPlanId: "plan_biz", amountMinor: 20000, idempotencyKey: "k-sub-2a" }),
    restartedGuard.reserveSourceSubscription({ organizationId: "org-allowed", razorpayPlanId: "plan_biz", amountMinor: 20000, idempotencyKey: "k-sub-2b" }),
  ]);
  const fulfilled = results.filter((r) => r.status === "fulfilled");
  const rejected = results.filter((r) => r.status === "rejected");
  assert.equal(fulfilled.length, 1, "exactly one concurrent second subscription may succeed");
  assert.equal(rejected.length, 1, "concurrent third subscription must fail closed");

  await pool.query(`DELETE FROM billing_external_test_mutation_intents WHERE manifest_ref=$1`, [manifestRef]);
  await pool.query(`DELETE FROM billing_upgrade_external_test_counters WHERE manifest_ref=$1`, [manifestRef]);
});

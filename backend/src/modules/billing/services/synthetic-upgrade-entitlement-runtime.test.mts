import assert from "node:assert/strict";
import test from "node:test";
import {
  isCompletedUpgradeEntitlementRuntimeAllowed,
  isCompletedUpgradeProviderBindingValid,
} from "./synthetic-upgrade-vertical-slice.service.mts";

const disposable = (): NodeJS.ProcessEnv => ({
  NODE_ENV: "test",
  BILLING_MODE: "test",
  BILLING_PROVIDER_MODE: "razorpay_test",
  BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
  DATABASE_URL: "postgresql://postgres@127.0.0.1:62443/bidmi_test_entitlements",
  BIDMI_TEST_EXPECTED_DATABASE: "bidmi_test_entitlements",
  BIDMI_TEST_EXPECTED_PORT: "62443",
  BIDMI_TEST_EXPECTED_USER: "postgres",
  BIDMI_TEST_EXPECTED_SYSTEM_ID: "7713863889870738032",
  BIDMI_TEST_INSTANCE_ID: "test-marker",
});

test("completed upgrade entitlement accepts the guarded local deterministic provider only", () => {
  const env = {
    ...disposable(),
    RAZORPAY_KEY_ID: "rzp_test_local_manual001",
    BIDMI_LOCAL_BILLING_FAKE_PROVIDER: "enabled",
    BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "http://127.0.0.1:63011/v1",
    BIDMI_TEST_FAKE_PROVIDER_PORT: "63011",
    BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED: "true",
  };
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed(env), true);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_LOCAL_BILLING_FAKE_PROVIDER: "disabled" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED: "false" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "https://provider.example/v1" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_TEST_FAKE_PROVIDER_PORT: "63012" }), false);
});

test("completed upgrade entitlement keeps external Test Mode and Live Mode separated", () => {
  const external = { ...disposable(), RAZORPAY_KEY_ID: "rzp_test_external001" };
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed(external), true);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...external, RAZORPAY_KEY_ID: "rzp_live_external001" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...external, BILLING_MODE: "live" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...external, NODE_ENV: "production" }), false);
});

test("completed upgrade entitlement requires exact disposable database attestation inputs", () => {
  const env = { ...disposable(), RAZORPAY_KEY_ID: "rzp_test_external001" };
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_TEST_EXPECTED_PORT: "5432" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_TEST_EXPECTED_DATABASE: "bidmi_dev" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, BIDMI_TEST_TARGET_KIND: "PERSISTENT_DATABASE" }), false);
  assert.equal(isCompletedUpgradeEntitlementRuntimeAllowed({ ...env, DATABASE_URL: "postgresql://postgres@db.example/bidmi_test_entitlements" }), false);
});

test("completed monthly replacement entitlement requires the current provider subscription ID", () => {
  const valid = {
    executionClass: "RAZORPAY_ADAPTER_MOCK" as const,
    sourceInterval: "MONTH",
    remainingCycles: 7,
    replacementSubscriptionId: "sub_replacement001",
    providerSubscriptionId: "sub_replacement001",
  };
  assert.equal(isCompletedUpgradeProviderBindingValid(valid), true);
  assert.equal(isCompletedUpgradeProviderBindingValid({ ...valid, providerSubscriptionId: "sub_source001" }), false);
  assert.equal(isCompletedUpgradeProviderBindingValid({ ...valid, replacementSubscriptionId: null }), false);
});

test("annual end-of-term upgrade retains the original provider subscription without a replacement", () => {
  const valid = {
    executionClass: "RAZORPAY_ADAPTER_MOCK" as const,
    sourceInterval: "YEAR",
    remainingCycles: 0,
    replacementSubscriptionId: null,
    providerSubscriptionId: "sub_original001",
  };
  assert.equal(isCompletedUpgradeProviderBindingValid(valid), true);
  assert.equal(isCompletedUpgradeProviderBindingValid({ ...valid, remainingCycles: 1 }), false);
  assert.equal(isCompletedUpgradeProviderBindingValid({ ...valid, replacementSubscriptionId: "sub_new001" }), false);
  assert.equal(isCompletedUpgradeProviderBindingValid({ ...valid, providerSubscriptionId: null }), false);
});

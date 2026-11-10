import assert from "node:assert/strict";
import test from "node:test";
import { readRazorpayConfig } from "./config.mts";
import { createConfiguredRazorpayProvider, readLocalBillingFakeProviderConfiguration } from "./local-fake-provider-runtime.mts";

function isolatedEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  return {
    NODE_ENV: "test",
    BILLING_PROVIDER_MODE: "razorpay_test",
    RAZORPAY_KEY_ID: "rzp_test_local_fixture",
    RAZORPAY_KEY_SECRET: "synthetic-only-secret",
    DATABASE_URL: "postgresql://bidmi_test@127.0.0.1:55439/bidmi_phase31_test",
    BIDMI_TEST_DATABASE_URL: "postgresql://bidmi_test@127.0.0.1:55439/bidmi_phase31_test",
    BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
    BIDMI_TEST_EXPECTED_PORT: "55439",
    BIDMI_TEST_EXPECTED_DATABASE: "bidmi_phase31_test",
    BIDMI_TEST_NETWORK_ALLOWLIST: "",
    BIDMI_LOCAL_BILLING_FAKE_PROVIDER: "enabled",
    BIDMI_TEST_FAKE_PROVIDER_PORT: "55440",
    BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "http://127.0.0.1:55440/v1",
    ...overrides,
  };
}

test("local fake provider requires exact isolated test, disposable DB and loopback endpoint attestations", () => {
  assert.equal(readLocalBillingFakeProviderConfiguration({} as NodeJS.ProcessEnv), null);
  assert.deepEqual(readLocalBillingFakeProviderConfiguration(isolatedEnv()), { baseUrl: "http://127.0.0.1:55440/v1" });
  for (const overrides of [
    { NODE_ENV: "development" },
    { BILLING_PROVIDER_MODE: "razorpay_live", RAZORPAY_KEY_ID: "rzp_live_not-for-tests" },
    { BILLING_PROVIDER_MODE: "disabled" },
    { RAZORPAY_KEY_ID: "rzp_live_not-for-tests" },
    { BIDMI_TEST_TARGET_KIND: "SHARED_DATABASE" },
    { BIDMI_TEST_NETWORK_ALLOWLIST: "razorpay.com" },
    { BIDMI_TEST_DATABASE_URL: "postgresql://bidmi_test@127.0.0.1:55439/another_database" },
    { BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "https://api.razorpay.com/v1" },
    { BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "http://127.0.0.1:55441/v1" },
  ]) assert.throws(() => readLocalBillingFakeProviderConfiguration(isolatedEnv(overrides)), /fake provider|isolated|attested/i);
});

test("fake provider configuration rejects partial enablement and never changes release provider mode", () => {
  assert.throws(() => readLocalBillingFakeProviderConfiguration({
    ...isolatedEnv(), BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: "",
  }), /incomplete/);
  const env = isolatedEnv();
  assert.equal(readRazorpayConfig(env).mode, "razorpay_test");
  assert.equal(createConfiguredRazorpayProvider(readRazorpayConfig(env), env) instanceof Object, true);
});

test("BILLING_MODE=mock requires the guarded local fake and cannot fall through to Razorpay", () => {
  const env = { BILLING_MODE: "mock", RAZORPAY_KEY_ID: "rzp_test_local_fixture", RAZORPAY_KEY_SECRET: "synthetic-only-secret" } as NodeJS.ProcessEnv;
  assert.throws(() => createConfiguredRazorpayProvider(readRazorpayConfig(env), env), /requires the guarded disposable local fake provider/);
  const isolatedMock = isolatedEnv({ BILLING_MODE: "mock", BILLING_PROVIDER_MODE: "disabled" });
  assert.equal(readLocalBillingFakeProviderConfiguration(isolatedMock)?.baseUrl, "http://127.0.0.1:55440/v1");
});

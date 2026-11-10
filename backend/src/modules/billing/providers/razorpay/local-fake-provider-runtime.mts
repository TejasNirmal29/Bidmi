import { readRazorpayConfig, type RazorpayConfig } from "./config.mts";
import { RazorpayHttpProvider } from "./razorpay-provider.mts";

export interface LocalBillingFakeProviderConfiguration {
  baseUrl: string;
}

/**
 * Test-only protocol adapter for the repository's isolated browser harness.
 * This deliberately cannot authorize provider checkout or release readiness.
 */
export function readLocalBillingFakeProviderConfiguration(
  env: NodeJS.ProcessEnv = process.env,
): LocalBillingFakeProviderConfiguration | null {
  const enabled = env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER === "enabled";
  const providerUrl = env.BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL?.trim();
  const expectedPort = env.BIDMI_TEST_FAKE_PROVIDER_PORT?.trim();
  const anyFakeConfiguration = enabled || providerUrl || expectedPort;
  if (!anyFakeConfiguration) return null;
  if (!enabled || !providerUrl || !expectedPort || !/^\d{5}$/.test(expectedPort)) {
    throw new Error("Local billing fake-provider configuration is incomplete");
  }
  let configuration;
  try { configuration = readRazorpayConfig(env); } catch { throw new Error("Local billing fake provider has invalid billing mode or credentials"); }
  if (configuration.mode !== "razorpay_test" || !env.RAZORPAY_KEY_ID?.startsWith("rzp_test_")) {
    throw new Error("Local billing fake provider is restricted to synthetic Razorpay Test Mode configuration");
  }
  if (env.NODE_ENV !== "test" || env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER" ||
    !env.DATABASE_URL || env.BIDMI_TEST_DATABASE_URL !== env.DATABASE_URL ||
    env.BIDMI_TEST_NETWORK_ALLOWLIST !== "") {
    throw new Error("Local billing fake provider requires the verified disposable test database and isolated network policy");
  }
  let database: URL;
  try { database = new URL(env.DATABASE_URL); } catch { throw new Error("Local billing fake provider requires a valid disposable database URL"); }
  if (database.protocol !== "postgresql:" || database.hostname !== "127.0.0.1" ||
    database.port !== env.BIDMI_TEST_EXPECTED_PORT || database.pathname.slice(1) !== env.BIDMI_TEST_EXPECTED_DATABASE) {
    throw new Error("Local billing fake provider database identity does not match the disposable cluster attestation");
  }
  let endpoint: URL;
  try { endpoint = new URL(providerUrl); } catch { throw new Error("Local billing fake provider URL is invalid"); }
  if (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" || endpoint.port !== expectedPort ||
    endpoint.pathname !== "/v1" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password) {
    throw new Error("Local billing fake provider must use the attested loopback HTTP endpoint only");
  }
  return { baseUrl: endpoint.toString().replace(/\/$/, "") };
}

export function createConfiguredRazorpayProvider(
  config: RazorpayConfig,
  env: NodeJS.ProcessEnv = process.env,
): RazorpayHttpProvider {
  const fake = readLocalBillingFakeProviderConfiguration(env);
  if (config.billingMode === "mock" && !fake) throw new Error("BILLING_MODE=mock requires the guarded disposable local fake provider");
  return new RazorpayHttpProvider(config, fake ? { baseUrl: fake.baseUrl } : {});
}

export function localBillingFakeProviderEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return readLocalBillingFakeProviderConfiguration(env) !== null;
}

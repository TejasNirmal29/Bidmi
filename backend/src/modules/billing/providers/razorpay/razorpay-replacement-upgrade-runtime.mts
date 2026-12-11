import type { Pool } from "pg";
import type { UpgradeCreditReservationPort, UpgradeEntitlementActivationPort, UpgradeInvoicePort } from "../../services/automatic-upgrade-execution.service.mts";
import type { ReplacementPaymentLookupPort } from "../../services/replacement-payment-evidence-verifier.mts";
import { ReplacementUpgradeCoordinatorService, type ReplacementProviderPort } from "../../services/replacement-upgrade-coordinator.service.mts";
import { readRazorpayConfig } from "./config.mts";
import { isLocalTestSandbox } from "../../domain/test-sandbox-policy.mts";
import { isRazorpayCheckoutKeyId } from "../../domain/razorpay-key-id-policy.mts";
import { isBuyerRazorpayTestUpgradeEnabled } from "./buyer-test-upgrade-policy.mts";
import { RazorpayHttpProvider } from "./razorpay-provider.mts";
import { RazorpayReplacementUpgradeProvider } from "./razorpay-replacement-upgrade-provider.mts";

const loopbackHosts = new Set(["127.0.0.1", "localhost", "::1"]);

/** Dedicated local adapter policy. It never enables external Test Mode writes. */
export function isRazorpayAdapterMockExecutionConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  const unifiedSandbox = isLocalTestSandbox(env);
  const modeAllowed = env.BILLING_MODE === "mock" || (unifiedSandbox && env.BILLING_MODE === "test");
  const checkoutAllowed = env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED !== "true" || unifiedSandbox;
  if (env.NODE_ENV !== "test" || env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER" ||
      env.BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED !== "true" || !modeAllowed || !checkoutAllowed ||
      env.BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED === "true" ||
      env.BILLING_PLAN_CHANGE_EXECUTION_ENABLED === "true" ||
      env.BILLING_PROVIDER_MODE === "razorpay_live") return false;
  const keyId = env.RAZORPAY_KEY_ID?.trim() ?? "";
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim() ?? "";
  if (!isRazorpayCheckoutKeyId(keyId, "LOCAL_SYNTHETIC_TEST") || !keySecret) return false;
  try {
    const url = new URL(env.BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL ?? "");
    return url.protocol === "http:" && loopbackHosts.has(url.hostname) && Boolean(url.port) && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

export function createRazorpayAdapterMockProvider(env: NodeJS.ProcessEnv = process.env): RazorpayReplacementUpgradeProvider {
  if (!isRazorpayAdapterMockExecutionConfigured(env)) throw new Error("RAZORPAY_ADAPTER_MOCK_EXECUTION_DISABLED");
  const baseUrl = new URL(env.BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL!).toString().replace(/\/$/, "");
  const allowedOrigin = new URL(baseUrl).origin;
  const config = readRazorpayConfig(env);
  const localOnlyFetch: typeof fetch = async (input, init) => {
    const target = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url);
    if (target.origin !== allowedOrigin) throw new Error("MOCK_PROVIDER_NETWORK_BOUNDARY_REJECTED");
    return fetch(input, { ...init, redirect: "error" });
  };
  const client = new RazorpayHttpProvider(config, { baseUrl, fetch: localOnlyFetch });
  return new RazorpayReplacementUpgradeProvider(client, config.keySecret!, config.keyId!, true, "LOCAL_SYNTHETIC_TEST");
}

/** Provider-backed buyer flow for non-production Razorpay Test Mode. */
export function createBuyerRazorpayTestUpgradeProvider(env: NodeJS.ProcessEnv = process.env): RazorpayReplacementUpgradeProvider | null {
  if (!isBuyerRazorpayTestUpgradeEnabled(env)) return null;
  const config = readRazorpayConfig(env);
  if (!config.enabled || config.mode !== "razorpay_test" || !config.keyId || !config.keySecret) return null;
  return new RazorpayReplacementUpgradeProvider(
    new RazorpayHttpProvider(config),
    config.keySecret,
    config.keyId,
    true,
  );
}

export function isRazorpayReplacementUpgradeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const approval = env.BILLING_RAZORPAY_REPLACEMENT_UPGRADE_APPROVAL_REF?.trim();
  return env.BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED === "true" && Boolean(approval) &&
    env.NODE_ENV !== "production" && env.BILLING_MODE === "test" && env.BILLING_PROVIDER_MODE !== "razorpay_live" &&
    isRazorpayCheckoutKeyId(env.RAZORPAY_KEY_ID ?? "", "EXTERNAL_TEST");
}

export interface RazorpayReplacementCoordinatorDependencies {
  pool: Pool;
  creditPort: UpgradeCreditReservationPort;
  entitlementPort: UpgradeEntitlementActivationPort;
  invoicePort: UpgradeInvoicePort;
  paymentLookup?: ReplacementPaymentLookupPort;
  env?: NodeJS.ProcessEnv;
  fetch?: typeof fetch;
}

/**
 * Composition root for the replacement coordinator. Generic checkout approval,
 * local synthetic flags, and credentials alone never enable its Razorpay port.
 * The dedicated replacement gate is absent by default and currently unset.
 */
export function createRazorpayReplacementUpgradeCoordinator(input: RazorpayReplacementCoordinatorDependencies) {
  const env = input.env ?? process.env;
  const enabled = isRazorpayReplacementUpgradeEnabled(env);
  const config = readRazorpayConfig(env);
  if (enabled && (!config.enabled || config.mode !== "razorpay_test" || !config.keySecret)) {
    throw new Error("Razorpay replacement upgrades require configured Test Mode credentials");
  }
  const provider: ReplacementProviderPort = enabled
    ? new RazorpayReplacementUpgradeProvider(new RazorpayHttpProvider(config, { fetch: input.fetch }), config.keySecret!, config.keyId!, true)
    : {
        async createReplacementSubscription() { throw new Error("Razorpay replacement upgrade execution is disabled"); },
        async verifyMandateAuthorization() { throw new Error("Razorpay replacement upgrade execution is disabled"); },
        async cancelOldSubscription() { throw new Error("Razorpay replacement upgrade execution is disabled"); },
      };
  return new ReplacementUpgradeCoordinatorService(
    input.pool,
    provider,
    input.creditPort,
    input.entitlementPort,
    input.invoicePort,
    enabled,
    input.paymentLookup,
  );
}

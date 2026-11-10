import type { Express } from "express";
import type { BillingWebhookProcessor } from "../../ports/billing-ports.mts";
import type { RazorpaySubscriptionProvider } from "../../ports/billing-ports.mts";
import { isRazorpayTestMode, readRazorpayConfig, type RazorpayConfig } from "./config.mts";
import { createConfiguredRazorpayProvider } from "./local-fake-provider-runtime.mts";
import { createRazorpayWebhookRouter } from "./webhook-router.mts";

export type RazorpayWebhookRuntime =
  | { enabled: false }
  | { enabled: true; approvalRef: string; expectedAccountId: string; providerConfig: RazorpayConfig; provider: RazorpaySubscriptionProvider };

/** Internal construction dependency. Never derive this value from request or environment input. */
export interface RazorpayWebhookRuntimeDependencies {
  provider?: RazorpaySubscriptionProvider;
}

/** Enables only explicitly approved test-mode webhook ingress. Live mode is never accepted here. */
export function readRazorpayWebhookRuntime(
  env: NodeJS.ProcessEnv = process.env,
  dependencies: RazorpayWebhookRuntimeDependencies = {},
): RazorpayWebhookRuntime {
  if (env.BILLING_RAZORPAY_WEBHOOK_ENABLED !== "true") return { enabled: false };

  if (!isRazorpayTestMode(env)) {
    throw new Error("Razorpay webhook ingress requires BILLING_MODE=test (or the compatible legacy Test Mode setting)");
  }
  if (env.BILLING_RAZORPAY_TEST_APPROVED !== "true") {
    throw new Error("Razorpay test-mode webhook ingress requires explicit approval");
  }
  const approvalRef = env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim();
  if (!approvalRef) throw new Error("Razorpay test-mode webhook approval reference is required");

  const providerConfig = dependencies.provider
    ? (() => {
        // Reuse the config reader's webhook-secret rotation validation without
        // enabling its API-credential requirement for an injected provider.
        const security = readRazorpayConfig({ ...env, BILLING_MODE: "disabled", BILLING_PROVIDER_MODE: "disabled" });
        return { ...security, billingMode: "test" as const, mode: "razorpay_test" as const, enabled: true };
      })()
    : readRazorpayConfig(env);
  if (providerConfig.mode !== "razorpay_test" || !providerConfig.enabled) {
    throw new Error("Razorpay test-mode API credentials are required for webhook processing");
  }
  if (!env.RAZORPAY_WEBHOOK_SECRET?.trim()) {
    throw new Error("The current Razorpay webhook secret is required for webhook processing");
  }
  const expectedAccountId = env.RAZORPAY_ACCOUNT_ID?.trim();
  if (!expectedAccountId || !/^acc_[A-Za-z0-9]+$/.test(expectedAccountId)) {
    throw new Error("A valid Razorpay merchant account ID is required for webhook processing");
  }
  const provider = dependencies.provider ?? createConfiguredRazorpayProvider(providerConfig, env);
  return { enabled: true, approvalRef, expectedAccountId, providerConfig, provider };
}

/** Call before the application's global JSON parser so the route receives exact raw bytes. */
export function mountRazorpayWebhookRoute(
  app: Pick<Express, "use">,
  runtime: RazorpayWebhookRuntime,
  processor: BillingWebhookProcessor,
  routePath = "/api/v1/billing/webhooks/razorpay",
): void {
  if (!runtime.enabled) return;
  app.use(routePath, createRazorpayWebhookRouter({
    processor,
    secrets: runtime.providerConfig.webhookSecrets,
    expectedAccountId: runtime.expectedAccountId,
  }));
}

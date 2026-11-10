export type BillingMode = "disabled" | "mock" | "test" | "live";
export type BillingProviderMode = "disabled" | "razorpay_test" | "razorpay_live";

export interface RazorpayConfig {
  billingMode: BillingMode;
  mode: BillingProviderMode;
  keyId?: string;
  keySecret?: string;
  webhookSecrets: readonly string[];
  enabled: boolean;
  liveAuthorized: boolean;
}

export function resolveBillingMode(env: NodeJS.ProcessEnv = process.env): BillingMode {
  const canonical = env.BILLING_MODE?.trim().toLowerCase();
  const legacy = env.BILLING_PROVIDER_MODE?.trim().toLowerCase();
  const legacyMap: Record<string, BillingMode> = { disabled: "disabled", razorpay_test: "test", razorpay_live: "live" };
  if (canonical && !["disabled", "mock", "test", "live"].includes(canonical)) throw new Error("BILLING_MODE must be disabled, mock, test, or live");
  if (legacy && !Object.hasOwn(legacyMap, legacy)) throw new Error("BILLING_PROVIDER_MODE is invalid");
  if (canonical && legacy) {
    const mappedLegacy = legacyMap[legacy];
    if (canonical === "mock" ? mappedLegacy !== "disabled" : canonical !== mappedLegacy) {
      throw new Error("BILLING_MODE conflicts with legacy BILLING_PROVIDER_MODE");
    }
  }
  return (canonical || (legacy ? legacyMap[legacy] : "disabled")) as BillingMode;
}

export function readRazorpayConfig(env: NodeJS.ProcessEnv = process.env): RazorpayConfig {
  const mode = resolveBillingMode(env);
  // Mock is an explicit non-network mode. The local fake provider has its own
  // guarded injection path and is never enabled by Razorpay credential presence.
  const providerMode = mode === "test" || mode === "mock" ? "razorpay_test" : mode === "live" ? "razorpay_live" : "disabled";
  const liveAuthorized = env.BILLING_LIVE_MODE_AUTHORIZED === "true" && Boolean(env.BILLING_LIVE_MODE_APPROVAL_REF?.trim());
  if (mode === "live" && !liveAuthorized) {
    throw new Error("Razorpay live mode requires explicit authorization and an approval reference");
  }
  const keyId = env.RAZORPAY_KEY_ID?.trim() || undefined;
  const keySecret = env.RAZORPAY_KEY_SECRET?.trim() || undefined;
  const currentWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim() || undefined;
  const previousWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS?.trim() || undefined;
  const previousSecretValidUntil = env.RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL?.trim() || undefined;
  if (mode === "test" && keyId && !keyId.startsWith("rzp_test_")) {
    throw new Error("Razorpay test mode requires a Test Mode Key ID");
  }
  if (previousWebhookSecret && !previousSecretValidUntil) {
    throw new Error("A previous Razorpay webhook secret requires an explicit expiry");
  }
  if (!previousWebhookSecret && previousSecretValidUntil) {
    throw new Error("A previous Razorpay webhook secret expiry requires a previous secret");
  }
  let previousSecretExpiresAt: number | undefined;
  if (previousSecretValidUntil) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(previousSecretValidUntil)) {
      throw new Error("Previous Razorpay webhook secret expiry must be an ISO-8601 UTC timestamp");
    }
    previousSecretExpiresAt = Date.parse(previousSecretValidUntil);
    if (!Number.isFinite(previousSecretExpiresAt)) {
      throw new Error("Previous Razorpay webhook secret expiry is invalid");
    }
  }
  const webhookSecrets = [
    currentWebhookSecret,
    ...(previousWebhookSecret && previousSecretExpiresAt! > Date.now() ? [previousWebhookSecret] : []),
  ].filter((value): value is string => Boolean(value));
  if (mode === "mock" && keyId && !keyId.startsWith("rzp_test_")) throw new Error("Mock billing requires synthetic Test Mode credentials");
  const enabled = (mode === "test" || mode === "live" || mode === "mock") && Boolean(keyId && keySecret) && (mode !== "live" || liveAuthorized);
  if ((mode === "test" || mode === "live" || mode === "mock") && (!keyId || !keySecret)) {
    throw new Error("Razorpay key credentials are required when the provider mode is enabled");
  }
  return { billingMode: mode, mode: providerMode as BillingProviderMode, keyId, keySecret, webhookSecrets, enabled, liveAuthorized };
}

export function isRazorpayTestMode(env: NodeJS.ProcessEnv = process.env): boolean {
  try { const mode = resolveBillingMode(env); return mode === "test" || mode === "mock"; } catch { return false; }
}

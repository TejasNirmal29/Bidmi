import { classifyRazorpayKeyId } from "../../domain/razorpay-key-id-policy.mts";

/**
 * Buyer self-service replacement upgrades are available on external Razorpay
 * Test Mode credentials in non-production runtimes. This is not an admin
 * approval gate: tenant authorization, payment verification and idempotency
 * remain enforced by the upgrade service.
 */
export function isBuyerRazorpayTestUpgradeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV !== "production" &&
    env.BILLING_MODE === "test" &&
    (env.BILLING_PROVIDER_MODE == null || env.BILLING_PROVIDER_MODE === "razorpay_test") &&
    env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true" &&
    env.BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED !== "true" &&
    classifyRazorpayKeyId(env.RAZORPAY_KEY_ID ?? "") === "EXTERNAL_TEST" &&
    Boolean(env.RAZORPAY_KEY_SECRET?.trim());
}

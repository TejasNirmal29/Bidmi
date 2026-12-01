export type RazorpayTestKeyContext = "EXTERNAL_TEST" | "LOCAL_SYNTHETIC_TEST";
export type RazorpayKeyIdClass = "EXTERNAL_TEST" | "LOCAL_SYNTHETIC_TEST" | "LIVE" | "INVALID";

/** Classify checkout keys without conflating a deterministic local fixture with Razorpay credentials. */
export function classifyRazorpayKeyId(value: string): RazorpayKeyIdClass {
  const keyId = value.trim();
  if (/^rzp_live_[A-Za-z0-9]+$/.test(keyId)) return "LIVE";
  if (keyId.startsWith("rzp_test_local")) {
    return /^rzp_test_local_[A-Za-z0-9]+$/.test(keyId) ? "LOCAL_SYNTHETIC_TEST" : "INVALID";
  }
  if (/^rzp_test_[A-Za-z0-9]+$/.test(keyId)) return "EXTERNAL_TEST";
  return "INVALID";
}

export function isRazorpayCheckoutKeyId(value: string, context: RazorpayTestKeyContext): boolean {
  return classifyRazorpayKeyId(value) === context;
}

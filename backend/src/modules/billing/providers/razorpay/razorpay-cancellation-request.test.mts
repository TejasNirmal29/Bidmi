import assert from "node:assert/strict";
import { test } from "node:test";
import { RazorpayHttpProvider } from "./razorpay-provider.mts";
import type { RazorpayConfig } from "./config.mts";

const config: RazorpayConfig = {
  billingMode: "test", mode: "razorpay_test", keyId: "rzp_test_example", keySecret: "test-secret",
  webhookSecrets: [], enabled: true, liveAuthorized: false,
};

for (const atPeriodEnd of [true, false]) {
  test(`Razorpay cancellation sends a JSON boolean for period-end=${atPeriodEnd}`, async () => {
    const requests: Array<{ method: string; url: string; body: unknown }> = [];
    const provider = new RazorpayHttpProvider(config, { fetch: async (input, init) => {
      requests.push({ method: init?.method ?? "", url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({
        id: "sub_test", status: "active", plan_id: "plan_test",
        has_scheduled_changes: false, change_scheduled_at: null,
      }), { status: 200, headers: { "content-type": "application/json" } });
    } });

    await provider.cancelSubscription("sub_test", atPeriodEnd);
    assert.deepEqual(requests, [{
      method: "POST", url: "https://api.razorpay.com/v1/subscriptions/sub_test/cancel",
      body: { cancel_at_cycle_end: atPeriodEnd },
    }]);
  });
}

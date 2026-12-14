import assert from "node:assert/strict";
import test from "node:test";
import { readRazorpayConfig } from "./config.mts";
import { RazorpayHttpProvider, RazorpayProviderError } from "./razorpay-provider.mts";
import { isRetryableProviderStatus, mapRazorpaySubscriptionStatus, normalizeRazorpayPaymentStatus } from "./status-mapping.mts";

const config = readRazorpayConfig({ BILLING_PROVIDER_MODE: "razorpay_test", RAZORPAY_KEY_ID: "rzp_test_x", RAZORPAY_KEY_SECRET: "secret_test_x" } as NodeJS.ProcessEnv);

test("provider stays disabled by default and live mode needs explicit authorization", () => {
  assert.equal(readRazorpayConfig({} as NodeJS.ProcessEnv).enabled, false);
  assert.equal(readRazorpayConfig({
    NODE_ENV: "production",
    BILLING_MODE: "disabled",
    RAZORPAY_KEY_ID: "rzp_test_present_but_disabled",
    RAZORPAY_KEY_SECRET: "synthetic-secret-present-but-disabled",
  } as NodeJS.ProcessEnv).enabled, false, "credentials never enable production billing");
  assert.equal(readRazorpayConfig({ RAZORPAY_KEY_ID: "rzp_test_present", RAZORPAY_KEY_SECRET: "synthetic-secret-present" } as NodeJS.ProcessEnv).enabled, false);
  assert.throws(() => readRazorpayConfig({ BILLING_PROVIDER_MODE: "razorpay_test", RAZORPAY_KEY_ID: "rzp_live_x", RAZORPAY_KEY_SECRET: "secret" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayConfig({ BILLING_PROVIDER_MODE: "razorpay_live", RAZORPAY_KEY_ID: "x", RAZORPAY_KEY_SECRET: "y" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayConfig({ BILLING_PROVIDER_MODE: "razorpay_live", BILLING_LIVE_MODE_AUTHORIZED: "true", BILLING_LIVE_MODE_APPROVAL_REF: "  ", RAZORPAY_KEY_ID: "x", RAZORPAY_KEY_SECRET: "y" } as NodeJS.ProcessEnv));
  assert.equal(readRazorpayConfig({ BILLING_PROVIDER_MODE: "razorpay_live", BILLING_LIVE_MODE_AUTHORIZED: "true", BILLING_LIVE_MODE_APPROVAL_REF: "approved", RAZORPAY_KEY_ID: "x", RAZORPAY_KEY_SECRET: "y" } as NodeJS.ProcessEnv).enabled, true);
});

test("canonical BILLING_MODE maps safely and rejects conflicting legacy configuration", () => {
  const key = { RAZORPAY_KEY_ID: "rzp_test_only", RAZORPAY_KEY_SECRET: "synthetic-secret" };
  assert.equal(readRazorpayConfig({ ...key, BILLING_MODE: "test" } as NodeJS.ProcessEnv).enabled, true);
  assert.equal(readRazorpayConfig({ ...key, BILLING_MODE: "mock" } as NodeJS.ProcessEnv).enabled, true);
  assert.equal(readRazorpayConfig({ ...key, BILLING_MODE: "disabled" } as NodeJS.ProcessEnv).enabled, false);
  assert.equal(readRazorpayConfig({ ...key, BILLING_PROVIDER_MODE: "razorpay_test" } as NodeJS.ProcessEnv).enabled, true);
  assert.equal(readRazorpayConfig({ ...key, BILLING_MODE: "test", BILLING_PROVIDER_MODE: "razorpay_test" } as NodeJS.ProcessEnv).enabled, true);
  assert.throws(() => readRazorpayConfig({ ...key, BILLING_MODE: "live" } as NodeJS.ProcessEnv), /authorization/);
  assert.throws(() => readRazorpayConfig({ ...key, BILLING_MODE: "test", BILLING_PROVIDER_MODE: "disabled" } as NodeJS.ProcessEnv), /conflicts/);
  assert.throws(() => readRazorpayConfig({ ...key, BILLING_MODE: "test", RAZORPAY_KEY_ID: "rzp_live_only" } as NodeJS.ProcessEnv), /Test Mode Key ID/);
  assert.throws(() => readRazorpayConfig({ ...key, BILLING_MODE: "production" } as NodeJS.ProcessEnv), /BILLING_MODE/);
});

test("webhook previous secret must have a bounded UTC expiry and is ignored after expiry", () => {
  assert.throws(() => readRazorpayConfig({ RAZORPAY_WEBHOOK_SECRET_PREVIOUS: "old-secret" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayConfig({ RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL: "2999-01-01T00:00:00Z" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayConfig({ RAZORPAY_WEBHOOK_SECRET_PREVIOUS: "old-secret", RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL: "later" } as NodeJS.ProcessEnv));
  assert.deepEqual(readRazorpayConfig({ RAZORPAY_WEBHOOK_SECRET: "current-secret", RAZORPAY_WEBHOOK_SECRET_PREVIOUS: "old-secret", RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL: "2999-01-01T00:00:00.000Z" } as NodeJS.ProcessEnv).webhookSecrets, ["current-secret", "old-secret"]);
  assert.deepEqual(readRazorpayConfig({ RAZORPAY_WEBHOOK_SECRET: "current-secret", RAZORPAY_WEBHOOK_SECRET_PREVIOUS: "old-secret", RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL: "2000-01-01T00:00:00.000Z" } as NodeJS.ProcessEnv).webhookSecrets, ["current-secret"]);
});

test("maps documented provider status and payment state explicitly", () => {
  assert.equal(mapRazorpaySubscriptionStatus("authenticated"), "ACTIVE");
  assert.equal(mapRazorpaySubscriptionStatus("halted"), "PAST_DUE");
  assert.equal(mapRazorpaySubscriptionStatus("cancelled"), "CANCELED");
  assert.equal(mapRazorpaySubscriptionStatus("completed", new Date(Date.now() + 86_400_000)), "EXPIRED");
  assert.equal(mapRazorpaySubscriptionStatus("surprise"), null);
  assert.equal(normalizeRazorpayPaymentStatus("captured"), "captured");
  assert.equal(normalizeRazorpayPaymentStatus("mystery"), "unknown");
  assert.equal(isRetryableProviderStatus(503), true);
  assert.equal(isRetryableProviderStatus(400), false);
});

test("uses authenticated typed HTTP, retries safe GET once and never retries subscription POST", async () => {
  const calls: Array<{ method: string; headers: Headers; body: string | null }> = [];
  let getCount = 0;
  const provider = new RazorpayHttpProvider(config, { baseUrl: "https://example.invalid/v1", timeoutMs: 1000, fetch: async (_input, init) => {
    calls.push({ method: String(init?.method), headers: new Headers(init?.headers), body: init?.body ? String(init.body) : null });
    if (init?.method === "GET" && getCount++ === 0) return new Response("{}", { status: 503 });
    if (init?.method === "GET") return Response.json({ id: "sub_test", status: "created", plan_id: "plan_test" });
    return new Response("timeout", { status: 503 });
  } });
  assert.deepEqual(await provider.fetchSubscription("sub_test"), {
    subscriptionId: "sub_test",
    status: "created",
    planId: "plan_test",
    currentPeriodStart: null,
    currentPeriodEnd: null,
    hasScheduledChanges: false,
    changeScheduledAt: null,
  });
  assert.equal(getCount, 2);
  assert.match(calls[0]?.headers.get("authorization") ?? "", /^Basic /);
  assert.equal(calls[0]?.headers.get("x-bidmi-correlation-id"), null);
  await assert.rejects(provider.createSubscription({ razorpayPlanId: "plan_test", totalCount: 12, idempotencyKey: "org-sub-1" }), RazorpayProviderError);
  assert.equal(calls.filter((call) => call.method === "POST").length, 1);
  const createBody = JSON.parse(calls.at(-1)?.body ?? "{}");
  assert.equal(createBody.notes.bidmi_idempotency_key, "org-sub-1");
  assert.equal(createBody.plan_id, "plan_test");
  assert.equal(createBody.total_count, 12);
  assert.equal(createBody.customer_notify, true);
  assert.equal("start_at" in createBody, false);
  assert.equal("customer_id" in createBody, false);
});

test("serializes approved monthly and annual cycle counts and rejects missing or invalid counts", async () => {
  const requests: Array<Record<string, unknown>> = [];
  const provider = new RazorpayHttpProvider(config, { baseUrl: "https://example.invalid/v1", fetch: async (_input, init) => {
    requests.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
    return Response.json({ id: `sub_test_${requests.length}`, status: "created", plan_id: requests.at(-1)?.plan_id, short_url: "https://rzp.io/i/test", start_at: requests.at(-1)?.start_at });
  } });
  await provider.createSubscription({ razorpayPlanId: "plan_month", totalCount: 12, idempotencyKey: "monthly-fixture" });
  await provider.createSubscription({ razorpayPlanId: "plan_year", totalCount: 1, idempotencyKey: "annual-fixture" });
  assert.deepEqual(requests.map((request) => [request.plan_id, request.total_count]), [["plan_month", 12], ["plan_year", 1]]);
  await assert.rejects(provider.createSubscription({ razorpayPlanId: "plan_month", totalCount: 0, idempotencyKey: "missing-count" }), /totalCount/);
  assert.equal(requests.length, 2);
});

test("updates subscriptions with Razorpay's documented boolean customer_notify field", async () => {
  let requestUrl = "";
  let requestBody: Record<string, unknown> = {};
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async (input, init) => {
      requestUrl = String(input);
      requestBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return Response.json({ id: "sub_change", status: "active", plan_id: "plan_current", has_scheduled_changes: true, change_scheduled_at: 1799770320 });
    },
  });
  await provider.updateSubscription("sub_change", { planId: "plan_business", scheduleChangeAt: "cycle_end" });
  assert.equal(requestUrl, "https://example.invalid/v1/subscriptions/sub_change");
  assert.deepEqual(requestBody, { plan_id: "plan_business", schedule_change_at: "cycle_end", customer_notify: true });
});

test("preserves a sanitized Razorpay rejection description for plan-change diagnosis", async () => {
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async () => Response.json({ error: { code: "BAD_REQUEST_ERROR", description: "Cannot update this plan <script>alert(1)</script>" } }, { status: 400 }),
  });
  await assert.rejects(provider.updateSubscription("sub_test", { planId: "plan_test", scheduleChangeAt: "cycle_end" }), (error: unknown) => {
    assert.ok(error instanceof RazorpayProviderError);
    assert.equal(error.statusCode, 400);
    assert.equal(error.providerCode, "BAD_REQUEST_ERROR");
    assert.doesNotMatch(error.providerDescription ?? "", /<|>/);
    assert.match(error.providerDescription ?? "", /Cannot update this plan/);
    return true;
  });
});

test("reads and validates provider cycle and lifecycle timestamps", async () => {
  const seconds = (value: string) => Math.floor(new Date(value).getTime() / 1000);
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async () => Response.json({
      id: "sub_cycles", status: "active", plan_id: "plan_month", paid_count: 4, total_count: 12,
      current_start: seconds("2026-11-01T00:00:00Z"), current_end: seconds("2026-12-01T00:00:00Z"),
      charge_at: seconds("2026-12-01T00:00:00Z"), start_at: seconds("2026-08-01T00:00:00Z"),
      ended_at: null,
    }),
  });
  const snapshot = await provider.fetchSubscription("sub_cycles");
  assert.equal(snapshot.paidCount, 4);
  assert.equal(snapshot.totalCount, 12);
  assert.equal(snapshot.chargeAt?.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(snapshot.startAt?.toISOString(), "2026-08-01T00:00:00.000Z");
  assert.equal(snapshot.endedAt, undefined);

  const invalid = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async () => Response.json({ id: "sub_bad_counts", status: "active", plan_id: "plan_month", paid_count: 13, total_count: 12 }),
  });
  await assert.rejects(invalid.fetchSubscription("sub_bad_counts"), /paid_count exceeds total_count/);
});

test("creates future-start subscriptions without deprecated add-ons and reads hosted checkout URL", async () => {
  let captured: Record<string, unknown> | undefined;
  const startAt = new Date(Date.now() + 86_400_000);
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async (_input, init) => {
      captured = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return Response.json({ id: "sub_future", status: "created", plan_id: "plan_destination", start_at: captured.start_at, short_url: "https://rzp.io/i/sub_future" });
    },
  });
  const result = await provider.createSubscription({
    razorpayPlanId: "plan_destination",
    totalCount: 12,
    idempotencyKey: "op-future",
    startAt,
    notes: { bidmi_upgrade_operation_id: "op_1" },
  });
  assert.equal(result.subscriptionId, "sub_future");
  assert.equal(result.planId, "plan_destination");
  assert.equal(result.shortUrl, "https://rzp.io/i/sub_future");
  assert.equal(result.startAt?.getTime(), Math.floor(startAt.getTime() / 1000) * 1000);
  assert.equal(captured?.start_at, Math.floor(startAt.getTime() / 1000));
  assert.equal("addons" in (captured ?? {}), false);
});

test("lists order payments through the order payments endpoint and preserves exact attribution fields", async () => {
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async () => Response.json({ items: [{ id: "pay_1", order_id: "order_1", status: "captured", amount: 2500, currency: "INR", captured: true, amount_refunded: 0, created_at: 1794264000 }] }),
  });
  const payments = await provider.fetchOrderPayments("order_1");
  assert.deepEqual(payments[0], {
    id: "pay_1", orderId: "order_1", status: "captured", amount: 2500, currency: "INR",
    captured: true, amountRefunded: 0, createdAt: new Date(1794264000 * 1000), capturedAt: null,
  });
});

test("reads the provider customer identifier only from the authorized subscription snapshot", async () => {
  const provider = new RazorpayHttpProvider(config, { baseUrl: "https://example.invalid/v1", fetch: async () => Response.json({
    id: "sub_authorized", status: "authenticated", plan_id: "plan_test", customer_id: "cust_created_after_auth",
  }) });
  const snapshot = await provider.fetchSubscription("sub_authorized");
  assert.equal(snapshot.providerCustomerId, "cust_created_after_auth");
});

test("lists subscription payments through Razorpay's documented invoices route", async () => {
  const calls: Array<{ url: string; method: string }> = [];
  const provider = new RazorpayHttpProvider(config, { baseUrl: "https://example.invalid/v1", fetch: async (input, init) => {
    const url = String(input);
    calls.push({ url, method: String(init?.method ?? "GET") });
    if (url === "https://example.invalid/v1/invoices?subscription_id=sub_billing&count=100&skip=0") {
      return Response.json({ items: [
        { id: "inv_attached", subscription_id: "sub_billing", status: "paid", payment_id: "pay_attached", amount: 1_180_000, amount_paid: 1_180_000, currency: "INR", paid_at: 1_794_264_002 },
        { id: "inv_other", subscription_id: "sub_other", status: "paid", payment_id: "pay_wrong_subscription", amount: 1_180_000, amount_paid: 1_180_000, currency: "INR" },
        { id: "inv_unpaid", subscription_id: "sub_billing", status: "issued", payment_id: null, amount: 1_180_000, amount_paid: 0, currency: "INR" },
      ] });
    }
    if (url === "https://example.invalid/v1/payments/pay_attached") {
      return Response.json({ id: "pay_attached", status: "captured", amount: 1_180_000, currency: "INR", subscription_id: "sub_billing", created_at: 1_794_264_000 });
    }
    throw new Error("Unexpected provider request");
  } });
  const payments = await provider.fetchSubscriptionPayments("sub_billing");
  assert.deepEqual(payments.map(({ id, status, amount, currency, subscription_id }) => ({ id, status, amount, currency, subscription_id })), [
    { id: "pay_attached", status: "captured", amount: 1_180_000, currency: "INR", subscription_id: "sub_billing" },
  ]);
  assert.deepEqual(calls.map(({ url, method }) => [url, method]), [
    ["https://example.invalid/v1/invoices?subscription_id=sub_billing&count=100&skip=0", "GET"],
    ["https://example.invalid/v1/payments/pay_attached", "GET"],
  ]);
});

test("rejects provider creation without credentials and bounds list operations", async () => {
  assert.throws(() => new RazorpayHttpProvider(readRazorpayConfig({} as NodeJS.ProcessEnv)));
  const provider = new RazorpayHttpProvider(config, { fetch: async () => Response.json({ items: [] }) });
  await assert.rejects(provider.fetchSubscriptionPayments("sub_test", 101), RangeError);
});

test("fetches payment matching official Razorpay documented Payment entity schema", async () => {
  // Official Razorpay Payments Entity: GET /payments/:id
  // Defines status: "captured", created_at: epoch_seconds, captured: true. captured_at is omitted in docs.
  const provider = new RazorpayHttpProvider(config, {
    baseUrl: "https://example.invalid/v1",
    fetch: async () =>
      Response.json({
        id: "pay_doc_123",
        entity: "payment",
        amount: 50000,
        currency: "INR",
        status: "captured",
        order_id: "order_doc_123",
        invoice_id: null,
        international: false,
        method: "card",
        amount_refunded: 0,
        refund_status: null,
        captured: true,
        created_at: 1732147200, // 2024-11-20T23:00:00Z
      }),
  });

  const payment = await provider.fetchPayment("pay_doc_123");
  assert.equal(payment.id, "pay_doc_123");
  assert.equal(payment.status, "captured");
  assert.equal(payment.amount, 50000);
  assert.equal(payment.currency, "INR");
  assert.equal(payment.order_id, "order_doc_123");
  assert.equal(payment.captured, true);
  assert.deepEqual(payment.createdAt, new Date(1732147200 * 1000));
  assert.equal(payment.capturedAt, null);
});

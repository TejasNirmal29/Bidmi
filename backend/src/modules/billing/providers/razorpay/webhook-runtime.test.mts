import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import test from "node:test";
import type { RazorpaySubscriptionProvider } from "../../ports/billing-ports.mts";
import { mountRazorpayWebhookRoute, readRazorpayWebhookRuntime } from "./webhook-runtime.mts";

const approvedTestEnv = {
  BILLING_RAZORPAY_WEBHOOK_ENABLED: "true",
  BILLING_PROVIDER_MODE: "razorpay_test",
  BILLING_RAZORPAY_TEST_APPROVED: "true",
  BILLING_RAZORPAY_TEST_APPROVAL_REF: "TEST-APPROVAL-001",
  RAZORPAY_KEY_ID: "rzp_test_example",
  RAZORPAY_KEY_SECRET: "secret_test_example",
  RAZORPAY_WEBHOOK_SECRET: "webhook_test_example",
  RAZORPAY_ACCOUNT_ID: "acc_synthetictest",
} as NodeJS.ProcessEnv;

test("injected provider enables approved credential-free test ingress while retaining signature and credential gates", async () => {
  const secret = "phase32c_disposable_webhook_secret";
  let providerLookups = 0;
  const fakeProvider: RazorpaySubscriptionProvider = {
    createSubscription: async () => ({ subscriptionId: "sub_synthetic", status: "created" }),
    fetchSubscription: async (subscriptionId) => { providerLookups++; return { subscriptionId, status: "active" }; },
    cancelSubscription: async (subscriptionId) => ({ subscriptionId, status: "cancelled" }),
  };
  const env = {
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "true", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_APPROVAL_REF: "PHASE32C-SYNTHETIC",
    RAZORPAY_WEBHOOK_SECRET: secret,
    RAZORPAY_ACCOUNT_ID: "acc_synthetictest",
  } as NodeJS.ProcessEnv;
  assert.throws(() => readRazorpayWebhookRuntime(env), /credential/i);
  assert.throws(() => readRazorpayWebhookRuntime({ ...env, BILLING_RAZORPAY_TEST_APPROVED: "false" }, { provider: fakeProvider }));
  assert.throws(() => readRazorpayWebhookRuntime({ ...env, RAZORPAY_WEBHOOK_SECRET: "" }, { provider: fakeProvider }));
  const runtime = readRazorpayWebhookRuntime(env, { provider: fakeProvider });
  assert.equal(runtime.enabled, true);
  if (!runtime.enabled) throw new Error("Expected injected test runtime");
  assert.equal(runtime.provider, fakeProvider);
  assert.deepEqual(runtime.providerConfig.webhookSecrets, [secret]);

  const accepted: string[] = [];
  const app = express();
  mountRazorpayWebhookRoute(app, runtime, { enqueueVerifiedEvent: async (event) => { accepted.push(event.providerEventId); return "accepted"; } });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const rawBody = Buffer.from(JSON.stringify({ event: "subscription.activated", account_id: "acc_synthetictest", payload: {} }));
  const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
  try {
    const invalid = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_bad", "x-razorpay-signature": "0".repeat(64) }, body: rawBody });
    assert.equal(invalid.status, 400);
    const wrongAccountBody = Buffer.from(JSON.stringify({ event: "subscription.activated", account_id: "acc_wrongtest", payload: {} }));
    const wrongAccountSignature = createHmac("sha256", secret).update(wrongAccountBody).digest("hex");
    const wrongAccount = await fetch("http://127.0.0.1:" + address.port + "/api/v1/billing/webhooks/razorpay", { method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_wrong_account", "x-razorpay-signature": wrongAccountSignature }, body: wrongAccountBody });
    assert.equal(wrongAccount.status, 400, "a correctly signed event from a different merchant account is rejected");
    const valid = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, { method: "POST", headers: { "content-type": "application/json", "x-razorpay-event-id": "evt_synthetic", "x-razorpay-signature": signature }, body: rawBody });
    assert.equal(valid.status, 202);
    assert.deepEqual(accepted, ["evt_synthetic"], "merchant mismatch never reaches durable persistence");
    await fakeProvider.fetchSubscription("sub_synthetic");
    assert.equal(providerLookups, 1);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("webhook ingress remains disabled by default and requires approved test-only configuration", () => {
  assert.deepEqual(readRazorpayWebhookRuntime({} as NodeJS.ProcessEnv), { enabled: false });
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, BILLING_PROVIDER_MODE: "razorpay_live" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, RAZORPAY_WEBHOOK_SECRET: "", RAZORPAY_WEBHOOK_SECRET_PREVIOUS: "old", RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL: "2999-01-01T00:00:00.000Z" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, BILLING_RAZORPAY_TEST_APPROVED: "false" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, BILLING_RAZORPAY_TEST_APPROVAL_REF: " " } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, RAZORPAY_ACCOUNT_ID: "" } as NodeJS.ProcessEnv));
  assert.throws(() => readRazorpayWebhookRuntime({ ...approvedTestEnv, RAZORPAY_WEBHOOK_SECRET: "" } as NodeJS.ProcessEnv));
  const enabled = readRazorpayWebhookRuntime(approvedTestEnv);
  assert.equal(enabled.enabled, true);
  if (enabled.enabled) assert.equal(enabled.providerConfig.mode, "razorpay_test");
});

test("assembled ingress preserves exact bytes before global JSON parsing and commits before ack", async () => {
  const secret = "webhook_test_example";
  const stored: Array<{ providerEventId: string; rawBodySha256: string; quarantineCode?: string }> = [];
  const app = express();
  mountRazorpayWebhookRoute(app, readRazorpayWebhookRuntime(approvedTestEnv), {
    enqueueVerifiedEvent: async (event) => {
      stored.push({ providerEventId: event.providerEventId, rawBodySha256: event.rawBodySha256, ...(event.quarantineCode ? { quarantineCode: event.quarantineCode } : {}) });
      return stored.filter(({ providerEventId }) => providerEventId === event.providerEventId).length > 1 ? "duplicate" : "accepted";
    },
  });
  // Mirrors app.mts: global parser is installed only after the route-local raw parser.
  app.use(express.json({ limit: "1mb" }));
  app.post("/json-after-webhook", (req, res) => res.status(req.body?.ok ? 200 : 400).json({ parsed: true }));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const rawBody = Buffer.from('{ "event" : "payment.captured", "account_id" : "acc_synthetictest", "payload" : {} }\n');
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
    const send = (eventId: string, sig = signature) => fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-razorpay-signature": sig, "x-razorpay-event-id": eventId },
      body: rawBody,
    });
    assert.equal((await send("evt_assembled")).status, 202);
    assert.equal((await send("evt_assembled")).status, 200);
    assert.equal((await send("evt_invalid", "f".repeat(64))).status, 400);
    assert.deepEqual(stored.map(({ providerEventId }) => providerEventId), ["evt_assembled", "evt_assembled"]);
    assert.equal(stored[0]?.rawBodySha256, (await import("node:crypto")).createHash("sha256").update(rawBody).digest("hex"));

    const ordinaryJson = await fetch(`http://127.0.0.1:${address.port}/json-after-webhook`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ok: true }),
    });
    assert.equal(ordinaryJson.status, 200);

    const oversized = Buffer.from(JSON.stringify({ event: "payment.captured", padding: "x".repeat(270 * 1024) }));
    const oversizedSig = createHmac("sha256", secret).update(oversized).digest("hex");
    const tooLarge = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, {
      method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": oversizedSig, "x-razorpay-event-id": "evt_large" }, body: oversized,
    });
    assert.equal(tooLarge.status, 413);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("disabled webhook ingress is not mounted", async () => {
  const app = express();
  mountRazorpayWebhookRoute(app, { enabled: false }, { enqueueVerifiedEvent: async () => "accepted" });
  app.use(express.json());
  app.use((_req, res) => res.sendStatus(404));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/billing/webhooks/razorpay`, { method: "POST", body: "{}" });
    assert.equal(response.status, 404);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

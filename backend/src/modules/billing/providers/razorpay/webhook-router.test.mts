import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import express from "express";
import test from "node:test";
import { createRazorpayWebhookRouter } from "./webhook-router.mts";

test("raw webhook router verifies before queueing and returns safe duplicate responses", async () => {
  const secret = "webhook-secret";
  const seen: string[] = [];
  const quarantines: Array<string | undefined> = [];
  const app = express();
  app.use("/api/billing/webhooks/razorpay", createRazorpayWebhookRouter({
    secrets: [secret],
    expectedAccountId: "acc_test",
    processor: { enqueueVerifiedEvent: async (event) => { seen.push(event.providerEventId); quarantines.push(event.quarantineCode); return seen.length === 1 || event.quarantineCode ? "accepted" : "duplicate"; } },
  }));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const rawBody = Buffer.from('{"event":"payment.captured","account_id":"acc_test","payload":{}}');
    const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
    const send = (sig: string) => fetch(`http://127.0.0.1:${address.port}/api/billing/webhooks/razorpay`, {
      method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": sig, "x-razorpay-event-id": "evt_123" }, body: rawBody,
    });
    assert.equal((await send(signature)).status, 202);
    assert.equal((await send(signature)).status, 200);
    assert.equal((await send("f".repeat(64))).status, 400);
    const unsupportedBody = Buffer.from('{"event":"customer.deleted","account_id":"acc_test","payload":{}}');
    const unsupportedSignature = createHmac("sha256", secret).update(unsupportedBody).digest("hex");
    const unsupported = await fetch(`http://127.0.0.1:${address.port}/api/billing/webhooks/razorpay`, {
      method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": unsupportedSignature, "x-razorpay-event-id": "evt_unsupported" }, body: unsupportedBody,
    });
    assert.equal(unsupported.status, 202);
    assert.deepEqual(seen, ["evt_123", "evt_123", "evt_unsupported"]);
    assert.deepEqual(quarantines, [undefined, undefined, "UNSUPPORTED_EVENT"]);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

test("webhook persistence failure returns retryable response", async () => {
  const app = express();
  app.use("/", createRazorpayWebhookRouter({
    secrets: ["secret"],
    expectedAccountId: "acc_test",
    processor: { enqueueVerifiedEvent: async () => { throw new Error("storage offline"); } },
  }));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  try {
    const rawBody = Buffer.from('{"event":"payment.failed","account_id":"acc_test","payload":{}}');
    const signature = createHmac("sha256", "secret").update(rawBody).digest("hex");
    const response = await fetch(`http://127.0.0.1:${address.port}/`, {
      method: "POST", headers: { "content-type": "application/json", "x-razorpay-signature": signature, "x-razorpay-event-id": "evt_456" }, body: rawBody,
    });
    assert.equal(response.status, 503);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});

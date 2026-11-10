import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { verifyCheckoutSignature, verifyWebhookSignature } from "./signatures.mts";
import { verifyAndParseRazorpayWebhook, InvalidRazorpayWebhookError } from "./webhook-envelope.mts";

test("verifies subscription checkout signature and rejects altered input", () => {
  const secret = "phase2-checkout-secret";
  const paymentId = "pay_test_123";
  const subscriptionId = "sub_test_456";
  const signature = createHmac("sha256", secret).update(`${paymentId}|${subscriptionId}`).digest("hex");
  assert.equal(verifyCheckoutSignature({ paymentId, subscriptionId, signature, keySecret: secret }), true);
  assert.equal(verifyCheckoutSignature({ paymentId, subscriptionId: "sub_test_789", signature, keySecret: secret }), false);
  assert.equal(verifyCheckoutSignature({ paymentId, subscriptionId, signature: "bad", keySecret: secret }), false);
});

test("verifies exact webhook bytes with current and rotated secrets", () => {
  const rawBody = Buffer.from('{"event":"payment.captured","payload":{}}');
  const rotatedSignature = createHmac("sha256", "old-secret").update(rawBody).digest("hex");
  assert.equal(verifyWebhookSignature({ rawBody, signature: rotatedSignature, secrets: ["current-secret", "old-secret"] }), true);
  assert.equal(verifyWebhookSignature({ rawBody: Buffer.from(`${rawBody.toString()} `), signature: rotatedSignature, secrets: ["old-secret"] }), false);
  assert.equal(verifyWebhookSignature({ rawBody, signature: "x".repeat(64), secrets: ["old-secret"] }), false);
});

test("parses only authenticated, bounded, identified supported webhook events", () => {
  const body = Buffer.from('{"event":"subscription.activated","payload":{}}');
  const signature = createHmac("sha256", "secret").update(body).digest("hex");
  assert.equal(verifyAndParseRazorpayWebhook({ rawBody: body, signature, eventId: "evt_test_1", secrets: ["secret"] }).eventType, "subscription.activated");
  assert.throws(() => verifyAndParseRazorpayWebhook({ rawBody: body, signature: "bad", eventId: "evt_test_1", secrets: ["secret"] }), InvalidRazorpayWebhookError);
  assert.throws(() => verifyAndParseRazorpayWebhook({ rawBody: body, signature, eventId: "../unsafe", secrets: ["secret"] }), InvalidRazorpayWebhookError);
  const unknownBody = Buffer.from('{"event":"customer.deleted"}');
  const unknownSig = createHmac("sha256", "secret").update(unknownBody).digest("hex");
  assert.equal(verifyAndParseRazorpayWebhook({ rawBody: unknownBody, signature: unknownSig, eventId: "evt_2", secrets: ["secret"] }).supported, false);
  assert.throws(() => verifyAndParseRazorpayWebhook({ rawBody: Buffer.alloc(20), signature, eventId: "evt_3", secrets: ["secret"], maxBytes: 10 }), InvalidRazorpayWebhookError);
});

import { createHmac, timingSafeEqual } from "node:crypto";

const HEX_SHA256 = /^[a-f0-9]{64}$/i;

function equalHex(expected: string, supplied: string): boolean {
  if (!HEX_SHA256.test(supplied) || !HEX_SHA256.test(expected)) return false;
  const left = Buffer.from(expected, "hex");
  const right = Buffer.from(supplied, "hex");
  return left.length === right.length && timingSafeEqual(left, right);
}

export function verifyCheckoutSignature(input: {
  paymentId: string;
  subscriptionId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!input.paymentId || !input.subscriptionId || !input.keySecret) return false;
  const expected = createHmac("sha256", input.keySecret)
    .update(`${input.paymentId}|${input.subscriptionId}`, "utf8")
    .digest("hex");
  return equalHex(expected, input.signature);
}

export function verifyOrderSignature(input: {
  orderId: string;
  paymentId: string;
  signature: string;
  keySecret: string;
}): boolean {
  if (!input.paymentId || !input.orderId || !input.keySecret) return false;
  const expected = createHmac("sha256", input.keySecret)
    .update(`${input.orderId}|${input.paymentId}`, "utf8")
    .digest("hex");
  return equalHex(expected, input.signature);
}

export function verifyWebhookSignature(input: {
  rawBody: Buffer;
  signature: string;
  secrets: readonly string[];
}): boolean {
  if (!Buffer.isBuffer(input.rawBody) || input.rawBody.length === 0 || !HEX_SHA256.test(input.signature)) {
    return false;
  }
  let verified = false;
  for (const secret of input.secrets) {
    if (!secret) continue;
    const expected = createHmac("sha256", secret).update(input.rawBody).digest("hex");
    // Do not short-circuit: permit secret rotation without exposing which key matched.
    verified = equalHex(expected, input.signature) || verified;
  }
  return verified;
}

import { createHash } from "node:crypto";
import { verifyWebhookSignature } from "./signatures.mts";

export const RAZORPAY_BILLING_EVENTS = new Set([
  "subscription.authenticated",
  "subscription.updated",
  "subscription.activated",
  "subscription.charged",
  "subscription.pending",
  "subscription.halted",
  "subscription.cancelled",
  "subscription.completed",
  "payment.authorized",
  "payment.captured",
  "payment.failed",
  "order.paid",
]);

export interface VerifiedRazorpayEvent {
  eventId: string;
  eventType: string;
  accountId?: string;
  supported: boolean;
  rawBodySha256: string;
  payload: Record<string, unknown>;
}

export class InvalidRazorpayWebhookError extends Error {
  constructor(message: string) { super(message); this.name = "InvalidRazorpayWebhookError"; }
}

export function verifyAndParseRazorpayWebhook(input: {
  rawBody: Buffer;
  signature: string | undefined;
  eventId: string | undefined;
  secrets: readonly string[];
  maxBytes?: number;
}): VerifiedRazorpayEvent {
  const maxBytes = input.maxBytes ?? 256 * 1024;
  if (!Buffer.isBuffer(input.rawBody) || input.rawBody.length === 0 || input.rawBody.length > maxBytes) {
    throw new InvalidRazorpayWebhookError("Invalid webhook body size");
  }
  if (!input.signature || !verifyWebhookSignature({ rawBody: input.rawBody, signature: input.signature, secrets: input.secrets })) {
    throw new InvalidRazorpayWebhookError("Invalid webhook signature");
  }
  if (!input.eventId || !/^[A-Za-z0-9_-]{1,128}$/.test(input.eventId)) {
    throw new InvalidRazorpayWebhookError("Missing or malformed webhook event identifier");
  }
  let decoded: unknown;
  try { decoded = JSON.parse(input.rawBody.toString("utf8")); } catch { throw new InvalidRazorpayWebhookError("Malformed webhook JSON"); }
  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) throw new InvalidRazorpayWebhookError("Malformed webhook envelope");
  const payload = decoded as Record<string, unknown>;
  if (typeof payload.event !== "string" || !/^[a-z][a-z_.]{0,99}$/.test(payload.event) || payload.event.includes("..")) {
    throw new InvalidRazorpayWebhookError("Malformed webhook event type");
  }
  return {
    eventId: input.eventId,
    eventType: payload.event,
    ...(typeof payload.account_id === "string" ? { accountId: payload.account_id } : {}),
    supported: RAZORPAY_BILLING_EVENTS.has(payload.event),
    rawBodySha256: createHash("sha256").update(input.rawBody).digest("hex"),
    payload,
  };
}

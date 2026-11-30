import express, { type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import type { BillingWebhookProcessor } from "../../ports/billing-ports.mts";
import { verifyAndParseRazorpayWebhook, InvalidRazorpayWebhookError } from "./webhook-envelope.mts";

/** DI boundary: production mounting must provide a durable WebhookEvent inbox store. */
export function createRazorpayWebhookRouter(input: {
  processor: BillingWebhookProcessor;
  secrets: readonly string[];
  expectedAccountId: string;
  maxBytes?: number;
  rateLimitWindowMs?: number;
  rateLimitMax?: number;
}) {
  const router = express.Router();
  const webhookRateLimiter = rateLimit({
    windowMs: input.rateLimitWindowMs ?? Number(process.env.BILLING_WEBHOOK_RATE_LIMIT_WINDOW_MS ?? 60_000),
    limit: input.rateLimitMax ?? Number(process.env.BILLING_WEBHOOK_RATE_LIMIT_MAX ?? 120),
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ success: false, message: "Too many webhook requests" }),
  });
  router.post("/", webhookRateLimiter, express.raw({ type: "application/json", limit: input.maxBytes ?? "256kb" }), async (req: Request, res: Response) => {
    try {
      if (!Buffer.isBuffer(req.body)) return res.status(415).json({ success: false, message: "Expected application/json" });
      const event = verifyAndParseRazorpayWebhook({
        rawBody: req.body,
        signature: req.header("x-razorpay-signature"),
        eventId: req.header("x-razorpay-event-id"),
        secrets: input.secrets,
        maxBytes: input.maxBytes,
      });
      if (!input.expectedAccountId || event.accountId !== input.expectedAccountId) {
        throw new InvalidRazorpayWebhookError("Razorpay merchant account does not match configured account");
      }
      const result = await input.processor.enqueueVerifiedEvent({
        providerEventId: event.eventId,
        eventType: event.eventType,
        rawBodySha256: event.rawBodySha256,
        payload: event.payload,
        ...(event.supported ? {} : { quarantineCode: "UNSUPPORTED_EVENT" }),
      });
      return res.status(result === "duplicate" ? 200 : 202).json({ success: true, received: true });
    } catch (error) {
      if (error instanceof InvalidRazorpayWebhookError) return res.status(400).json({ success: false, message: "Invalid webhook" });
      // Do not acknowledge a persistence error; provider retry is required.
      return res.status(503).json({ success: false, message: "Webhook temporarily unavailable" });
    }
  });
  router.all("/", (_req: Request, res: Response) =>
    res.status(405).set("Allow", "POST").json({ success: false, message: "Method not allowed" }),
  );
  router.use((_req: Request, res: Response) =>
    res.status(404).json({ success: false, message: "Webhook route not found" }),
  );
  router.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const status = typeof error === "object" && error !== null && "status" in error ? Number(error.status) : 0;
    if (status === 413) return res.status(413).json({ success: false, message: "Webhook payload too large" });
    return res.status(400).json({ success: false, message: "Invalid webhook request" });
  });
  return router;
}

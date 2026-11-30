import express, { Router } from "express";
import type { Express, Request, Response } from "express";
import { pool } from "@/lib/prisma.mts";
import { createRazorpayAdapterMockProvider, isRazorpayAdapterMockExecutionConfigured } from "./razorpay-replacement-upgrade-runtime.mts";
import { RazorpayAdapterMockUpgradeService } from "../../services/razorpay-adapter-mock-upgrade.service.mts";

export function createRazorpayAdapterMockWebhookRouter() {
  const router = Router();
  router.post("/", express.raw({ type: "application/json", limit: "1mb" }), async (req: Request, res: Response) => {
    if (!isRazorpayAdapterMockExecutionConfigured(process.env)) {
      res.status(404).json({ success: false, message: "Razorpay adapter mock execution is disabled" });
      return;
    }
    const signature = req.get("X-Razorpay-Signature") ?? "";
    const eventId = req.get("x-razorpay-event-id") ?? "";
    const secret = process.env.BIDMI_RAZORPAY_ADAPTER_MOCK_WEBHOOK_SECRET?.trim() ?? "";
    if (!Buffer.isBuffer(req.body) || !secret) {
      res.status(400).json({ success: false, message: "Signed raw webhook bytes and mock webhook secret are required" });
      return;
    }
    try {
      const result = await new RazorpayAdapterMockUpgradeService(pool, createRazorpayAdapterMockProvider(), true)
        .receiveWebhook(req.body, signature, eventId, secret);
      res.status(result.duplicate ? 200 : 202).json({ success: true, data: result });
    } catch (error) {
      const status = typeof (error as { statusCode?: unknown })?.statusCode === "number" ? (error as { statusCode: number }).statusCode : 400;
      res.status(status).json({ success: false, message: error instanceof Error ? error.message : "WEBHOOK_REJECTED" });
    }
  });
  return router;
}

export function mountRazorpayAdapterMockWebhook(app: Pick<Express, "use">, path = "/api/v1/billing/webhooks/razorpay-upgrade-mock") {
  app.use(path, createRazorpayAdapterMockWebhookRouter());
}

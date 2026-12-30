import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import Appconfig from "@/configs/main.mts";
import HttpResponse from "@/utils/response.mts";
import routes from "@/modules/main.mts";
import { globalRateLimiter } from "@/middlewares/rate-limit.middleware.mts";
import { globalErrorHandler } from "@/middlewares/error.middleware.mts";
import { getDbStatus, pool, shutdownDb } from "@/lib/prisma.mts";
import { startBiddingTimerJob, stopBiddingTimerJob, waitForBiddingTimerJobIdle } from "@/jobs/biddingTimer.job.mts";
import {
  startPriceRevisionExpiryJob,
  stopPriceRevisionExpiryJob,
  waitForPriceRevisionExpiryJobIdle,
} from "@/jobs/priceRevisionExpiry.job.mts";
import {
  startClosingReminderJob,
  stopClosingReminderJob,
  waitForClosingReminderJobIdle,
} from "@/jobs/closingReminder.job.mts";
import { startBillingTrialExpiryJob, stopBillingTrialExpiryJob, waitForBillingTrialExpiryJobIdle } from "@/jobs/billingTrialExpiry.job.mts";
import { startScheduledPlanChangeJob, stopScheduledPlanChangeJob, waitForScheduledPlanChangeJobIdle } from "@/jobs/scheduledPlanChange.job.mts";
import { initRealtimeServer } from "@/modules/realtime/index.mts";
import { validateProductionEnv } from "@/lib/env.mts";
import { resolveCorsOrigin } from "@/lib/corsOrigin.mts";
import { initApm } from "@/lib/apm.mts";
import { authenticateFileAccess } from "@/middlewares/authMiddleware.mts";
import { createAuthenticatedUploadHandler } from "@/modules/upload/upload-access.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import MailService from "@/utils/mailer.mts";
import { readRazorpayWebhookRuntime, mountRazorpayWebhookRoute } from "@/modules/billing/providers/razorpay/webhook-runtime.mts";
import { PostgresBillingWebhookProcessor } from "@/modules/billing/services/durable-webhook-processor.mts";
import { RazorpayBillingWebhookSynchronizer } from "@/modules/billing/services/razorpay-webhook-synchronizer.mts";
import { DurableBillingWebhookWorker } from "@/modules/billing/services/durable-webhook-worker.mts";
import { assertBillingWebhookPersistenceReady } from "@/modules/billing/services/webhook-persistence-readiness.mts";
import { readBillingInvoiceRuntimeConfiguration, createConfiguredBillingInvoiceIssuer } from "@/modules/billing/services/billing-invoice-runtime.mts";
import { BillingInvoiceReconciliationWorker } from "@/modules/billing/services/billing-invoice-reconciliation.worker.mts";
import { readCommercialPolicy } from "@/modules/billing/domain/commercial-policy-runtime.mts";
import type { RazorpayHttpProvider } from "@/modules/billing/providers/razorpay/razorpay-provider.mts";
import { PostgresBillingInvoiceReconciliationRepository } from "@/modules/billing/repositories/billing-invoice-reconciliation.repository.mts";
import { isLocalTestSandbox } from "@/modules/billing/domain/test-sandbox-policy.mts";
import { PlanChangeReconciliationWorker } from "@/modules/billing/services/plan-change-reconciliation.worker.mts";
import { isPlanChangeExecutionEnabled } from "@/modules/billing/services/plan-change-execution.service.mts";
import { readRazorpayConfig } from "@/modules/billing/providers/razorpay/config.mts";
import { createConfiguredRazorpayProvider } from "@/modules/billing/providers/razorpay/local-fake-provider-runtime.mts";
import { createSyntheticUpgradeInvoiceWorker } from "@/modules/billing/services/synthetic-upgrade-invoice.worker.mts";
import { isSyntheticUpgradeExecutionConfigured } from "@/modules/billing/services/synthetic-upgrade-vertical-slice.service.mts";
import { createBuyerRazorpayTestUpgradeProvider, createRazorpayAdapterMockProvider, isRazorpayAdapterMockExecutionConfigured } from "@/modules/billing/providers/razorpay/razorpay-replacement-upgrade-runtime.mts";
import { mountRazorpayAdapterMockWebhook } from "@/modules/billing/providers/razorpay/razorpay-adapter-mock-webhook.mts";
import { RazorpayAdapterMockUpgradeService } from "@/modules/billing/services/razorpay-adapter-mock-upgrade.service.mts";
import { createRazorpayAdapterMockUpgradeWorker } from "@/modules/billing/services/razorpay-adapter-mock-upgrade.worker.mts";
import { createExternalTestRazorpayUpgradeProvider } from "@/modules/billing/services/razorpay-external-test-upgrade.service.mts";
import { RazorpaySubscriptionOperationService } from "@/modules/billing/providers/razorpay/provider-operation-service.mts";
import { PostgresBillingProviderOperationStore } from "@/modules/billing/providers/razorpay/provider-operation-store.mts";

const env = process.env.NODE_ENV ?? "development";
const isRuntimeSecureEnv = env !== "development";
const usePrettyLogging = env === "development";
const localTestSandbox = isLocalTestSandbox(process.env);

console.log(`[server] NODE_ENV: ${env}`);

validateProductionEnv();
void initApm();

const corsOrigin = resolveCorsOrigin(env, process.env.CORS_ORIGIN);

function redactAccessTokenInUrl(url?: string): string {
  if (!url) return "";
  return url.replace(/([?&]access_token=)[^&]*/gi, "$1[redacted]");
}

const app = express();
const { PORT } = Appconfig;
const razorpayWebhookRuntime = readRazorpayWebhookRuntime();
const billingInvoiceRuntime = readBillingInvoiceRuntimeConfiguration();
if (process.env.BILLING_INVOICE_INTEGRATION_ENABLED === "true" && !billingInvoiceRuntime.enabled) {
  console.error("[billing-invoice] integration remains disabled; missing approved configuration:", billingInvoiceRuntime.blockers);
}
if (process.env.BILLING_MODE === "live" && !billingInvoiceRuntime.enabled) {
  throw new Error(`Live billing cannot start without invoice processing and Finance compliance readiness: ${billingInvoiceRuntime.blockers.join("; ")}`);
}
const billingInvoiceReconciliationRepository = new PostgresBillingInvoiceReconciliationRepository(pool);
const billingInvoiceWorker = billingInvoiceRuntime.enabled
  ? new BillingInvoiceReconciliationWorker(
      billingInvoiceReconciliationRepository,
      createConfiguredBillingInvoiceIssuer(pool, billingInvoiceRuntime),
      (code) => console.error("[billing-invoice-worker] reconciliation requires retry or policy review", { code }),
    )
  : undefined;
const externalUpgradeProvider = createExternalTestRazorpayUpgradeProvider(process.env) ?? createBuyerRazorpayTestUpgradeProvider(process.env);
const billingWebhookInbox = razorpayWebhookRuntime.enabled ? new PostgresBillingWebhookProcessor(pool) : undefined;
const billingWebhookWorker = razorpayWebhookRuntime.enabled
  ? new DurableBillingWebhookWorker(
      billingWebhookInbox!,
      new RazorpayBillingWebhookSynchronizer(
        razorpayWebhookRuntime.provider as RazorpayHttpProvider,
        () => readCommercialPolicy(),
        billingInvoiceRuntime.enabled,
        localTestSandbox,
        () => new Date(),
        externalUpgradeProvider
          ? (event) => new RazorpayAdapterMockUpgradeService(pool, externalUpgradeProvider, true, undefined, "RAZORPAY_TEST_MODE").handleCoreWebhookOrderEvent(event)
          : undefined,
        externalUpgradeProvider
          ? (client, event, providerState) => new RazorpayAdapterMockUpgradeService(pool, externalUpgradeProvider, true, undefined, "RAZORPAY_TEST_MODE")
              .handleHistoricalSubscriptionEvent(client, event, providerState)
          : undefined,
        async ({ event, subscription, payment }) => {
          const capturedPayment = payment?.status.toLowerCase() === "captured" && payment.subscription_id === subscription.subscriptionId
            ? payment : undefined;
          const rows = await pool.query<{
            id: string; organizationId: string; sourceSubscriptionId: string; sourceProviderSubscriptionId: string;
            targetPlanPriceId: string; targetProviderPlanId: string; effectiveAt: Date;
            replacementProviderSubscriptionId: string | null; status: string;
          }>(`
            SELECT id,"organizationId","sourceSubscriptionId","sourceProviderSubscriptionId","targetPlanPriceId","targetProviderPlanId","effectiveAt","replacementProviderSubscriptionId",status
            FROM billing_subscription_replacements
            WHERE ("replacementProviderSubscriptionId"=$1 AND status IN ('AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED'))
               OR ("sourceProviderSubscriptionId"=$1 AND status IN ('AUTHORIZED','APPLIED','CANCELED'))
            ORDER BY "createdAt" DESC LIMIT 10`, [subscription.subscriptionId]);
          const replacement = rows.rows.find((row) => row.replacementProviderSubscriptionId === subscription.subscriptionId) ??
            rows.rows.find((row) => row.sourceProviderSubscriptionId === subscription.subscriptionId &&
              ["AUTHORIZED", "APPLIED", "CANCELED"].includes(row.status) && capturedPayment && event.providerCreatedAt &&
              event.providerCreatedAt >= row.effectiveAt);
          if (!replacement) return;

          const isReplacementActivation = replacement.replacementProviderSubscriptionId === subscription.subscriptionId;
          if (isReplacementActivation) {
            const startAtMatches = subscription.startAt &&
              Math.floor(subscription.startAt.getTime() / 1000) === Math.floor(replacement.effectiveAt.getTime() / 1000);
            if (!startAtMatches || !["authenticated", "active", "completed"].includes(subscription.status.toLowerCase()) ||
                subscription.planId !== replacement.targetProviderPlanId) return;
            // An authenticated future mandate is sufficient to terminate its
            // old renewal source. Its new plan still waits for a captured,
            // exact-price first payment in the transactional webhook apply.
            await pool.query(`UPDATE billing_subscription_replacements SET status='AUTHORIZED',"updatedAt"=now()
              WHERE id=$1 AND status IN ('AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED')`, [replacement.id]);
          } else {
            if (!capturedPayment || !event.providerCreatedAt) return;
            // Persist the incident before attempting cleanup so a Razorpay
            // cancellation outage cannot hide an already verified duplicate
            // debit when the webhook reaches its retry limit.
            await pool.query(`INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
              VALUES (md5('retired-charge:'||$5),$1,'BILLING_RETIRED_SUBSCRIPTION_CHARGED','OrganizationSubscription',$2,$3::jsonb,$4)
              ON CONFLICT (id) DO NOTHING`, [replacement.organizationId, replacement.sourceSubscriptionId,
              JSON.stringify({ providerEventId: event.providerEventId, eventType: event.eventType,
                retiredSubscriptionId: subscription.subscriptionId,
                activeReplacementSubscriptionId: replacement.replacementProviderSubscriptionId,
                paymentId: capturedPayment.id, amountMinor: capturedPayment.amount, currency: capturedPayment.currency,
                refundRequired: true, retiredMandateCancellationPending: true }),
              event.providerCreatedAt, capturedPayment.id]);
          }

          const sourceId = isReplacementActivation ? replacement.sourceProviderSubscriptionId : subscription.subscriptionId;
          if (!sourceId || sourceId === subscription.subscriptionId) return;
          const operation = new RazorpaySubscriptionOperationService(
            new PostgresBillingProviderOperationStore(pool),
            razorpayWebhookRuntime.provider as RazorpayHttpProvider,
            razorpayWebhookRuntime.providerConfig.mode,
          );
          await operation.cancelSubscription({
            organizationId: replacement.organizationId,
            subscriptionId: sourceId,
            atPeriodEnd: false,
            idempotencyKey: isReplacementActivation
              ? `replacement-source-cancel:${replacement.id}`
              : `retired-charge:${replacement.id}:${capturedPayment!.id}`,
          });
          if (isReplacementActivation) {
            await pool.query(`UPDATE organization_subscriptions SET "cancelAtPeriodEnd"=true,version=version+1,"updatedAt"=now()
              WHERE id=$1 AND "organizationId"=$2 AND "razorpaySubscriptionId"=$3
                AND status IN ('ACTIVE','SCHEDULED_CANCELLATION','PAST_DUE')`,
            [replacement.sourceSubscriptionId, replacement.organizationId, replacement.sourceProviderSubscriptionId]);
          }
        },
      ),
      {
        onFailure: () => console.error("[billing-webhook-worker] Batch failed; eligible inbox rows will be retried by lease/retry policy."),
        onBatch: (totals) => console.info("[billing-webhook-worker] batch complete", totals),
      },
    )
  : undefined;

const planChangeConfig = (() => {
  try { return readRazorpayConfig(); } catch { return null; }
})();
const isPlanChangeWorkerEligible = isPlanChangeExecutionEnabled() && Boolean(planChangeConfig?.enabled) && planChangeConfig?.billingMode !== "disabled";
const planChangeReconciliationWorker = isPlanChangeWorkerEligible
  ? new PlanChangeReconciliationWorker(
      createConfiguredRazorpayProvider(planChangeConfig!),
      planChangeConfig!.keySecret,
    )
  : undefined;
const syntheticUpgradeEnabled = isSyntheticUpgradeExecutionConfigured();
const syntheticUpgradeInvoiceWorker = syntheticUpgradeEnabled
  ? createSyntheticUpgradeInvoiceWorker(pool, true)
  : undefined;
const razorpayAdapterMockEnabled = isRazorpayAdapterMockExecutionConfigured(process.env);
const razorpayAdapterMockService = razorpayAdapterMockEnabled
  ? new RazorpayAdapterMockUpgradeService(pool, createRazorpayAdapterMockProvider(process.env), true)
  : undefined;
const razorpayAdapterMockUpgradeWorker = razorpayAdapterMockService
  ? createRazorpayAdapterMockUpgradeWorker(razorpayAdapterMockService, true)
  : undefined;

if (isRuntimeSecureEnv) {
  app.set("trust proxy", 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Core middleware
// ─────────────────────────────────────────────────────────────────────────────

app.use(helmet());
app.use(cors({ origin: corsOrigin }));
app.use(
  (pinoHttp as any)({
    level: process.env.LOG_LEVEL ?? (isRuntimeSecureEnv ? "info" : "debug"),
    transport: usePrettyLogging
      ? { target: "pino-pretty", options: { colorize: true } }
      : undefined,

    serializers: {
      req: (req: any) => ({
        id: req.id,
        method: req.method,
        url: redactAccessTokenInUrl(req.url),
        ip: req.remoteAddress,
      }),
      res: (res: any) => ({
        statusCode: res.statusCode,
      }),
    },
    redact: {
      paths: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.query.access_token",
        "req.body.password",
        "req.body.oldPassword",
        "req.body.token",
        "req.body.otp",
      ],
      remove: true,
    },

    customProps: (req: any) => ({
      userId: (req as any).user?.id ?? "anonymous",
    }),

    customSuccessMessage: (req: any, res: any) =>
      `${req.method} ${redactAccessTokenInUrl(req.url)} → ${res.statusCode}`,
    customErrorMessage: (req: any, res: any) =>
      `${req.method} ${redactAccessTokenInUrl(req.url)} → ${res.statusCode} FAILED`,
  }),
);

// This route must precede express.json so its route-local raw parser sees the
// exact signed bytes. It remains absent unless an approved test-mode config is set.
if (razorpayWebhookRuntime.enabled && billingWebhookInbox) {
  await assertBillingWebhookPersistenceReady(pool);
  mountRazorpayWebhookRoute(app, razorpayWebhookRuntime, billingWebhookInbox, `${Appconfig.PREFIX.V1}/billing/webhooks/razorpay`);
  console.log("[billing] Razorpay test-mode webhook ingress enabled.");
} else {
  app.use(`${Appconfig.PREFIX.V1}/billing/webhooks/razorpay`, (_req, res) =>
    res.status(404).json({ success: false, message: "Webhook endpoint is not enabled" }),
  );
}

if (razorpayAdapterMockEnabled) {
  mountRazorpayAdapterMockWebhook(app, `${Appconfig.PREFIX.V1}/billing/webhooks/razorpay-upgrade-mock`);
  console.log("[billing] Disposable Razorpay adapter mock webhook ingress enabled.");
} else {
  app.use(`${Appconfig.PREFIX.V1}/billing/webhooks/razorpay-upgrade-mock`, (_req, res) =>
    res.status(404).json({ success: false, message: "Razorpay adapter mock webhook is disabled" }),
  );
}

app.use(express.json({
  limit: "1mb",
  verify: (req, _res, buffer) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
  },
}));

app.use(globalRateLimiter);

// ─────────────────────────────────────────────────────────────────────────────
// Health check
//
// Hits the real DB connection, not just process uptime.
// Docker HEALTHCHECK:
//   HEALTHCHECK CMD curl -f http://localhost:PORT/api/v1/health || exit 1
// ─────────────────────────────────────────────────────────────────────────────
app.use(
  "/uploads",
  authenticateFileAccess,
  createAuthenticatedUploadHandler(),
);

app.get(
  `${Appconfig.PREFIX.V1}${Appconfig.HEALTH_CHECK}`,
  async (_req, res) => {
    const db = await getDbStatus();

    if (db.status === "unhealthy") {
      console.error("[health] Database unhealthy");
      res.status(503).json({
        success: false,
        message: "Service unhealthy",
      });
      return;
    }

    if (billingWebhookWorker && !billingWebhookWorker.health().ready) {
      res.status(503).json({ success: false, message: "Service unhealthy" });
      return;
    }
    const invoiceMetrics = await billingInvoiceReconciliationRepository.metrics();
    const invoiceWorkerHealth = billingInvoiceWorker?.health() ?? { running: false, ready: false, lastBatchAt: null, totals: null };
    if (process.env.BILLING_MODE === "live" && !invoiceWorkerHealth.ready) {
      res.status(503).json({ success: false, message: "Service unhealthy" });
      return;
    }

    HttpResponse.ok(res, {
      status: "ok",
      ...(billingWebhookWorker ? { billingWebhookWorker: "ready" } : {}),
      billingInvoiceWorker: {
        status: invoiceWorkerHealth.ready ? "ready" : billingInvoiceRuntime.enabled ? "starting_or_unhealthy" : "blocked_or_disabled",
        lastBatchAt: invoiceWorkerHealth.lastBatchAt,
        totals: invoiceWorkerHealth.totals,
        backlog: invoiceMetrics,
        blockers: billingInvoiceRuntime.enabled ? [] : billingInvoiceRuntime.blockers,
      },
    }, "API & Database healthy");
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Application routes
// ─────────────────────────────────────────────────────────────────────────────

app.post(`${Appconfig.PREFIX.V1}/feedback`, (req, res) => {
  const { type = "general", rating = null, subject = "", details = "" } = req.body || {};
  if (!String(subject).trim() || !String(details).trim()) {
    res.status(400).json({ success: false, message: "Subject and feedback details are required." });
    return;
  }
  console.info("[feedback] Received user feedback", {
    type,
    rating,
    subject: String(subject).trim(),
    detailsLength: String(details).trim().length,
  });
  HttpResponse.ok(
    res,
    { received: true, submittedAt: new Date().toISOString() },
    "Thank you for your feedback! Our team will review it.",
  );
});

Object.entries(routes).forEach(([name, router]) => {
  app.use(`${Appconfig.PREFIX.V1}/${name}`, router);
  console.log(`[server] Route registered: ${Appconfig.PREFIX.V1}/${name}`);
});

// ─────────────────────────────────────────────────────────────────────────────
// Fallback + error handlers
//
// Order matters in Express:
//   1. 404 catch-all (regular middleware, 4 params ignored)
//   2. Upload cleanup (error middleware — deletes temp files before responding)
//   3. Global error handler (sends the actual error response)
// ─────────────────────────────────────────────────────────────────────────────

app.use((_req, res) => HttpResponse.notFound(res, "Route not found"));
app.use(globalErrorHandler);

// ─────────────────────────────────────────────────────────────────────────────
// Server start
// ─────────────────────────────────────────────────────────────────────────────

let realtimeServer: ReturnType<typeof initRealtimeServer> | undefined;

const listenHost = process.env.HOST?.trim();
const onServerListening = async () => {
  console.log(`[server] Listening on http://localhost:${PORT}`);
  console.log(`[server] Environment: ${env}`);
  console.log(`[server] CORS origin: ${JSON.stringify(corsOrigin)}`);
  try {
    await platformConfigRepository.ensureRow();
  } catch (err) {
    console.error("[server] Organizations bootstrap failed:", err);
  }
  void MailService.verifyConnection();
  realtimeServer = initRealtimeServer(server, corsOrigin);
  startBiddingTimerJob();
  startPriceRevisionExpiryJob();
  startClosingReminderJob();
  startBillingTrialExpiryJob();
  startScheduledPlanChangeJob();
  billingWebhookWorker?.start();
  billingInvoiceWorker?.start();
  planChangeReconciliationWorker?.start();
  syntheticUpgradeInvoiceWorker?.start();
  razorpayAdapterMockUpgradeWorker?.start();
};
const server = listenHost
  ? app.listen(Number(PORT), listenHost, onServerListening)
  : app.listen(PORT, onServerListening);
server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

// ─────────────────────────────────────────────────────────────────────────────
// Graceful shutdown
//
// docker stop sends SIGTERM, then waits 10 s before SIGKILL.
// Goal: flush DB cleanly inside that window.
//
// Shutdown order:
//   1. Guard against double-execution (SIGTERM + SIGINT can both fire)
//   2. Start 8 s emergency brake (fires before Docker's 10 s SIGKILL)
//   3. Stop cron jobs — no new background work
//   4. Close realtime + HTTP — no new requests / sockets
//   5. Disconnect DB — flush Prisma + drain pg pool
//   6. Exit cleanly
// ─────────────────────────────────────────────────────────────────────────────

let _isShuttingDown = false;

async function handleGracefulShutdown(signal: string): Promise<void> {
  // Guard: only the first signal runs the full sequence.
  if (_isShuttingDown) {
    console.warn(
      `[system] ${signal} received — shutdown already in progress, ignoring.`,
    );
    return;
  }
  _isShuttingDown = true;

  console.log(`\n[system] ${signal} received — starting shutdown...`);

  // Emergency brake: fires at 8 s, safely inside Docker's 10 s SIGKILL window.
  // .unref() prevents the timer from keeping the event loop alive after a
  // clean shutdown.
  const forceExit = setTimeout(() => {
    console.error("[system] Shutdown timed out at 8 s. Forcing exit.");
    process.exit(1);
  }, 8_000);
  forceExit.unref();

  try {
    // Step 1 — Stop background jobs before closing sockets/DB.
    const billingWorkerDrained = await billingWebhookWorker?.stop(2_500);
    if (billingWorkerDrained === false) {
      console.warn("[billing-webhook-worker] Shutdown interrupted an in-flight batch; database leases will allow safe recovery.");
    }
    await billingInvoiceWorker?.stop();
    await syntheticUpgradeInvoiceWorker?.stop();
    await razorpayAdapterMockUpgradeWorker?.stop();
    const planChangeDrained = await planChangeReconciliationWorker?.stop(2_500);
    if (planChangeDrained === false) {
      console.warn("[plan-change-worker] Shutdown interrupted an in-flight reconciliation pass; database leases will allow safe recovery.");
    }
    stopBiddingTimerJob();
    stopPriceRevisionExpiryJob();
    stopClosingReminderJob();
    stopBillingTrialExpiryJob();
    stopScheduledPlanChangeJob();
    console.log("[system] Cron jobs stopped.");

    // Step 1b — Drain in-flight ticks (bounded; force-exit still at 8s).
    await Promise.all([
      waitForBiddingTimerJobIdle(3_000),
      waitForPriceRevisionExpiryJobIdle(3_000),
      waitForClosingReminderJobIdle(3_000),
      waitForBillingTrialExpiryJobIdle(3_000),
      waitForScheduledPlanChangeJobIdle(3_000),
    ]);
    console.log("[system] Cron jobs idle.");

    // Step 2 — Close realtime (Socket.IO) then HTTP.
    await new Promise<void>((resolve) => {
      if (!realtimeServer) {
        resolve();
        return;
      }
      void realtimeServer.close(() => resolve());
    });
    console.log("[system] Realtime server closed.");

    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    console.log("[system] HTTP server closed.");

    // Step 3 — Disconnect DB. Safe now that HTTP/jobs are fully down.
    await shutdownDb();

    clearTimeout(forceExit);
    console.log("[system] Shutdown complete.");
    process.exit(0);
  } catch (err) {
    console.error("[system] Error during shutdown:", err);
    process.exit(1);
  }
}

// Single source of truth for process lifecycle signals (not in prisma.mts).
process.on("SIGTERM", () => {
  void handleGracefulShutdown("SIGTERM");
});
process.on("SIGINT", () => {
  void handleGracefulShutdown("SIGINT");
});

// ─────────────────────────────────────────────────────────────────────────────
// Unhandled error safety net
//
// Without these, Node logs the error but keeps running in an unknown state.
// In Docker, a crashed-but-running process is worse than a stopped one
// because the health check may still pass.
// ─────────────────────────────────────────────────────────────────────────────

process.on("unhandledRejection", (reason) => {
  console.error("[system] Unhandled promise rejection:", reason);
  process.exit(1);
});

process.on("uncaughtException", (err) => {
  console.error("[system] Uncaught exception:", err);
  process.exit(1);
});

export { planChangeReconciliationWorker, syntheticUpgradeInvoiceWorker, razorpayAdapterMockUpgradeWorker, server, handleGracefulShutdown };
export default app;

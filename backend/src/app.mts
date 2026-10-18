import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import Appconfig from "@/configs/main.mts";
import HttpResponse from "@/utils/response.mts";
import routes from "@/modules/main.mts";
import { globalRateLimiter } from "@/middlewares/rate-limit.middleware.mts";
import { globalErrorHandler } from "@/middlewares/error.middleware.mts";
import { getDbStatus, shutdownDb } from "@/lib/prisma.mts";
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
import {
  startSubscriptionSyncOutboxJob,
  stopSubscriptionSyncOutboxJob,
  waitForSubscriptionSyncOutboxIdle,
} from "@/jobs/subscriptionSyncOutbox.job.mts";
import { initRealtimeServer } from "@/modules/realtime/index.mts";
import { validateProductionEnv } from "@/lib/env.mts";
import { resolveCorsOrigin } from "@/lib/corsOrigin.mts";
import { initApm } from "@/lib/apm.mts";
import { authenticateFileAccess } from "@/middlewares/authMiddleware.mts";
import { createAuthenticatedUploadHandler } from "@/modules/upload/upload-access.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import MailService from "@/utils/mailer.mts";

const env = process.env.NODE_ENV ?? "development";
const isRuntimeSecureEnv = env !== "development";
const usePrettyLogging = env === "development";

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

if (isRuntimeSecureEnv) {
  app.set("trust proxy", 1);
}

// ─────────────────────────────────────────────────────────────────────────────
// Core middleware
// ─────────────────────────────────────────────────────────────────────────────

app.use(helmet());
app.use(cors({ origin: corsOrigin }));
app.use(express.json({
  limit: "1mb",
  verify: (req, _res, buffer) => {
    (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buffer);
  },
}));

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

    HttpResponse.ok(res, { status: "ok" }, "API & Database healthy");
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// Application routes
// ─────────────────────────────────────────────────────────────────────────────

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

const server = app.listen(PORT, async () => {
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
  startSubscriptionSyncOutboxJob();
});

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
    stopBiddingTimerJob();
    stopPriceRevisionExpiryJob();
    stopClosingReminderJob();
    stopSubscriptionSyncOutboxJob();
    console.log("[system] Cron jobs stopped.");

    // Step 1b — Drain in-flight ticks (bounded; force-exit still at 8s).
    await Promise.all([
      waitForBiddingTimerJobIdle(3_000),
      waitForPriceRevisionExpiryJobIdle(3_000),
      waitForClosingReminderJobIdle(3_000),
      waitForSubscriptionSyncOutboxIdle(3_000),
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

export default app;

export interface EmailOutboxWorkerConfig {
  enabled: true;
  intervalMs: number;
  batchSize: number;
  healthPort: number;
}

/** Explicit opt-in is required because sending real SMTP is an operational action. */
export function readEmailOutboxWorkerConfig(env: NodeJS.ProcessEnv = process.env): EmailOutboxWorkerConfig | { enabled: false } {
  if (env.EMAIL_OUTBOX_ENABLED !== "true") return { enabled: false };
  const localCatcherOnly = env.NODE_ENV === "test" && env.EMAIL_OUTBOX_LOCAL_CATCHER_ONLY === "true" &&
    env.SMTP_HOST === "127.0.0.1" && env.SMTP_SECURE !== "true" && !env.SMTP_USER?.trim() && !env.SMTP_PASS?.trim();
  if (env.EMAIL_OUTBOX_LOCAL_CATCHER_ONLY === "true" && !localCatcherOnly) {
    throw new Error("Local email catcher mode requires a test runtime, loopback SMTP, no TLS, and no SMTP credentials");
  }
  if (!localCatcherOnly && (env.EMAIL_OUTBOX_SMTP_ROTATED_APPROVED !== "true" || !env.EMAIL_OUTBOX_SMTP_APPROVAL_REF?.trim())) {
    throw new Error("Email outbox delivery requires an approved SMTP rotation reference");
  }
  for (const name of localCatcherOnly ? ["MAIL_FROM_ADDRESS"] : ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_FROM_ADDRESS"]) {
    if (!env[name]?.trim()) throw new Error(`Email outbox delivery requires ${name}`);
  }
  const port = Number(env.SMTP_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("Email outbox delivery requires a valid SMTP_PORT");
  const intervalMs = Number(env.EMAIL_OUTBOX_POLL_INTERVAL_MS ?? "1000");
  const batchSize = Number(env.EMAIL_OUTBOX_BATCH_SIZE ?? "20");
  const healthPort = Number(env.EMAIL_OUTBOX_HEALTH_PORT ?? "8090");
  if (!Number.isInteger(intervalMs) || intervalMs < 100 || intervalMs > 60_000) throw new Error("EMAIL_OUTBOX_POLL_INTERVAL_MS must be between 100 and 60000");
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 100) throw new Error("EMAIL_OUTBOX_BATCH_SIZE must be between 1 and 100");
  if (!Number.isInteger(healthPort) || healthPort < 1 || healthPort > 65_535) throw new Error("EMAIL_OUTBOX_HEALTH_PORT must be a valid TCP port");
  return { enabled: true, intervalMs, batchSize, healthPort };
}

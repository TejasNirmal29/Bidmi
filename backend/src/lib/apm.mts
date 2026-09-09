/**
 * Initialize Sentry when SENTRY_DSN is set. No-op when unset.
 */
export async function initApm(): Promise<void> {
  const dsn = process.env.SENTRY_DSN?.trim();
  if (!dsn) return;

  try {
    const Sentry = await import("@sentry/node");
    Sentry.init({
      dsn,
      environment: process.env.NODE_ENV ?? "development",
      tracesSampleRate: Number.parseFloat(
        process.env.SENTRY_TRACES_SAMPLE_RATE ?? "0",
      ) || 0,
    });
    console.info("[apm] Sentry initialized");
  } catch (err) {
    console.error(
      "[apm] SENTRY_DSN is set but @sentry/node failed to load:",
      err,
    );
  }
}

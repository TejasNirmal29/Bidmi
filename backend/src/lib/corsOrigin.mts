/**
 * HTTP and Socket.IO must use the same origin allowlist.
 * Production/staging: CORS_ORIGIN only (comma-separated), never reflect the request.
 * Development: common Vite ports, plus any extra origins in CORS_ORIGIN.
 */
const DEV_VITE_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
] as const;

export function parseCorsOrigins(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function resolveCorsOrigin(
  nodeEnv: string,
  corsOriginEnv: string | undefined,
): string | string[] {
  const isRuntimeSecureEnv = nodeEnv !== "development";

  if (isRuntimeSecureEnv) {
    const origins = parseCorsOrigins(corsOriginEnv);
    if (!origins.length) {
      throw new Error(
        "[server] CORS_ORIGIN must be set in production. " +
          "Refusing to start without explicit CORS configuration.",
      );
    }
    return origins.length === 1 ? origins[0]! : origins;
  }

  return [...new Set([...DEV_VITE_ORIGINS, ...parseCorsOrigins(corsOriginEnv)])];
}

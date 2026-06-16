/**
 * Validates required environment variables at startup.
 * Fails fast in production/staging when secrets or mail config are missing.
 */

const env = process.env.NODE_ENV ?? "development";
const isSecureRuntime = env === "production" || env === "staging";

export function validateProductionEnv(): void {
  if (!isSecureRuntime) return;

  const required = [
    "JWT_SECRET",
    "JWT_REFRESH_SECRET",
    "JWT_RESET_SECRET",
    "MFA_ENCRYPTION_KEY",
    "CORS_ORIGIN",
    "FRONTEND_URL",
    "DATABASE_URL",
  ] as const;

  const missing = required.filter((key) => !process.env[key]?.trim());
  if (missing.length) {
    throw new Error(
      `[env] Missing required production variables: ${missing.join(", ")}`,
    );
  }

  const jwtSecret = process.env.JWT_SECRET!;
  const refreshSecret = process.env.JWT_REFRESH_SECRET!;
  const resetSecret = process.env.JWT_RESET_SECRET!;
  const mfaKey = process.env.MFA_ENCRYPTION_KEY!;

  if (refreshSecret === jwtSecret) {
    throw new Error(
      "[env] JWT_REFRESH_SECRET must differ from JWT_SECRET in production.",
    );
  }
  if (resetSecret === jwtSecret) {
    throw new Error(
      "[env] JWT_RESET_SECRET must differ from JWT_SECRET in production.",
    );
  }
  if (mfaKey === jwtSecret) {
    throw new Error(
      "[env] MFA_ENCRYPTION_KEY must differ from JWT_SECRET in production.",
    );
  }

  const uploadBaseDir = process.env.UPLOAD_BASE_DIR?.trim();
  if (!uploadBaseDir) {
    throw new Error(
      "[env] UPLOAD_BASE_DIR must be set in production (use /data/uploads in Docker).",
    );
  }
  if (!uploadBaseDir.startsWith("/")) {
    throw new Error(
      "[env] UPLOAD_BASE_DIR must be an absolute path in production.",
    );
  }

  const smtpHost = process.env.SMTP_HOST?.trim();
  if (!smtpHost) {
    console.warn(
      "[env] SMTP_HOST is not set — password reset and invite emails will fail.",
    );
  }
}

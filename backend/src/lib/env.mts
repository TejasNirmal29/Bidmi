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
    "JWT_MFA_PENDING_SECRET",
    "MFA_ENCRYPTION_KEY",
    "CORS_ORIGIN",
    "FRONTEND_URL",
    "DATABASE_URL",
    "SMTP_HOST",
    "SMTP_USER",
    "SMTP_PASS",
    "MAIL_FROM_ADDRESS",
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
  const mfaPendingSecret = process.env.JWT_MFA_PENDING_SECRET!;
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
  if (mfaPendingSecret === jwtSecret) {
    throw new Error(
      "[env] JWT_MFA_PENDING_SECRET must differ from JWT_SECRET in production.",
    );
  }
  if (mfaPendingSecret === resetSecret) {
    throw new Error(
      "[env] JWT_MFA_PENDING_SECRET must differ from JWT_RESET_SECRET in production.",
    );
  }
  if (mfaKey === jwtSecret) {
    throw new Error(
      "[env] MFA_ENCRYPTION_KEY must differ from JWT_SECRET in production.",
    );
  }

  const secrets: Array<[string, string]> = [
    ["JWT_SECRET", jwtSecret],
    ["JWT_REFRESH_SECRET", refreshSecret],
    ["JWT_RESET_SECRET", resetSecret],
    ["JWT_MFA_PENDING_SECRET", mfaPendingSecret],
    ["MFA_ENCRYPTION_KEY", mfaKey],
  ];
  const placeholder = /change-me|changeme|placeholder|secret123|password/i;
  for (const [name, value] of secrets) {
    if (Buffer.byteLength(value, "utf8") < 32) {
      throw new Error(`[env] ${name} must be at least 32 bytes in production.`);
    }
    if (placeholder.test(value)) {
      throw new Error(`[env] ${name} looks like a placeholder. Set a real secret.`);
    }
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

  if (process.env.UPLOAD_AV_SCAN_ENABLED === "true") {
    console.info(
      "[env] UPLOAD_AV_SCAN_ENABLED=true — missing clamscan fails closed unless UPLOAD_AV_FAIL_OPEN=true",
    );
  } else {
    console.warn(
      "[env] UPLOAD_AV_SCAN_ENABLED is not true — uploaded files are not virus-scanned",
    );
  }
}

-- One-time consume token for password-reset JWTs (hashed jti).
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "passwordResetJtiHash" TEXT;

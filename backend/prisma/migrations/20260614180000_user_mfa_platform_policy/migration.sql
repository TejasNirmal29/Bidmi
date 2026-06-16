-- User MFA fields
ALTER TABLE "users"
  ADD COLUMN "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "mfaSecretEnc" TEXT,
  ADD COLUMN "mfaBackupCodesHash" JSONB,
  ADD COLUMN "mfaVerifiedAt" TIMESTAMP(3);

-- Platform MFA enforcement policy
ALTER TABLE "platform_config"
  ADD COLUMN "requireMfaBuyers" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "requireMfaVendors" BOOLEAN NOT NULL DEFAULT false;

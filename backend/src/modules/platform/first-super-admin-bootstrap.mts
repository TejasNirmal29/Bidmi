import { createHash } from "node:crypto";
import { z } from "zod";
import { Prisma, UserRole } from "@prisma/client";
import type { PrismaClient } from "@prisma/client.ts";
import PasswordService from "@/lib/brcypt.mts";
import { StrongPasswordSchema } from "@/modules/auth/dto/reset-password.dto.mts";
import { AUDIT } from "@/constants/main.mts";

const BootstrapAuthorizationSchema = z.object({
  version: z.literal(1),
  status: z.literal("APPROVED"),
  scope: z.literal("BIDMI_FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAP"),
  authorizationReference: z.string().trim().min(5).max(200),
  approvedBy: z.object({
    name: z.string().trim().min(2).max(120),
    email: z.email().trim().toLowerCase(),
    authority: z.enum(["PROJECT_OWNER", "SECURITY"]),
  }),
  approvedIdentity: z.object({ name: z.string().trim().min(2).max(120), email: z.email().trim().toLowerCase() }),
  environmentScope: z.string().trim().min(3).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/),
  database: z.object({
    host: z.literal("127.0.0.1"),
    port: z.number().int().min(10000).max(65535),
    name: z.string().regex(/^(?:bidmi_phase14_local|bidmi_phase5_ui_[a-f0-9]{8}|bidmi_test_[a-z0-9_]+)$/),
    role: z.string().regex(/^(?:bidmi_phase14|bidmi_test_[a-z0-9_]+)$/),
    systemIdentifier: z.string().regex(/^\d{8,}$/),
    instanceMarker: z.string().regex(/^phase\d+-[a-f0-9-]{16,}$/i),
  }),
  expiresAt: z.iso.datetime({ offset: true }),
}).strict();

export type FirstAdminAuthorization = z.infer<typeof BootstrapAuthorizationSchema>;
export type BootstrapDatabaseIdentity = FirstAdminAuthorization["database"];

export function parseBootstrapAuthorization(input: unknown, now = new Date()): FirstAdminAuthorization {
  const approval = BootstrapAuthorizationSchema.parse(input);
  if (Date.parse(approval.expiresAt) <= now.getTime()) throw new Error("Bootstrap authorization has expired");
  return approval;
}

export function assertIsolatedBootstrapRuntime(
  env: NodeJS.ProcessEnv,
  approval: FirstAdminAuthorization,
  identity: BootstrapDatabaseIdentity,
) {
  if (env.NODE_ENV !== "phase14-local") throw new Error("Bootstrap is permitted only in the guarded phase14-local runtime");
  if (env.BILLING_CONTROL_ENVIRONMENT !== approval.environmentScope) throw new Error("Runtime scope does not match the identity-specific authorization");
  if (env.BILLING_PROVIDER_MODE?.toLowerCase() !== "disabled") throw new Error("Billing provider must remain disabled during bootstrap");
  for (const key of [
    "BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED",
    "BILLING_RAZORPAY_TEST_APPROVED",
    "BILLING_RAZORPAY_WEBHOOK_ENABLED",
    "BILLING_ENTITLEMENT_BRIDGE_ENABLED",
    "BILLING_LIVE_MODE_APPROVED",
    "BILLING_LIVE_MODE_AUTHORIZED",
  ]) {
    if (env[key]?.toLowerCase() === "true") throw new Error(`${key} must remain disabled during bootstrap`);
  }
  if (env.PLATFORM_MFA_REQUIRED === "false") throw new Error("Platform MFA cannot be explicitly disabled during bootstrap");
  if (env.RAZORPAY_MODE?.toLowerCase() === "live") throw new Error("Razorpay Live Mode must remain disabled during bootstrap");
  const sameIdentity = (Object.keys(approval.database) as Array<keyof BootstrapDatabaseIdentity>)
    .every((key) => identity[key] === approval.database[key]);
  if (!sameIdentity) throw new Error("Connected database identity does not match the approved disposable target");
  const databaseUrl = new URL(env.DATABASE_URL ?? "");
  if (!new Set(["postgres:", "postgresql:"]).has(databaseUrl.protocol) || databaseUrl.hostname !== "127.0.0.1") {
    throw new Error("Bootstrap database URL must use numeric loopback PostgreSQL");
  }
  if (Number(databaseUrl.port) !== identity.port || decodeURIComponent(databaseUrl.pathname.slice(1)) !== identity.name || decodeURIComponent(databaseUrl.username) !== identity.role) {
    throw new Error("Bootstrap database URL does not match the verified disposable identity");
  }
}

function authorizationFingerprint(rawApproval: string): string {
  return createHash("sha256").update(rawApproval, "utf8").digest("hex");
}

/**
 * Offline first-account creation. Call only after the CLI has verified the
 * identity-specific approval and live PostgreSQL identity. The transaction
 * serializes bootstrap attempts and records the one-use authorization.
 */
export async function bootstrapFirstPlatformSuperAdmin(args: {
  database: PrismaClient;
  authorization: FirstAdminAuthorization;
  rawAuthorization: string;
  databaseIdentity: BootstrapDatabaseIdentity;
  runtimeEnv?: NodeJS.ProcessEnv;
  name: string;
  email: string;
  password: string;
  now?: Date;
}) {
  const now = args.now ?? new Date();
  const authorization = parseBootstrapAuthorization(args.authorization, now);
  if (args.name.trim() !== authorization.approvedIdentity.name || args.email.trim().toLowerCase() !== authorization.approvedIdentity.email) {
    throw new Error("Supplied operator identity does not match the approved identity");
  }
  assertIsolatedBootstrapRuntime(args.runtimeEnv ?? process.env, authorization, args.databaseIdentity);
  StrongPasswordSchema.parse(args.password);
  const passwordHash = await PasswordService.hash(args.password);
  const fingerprint = authorizationFingerprint(args.rawAuthorization);

  return args.database.$transaction(async (tx: any) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('bidmi:first-platform-super-admin-bootstrap'))::text AS lock_acquired`;

    const usedAuthorization = await tx.auditLog.findFirst({
      where: { action: AUDIT.FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAPPED },
      select: { id: true },
    });
    if (usedAuthorization) throw new Error("First-super-admin bootstrap has already been consumed");

    const existingAdmin = await tx.user.findFirst({
      where: { role: UserRole.PLATFORM_SUPER_ADMIN, isActive: true, organizationId: null },
      select: { id: true },
    });
    if (existingAdmin) throw new Error("An active Platform Super Admin already exists");

    const existingEmail = await tx.user.findFirst({ where: { email: authorization.approvedIdentity.email }, select: { id: true } });
    if (existingEmail) throw new Error("Approved email is already assigned to an account");

    const user = await tx.user.create({
      data: {
        name: authorization.approvedIdentity.name,
        email: authorization.approvedIdentity.email,
        passwordHash,
        role: UserRole.PLATFORM_SUPER_ADMIN,
        organizationId: null,
        isActive: true,
        mfaEnabled: false,
      },
      select: { id: true, name: true, email: true, role: true, isActive: true, mfaEnabled: true },
    });

    await tx.auditLog.create({
      data: {
        entityType: "User",
        entityId: user.id,
        action: AUDIT.FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAPPED,
        description: "First Platform Super Admin created through identity-bound offline bootstrap; MFA enrollment required at first sign-in",
        changePayload: {
          authorizationReference: authorization.authorizationReference,
          approvalFingerprint: fingerprint,
          approvedBy: authorization.approvedBy.email,
          environmentScope: authorization.environmentScope,
          database: authorization.database,
          mfaEnrollmentRequired: true,
        } as Prisma.InputJsonValue,
        occurredAt: now,
      },
    });
    return user;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}

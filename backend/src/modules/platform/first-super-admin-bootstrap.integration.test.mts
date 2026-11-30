import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { generateSync } from "otplib";
import type { BootstrapDatabaseIdentity } from "./first-super-admin-bootstrap.mts";

process.env.JWT_SECRET ??= randomBytes(48).toString("base64url");
process.env.JWT_REFRESH_SECRET ??= randomBytes(48).toString("base64url");
process.env.JWT_RESET_SECRET ??= randomBytes(48).toString("base64url");
process.env.JWT_MFA_PENDING_SECRET ??= randomBytes(48).toString("base64url");
process.env.MFA_ENCRYPTION_KEY ??= randomBytes(32).toString("hex");

const [{ prismaUnscoped: prisma }, { bootstrapFirstPlatformSuperAdmin, assertIsolatedBootstrapRuntime, parseBootstrapAuthorization }, { authService }, { UserRole }, { authenticateAccessToken }, { requirePlatform }] = await Promise.all([
  import("@/lib/prisma.mts"),
  import("./first-super-admin-bootstrap.mts"),
  import("@/modules/auth/service.mts"),
  import("@prisma/client"),
  import("@/lib/auth-token.mts"),
  import("@/middlewares/authMiddleware.mts"),
]);

test("first Platform Super Admin bootstrap is one-time, identity-bound, audited, and requires MFA enrollment", async (t) => {
  const databaseIdentity: BootstrapDatabaseIdentity = {
    host: "127.0.0.1",
    port: Number(process.env.BIDMI_TEST_EXPECTED_PORT),
    name: String(process.env.BIDMI_TEST_EXPECTED_DATABASE),
    role: String(process.env.BIDMI_TEST_EXPECTED_USER),
    systemIdentifier: String(process.env.BIDMI_TEST_EXPECTED_SYSTEM_ID),
    instanceMarker: String(process.env.BIDMI_TEST_INSTANCE_ID),
  };
  const authorization = {
    version: 1 as const,
    status: "APPROVED" as const,
    scope: "BIDMI_FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAP" as const,
    authorizationReference: "SYNTHETIC-TEST-ONLY-REF-001",
    approvedBy: { name: "Synthetic Security Reviewer", email: "security-fixture@example.invalid", authority: "SECURITY" as const },
    approvedIdentity: { name: "BID MI Test Administrator", email: "bootstrap-admin@example.com" },
    environmentScope: "phase14-local-synthetic-bootstrap",
    database: databaseIdentity,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const rawAuthorization = JSON.stringify(authorization);
  const runtimeEnv = {
    NODE_ENV: "phase14-local",
    DATABASE_URL: `postgresql://${databaseIdentity.role}@127.0.0.1:${databaseIdentity.port}/${databaseIdentity.name}`,
    BILLING_CONTROL_ENVIRONMENT: authorization.environmentScope,
    BILLING_PROVIDER_MODE: "disabled",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
    BILLING_RAZORPAY_TEST_APPROVED: "false",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false",
    BILLING_LIVE_MODE_APPROVED: "false",
  } as NodeJS.ProcessEnv;
  const approved = parseBootstrapAuthorization(authorization);
  const run = (overrides: Partial<Parameters<typeof bootstrapFirstPlatformSuperAdmin>[0]> = {}) => bootstrapFirstPlatformSuperAdmin({
    database: prisma,
    authorization: approved,
    rawAuthorization,
    databaseIdentity,
    runtimeEnv,
    name: authorization.approvedIdentity.name,
    email: authorization.approvedIdentity.email,
    password: "SyntheticPass9!Only",
    ...overrides,
  });

  await t.test("pending or expired authorization is rejected", async () => {
    assert.throws(() => parseBootstrapAuthorization({ ...authorization, status: "PENDING" }), /Invalid input/);
    assert.throws(() => parseBootstrapAuthorization({ ...authorization, expiresAt: new Date(Date.now() - 1_000).toISOString() }), /expired/);
  });

  await t.test("wrong database identity and unsafe runtime are rejected before writes", async () => {
    assert.throws(() => assertIsolatedBootstrapRuntime(runtimeEnv, approved, { ...databaseIdentity, systemIdentifier: "999999999999999999" }), /does not match/);
    assert.throws(() => assertIsolatedBootstrapRuntime({ ...runtimeEnv, NODE_ENV: "production" }, approved, databaseIdentity), /phase14-local/);
    assert.throws(() => assertIsolatedBootstrapRuntime({ ...runtimeEnv, BILLING_PROVIDER_MODE: "razorpay_live" }, approved, databaseIdentity), /provider must remain disabled/);
    assert.throws(() => assertIsolatedBootstrapRuntime({ ...runtimeEnv, BILLING_LIVE_MODE_APPROVED: "true" }, approved, databaseIdentity), /must remain disabled/);
  });

  await t.test("an existing active Super Admin prevents bootstrap", async () => {
    const existing = await prisma.user.create({ data: {
      name: "Synthetic Existing Admin", email: "existing-admin@example.invalid", passwordHash: "not-a-login-hash",
      role: UserRole.PLATFORM_SUPER_ADMIN, isActive: true, organizationId: null,
    } });
    try {
      await assert.rejects(run(), /active Platform Super Admin already exists/);
    } finally {
      await prisma.user.delete({ where: { id: existing.id } });
    }
  });

  await t.test("one authorized initial account succeeds under concurrent execution; replay fails", async () => {
    const concurrent = await Promise.allSettled([run(), run()]);
    assert.equal(concurrent.filter((result) => result.status === "fulfilled").length, 1);
    assert.equal(concurrent.filter((result) => result.status === "rejected").length, 1);
    const admin = await prisma.user.findFirst({ where: { email: authorization.approvedIdentity.email, role: UserRole.PLATFORM_SUPER_ADMIN, organizationId: null } });
    assert.equal(admin?.role, UserRole.PLATFORM_SUPER_ADMIN);
    assert.equal(admin?.isActive, true);
    assert.equal(admin?.mfaEnabled, false);
    assert.equal(admin?.organizationId, null);
    const audit = await prisma.auditLog.findFirst({ where: { action: "Security.FirstPlatformSuperAdminBootstrapped", entityId: admin!.id } });
    assert.equal(audit?.performedByUserId, null);
    assert.equal((audit?.changePayload as any)?.authorizationReference, authorization.authorizationReference);
    assert.match(String((audit?.changePayload as any)?.approvalFingerprint), /^[a-f0-9]{64}$/);
    await assert.rejects(run(), /already been consumed/);
  });

  await t.test("normal Platform login requires MFA setup; invalid MFA is rejected and valid enrollment authorizes the account", async (subT) => {
    subT.mock.timers.enable({ apis: ["Date"], now: 1_700_000_015_000 });
    try {
    const setupLogin = await authService.platformLogin({ email: authorization.approvedIdentity.email, password: "SyntheticPass9!Only" }, {});
    assert.equal((setupLogin as any).mfaSetupRequired, true);
    const setup = await authService.initMfaSetup({ mfaToken: (setupLogin as any).mfaToken, actorType: "PLATFORM" });
    await assert.rejects(authService.confirmMfaSetup({ mfaToken: (setupLogin as any).mfaToken, code: "xxxxxx" }, {}, { actorType: "PLATFORM" }), /Invalid verification code/);
    const enrollment = await authService.confirmMfaSetup({ mfaToken: (setupLogin as any).mfaToken, code: generateSync({ secret: setup.manualSecret }) }, {}, { actorType: "PLATFORM" });
    assert.equal((enrollment as any).mfaEnabled, true);
    const mfaLogin = await authService.platformLogin({ email: authorization.approvedIdentity.email, password: "SyntheticPass9!Only" }, {});
    assert.equal((mfaLogin as any).mfaRequired, true);
    await assert.rejects(authService.verifyMfaLogin({ mfaToken: (mfaLogin as any).mfaToken, code: "xxxxxx" }, {}), /Invalid verification code/);
    const verified = await authService.verifyMfaLogin({ mfaToken: (mfaLogin as any).mfaToken, code: generateSync({ secret: setup.manualSecret }) }, {});
    assert.ok(verified.tokens.accessToken);
    const authorizedPayload = await authenticateAccessToken(verified.tokens.accessToken);
    const platformReq = { user: authorizedPayload } as any;
    const platformRes = { code: 200, payload: null as unknown, status(code: number) { this.code = code; return this; }, json(payload: unknown) { this.payload = payload; return this; } };
    let platformNext = false;
    requirePlatform(platformReq, platformRes as any, () => { platformNext = true; });
    assert.equal(platformNext, true);
    const buyerRes = { ...platformRes, code: 200, payload: null as unknown };
    let buyerNext = false;
    requirePlatform({ user: { ...authorizedPayload, role: "BUYER" } } as any, buyerRes as any, () => { buyerNext = true; });
    assert.equal(buyerNext, false);
    assert.equal(buyerRes.code, 403);
    const finalState = await prisma.user.findFirst({ where: { email: authorization.approvedIdentity.email, role: UserRole.PLATFORM_SUPER_ADMIN, organizationId: null }, select: { mfaEnabled: true, role: true, organizationId: true } });
    assert.deepEqual(finalState, { mfaEnabled: true, role: UserRole.PLATFORM_SUPER_ADMIN, organizationId: null });
    } finally {
      subT.mock.timers.reset();
    }
  });
});

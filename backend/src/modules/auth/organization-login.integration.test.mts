import assert from "node:assert/strict";
import test from "node:test";
import { randomBytes, randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import PasswordService from "@/lib/brcypt.mts";

test("email login selects authorized organizations and keeps MFA bound to the selected account", async () => {
  assert.equal(process.env.BIDMI_TEST_TARGET_KIND, "DISPOSABLE_POSTGRES_CLUSTER");
  process.env.JWT_SECRET ??= randomBytes(48).toString("base64url");
  const { default: JWTService } = await import("@/lib/jwt.mts");
  const { authService } = await import("./service.mts");
  const plan = await prisma.plan.findUniqueOrThrow({ where: { code: "BASIC" } });
  const email = `login-${randomUUID()}@example.invalid`;
  const password = "StrongLoginPass9!";
  const hash = await PasswordService.hash(password);
  const otherHash = await PasswordService.hash("OtherLoginPass9!");
  const accounts: Array<{ organization: { id: string }; user: { id: string } }> = [];
  for (const [name, status, deleted, passwordHash, mfaEnabled] of [
    ["First", "ACTIVE", false, hash, false],
    ["Second", "ACTIVE", false, hash, true],
    ["Other password", "ACTIVE", false, otherHash, false],
    ["Suspended", "SUSPENDED", false, hash, false],
    ["Deleted", "ACTIVE", true, hash, false],
  ] as const) {
    const organization = await prisma.organization.create({ data: {
      name, planId: plan.id, status, deletedAt: deleted ? new Date() : null, billingEnforced: false,
    } });
    const user = await prisma.user.create({ data: {
      email, name: "Test Buyer", passwordHash, role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN",
      organizationId: organization.id, mfaEnabled,
    } });
    accounts.push({ organization, user });
  }
  const result = await authService.buyerLogin({ email, password }, {});
  assert.ok("organizationSelectionRequired" in result && result.organizationSelectionRequired);
  assert.deepEqual(new Set(result.organizations.map((org) => org.id)), new Set(accounts.slice(0, 2).map((a) => a.organization.id)));
  await assert.rejects(() => authService.buyerLogin({ email, password, organizationId: accounts[2]!.organization.id }, {}));
  await assert.rejects(() => authService.buyerLogin({ email, password, organizationId: accounts[3]!.organization.id }, {}));
  await assert.rejects(() => authService.buyerLogin({ email, password, organizationId: accounts[4]!.organization.id }, {}));
  await assert.rejects(() => authService.buyerLogin({ email, password: "wrong" }, {}));
  const selected = await authService.buyerLogin({ email, password, organizationId: accounts[1]!.organization.id }, {});
  assert.ok("mfaRequired" in selected && selected.mfaRequired);
  assert.equal(JWTService.verifyMfaPendingToken(selected.mfaToken).sub, accounts[1]!.user.id);
  assert.equal("tokens" in selected, false);
  const first = await authService.buyerLogin({ email, password, organizationId: accounts[0]!.organization.id }, {});
  assert.ok("tokens" in first);
  assert.ok(first.tokens);
  assert.equal(JWTService.verifyAccessToken(first.tokens.accessToken).organizationId, accounts[0]!.organization.id);
});

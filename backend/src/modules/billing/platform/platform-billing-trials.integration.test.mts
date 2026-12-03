import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { platformBillingController } from "./platform-billing.controller.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";

function responseCapture() {
  const result: { status?: number; body?: unknown } = {};
  return { result, res: { status(code: number) { result.status = code; return this; }, json(body: unknown) { result.body = body; return this; } } };
}

test("Platform trial inventory matches recovery guards and recovery is transactional, audited, and idempotent", async () => {
  const names = ["BILLING_COMMERCIAL_POLICY_JSON", "BILLING_TRIAL_CATALOG_ENABLED", "BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED"] as const;
  const old = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  const policy = structuredClone(APPROVED_TEST_COMMERCIAL_POLICY);
  policy.trial = { approved: true, decisionRef: "SYNTHETIC-TRIAL-APPROVAL", policyVersion: "basic-free-trial-test-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" };
  policy.entitlementActivation = { approved: true, decisionRef: "SYNTHETIC-ENTITLEMENT-APPROVAL", enabled: true };
  policy.trialCatalog = { approved: true, decisionRef: "SYNTHETIC-CATALOG-APPROVAL", enabled: true, code: "SYNTHETIC_ADMIN_BASIC_TRIAL", version: 1, planCode: "BASIC", decoupledFromPaidPricing: true, decouplingDecisionRef: "SYNTHETIC-DECOUPLING-APPROVAL" };
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policy);
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "true";
  process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = "true";
  const suffix = randomUUID().replaceAll("-", "").slice(0, 16);
  let actorId: string | undefined;
  try {
    const basic = await prisma.plan.findUniqueOrThrow({ where: { code: "BASIC" } });
    const onboarding = await prisma.plan.findUniqueOrThrow({ where: { code: "ONBOARDING_PENDING" } });
    const organization = await prisma.organization.create({ data: { name: "Synthetic Admin Recovery", slug: `trial-recover-${suffix}`, planId: onboarding.id, billingEnforced: true, billingEmail: `trial-${suffix}@example.invalid` } });
    await prisma.billingCustomer.create({ data: { organizationId: organization.id, contactEmail: `trial-${suffix}@example.invalid` } });
    await prisma.customerRegistration.create({ data: { email: `trial-${suffix}@example.invalid`, name: "Synthetic Owner", passwordHash: "synthetic-hash", organizationName: organization.name, organizationSlug: organization.slug, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 86_400_000), verifiedAt: new Date(), consumedAt: new Date() } });
    const actor = await prisma.user.create({ data: { email: `admin-${suffix}@example.invalid`, name: "Synthetic Platform Admin", passwordHash: "synthetic-hash", role: "PLATFORM_SUPER_ADMIN", organizationId: null } });
    actorId = actor.id;
    await prisma.trialCatalogEntry.create({ data: { code: policy.trialCatalog.code!, version: 1, planId: basic.id, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND", policyVersion: policy.trial.policyVersion!, trialDecisionRef: policy.trial.decisionRef!, entitlementDecisionRef: policy.entitlementActivation.decisionRef!, catalogDecisionRef: policy.trialCatalog.decisionRef!, decouplingDecisionRef: policy.trialCatalog.decouplingDecisionRef!, effectiveFrom: new Date(Date.now() - 60_000), enabled: true } });

    const before = responseCapture();
    await platformBillingController.trials({ parsedQuery: { limit: 20, offset: 0 } } as never, before.res as never);
    const beforeData = (before.result.body as any).data;
    const item = beforeData.items.find((row: any) => row.organizationId === organization.id);
    assert.equal(item.trialManagementStatus, "ELIGIBLE_MISSING_TRIAL");
    assert.equal(item.recoveryEligible, true);

    const callRecovery = async () => {
      const captured = responseCapture();
      await platformBillingController.recoverTrial({ parsedParams: { organizationId: organization.id }, body: { reason: "Verified signup was missed by the activation worker" }, user: { sub: actor.id } } as never, captured.res as never);
      return (captured.result.body as any).data;
    };
    const recovered = await callRecovery();
    assert.equal(recovered.status, "TRIALING");
    assert.equal(recovered.replayed, false);
    const replayed = await callRecovery();
    assert.equal(replayed.replayed, true);
    const saved = await prisma.organizationSubscription.findFirstOrThrow({ where: { organizationId: organization.id } });
    assert.equal(saved.trialEndsAt!.getTime(), recovered.trialEndsAt.getTime());
    assert.equal(await prisma.paymentTransaction.count({ where: { organizationId: organization.id } }), 0);
    assert.equal(await prisma.billingAuditLog.count({ where: { organizationId: organization.id, action: "PLATFORM_ADMIN_TRIAL_RECOVERY" } }), 1);
    const after = responseCapture();
    await platformBillingController.trials({ parsedQuery: { limit: 20, offset: 0 } } as never, after.res as never);
    assert.equal((after.result.body as any).data.items.find((row: any) => row.organizationId === organization.id).trialManagementStatus, "ACTIVE");
  } finally {
    if (actorId) await prisma.user.deleteMany({ where: { id: actorId } });
    for (const name of names) { if (old[name] === undefined) delete process.env[name]; else process.env[name] = old[name]; }
  }
});

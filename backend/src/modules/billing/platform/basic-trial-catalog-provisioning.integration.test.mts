import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../");
const provisioningScript = path.join(backendDirectory, "scripts/provision-basic-trial-catalog.mjs");

function executionStderr(error: unknown): string {
  if (!error || typeof error !== "object" || !("stderr" in error)) return String(error);
  const stderr = (error as { stderr?: unknown }).stderr;
  return Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
}

test("approved Basic trial catalog provisioning is scoped, safe for populated databases, and idempotent", async () => {
  const databaseUrl = new URL(process.env.DATABASE_URL!);
  const databaseName = decodeURIComponent(databaseUrl.pathname.slice(1));
  const databaseRole = decodeURIComponent(databaseUrl.username);
  const basic = await prisma.plan.findUniqueOrThrow({ where: { code: "BASIC" } });
  const slug = `catalog-provision-${randomUUID().replaceAll("-", "").slice(0, 16)}`;
  const organization = await prisma.organization.create({ data: { name: "Provisioning preservation fixture", slug, planId: basic.id } });
  const activeEntries = await prisma.trialCatalogEntry.findMany({
    where: { planId: basic.id, enabled: true, effectiveFrom: { lte: new Date() }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: new Date() } }] },
  });
  const active = activeEntries[0];
  const policy = {
    trial: { approved: true, decisionRef: active?.trialDecisionRef ?? "SYNTHETIC-TRIAL-APPROVAL", policyVersion: active?.policyVersion ?? "basic-free-trial-test-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" },
    entitlementActivation: { approved: true, decisionRef: active?.entitlementDecisionRef ?? "SYNTHETIC-ENTITLEMENT-APPROVAL", enabled: true },
    trialCatalog: { approved: true, decisionRef: active?.catalogDecisionRef ?? "SYNTHETIC-CATALOG-APPROVAL", enabled: true, code: active?.code ?? "SYNTHETIC_BASIC_FREE_TRIAL", version: active?.version ?? 1, planCode: "BASIC", decoupledFromPaidPricing: true, decouplingDecisionRef: active?.decouplingDecisionRef ?? "SYNTHETIC-DECOUPLING-APPROVAL" },
  };
  const env = {
    ...process.env,
    NODE_ENV: "production",
    BILLING_MODE: "disabled",
    BILLING_TRIAL_CATALOG_ENABLED: "true",
    BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED: "true",
    BILLING_TRIAL_CATALOG_PROVISIONING_CONFIRM: "PROVISION_APPROVED_BASIC_TRIAL",
    BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE: databaseName,
    BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE_ROLE: databaseRole,
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(policy),
  };
  try {
    let first: string | undefined;
    let firstRefusal: unknown;
    try { first = execFileSync(process.execPath, ["--import", "tsx", provisioningScript], { cwd: backendDirectory, env, encoding: "utf8" }); }
    catch (error) { firstRefusal = error; }
    if (activeEntries.length > 1) {
      assert.ok(firstRefusal, "multiple competing active catalog entries must block provisioning");
      assert.match(executionStderr(firstRefusal), /different active BASIC trial catalog/);
    } else {
      assert.ok(first, "a fresh or already-matching database should provision or confirm the catalog");
      assert.match(first!, active ? /already matches; no changes made/ : /Approved Basic trial catalog provisioned/);
      const second = execFileSync(process.execPath, ["--import", "tsx", provisioningScript], { cwd: backendDirectory, env, encoding: "utf8" });
      assert.match(second, /already matches; no changes made/);
    }
    const rows = await prisma.trialCatalogEntry.findMany({ where: { code: policy.trialCatalog.code } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.planId, basic.id);
    assert.equal(rows[0]!.durationDays, 30);
    assert.equal(rows[0]!.perOrganizationLimit, 1);
    assert.equal(rows[0]!.paymentMethodRequired, false);
    assert.equal(rows[0]!.postExpiryBehavior, "SUSPEND");
    assert.ok(await prisma.organization.findUnique({ where: { id: organization.id } }), "existing organization data is preserved");

    const conflictingPolicy = structuredClone(policy);
    conflictingPolicy.trialCatalog.code = `${policy.trialCatalog.code}_CONFLICT`;
    conflictingPolicy.trialCatalog.version += 1;
    let refusal: unknown;
    try {
      execFileSync(process.execPath, ["--import", "tsx", provisioningScript], {
        cwd: backendDirectory, env: { ...env, BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(conflictingPolicy) }, encoding: "utf8",
      });
    } catch (error) { refusal = error; }
    assert.ok(refusal instanceof Error, "competing active Basic trial policy is refused");
    assert.match(executionStderr(refusal), /different active BASIC trial catalog/);
    assert.equal((await prisma.trialCatalogEntry.findMany({ where: { planId: basic.id, enabled: true } })).length, activeEntries.length || 1, "refused conflict does not add or alter a catalog row");
  } finally {
    await prisma.organization.delete({ where: { id: organization.id } });
  }
});

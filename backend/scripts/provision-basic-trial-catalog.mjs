import { PrismaClient } from "../prisma/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const confirmation = "PROVISION_APPROVED_BASIC_TRIAL";
const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required`);
  return value;
};

function approvedTrialPolicy() {
  let policy;
  try { policy = JSON.parse(required("BILLING_COMMERCIAL_POLICY_JSON")); }
  catch { throw new Error("BILLING_COMMERCIAL_POLICY_JSON must be valid JSON"); }
  const trial = policy.trial;
  const entitlement = policy.entitlementActivation;
  const catalog = policy.trialCatalog;
  if (!(trial?.approved === true && trial.decisionRef?.trim() && trial.policyVersion?.trim() && trial.enabled === true &&
    trial.durationDays === 30 && trial.perOrganizationLimit === 1 && trial.paymentMethodRequired === false && trial.postExpiryBehavior === "SUSPEND" &&
    entitlement?.approved === true && entitlement.decisionRef?.trim() && entitlement.enabled === true &&
    catalog?.approved === true && catalog.decisionRef?.trim() && catalog.enabled === true && catalog.code?.trim() &&
    Number.isSafeInteger(catalog.version) && catalog.version > 0 && catalog.planCode === "BASIC" &&
    catalog.decoupledFromPaidPricing === true && catalog.decouplingDecisionRef?.trim())) {
    throw new Error("Commercial policy does not contain complete approvals for the 30-day non-chargeable Basic trial");
  }
  return { trial, entitlement, catalog };
}

const main = async () => {
  if (process.env.NODE_ENV !== "production") throw new Error("This command is production-only; use isolated fixtures for tests");
  if (process.env.BILLING_MODE !== "disabled") throw new Error("Provisioning requires BILLING_MODE=disabled");
  if (process.env.BILLING_TRIAL_CATALOG_ENABLED !== "true" || process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED !== "true") {
    throw new Error("Both explicit Basic trial runtime switches must be enabled");
  }
  if (process.env.BILLING_TRIAL_CATALOG_PROVISIONING_CONFIRM !== confirmation) {
    throw new Error(`Set BILLING_TRIAL_CATALOG_PROVISIONING_CONFIRM=${confirmation} for this explicit provisioning operation`);
  }
  const expectedDatabase = required("BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE");
  const expectedRole = required("BILLING_TRIAL_PROVISIONING_EXPECTED_DATABASE_ROLE");
  const { trial, entitlement, catalog } = approvedTrialPolicy();
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: required("DATABASE_URL") }) });
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const lock = await tx.$queryRaw`SELECT pg_try_advisory_xact_lock(hashtext('BIDMI_BASIC_TRIAL_CATALOG_PROVISION')) AS acquired`;
      if (lock[0]?.acquired !== true) throw new Error("Another Basic trial catalog provisioning operation is already running");
      const identity = await tx.$queryRaw`SELECT current_database() AS database, current_user AS role`;
      if (identity[0]?.database !== expectedDatabase || identity[0]?.role !== expectedRole) {
        throw new Error("Connected database identity does not match the explicit provisioning target");
      }
      const basic = await tx.plan.findFirst({
        where: { code: "BASIC", isActive: true, isInternal: false, publicationStatus: "PUBLIC", trialDurationDays: 30 },
        select: { id: true },
      });
      if (!basic) throw new Error("Published 30-day BASIC plan is not present; no catalog row was changed");

      const now = new Date();
      const activeEntries = await tx.trialCatalogEntry.findMany({
        where: { planId: basic.id, enabled: true, effectiveFrom: { lte: now }, OR: [{ effectiveUntil: null }, { effectiveUntil: { gt: now } }] },
        select: { code: true, version: true },
      });
      if (activeEntries.some((entry) => entry.code !== catalog.code || entry.version !== catalog.version)) {
        throw new Error("A different active BASIC trial catalog already exists; an authorized policy decision is required before adding another");
      }
      const existing = await tx.trialCatalogEntry.findUnique({ where: { code_version: { code: catalog.code, version: catalog.version } } });
      if (existing) {
        const identical = existing.planId === basic.id && existing.durationDays === 30 && existing.perOrganizationLimit === 1 &&
          existing.paymentMethodRequired === false && existing.postExpiryBehavior === "SUSPEND" && existing.enabled === true &&
          existing.policyVersion === trial.policyVersion && existing.trialDecisionRef === trial.decisionRef &&
          existing.entitlementDecisionRef === entitlement.decisionRef && existing.catalogDecisionRef === catalog.decisionRef &&
          existing.decouplingDecisionRef === catalog.decouplingDecisionRef;
        if (!identical) throw new Error("An existing trial catalog version conflicts with the approved policy; refusing to overwrite it");
        return "already-current";
      }

      await tx.trialCatalogEntry.create({ data: {
        code: catalog.code,
        version: catalog.version,
        planId: basic.id,
        durationDays: 30,
        perOrganizationLimit: 1,
        paymentMethodRequired: false,
        postExpiryBehavior: "SUSPEND",
        policyVersion: trial.policyVersion,
        trialDecisionRef: trial.decisionRef,
        entitlementDecisionRef: entitlement.decisionRef,
        catalogDecisionRef: catalog.decisionRef,
        decouplingDecisionRef: catalog.decouplingDecisionRef,
        effectiveFrom: now,
        effectiveUntil: null,
        enabled: true,
      } });
      return "provisioned";
    }, { isolationLevel: "Serializable" });
    console.info(outcome === "already-current" ? "Approved Basic trial catalog already matches; no changes made." : "Approved Basic trial catalog provisioned.");
  } finally {
    await prisma.$disconnect();
  }
};

main().catch((error) => {
  console.error("Basic trial catalog provisioning refused:", error instanceof Error ? error.message : "unknown error");
  process.exitCode = 1;
});

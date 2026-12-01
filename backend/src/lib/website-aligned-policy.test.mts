import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getKolkataMonthWindow, resolveEffectivePolicy, type OrgWithPlan } from "./planLimits.mts";

function makeOrg(planCode: string, overrides: Partial<OrgWithPlan> = {}): OrgWithPlan {
  return {
    id: "org-1",
    name: "Test Org",
    slug: "test-org",
    status: "ACTIVE",
    isIravyaVendorTenant: false,
    billingEnforced: true,
    planId: "plan-1",
    storageUsedBytes: 0n,
    entitlementPolicyVersion: "WEBSITE_ALIGNED_V2",
    customMaxEmployees: null,
    customEmployeesUnlimited: false,
    customMaxSuperAdmins: null,
    customSuperAdminsUnlimited: false,
    customStorageMb: null,
    customStorageUnlimited: false,
    plan: {
      id: "plan-1",
      code: planCode,
      name: planCode,
      description: null,
      supportTier: "24h",
      sortOrder: 0,
      maxVendors: null,
      maxSuperAdmins: planCode === "ENTERPRISE" ? null : 1,
      maxEmployees: planCode === "ENTERPRISE" ? null : 2,
      monthlyBidLimit: planCode === "ENTERPRISE" ? null : 250,
      storageMb: null,
      policyVersion: "WEBSITE_ALIGNED_V2",
      featureVendorPortal: true,
      featureRfq: true,
      featureBidSubmission: true,
      featureNegotiations: false,
      featureBudget: false,
      featurePurchaseOrders: false,
      featureApprovalWorkflow: false,
      featureAdvancedAnalytics: false,
      featureEmailNotifications: true,
      featureReminders: false,
      featureAuditLogs: false,
      featureRbac: true,
      featureMfa: true,
      featureWhiteLabel: false,
      isActive: true,
      isInternal: false,
      publicationStatus: "PUBLISHED",
      isDefault: false,
      trialDurationDays: null,
      salesAssisted: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    ...overrides,
  } as unknown as OrgWithPlan;
}

describe("Website-Aligned Subscription Policy (WEBSITE_ALIGNED_V2)", () => {
  it("enforces Basic limits (2 employees, 1 admin, 250 RFQs/mo, unlimited vendors, 24h) and enables all common features", () => {
    const eff = resolveEffectivePolicy(makeOrg("BASIC"));
    assert.equal(eff.policyVersion, "WEBSITE_ALIGNED_V2");
    assert.equal(eff.limits.maxEmployees, 2);
    assert.equal(eff.limits.maxSuperAdmins, 1);
    assert.equal(eff.limits.monthlyBidLimit, 250);
    assert.equal(eff.limits.maxVendors, null);
    assert.equal(eff.supportTier, "24h");
    assert.equal(eff.features.negotiations, true);
    assert.equal(eff.features.budget, true);
    assert.equal(eff.features.purchaseOrders, true);
    assert.equal(eff.features.approvalWorkflow, true);
    assert.equal(eff.features.advancedAnalytics, true);
    assert.equal(eff.features.reminders, true);
    assert.equal(eff.features.auditLogs, true);
    assert.equal(eff.features.whiteLabel, false);
  });

  it("enforces Business limits (5 employees, 2 admins, 500 RFQs/mo, unlimited vendors, 24h)", () => {
    const eff = resolveEffectivePolicy(makeOrg("BUSINESS"));
    assert.equal(eff.limits.maxEmployees, 5);
    assert.equal(eff.limits.maxSuperAdmins, 2);
    assert.equal(eff.limits.monthlyBidLimit, 500);
    assert.equal(eff.limits.maxVendors, null);
    assert.equal(eff.supportTier, "24h");
    assert.equal(eff.features.purchaseOrders, true);
  });

  it("requires explicit Enterprise configuration (never silently unlimited) and supports finite or unlimited overrides", () => {
    const unconfigured = resolveEffectivePolicy(makeOrg("ENTERPRISE"));
    assert.equal(unconfigured.limits.maxEmployees, 0);
    assert.equal(unconfigured.limits.maxSuperAdmins, 0);
    assert.equal(unconfigured.limits.monthlyBidLimit, null);
    assert.equal(unconfigured.supportTier, "2h");

    const finite = resolveEffectivePolicy(makeOrg("ENTERPRISE", { customMaxEmployees: 25, customMaxSuperAdmins: 5, customStorageMb: 102400 }));
    assert.equal(finite.limits.maxEmployees, 25);
    assert.equal(finite.limits.maxSuperAdmins, 5);
    assert.equal(finite.limits.storageMb, 102400);

    const unlimited = resolveEffectivePolicy(makeOrg("ENTERPRISE", { customEmployeesUnlimited: true, customSuperAdminsUnlimited: true, customStorageUnlimited: true }));
    assert.equal(unlimited.limits.maxEmployees, null);
    assert.equal(unlimited.limits.maxSuperAdmins, null);
    assert.equal(unlimited.limits.storageMb, null);
  });

  it("preserves LEGACY_V1 grandfathered limits for existing organizations", () => {
    const legacyBasic = resolveEffectivePolicy(makeOrg("BASIC", { entitlementPolicyVersion: "LEGACY_V1" }));
    assert.equal(legacyBasic.policyVersion, "LEGACY_V1");
    assert.equal(legacyBasic.limits.maxEmployees, 3);
    assert.equal(legacyBasic.limits.maxVendors, 25);
    assert.equal(legacyBasic.limits.monthlyBidLimit, null);

    const legacyBiz = resolveEffectivePolicy(makeOrg("BUSINESS", { entitlementPolicyVersion: "LEGACY_V1" }));
    assert.equal(legacyBiz.limits.maxEmployees, 10);
    assert.equal(legacyBiz.limits.maxVendors, 1000);
    assert.equal(legacyBiz.limits.storageMb, 51200);
    assert.equal(legacyBiz.supportTier, "48h");
  });

  it("computes Asia/Kolkata calendar-month boundaries accurately", () => {
    // 2026-11-30T18:30:00.000Z is 2026-12-01T00:00:00.000+05:30 (start of Dec 2026 IST)
    const win = getKolkataMonthWindow(new Date("2026-11-30T18:30:00.000Z"));
    assert.equal(win.usageWindowKey, "2026-12");
    assert.equal(win.windowStart.toISOString(), "2026-11-30T18:30:00.000Z");
    assert.equal(win.windowEnd.toISOString(), "2026-12-31T18:30:00.000Z");
  });
});

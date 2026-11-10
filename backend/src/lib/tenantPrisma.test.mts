import test from "node:test";
import assert from "node:assert/strict";
import {
  TENANT_MODELS,
  flattenUniqueWhereForFindFirst,
  forceOrgIntoUniqueWhere,
} from "@/lib/tenantPrisma.mts";
import { mfaEnforcedForActor } from "@/modules/auth/mfa-policy.mts";
import { resolveStoredTimerExpiresAt } from "@/modules/shared/lib/bidding-timer.mts";

test("TENANT_MODELS covers every Prisma model that stores organizationId", () => {
  const expected = [
    "User",
    "Vendor",
    "Rfq",
    "Quotation",
    "Negotiation",
    "PurchaseOrder",
    "AuditLog",
    "Notification",
    "DepartmentBudget",
    "EntityCounter",
    "BudgetTransaction",
    "BillingCustomer",
    "OrganizationSubscription",
    "PaymentTransaction",
    "BillingInvoice",
    "BillingAuditLog",
  ];
  assert.deepEqual([...TENANT_MODELS].sort(), [...expected].sort());
});

test("flattenUniqueWhereForFindFirst expands EntityCounter compound id", () => {
  assert.deepEqual(
    flattenUniqueWhereForFindFirst({
      organizationId_entityType_year: {
        organizationId: "org-a",
        entityType: "VEN",
        year: 2026,
      },
    }),
    { organizationId: "org-a", entityType: "VEN", year: 2026 },
  );
});

test("forceOrgIntoUniqueWhere rewrites nested organizationId on compound keys", () => {
  assert.deepEqual(
    forceOrgIntoUniqueWhere(
      {
        organizationId_entityType_year: {
          organizationId: "attacker-org",
          entityType: "VEN",
          year: 2026,
        },
      },
      "org-a",
    ),
    {
      organizationId_entityType_year: {
        organizationId: "org-a",
        entityType: "VEN",
        year: 2026,
      },
    },
  );
});

test("platform MFA is always enforced", () => {
  const policy = { requireMfaBuyers: false, requireMfaVendors: false };
  const previousRuntime = process.env.NODE_ENV;
  const previousOverride = process.env.PLATFORM_MFA_REQUIRED;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.PLATFORM_MFA_REQUIRED;
    assert.equal(mfaEnforcedForActor("PLATFORM", policy), true);
    assert.equal(mfaEnforcedForActor("BUYER", policy), false);
    assert.equal(mfaEnforcedForActor("VENDOR", policy), false);
    assert.equal(
      mfaEnforcedForActor("BUYER", { ...policy, requireMfaBuyers: true }),
      true,
    );

    process.env.NODE_ENV = "development";
    assert.equal(mfaEnforcedForActor("PLATFORM", policy), false);
    process.env.PLATFORM_MFA_REQUIRED = "true";
    assert.equal(mfaEnforcedForActor("PLATFORM", policy), true);
    delete process.env.PLATFORM_MFA_REQUIRED;
    delete process.env.NODE_ENV;
    assert.equal(mfaEnforcedForActor("PLATFORM", policy), true);
    process.env.NODE_ENV = "test";
    assert.equal(mfaEnforcedForActor("PLATFORM", policy), true);
  } finally {
    if (previousRuntime === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousRuntime;
    if (previousOverride === undefined) delete process.env.PLATFORM_MFA_REQUIRED;
    else process.env.PLATFORM_MFA_REQUIRED = previousOverride;
  }
});

test("stored timer expiry uses the earlier of duration end and RFQ deadline", () => {
  const startedAt = new Date("2026-09-01T00:00:00.000Z");
  const durationEnd = resolveStoredTimerExpiresAt({
    startedAt,
    durationValue: 2,
    durationUnit: "DAYS",
  });
  assert.equal(durationEnd.toISOString(), "2026-09-03T00:00:00.000Z");

  const earlierDeadline = resolveStoredTimerExpiresAt({
    startedAt,
    durationValue: 2,
    durationUnit: "DAYS",
    submissionDeadline: new Date("2026-09-01T12:00:00.000Z"),
  });
  assert.equal(earlierDeadline.toISOString(), "2026-09-01T12:00:00.000Z");
});

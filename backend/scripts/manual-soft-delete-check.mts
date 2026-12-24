/**
 * Soft-delete QA snapshot for one org.
 *
 * Fixed targets after soft-delete of the seeded default organization (from pre-run baseline):
 *   sessionsByRole.BUYER = 0
 *   sessionsByRole.VENDOR = 0
 *   platformSaSessionsGlobal = 3   (must NOT drop — SA is null-org)
 *   entityCounters RFQ lastValue = 19 (unchanged)
 *
 * Mid-session API after soft-delete MUST be 401. 404 = FAIL.
 *
 * Usage:
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-soft-delete-check.mts <organization-id>
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.development" });

import { prismaUnscoped as prisma } from "../src/lib/prisma.mts";

/** Locked before soft-delete run — do not eyeball. */
const EXPECT_AFTER_SOFT_DELETE_DEFAULT = {
  sessionsByRole: { BUYER: 0, VENDOR: 0 },
  platformSaSessionsGlobal: 3,
  entityCounterRfqLastValue: 19,
  status: "SUSPENDED",
} as const;
const DEFAULT_ORG_ID = "01900000-0000-7000-8000-000000000010";

const key = process.argv[2];
if (!key) {
  console.error("Usage: tsx scripts/manual-soft-delete-check.mts <organization-id>");
  process.exit(1);
}

const org = await prisma.organization.findFirst({
  where: { id: key },
  select: {
    id: true,
    name: true,
    status: true,
    deletedAt: true,
    deletionReason: true,
  },
});

if (!org) {
  console.error("Org not found:", key);
  process.exit(1);
}

const counters = await prisma.entityCounter.findMany({
  where: { organizationId: org.id },
  orderBy: [{ entityType: "asc" }, { year: "asc" }],
});

const sessionsByRoleRows = await prisma.userSession.findMany({
  where: { user: { organizationId: org.id } },
  select: { user: { select: { role: true } } },
});
const sessionsByRole: Record<string, number> = {};
for (const row of sessionsByRoleRows) {
  const role = row.user.role;
  sessionsByRole[role] = (sessionsByRole[role] ?? 0) + 1;
}

const platformSessions = await prisma.userSession.count({
  where: {
    user: { role: "PLATFORM_SUPER_ADMIN", organizationId: null },
  },
});

const tokenVersions = await prisma.user.groupBy({
  by: ["role", "tokenVersion"],
  where: { organizationId: org.id },
  _count: true,
});

const maxRfq = await prisma.rfq.findFirst({
  where: { organizationId: org.id },
  orderBy: { rfqCode: "desc" },
  select: { rfqCode: true },
});

const rfqCounter = counters.find((c) => c.entityType === "RFQ");
const tenantSessionTotal = sessionsByRoleRows.length;

const passFail =
  org.id === DEFAULT_ORG_ID && org.deletedAt
    ? {
        sessionsBuyer:
          (sessionsByRole.BUYER ?? 0) ===
          EXPECT_AFTER_SOFT_DELETE_DEFAULT.sessionsByRole.BUYER
            ? "PASS"
            : "FAIL",
        sessionsVendor:
          (sessionsByRole.VENDOR ?? 0) ===
          EXPECT_AFTER_SOFT_DELETE_DEFAULT.sessionsByRole.VENDOR
            ? "PASS"
            : "FAIL",
        platformSaSessions:
          platformSessions ===
          EXPECT_AFTER_SOFT_DELETE_DEFAULT.platformSaSessionsGlobal
            ? "PASS"
            : "FAIL",
        rfqCounter:
          rfqCounter?.lastValue ===
          EXPECT_AFTER_SOFT_DELETE_DEFAULT.entityCounterRfqLastValue
            ? "PASS"
            : "FAIL",
        status:
          org.status === EXPECT_AFTER_SOFT_DELETE_DEFAULT.status
            ? "PASS"
            : "FAIL",
      }
    : null;

console.log(
  JSON.stringify(
    {
      expectAfterSoftDeleteDefault: EXPECT_AFTER_SOFT_DELETE_DEFAULT,
      org,
      sessionsRemainingTotal: tenantSessionTotal,
      sessionsByRole,
      platformSaSessionsGlobal: platformSessions,
      tokenVersionByRole: tokenVersions,
      entityCounters: counters,
      highestRfqCode: maxRfq?.rfqCode ?? null,
      passFail,
      qaNotes: {
        midSessionAuth: "expect 401 REVOKED — 404 is FAIL",
        createRfq: "only after restore AND activate",
        loginStatusCodes: "use `tejas` for soft-delete→401 / suspend→403",
        jobs: "plant fixtures first (manual-expiry-fixtures.mts); no-op run ≠ green",
      },
    },
    null,
    2,
  ),
);

await prisma.$disconnect();

/**
 * Soft-delete QA baseline inventory.
 *
 * Usage (from backend/):
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-soft-delete-baseline.mts
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-soft-delete-check.mts <organization-id>
 *   npx dotenv -e .env.development -- npx tsx scripts/manual-run-expiry-jobs.mts
 *
 * Suggested sequence:
 * 1. Soft-delete the seeded default organization (has RFQs + EntityCounters) with buyer+vendor tabs open.
 *    Mid-session next API call MUST be 401 (revoked). 404 = FAIL.
 * 2. check.mts default → counters unchanged, tenant sessions 0; platform SA sessions
 *    are global (null orgId) — confirm SA browser tab still works.
 * 3. restore → activate → create RFQ (must be after activate) → code continues sequence.
 * 4. Soft-delete an empty organization for login-remap (401) vs suspend-only (403) status checks.
 * 5. Run expiry jobs one-off; soft-deleted org skipped.
 * 6. Idle Ctrl+C shutdown sanity only — does NOT prove in-flight-cron wait (deferred).
 */
import dotenv from "dotenv";
dotenv.config({ path: ".env.development" });

import { prismaUnscoped as prisma } from "../src/lib/prisma.mts";

const DEFAULT_ORG_ID = "01900000-0000-7000-8000-000000000010";

const orgs = await prisma.organization.findMany({
  orderBy: { name: "asc" },
  select: {
    id: true,
    name: true,
    status: true,
    deletedAt: true,
    _count: {
      select: {
        rfqs: true,
        quotations: true,
        purchaseOrders: true,
        users: true,
        entityCounters: true,
      },
    },
  },
});

console.log("=== organizations ===");
for (const o of orgs) {
  const sessions = await prisma.userSession.count({
    where: { user: { organizationId: o.id } },
  });
  console.log(
    JSON.stringify({
      id: o.id,
      name: o.name,
      status: o.status,
      deletedAt: o.deletedAt,
      rfqs: o._count.rfqs,
      quotations: o._count.quotations,
      pos: o._count.purchaseOrders,
      users: o._count.users,
      counters: o._count.entityCounters,
      sessions,
    }),
  );
}

const counters = await prisma.entityCounter.findMany({
  orderBy: [{ organizationId: "asc" }, { entityType: "asc" }, { year: "asc" }],
});
console.log("=== entity_counters ===");
console.log(JSON.stringify(counters, null, 2));

const defaultOrg = orgs.find((o) => o.id === DEFAULT_ORG_ID);
if (defaultOrg) {
  const rfqs = await prisma.rfq.findMany({
    where: { organizationId: defaultOrg.id },
    select: { rfqCode: true, status: true },
    orderBy: { rfqCode: "asc" },
  });
  console.log("=== default org rfqs ===");
  console.log(JSON.stringify(rfqs, null, 2));

  const buyers = await prisma.user.findMany({
    where: { organizationId: defaultOrg.id, role: "BUYER" },
    select: { email: true, role: true, isActive: true, tokenVersion: true },
  });
  const vendors = await prisma.user.findMany({
    where: { organizationId: defaultOrg.id, role: "VENDOR" },
    select: { email: true, role: true, isActive: true, tokenVersion: true },
    take: 5,
  });
  console.log("=== sample buyers ===");
  console.log(JSON.stringify(buyers, null, 2));
  console.log("=== sample vendors (up to 5) ===");
  console.log(JSON.stringify(vendors, null, 2));
}

const platform = await prisma.user.findMany({
  where: { role: "PLATFORM_SUPER_ADMIN" },
  select: { email: true, organizationId: true, tokenVersion: true },
});
console.log("=== platform SA ===");
console.log(JSON.stringify(platform, null, 2));

await prisma.$disconnect();

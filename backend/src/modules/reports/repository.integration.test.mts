import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test } from "node:test";
import { prismaUnscoped, shutdownDb } from "@/lib/prisma.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { reportsRepository } from "./repository.mts";

const databaseUrl = process.env.BILLING_TEST_DATABASE_URL;
after(async () => {
  if (databaseUrl) await shutdownDb();
});

test("buyer report queries apply tenant scope and date filters to source records and exact counts", {
  skip: !databaseUrl && "Requires a fresh isolated PostgreSQL database",
}, async () => {
  const suffix = randomUUID().replaceAll("-", "");
  const plan = await prismaUnscoped.plan.create({ data: { code: `REPORT_${suffix}`, name: "Reports Test Plan" } });
  const organizations = await Promise.all(["a", "b"].map((key) => prismaUnscoped.organization.create({
    data: { name: `Reports Tenant ${key}`, slug: `reports-${key}-${suffix}`, planId: plan.id },
  })));
  const users = await Promise.all(organizations.map((organization, index) => prismaUnscoped.user.create({
    data: {
      email: `reports-${index}-${suffix}@example.test`, name: "Reports Buyer", passwordHash: "test-hash",
      role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", organizationId: organization.id,
    },
  })));
  const rfqs = await Promise.all(organizations.map((organization, index) => prismaUnscoped.rfq.create({
    data: {
      rfqCode: `RPT-${index}-${suffix}`, organizationId: organization.id, title: "Synthetic report RFQ",
      category: "Office Supplies", requestingDept: "Operations", currency: index === 0 ? "INR" : "USD",
      status: index === 0 ? "PUBLISHED" : "CANCELLED", createdById: users[index]!.id,
      createdAt: new Date("2026-12-02T10:00:00.000Z"),
    },
  })));

  try {
    const tenantA = await runWithOrganization(organizations[0]!.id, () => reportsRepository.fetchBuyerDataset({}));
    assert.deepEqual(tenantA.rfqs.map((rfq) => rfq.id), [rfqs[0]!.id]);
    assert.equal(tenantA.counts.rfqs, 1);
    assert.deepEqual(tenantA.counts.rfqStatusGroups.map((group) => [group.status, group._count._all]), [["PUBLISHED", 1]]);

    const tenantAFiltered = await runWithOrganization(organizations[0]!.id, () => reportsRepository.fetchBuyerDataset({
      fromDate: new Date("2026-12-03T00:00:00.000Z"),
      toDate: new Date("2026-12-04T00:00:00.000Z"),
    }));
    assert.equal(tenantAFiltered.counts.rfqs, 0);
    assert.deepEqual(tenantAFiltered.rfqs, []);

    const tenantB = await runWithOrganization(organizations[1]!.id, () => reportsRepository.fetchBuyerDataset({}));
    assert.deepEqual(tenantB.rfqs.map((rfq) => rfq.id), [rfqs[1]!.id]);
    assert.equal(tenantB.counts.rfqs, 1);
  } finally {
    await prismaUnscoped.rfq.deleteMany({ where: { id: { in: rfqs.map((rfq) => rfq.id) } } });
    await prismaUnscoped.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } });
    await prismaUnscoped.organization.deleteMany({ where: { id: { in: organizations.map((organization) => organization.id) } } });
    await prismaUnscoped.plan.delete({ where: { id: plan.id } });
  }
});

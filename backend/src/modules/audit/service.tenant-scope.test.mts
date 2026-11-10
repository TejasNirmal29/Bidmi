import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ where: unknown }> = [];
const auditReads: unknown[] = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      rfq: {
        findFirst: async (args: { where: unknown }) => {
          calls.push(args);
          const where = args.where as { id: string; organizationId: string };
          return where.id === "rfq-a" && where.organizationId === "org-a"
            ? { id: "rfq-a", organizationId: "org-a" }
            : null;
        },
      },
    },
  },
});

mock.module("./repository.mts", {
  namedExports: {
    auditLogRepository: {
      findMany: async (params: unknown) => {
        auditReads.push(params);
        return { data: [], total: 0, page: 1, limit: 100, totalPages: 0 };
      },
    },
  },
});

const { auditLogService } = await import("./service.mts");
const buyer = {
  sub: "user-a",
  email: "buyer@example.invalid",
  name: "Synthetic Buyer",
  actorType: "BUYER" as const,
  tokenVersion: 0,
  role: "BUYER",
  buyerPermission: "PROCUREMENT_ADMIN",
  isSystemAdmin: false,
  sessionId: "session-a",
  organizationId: "org-a",
  planCode: "BUSINESS",
  features: null,
};

test("RFQ audit history is queried only after confirming the RFQ belongs to the buyer tenant", async () => {
  calls.length = 0;
  auditReads.length = 0;

  await assert.rejects(
    auditLogService.listForRfq("rfq-b", buyer),
    (error: unknown) => (error as { statusCode?: number }).statusCode === 404,
  );
  assert.deepEqual(calls[0], {
    where: { id: "rfq-b", organizationId: "org-a" },
    select: { id: true, organizationId: true },
  });
  assert.equal(auditReads.length, 0, "foreign RFQ audit rows must never be queried");

  await auditLogService.listForRfq("rfq-a", buyer);
  assert.equal(auditReads.length, 1);
  assert.deepEqual(auditReads[0], {
    rfqId: "rfq-a",
    page: 1,
    limit: 100,
    fromDate: undefined,
    toDate: undefined,
  });
});

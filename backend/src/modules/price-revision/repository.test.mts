import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where: unknown }> = [];
let updateCount = 0;

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      priceRevision: {
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "findFirst", where: args.where });
          return null;
        },
        updateMany: async (args: { where: unknown }) => {
          calls.push({ op: "updateMany", where: args.where });
          return { count: updateCount };
        },
      },
    },
  },
});

mock.module("@/lib/orgAls.mts", {
  namedExports: {
    getRequestOrganizationId: () => "org-a",
  },
});

const { priceRevisionRepository } = await import("./repository.mts");

test("findById is scoped to the caller's org via the rfq relation", async () => {
  calls.length = 0;
  await priceRevisionRepository.findById("rev-1");
  assert.deepEqual(calls[0].where, {
    id: "rev-1",
    rfq: { organizationId: "org-a" },
  });
});

test("markCompleted scopes the update and returns the updated shape", async () => {
  calls.length = 0;
  updateCount = 1;
  const result = await priceRevisionRepository.markCompleted("rev-1");
  assert.deepEqual(calls[0].where, {
    id: "rev-1",
    rfq: { organizationId: "org-a" },
  });
  assert.equal(result.id, "rev-1");
  assert.equal(result.status, "COMPLETED");
  assert.ok(result.respondedAt instanceof Date);
});

test("markCompleted on a foreign-org revision is a no-op that throws 404", async () => {
  updateCount = 0;
  await assert.rejects(
    () => priceRevisionRepository.markCompleted("rev-from-org-b"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
});

test("markDeclined on a foreign-org revision is a no-op that throws 404", async () => {
  updateCount = 0;
  await assert.rejects(
    () => priceRevisionRepository.markDeclined("rev-from-org-b"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
});

test("findPendingForVendor is org-scoped alongside its rfq/vendor filters", async () => {
  calls.length = 0;
  await priceRevisionRepository.findPendingForVendor("rfq-1", "vendor-1");
  assert.deepEqual(calls[0].where, {
    rfqId: "rfq-1",
    vendorId: "vendor-1",
    status: "PENDING",
    rfq: { organizationId: "org-a" },
  });
});

import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where: unknown }> = [];
let deleteCount = 0;

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      vendorDocument: {
        findMany: async (args: { where: unknown }) => {
          calls.push({ op: "findMany", where: args.where });
          return [];
        },
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "findFirst", where: args.where });
          return null;
        },
        deleteMany: async (args: { where: unknown }) => {
          calls.push({ op: "deleteMany", where: args.where });
          return { count: deleteCount };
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

const { vendorDocumentRepository } = await import("./repository.mts");

test("delete is scoped to the caller's org via the vendor relation", async () => {
  calls.length = 0;
  deleteCount = 1;
  await vendorDocumentRepository.delete("doc-1");
  assert.deepEqual(calls[0], {
    op: "deleteMany",
    where: { id: "doc-1", vendor: { organizationId: "org-a" } },
  });
});

test("a foreign-org document id is a no-op that throws 404, not a delete", async () => {
  calls.length = 0;
  deleteCount = 0;
  await assert.rejects(
    () => vendorDocumentRepository.delete("doc-from-org-b"),
    (err: unknown) => {
      const e = err as { statusCode?: number };
      assert.equal(e.statusCode, 404);
      return true;
    },
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].where, {
    id: "doc-from-org-b",
    vendor: { organizationId: "org-a" },
  });
});

test("reads are scoped to the caller's org", async () => {
  calls.length = 0;
  await vendorDocumentRepository.findById("doc-1");
  await vendorDocumentRepository.listByVendor("vendor-1");
  assert.deepEqual(calls[0].where, {
    id: "doc-1",
    vendor: { organizationId: "org-a" },
  });
  assert.deepEqual(calls[1].where, {
    vendorId: "vendor-1",
    vendor: { organizationId: "org-a" },
  });
});

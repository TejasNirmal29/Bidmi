import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where?: unknown; data?: unknown }> = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      rfq: {
        findFirst: async (args: { where: { id: string; organizationId: string } }) => {
          calls.push({ op: "rfq.findFirst", where: args.where });
          if (
            args.where.id === "rfq-a" &&
            args.where.organizationId === "org-a"
          ) {
            return { id: "rfq-a" };
          }
          return null;
        },
      },
      vendor: {
        findFirst: async (args: { where: { id: string; organizationId: string } }) => {
          calls.push({ op: "vendor.findFirst", where: args.where });
          if (
            args.where.id === "vendor-a" &&
            args.where.organizationId === "org-a"
          ) {
            return { id: "vendor-a" };
          }
          return null;
        },
      },
      rfqVendor: {
        create: async (args: { data: unknown }) => {
          calls.push({ op: "rfqVendor.create", data: args.data });
          return args.data;
        },
        updateMany: async (args: { where: unknown; data: unknown }) => {
          calls.push({
            op: "rfqVendor.updateMany",
            where: args.where,
            data: args.data,
          });
          return { count: 0 };
        },
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "rfqVendor.findFirst", where: args.where });
          return null;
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

const { rfqRepository } = await import("./repository.mts");

test("addVendorInvitation rejects foreign RFQ id with 404", async () => {
  calls.length = 0;
  await assert.rejects(
    () => rfqRepository.addVendorInvitation("rfq-from-org-b", "vendor-a"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
  assert.equal(
    calls.some((c) => c.op === "rfqVendor.create"),
    false,
  );
});

test("markInvitationViewed scopes update to caller org via rfq relation", async () => {
  calls.length = 0;
  await rfqRepository.markInvitationViewed("rfq-a", "vendor-a");
  const update = calls.find((c) => c.op === "rfqVendor.updateMany");
  assert.ok(update);
  assert.deepEqual(update.where, {
    rfqId: "rfq-a",
    vendorId: "vendor-a",
    rfq: { organizationId: "org-a" },
    firstViewedAt: null,
  });
});

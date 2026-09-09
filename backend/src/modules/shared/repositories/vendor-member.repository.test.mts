import test, { mock } from "node:test";
import assert from "node:assert/strict";

const finds: Array<{ where: unknown }> = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prismaUnscoped: {
      vendorMember: {
        findMany: async (args: { where: unknown }) => {
          finds.push({ where: args.where });
          return [{ userId: "user-a" }];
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

const { vendorMemberRepository } = await import(
  "./vendor-member.repository.mts"
);

test("findUserIdsByVendorIds scopes members through vendor.organizationId", async () => {
  finds.length = 0;
  await vendorMemberRepository.findUserIdsByVendorIds(["vendor-1"]);
  assert.deepEqual(finds[0]?.where, {
    vendorId: { in: ["vendor-1"] },
    vendor: { organizationId: "org-a" },
  });
});

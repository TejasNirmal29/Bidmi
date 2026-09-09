import test, { mock } from "node:test";
import assert from "node:assert/strict";

const userFinds: Array<{ where: unknown }> = [];
const created: unknown[] = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prismaUnscoped: {
      user: {
        findMany: async (args: { where: unknown }) => {
          userFinds.push({ where: args.where });
          const where = args.where as {
            id?: { in?: string[] };
            organizationId?: string;
          };
          const ids = where.id?.in ?? [];
          const org = where.organizationId;
          const all = [
            { id: "user-a", organizationId: "org-a" },
            { id: "user-b", organizationId: "org-b" },
          ];
          return all.filter(
            (u) =>
              ids.includes(u.id) && (org ? u.organizationId === org : true),
          );
        },
      },
      notification: {
        createManyAndReturn: async (args: { data: unknown[] }) => {
          created.push(...args.data);
          return args.data;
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

const { notificationRepository } = await import("./notification.repository.mts");

test("notifyUsers does not create rows for foreign-org user ids", async () => {
  userFinds.length = 0;
  created.length = 0;
  await notificationRepository.notifyUsers(["user-a", "user-b"], {
    title: "t",
    bodyText: "b",
  });
  assert.deepEqual(userFinds[0]?.where, {
    id: { in: ["user-a", "user-b"] },
    organizationId: "org-a",
  });
  assert.equal(created.length, 1);
  assert.equal((created[0] as { userId: string }).userId, "user-a");
});

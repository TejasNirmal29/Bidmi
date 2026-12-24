import test, { mock } from "node:test";
import assert from "node:assert/strict";

type OrgRow = { id: string; status: string } | null;

let findFirstResult: OrgRow = null;
const findFirstCalls: Array<{ where: unknown }> = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    // orgContext imports the shared pool for verified synthetic-upgrade checks.
    // This suite does not exercise that path, so keep the module mock complete
    // without opening a database connection.
    pool: { query: async () => ({ rows: [] }) },
    prismaUnscoped: {
      organization: {
        findFirst: async (args: { where: unknown }) => {
          findFirstCalls.push({ where: args.where });
          return findFirstResult;
        },
      },
    },
  },
});

const { resolveOrgPlanContext } = await import("@/lib/orgContext.mts");

test("resolveOrgPlanContext: soft-deleted orgId → 404", async () => {
  findFirstResult = null;
  await assert.rejects(
    () => resolveOrgPlanContext("deleted-org-id"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
});

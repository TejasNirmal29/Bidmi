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

const { resolveOrgIdFromSlug } = await import("./plan-payload.mts");
const { resolveOrgPlanContext } = await import("@/lib/orgContext.mts");

test("resolveOrgIdFromSlug scopes with activeOrganizationWhere (deletedAt null)", async () => {
  findFirstCalls.length = 0;
  findFirstResult = { id: "org-1", status: "ACTIVE" };
  const id = await resolveOrgIdFromSlug("acme");
  assert.equal(id, "org-1");
  assert.deepEqual(findFirstCalls[0]?.where, {
    slug: "acme",
    deletedAt: null,
  });
});

test("resolveOrgIdFromSlug: soft-deleted org is invisible → 404 (not 403)", async () => {
  // Soft-deleted rows never match mergeActiveOrgWhere; same as unknown slug.
  findFirstResult = null;
  await assert.rejects(
    () => resolveOrgIdFromSlug("gone-tenant"),
    (err: unknown) =>
      err instanceof Error &&
      (err as { statusCode?: number }).statusCode === 404 &&
      err.message === "Organization not found",
  );
});

test("resolveOrgIdFromSlug: live SUSPENDED org → 403", async () => {
  findFirstResult = { id: "org-suspended", status: "SUSPENDED" };
  await assert.rejects(
    () => resolveOrgIdFromSlug("billing-hold"),
    (err: unknown) =>
      (err as { statusCode?: number }).statusCode === 403 &&
      (err as Error).message.includes("suspended"),
  );
});

test("resolveOrgPlanContext: soft-deleted orgId → 404", async () => {
  findFirstResult = null;
  await assert.rejects(
    () => resolveOrgPlanContext("deleted-org-id"),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
});

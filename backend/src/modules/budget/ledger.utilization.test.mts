import test, { mock } from "node:test";
import assert from "node:assert/strict";

/**
 * Regression: DepartmentBudgetLine is outside TENANT_MODELS.
 * Filtering only by department+year leaks / inflates planned across tenants
 * that share department names (e.g. "Finance").
 */

type LineRow = { id: string; amount: number; organizationId: string };

const ALL_LINES: LineRow[] = [
  { id: "line-a", amount: 100_000, organizationId: "org-a" },
  { id: "line-b", amount: 900_000, organizationId: "org-b" },
];

let lastLineWhere: unknown;

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      departmentBudgetLine: {
        findMany: async (args: { where?: { budget?: { organizationId?: string } } }) => {
          lastLineWhere = args.where;
          const orgId = args.where?.budget?.organizationId;
          const rows = orgId
            ? ALL_LINES.filter((l) => l.organizationId === orgId)
            : ALL_LINES;
          return rows.map(({ id, amount }) => ({ id, amount }));
        },
      },
      budgetTransaction: {
        groupBy: async () => [],
      },
    },
    // ledger → auditFire may pull this export; keep the mock module complete.
    prismaUnscoped: {},
  },
});

mock.module("@/modules/shared/lib/side-effects.mts", {
  namedExports: {
    auditFire: () => undefined,
  },
});

mock.module("@/modules/shared/repositories/platform-config.repository.mts", {
  namedExports: {
    platformConfigRepository: {
      getRfqLists: async () => ({
        departments: ["Finance"],
        departmentCategories: { Finance: ["General"] },
      }),
    },
  },
});

mock.module("@/modules/shared/lib/rfq-lists.mts", {
  namedExports: {
    assertCategoryForDepartment: () => undefined,
    categoriesForDepartment: () => ["General"],
  },
});

mock.module("@/lib/orgAls.mts", {
  namedExports: {
    getRequestOrganizationId: () => "org-a",
  },
});

const { aggregateYearUtilization } = await import("./ledger.mts");

test("aggregateYearUtilization scopes planned amount to request organization", async () => {
  lastLineWhere = undefined;
  const result = await aggregateYearUtilization("Finance", 2026);

  assert.equal(
    (lastLineWhere as { budget?: { organizationId?: string } })?.budget
      ?.organizationId,
    "org-a",
    "must filter DepartmentBudgetLine via budget.organizationId",
  );
  assert.equal(
    result.planned,
    100_000,
    "Org A Finance must be 100000, not 1000000 (A+B)",
  );
  assert.notEqual(result.planned, 1_000_000);
});

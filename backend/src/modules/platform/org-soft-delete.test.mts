import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { OrganizationStatus, UserRole } from "@prisma/client";
import type { JWTPayload } from "@/modules/auth/interface.mts";

type OrgState = {
  id: string;
  name: string;
  slug: string;
  status: OrganizationStatus;
  deletedAt: Date | null;
  deletionReason: string | null;
  storageUsedBytes: bigint;
  plan: { code: string };
  users: [];
  _count: {
    vendors: number;
    users: number;
    rfqs: number;
    purchaseOrders: number;
  };
};

let org: OrgState;
const updates: Array<{ data: Record<string, unknown> }> = [];
let entityCounterDeletes = 0;
let userUpdateManyCalls: Array<{ where: unknown; data: unknown }> = [];
let sessionDeleteManyCalls: Array<{ where: unknown }> = [];
let cacheInvalidated = false;

function baseOrg(partial?: Partial<OrgState>): OrgState {
  return {
    id: "01900000-0000-7000-8000-000000000001",
    name: "Acme",
    slug: "acme",
    status: OrganizationStatus.ACTIVE,
    deletedAt: null,
    deletionReason: null,
    storageUsedBytes: 0n,
    plan: { code: "BUSINESS" },
    users: [],
    _count: { vendors: 0, users: 0, rfqs: 0, purchaseOrders: 0 },
    ...partial,
  };
}

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prismaUnscoped: {
      $queryRaw: async () => [],
      organization: {
        findFirst: async (args: {
          where: { id?: string; slug?: string };
          select?: unknown;
        }) => {
          if (args.where.slug !== undefined) {
            return org.slug === args.where.slug
              ? { id: org.id, deletedAt: org.deletedAt }
              : null;
          }
          return org;
        },
        findUnique: async (args: {
          where: { id?: string; slug?: string };
          select?: unknown;
        }) => {
          if (args.where.slug !== undefined) {
            return org.slug === args.where.slug
              ? { id: org.id, deletedAt: org.deletedAt }
              : null;
          }
          return org;
        },
        update: async (args: { data: Record<string, unknown> }) => {
          updates.push({ data: args.data });
          org = { ...org, ...args.data } as OrgState;
          return org;
        },
      },
      user: {
        count: async () => 0,
      },
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          organization: {
            update: async (args: { data: Record<string, unknown> }) => {
              updates.push({ data: args.data });
              org = { ...org, ...args.data } as OrgState;
              return org;
            },
          },
          user: {
            updateMany: async (args: { where: unknown; data: unknown }) => {
              userUpdateManyCalls.push(args);
              return { count: 2 };
            },
          },
          userSession: {
            deleteMany: async (args: { where: unknown }) => {
              sessionDeleteManyCalls.push(args);
              return { count: 3 };
            },
          },
          entityCounter: {
            deleteMany: async () => {
              entityCounterDeletes += 1;
              return { count: 0 };
            },
          },
        };
        return fn(tx);
      },
    },
  },
});

mock.module("@/utils/audit.service.mts", {
  defaultExport: {
    log: async () => undefined,
  },
});

mock.module("@/lib/auth-token.mts", {
  namedExports: {
    invalidateTokenVersionCache: () => {
      cacheInvalidated = true;
    },
  },
});

// This unit test exercises soft-delete behavior only. Keep the billing pricing
// service isolated so importing the platform service does not require a real
// pg.Pool from the mocked Prisma module.
mock.module("@/modules/billing/platform/plan-pricing.service.mts", {
  namedExports: {
    PlatformPlanPricingService: class {},
  },
});

const { default: platformService } = await import("./service.mts");

const actor = {
  sub: "sa-1",
  role: UserRole.PLATFORM_SUPER_ADMIN,
} as JWTPayload;

const ORG_ID = "01900000-0000-7000-8000-000000000001";
const DELETED_SLUG = "acme-deleted-01900000";

test("softDeleteOrganization sets deletedAt, SUSPENDED, replaces reason; keeps EntityCounter", async () => {
  org = baseOrg();
  updates.length = 0;
  entityCounterDeletes = 0;
  userUpdateManyCalls = [];
  sessionDeleteManyCalls = [];
  cacheInvalidated = false;

  await platformService.softDeleteOrganization(
    ORG_ID,
    { reason: "Churn" },
    actor,
  );

  assert.equal(updates.length, 1);
  assert.ok(updates[0].data.deletedAt instanceof Date);
  assert.equal(updates[0].data.deletionReason, "Churn");
  assert.equal(updates[0].data.status, OrganizationStatus.SUSPENDED);
  assert.equal(updates[0].data.slug, DELETED_SLUG);
  assert.equal(entityCounterDeletes, 0);
  assert.ok(org.deletedAt);
  assert.equal(org.status, OrganizationStatus.SUSPENDED);
  assert.equal(org.slug, DELETED_SLUG);
});

test("softDeleteOrganization revokes sessions (tokenVersion + UserSession delete)", async () => {
  org = baseOrg();
  userUpdateManyCalls = [];
  sessionDeleteManyCalls = [];
  cacheInvalidated = false;

  await platformService.softDeleteOrganization(
    ORG_ID,
    { reason: "Churn" },
    actor,
  );

  assert.equal(userUpdateManyCalls.length, 1);
  assert.deepEqual(userUpdateManyCalls[0].where, { organizationId: ORG_ID });
  assert.deepEqual(userUpdateManyCalls[0].data, {
    tokenVersion: { increment: 1 },
  });
  assert.equal(sessionDeleteManyCalls.length, 1);
  assert.deepEqual(sessionDeleteManyCalls[0].where, {
    user: { organizationId: ORG_ID },
  });
  assert.equal(cacheInvalidated, true);
});

test("activateOrganization is blocked while soft-deleted", async () => {
  org = baseOrg({
    deletedAt: new Date(),
    status: OrganizationStatus.SUSPENDED,
    deletionReason: "Churn",
  });

  await assert.rejects(
    () => platformService.activateOrganization(ORG_ID, actor),
    (err: unknown) =>
      (err as { statusCode?: number }).statusCode === 400 &&
      (err as Error).message.includes("Restore"),
  );
});

test("restoreOrganization clears deletedAt/reason but stays SUSPENDED", async () => {
  org = baseOrg({
    deletedAt: new Date(),
    status: OrganizationStatus.SUSPENDED,
    deletionReason: "Churn",
    slug: DELETED_SLUG,
  });
  updates.length = 0;

  await platformService.restoreOrganization(ORG_ID, actor);

  assert.equal(updates.length, 1);
  assert.equal(updates[0].data.deletedAt, null);
  assert.equal(updates[0].data.deletionReason, null);
  assert.equal(updates[0].data.status, OrganizationStatus.SUSPENDED);
  assert.equal(updates[0].data.slug, "acme");
  assert.equal(org.deletedAt, null);
  assert.equal(org.deletionReason, null);
  assert.equal(org.status, OrganizationStatus.SUSPENDED);
  assert.equal(org.slug, "acme");
});

test("softDelete frees original slug for recreate (Option A)", async () => {
  org = baseOrg({ slug: "acme" });
  await platformService.softDeleteOrganization(
    ORG_ID,
    { reason: "Churn" },
    actor,
  );
  assert.equal(org.slug, DELETED_SLUG);
  assert.notEqual(org.slug, "acme");
});

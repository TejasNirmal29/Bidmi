import assert from "node:assert/strict";
import test, { mock } from "node:test";

let currentSubscription: Record<string, unknown> | null = null;
let subscriptionReads = 0;
let subscriptionWrites = 0;
let requestCountReads = 0;

const prismaMock = {
  $queryRaw: async () => [],
  iravyaProcurementSubscription: {
    findUnique: async ({ where }: { where: { organizationId: string } }) => {
      subscriptionReads += 1;
      assert.equal(where.organizationId, "org-readonly");
      return currentSubscription;
    },
    upsert: async () => {
      subscriptionWrites += 1;
      throw new Error("Buyer reads must never upsert Procurement subscriptions");
    },
  },
  iravyaServiceRequest: {
    count: async () => {
      requestCountReads += 1;
      return 3;
    },
  },
};

mock.module("@/lib/prisma.mts", {
  namedExports: {
    // Keep the Prisma module mock's named exports complete for orgContext.
    pool: { query: async () => ({ rows: [] }) },
    prisma: prismaMock,
    prismaUnscoped: {
      ...prismaMock,
      iravyaIndustryCatalog: { findMany: async () => [] },
    },
  },
});

mock.module("@/utils/audit.service.mts", { defaultExport: { log: async () => undefined } });

const { iravyaProcurementController } = await import("./controller.mts");

function responseRecorder() {
  let body: unknown;
  let statusCode = 0;
  const response = {
    status(code: number) { statusCode = code; return this; },
    json(value: unknown) { body = value; return this; },
  };
  return { response, get statusCode() { return statusCode; }, get body() { return body; } };
}

test("repeated Procurement subscription configuration GETs never create a trial", async () => {
  currentSubscription = null;
  subscriptionReads = 0;
  subscriptionWrites = 0;
  requestCountReads = 0;
  const req = { user: { organizationId: "org-readonly" } } as never;

  const first = responseRecorder();
  await iravyaProcurementController.config(req, first.response as never);
  const second = responseRecorder();
  await iravyaProcurementController.config(req, second.response as never);

  assert.equal(first.statusCode, 200);
  assert.equal(second.statusCode, 200);
  assert.equal(subscriptionReads, 2);
  assert.equal(requestCountReads, 2);
  assert.equal(subscriptionWrites, 0);
  assert.deepEqual((first.body as { data: unknown }).data, {
    tier: null,
    monthlyRequestLimit: null,
    requestsUsedThisMonth: 3,
    requestsRemaining: null,
    defaultIndustry: null,
    catalogIndustries: [],
  });
});

test("configuration GET preserves an existing active subscription row", async () => {
  currentSubscription = {
    tier: "TRIAL",
    monthlyRequestLimit: 5,
    catalogIndustries: [],
    defaultIndustry: null,
  };
  subscriptionReads = 0;
  subscriptionWrites = 0;
  requestCountReads = 0;

  const first = responseRecorder();
  await iravyaProcurementController.config(
    { user: { organizationId: "org-readonly" } } as never,
    first.response as never,
  );

  assert.equal(first.statusCode, 200);
  assert.equal(subscriptionReads, 1);
  assert.equal(subscriptionWrites, 0);
  assert.equal((first.body as { data: { tier: string } }).data.tier, "TRIAL");
  assert.equal(currentSubscription.tier, "TRIAL");
});

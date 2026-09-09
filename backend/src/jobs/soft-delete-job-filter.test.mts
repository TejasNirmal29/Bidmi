import test, { mock } from "node:test";
import assert from "node:assert/strict";

const biddingWheres: unknown[] = [];
const priceRevisionWheres: unknown[] = [];
const alsOrgIds: string[] = [];
let priceRevisionRows: Array<{
  id: string;
  rfqId: string;
  vendorId: string;
  rfq: { rfqCode: string; organizationId: string };
}> = [];

function hasSoftDeleteFilter(where: unknown): boolean {
  const json = JSON.stringify(where);
  return json.includes('"deletedAt":null');
}

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prismaUnscoped: {
      $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
        const tx = {
          $executeRaw: async () => undefined,
          biddingTimer: {
            findMany: async (args: { where: unknown }) => {
              biddingWheres.push(args.where);
              return [];
            },
          },
          priceRevision: {
            findMany: async (args: { where: unknown }) => {
              priceRevisionWheres.push(args.where);
              return priceRevisionRows;
            },
            updateMany: async () => ({ count: priceRevisionRows.length }),
          },
        };
        return fn(tx);
      },
    },
  },
});

mock.module("@/lib/orgAls.mts", {
  namedExports: {
    runWithOrganization: async (id: string, fn: () => Promise<unknown>) => {
      alsOrgIds.push(id);
      return fn();
    },
  },
});

mock.module("@/modules/shared/lib/side-effects.mts", {
  namedExports: {
    notifyFire: () => undefined,
  },
});

mock.module("@/modules/shared/lib/realtime-events.mts", {
  namedExports: {
    rfqRealtimeFire: () => undefined,
  },
});

mock.module("@/modules/realtime/types/events.mts", {
  namedExports: {
    SOCKET_EVENTS: { RFQ_CLOSED: "rfq:closed" },
  },
});

mock.module(
  "@/modules/shared/repositories/vendor-member.repository.mts",
  {
    namedExports: {
      vendorMemberRepository: {
        findUserIdsByVendorIds: async () => [],
        findUserIdsGroupedByVendorIds: async () => new Map(),
      },
    },
  },
);

mock.module("@/modules/negotiation/repository.mts", {
  namedExports: {
    negotiationRepository: {
      closeOpenByRfq: async () => undefined,
    },
  },
});

mock.module("@/modules/bid-ranking/service.mts", {
  namedExports: {
    bidRankingService: {
      recalculateSilently: async () => undefined,
    },
  },
});

mock.module("node-cron", {
  defaultExport: {
    schedule: () => undefined,
  },
});

const { processExpiredBiddingTimers } = await import(
  "./biddingTimer.job.mts"
);
const { expirePendingPriceRevisions } = await import(
  "./priceRevisionExpiry.job.mts"
);

test("biddingTimer job filters soft-deleted orgs (deletedAt null)", async () => {
  biddingWheres.length = 0;
  await processExpiredBiddingTimers();
  assert.equal(biddingWheres.length, 1);
  assert.ok(
    hasSoftDeleteFilter(biddingWheres[0]),
    `expected deletedAt:null in where, got ${JSON.stringify(biddingWheres[0])}`,
  );
});

test("priceRevisionExpiry job filters soft-deleted orgs (deletedAt null)", async () => {
  priceRevisionWheres.length = 0;
  priceRevisionRows = [];
  alsOrgIds.length = 0;
  await expirePendingPriceRevisions();
  assert.equal(priceRevisionWheres.length, 1);
  assert.ok(
    hasSoftDeleteFilter(priceRevisionWheres[0]),
    `expected deletedAt:null in where, got ${JSON.stringify(priceRevisionWheres[0])}`,
  );
  assert.equal(alsOrgIds.length, 0);
});

test("priceRevisionExpiry notifies under runWithOrganization per org", async () => {
  priceRevisionWheres.length = 0;
  alsOrgIds.length = 0;
  priceRevisionRows = [
    {
      id: "pr-1",
      rfqId: "rfq-1",
      vendorId: "v-1",
      rfq: { rfqCode: "RFQ-2026-0001", organizationId: "org-a" },
    },
    {
      id: "pr-2",
      rfqId: "rfq-2",
      vendorId: "v-2",
      rfq: { rfqCode: "RFQ-2026-0002", organizationId: "org-b" },
    },
    {
      id: "pr-3",
      rfqId: "rfq-3",
      vendorId: "v-3",
      rfq: { rfqCode: "RFQ-2026-0003", organizationId: "org-a" },
    },
  ];
  const count = await expirePendingPriceRevisions();
  assert.equal(count, 3);
  assert.deepEqual([...alsOrgIds].sort(), ["org-a", "org-b"]);
  priceRevisionRows = [];
});

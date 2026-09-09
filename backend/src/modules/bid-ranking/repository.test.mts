import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where?: unknown }> = [];
let rfqFound: { id: string } | null = { id: "rfq-1" };

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      rfq: {
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "rfq.findFirst", where: args.where });
          return rfqFound;
        },
      },
      bidRanking: {
        findMany: async (args: { where: unknown }) => {
          calls.push({ op: "findMany", where: args.where });
          return [];
        },
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "findFirst", where: args.where });
          return null;
        },
        updateMany: async (args: { where: unknown }) => {
          calls.push({ op: "updateMany", where: args.where });
          return { count: 0 };
        },
        upsert: async () => null,
      },
      vendor: {
        findMany: async () => [],
      },
      $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
    },
  },
});

mock.module("@/lib/orgAls.mts", {
  namedExports: {
    getRequestOrganizationId: () => "org-a",
  },
});

const { bidRankingRepository } = await import("./repository.mts");

test("findByRfq scopes via parent rfq.organizationId", async () => {
  calls.length = 0;
  await bidRankingRepository.findByRfq("rfq-1");
  assert.deepEqual(calls[0].where, {
    rfqId: "rfq-1",
    rfq: { organizationId: "org-a" },
  });
});

test("upsertMany rejects foreign-org RFQ before writing", async () => {
  calls.length = 0;
  rfqFound = null;
  await assert.rejects(
    () =>
      bidRankingRepository.upsertMany("rfq-from-org-b", {
        rankings: [
          {
            vendorId: "01900000-0000-7000-8000-0000000000aa",
            rankLabel: "L1",
            quotedAmount: 100,
          },
        ],
      }),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
  assert.equal(calls[0].op, "rfq.findFirst");
  assert.deepEqual(calls[0].where, {
    id: "rfq-from-org-b",
    organizationId: "org-a",
  });
  rfqFound = { id: "rfq-1" };
});

test("markPublished scopes updateMany via rfq relation", async () => {
  calls.length = 0;
  await bidRankingRepository.markPublished("rfq-1");
  assert.deepEqual(calls[0].where, {
    rfqId: "rfq-1",
    rfq: { organizationId: "org-a" },
    status: { notIn: ["REJECTED", "DISQUALIFIED"] },
  });
});

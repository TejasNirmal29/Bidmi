import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where?: unknown }> = [];
let negotiationFound: { id: string } | null = { id: "neg-1" };

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      negotiation: {
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "findFirst", where: args.where });
          return negotiationFound;
        },
        updateMany: async (args: { where: unknown }) => {
          calls.push({ op: "updateMany", where: args.where });
          return { count: negotiationFound ? 1 : 0 };
        },
      },
      negotiationMessage: {
        create: async () => ({
          id: "msg-1",
          negotiationId: "neg-1",
          authorType: "BUYER",
          authorUserId: null,
          messageText: "hi",
          attachmentUrl: null,
          sentAt: new Date(),
          authorUser: null,
        }),
      },
    },
  },
});

mock.module("@/lib/orgAls.mts", {
  namedExports: {
    getRequestOrganizationId: () => "org-a",
  },
});

const { negotiationRepository } = await import("./repository.mts");

test("sendMessage requires negotiation in caller org", async () => {
  calls.length = 0;
  negotiationFound = { id: "neg-1" };
  await negotiationRepository.sendMessage("neg-1", {
    messageText: "hi",
    authorType: "BUYER",
  });
  assert.deepEqual(calls[0].where, {
    id: "neg-1",
    organizationId: "org-a",
  });
});

test("sendMessage rejects foreign negotiation with 404", async () => {
  negotiationFound = null;
  await assert.rejects(
    () =>
      negotiationRepository.sendMessage("neg-from-org-b", {
        messageText: "leak?",
        authorType: "BUYER",
      }),
    (err: unknown) => (err as { statusCode?: number }).statusCode === 404,
  );
});

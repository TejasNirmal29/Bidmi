import test, { mock } from "node:test";
import assert from "node:assert/strict";

const calls: Array<{ op: string; where: unknown }> = [];
let existingDoc: { id: string; fileUrl: string } | null = null;
let deleteCount = 0;
const deletedFiles: string[] = [];

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prisma: {
      quotationDocument: {
        findFirst: async (args: { where: unknown }) => {
          calls.push({ op: "findFirst", where: args.where });
          return existingDoc;
        },
        deleteMany: async (args: { where: unknown }) => {
          calls.push({ op: "deleteMany", where: args.where });
          return { count: deleteCount };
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

mock.module("@/middlewares/upload.mts", {
  namedExports: {
    deleteUploadedFile: (url: string) => {
      deletedFiles.push(url);
    },
  },
});

const { quotationRepository } = await import("./repository.mts");

test("findDocumentById is scoped to the caller's org via the quotation relation", async () => {
  calls.length = 0;
  existingDoc = null;
  await quotationRepository.findDocumentById("doc-1");
  assert.deepEqual(calls[0].where, {
    id: "doc-1",
    quotation: { organizationId: "org-a" },
  });
});

test("deleteDocument removes an own-org document and its file", async () => {
  calls.length = 0;
  deletedFiles.length = 0;
  existingDoc = { id: "doc-1", fileUrl: "/uploads/doc-1.pdf" };
  deleteCount = 1;

  const result = await quotationRepository.deleteDocument("doc-1");

  assert.equal(result?.id, "doc-1");
  assert.deepEqual(calls[1].where, {
    id: "doc-1",
    quotation: { organizationId: "org-a" },
  });
  assert.deepEqual(deletedFiles, ["/uploads/doc-1.pdf"]);
});

test("a foreign-org document id never reaches the delete and keeps the file", async () => {
  calls.length = 0;
  deletedFiles.length = 0;
  existingDoc = null;
  deleteCount = 1;

  const result = await quotationRepository.deleteDocument("doc-from-org-b");

  assert.equal(result, null);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].op, "findFirst");
  assert.deepEqual(deletedFiles, []);
});

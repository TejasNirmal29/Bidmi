import assert from "node:assert/strict";
import test from "node:test";
import { AppError } from "@/middlewares/error.middleware.mts";
import { EnterpriseSalesService } from "./service.mts";
import type { EnterpriseInquiryStatus } from "./state.mts";

const input = {
  idempotencyKey: "019ad3f0-a7e0-7000-8000-000000000001",
  organization: "Synthetic Enterprise Ltd",
  contactName: "Synthetic Contact",
  email: "sales@example.test",
  message: "A synthetic enterprise procurement workflow.",
};

function row(status: EnterpriseInquiryStatus = "NEW") {
  return { id: "019ad3f0-a7e0-7000-8000-000000000002", ...input, status };
}

test("inquiry create is idempotent and returns no submitted contact data", async () => {
  let stored: ReturnType<typeof row> | null = null;
  const repo = {
    findByIdempotencyKey: async () => stored,
    create: async (data: typeof input & { phone: string | null }) => { stored = { ...data, id: row().id, status: "NEW" as const }; return stored; },
  };
  const service = new EnterpriseSalesService(repo as never);
  const first = await service.createInquiry(input);
  const replay = await service.createInquiry(input);
  assert.deepEqual(first, { id: row().id, status: "NEW", replayed: false });
  assert.deepEqual(replay, { id: row().id, status: "NEW", replayed: true });
  assert.equal("email" in first, false);
});

test("concurrent duplicate create resolves the unique-key winner", async () => {
  let lookups = 0;
  const winner = row();
  const repo = {
    findByIdempotencyKey: async () => (++lookups === 1 ? null : winner),
    create: async () => { throw Object.assign(new Error("unique"), { code: "P2002" }); },
  };
  const result = await new EnterpriseSalesService(repo as never).createInquiry(input);
  assert.deepEqual(result, { id: winner.id, status: "NEW", replayed: true });
});

test("status update validates forward transition and uses compare-and-set", async () => {
  const repo = {
    findById: async () => row("NEW"),
    updateStatus: async (_id: string, expected: string, next: string) => expected === "NEW" && next === "CONTACTED" ? row("CONTACTED") : null,
  };
  const updated = await new EnterpriseSalesService(repo as never).updateStatus(row().id, "CONTACTED");
  assert.equal(updated.status, "CONTACTED");
});

test("status update rejects closed inquiries and concurrent state conflicts", async () => {
  const closed = new EnterpriseSalesService({ findById: async () => row("CLOSED") } as never);
  await assert.rejects(closed.updateStatus(row().id, "CONTACTED"), (error: unknown) => error instanceof AppError && error.statusCode === 409);
  const raced = new EnterpriseSalesService({ findById: async () => row("NEW"), updateStatus: async () => null } as never);
  await assert.rejects(raced.updateStatus(row().id, "CONTACTED"), (error: unknown) => error instanceof AppError && error.statusCode === 409);
});

import assert from "node:assert/strict";
import test from "node:test";
import { createInquiryWithAdminNotifications } from "./repository.mts";

test("enterprise inquiry and generic platform notifications are created transactionally without PII in notifications", async () => {
  const calls: { where?: unknown; data?: unknown }[] = [];
  const inquiry = { id: "019ad3f0-a7e0-7000-8000-000000000002", status: "NEW" };
  const tx = {
    enterpriseInquiry: { create: async ({ data }: { data: unknown }) => { calls.push({ data }); return inquiry; } },
    user: { findMany: async (args: { where: unknown }) => { calls.push({ where: args.where }); return [{ id: "operator-1" }, { id: "operator-2" }]; } },
    notification: { createMany: async (args: { data: unknown; skipDuplicates: boolean }) => { calls.push({ data: args.data }); assert.equal(args.skipDuplicates, true); return { count: 2 }; } },
  };
  const result = await createInquiryWithAdminNotifications(tx as never, { idempotencyKey: "key" } as never);
  assert.equal(result, inquiry);
  assert.deepEqual(calls[1]?.where, { role: "PLATFORM_SUPER_ADMIN", isActive: true, organizationId: null });
  const notices = calls[2]?.data as { userId: string; bodyText: string; dedupeKey: string }[];
  assert.equal(notices.length, 2);
  assert.equal(notices[0]?.dedupeKey, `${"enterprise-inquiry"}:${inquiry.id}:operator-1`);
  assert.equal(notices[0]?.bodyText.includes("email"), false);
});

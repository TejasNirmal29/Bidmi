import assert from "node:assert/strict";
import test from "node:test";
import { createInquiryWithAdminNotifications } from "./repository.mts";

test("enterprise inquiry, generic platform notifications, and email outbox are created transactionally", async () => {
  const previousRecipient = process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL;
  const previousFrontend = process.env.FRONTEND_URL;
  process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = "billing-ops@example.test";
  process.env.FRONTEND_URL = "https://bidmi.example";
  const calls: { where?: unknown; data?: unknown }[] = [];
  const inquiry = {
    id: "019ad3f0-a7e0-7000-8000-000000000002",
    organization: "Acme Corp",
    contactName: "Jane Doe",
    email: "jane@acme.com",
    phone: "+919876543210",
    message: "Need 200 vendor seats",
    selectedPlan: "ENTERPRISE",
    interval: "YEAR",
    status: "NEW",
    createdAt: new Date("2026-11-17T12:00:00Z"),
  };
  const tx = {
    enterpriseInquiry: { create: async ({ data }: { data: unknown }) => { calls.push({ data }); return inquiry; } },
    user: { findMany: async (args: { where: unknown }) => { calls.push({ where: args.where }); return [{ id: "operator-1" }, { id: "operator-2" }]; } },
    notification: { createMany: async (args: { data: unknown; skipDuplicates: boolean }) => { calls.push({ data: args.data }); assert.equal(args.skipDuplicates, true); return { count: 2 }; } },
    emailOutbox: {
      createMany: async (args: { data: unknown[]; skipDuplicates: boolean }) => {
        calls.push({ data: args.data });
        assert.equal(args.skipDuplicates, true);
        return { count: args.data.length };
      },
    },
  };
  const result = await createInquiryWithAdminNotifications(tx as never, {
    idempotencyKey: "key-123",
    organization: "Acme Corp",
    contactName: "Jane Doe",
    email: "jane@acme.com",
    message: "Need 200 vendor seats",
    selectedPlan: "ENTERPRISE",
    interval: "YEAR",
  } as never);
  assert.equal(result, inquiry);
  assert.deepEqual(calls[1]?.where, { role: "PLATFORM_SUPER_ADMIN", isActive: true, organizationId: null });
  const notices = calls[2]?.data as { userId: string; bodyText: string; dedupeKey: string }[];
  assert.equal(notices.length, 2);
  assert.equal(notices[0]?.dedupeKey, `enterprise-inquiry:${inquiry.id}:operator-1`);
  assert.equal(notices[0]?.bodyText.includes("email"), false);

  const emailData = calls[3]?.data as Array<{ recipient: string; template: string; idempotencyKey: string; payload: Record<string, unknown> }>;
  assert.equal(emailData.length, 1);
  assert.equal(emailData[0]?.recipient, "billing-ops@example.test");
  assert.equal(emailData[0]?.template, "ENTERPRISE_INQUIRY_RECEIVED");
  assert.equal(emailData[0]?.idempotencyKey, `enterprise-inquiry-email:${inquiry.id}`);
  assert.equal(emailData[0]?.payload.organization, "Acme Corp");
  assert.equal(emailData[0]?.payload.interval, "YEAR");
  assert.equal("message" in emailData[0]!.payload, false);
  if (previousRecipient === undefined) delete process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL; else process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = previousRecipient;
  if (previousFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previousFrontend;
});

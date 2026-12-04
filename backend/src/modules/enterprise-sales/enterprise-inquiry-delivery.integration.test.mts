import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prismaUnscoped, shutdownDb } from "@/lib/prisma.mts";
import { EnterpriseSalesService } from "./service.mts";
import { enterpriseInquiryRepository } from "./repository.mts";
import { processEmailOutboxBatch } from "../notification/email-outbox.mts";
import { createEmailOutboxTransport } from "../notification/email-outbox-transport.mts";

test("isolated PostgreSQL inquiry transaction creates one deliverable, retryable outbox notification", async () => {
  const previousRecipient = process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL;
  const previousFrontend = process.env.FRONTEND_URL;
  process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = "billing-ops@example.test";
  process.env.FRONTEND_URL = "https://bidmi.example";
  const idempotencyKey = randomUUID();
  const service = new EnterpriseSalesService(enterpriseInquiryRepository);
  const delivered: Array<Record<string, unknown>> = [];
  let attempts = 0;
  const transport = createEmailOutboxTransport({
    sendPasswordResetEmail: async () => {},
    sendRegistrationVerificationEmail: async () => {},
    sendAccountActivatedEmail: async () => {},
    sendBasicTrialWelcomeEmail: async () => {},
    sendBillingLifecycleEmail: async () => {},
    sendVendorInviteEmail: async () => {},
    sendPurchaseOrderIssuedEmail: async () => {},
    sendRfqInvitationEmail: async () => {},
    sendRfqClosingSoonEmail: async () => {},
    sendEnterpriseInquiryNotification: async (message) => {
      attempts += 1;
      if (attempts === 1) throw new Error("synthetic transient SMTP failure");
      delivered.push(message as unknown as Record<string, unknown>);
    },
  });

  try {
    const input = {
      idempotencyKey, organization: "Synthetic Enterprise Integration Ltd", contactName: "Synthetic Buyer",
      email: "buyer@example.test", phone: "+910000000000", selectedPlan: "ENTERPRISE" as const,
      interval: "YEAR" as const, message: "Sensitive synthetic text that must not be emailed.",
    };
    const created = await service.createInquiry(input);
    const replay = await service.createInquiry(input);
    assert.equal(created.replayed, false);
    assert.equal(replay.id, created.id);
    assert.equal(replay.replayed, true);

    const inquiry = await prismaUnscoped.enterpriseInquiry.findUniqueOrThrow({ where: { id: created.id } });
    assert.match(inquiry.message, /Sensitive synthetic text/);
    const outbox = await prismaUnscoped.emailOutbox.findMany({ where: { idempotencyKey: `enterprise-inquiry-email:${created.id}` } });
    assert.equal(outbox.length, 1);
    assert.equal(outbox[0]?.recipient, "billing-ops@example.test");
    assert.equal(outbox[0]?.template, "ENTERPRISE_INQUIRY_RECEIVED");
    assert.equal("message" in (outbox[0]?.payload as Record<string, unknown>), false);

    const selector = { idempotencyKeys: [`enterprise-inquiry-email:${created.id}`] };
    const failed = await processEmailOutboxBatch(transport, 10, prismaUnscoped, selector);
    assert.equal(failed.retried, 1);
    await prismaUnscoped.emailOutbox.update({ where: { id: outbox[0]!.id }, data: { availableAt: new Date(0) } });
    const retried = await processEmailOutboxBatch(transport, 10, prismaUnscoped, selector);
    assert.equal(retried.sent, 1);
    assert.equal(delivered.length, 1);
    assert.equal(delivered[0]?.to, "billing-ops@example.test");
    assert.equal(delivered[0]?.interval, "YEAR");
    assert.equal(delivered[0]?.organization, input.organization);
    assert.equal("message" in delivered[0]!, false);
    assert.equal((await prismaUnscoped.emailOutbox.findMany({ where: { idempotencyKey: `enterprise-inquiry-email:${created.id}` } })).length, 1);
  } finally {
    if (previousRecipient === undefined) delete process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL; else process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = previousRecipient;
    if (previousFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previousFrontend;
    await shutdownDb();
  }
});

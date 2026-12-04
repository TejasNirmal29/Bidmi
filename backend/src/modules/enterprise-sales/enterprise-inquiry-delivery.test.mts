import assert from "node:assert/strict";
import test from "node:test";
import { createInquiryWithAdminNotifications } from "./repository.mts";
import { EmailTemplateSchema, processEmailOutboxBatch } from "../notification/email-outbox.mts";
import { createEmailOutboxTransport } from "../notification/email-outbox-transport.mts";

test("EmailTemplateSchema includes ENTERPRISE_INQUIRY_RECEIVED", () => {
  assert.equal(EmailTemplateSchema.safeParse("ENTERPRISE_INQUIRY_RECEIVED").success, true);
});

test("missing or invalid enterprise notification recipient fails before inquiry persistence", async () => {
  const previousRecipient = process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL;
  const previousFrontend = process.env.FRONTEND_URL;
  let persisted = 0;
  const tx = { enterpriseInquiry: { create: async () => { persisted += 1; throw new Error("should not reach persistence"); } } };
  delete process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL;
  await assert.rejects(createInquiryWithAdminNotifications(tx as never, { idempotencyKey: "test", organization: "Acme", contactName: "Buyer", email: "buyer@example.test", message: "Long enough message" } as never), /ENTERPRISE_SALES_NOTIFICATION_EMAIL/);
  process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = "invalid-recipient";
  await assert.rejects(createInquiryWithAdminNotifications(tx as never, { idempotencyKey: "test", organization: "Acme", contactName: "Buyer", email: "buyer@example.test", message: "Long enough message" } as never));
  assert.equal(persisted, 0);
  if (previousRecipient === undefined) delete process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL; else process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = previousRecipient;
  if (previousFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previousFrontend;
});

test("createInquiryWithAdminNotifications enqueues notification and outbox email with expected payload", async () => {
  const previousRecipient = process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL;
  const previousFrontend = process.env.FRONTEND_URL;
  process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = "billing-ops@example.test";
  process.env.FRONTEND_URL = "https://bidmi.example";
  const createdEmails: Array<{
    recipient: string;
    template: string;
    payload: Record<string, unknown>;
    idempotencyKey: string;
    organizationId: string | null;
  }> = [];

  const fakeInquiry = {
    id: "019ad3f0-a7e0-7000-8000-000000000099",
    organization: "Global Logistics Ltd",
    contactName: "Alex Mercer",
    email: "alex@globallogistics.example",
    phone: "+919876543219",
    message: "Requesting custom SSO integration and 500 vendor seats.",
    status: "NEW",
    createdAt: new Date("2026-11-17T14:30:00Z"),
  };

  const tx = {
    enterpriseInquiry: {
      create: async () => fakeInquiry,
    },
    user: {
      findMany: async () => [{ id: "superadmin-1" }],
    },
    notification: {
      createMany: async () => ({ count: 1 }),
    },
    emailOutbox: {
      createMany: async ({ data }: { data: typeof createdEmails }) => {
        createdEmails.push(...data);
        return { count: data.length };
      },
    },
  };

  const result = await createInquiryWithAdminNotifications(tx as never, {
    idempotencyKey: "test-inquiry-delivery-key-1",
    organization: fakeInquiry.organization,
    contactName: fakeInquiry.contactName,
    email: fakeInquiry.email,
    phone: fakeInquiry.phone,
    message: fakeInquiry.message,
    selectedPlan: "ENTERPRISE",
    interval: "YEAR",
  } as never);

  assert.equal(result.id, fakeInquiry.id);
  assert.equal(createdEmails.length, 1);
  const queued = createdEmails[0];
  assert.equal(queued?.recipient, "billing-ops@example.test");
  assert.equal(queued?.template, "ENTERPRISE_INQUIRY_RECEIVED");
  assert.equal(queued?.idempotencyKey, `enterprise-inquiry-email:${fakeInquiry.id}`);
  assert.deepEqual(queued?.payload, {
    inquiryId: fakeInquiry.id,
    organization: fakeInquiry.organization,
    contactName: fakeInquiry.contactName,
    email: fakeInquiry.email,
    phone: fakeInquiry.phone,
    selectedPlan: "ENTERPRISE",
    interval: "YEAR",
    inquiryUrl: "https://bidmi.example/platform/billing",
    submittedAt: "2026-11-17T14:30:00.000Z",
  });
  if (previousRecipient === undefined) delete process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL; else process.env.ENTERPRISE_SALES_NOTIFICATION_EMAIL = previousRecipient;
  if (previousFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previousFrontend;
});

test("enterprise inquiry outbox retries transient delivery through the actual transport adapter", async () => {
  const previousFrontend = process.env.FRONTEND_URL;
  process.env.FRONTEND_URL = "https://bidmi.example";
  const sentMessages: Array<Record<string, unknown>> = [];
  let deliveryAttempts = 0;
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
      deliveryAttempts += 1;
      if (deliveryAttempts === 1) throw new Error("synthetic transient delivery failure");
      sentMessages.push(message as unknown as Record<string, unknown>);
    },
  });
  const job = {
    id: "outbox-job-1", recipient: "billing-ops@example.test", template: "ENTERPRISE_INQUIRY_RECEIVED",
    payload: {
      inquiryId: "019ad3f0-a7e0-7000-8000-000000000099", organization: "Enterprise Corp",
      contactName: "John Smith", email: "john@enterprise.example", phone: "+911234567890",
      selectedPlan: "ENTERPRISE", interval: "MONTH",
      inquiryUrl: "https://bidmi.example/platform/billing/inquiries/019ad3f0-a7e0-7000-8000-000000000099",
      submittedAt: "2026-11-17T14:30:00.000Z",
    }, attempts: 1,
  };

  const fakeDb = {
    $transaction: async (fn: (tx: any) => Promise<any>) => {
      return fn({
        $queryRaw: async () => [{ ...job }],
      });
    },
    emailOutbox: {
      updateMany: async () => ({ count: 1 }),
    },
  };

  const totals = await processEmailOutboxBatch(transport, 10, fakeDb as never);
  assert.equal(totals.claimed, 1);
  assert.equal(totals.sent, 0);
  assert.equal(totals.failed, 0);
  assert.equal(totals.retried, 1);
  const retryTotals = await processEmailOutboxBatch(transport, 10, fakeDb as never);
  assert.equal(retryTotals.sent, 1);
  assert.equal(deliveryAttempts, 2);
  assert.equal(sentMessages.length, 1);
  assert.equal(sentMessages[0]?.to, "billing-ops@example.test");
  assert.equal(sentMessages[0]?.organization, "Enterprise Corp");
  assert.equal(sentMessages[0]?.inquiryUrl, job.payload.inquiryUrl);
  assert.equal("message" in sentMessages[0]!, false);
  if (previousFrontend === undefined) delete process.env.FRONTEND_URL; else process.env.FRONTEND_URL = previousFrontend;
});

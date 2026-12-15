import assert from "node:assert/strict";
import test from "node:test";
import { enqueueEmail } from "./email-outbox.mts";
import { createEmailOutboxTransport, type OutboxMailSender } from "./email-outbox-transport.mts";
import { EMAIL_TEMPLATE_REGISTRY, validateEmailTemplate, type EmailTemplateId } from "./email-template-system.mts";

function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const prev: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return fn().finally(() => {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

function createRecordingSender() {
  const sent: Array<{ kind: string; values: Record<string, unknown> }> = [];
  const sender: OutboxMailSender = {
    sendPasswordResetEmail: async (input) => { sent.push({ kind: "password-reset", values: input as unknown as Record<string, unknown> }); },
    sendRegistrationVerificationEmail: async (input) => { sent.push({ kind: "registration", values: input as unknown as Record<string, unknown> }); },
    sendAccountActivatedEmail: async (input) => { sent.push({ kind: "account-activated", values: input as unknown as Record<string, unknown> }); },
    sendBasicTrialWelcomeEmail: async (input) => { sent.push({ kind: "trial-welcome", values: input as unknown as Record<string, unknown> }); },
    sendBillingLifecycleEmail: async (input) => { sent.push({ kind: "billing", values: input as unknown as Record<string, unknown> }); },
    sendEnterpriseInquiryNotification: async (input) => { sent.push({ kind: "enterprise", values: input as unknown as Record<string, unknown> }); },
    sendAnnualPlanRequestNotification: async (input) => { sent.push({ kind: "annual-plan-request", values: input as unknown as Record<string, unknown> }); },
    sendVendorInviteEmail: async (input) => { sent.push({ kind: "vendor-invite", values: input as unknown as Record<string, unknown> }); },
    sendPurchaseOrderIssuedEmail: async (input) => { sent.push({ kind: "purchase-order", values: input as unknown as Record<string, unknown> }); },
    sendRfqInvitationEmail: async (input) => { sent.push({ kind: "rfq-invitation", values: input as unknown as Record<string, unknown> }); },
    sendRfqClosingSoonEmail: async (input) => { sent.push({ kind: "rfq-closing-soon", values: input as unknown as Record<string, unknown> }); },
  };
  return { sent, sender };
}

test("outbox transport dispatches all 17 EMAIL_TEMPLATE_REGISTRY templates", async () => {
  await withEnv(
    { FRONTEND_URL: "https://app.example.invalid", VENDOR_PORTAL_URL: "https://vendor.example.invalid", NODE_ENV: "test" },
    async () => {
      const { sent, sender } = createRecordingSender();
      const transport = createEmailOutboxTransport(sender);

      const cases: Array<{ template: EmailTemplateId; payload: Record<string, unknown> }> = [
        { template: "PASSWORD_RESET", payload: { name: "Ada", resetUrl: "https://app.example.invalid/reset?t=1", expiresInMinutes: 30 } },
        { template: "REGISTRATION_VERIFICATION", payload: { name: "Ada", verificationUrl: "https://app.example.invalid/verify?t=1", expiresInHours: 24 } },
        { template: "ACCOUNT_ACTIVATED", payload: { name: "Ada", organizationName: "Org", billingUrl: "https://app.example.invalid/billing" } },
        { template: "TRIAL_EXPIRED", payload: { trialStartsAt: "2026-12-04T00:00:00.000Z", trialEndsAt: "2027-01-03T00:00:00.000Z" } },
        {
          template: "BASIC_TRIAL_WELCOME",
          payload: {
            name: "Ada", organizationName: "Org", trialStartsAt: "2026-12-04T00:00:00.000Z", trialEndsAt: "2027-01-03T00:00:00.000Z",
            durationDays: 30, employeeLimit: 2, administratorLimit: 1, monthlyRfqLimit: 250, vendorLimit: null,
            procurementEnabled: true, procurementRequestLimit: null, paymentMethodRequired: false, automaticCharge: false,
            billingUrl: "https://app.example.invalid/billing",
          },
        },
        { template: "TRIAL_EXPIRY_REMINDER", payload: { daysRemaining: 3, trialStartsAt: "2026-12-04T00:00:00.000Z", trialEndsAt: "2027-01-03T00:00:00.000Z" } },
        { template: "SUBSCRIPTION_ACTIVATED", payload: {} },
        { template: "RENEWAL_SUCCEEDED", payload: { template: "RENEWAL_SUCCEEDED" } },
        { template: "PAYMENT_FAILED", payload: {} },
        { template: "SUBSCRIPTION_CANCELED", payload: {} },
        { template: "SUBSCRIPTION_EXPIRED", payload: {} },
        {
          template: "ENTERPRISE_INQUIRY_RECEIVED",
          payload: {
            inquiryId: "550e8400-e29b-41d4-a716-446655440000", organization: "Org", contactName: "Ada", email: "ada@example.invalid",
            phone: null, selectedPlan: "ENTERPRISE", interval: "YEAR", inquiryUrl: "https://app.example.invalid/platform/inquiries",
            submittedAt: "2026-12-04T00:00:00.000Z",
          },
        },
        {
          template: "ANNUAL_PLAN_REQUEST",
          payload: {
            requestId: "550e8400-e29b-41d4-a716-446655440001", organizationName: "Org", requesterName: "Ada",
            requesterEmail: "ada@example.invalid", planCode: "BUSINESS", interval: "YEAR", amountLabel: "INR 6,72,586.55",
            note: null, platformUrl: "https://app.example.invalid/platform/companies", submittedAt: "2026-12-15T10:00:00.000Z",
          },
        },
        {
          template: "VENDOR_INVITE",
          payload: {
            contactName: "Sam", organizationName: "Buyer Org", vendorTradingName: "Vendor Co", vendorCode: "V-001",
            loginEmail: "sam@example.invalid", setPasswordUrl: "https://vendor.example.invalid/set-pw?t=1",
            loginUrl: "https://vendor.example.invalid/login", portalHomeUrl: "https://vendor.example.invalid", expiresInMinutes: 60,
          },
        },
        {
          template: "PURCHASE_ORDER_ISSUED",
          payload: {
            poId: "550e8400-e29b-41d4-a716-446655440000", poCode: "PO-1", vendorName: "Vendor Co",
            rfqCode: "RFQ-1", rfqTitle: "Chairs", amountLabel: "₹100.00", portalUrl: "https://vendor.example.invalid/pos/1",
          },
        },
        {
          template: "RFQ_INVITATION",
          payload: { vendorName: "Vendor Co", rfqCode: "RFQ-1", rfqTitle: "Chairs", portalUrl: "https://vendor.example.invalid/rfqs/1" },
        },
        {
          template: "RFQ_CLOSING_SOON",
          payload: {
            vendorName: "Vendor Co", rfqCode: "RFQ-1", rfqTitle: "Chairs", portalUrl: "https://vendor.example.invalid/rfqs/1",
            submissionDeadlineLabel: "2026-12-05 18:00 IST", hoursRemainingLabel: "4 hours",
          },
        },
      ];

      assert.equal(cases.length, Object.keys(EMAIL_TEMPLATE_REGISTRY).length);
      for (const item of cases) {
        await transport({ to: "a@example.invalid", template: item.template, payload: item.payload });
      }
      assert.equal(sent.length, Object.keys(EMAIL_TEMPLATE_REGISTRY).length);
    },
  );
});

test("outbox transport rejects unknown keys, malformed payloads, and mismatched lifecycle discriminators", async () => {
  await withEnv({ FRONTEND_URL: "https://app.example.invalid", NODE_ENV: "test" }, async () => {
    const { sender } = createRecordingSender();
    const transport = createEmailOutboxTransport(sender);

    await assert.rejects(transport({ to: "a@example.invalid", template: "PAYMENT_FAILED", payload: { subscriptionId: "sub_123" } }));
    await assert.rejects(transport({ to: "a@example.invalid", template: "TRIAL_EXPIRED", payload: { template: "PAYMENT_FAILED" } }));
    await assert.rejects(transport({ to: "a@example.invalid", template: "ACCOUNT_ACTIVATED", payload: { name: "Ada", organizationName: "Org", billingUrl: "https://app.example.invalid/billing", extra: true } }));
    await assert.rejects(transport({ to: "a@example.invalid", template: "REGISTRATION_VERIFICATION", payload: { verificationUrl: "https://app.example.invalid/verify", expiresInHours: 24 } }));
    await assert.rejects(transport({ to: "a@example.invalid", template: "UNKNOWN_TEMPLATE", payload: {} }), /Unsupported email outbox template/);
  });
});

test("outbox transport enforces trusted HTTPS vs local loopback URL validation", async () => {
  const { sender } = createRecordingSender();
  const transport = createEmailOutboxTransport(sender);

  await withEnv({ FRONTEND_URL: "https://app.example.invalid", NODE_ENV: "development" }, async () => {
    await transport({ to: "a@example.invalid", template: "PASSWORD_RESET", payload: { name: "Ada", resetUrl: "http://localhost:5173/reset?t=1", expiresInMinutes: 15 } });
    await assert.rejects(transport({ to: "a@example.invalid", template: "PASSWORD_RESET", payload: { name: "Ada", resetUrl: "https://evil.example/reset?t=1", expiresInMinutes: 15 } }), /origin is not configured/);
    await assert.rejects(transport({ to: "a@example.invalid", template: "REGISTRATION_VERIFICATION", payload: { name: "Ada", verificationUrl: "http://evil.example/verify", expiresInHours: 24 } }), /HTTPS/);
  });

  await withEnv({ FRONTEND_URL: "https://app.example.invalid", NODE_ENV: "production" }, async () => {
    await assert.rejects(transport({ to: "a@example.invalid", template: "PASSWORD_RESET", payload: { name: "Ada", resetUrl: "http://localhost:5173/reset?t=1", expiresInMinutes: 15 } }), /HTTPS/);
  });
});

test("Iravya PO email round-trips base64 attachment to Buffer and direct Buffer validation remains valid", async () => {
  const { sent, sender } = createRecordingSender();
  const transport = createEmailOutboxTransport(sender);

  await transport({
    to: "vendor@example.invalid",
    template: "PURCHASE_ORDER_ISSUED",
    payload: {
      poId: "550e8400-e29b-41d4-a716-446655440000",
      poCode: "IRV-PO-1",
      vendorName: "Synthetic Vendor",
      rfqCode: "IRV-1",
      rfqTitle: "Chairs",
      amountLabel: "₹1,180.00",
      origin: "IRAVYA",
      attachment: { filename: "IRV-PO-1.pdf", contentType: "application/pdf", contentBase64: Buffer.from("%PDF-1.4 synthetic").toString("base64") },
    },
  });

  const delivered = sent[0]?.values;
  assert.equal(delivered?.to, "vendor@example.invalid");
  assert.equal(delivered?.attachment, undefined);
  const attachments = delivered?.attachments as Array<{ filename: string; content: Buffer; contentType?: string }>;
  assert.equal(attachments[0]?.filename, "IRV-PO-1.pdf");
  assert.equal(attachments[0]?.contentType, "application/pdf");
  assert.equal(attachments[0]?.content.toString(), "%PDF-1.4 synthetic");

  const direct = validateEmailTemplate("PURCHASE_ORDER_ISSUED", {
    to: "vendor@example.invalid",
    poCode: "IRV-PO-1",
    vendorName: "Synthetic Vendor",
    rfqCode: "IRV-1",
    rfqTitle: "Chairs",
    amountLabel: "₹1,180.00",
    origin: "IRAVYA",
    attachments: [{ filename: "IRV-PO-1.pdf", content: Buffer.from("%PDF-1.4 direct"), contentType: "application/pdf" }],
  });
  assert.equal(direct.attachments?.[0]?.content.toString(), "%PDF-1.4 direct");
});

test("enqueueEmail validates billing lifecycle payloads and rejects unsupported keys", async () => {
  const calls: Array<{ data: unknown[] }> = [];
  const mockTx = {
    emailOutbox: {
      createMany: async (args: { data: unknown[] }) => { calls.push(args); return { count: 1 }; },
      findUnique: async () => null,
    },
  } as unknown as Parameters<typeof enqueueEmail>[0];

  const res = await enqueueEmail(mockTx, {
    organizationId: "org-1",
    recipient: "Billing@Example.invalid",
    template: "TRIAL_EXPIRY_REMINDER",
    payload: { template: "TRIAL_EXPIRY_REMINDER", daysRemaining: 7, trialStartsAt: "2026-12-04T00:00:00.000Z" },
    idempotencyKey: "trial-expiry-reminder:sub-1:7",
  });
  assert.deepEqual(res, { created: true });
  assert.equal(calls.length, 1);

  await assert.rejects(enqueueEmail(mockTx, {
    organizationId: "org-1",
    recipient: "billing@example.invalid",
    template: "PAYMENT_FAILED",
    payload: { subscriptionId: "sub-1" },
    idempotencyKey: "billing-transition:k:PAYMENT_FAILED",
  }));
});

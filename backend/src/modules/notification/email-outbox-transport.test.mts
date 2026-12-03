import assert from "node:assert/strict";
import test from "node:test";
import { createEmailOutboxTransport } from "./email-outbox-transport.mts";

test("outbox transport dispatches registration and lifecycle templates through injected mailer", async () => {
  const sent: Array<{ kind: string; values: Record<string, unknown> }> = [];
  const transport = createEmailOutboxTransport({
    sendRegistrationVerificationEmail: async (input) => { sent.push({ kind: "registration", values: input }); },
    sendBillingLifecycleEmail: async (input) => { sent.push({ kind: "billing", values: input }); },
    sendPurchaseOrderIssuedEmail: async (input) => { sent.push({ kind: "purchase-order", values: input }); },
    sendEnterpriseInquiryNotification: async (input) => { sent.push({ kind: "enterprise", values: input }); },
  });
  await transport({ to: "a@example.invalid", template: "REGISTRATION_VERIFICATION", payload: { name: "Synthetic", verificationUrl: "https://example.invalid/verify?token=synthetic", expiresInHours: 24 } });
  await transport({ to: "a@example.invalid", template: "PAYMENT_FAILED", payload: { subscriptionId: "sub_synthetic" } });
  await transport({ to: "a@example.invalid", template: "TRIAL_EXPIRY_REMINDER", payload: { daysRemaining: 3 } });
  await transport({ to: "a@example.invalid", template: "PURCHASE_ORDER_ISSUED", payload: { poId: "550e8400-e29b-41d4-a716-446655440000", poCode: "PO-TEST-1", vendorName: "Synthetic Vendor", rfqCode: "IRV-TEST-1", rfqTitle: "Desk", amountLabel: "₹1.00", portalUrl: "https://bidmi.example/vendor/purchase-orders/550e8400-e29b-41d4-a716-446655440000" } });
  assert.equal(sent[0]?.kind, "registration");
  assert.equal(sent[0]?.values.verificationUrl, "https://example.invalid/verify?token=synthetic");
  assert.deepEqual(sent[1], { kind: "billing", values: { to: "a@example.invalid", template: "PAYMENT_FAILED" } });
  assert.deepEqual(sent[2], { kind: "billing", values: { to: "a@example.invalid", template: "TRIAL_EXPIRY_REMINDER", daysRemaining: 3 } });
  assert.deepEqual(sent[3], { kind: "purchase-order", values: { to: "a@example.invalid", poId: "550e8400-e29b-41d4-a716-446655440000", poCode: "PO-TEST-1", vendorName: "Synthetic Vendor", rfqCode: "IRV-TEST-1", rfqTitle: "Desk", amountLabel: "₹1.00", portalUrl: "https://bidmi.example/vendor/purchase-orders/550e8400-e29b-41d4-a716-446655440000" } });
});

test("outbox registration transport rejects malformed or non-HTTPS verification links", async () => {
  const transport = createEmailOutboxTransport({
    sendRegistrationVerificationEmail: async () => {},
    sendBillingLifecycleEmail: async () => {},
    sendPurchaseOrderIssuedEmail: async () => {},
    sendEnterpriseInquiryNotification: async () => {},
  });
  await assert.rejects(transport({ to: "a@example.invalid", template: "REGISTRATION_VERIFICATION", payload: { name: "Synthetic", verificationUrl: "http://evil.example/verify", expiresInHours: 24 } }), /HTTPS/);
  await assert.rejects(transport({ to: "a@example.invalid", template: "REGISTRATION_VERIFICATION", payload: { verificationUrl: "https://example.invalid", expiresInHours: 24 } }), /name/);
});

test("Iravya PO email carries the PDF attachment and no Vendor Portal URL", async () => {
  let delivered: Record<string, unknown> | undefined;
  const transport = createEmailOutboxTransport({
    sendRegistrationVerificationEmail: async () => {},
    sendBillingLifecycleEmail: async () => {},
    sendPurchaseOrderIssuedEmail: async (input) => { delivered = input as unknown as Record<string, unknown>; },
    sendEnterpriseInquiryNotification: async () => {},
  });
  await transport({ to: "vendor@example.invalid", template: "PURCHASE_ORDER_ISSUED", payload: {
    poId: "550e8400-e29b-41d4-a716-446655440000", poCode: "IRV-PO-1", vendorName: "Synthetic Vendor",
    rfqCode: "IRV-1", rfqTitle: "Chairs", amountLabel: "₹1,180.00", origin: "IRAVYA",
    attachment: { filename: "IRV-PO-1.pdf", contentType: "application/pdf", contentBase64: Buffer.from("%PDF-1.4 synthetic").toString("base64") },
  } });
  assert.equal(delivered?.to, "vendor@example.invalid");
  assert.equal(delivered?.origin, "IRAVYA");
  assert.equal(delivered?.portalUrl, undefined);
  const attachments = delivered?.attachments as Array<{ filename: string; content: Buffer; contentType: string }>;
  assert.equal(attachments[0]?.filename, "IRV-PO-1.pdf");
  assert.equal(attachments[0]?.contentType, "application/pdf");
  assert.equal(attachments[0]?.content.toString(), "%PDF-1.4 synthetic");
});

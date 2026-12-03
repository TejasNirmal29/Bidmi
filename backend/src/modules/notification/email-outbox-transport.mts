import { z } from "zod";
import type { EmailTransport } from "./email-outbox.mts";

const registrationPayload = z.object({ name: z.string().trim().min(1).max(200), verificationUrl: z.string().url(), expiresInHours: z.number().int().positive().max(168) }).strict();
const billingLifecycleTemplate = z.enum(["TRIAL_EXPIRED", "TRIAL_EXPIRY_REMINDER", "SUBSCRIPTION_ACTIVATED", "RENEWAL_SUCCEEDED", "PAYMENT_FAILED", "SUBSCRIPTION_CANCELED", "SUBSCRIPTION_EXPIRED"]);
const trialReminderPayload = z.object({ daysRemaining: z.union([z.literal(1), z.literal(3), z.literal(7)]) }).strict();
const enterpriseInquiryPayload = z.object({
  inquiryId: z.string().uuid(), organization: z.string().trim().min(2).max(160),
  contactName: z.string().trim().min(2).max(120), email: z.string().email().max(254),
  phone: z.string().max(40).nullable(), selectedPlan: z.enum(["BASIC", "BUSINESS", "ENTERPRISE"]),
  interval: z.enum(["MONTH", "YEAR"]), inquiryUrl: z.string().url(), submittedAt: z.string().datetime(),
}).strict();
const purchaseOrderBase = z.object({
  poId: z.string().uuid(), poCode: z.string().trim().min(1).max(40), vendorName: z.string().trim().min(1).max(200),
  organizationName: z.string().trim().max(200).optional(), rfqCode: z.string().trim().max(80), rfqTitle: z.string().trim().max(200),
  amountLabel: z.string().trim().min(1).max(80),
}).strict();
const purchaseOrderPayload = z.union([
  purchaseOrderBase.extend({ origin: z.literal("IRAVYA"), attachment: z.object({ filename: z.string().trim().min(1).max(200), contentType: z.literal("application/pdf"), contentBase64: z.string().min(1).max(12_000_000) }).strict() }).strict(),
  purchaseOrderBase.extend({ origin: z.enum(["LIVE", "LEGACY"]).optional(), portalUrl: z.string().url() }).strict(),
]);

export interface OutboxMailSender {
  sendRegistrationVerificationEmail(input: { to: string; name: string; verificationUrl: string; expiresInHours: number }): Promise<void>;
  sendBillingLifecycleEmail(input: { to: string; template: "TRIAL_EXPIRED" | "TRIAL_EXPIRY_REMINDER" | "SUBSCRIPTION_ACTIVATED" | "RENEWAL_SUCCEEDED" | "PAYMENT_FAILED" | "SUBSCRIPTION_CANCELED" | "SUBSCRIPTION_EXPIRED"; daysRemaining?: 1 | 3 | 7 }): Promise<void>;
  sendPurchaseOrderIssuedEmail(input: { to: string; poCode: string; vendorName: string; organizationName?: string; rfqCode: string; rfqTitle: string; amountLabel: string; portalUrl?: string; origin?: "IRAVYA" | "LIVE" | "LEGACY"; attachments?: Array<{ filename: string; content: Buffer; contentType: string }> }): Promise<void>;
  sendEnterpriseInquiryNotification(input: { to: string; inquiryId: string; organization: string; contactName: string; email: string; phone: string | null; selectedPlan: "BASIC" | "BUSINESS" | "ENTERPRISE"; interval: "MONTH" | "YEAR"; inquiryUrl: string; submittedAt: string }): Promise<void>;
}

/** Maps only known outbox templates to mailer methods; payloads are never logged. */
export function createEmailOutboxTransport(sender: OutboxMailSender): EmailTransport {
  return async ({ to, template, payload }) => {
    if (template === "REGISTRATION_VERIFICATION") {
      const parsed = registrationPayload.parse(payload);
      const url = new URL(parsed.verificationUrl);
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname))) {
        throw new TypeError("Verification URL must use HTTPS except on loopback");
      }
      if (url.username || url.password) throw new TypeError("Verification URL cannot contain credentials");
      await sender.sendRegistrationVerificationEmail({ to, ...parsed });
      return;
    }
    if (template === "PURCHASE_ORDER_ISSUED") {
      const parsed = purchaseOrderPayload.parse(payload);
      if (parsed.origin === "IRAVYA") {
        const { attachment: rawAttachment, ...mail } = parsed;
        const { contentBase64, ...attachment } = rawAttachment;
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(contentBase64)) throw new TypeError("Purchase order PDF payload is invalid");
        await sender.sendPurchaseOrderIssuedEmail({ to, ...mail, attachments: [{ ...attachment, content: Buffer.from(contentBase64, "base64") }] });
        return;
      }
      const url = new URL(parsed.portalUrl);
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname))) throw new TypeError("Purchase order link must use HTTPS except on loopback");
      if (url.username || url.password) throw new TypeError("Purchase order link cannot contain credentials");
      await sender.sendPurchaseOrderIssuedEmail({ to, ...parsed });
      return;
    }
    if (template === "ENTERPRISE_INQUIRY_RECEIVED") {
      const parsed = enterpriseInquiryPayload.parse(payload);
      const url = new URL(parsed.inquiryUrl);
      if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1", "::1"].includes(url.hostname))) throw new TypeError("Enterprise inquiry link must use HTTPS except on loopback");
      if (url.username || url.password) throw new TypeError("Enterprise inquiry link cannot contain credentials");
      await sender.sendEnterpriseInquiryNotification({ to, ...parsed });
      return;
    }
    const lifecycleTemplate = billingLifecycleTemplate.safeParse(template);
    if (!lifecycleTemplate.success) throw new TypeError("Unsupported email outbox template");
    if (lifecycleTemplate.data === "TRIAL_EXPIRY_REMINDER") {
      const parsed = trialReminderPayload.parse(payload);
      await sender.sendBillingLifecycleEmail({ to, template: lifecycleTemplate.data, daysRemaining: parsed.daysRemaining });
      return;
    }
    await sender.sendBillingLifecycleEmail({ to, template: lifecycleTemplate.data });
  };
}

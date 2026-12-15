import { EmailTemplateSchema, type EmailTransport } from "./email-outbox.mts";
import {
  assertTrustedEmailUrl,
  validateOutboxPayload,
  type EmailTemplatePayload,
} from "./email-template-system.mts";

export interface OutboxMailSender {
  sendPasswordResetEmail(input: EmailTemplatePayload<"PASSWORD_RESET">): Promise<void>;
  sendRegistrationVerificationEmail(input: EmailTemplatePayload<"REGISTRATION_VERIFICATION">): Promise<void>;
  sendAccountActivatedEmail(input: EmailTemplatePayload<"ACCOUNT_ACTIVATED">): Promise<void>;
  sendBasicTrialWelcomeEmail(input: EmailTemplatePayload<"BASIC_TRIAL_WELCOME">): Promise<void>;
  sendBillingLifecycleEmail(input: {
    to: string;
    template:
      | "TRIAL_EXPIRED"
      | "TRIAL_EXPIRY_REMINDER"
      | "SUBSCRIPTION_ACTIVATED"
      | "RENEWAL_SUCCEEDED"
      | "PAYMENT_FAILED"
      | "SUBSCRIPTION_CANCELED"
      | "SUBSCRIPTION_EXPIRED";
    daysRemaining?: 1 | 3 | 7;
    trialStartsAt?: string;
    trialEndsAt?: string;
  }): Promise<void>;
  sendEnterpriseInquiryNotification(input: EmailTemplatePayload<"ENTERPRISE_INQUIRY_RECEIVED">): Promise<void>;
  sendAnnualPlanRequestNotification?(input: EmailTemplatePayload<"ANNUAL_PLAN_REQUEST">): Promise<void>;
  sendVendorInviteEmail(input: EmailTemplatePayload<"VENDOR_INVITE">): Promise<void>;
  sendPurchaseOrderIssuedEmail(input: {
    to: string;
    cc?: string | string[];
    poId?: string;
    poCode: string;
    vendorName: string;
    organizationName?: string;
    rfqCode: string;
    rfqTitle: string;
    amountLabel: string;
    portalUrl?: string;
    origin?: "IRAVYA" | "LIVE" | "LEGACY";
    attachments?: Array<{ filename: string; content: Buffer; contentType?: string }>;
  }): Promise<void>;
  sendRfqInvitationEmail(input: EmailTemplatePayload<"RFQ_INVITATION">): Promise<void>;
  sendRfqClosingSoonEmail(input: EmailTemplatePayload<"RFQ_CLOSING_SOON">): Promise<void>;
}

const BASE64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

/** Maps only known outbox templates to mailer methods; payloads are never logged. */
export function createEmailOutboxTransport(sender: OutboxMailSender): EmailTransport {
  return async ({ to, template: rawTemplate, payload }) => {
    const parsedTemplate = EmailTemplateSchema.safeParse(rawTemplate);
    if (!parsedTemplate.success) throw new TypeError("Unsupported email outbox template");
    const template = parsedTemplate.data;

    switch (template) {
      case "PASSWORD_RESET": {
        const parsed = validateOutboxPayload("PASSWORD_RESET", to, payload);
        assertTrustedEmailUrl(parsed.resetUrl);
        if (parsed.loginUrl) assertTrustedEmailUrl(parsed.loginUrl);
        await sender.sendPasswordResetEmail(parsed);
        return;
      }
      case "REGISTRATION_VERIFICATION": {
        const parsed = validateOutboxPayload("REGISTRATION_VERIFICATION", to, payload);
        assertTrustedEmailUrl(parsed.verificationUrl);
        await sender.sendRegistrationVerificationEmail(parsed);
        return;
      }
      case "ACCOUNT_ACTIVATED": {
        const parsed = validateOutboxPayload("ACCOUNT_ACTIVATED", to, payload);
        assertTrustedEmailUrl(parsed.billingUrl);
        await sender.sendAccountActivatedEmail(parsed);
        return;
      }
      case "BASIC_TRIAL_WELCOME": {
        const parsed = validateOutboxPayload("BASIC_TRIAL_WELCOME", to, payload);
        assertTrustedEmailUrl(parsed.billingUrl);
        await sender.sendBasicTrialWelcomeEmail(parsed);
        return;
      }
      case "ENTERPRISE_INQUIRY_RECEIVED": {
        const parsed = validateOutboxPayload("ENTERPRISE_INQUIRY_RECEIVED", to, payload);
        assertTrustedEmailUrl(parsed.inquiryUrl);
        await sender.sendEnterpriseInquiryNotification(parsed);
        return;
      }
      case "ANNUAL_PLAN_REQUEST": {
        const parsed = validateOutboxPayload("ANNUAL_PLAN_REQUEST", to, payload);
        assertTrustedEmailUrl(parsed.platformUrl);
        if (!sender.sendAnnualPlanRequestNotification) {
          throw new TypeError("Annual plan request mail sender is not configured");
        }
        await sender.sendAnnualPlanRequestNotification(parsed);
        return;
      }
      case "VENDOR_INVITE": {
        const parsed = validateOutboxPayload("VENDOR_INVITE", to, payload);
        assertTrustedEmailUrl(parsed.setPasswordUrl);
        assertTrustedEmailUrl(parsed.loginUrl);
        assertTrustedEmailUrl(parsed.portalHomeUrl);
        await sender.sendVendorInviteEmail(parsed);
        return;
      }
      case "PURCHASE_ORDER_ISSUED": {
        const parsed = validateOutboxPayload("PURCHASE_ORDER_ISSUED", to, payload);
        if (parsed.portalUrl) assertTrustedEmailUrl(parsed.portalUrl);
        if (parsed.attachment) {
          const { attachment: rawAttachment, ...mail } = parsed;
          const { contentBase64, ...attachment } = rawAttachment;
          if (!BASE64_RE.test(contentBase64)) throw new TypeError("Purchase order PDF payload is invalid");
          await sender.sendPurchaseOrderIssuedEmail({
            ...mail,
            attachments: [{ ...attachment, content: Buffer.from(contentBase64, "base64") }],
          });
          return;
        }
        await sender.sendPurchaseOrderIssuedEmail(parsed);
        return;
      }
      case "RFQ_INVITATION": {
        const parsed = validateOutboxPayload("RFQ_INVITATION", to, payload);
        assertTrustedEmailUrl(parsed.portalUrl);
        if (parsed.loginUrl) assertTrustedEmailUrl(parsed.loginUrl);
        await sender.sendRfqInvitationEmail(parsed);
        return;
      }
      case "RFQ_CLOSING_SOON": {
        const parsed = validateOutboxPayload("RFQ_CLOSING_SOON", to, payload);
        assertTrustedEmailUrl(parsed.portalUrl);
        if (parsed.loginUrl) assertTrustedEmailUrl(parsed.loginUrl);
        await sender.sendRfqClosingSoonEmail(parsed);
        return;
      }
      case "TRIAL_EXPIRED":
      case "TRIAL_EXPIRY_REMINDER":
      case "SUBSCRIPTION_ACTIVATED":
      case "RENEWAL_SUCCEEDED":
      case "PAYMENT_FAILED":
      case "SUBSCRIPTION_CANCELED":
      case "SUBSCRIPTION_EXPIRED": {
        const parsed = validateOutboxPayload(template, to, payload);
        await sender.sendBillingLifecycleEmail(parsed);
        return;
      }
    }
  };
}

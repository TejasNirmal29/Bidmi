import { z } from "zod";

const recipient = z.union([z.string().trim().email().max(254), z.array(z.string().trim().email().max(254)).min(1).max(100)]);
const optionalRecipients = z.union([z.string().trim().email().max(254), z.array(z.string().trim().email().max(254)).min(1).max(100)]).optional();
const shortText = (max: number) => z.string().trim().min(1).max(max);
const safeUrl = z.string().trim().url().max(2048);

export const EMAIL_TEMPLATE_REGISTRY = {
  PASSWORD_RESET: { category: "Authentication", source: "auth/password-reset", requiredVariables: ["name", "resetUrl", "expiresInMinutes"] as const, schema: z.object({ to: recipient, name: shortText(200), resetUrl: safeUrl, expiresInMinutes: z.number().int().positive().max(1440), portalLabel: shortText(80).optional(), loginUrl: safeUrl.optional() }).strict() },
  REGISTRATION_VERIFICATION: { category: "Authentication", source: "auth/customer-registration", requiredVariables: ["name", "verificationUrl", "expiresInHours"] as const, schema: z.object({ to: recipient, name: shortText(200), verificationUrl: safeUrl, expiresInHours: z.number().int().positive().max(168) }).strict() },
  ACCOUNT_ACTIVATED: { category: "Onboarding", source: "auth/customer-registration.verify", requiredVariables: ["name", "organizationName", "billingUrl"] as const, schema: z.object({ to: recipient, name: shortText(200), organizationName: shortText(200), billingUrl: safeUrl }).strict() },
  TRIAL_EXPIRED: { category: "Billing and trial", source: "billing.repository.commitTransition", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("TRIAL_EXPIRED"), trialStartsAt: z.string().datetime().optional(), trialEndsAt: z.string().datetime().optional() }).strict() },
  BASIC_TRIAL_WELCOME: { category: "Billing and trial", source: "auth/customer-registration.verify", requiredVariables: ["name", "organizationName", "trialStartsAt", "trialEndsAt", "durationDays", "employeeLimit", "administratorLimit", "monthlyRfqLimit", "vendorLimit", "procurementEnabled", "procurementRequestLimit", "paymentMethodRequired", "automaticCharge", "billingUrl"] as const, schema: z.object({ to: recipient, name: shortText(200), organizationName: shortText(200), trialStartsAt: z.string().datetime(), trialEndsAt: z.string().datetime(), durationDays: z.literal(30), employeeLimit: z.number().int().nonnegative().max(10000).nullable(), administratorLimit: z.number().int().nonnegative().max(10000).nullable(), monthlyRfqLimit: z.number().int().nonnegative().max(1000000).nullable(), vendorLimit: z.number().int().positive().nullable(), procurementEnabled: z.boolean(), procurementRequestLimit: z.number().int().positive().nullable(), paymentMethodRequired: z.literal(false), automaticCharge: z.literal(false), billingUrl: safeUrl }).strict() },
  TRIAL_EXPIRY_REMINDER: { category: "Billing and trial", source: "billingTrialExpiry.job", requiredVariables: ["daysRemaining"] as const, schema: z.object({ to: recipient, template: z.literal("TRIAL_EXPIRY_REMINDER"), daysRemaining: z.union([z.literal(1), z.literal(3), z.literal(7)]), trialStartsAt: z.string().datetime().optional(), trialEndsAt: z.string().datetime().optional() }).strict() },
  SUBSCRIPTION_ACTIVATED: { category: "Billing and trial", source: "billing.webhook-synchronizer", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("SUBSCRIPTION_ACTIVATED") }).strict() },
  RENEWAL_SUCCEEDED: { category: "Billing and trial", source: "billing.webhook-synchronizer", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("RENEWAL_SUCCEEDED") }).strict() },
  PAYMENT_FAILED: { category: "Billing and trial", source: "billing.webhook-synchronizer", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("PAYMENT_FAILED") }).strict() },
  SUBSCRIPTION_CANCELED: { category: "Billing and trial", source: "billing.webhook-synchronizer", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("SUBSCRIPTION_CANCELED") }).strict() },
  SUBSCRIPTION_EXPIRED: { category: "Billing and trial", source: "billing.webhook-synchronizer", requiredVariables: [] as const, schema: z.object({ to: recipient, template: z.literal("SUBSCRIPTION_EXPIRED") }).strict() },
  ENTERPRISE_INQUIRY_RECEIVED: { category: "Platform administration", source: "enterprise-sales/repository", requiredVariables: ["inquiryId", "organization", "contactName", "email", "selectedPlan", "interval", "inquiryUrl", "submittedAt"] as const, schema: z.object({ to: recipient, inquiryId: z.string().uuid(), organization: shortText(160), contactName: shortText(120), email: z.string().email().max(254), phone: z.string().max(40).nullable(), selectedPlan: z.enum(["BASIC", "BUSINESS", "ENTERPRISE"]), interval: z.enum(["MONTH", "YEAR"]), inquiryUrl: safeUrl, submittedAt: z.string().datetime() }).strict() },
  ANNUAL_PLAN_REQUEST: { category: "Platform administration", source: "billing/annual-plan-request", requiredVariables: ["requestId", "organizationName", "requesterName", "requesterEmail", "planCode", "interval", "amountLabel", "platformUrl", "submittedAt"] as const, schema: z.object({ to: recipient, requestId: z.string().uuid(), organizationName: shortText(200), requesterName: shortText(160), requesterEmail: z.string().email().max(254), planCode: z.enum(["BUSINESS", "ENTERPRISE"]), interval: z.literal("YEAR"), amountLabel: shortText(80), note: shortText(500).nullable(), platformUrl: safeUrl, submittedAt: z.string().datetime() }).strict() },
  VENDOR_INVITE: { category: "Vendor access", source: "auth/password-reset + vendor/service", requiredVariables: ["contactName", "organizationName", "vendorTradingName", "vendorCode", "loginEmail", "setPasswordUrl", "loginUrl", "portalHomeUrl", "expiresInMinutes"] as const, schema: z.object({ to: recipient, contactName: shortText(200), organizationName: shortText(200), vendorTradingName: shortText(200), vendorCode: shortText(80), loginEmail: z.string().email().max(254), setPasswordUrl: safeUrl, loginUrl: safeUrl, portalHomeUrl: safeUrl, expiresInMinutes: z.number().int().positive().max(1440), invitedByName: shortText(200).optional() }).strict() },
  PURCHASE_ORDER_ISSUED: { category: "Purchase orders", source: "purchase-order/repository", requiredVariables: ["poCode", "vendorName", "rfqCode", "rfqTitle", "amountLabel"] as const, schema: z.object({ to: recipient, cc: optionalRecipients, poId: z.string().uuid().optional(), vendorName: shortText(200), organizationName: shortText(200).optional(), poCode: shortText(80), rfqCode: z.string().max(100), rfqTitle: z.string().max(200), amountLabel: shortText(80), portalUrl: safeUrl.optional(), origin: z.enum(["IRAVYA", "LIVE", "LEGACY"]).optional(), attachment: z.object({ filename: shortText(200), contentType: z.literal("application/pdf"), contentBase64: z.string().min(1).max(12_000_000) }).strict().optional(), attachments: z.array(z.object({ filename: shortText(200), content: z.instanceof(Buffer), contentType: z.string().max(120).optional() }).strict()).max(5).optional() }).strict() },
  RFQ_INVITATION: { category: "RFQ", source: "shared/code-generators", requiredVariables: ["vendorName", "rfqCode", "rfqTitle", "portalUrl"] as const, schema: z.object({ to: recipient, cc: optionalRecipients, vendorName: shortText(200), organizationName: shortText(200).optional(), rfqCode: shortText(100), rfqTitle: shortText(200), portalUrl: safeUrl, loginUrl: safeUrl.optional(), submissionDeadlineLabel: shortText(120).optional() }).strict() },
  RFQ_CLOSING_SOON: { category: "RFQ reminders", source: "jobs/closingReminder.job", requiredVariables: ["vendorName", "rfqCode", "rfqTitle", "portalUrl", "submissionDeadlineLabel", "hoursRemainingLabel"] as const, schema: z.object({ to: recipient, cc: optionalRecipients, vendorName: shortText(200), organizationName: shortText(200).optional(), rfqCode: shortText(100), rfqTitle: shortText(200), portalUrl: safeUrl, loginUrl: safeUrl.optional(), submissionDeadlineLabel: shortText(120), hoursRemainingLabel: shortText(80) }).strict() },
} as const;

export type EmailTemplateId = keyof typeof EMAIL_TEMPLATE_REGISTRY;
export type EmailTemplatePayload<K extends EmailTemplateId> = z.infer<(typeof EMAIL_TEMPLATE_REGISTRY)[K]["schema"]>;
export type EmailOutboxPayload<K extends EmailTemplateId> = K extends EmailTemplateId
  ? Omit<EmailTemplatePayload<K>, "to"> & { to: string }
  : never;

export function validateEmailTemplate<K extends EmailTemplateId>(template: K, input: unknown): EmailTemplatePayload<K> {
  return EMAIL_TEMPLATE_REGISTRY[template].schema.parse(input) as EmailTemplatePayload<K>;
}

const LIFECYCLE_TEMPLATES = new Set<EmailTemplateId>([
  "TRIAL_EXPIRED",
  "TRIAL_EXPIRY_REMINDER",
  "SUBSCRIPTION_ACTIVATED",
  "RENEWAL_SUCCEEDED",
  "PAYMENT_FAILED",
  "SUBSCRIPTION_CANCELED",
  "SUBSCRIPTION_EXPIRED",
]);

export function validateOutboxPayload<K extends EmailTemplateId>(
  template: K,
  to: string,
  payload: Record<string, unknown>,
): EmailOutboxPayload<K> {
  const input = LIFECYCLE_TEMPLATES.has(template)
    ? { template, ...payload, to }
    : { ...payload, to };
  return validateEmailTemplate(template, input) as EmailOutboxPayload<K>;
}

const templateSubject = {
  PASSWORD_RESET: () => "Reset your BID MI password",
  REGISTRATION_VERIFICATION: () => "Verify your email address | BID MI",
  ACCOUNT_ACTIVATED: () => "Welcome to BID MI — Your account is ready",
  BASIC_TRIAL_WELCOME: () => "Welcome to BID MI — Let's get started",
  TRIAL_EXPIRED: () => "Your BID MI free trial has ended",
  TRIAL_EXPIRY_REMINDER: (data: Record<string, unknown>) => `Your BID MI free trial ends in ${String(data.daysRemaining)} day${data.daysRemaining === 1 ? "" : "s"}`,
  SUBSCRIPTION_ACTIVATED: () => "Your BID MI subscription is active",
  RENEWAL_SUCCEEDED: () => "BID MI subscription renewal recorded",
  PAYMENT_FAILED: () => "Payment needs attention | BID MI",
  SUBSCRIPTION_CANCELED: () => "Your BID MI subscription was cancelled",
  SUBSCRIPTION_EXPIRED: () => "Your BID MI subscription has ended",
  ENTERPRISE_INQUIRY_RECEIVED: (data: Record<string, unknown>) => `Enterprise inquiry ${String(data.inquiryId)} | BID MI`,
  ANNUAL_PLAN_REQUEST: (data: Record<string, unknown>) => `Annual ${String(data.planCode)} plan request — ${String(data.organizationName)} | BID MI`,
  VENDOR_INVITE: (data: Record<string, unknown>) => `You're invited to join ${String(data.organizationName)} on BID MI`,
  PURCHASE_ORDER_ISSUED: (data: Record<string, unknown>) => `Purchase Order ${String(data.poCode)} | BID MI`,
  RFQ_INVITATION: (data: Record<string, unknown>) => `New RFQ invitation — ${String(data.rfqCode)} | BID MI`,
  RFQ_CLOSING_SOON: (data: Record<string, unknown>) => `RFQ closing soon — ${String(data.rfqCode)} | BID MI`,
} satisfies Record<EmailTemplateId, (data: Record<string, unknown>) => string>;

export function emailTemplateSubject<K extends EmailTemplateId>(template: K, input: unknown): string {
  const validated = validateEmailTemplate(template, input) as Record<string, unknown>;
  const subject = templateSubject[template](validated);
  assertSafeEmailSubject(subject);
  return subject;
}

export function escapeEmailHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#39;");
}

export function assertTrustedEmailUrl(value: string): string {
  const url = new URL(value);
  if (url.protocol === "mailto:") {
    const address = url.pathname;
    if (url.search || url.hash || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) throw new TypeError("Email mailto link is invalid");
    return url.toString();
  }
  if (url.username || url.password) throw new TypeError("Email action URL cannot contain credentials");
  const loopback = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && loopback && url.protocol === "http:")) {
    throw new TypeError("Email action URL must use HTTPS except on local development loopback");
  }
  const configuredOrigins = [process.env.FRONTEND_URL, process.env.VENDOR_PORTAL_URL]
    .filter((candidate): candidate is string => Boolean(candidate?.trim()))
    .map((candidate) => { try { return new URL(candidate).origin; } catch { return ""; } })
    .filter(Boolean);
  if (!configuredOrigins.includes(url.origin) && !(process.env.NODE_ENV !== "production" && loopback)) {
    throw new TypeError("Email action URL origin is not configured for the application");
  }
  return url.toString();
}

export function assertSafeEmailSubject(subject: string): void {
  if (!subject.trim() || subject.length > 255 || /[\r\n\u0000-\u001f\u007f]/.test(subject)) {
    throw new TypeError("Email subject is invalid");
  }
}

export function emailLogoUrl(): string | null {
  const frontend = process.env.FRONTEND_URL?.trim();
  if (!frontend) return null;
  try {
    const url = new URL(frontend);
    const loopback = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && loopback && url.protocol === "http:"))) return null;
    url.pathname = `${url.pathname.replace(/\/$/, "")}/logo.png`;
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch { return null; }
}

export interface EmailLayoutInput {
  preheader?: string;
  eyebrow?: string;
  title: string;
  greeting: string;
  introHtml: string;
  details?: Array<{ label: string; value: string; href?: string }>;
  stepsHtml?: string;
  cta?: { label: string; url: string };
  afterCtaHtml?: string;
  footerNote: string;
}

function renderDetails(rows: EmailLayoutInput["details"] = []): string {
  if (!rows.length) return "";
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;margin:16px 0 20px;border-top:1px solid #eaecf0;border-bottom:1px solid #eaecf0;">${rows.map(({ label, value, href }) => {
    const safeValue = escapeEmailHtml(value);
    const renderedValue = href ? `<a href="${escapeEmailHtml(assertTrustedEmailUrl(href))}" style="color:#5C1333;word-break:break-word;">${safeValue}</a>` : safeValue;
    return `<tr><td style="padding:10px 12px 10px 0;color:#667085;vertical-align:top;font-size:14px;">${escapeEmailHtml(label)}</td><td style="padding:10px 0;font-weight:600;font-size:14px;color:#202124;word-break:break-word;">${renderedValue}</td></tr>`;
  }).join("")}</table>`;
}

function plainText(html: string): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n\n").replace(/<\/li>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, "\"").replace(/&#39;/gi, "'").replace(/\n{3,}/g, "\n\n").trim();
}

export function renderBrandedEmail(input: EmailLayoutInput): { html: string; text: string } {
  const preview = input.preheader ? `<div style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;max-height:0;max-width:0;overflow:hidden;mso-hide:all;">${escapeEmailHtml(input.preheader)}&nbsp;&zwnj;&nbsp;${"&#847; &nbsp;".repeat(8)}</div>` : "";
  const logo = emailLogoUrl();
  const logoHtml = logo ? `<img src="${escapeEmailHtml(logo)}" width="112" alt="BID MI" style="display:block;width:112px;height:auto;max-width:100%;border:0;outline:none;text-decoration:none;background:#ffffff;padding:4px 8px;border-radius:4px;" />` : `<span style="font-size:19px;font-weight:700;letter-spacing:.02em;color:#ffffff;">BID MI</span>`;
  const cta = input.cta ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px;"><tr><td align="center" bgcolor="#5C1333" style="border-radius:6px;"><a href="${escapeEmailHtml(assertTrustedEmailUrl(input.cta.url))}" style="display:inline-block;padding:13px 22px;border:1px solid #5C1333;border-radius:6px;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;line-height:20px;">${escapeEmailHtml(input.cta.label)}</a></td></tr></table>` : "";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeEmailHtml(input.title)}</title></head><body style="margin:0;padding:0;background:#f5f5f5;color:#202124;font-family:Arial,Helvetica,sans-serif;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background:#f5f5f5;"><tr><td align="center" style="padding:24px 12px;">${preview}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #eaecf0;border-collapse:separate;border-radius:8px;overflow:hidden;"><tr><td style="padding:18px 24px;background:#5C1333;">${logoHtml}<div style="margin-top:8px;font-size:12px;line-height:18px;color:#f5eaf0;">Powered by Iravya</div></td></tr><tr><td style="padding:28px 28px 24px;font-size:15px;line-height:1.6;color:#202124;"><div style="margin:0 0 6px;color:#667085;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">${escapeEmailHtml(input.eyebrow ?? "BID MI")}</div><h1 style="margin:0 0 18px;color:#202124;font-size:22px;line-height:1.3;font-weight:700;">${escapeEmailHtml(input.title)}</h1><p style="margin:0 0 14px;">Hi ${escapeEmailHtml(input.greeting)},</p><div style="margin:0 0 8px;">${input.introHtml}</div>${renderDetails(input.details)}${input.stepsHtml ?? ""}${cta}${input.afterCtaHtml ?? ""}<div style="margin-top:28px;padding-top:16px;border-top:1px solid #eaecf0;color:#667085;font-size:13px;line-height:1.5;">${input.footerNote}</div></td></tr><tr><td align="center" style="padding:16px 24px;background:#FAF6F8;color:#667085;font-size:12px;line-height:1.5;">Racca Infotech Pvt. Ltd. · Powered by Iravya<br><span style="color:#8b8790;">This message was sent by BID MI. Please use the authenticated application for account or business actions.</span></td></tr></table></td></tr></table></body></html>`;
  const text = [input.title, "", `Hi ${input.greeting},`, "", plainText(input.introHtml), "", ...(input.details ?? []).map((row) => `${row.label}: ${row.value}`), input.cta ? `${input.cta.label}: ${input.cta.url}` : "", "", plainText(input.footerNote), "", "Racca Infotech Pvt. Ltd. · Powered by Iravya"].filter(Boolean).join("\n");
  return { html, text };
}

import nodemailer, { type Transporter } from "nodemailer";
import { assertMailAddressHeaders } from "./mail-address-guard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";

/**
 * Outbound mail map (all via SMTP → MailService):
 *
 * | Email                         | Trigger                                      | Recipients                          |
 * |-------------------------------|----------------------------------------------|-------------------------------------|
 * | Vendor portal invite          | Buyer Create/Resend login invite             | Vendor contact / portal user email  |
 * | Password reset                | Forgot password (buyer or vendor)            | Matching account email              |
 * | Team member invite (reset)    | Buyer creates / resends team invite          | New buyer email                     |
 * | RFQ invitation                | Publish / invite vendor on live RFQ          | Vendor primary + secondary + members|
 * | RFQ closing soon              | Cron within org submissionReminderLeadHours  | Invited vendors without a quote yet |
 * | Purchase order issued         | Buyer sends PO to vendor                     | Vendor primary (+ secondary CC)     |
 *
 * Env: SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS,
 *      MAIL_FROM_ADDRESS, MAIL_FROM_NAME, FRONTEND_URL
 */

const BRAND = "#701a40";
const BRAND_SOFT = "#f8eef3";

interface PasswordResetMailOptions {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
  portalLabel?: string;
  loginUrl?: string;
}

interface RegistrationVerificationMailOptions {
  to: string;
  name: string;
  verificationUrl: string;
  expiresInHours: number;
}

interface BillingLifecycleMailOptions {
  to: string;
  template: "TRIAL_EXPIRED" | "TRIAL_EXPIRY_REMINDER" | "SUBSCRIPTION_ACTIVATED" | "RENEWAL_SUCCEEDED" | "PAYMENT_FAILED" | "SUBSCRIPTION_CANCELED" | "SUBSCRIPTION_EXPIRED";
  daysRemaining?: 1 | 3 | 7;
}

interface EnterpriseInquiryMailOptions {
  to: string; inquiryId: string; organization: string; contactName: string; email: string;
  phone: string | null; selectedPlan: "BASIC" | "BUSINESS" | "ENTERPRISE"; interval: "MONTH" | "YEAR";
  inquiryUrl: string; submittedAt: string;
}

interface VendorInviteMailOptions {
  to: string;
  contactName: string;
  organizationName: string;
  vendorTradingName: string;
  vendorCode: string;
  loginEmail: string;
  setPasswordUrl: string;
  loginUrl: string;
  portalHomeUrl: string;
  expiresInMinutes: number;
  invitedByName?: string;
}

interface RfqInvitationMailOptions {
  to: string | string[];
  cc?: string | string[];
  vendorName: string;
  organizationName?: string;
  rfqCode: string;
  rfqTitle: string;
  portalUrl: string;
  loginUrl?: string;
  submissionDeadlineLabel?: string;
}

interface RfqClosingSoonMailOptions {
  to: string | string[];
  cc?: string | string[];
  vendorName: string;
  organizationName?: string;
  rfqCode: string;
  rfqTitle: string;
  portalUrl: string;
  loginUrl?: string;
  submissionDeadlineLabel: string;
  hoursRemainingLabel: string;
}

interface PurchaseOrderIssuedMailOptions {
  to: string | string[];
  cc?: string | string[];
  vendorName: string;
  organizationName?: string;
  poCode: string;
  rfqCode: string;
  rfqTitle: string;
  amountLabel: string;
  portalUrl?: string;
  origin?: "IRAVYA" | "LIVE" | "LEGACY";
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType?: string;
  }>;
}

function mailFromAddress(): string {
  return (
    process.env.MAIL_FROM_ADDRESS?.trim() ||
    process.env.SMTP_USER?.trim() ||
    "noreply@bidmi.com"
  );
}

function mailFromHeader(): string {
  return `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${mailFromAddress()}>`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function ctaButton(label: string, url: string): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 8px;">
      <tr>
        <td style="border-radius:8px;background:${BRAND};">
          <a href="${escapeHtml(url)}"
             style="display:inline-block;padding:12px 22px;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>`;
}

function detailsTable(
  rows: Array<{ label: string; value: string; href?: string }>,
): string {
  if (!rows.length) return "";
  const body = rows
    .map((row) => {
      const valueHtml = row.href
        ? `<a href="${escapeHtml(row.href)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(row.value)}</a>`
        : escapeHtml(row.value);
      return `
        <tr>
          <td style="padding:10px 0;color:#666;width:140px;vertical-align:top;font-size:14px;">${escapeHtml(row.label)}</td>
          <td style="padding:10px 0;font-weight:600;font-size:14px;color:#1f1f1f;">${valueHtml}</td>
        </tr>`;
    })
    .join("");
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
           style="width:100%;border-collapse:collapse;margin:8px 0 20px;border-top:1px solid #f0f0f0;border-bottom:1px solid #f0f0f0;">
      ${body}
    </table>`;
}

function renderEmail(opts: {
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
}): { html: string; text: string } {
  const preheader = opts.preheader
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(opts.preheader)}</div>`
    : "";

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f5f5f5;">
  ${preheader}
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f5;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
               style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #ececec;">
          <tr>
            <td style="background:${BRAND};color:#fff;padding:22px 24px;">
              <div style="font-size:12px;letter-spacing:.06em;text-transform:uppercase;opacity:.88;">
                ${escapeHtml(opts.eyebrow ?? "Bidmi")}
              </div>
              <div style="font-size:22px;font-weight:650;margin-top:6px;line-height:1.3;">
                ${escapeHtml(opts.title)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1f1f1f;line-height:1.55;font-size:15px;">
              <p style="margin:0 0 14px;">Hi ${escapeHtml(opts.greeting)},</p>
              <div style="margin:0 0 8px;">${opts.introHtml}</div>
              ${detailsTable(opts.details ?? [])}
              ${opts.stepsHtml ?? ""}
              ${opts.cta ? ctaButton(opts.cta.label, opts.cta.url) : ""}
              ${opts.afterCtaHtml ?? ""}
              <div style="margin-top:28px;padding-top:16px;border-top:1px solid #f0f0f0;color:#888;font-size:12px;line-height:1.5;">
                ${opts.footerNote}
              </div>
            </td>
          </tr>
          <tr>
            <td style="background:${BRAND_SOFT};padding:14px 24px;text-align:center;color:#8a6a78;font-size:12px;font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;">
              Sent by Bidmi · Do not share secure links from this email
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textParts = [
    opts.title,
    "",
    `Hi ${opts.greeting},`,
    "",
    stripHtml(opts.introHtml),
    "",
    ...(opts.details ?? []).map((d) => `${d.label}: ${d.value}`),
    opts.cta ? `\n${opts.cta.label}: ${opts.cta.url}` : "",
    "",
    stripHtml(opts.footerNote),
  ];

  return { html, text: textParts.filter(Boolean).join("\n") };
}

function createTransporter(): Transporter {
  const pass = process.env.SMTP_PASS ?? "";
  if (process.env.SMTP_HOST?.trim() && !pass) {
    console.warn(
      '[mail] SMTP_PASS is empty. If the password starts with #, quote it in the env file: SMTP_PASS="#yourpassword"',
    );
  }
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass,
    },
  });
}

function rethrowMailError(err: unknown): never {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : undefined;

  if (code === "EAUTH") {
    throw new AppError(
      "Email could not be sent: SMTP username or password was rejected. Update SMTP_USER and SMTP_PASS on the server (for Gmail, use an App Password, not your login password).",
      503,
    );
  }
  if (code === "ECONNECTION" || code === "ETIMEDOUT" || code === "ESOCKET") {
    throw new AppError(
      "Email could not be sent: unable to reach the mail server. Check SMTP_HOST and SMTP_PORT.",
      503,
    );
  }

  throw err;
}

async function sendMailSafe(
  transporter: Transporter,
  options: Parameters<Transporter["sendMail"]>[0],
): Promise<void> {
  try {
    assertMailAddressHeaders(options);
    await transporter.sendMail(options);
  } catch (err) {
    rethrowMailError(err);
  }
}

class MailService {
  private static transporter: Transporter = createTransporter();

  /** Non-fatal startup check — logs a warning when SMTP auth is misconfigured. */
  static async verifyConnection(): Promise<void> {
    const host = process.env.SMTP_HOST?.trim();
    if (!host) {
      console.warn("[mail] SMTP_HOST is not set — outbound email is disabled.");
      return;
    }
    try {
      await MailService.transporter.verify();
      console.log(`[mail] SMTP connection verified (${host})`);
    } catch (err) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code: unknown }).code)
          : "unknown";
      console.error(
        `[mail] SMTP verification failed (${code}) — password reset and vendor invites will fail until SMTP_USER/SMTP_PASS are fixed.`,
      );
    }
  }

  /** Strict check for the opt-in outbox worker. Never includes SMTP response text. */
  static async verifyConnectionOrThrow(): Promise<void> {
    try {
      await MailService.transporter.verify();
    } catch {
      throw new Error("SMTP connection verification failed");
    }
  }

  static async sendPasswordResetEmail(
    opts: PasswordResetMailOptions,
  ): Promise<void> {
    const portal = opts.portalLabel ?? "Bidmi account";
    const { html, text } = renderEmail({
      preheader: `Reset your ${portal} password. Link expires in ${opts.expiresInMinutes} minutes.`,
      eyebrow: "Bidmi Security",
      title: "Reset your password",
      greeting: opts.name,
      introHtml: `<p style="margin:0 0 12px;">We received a request to reset the password for your <strong>${escapeHtml(portal)}</strong>.</p>
        <p style="margin:0;color:#444;">Click the button below to choose a new password. If you did not request this, you can ignore this email.</p>`,
      cta: { label: "Reset password", url: opts.resetUrl },
      afterCtaHtml: opts.loginUrl
        ? `<p style="margin:16px 0 0;font-size:13px;color:#666;">After resetting, sign in at<br>
            <a href="${escapeHtml(opts.loginUrl)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(opts.loginUrl)}</a></p>`
        : "",
      footerNote: `This link expires in <strong>${opts.expiresInMinutes} minutes</strong> and can be used once. Never share it with anyone.`,
    });

    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      subject: "Reset your Bidmi password",
      html,
      text,
    });
  }

  static async sendRegistrationVerificationEmail(
    opts: RegistrationVerificationMailOptions,
  ): Promise<void> {
    const { html, text } = renderEmail({
      preheader: "Verify your email to finish setting up your Bidmi organization.",
      eyebrow: "Bidmi Account Security",
      title: "Verify your email address",
      greeting: opts.name,
      introHtml: "<p style=\"margin:0;\">Use the secure link below to verify your email and complete organization setup. No product access or trial is activated by email verification.</p>",
      cta: { label: "Verify email", url: opts.verificationUrl },
      footerNote: `This one-time link expires in <strong>${opts.expiresInHours} hours</strong>. If you did not request a Bidmi account, you can ignore this email.`,
    });
    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      subject: "Verify your Bidmi email address",
      html,
      text,
    });
  }

  static async sendBillingLifecycleEmail(opts: BillingLifecycleMailOptions): Promise<void> {
    const content = {
      TRIAL_EXPIRED: {
        subject: "Your Bidmi trial has ended", title: "Your trial has ended",
        body: "The trial period for your Bidmi organization has ended. Review Billing Settings for the current subscription status and available options.",
      },
      TRIAL_EXPIRY_REMINDER: {
        subject: `Your Bidmi Basic trial ends in ${opts.daysRemaining ?? 0} day${opts.daysRemaining === 1 ? "" : "s"}`,
        title: "Your Basic trial is ending soon",
        body: `Your non-chargeable Basic trial is scheduled to end in ${opts.daysRemaining ?? 0} day${opts.daysRemaining === 1 ? "" : "s"}. It will not automatically convert to a paid plan or charge you. Review Billing Settings for available options.`,
      },
      SUBSCRIPTION_ACTIVATED: {
        subject: "Your Bidmi subscription is active", title: "Subscription active",
        body: "Your subscription authorization has been verified. Review Billing Settings for the current plan and billing period.",
      },
      RENEWAL_SUCCEEDED: {
        subject: "Your Bidmi subscription renewal was recorded", title: "Renewal recorded",
        body: "A verified subscription renewal was recorded. Review Billing Settings for the payment history and current billing period.",
      },
      PAYMENT_FAILED: {
        subject: "Action may be needed for your Bidmi subscription", title: "Payment was not completed",
        body: "The payment provider reported a failed payment. Review Billing Settings for the current status and contact support if you need assistance.",
      },
      SUBSCRIPTION_CANCELED: {
        subject: "Your Bidmi subscription status changed", title: "Cancellation confirmed",
        body: "A provider-confirmed cancellation update was recorded. Review Billing Settings for the effective date and current access status.",
      },
      SUBSCRIPTION_EXPIRED: {
        subject: "Your Bidmi subscription has ended", title: "Subscription ended",
        body: "Your subscription has ended. Review Billing Settings or contact support for available options.",
      },
    }[opts.template];
    const { html, text } = renderEmail({
      eyebrow: "Bidmi Billing",
      title: content.title,
      greeting: "there",
      introHtml: `<p style="margin:0;color:#444;">${escapeHtml(content.body)}</p>`,
      footerNote: "Subscription access and payment status are determined by verified billing records. This message does not itself change your subscription.",
    });
    await sendMailSafe(MailService.transporter, { from: mailFromHeader(), to: opts.to, subject: content.subject, html, text });
  }

  static async sendEnterpriseInquiryNotification(opts: EnterpriseInquiryMailOptions): Promise<void> {
    const { html, text } = renderEmail({
      preheader: `Enterprise inquiry ${opts.inquiryId} is ready for review.`,
      eyebrow: "Bidmi Enterprise Sales",
      title: "New enterprise inquiry",
      greeting: "Platform Billing team",
      introHtml: "<p style=\"margin:0;\">A new inquiry is available in the authorized Platform Admin workspace.</p>",
      details: [
        { label: "Reference", value: opts.inquiryId }, { label: "Organization", value: opts.organization },
        { label: "Contact", value: opts.contactName }, { label: "Email", value: opts.email },
        ...(opts.phone ? [{ label: "Phone", value: opts.phone }] : []),
        { label: "Selected plan", value: `${opts.selectedPlan} / ${opts.interval === "YEAR" ? "Annual" : "Monthly"}` },
        { label: "Submitted", value: opts.submittedAt },
      ],
      cta: { label: "Review inquiry", url: opts.inquiryUrl },
      footerNote: "Customer-submitted inquiry text is available only in the authenticated Platform Admin view.",
    });
    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(), to: opts.to, subject: `Enterprise inquiry ${opts.inquiryId}`, html, text,
    });
  }

  static async sendVendorInviteEmail(
    opts: VendorInviteMailOptions,
  ): Promise<void> {
    const invitedBy = opts.invitedByName
      ? ` by <strong>${escapeHtml(opts.invitedByName)}</strong>`
      : "";

    const { html, text } = renderEmail({
      preheader: `${opts.organizationName} invited ${opts.vendorTradingName} to Bidmi. Set your password to get started.`,
      eyebrow: "Bidmi Vendor Portal",
      title: "You're invited",
      greeting: opts.contactName,
      introHtml: `<p style="margin:0;">
        <strong>${escapeHtml(opts.organizationName)}</strong> has invited you${invitedBy}
        to join Bidmi as a vendor for
        <strong>${escapeHtml(opts.vendorTradingName)}</strong>.
      </p>`,
      details: [
        { label: "Organization", value: opts.organizationName },
        { label: "Vendor", value: opts.vendorTradingName },
        { label: "Vendor code", value: opts.vendorCode },
        {
          label: "Login email",
          value: opts.loginEmail,
          href: `mailto:${opts.loginEmail}`,
        },
      ],
      stepsHtml: `
        <div style="background:${BRAND_SOFT};border-radius:10px;padding:14px 16px;margin:8px 0 4px;">
          <p style="margin:0 0 6px;font-weight:650;">Next steps</p>
          <ol style="margin:0;padding-left:18px;color:#444;font-size:14px;">
            <li style="margin-bottom:6px;"><strong>Set your password</strong> with the button below (expires in ${opts.expiresInMinutes} minutes).</li>
            <li><strong>Sign in</strong> with your login email on the vendor portal.</li>
          </ol>
        </div>`,
      cta: { label: "Set password & continue", url: opts.setPasswordUrl },
      afterCtaHtml: `
        <p style="margin:18px 0 6px;font-size:13px;color:#666;">Vendor login:</p>
        <p style="margin:0 0 10px;">
          <a href="${escapeHtml(opts.loginUrl)}" style="color:${BRAND};font-weight:600;word-break:break-all;">${escapeHtml(opts.loginUrl)}</a>
        </p>
        <p style="margin:0;font-size:13px;color:#666;">
          After login:
          <a href="${escapeHtml(opts.portalHomeUrl)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(opts.portalHomeUrl)}</a>
        </p>`,
      footerNote:
        "If you were not expecting this invitation, ignore this email. Do not share the set-password link — it is single-use and expires soon.",
    });

    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      subject: `You're invited to Bidmi — ${opts.vendorTradingName}`,
      html,
      text,
    });
  }

  static async sendPurchaseOrderIssuedEmail(
    opts: PurchaseOrderIssuedMailOptions,
  ): Promise<void> {
    const details: Array<{ label: string; value: string }> = [
      { label: "PO number", value: opts.poCode },
      { label: "Amount", value: opts.amountLabel },
    ];
    if (opts.organizationName) {
      details.unshift({ label: "From", value: opts.organizationName });
    }
    if (opts.rfqCode) {
      details.push({
        label: "RFQ",
        value: opts.rfqTitle
          ? `${opts.rfqCode} — ${opts.rfqTitle}`
          : opts.rfqCode,
      });
    }

    const { html, text } = renderEmail({
      preheader: `Purchase order ${opts.poCode} has been issued to you.`,
      eyebrow: "Bidmi Purchase Order",
      title: "Purchase order issued",
      greeting: opts.vendorName,
      introHtml: `<p style="margin:0;">A purchase order has been issued to your company. Review the details below${opts.attachments?.length ? " and the attached PDF" : ""}.</p>`,
      details,
      ...(opts.origin === "IRAVYA" ? {} : opts.portalUrl ? { cta: { label: "View purchase order", url: opts.portalUrl } } : {}),
      footerNote: opts.origin === "IRAVYA"
        ? "This email includes the issued purchase order. No Vendor portal login or acknowledgement is required. Contact the procurement team if any details look incorrect."
        : "Open the portal to acknowledge the PO. Contact the buyer if any commercial details look incorrect.",
    });

    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      ...(opts.cc ? { cc: opts.cc } : {}),
      ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
      subject: `Purchase Order ${opts.poCode}`,
      html,
      text,
    });
  }

  static async sendRfqInvitationEmail(
    opts: RfqInvitationMailOptions,
  ): Promise<void> {
    const details: Array<{ label: string; value: string }> = [
      { label: "RFQ", value: opts.rfqCode },
      { label: "Title", value: opts.rfqTitle },
    ];
    if (opts.organizationName) {
      details.unshift({ label: "Buyer", value: opts.organizationName });
    }
    if (opts.submissionDeadlineLabel) {
      details.push({
        label: "Deadline",
        value: opts.submissionDeadlineLabel,
      });
    }

    const { html, text } = renderEmail({
      preheader: `You are invited to quote on ${opts.rfqCode}: ${opts.rfqTitle}`,
      eyebrow: "Bidmi RFQ Invitation",
      title: "You're invited to bid",
      greeting: opts.vendorName,
      introHtml: `<p style="margin:0;">You have been invited to submit a quotation. Open the RFQ in your vendor portal to review line items and submit your bid.</p>`,
      details,
      cta: { label: "View RFQ & quote", url: opts.portalUrl },
      afterCtaHtml: opts.loginUrl
        ? `<p style="margin:16px 0 0;font-size:13px;color:#666;">Vendor login:<br>
            <a href="${escapeHtml(opts.loginUrl)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(opts.loginUrl)}</a></p>`
        : "",
      footerNote:
        "Submit before the deadline. If bidding is sealed, other vendors cannot see your price until evaluation.",
    });

    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      ...(opts.cc ? { cc: opts.cc } : {}),
      subject: `RFQ Invitation: ${opts.rfqCode} — ${opts.rfqTitle}`,
      html,
      text,
    });
  }

  static async sendRfqClosingSoonEmail(
    opts: RfqClosingSoonMailOptions,
  ): Promise<void> {
    const details: Array<{ label: string; value: string }> = [
      { label: "RFQ", value: opts.rfqCode },
      { label: "Title", value: opts.rfqTitle },
      { label: "Closes", value: opts.submissionDeadlineLabel },
      { label: "Time left", value: opts.hoursRemainingLabel },
    ];
    if (opts.organizationName) {
      details.unshift({ label: "Buyer", value: opts.organizationName });
    }

    const { html, text } = renderEmail({
      preheader: `${opts.rfqCode} closes soon — ${opts.hoursRemainingLabel} left to submit`,
      eyebrow: "Bidmi Deadline Reminder",
      title: "Bidding closes soon",
      greeting: opts.vendorName,
      introHtml: `<p style="margin:0;">This RFQ is still open and you have not submitted a quotation yet. Submit before the deadline so you are not locked out.</p>`,
      details,
      cta: { label: "Submit quotation now", url: opts.portalUrl },
      afterCtaHtml: opts.loginUrl
        ? `<p style="margin:16px 0 0;font-size:13px;color:#666;">Vendor login:<br>
            <a href="${escapeHtml(opts.loginUrl)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(opts.loginUrl)}</a></p>`
        : "",
      footerNote:
        "This is a one-time reminder for invited vendors who have not yet quoted. After the deadline, bidding closes automatically.",
    });

    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      ...(opts.cc ? { cc: opts.cc } : {}),
      subject: `Closing soon: ${opts.rfqCode} — ${opts.rfqTitle}`,
      html,
      text,
    });
  }
}

export default MailService;

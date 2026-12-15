import nodemailer, { type Transporter } from "nodemailer";
import { assertMailAddressHeaders } from "./mail-address-guard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { resolvePortalOrigin } from "@/lib/portalUrl.mts";
import { assertSafeEmailSubject, assertTrustedEmailUrl, emailTemplateSubject, escapeEmailHtml, renderBrandedEmail, validateEmailTemplate, type EmailTemplateId } from "@/modules/notification/email-template-system.mts";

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

const BRAND = "#5C1333";
const BRAND_SOFT = "#FAF6F8";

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

interface AccountActivatedMailOptions { to: string; name: string; organizationName: string; billingUrl: string; }

interface BasicTrialWelcomeMailOptions {
  to: string;
  name: string;
  organizationName: string;
  trialStartsAt: string;
  trialEndsAt: string;
  durationDays: 30;
  employeeLimit: number | null;
  administratorLimit: number | null;
  monthlyRfqLimit: number | null;
  vendorLimit: number | null;
  procurementEnabled: boolean;
  procurementRequestLimit: number | null;
  paymentMethodRequired: false;
  automaticCharge: false;
  billingUrl: string;
}

interface BillingLifecycleMailOptions {
  to: string;
  template: "TRIAL_EXPIRED" | "TRIAL_EXPIRY_REMINDER" | "SUBSCRIPTION_ACTIVATED" | "RENEWAL_SUCCEEDED" | "PAYMENT_FAILED" | "SUBSCRIPTION_CANCELED" | "SUBSCRIPTION_EXPIRED";
  daysRemaining?: 1 | 3 | 7;
  trialStartsAt?: string;
  trialEndsAt?: string;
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

export const escapeHtml = escapeEmailHtml;

function renderEmail(opts: Parameters<typeof renderBrandedEmail>[0]): { html: string; text: string } {
  return renderBrandedEmail(opts);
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
    ...(process.env.NODE_ENV !== "production" || process.env.SMTP_TLS_REJECT_UNAUTHORIZED === "false"
      ? { tls: { rejectUnauthorized: false } }
      : {}),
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
    if (typeof options.subject !== "string") throw new TypeError("Email subject is required");
    assertSafeEmailSubject(options.subject);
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
    validateEmailTemplate("PASSWORD_RESET", opts);
    assertTrustedEmailUrl(opts.resetUrl);
    if (opts.loginUrl) assertTrustedEmailUrl(opts.loginUrl);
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
      subject: emailTemplateSubject("PASSWORD_RESET", opts),
      html,
      text,
    });
  }

  static async sendRegistrationVerificationEmail(
    opts: RegistrationVerificationMailOptions,
  ): Promise<void> {
    validateEmailTemplate("REGISTRATION_VERIFICATION", opts);
    assertTrustedEmailUrl(opts.verificationUrl);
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
      subject: emailTemplateSubject("REGISTRATION_VERIFICATION", opts),
      html,
      text,
    });
  }

  static async sendAccountActivatedEmail(opts: AccountActivatedMailOptions): Promise<void> {
    validateEmailTemplate("ACCOUNT_ACTIVATED", opts);
    assertTrustedEmailUrl(opts.billingUrl);
    const { html, text } = renderEmail({
      preheader: `Your ${opts.organizationName} organization account is ready in BID MI.`,
      eyebrow: "BID MI Organization Setup",
      title: "Welcome to BID MI — Your account is ready",
      greeting: opts.name,
      introHtml: `<p style="margin:0 0 12px;">Your organization <strong>${escapeHtml(opts.organizationName)}</strong> has completed email verification and account activation.</p><p style="margin:0;color:#667085;">A free trial is not active on this account at this time. Review Billing for the current setup details. No payment or automatic charge has been initiated.</p>`,
      stepsHtml: `<div style="background:${BRAND_SOFT};border-radius:6px;padding:14px 16px;margin:16px 0 4px;"><p style="margin:0 0 6px;font-weight:600;">Next steps</p><ol style="margin:0;padding-left:18px;color:#667085;font-size:14px;"><li>Sign in to BID MI with your verified email.</li><li>Review your organization and billing setup.</li><li>Contact support if you need help completing onboarding.</li></ol></div>`,
      cta: { label: "Review account setup", url: opts.billingUrl },
      footerNote: "Keep your password private. BID MI support will never ask you to send it by email.",
    });
    await sendMailSafe(MailService.transporter, { from: mailFromHeader(), to: opts.to, subject: emailTemplateSubject("ACCOUNT_ACTIVATED", opts), html, text });
  }

  static async sendBasicTrialWelcomeEmail(opts: BasicTrialWelcomeMailOptions): Promise<void> {
    validateEmailTemplate("BASIC_TRIAL_WELCOME", opts);
    assertTrustedEmailUrl(opts.billingUrl);
    const formatDate = (value: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value));
    const details = [
      { label: "Organization", value: opts.organizationName },
      { label: "Plan", value: "Basic — Free Trial" },
      { label: "Trial period", value: `${formatDate(opts.trialStartsAt)} to ${formatDate(opts.trialEndsAt)} (${opts.durationDays} days)` },
      { label: "Employees", value: opts.employeeLimit === null ? "Unlimited" : String(opts.employeeLimit) },
      { label: "Organization Super Admins", value: opts.administratorLimit === null ? "Unlimited" : String(opts.administratorLimit) },
      { label: "Published Buyer RFQs per month", value: opts.monthlyRfqLimit === null ? "Unlimited" : String(opts.monthlyRfqLimit) },
      { label: "Vendors", value: opts.vendorLimit === null ? "Unlimited" : String(opts.vendorLimit) },
      { label: "Iravya Procurement", value: opts.procurementEnabled ? opts.procurementRequestLimit === null ? "Included — unlimited requests" : `Included — ${opts.procurementRequestLimit} requests` : "Not available" },
      { label: "Trial price", value: "INR 0" },
      { label: "Payment method", value: "Not required" },
      { label: "Automatic charges", value: "None" },
    ];
    const { html, text } = renderEmail({
      preheader: "Your 30-day BID MI Basic free trial is active. No payment or automatic charge is required.",
      eyebrow: "BID MI Free Trial",
      title: "Welcome to BID MI — Let's get started",
      greeting: opts.name,
      introHtml: `<p style="margin:0 0 12px;">Your organization <strong>${escapeHtml(opts.organizationName)}</strong> has been activated. Your Basic free trial is active and the information below reflects the persisted trial and current configured limits.</p><p style="margin:0;color:#667085;">Use BID MI to manage vendors, publish RFQs and coordinate procurement with your organization.</p>`,
      details,
      cta: { label: "Get started", url: opts.billingUrl },
      afterCtaHtml: `<p style="margin:14px 0 0;font-size:13px;color:#667085;">You can review your plan and usage from Billing at any time. The trial will not automatically convert to a paid subscription.</p>`,
      footerNote: "If you did not create this organization, contact your organization administrator. Never share your password or verification links.",
    });
    await sendMailSafe(MailService.transporter, { from: mailFromHeader(), to: opts.to, subject: emailTemplateSubject("BASIC_TRIAL_WELCOME", opts), html, text });
  }

  static async sendBillingLifecycleEmail(opts: BillingLifecycleMailOptions): Promise<void> {
    validateEmailTemplate(opts.template as EmailTemplateId, opts);
    const billingUrl = assertTrustedEmailUrl(`${resolvePortalOrigin()}/buyer/billing#billing-plans-section`);
    const content = {
      TRIAL_EXPIRED: {
        title: "Your Basic trial has ended",
        body: opts.trialEndsAt
          ? `Your Basic free trial ended on ${new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(opts.trialEndsAt))}. It did not automatically convert to a paid plan or charge you. Review Billing for your current access and available options.`
          : "Your Basic free trial has ended. It did not automatically convert to a paid plan or charge you. Review Billing for your current access and available options.",
      },
      TRIAL_EXPIRY_REMINDER: {
        title: "Your Basic trial is ending soon",
        body: `Your non-chargeable Basic trial is scheduled to end in ${opts.daysRemaining ?? 0} day${opts.daysRemaining === 1 ? "" : "s"}. It will not automatically convert to a paid plan or charge you. Review Billing Settings for available options.`,
      },
      SUBSCRIPTION_ACTIVATED: {
        title: "Subscription active",
        body: "Your subscription authorization has been verified. Review Billing Settings for the current plan and billing period.",
      },
      RENEWAL_SUCCEEDED: {
        title: "Renewal recorded",
        body: "A verified subscription renewal was recorded. Review Billing Settings for the payment history and current billing period.",
      },
      PAYMENT_FAILED: {
        title: "Payment was not completed",
        body: "The payment provider reported a failed payment. Review Billing Settings for the current status and contact support if you need assistance.",
      },
      SUBSCRIPTION_CANCELED: {
        title: "Cancellation confirmed",
        body: "A provider-confirmed cancellation update was recorded. Review Billing Settings for the effective date and current access status.",
      },
      SUBSCRIPTION_EXPIRED: {
        title: "Subscription ended",
        body: "Your subscription has ended. Review Billing Settings or contact support for available options.",
      },
    }[opts.template];
    const trialDates = (opts.template === "TRIAL_EXPIRY_REMINDER" || opts.template === "TRIAL_EXPIRED") && (opts.trialStartsAt || opts.trialEndsAt)
      ? [
          ...(opts.trialStartsAt ? [{ label: "Trial started", value: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(opts.trialStartsAt)) }] : []),
          ...(opts.trialEndsAt ? [{ label: "Trial expires", value: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(opts.trialEndsAt)) }] : []),
        ]
      : [];
    const { html, text } = renderEmail({
      preheader: emailTemplateSubject(opts.template, opts),
      eyebrow: "Bidmi Billing",
      title: content.title,
      greeting: "there",
      introHtml: `<p style="margin:0;color:#444;">${escapeHtml(content.body)}</p>`,
      ...(trialDates.length ? { details: trialDates } : {}),
      cta: {
        label: opts.template === "TRIAL_EXPIRY_REMINDER" || opts.template === "TRIAL_EXPIRED" ? "Review plans" : "Open Billing",
        url: billingUrl,
      },
      footerNote: "Subscription access and payment status are determined by verified billing records. This message does not itself change your subscription.",
    });
    await sendMailSafe(MailService.transporter, { from: mailFromHeader(), to: opts.to, subject: emailTemplateSubject(opts.template, opts), html, text });
  }

  static async sendEnterpriseInquiryNotification(opts: EnterpriseInquiryMailOptions): Promise<void> {
    validateEmailTemplate("ENTERPRISE_INQUIRY_RECEIVED", opts);
    assertTrustedEmailUrl(opts.inquiryUrl);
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
      from: mailFromHeader(), to: opts.to, subject: emailTemplateSubject("ENTERPRISE_INQUIRY_RECEIVED", opts), html, text,
    });
  }

  static async sendAnnualPlanRequestNotification(opts: {
    to: string;
    requestId: string;
    organizationName: string;
    requesterName: string;
    requesterEmail: string;
    planCode: "BUSINESS" | "ENTERPRISE";
    interval: "YEAR";
    amountLabel: string;
    note: string | null;
    platformUrl: string;
    submittedAt: string;
  }): Promise<void> {
    validateEmailTemplate("ANNUAL_PLAN_REQUEST", opts);
    assertTrustedEmailUrl(opts.platformUrl);
    const { html, text } = renderEmail({
      preheader: `${opts.organizationName} requested ${opts.planCode} Annual (${opts.amountLabel}).`,
      eyebrow: "Bidmi Annual Plan Request",
      title: `Annual ${opts.planCode} plan request`,
      greeting: "Sales & Platform Admin team",
      introHtml: `<p style="margin:0;"><strong>${escapeEmailHtml(opts.organizationName)}</strong> has requested an annual invoice / offline activation for the <strong>${escapeEmailHtml(opts.planCode)} Annual</strong> plan.</p>`,
      details: [
        { label: "Request ID", value: opts.requestId },
        { label: "Organization", value: opts.organizationName },
        { label: "Requested by", value: `${opts.requesterName} (${opts.requesterEmail})` },
        { label: "Plan", value: `${opts.planCode} / Annual` },
        { label: "Total (incl. GST)", value: opts.amountLabel },
        ...(opts.note ? [{ label: "Note", value: opts.note }] : []),
        { label: "Submitted", value: opts.submittedAt },
      ],
      cta: { label: "Review in Platform Admin", url: opts.platformUrl },
      footerNote: "Open Platform Admin → Companies → Annual Plan Requests to fulfill and assign the 1-year plan.",
    });
    await sendMailSafe(MailService.transporter, {
      from: mailFromHeader(),
      to: opts.to,
      subject: emailTemplateSubject("ANNUAL_PLAN_REQUEST", opts),
      html,
      text,
    });
  }

  static async sendVendorInviteEmail(
    opts: VendorInviteMailOptions,
  ): Promise<void> {
    validateEmailTemplate("VENDOR_INVITE", opts);
    assertTrustedEmailUrl(opts.setPasswordUrl);
    assertTrustedEmailUrl(opts.loginUrl);
    assertTrustedEmailUrl(opts.portalHomeUrl);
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
      subject: emailTemplateSubject("VENDOR_INVITE", opts),
      html,
      text,
    });
  }

  static async sendPurchaseOrderIssuedEmail(
    opts: PurchaseOrderIssuedMailOptions,
  ): Promise<void> {
    validateEmailTemplate("PURCHASE_ORDER_ISSUED", opts);
    if (opts.portalUrl) assertTrustedEmailUrl(opts.portalUrl);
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
      subject: emailTemplateSubject("PURCHASE_ORDER_ISSUED", opts),
      html,
      text,
    });
  }

  static async sendRfqInvitationEmail(
    opts: RfqInvitationMailOptions,
  ): Promise<void> {
    validateEmailTemplate("RFQ_INVITATION", opts);
    assertTrustedEmailUrl(opts.portalUrl);
    if (opts.loginUrl) assertTrustedEmailUrl(opts.loginUrl);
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
      subject: emailTemplateSubject("RFQ_INVITATION", opts),
      html,
      text,
    });
  }

  static async sendRfqClosingSoonEmail(
    opts: RfqClosingSoonMailOptions,
  ): Promise<void> {
    validateEmailTemplate("RFQ_CLOSING_SOON", opts);
    assertTrustedEmailUrl(opts.portalUrl);
    if (opts.loginUrl) assertTrustedEmailUrl(opts.loginUrl);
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
      subject: emailTemplateSubject("RFQ_CLOSING_SOON", opts),
      html,
      text,
    });
  }
}

export default MailService;

import nodemailer, { type Transporter } from "nodemailer";
import { AppError } from "@/middlewares/error.middleware.mts";

interface PasswordResetMailOptions {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}

interface RfqInvitationMailOptions {
  to: string | string[];
  cc?: string | string[];
  vendorName: string;
  rfqCode: string;
  rfqTitle: string;
  portalUrl: string;
}

function mailFromAddress(): string {
  return (
    process.env.MAIL_FROM_ADDRESS?.trim() ||
    process.env.SMTP_USER?.trim() ||
    "noreply@bidmi.com"
  );
}

function createTransporter(): Transporter {
  const pass = process.env.SMTP_PASS ?? "";
  if (process.env.SMTP_HOST?.trim() && !pass) {
    console.warn(
      "[mail] SMTP_PASS is empty. If the password starts with #, quote it in the env file: SMTP_PASS=\"#yourpassword\"",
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

  static async sendPasswordResetEmail(
    opts: PasswordResetMailOptions,
  ): Promise<void> {
    const from = `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${mailFromAddress()}>`;

    await sendMailSafe(MailService.transporter, {
      from,
      to: opts.to,
      subject: "Reset your Bidmi password",
      html: `
        <div style="font-family: sans-serif; max-width: 520px;">
          <h2>Password Reset Request</h2>
          <p>Hi ${opts.name},</p>
          <p>We received a request to reset your password. Click the button below to set a new password.</p>
          <p style="margin: 24px 0;">
            <a href="${opts.resetUrl}"
               style="background:#701a40;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;">
              Reset Password
            </a>
          </p>
          <p style="color:#666;font-size:13px;">
            This link will expire in <strong>${opts.expiresInMinutes} minutes</strong>.<br>
            If you didn't request a password reset, you can safely ignore this email.
          </p>
        </div>
      `,
    });
  }

  static async sendPurchaseOrderIssuedEmail(opts: {
    to: string | string[];
    cc?: string | string[];
    vendorName: string;
    poCode: string;
    rfqCode: string;
    rfqTitle: string;
    amountLabel: string;
    portalUrl: string;
    attachments?: Array<{
      filename: string;
      content: Buffer;
      contentType?: string;
    }>;
  }): Promise<void> {
    const from = `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${mailFromAddress()}>`;

    await sendMailSafe(MailService.transporter, {
      from,
      to: opts.to,
      ...(opts.cc ? { cc: opts.cc } : {}),
      ...(opts.attachments?.length ? { attachments: opts.attachments } : {}),
      subject: `Purchase Order ${opts.poCode}`,
      html: `
        <div style="font-family: sans-serif; max-width: 520px;">
          <h2>Purchase Order Issued</h2>
          <p>Hi ${opts.vendorName},</p>
          <p>A purchase order has been issued to you:</p>
          <p><strong>${opts.poCode}</strong>${opts.rfqCode ? ` — ${opts.rfqCode}` : ""}${opts.rfqTitle ? `<br>${opts.rfqTitle}` : ""}</p>
          <p>Amount: <strong>${opts.amountLabel}</strong></p>
          <p>The purchase order PDF is attached. You can also open it in your vendor portal.</p>
          <p style="margin: 24px 0;">
            <a href="${opts.portalUrl}"
               style="background:#701a40;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;">
              View purchase order
            </a>
          </p>
        </div>
      `,
    });
  }

  static async sendRfqInvitationEmail(
    opts: RfqInvitationMailOptions,
  ): Promise<void> {
    const from = `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${mailFromAddress()}>`;

    await sendMailSafe(MailService.transporter, {
      from,
      to: opts.to,
      ...(opts.cc ? { cc: opts.cc } : {}),
      subject: `RFQ Invitation: ${opts.rfqCode}`,
      html: `
        <div style="font-family: sans-serif; max-width: 520px;">
          <h2>New RFQ Invitation</h2>
          <p>Hi ${opts.vendorName},</p>
          <p>You have been invited to submit a quotation for:</p>
          <p><strong>${opts.rfqCode}</strong> — ${opts.rfqTitle}</p>
          <p style="margin: 24px 0;">
            <a href="${opts.portalUrl}"
               style="background:#701a40;color:#fff;padding:12px 24px;border-radius:6px;text-decoration:none;font-weight:600;">
              View RFQ
            </a>
          </p>
        </div>
      `,
    });
  }
}

export default MailService;

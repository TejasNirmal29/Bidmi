import nodemailer, { type Transporter } from "nodemailer";

interface PasswordResetMailOptions {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}

interface RfqInvitationMailOptions {
  to: string;
  vendorName: string;
  rfqCode: string;
  rfqTitle: string;
  portalUrl: string;
}

function createTransporter(): Transporter {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure: process.env.SMTP_SECURE === "true",
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

class MailService {
  private static transporter: Transporter = createTransporter();

  static async sendPasswordResetEmail(
    opts: PasswordResetMailOptions,
  ): Promise<void> {
    const from = `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${process.env.MAIL_FROM_ADDRESS ?? "noreply@bidmi.com"}>`;

    await MailService.transporter.sendMail({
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

  static async sendRfqInvitationEmail(
    opts: RfqInvitationMailOptions,
  ): Promise<void> {
    const from = `"${process.env.MAIL_FROM_NAME ?? "Bidmi"}" <${process.env.MAIL_FROM_ADDRESS ?? "noreply@bidmi.com"}>`;

    await MailService.transporter.sendMail({
      from,
      to: opts.to,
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

import nodemailer, { type Transporter } from "nodemailer";

interface PasswordResetMailOptions {
  to: string;
  name: string;
  resetUrl: string;
  expiresInMinutes: number;
}

function createTransporter(): Transporter {
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "smtp.mailtrap.io",
    port: Number(process.env.SMTP_PORT ?? 587),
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
    const from = `"${process.env.MAIL_FROM_NAME ?? "ProcureFlow"}" <${process.env.MAIL_FROM_ADDRESS ?? "noreply@procureflow.com"}>`;

    await MailService.transporter.sendMail({
      from,
      to: opts.to,
      subject: "Reset your ProcureFlow password",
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
          <hr style="margin: 24px 0; border: none; border-top: 1px solid #eee;" />
          <p style="color:#999;font-size:12px;">
            If the button doesn't work, copy and paste this URL into your browser:<br>
            <a href="${opts.resetUrl}">${opts.resetUrl}</a>
          </p>
        </div>
      `,
    });
  }
}

export default MailService;

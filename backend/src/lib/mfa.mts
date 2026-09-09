import crypto from "crypto";
import { generateSecret, generateURI, verifySync } from "otplib";
import QRCode from "qrcode";

const APP_NAME = "Bidmi";
const BACKUP_CODE_COUNT = 10;

function encryptionKey(): Buffer {
  const isSecureRuntime =
    (process.env.NODE_ENV ?? "development") === "production" ||
    process.env.NODE_ENV === "staging";
  const raw = isSecureRuntime
    ? process.env.MFA_ENCRYPTION_KEY
    : (process.env.MFA_ENCRYPTION_KEY ?? process.env.JWT_SECRET);
  if (!raw) {
    throw new Error(
      isSecureRuntime
        ? "MFA_ENCRYPTION_KEY must be set in production."
        : "MFA_ENCRYPTION_KEY or JWT_SECRET must be set.",
    );
  }
  return crypto.createHash("sha256").update(raw).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(payload: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(".");
  if (!ivB64 || !tagB64 || !dataB64) {
    throw new Error("Invalid encrypted MFA secret payload");
  }
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString(
    "utf8",
  );
}

export function generateTotpSecret(): string {
  return generateSecret();
}

export function buildOtpAuthUrl(email: string, secret: string): string {
  return generateURI({
    issuer: APP_NAME,
    label: email,
    secret,
  });
}

export async function buildQrDataUrl(otpAuthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpAuthUrl);
}

export function verifyTotpCode(secret: string, code: string): boolean {
  try {
    return verifySync({ secret, token: code }).valid;
  } catch {
    return false;
  }
}

export function hashBackupCode(code: string): string {
  return crypto
    .createHash("sha256")
    .update(normalizeBackupCode(code))
    .digest("hex");
}

function randomBackupCode(): string {
  const part = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `${part()}-${part()}`;
}

export function generateBackupCodes(): { plain: string[]; hashed: string[] } {
  const plain = Array.from({ length: BACKUP_CODE_COUNT }, () =>
    randomBackupCode(),
  );
  return { plain, hashed: plain.map(hashBackupCode) };
}

export function normalizeTotpCode(code: string): string {
  return code.replace(/\s/g, "");
}

/** Accepts `XXXX-XXXX`, `XXXXXXXX`, or spaced variants. */
export function normalizeBackupCode(code: string): string {
  const cleaned = code.trim().toUpperCase().replace(/[\s-]/g, "");
  if (cleaned.length === 8) {
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  }
  return cleaned;
}

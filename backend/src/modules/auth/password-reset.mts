import crypto from "crypto";
import { authRepository } from "./repository.mts";
import JWTService from "@/lib/jwt.mts";
import MailService from "@/utils/mailer.mts";
import { prismaUnscoped } from "@/lib/prisma.mts";
import {
  resolvePortalOrigin,
  vendorLoginUrl,
  vendorPortalEntryUrl,
} from "@/lib/portalUrl.mts";

function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function resetExpiryMinutes(): number {
  return Math.max(1, Math.floor(JWTService.resetTokenExpirySeconds / 60));
}

function buyerLoginUrl(organizationSlug?: string | null): string {
  const base = resolvePortalOrigin();
  if (organizationSlug) {
    return `${base}/auth/buyer-login/${encodeURIComponent(organizationSlug)}`;
  }
  return `${base}/auth/buyer-login`;
}

export async function issuePasswordResetEmail(identity: {
  id: string;
  email: string;
  name: string;
  type: "BUYER" | "VENDOR";
  organizationSlug?: string | null;
}) {
  const tokenVersion = (await authRepository.getTokenVersion(identity.id)) ?? 0;
  const { token, jti } = JWTService.signPasswordResetToken({
    userId: identity.id,
    email: identity.email,
    actorType: identity.type,
    tokenVersion,
  });
  await authRepository.setPasswordResetJtiHash(identity.id, hashToken(jti));

  const frontendUrl = resolvePortalOrigin();
  const portal = identity.type === "VENDOR" ? "vendor" : "buyer";
  let orgSlug = identity.organizationSlug?.trim().toLowerCase() || "";

  if (!orgSlug) {
    const user = await prismaUnscoped.user.findUnique({
      where: { id: identity.id },
      select: {
        organization: { select: { slug: true } },
      },
    });
    orgSlug = user?.organization?.slug ?? "";
  }

  const resetUrl =
    `${frontendUrl}/auth/reset-password` +
    `?token=${encodeURIComponent(token)}` +
    `&portal=${portal}` +
    (orgSlug ? `&org=${encodeURIComponent(orgSlug)}` : "");

  const loginUrl =
    portal === "vendor"
      ? vendorLoginUrl(orgSlug || null)
      : buyerLoginUrl(orgSlug || null);

  await MailService.sendPasswordResetEmail({
    to: identity.email,
    name: identity.name,
    resetUrl,
    expiresInMinutes: resetExpiryMinutes(),
    portalLabel: portal === "vendor" ? "vendor portal" : "buyer portal",
    loginUrl,
  });
}

/** First-time vendor portal invite: set-password + login URLs with org context. */
export async function issueVendorInviteEmail(input: {
  user: { id: string; email: string; name: string };
  organizationName: string;
  organizationSlug: string;
  vendorTradingName: string;
  vendorCode: string;
  isIravyaProcurementOnly?: boolean;
  invitedByName?: string;
}) {
  const tokenVersion =
    (await authRepository.getTokenVersion(input.user.id)) ?? 0;
  const { token, jti } = JWTService.signPasswordResetToken({
    userId: input.user.id,
    email: input.user.email,
    actorType: "VENDOR",
    tokenVersion,
  });
  await authRepository.setPasswordResetJtiHash(input.user.id, hashToken(jti));

  const frontendUrl = resolvePortalOrigin();
  const orgSlug = encodeURIComponent(input.organizationSlug);
  const setPasswordUrl =
    `${frontendUrl}/auth/reset-password` +
    `?token=${encodeURIComponent(token)}` +
    `&portal=vendor` +
    `&org=${orgSlug}` +
    `&invite=1`;
  const loginUrl = vendorLoginUrl(input.organizationSlug);
  const portalHomeUrl = vendorPortalEntryUrl(
    input.isIravyaProcurementOnly,
    input.organizationSlug,
  );

  await MailService.sendVendorInviteEmail({
    to: input.user.email,
    contactName: input.user.name,
    organizationName: input.organizationName,
    vendorTradingName: input.vendorTradingName,
    vendorCode: input.vendorCode,
    loginEmail: input.user.email,
    setPasswordUrl,
    loginUrl,
    portalHomeUrl,
    expiresInMinutes: resetExpiryMinutes(),
    invitedByName: input.invitedByName,
  });
}

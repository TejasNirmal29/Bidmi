import MailService from "@/utils/mailer.mts";
import { entityCodeRepository } from "@/modules/shared/repositories/entity-code.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { prismaUnscoped } from "@/lib/prisma.mts";
import { mapPool } from "@/lib/mapPool.mts";
import {
  vendorBidUrl,
  vendorLoginUrl,
} from "@/lib/portalUrl.mts";

const INVITE_EMAIL_CONCURRENCY = 5;

export async function generateRfqCode(): Promise<string> {
  const orgId = getRequestOrganizationId();
  const cfg = await platformConfigRepository.get(orgId);
  const prefix = cfg?.rfqCodePrefix ?? "RFQ";
  return entityCodeRepository.nextCode("RFQ", prefix, orgId ?? undefined);
}

export async function generateQuotationCode(): Promise<string> {
  const orgId = getRequestOrganizationId();
  const cfg = await platformConfigRepository.get(orgId);
  const prefix = cfg?.quotationCodePrefix ?? "QUO";
  return entityCodeRepository.nextCode("QUO", prefix, orgId ?? undefined);
}

export async function generatePoCode(): Promise<string> {
  const orgId = getRequestOrganizationId();
  const cfg = await platformConfigRepository.get(orgId);
  const prefix = cfg?.poCodePrefix ?? "PO";
  return entityCodeRepository.nextCode("PO", prefix, orgId ?? undefined);
}

function uniqueInviteEmails(
  ...candidates: Array<string | null | undefined>
): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const raw of candidates) {
    const email = raw?.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function formatDeadlineLabel(value?: Date | string | null): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

export function inviteEmailFire(
  rfq: {
    id: string;
    rfqCode: string;
    title: string;
    submissionDeadline?: Date | string | null;
    organizationId?: string | null;
  },
  /** Only these invited vendors — must already be on RfqVendor for this RFQ. */
  vendorIds: string[],
  options?: { forceResend?: boolean },
): void {
  if (!vendorIds.length) return;

  void (async () => {
    try {
      // Defense in depth: only vendors actually invited to this RFQ get mail.
      const targets = await rfqRepository.findRfqInviteEmailTargets(
        rfq.id,
        vendorIds,
        { includeAlreadyEmailed: options?.forceResend === true },
      );
      if (!targets.length) {
        console.log(
          `[invite-email] rfq=${rfq.rfqCode} — no pending invited vendors to email`,
        );
        return;
      }

      const orgId = rfq.organizationId ?? getRequestOrganizationId();
      let organizationName: string | undefined;
      let organizationSlug: string | undefined;
      if (orgId) {
        const org = await prismaUnscoped.organization.findUnique({
          where: { id: orgId },
          select: { name: true, slug: true },
        });
        organizationName = org?.name;
        organizationSlug = org?.slug;
      }

      const loginUrl = vendorLoginUrl(organizationSlug);
      const deadlineLabel = formatDeadlineLabel(rfq.submissionDeadline);
      const portalUrl = vendorBidUrl(rfq.id);

      const settled = await mapPool(
        targets,
        INVITE_EMAIL_CONCURRENCY,
        async (vendor) => {
          const emails = uniqueInviteEmails(
            ...vendor.members.map((member) => member.user?.email),
            vendor.primaryEmail,
            vendor.secondaryEmail,
          );
          if (!emails.length) {
            console.warn(
              `[invite-email] no email for invited vendor ${vendor.id} (${vendor.tradingName})`,
            );
            return null;
          }

          const [to, ...cc] = emails;
          await MailService.sendRfqInvitationEmail({
            to,
            cc: cc.length ? cc : undefined,
            vendorName: vendor.members[0]?.user?.name ?? vendor.tradingName,
            organizationName,
            rfqCode: rfq.rfqCode,
            rfqTitle: rfq.title,
            portalUrl,
            loginUrl,
            submissionDeadlineLabel: deadlineLabel,
          });
          return vendor.id;
        },
      );

      const emailedVendorIds = settled
        .filter(
          (r): r is PromiseFulfilledResult<string> =>
            r.status === "fulfilled" && typeof r.value === "string",
        )
        .map((r) => r.value);

      for (const result of settled) {
        if (result.status === "rejected") {
          console.error("[invite-email] vendor send failed:", result.reason);
        }
      }

      if (emailedVendorIds.length) {
        await rfqRepository.markInviteEmailsSent(rfq.id, emailedVendorIds);
        console.log(
          `[invite-email] rfq=${rfq.rfqCode} emailed ${emailedVendorIds.length} invited vendor(s)`,
        );
      }
    } catch (err) {
      console.error("[invite-email] failed:", err);
    }
  })();
}

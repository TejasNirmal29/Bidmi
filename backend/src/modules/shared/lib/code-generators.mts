import MailService from "@/utils/mailer.mts";
import { entityCodeRepository } from "@/modules/shared/repositories/entity-code.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";

export async function generateRfqCode(): Promise<string> {
  const cfg = await platformConfigRepository.get();
  const prefix = cfg?.rfqCodePrefix ?? "RFQ";
  return entityCodeRepository.nextCode("RFQ", prefix);
}

export async function generateQuotationCode(): Promise<string> {
  const cfg = await platformConfigRepository.get();
  const prefix = cfg?.quotationCodePrefix ?? "QUO";
  return entityCodeRepository.nextCode("QUO", prefix);
}

export async function generatePoCode(): Promise<string> {
  const cfg = await platformConfigRepository.get();
  const prefix = cfg?.poCodePrefix ?? "PO";
  return entityCodeRepository.nextCode("PO", prefix);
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

export function inviteEmailFire(
  rfq: { id: string; rfqCode: string; title: string },
  vendorIds: string[],
): void {
  void (async () => {
    try {
      const targets = await rfqRepository.findVendorInviteTargets(vendorIds);
      const portalBase =
        process.env.VENDOR_PORTAL_URL ??
        process.env.FRONTEND_URL ??
        "http://localhost:5173";
      const emailedVendorIds: string[] = [];

      for (const vendor of targets) {
        const emails = uniqueInviteEmails(
          ...vendor.members.map((member) => member.user?.email),
          vendor.primaryEmail,
          vendor.secondaryEmail,
        );
        if (!emails.length) {
          console.warn(
            `[invite-email] no email for vendor ${vendor.id} (${vendor.tradingName})`,
          );
          continue;
        }

        const [to, ...cc] = emails;
        await MailService.sendRfqInvitationEmail({
          to,
          cc: cc.length ? cc : undefined,
          vendorName: vendor.members[0]?.user?.name ?? vendor.tradingName,
          rfqCode: rfq.rfqCode,
          rfqTitle: rfq.title,
          portalUrl: `${portalBase}/vendor/bids/${rfq.id}`,
        });
        emailedVendorIds.push(vendor.id);
      }

      if (emailedVendorIds.length) {
        await rfqRepository.markInviteEmailsSent(rfq.id, emailedVendorIds);
      }
    } catch (err) {
      console.error("[invite-email] failed:", err);
    }
  })();
}

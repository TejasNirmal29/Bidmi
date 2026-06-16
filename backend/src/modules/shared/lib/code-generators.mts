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
        const email =
          vendor.members[0]?.user?.email ?? vendor.primaryEmail ?? null;
        if (!email) continue;

        await MailService.sendRfqInvitationEmail({
          to: email,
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

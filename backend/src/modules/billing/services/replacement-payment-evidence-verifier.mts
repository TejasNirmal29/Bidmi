import { createHash } from "node:crypto";
import type {
  UpgradePaymentEvidenceQuery,
  UpgradePaymentEvidenceVerifier,
  VerifiedUpgradePaymentEvidence,
} from "../services/automatic-upgrade-preparation.mts";

export interface ReplacementPaymentLookupRecord {
  paymentId: string;
  subscriptionId: string;
  organizationId: string;
  operationId: string;
  status: string;
  captured: boolean;
  capturedAt: Date | null;
  amountMinor: number;
  currency: string;
  refundedAmountMinor: number;
  disputeStatus: "NONE" | "OPEN" | "WON" | "LOST";
  invoiceId: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  signatureVerified: boolean;
  evidenceSource: "PROVIDER_API" | "SIGNED_WEBHOOK";
}

export interface ReplacementPaymentLookupPort {
  findCapturedPayment(query: UpgradePaymentEvidenceQuery): Promise<ReplacementPaymentLookupRecord | null>;
}

/**
 * Concrete payment evidence verifier for the replacement coordinator.
 * Mandate authorization alone never establishes payment success.
 * Never substitutes created_at or new Date() for missing capturedAt.
 */
export class ReplacementPaymentEvidenceVerifier implements UpgradePaymentEvidenceVerifier {
  constructor(private readonly lookup: ReplacementPaymentLookupPort) {}

  async verify(query: UpgradePaymentEvidenceQuery): Promise<VerifiedUpgradePaymentEvidence | null> {
    if (!query.organizationId?.trim() || !query.operationId?.trim() || !query.paymentId?.trim()) {
      return null;
    }

    const record = await this.lookup.findCapturedPayment(query);
    if (!record) return null;

    if (record.organizationId !== query.organizationId) return null;
    if (record.operationId !== query.operationId) return null;
    if (record.paymentId !== query.paymentId) return null;
    if (!record.captured || record.status !== "captured") return null;
    if (!record.capturedAt || !(record.capturedAt instanceof Date) || Number.isNaN(record.capturedAt.getTime())) {
      // Fail-closed: never substitute created_at or new Date() for missing capture time.
      return null;
    }
    if (!record.signatureVerified) return null;
    if (record.currency !== query.currency || record.amountMinor !== query.amountMinor) return null;
    if (record.refundedAmountMinor > 0) return null;
    if (record.disputeStatus === "OPEN" || record.disputeStatus === "LOST") return null;
    if (!record.periodStart || !record.periodEnd || record.periodEnd <= record.periodStart) return null;

    const evidenceFingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          organizationId: record.organizationId,
          operationId: record.operationId,
          subscriptionId: record.subscriptionId,
          paymentId: record.paymentId,
          amountMinor: record.amountMinor,
          currency: record.currency,
          capturedAt: record.capturedAt.toISOString(),
          invoiceId: record.invoiceId,
        }),
      )
      .digest("hex");

    return {
      ...query,
      provider: "RAZORPAY",
      captured: true,
      capturedAt: record.capturedAt,
      refundedAmountMinor: record.refundedAmountMinor,
      disputeStatus: record.disputeStatus,
      signatureVerified: true,
      evidenceSource: record.evidenceSource,
      evidenceFingerprint,
    };
  }
}

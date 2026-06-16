import { rfqRepository } from "@/modules/rfq/repository.mts";
import { bidRoundRepository } from "@/modules/rfq/bid-round.repository.mts";
import { computeComparableCommercialAmount } from "@/modules/shared/lib/quotation-math.mts";

const SUBMITTED = new Set(["SUBMITTED", "REVISED"]);

export type RoundComparisonResult = {
  rfqId: string;
  rfqCode: string;
  currentRound: number;
  comparisonMode: string;
  rounds: Array<{
    roundNumber: number;
    status: string;
    isBafoRound: boolean;
    submissionCount: number;
    l1VendorId: string | null;
    l1VendorName: string | null;
    l1Amount: number | null;
  }>;
  vendors: Array<{
    vendorId: string;
    vendorName: string;
    rounds: Array<{
      roundNumber: number;
      quotedAmount: number | null;
      rankLabel: string | null;
      deltaFromPrevious: number | null;
      deltaPercent: number | null;
    }>;
  }>;
};

export async function buildRoundComparison(
  rfqId: string,
): Promise<RoundComparisonResult> {
  const rfq = await rfqRepository.findById(rfqId);
  if (!rfq) throw new Error("RFQ not found");

  const bidRounds = await bidRoundRepository.findByRfq(rfqId);
  const comparisonMode = rfq.commercialComparisonMode ?? "GRAND_TOTAL";
  const vendorMap = Object.fromEntries(
    rfq.invitedVendors.map((iv) => [
      iv.vendorId,
      iv.vendor?.tradingName ?? iv.vendorId,
    ]),
  );

  const quotesByRound = new Map<number, typeof rfq.quotations>();
  for (const quote of rfq.quotations ?? []) {
    const round = quote.bidRoundNumber ?? 1;
    if (!quotesByRound.has(round)) quotesByRound.set(round, []);
    quotesByRound.get(round)!.push(quote);
  }

  const rankingByRoundVendor = new Map<string, string>();
  for (const ranking of rfq.bidRankings ?? []) {
    const roundNum =
      (ranking as { bidRoundNumber?: number }).bidRoundNumber ??
      rfq.currentBidRound ??
      1;
    if (ranking.rankLabel) {
      rankingByRoundVendor.set(`${ranking.vendorId}:${roundNum}`, ranking.rankLabel);
    }
  }

  const roundSummaries = bidRounds.map((round) => {
    const roundQuotes = (quotesByRound.get(round.roundNumber) ?? []).filter(
      (q) => SUBMITTED.has(String(q.status ?? "")),
    );
    const amounts = roundQuotes.map((q) => ({
      vendorId: q.vendorId,
      amount: computeComparableCommercialAmount(q, comparisonMode),
    }));
    const sorted = [...amounts].sort((a, b) => a.amount - b.amount);
    const l1 = sorted[0];
    return {
      roundNumber: round.roundNumber,
      status: round.status,
      isBafoRound: round.isBafoRound ?? false,
      submissionCount: roundQuotes.length,
      l1VendorId: l1?.vendorId ?? null,
      l1VendorName: l1 ? (vendorMap[l1.vendorId] ?? l1.vendorId) : null,
      l1Amount: l1?.amount ?? null,
    };
  });

  const vendorIds = [
    ...new Set((rfq.quotations ?? []).map((q) => q.vendorId)),
  ];

  const vendors = vendorIds.map((vendorId) => {
    const roundEntries = bidRounds.map((round) => {
      const quote = (quotesByRound.get(round.roundNumber) ?? []).find(
        (q) =>
          q.vendorId === vendorId &&
          SUBMITTED.has(String(q.status ?? "")),
      );
      const quotedAmount = quote
        ? computeComparableCommercialAmount(quote, comparisonMode)
        : null;
      return {
        roundNumber: round.roundNumber,
        quotedAmount,
        rankLabel:
          rankingByRoundVendor.get(`${vendorId}:${round.roundNumber}`) ?? null,
        deltaFromPrevious: null as number | null,
        deltaPercent: null as number | null,
      };
    });

    for (let i = 1; i < roundEntries.length; i++) {
      const prev = roundEntries[i - 1]!.quotedAmount;
      const curr = roundEntries[i]!.quotedAmount;
      if (prev != null && curr != null && prev > 0) {
        roundEntries[i]!.deltaFromPrevious = curr - prev;
        roundEntries[i]!.deltaPercent =
          Math.round(((curr - prev) / prev) * 10000) / 100;
      }
    }

    return {
      vendorId,
      vendorName: vendorMap[vendorId] ?? vendorId,
      rounds: roundEntries,
    };
  });

  return {
    rfqId: rfq.id,
    rfqCode: rfq.rfqCode,
    currentRound: rfq.currentBidRound ?? 1,
    comparisonMode,
    rounds: roundSummaries,
    vendors,
  };
}

/** Sync bid round entity when RFQ lifecycle changes. */
export async function syncBidRoundForRfqStatus(
  rfqId: string,
  roundNumber: number,
  rfqStatus: string,
  extra?: {
    awardedVendorId?: string;
    evaluationCompletedAt?: Date;
  },
): Promise<void> {
  const now = new Date();
  if (rfqStatus === "CLOSED") {
    await bidRoundRepository.updateRoundStatus(rfqId, roundNumber, {
      status: "SUBMISSION_CLOSED",
      closedAt: now,
    });
    return;
  }
  if (rfqStatus === "EVALUATION" || rfqStatus === "NEGOTIATION") {
    await bidRoundRepository.updateRoundStatus(rfqId, roundNumber, {
      status: "EVALUATION",
    });
    return;
  }
  if (rfqStatus === "AWARDED" || rfqStatus === "CONTRACTING") {
    await bidRoundRepository.updateRoundStatus(rfqId, roundNumber, {
      status: "COMPLETED",
      awardedVendorId: extra?.awardedVendorId ?? null,
      awardedAt: now,
      evaluationCompletedAt: extra?.evaluationCompletedAt ?? now,
    });
  }
}

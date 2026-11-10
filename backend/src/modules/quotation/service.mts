import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertVendor,
  assertBuyer,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  activityFire,
  notifyFire,
} from "@/modules/shared/lib/side-effects.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { generateQuotationCode } from "@/modules/shared/lib/code-generators.mts";
import { computeLineTotals } from "@/modules/shared/lib/quotation-math.mts";
import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { priceRevisionRepository } from "@/modules/price-revision/repository.mts";
import { bidRankingService } from "@/modules/bid-ranking/service.mts";
import { checksumForUploadUrl } from "@/utils/fileChecksum.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import { sanitizeQuotationForBuyer } from "@/modules/shared/lib/rfq-visibility.mts";
import { quotationRepository } from "./repository.mts";
import {
  assertQuotationFinalizePayload,
  assertVendorMayAccessQuotationRfq,
  assertPriceRevisionMustBeFinal,
  assertRfqAcceptingQuotations,
  assertRfqPriceRevisionSubmission,
  isPriceRevisionRfqStatus,
} from "./quotation-guards.mts";
import {
  resolveIsTechnicalForDocumentType,
  validateVendorSubmissionDocuments,
  assertVendorDocumentTypeAllowed,
  getActiveDocuments,
} from "./quotation-document-compliance.mts";
import type {
  SubmitQuotationDtoType,
  WithdrawQuotationDtoType,
  AddQuotationDocumentDtoType,
  ReplaceQuotationDocumentDtoType,
  VendorQuotationsQueryDtoType,
} from "./dto.mts";

async function notifyBuyersOfQuotation(
  organizationId: string,
  rfqId: string,
  rfqCode: string,
  vendorName: string,
  revised: boolean,
) {
  const buyerUserIds =
    await userRepository.findProcurementBuyerUserIds(organizationId);
  notifyFire(buyerUserIds, {
    title: revised ? "Quotation Revised" : "Quotation Submitted",
    bodyText: `${vendorName} ${revised ? "revised" : "submitted"} a quote on ${rfqCode}`,
    actionUrl: `/buyer/bids/${rfqId}?tab=quotations`,
  });
}

function assertQuotationEditable(
  rfqStatus: string,
  quotationStatus: string,
  priceRevisionMode = false,
): void {
  if (priceRevisionMode) {
    if (!isPriceRevisionRfqStatus(rfqStatus)) {
      throw new AppError(
        "Quotation documents cannot be changed in the current RFQ status",
        400,
      );
    }
  } else if (rfqStatus !== "OPEN") {
    throw new AppError(
      "Documents can only be changed while the RFQ is OPEN",
      400,
    );
  }
  if (!["DRAFT", "SUBMITTED", "REVISED"].includes(quotationStatus)) {
    throw new AppError("Quotation is not editable", 400);
  }
}

async function resolveQuotationSubmissionAccess(
  rfqId: string,
  vendorId: string,
  rfq: {
    status: string;
    submissionDeadline: Date | null;
    biddingTimer?: {
      status: string;
      startedAt: Date | null;
      durationValue: number;
      durationUnit: string;
    } | null;
  },
): Promise<"open" | "price_revision"> {
  const pending = await priceRevisionRepository.findPendingForVendor(
    rfqId,
    vendorId,
  );
  if (pending) {
    assertRfqPriceRevisionSubmission(rfq);
    return "price_revision";
  }
  assertRfqAcceptingQuotations(rfq as Parameters<typeof assertRfqAcceptingQuotations>[0]);
  return "open";
}

function enrichQuotationLines(
  dtoLines: SubmitQuotationDtoType["lines"],
  rfqLineItems: Array<{ id: string; quantity: Decimalish }>,
) {
  const qtyById = new Map(
    rfqLineItems.map((li) => [li.id, Number(li.quantity)]),
  );
  return dtoLines.map((line) => {
    const requested = qtyById.get(line.rfqLineItemId) ?? 0;
    const quantity = line.quantity ?? requested;
    if (requested > 0 && quantity > requested) {
      throw new AppError(
        "Available quantity cannot exceed the requested quantity for an item",
        400,
      );
    }
    return {
      ...line,
      quantity,
    };
  });
}

function parseQuoteValidUntil(
  value: Date | string | undefined,
): Date | undefined {
  if (!value) return undefined;
  return value instanceof Date ? value : new Date(value);
}

class QuotationService {
  private enforceDocumentCompliance(
    rfq: {
      requireTechnicalBid: boolean;
      documentRequirements?: Array<{
        audience: string;
        documentType: string;
        isRequired: boolean;
        isTechnical?: boolean;
      }>;
    },
    documents: Array<{ documentType: string; replacedById?: string | null }>,
  ) {
    const missing = validateVendorSubmissionDocuments(
      rfq.documentRequirements ?? [],
      documents,
      rfq.requireTechnicalBid,
    );
    if (missing.length) {
      throw new AppError("Missing required vendor submission documents", 400, {
        missing,
      });
    }
  }

  async submitQuotation(
    rfqId: string,
    dto: SubmitQuotationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);

    assertVendorMayAccessQuotationRfq(rfq, vendorId, actor.organizationId);
    const submissionAccess = await resolveQuotationSubmissionAccess(
      rfqId,
      vendorId,
      rfq,
    );
    assertPriceRevisionMustBeFinal(submissionAccess, dto.asDraft);

    const rfqLineIds = new Set(rfq.lineItems.map((li) => li.id));
    const invalidLine = dto.lines.find((l) => !rfqLineIds.has(l.rfqLineItemId));
    if (invalidLine) {
      throw new AppError(
        `Line item ${invalidLine.rfqLineItemId} does not belong to this RFQ`,
        400,
      );
    }

    const existing = await quotationRepository.findByRfqAndVendor(
      rfqId,
      vendorId,
    );

    if (submissionAccess === "price_revision") {
      if (!existing) {
        throw new AppError(
          "No submitted quotation found to revise for this price revision request",
          400,
        );
      }
      // DRAFT is allowed when the vendor saved in-progress pricing during a
      // price-revision window (e.g. autosave or a prior partial submit attempt).
      if (!["SUBMITTED", "REVISED", "DRAFT"].includes(existing.status)) {
        throw new AppError(
          "Your quotation must be submitted before revising pricing",
          400,
        );
      }
    }

    if (!dto.asDraft) {
      assertQuotationFinalizePayload(
        rfq,
        dto,
        existing?.lines?.length ?? 0,
      );

      const rfqLineIdSet = new Set(rfq.lineItems.map((li) => li.id));
      const payloadLineIds = new Set(dto.lines.map((l) => l.rfqLineItemId));
      for (const lineId of rfqLineIdSet) {
        if (!payloadLineIds.has(lineId)) {
          throw new AppError(
            "Every RFQ line must be priced before submitting",
            400,
          );
        }
      }

      const docs = getActiveDocuments(existing?.documents ?? []);
      this.enforceDocumentCompliance(rfq, docs);
    }

    const enrichedLines = enrichQuotationLines(dto.lines, rfq.lineItems);
    const pricingMode = rfq.commercialComparisonMode ?? "GRAND_TOTAL";
    const unitPriceIncludesGst =
      pricingMode === "GRAND_TOTAL" ||
      pricingMode === "INCL_GST_EXCLUDING_FREIGHT";

    // `computeLineTotals` assumes `unitPrice` is Ex-GST.
    // When buyer asks for Incl-GST pricing, convert to Ex-GST only for calculation,
    // but keep the original unitPrice (as entered by vendor) for storage/display.
    const calcLines = unitPriceIncludesGst
      ? enrichedLines.map((line) => {
          const gstPct = Number(line.gstPercent ?? 18);
          const gstFactor = 1 + gstPct / 100;
          const unitPriceExGst =
            gstFactor > 0 ? Number(line.unitPrice) / gstFactor : 0;
          return { ...line, unitPrice: unitPriceExGst };
        })
      : enrichedLines;

    const { linesWithTotals, subtotal, totalGst, grand } =
      computeLineTotals(calcLines);

    const linesWithOriginalUnitPrice = linesWithTotals.map((l, idx) => ({
      ...l,
      unitPrice: Number(enrichedLines[idx]?.unitPrice ?? l.unitPrice),
    }));

    const quoteValidUntil = parseQuoteValidUntil(dto.quoteValidUntil);
    const terms = {
      warrantyMonths: dto.warrantyMonths,
      supportMonths: dto.supportMonths,
      paymentTerms: dto.paymentTerms ?? undefined,
      deliveryLeadDays: dto.deliveryLeadDays,
      quoteValidUntil,
      commercialRemarks: dto.commercialRemarks ?? undefined,
      isTechnicallyCompliant: dto.isTechnicallyCompliant,
      technicalComplianceNote: dto.technicalComplianceNote ?? undefined,
    };

    if (!existing) {
      const quotationCode = await generateQuotationCode();
      const quotation = await quotationRepository.create({
        rfqId,
        vendorId,
        quotationCode,
        lines: linesWithOriginalUnitPrice,
        asDraft: dto.asDraft,
        ...terms,
        computedTotals: { subtotal, totalGst, grand },
      });

      if (!dto.asDraft) {
        activityFire(
          rfqId,
          `Quotation received from ${actor.name}`,
          actor.name,
        );
        auditFire({
          entityType: "Quotation",
          entityId: quotation.id,
          action: "Quotation.Submitted",
          performedByUserId: actor.sub,
          rfqId,
          vendorId,
          description: `${quotationCode} submitted — ₹${grand}`,
          ipAddress: ip,
        });

        const pendingRevision =
          await priceRevisionRepository.findPendingForVendor(rfqId, vendorId);
        if (pendingRevision) {
          await priceRevisionRepository.markCompleted(pendingRevision.id);
        }

        void notifyBuyersOfQuotation(
          rfq.organizationId,
          rfqId,
          rfq.rfqCode,
          actor.name,
          false,
        ).catch(() => {});

        void bidRankingService.refreshLiveRanks(rfqId, actor);
      } else {
        activityFire(rfqId, "Quotation draft saved", actor.name);
      }

      return quotation;
    }

    if (
      submissionAccess !== "price_revision" &&
      !rfq.allowQuotationRevisions &&
      existing.status !== "DRAFT"
    ) {
      throw new AppError("This RFQ does not allow quotation revisions", 400);
    }
    if (existing.status === "WITHDRAWN") {
      throw new AppError("Cannot revise a withdrawn quotation", 400);
    }

    const wasDraft = existing.status === "DRAFT";
    const revised = await quotationRepository.revise(
      existing.id,
      existing.version,
      {
        lines: linesWithOriginalUnitPrice,
        asDraft: dto.asDraft,
        currentStatus: existing.status,
        ...terms,
        computedTotals: { subtotal, totalGst, grand },
      },
    );

    if (!dto.asDraft) {
      const firstSubmit = wasDraft;
      activityFire(
        rfqId,
        firstSubmit
          ? `Quotation received from ${actor.name}`
          : `Quotation revised by ${actor.name}`,
        actor.name,
      );
      auditFire({
        entityType: "Quotation",
        entityId: revised.id,
        action: firstSubmit ? "Quotation.Submitted" : "Quotation.Revised",
        performedByUserId: actor.sub,
        rfqId,
        vendorId,
        description: firstSubmit
          ? `${revised.quotationCode} submitted — ₹${grand}`
          : `v${revised.version} submitted — ₹${grand}`,
        ipAddress: ip,
      });

      const pendingRevision =
        await priceRevisionRepository.findPendingForVendor(rfqId, vendorId);
      if (pendingRevision) {
        await priceRevisionRepository.markCompleted(pendingRevision.id);
      }

      void notifyBuyersOfQuotation(
        rfq.organizationId,
        rfqId,
        rfq.rfqCode,
        actor.name,
        !firstSubmit,
      ).catch(() => {});

      void bidRankingService.refreshLiveRanks(rfqId, actor);
    } else {
      activityFire(rfqId, "Quotation draft updated", actor.name);
    }

    return revised;
  }

  async getQuotation(id: string, actor: JWTPayload) {
    const q = await quotationRepository.findById(id);
    if (!q) throw new AppError("Quotation not found", 404);
    if (actor.actorType === "VENDOR" && q.vendorId !== actor.vendorId) {
      throw new AppError("Forbidden", 403);
    }
    if (actor.actorType === "BUYER") {
      const rfq = await rfqRepository.findById(q.rfqId);
      if (!rfq) throw new AppError("RFQ not found", 404);
      return sanitizeQuotationForBuyer(q, rfq);
    }
    return q;
  }

  async withdrawQuotation(
    rfqId: string,
    dto: WithdrawQuotationDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const vendorId = actor.vendorId!;
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    const q = await quotationRepository.findByRfqAndVendor(
      rfqId,
      vendorId,
    );
    if (!q) throw new AppError("Quotation not found", 404);
    if (q.status === "WITHDRAWN")
      throw new AppError("Quotation is already withdrawn", 400);

    assertRfqAcceptingQuotations(rfq);

    const updated = await quotationRepository.withdraw(q.id);

    const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
      rfq.organizationId,
    );
    const vendorName =
      rfq.invitedVendors.find((iv) => iv.vendorId === vendorId)?.vendor
        ?.tradingName ?? "A vendor";
    notifyFire(buyerUserIds, {
      title: "Quotation withdrawn",
      bodyText: `${vendorName} withdrew their quotation on ${rfq.rfqCode}`,
      actionUrl: `/buyer/bids/${rfqId}?tab=quotations`,
    });

    auditFire({
      entityType: "Quotation",
      entityId: q.id,
      action: "Quotation.Withdrawn",
      performedByUserId: actor.sub,
      rfqId,
      vendorId,
      description: dto.reason,
      ipAddress: ip,
    });

    return updated;
  }

  private async ensureQuotationDraft(
    rfqId: string,
    vendorId: string,
  ) {
    const existing = await quotationRepository.findByRfqAndVendor(
      rfqId,
      vendorId,
    );
    if (existing) return existing;

    const quotationCode = await generateQuotationCode();
    return quotationRepository.create({
      rfqId,
      vendorId,
      quotationCode,
      lines: [],
      asDraft: true,
      computedTotals: { subtotal: 0, totalGst: 0, grand: 0 },
    });
  }

  async addDocument(
    rfqId: string,
    dto: AddQuotationDocumentDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    assertVendorMayAccessQuotationRfq(
      rfq,
      actor.vendorId!,
      actor.organizationId,
    );
    const submissionAccess = await resolveQuotationSubmissionAccess(
      rfqId,
      actor.vendorId!,
      rfq,
    );

    const q = await this.ensureQuotationDraft(
      rfqId,
      actor.vendorId!,
    );
    assertQuotationEditable(
      rfq.status,
      q.status,
      submissionAccess === "price_revision",
    );

    assertVendorDocumentTypeAllowed(
      dto.documentType,
      rfq.documentRequirements ?? [],
    );

    const existingActive = await quotationRepository.findActiveDocumentByType(
      q.id,
      dto.documentType,
    );
    if (existingActive) {
      throw new AppError(
        `An active document of type "${dto.documentType}" already exists. Use the replace endpoint to supersede it.`,
        409,
      );
    }

    const isTechnical = resolveIsTechnicalForDocumentType(
      dto.documentType,
      rfq.documentRequirements ?? [],
    );

    assertUploaderOwnedFile(dto.fileUrl, actor.sub);
    const checksum = await checksumForUploadUrl(dto.fileUrl);

    const created = await quotationRepository.addDocument(q.id, {
      ...dto,
      isTechnical,
      uploadedByUserId: actor.sub,
      checksum,
    });

    auditFire({
      entityType: "QuotationDocument",
      entityId: created.id,
      action: "QuotationDocument.Added",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: actor.vendorId,
      description: `${dto.documentType}: ${dto.displayName}`,
      ipAddress: ip,
    });

    return created;
  }

  async deleteDocument(
    rfqId: string,
    docId: string,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const doc = await quotationRepository.findDocumentById(docId);
    if (!doc || doc.quotation.rfqId !== rfqId) {
      throw new AppError("Document not found", 404);
    }
    if (doc.quotation.vendorId !== actor.vendorId) {
      throw new AppError("Forbidden", 403);
    }

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (doc.quotation.status !== "DRAFT") {
      throw new AppError(
        "Documents can only be deleted from draft quotations",
        400,
      );
    }

    const deleted = await quotationRepository.deleteDocument(docId);
    if (!deleted) throw new AppError("Document not found", 404);

    auditFire({
      entityType: "QuotationDocument",
      entityId: docId,
      action: "QuotationDocument.Deleted",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: actor.vendorId,
      description: `${deleted.documentType}: ${deleted.displayName}`,
      ipAddress: ip,
    });

    return deleted;
  }

  async replaceDocument(
    rfqId: string,
    docId: string,
    dto: ReplaceQuotationDocumentDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const doc = await quotationRepository.findDocumentById(docId);
    if (!doc || doc.quotation.rfqId !== rfqId) {
      throw new AppError("Document not found", 404);
    }
    if (doc.quotation.vendorId !== actor.vendorId) {
      throw new AppError("Forbidden", 403);
    }
    if (doc.replacedById) {
      throw new AppError("This document has already been superseded", 400);
    }

    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    const submissionAccess = await resolveQuotationSubmissionAccess(
      rfqId,
      actor.vendorId!,
      rfq,
    );
    assertQuotationEditable(
      rfq.status,
      doc.quotation.status,
      submissionAccess === "price_revision",
    );

    assertUploaderOwnedFile(dto.fileUrl, actor.sub);
    const checksum = await checksumForUploadUrl(dto.fileUrl);
    const isTechnical = resolveIsTechnicalForDocumentType(
      doc.documentType,
      rfq.documentRequirements ?? [],
    );

    const replaced = await quotationRepository.replaceDocument(
      doc.quotation.id,
      docId,
      {
        ...dto,
        documentType: doc.documentType,
        isTechnical,
        uploadedByUserId: actor.sub,
        version: (doc.version ?? 1) + 1,
        checksum,
      },
    );

    auditFire({
      entityType: "QuotationDocument",
      entityId: replaced.id,
      action: "QuotationDocument.Replaced",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: actor.vendorId,
      description: `${doc.documentType} superseded — ${dto.displayName}`,
      ipAddress: ip,
    });

    return replaced;
  }

  async listByRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    const quotations = await quotationRepository.findByRfq(rfqId);
    return quotations.map((q) => sanitizeQuotationForBuyer(q, rfq));
  }

  async listMyQuotations(
    params: VendorQuotationsQueryDtoType,
    actor: JWTPayload,
  ) {
    assertVendor(actor);
    return quotationRepository.findByVendor(actor.vendorId!, params);
  }
}

export const quotationService = new QuotationService();

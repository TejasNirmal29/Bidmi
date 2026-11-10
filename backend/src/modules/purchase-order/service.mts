import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import {
  assertBuyer,
  assertBuyerCanAward,
  assertBuyerCanWrite,
  assertAdmin,
  assertVendor,
} from "@/modules/shared/lib/guards.mts";
import {
  auditFire,
  notifyFire,
  activityFire,
} from "@/modules/shared/lib/side-effects.mts";
import { generatePoCode } from "@/modules/shared/lib/code-generators.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import { userRepository } from "@/modules/shared/repositories/user.repository.mts";
import { platformConfigRepository } from "@/modules/shared/repositories/platform-config.repository.mts";
import { rfqRealtimeFire } from "@/modules/shared/lib/realtime-events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import { prisma } from "@/lib/prisma.mts";
import { hasFeature } from "@/lib/planLimits.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { assertRfqTransition } from "@/modules/shared/lib/rfq-transitions.mts";
import { quotationRepository } from "@/modules/quotation/repository.mts";
import { computeLineTotals } from "@/modules/shared/lib/quotation-math.mts";
import { pickBestSubmittedQuotationForVendor } from "@/modules/shared/lib/rfq-visibility.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { purchaseOrderRepository } from "./repository.mts";
import type { PurchaseOrderDetail } from "./repository.mts";
import { resolvePoAddresses, type PoAddressInput } from "./addresses.mts";
import {
  generatePurchaseOrderPdf,
  persistGeneratedPoPdf,
  poPdfFilename,
  readUploadFile,
  ORIGINAL_PO_DOC_TYPE,
  GENERATED_PO_DOC_TYPE,
} from "./pdf.mts";
import type {
  GeneratePurchaseOrderDtoType,
  UpdatePurchaseOrderDtoType,
  AcknowledgePurchaseOrderDtoType,
  MarkDeliveredDtoType,
  AddPoDocumentDtoType,
  UpdatePoDocumentDtoType,
  CreateLegacyPurchaseOrderDtoType,
  IssuePurchaseOrderDtoType,
  RejectPurchaseOrderDtoType,
  AmendPurchaseOrderDtoType,
  ListPurchaseOrdersQueryDtoType,
  ListVendorPurchaseOrdersQueryDtoType,
} from "./dto.mts";
import {
  missingPoInformation,
  approvalRequiredForAmount,
  isVendorVisiblePoStatus,
  isEditablePoStatus,
} from "./completeness.mts";
import { resolvePoTerms } from "./terms.mts";
import {
  allowedUploadTypes,
  defaultSendToVendor,
  isOfficialPoDocument,
  isVendorVisiblePoDocument,
} from "./documents.mts";
import {
  commitBudgetForPo,
  previewPoBudgetImpact,
  releaseBudgetForPo,
  spendBudgetForPo,
} from "@/modules/budget/ledger-actions.mts";
import { resolveBudgetLineForPo } from "@/modules/budget/ledger.mts";

function assertBuyerVisiblePurchaseOrder(po: { origin: string; organizationId: string }, actor: JWTPayload) {
  if (po.origin === "IRAVYA" && (actor.actorType !== "BUYER" || !actor.organizationId || po.organizationId !== actor.organizationId)) {
    throw new AppError("Purchase order not found", 404);
  }
}

function assertPurchaseOrderOrganization(po: PurchaseOrderDetail, actor: JWTPayload) {
  if (actor.actorType === "BUYER" && po.organizationId !== actor.organizationId) {
    throw new AppError("Purchase order not found", 404);
  }
}

function vendorVisibleDocuments<
  T extends { documentType?: string | null; sendToVendor?: boolean | null },
>(documents: T[]): T[] {
  return documents.filter((doc) => isVendorVisiblePoDocument(doc));
}

function forActor(po: PurchaseOrderDetail, actor: JWTPayload): PurchaseOrderDetail {
  if (actor.actorType === "VENDOR") {
    const { internalNotes: _hidden, documents, ...rest } = po;
    return { ...rest, documents: vendorVisibleDocuments(documents), internalNotes: null };
  }
  return po;
}

async function stampTermsIfEmpty<T extends {
  id: string;
  termsAndConditions?: string | null;
}>(po: T, defaultTerms?: string | null): Promise<T> {
  const next = resolvePoTerms(po.termsAndConditions, defaultTerms);
  if ((po.termsAndConditions ?? "").trim()) return po;
  await purchaseOrderRepository.updateDraft(po.id, {
    termsAndConditions: next,
  });
  return { ...po, termsAndConditions: next };
}

function decorateLineItems(po: PurchaseOrderDetail): PurchaseOrderDetail {
  return {
    ...po,
    lineItems: po.lineItems.map((line) => ({
      ...line,
      itemDescription: line.itemDescription ?? line.rfqLineItem?.description ?? null,
    })),
  };
}

function decoratePo(
  po: PurchaseOrderDetail | null,
  actor: JWTPayload,
  config?: {
    poRequireApproval?: boolean | null;
    poApprovalThreshold?: Decimalish;
    poDefaultTerms?: string | null;
    companyName?: string | null;
    companyAddress?: string | null;
    companyCity?: string | null;
    companyState?: string | null;
    companyPincode?: string | null;
    companyPhone?: string | null;
    companyGstNumber?: string | null;
    companyContactName?: string | null;
  } | null,
  budgetImpact?: Awaited<ReturnType<typeof resolveBudgetLineForPo>> | null,
) {
  if (!po) return po;
  const visible = forActor(decorateLineItems(po), actor);
  const withAddresses = {
    ...visible,
    ...resolvePoAddresses(visible as unknown as PoAddressInput, {
      companyName: config?.companyName,
      companyAddress: config?.companyAddress,
      companyCity: config?.companyCity,
      companyState: config?.companyState,
      companyPincode: config?.companyPincode,
      companyPhone: config?.companyPhone,
      companyGstNumber: config?.companyGstNumber,
      companyContactName: config?.companyContactName,
      deliveryLocation: visible.rfq?.deliveryLocation ?? null,
    }),
  };
  const defaultTerms = resolvePoTerms(null, config?.poDefaultTerms);
  const termsAndConditions = resolvePoTerms(
    withAddresses.termsAndConditions,
    defaultTerms,
  );
  if (actor.actorType === "VENDOR") {
    return { ...withAddresses, termsAndConditions };
  }

  const missing = missingPoInformation({
    ...withAddresses,
    termsAndConditions,
  });
  const amount = Number(withAddresses.netPayableAmount ?? 0);
  const isAdmin = actor.buyerPermission === "PROCUREMENT_ADMIN";
  const status = String(withAddresses.status ?? "");
  return {
    ...withAddresses,
    termsAndConditions,
    defaultTerms,
    platformCompanyName: config?.companyName ?? null,
    missingInformation: missing,
    budgetImpact: budgetImpact ?? undefined,
    workflow: {
      canEdit: isEditablePoStatus(status) && isAdmin,
      canSubmit: status === "DRAFT" && isAdmin,
      canApprove:
        status === "PENDING_APPROVAL" &&
        isAdmin &&
        withAddresses.submittedByUserId !== actor.sub,
      canReject:
        isAdmin && (status === "PENDING_APPROVAL" || status === "APPROVED"),
      canSend:
        isAdmin &&
        missing.length === 0 &&
        (status === "APPROVED" ||
          (status === "DRAFT" && !approvalRequiredForAmount(amount, config))),
      canAmend:
        (status === "ISSUED" || status === "ACKNOWLEDGED") && isAdmin,
      approvalRequired: approvalRequiredForAmount(amount, config),
      complete: missing.length === 0,
    },
  };
}

async function loadBudgetImpact(
  po: PurchaseOrderDetail | null,
  actor: JWTPayload,
) {
  if (!po || actor.actorType === "VENDOR") return null;
  return resolveBudgetLineForPo({
    id: po.id,
    netPayableAmount: po.netPayableAmount,
    budgetLineId: po.budgetLineId,
    issuedAt: po.issuedAt,
    deliveredAt: po.deliveredAt,
    rfq: po.rfq
      ? {
          id: po.rfq.id,
          requestingDept: po.rfq.requestingDept,
          category: po.rfq.category,
          currency: po.currency ?? po.rfq?.currency ?? "INR",
        }
      : null,
  });
}

async function decoratePoWithBudget(
  po: PurchaseOrderDetail | null,
  actor: JWTPayload,
  config?: Parameters<typeof decoratePo>[2],
) {
  if (!po) return po;
  const budgetImpact = await loadBudgetImpact(po, actor);
  return decoratePo(po, actor, config, budgetImpact);
}

class PurchaseOrderService {
  async generatePurchaseOrder(
    rfqId: string,
    dto: GeneratePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const rfq = await rfqRepository.findById(rfqId);
    if (!rfq) throw new AppError("RFQ not found", 404);
    if (!["AWARDED", "CONTRACTING"].includes(rfq.status)) {
      throw new AppError(
        `Purchase orders can only be generated after award (current status: ${rfq.status}). Award the vendor first, then create a draft PO.`,
        400,
      );
    }
    if (!rfq.awardedVendorId)
      throw new AppError("RFQ has no awarded vendor", 400);

    const existingPos = await purchaseOrderRepository.findByRfq(rfqId);
    const activePos = existingPos.filter(
      (po: { status: string }) =>
        po.status !== "CANCELLED" && po.status !== "SUPERSEDED",
    );
    if (activePos.length > 0) {
      throw new AppError(
        "A purchase order already exists for this RFQ. Open the existing PO to edit, submit, or send it. After it is sent, create a revision instead of a new PO.",
        409,
      );
    }

    const awardedQuotation = pickBestSubmittedQuotationForVendor(
      rfq.quotations,
      rfq.awardedVendorId,
      rfq.commercialComparisonMode ?? "GRAND_TOTAL",
    );
    if (!awardedQuotation) {
      throw new AppError(
        "Could not find submitted quotation for awarded vendor",
        400,
      );
    }

    const fullQuotation = await quotationRepository.findById(
      awardedQuotation.id,
    );
    if (!fullQuotation) throw new AppError("Quotation data not found", 400);

    const poCode = await generatePoCode();
    const config = await platformConfigRepository.get();
    const addresses = resolvePoAddresses(dto, {
      companyName: config?.companyName,
      companyAddress: config?.companyAddress,
      companyCity: config?.companyCity,
      companyState: config?.companyState,
      companyPincode: config?.companyPincode,
      companyPhone: config?.companyPhone,
      companyGstNumber: config?.companyGstNumber,
      companyContactName: config?.companyContactName,
      deliveryLocation: rfq.deliveryLocation,
    });

    const lineItems = fullQuotation.lines.map((l) => ({
      rfqLineItemId: l.rfqLineItemId,
      itemName: l.rfqLineItem.name,
      itemDescription: l.rfqLineItem.description?.trim() || undefined,
      quantity: Number(l.quantity),
      uom: l.rfqLineItem.uom,
      unitPrice: Number(l.unitPrice),
      gstPercent: Number(l.gstPercent),
      discountPercent: Number(l.discountPercent ?? 0),
      lineTotal: Number(l.lineTotal),
      warrantyMonths: l.warrantyMonths ?? undefined,
    }));

    const subtotalAmount = Number(fullQuotation.subtotalAmount);
    const totalGstAmount = Number(fullQuotation.totalGstAmount);
    const netPayableAmount = Number(fullQuotation.grandTotal);

    if (rfq.status !== "CONTRACTING") {
      assertRfqTransition(rfq.status, "CONTRACTING", "generate purchase order");
    }

    const poPayload = {
      poCode,
      rfqId,
      vendorId: rfq.awardedVendorId,
      origin: "LIVE" as const,
      subtotalAmount,
      totalGstAmount,
      netPayableAmount,
      paymentTerms: dto.paymentTerms ?? fullQuotation.paymentTerms ?? undefined,
      deliveryTerms:
        dto.deliveryTerms ??
        (fullQuotation.deliveryLeadDays
          ? `Delivery within ${fullQuotation.deliveryLeadDays} day(s)`
          : undefined),
      termsAndConditions: resolvePoTerms(
        dto.termsAndConditions,
        config?.poDefaultTerms,
      ),
      internalNotes: dto.internalNotes ?? undefined,
      expectedDeliveryDate: dto.expectedDeliveryDate ?? rfq.expectedDelivery ?? undefined,
      validUntil: dto.validUntil ?? fullQuotation.quoteValidUntil ?? undefined,
      ...addresses,
      lineItems,
    };

    const po = await prisma.$transaction(async (tx) => {
      const active = await tx.purchaseOrder.findFirst({
        where: {
          rfqId,
          origin: "LIVE",
          status: { notIn: ["CANCELLED", "SUPERSEDED"] },
        },
        select: { id: true },
      });
      if (active) {
        throw new AppError(
          "A purchase order already exists for this RFQ. Open the existing PO to edit, submit, or send it. After it is sent, create a revision instead of a new PO.",
          409,
        );
      }
      const created = await purchaseOrderRepository.create(poPayload, tx);
      if (rfq.status !== "CONTRACTING") {
        await tx.rfq.update({
          where: { id: rfqId },
          data: { status: "CONTRACTING" },
        });
      }
      return created;
    });

    activityFire(rfqId, `Purchase Order ${poCode} generated`, actor.name);
    auditFire({
      entityType: "PurchaseOrder",
      entityId: po.id,
      action: "PurchaseOrder.Generated",
      performedByUserId: actor.sub,
      rfqId,
      vendorId: rfq.awardedVendorId,
      description: `${poCode} generated — ₹${netPayableAmount}`,
      ipAddress: ip,
    });

    return decoratePo(
      po,
      actor,
      config,
    );
  }

  async createLegacyPurchaseOrder(
    dto: CreateLegacyPurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const vendor = await vendorRepository.findById(dto.vendorId);
    if (!vendor) throw new AppError("Vendor not found", 404);

    const poCode = dto.poCode?.trim() || (await generatePoCode());
    if (dto.poCode?.trim()) {
      const clash = await purchaseOrderRepository.findByPoCode(poCode);
      if (clash) throw new AppError("A purchase order with this number already exists", 409);
    }

    const config = await platformConfigRepository.get();
    const addresses = resolvePoAddresses(dto, {
      companyName: config?.companyName,
      companyAddress: config?.companyAddress,
      companyCity: config?.companyCity,
      companyState: config?.companyState,
      companyPincode: config?.companyPincode,
      companyPhone: config?.companyPhone,
      companyGstNumber: config?.companyGstNumber,
      companyContactName: config?.companyContactName,
    });
    const subtotalAmount = dto.subtotalAmount ?? dto.netPayableAmount;
    const totalGstAmount = dto.totalGstAmount ?? 0;
    const po = await purchaseOrderRepository.create({
      poCode,
      vendorId: dto.vendorId,
      origin: "LEGACY",
      status: "DRAFT",
      subtotalAmount,
      totalGstAmount,
      netPayableAmount: dto.netPayableAmount,
      paymentTerms: dto.paymentTerms,
      deliveryTerms: dto.deliveryTerms,
      termsAndConditions: resolvePoTerms(
        dto.termsAndConditions,
        config?.poDefaultTerms,
      ),
      internalNotes: dto.internalNotes,
      expectedDeliveryDate: dto.expectedDeliveryDate,
      ...addresses,
      lineItems: [],
    });

    await purchaseOrderRepository.addDocument(po.id, {
      documentType: ORIGINAL_PO_DOC_TYPE,
      displayName: dto.displayName,
      fileUrl: dto.fileUrl,
      fileSizeBytes: dto.fileSizeBytes,
      mimeType: dto.mimeType,
      uploadedByUserId: actor.sub,
      sendToVendor: true,
    });

    auditFire({
      entityType: "PurchaseOrder",
      entityId: po.id,
      action: "PurchaseOrder.LegacyFiled",
      performedByUserId: actor.sub,
      vendorId: dto.vendorId,
      description: `${poCode} filed as a draft old purchase order`,
      ipAddress: ip,
    });

    const saved = await purchaseOrderRepository.findById(po.id);
    return decoratePo(saved, actor, config);
  }

  async listBuyerPurchaseOrders(
    actor: JWTPayload,
    query: ListPurchaseOrdersQueryDtoType,
  ) {
    assertBuyer(actor);
    if (!actor.organizationId) throw new AppError("Organization context required", 403);
    return purchaseOrderRepository.findAllForBuyer({ ...query, organizationId: actor.organizationId });
  }

  async getPurchaseOrder(id: string, actor: JWTPayload) {
    const po = actor.actorType === "VENDOR" && actor.vendorId
      ? await purchaseOrderRepository.findByIdForVendor(id, actor.vendorId)
      : await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (actor.actorType === "VENDOR") {
      if (po.vendorId !== actor.vendorId || !isVendorVisiblePoStatus(po.status)) {
        throw new AppError("Forbidden", 403);
      }
      const config = await platformConfigRepository.get();
      return decoratePo(po, actor, config);
    }
    assertBuyer(actor);
    assertPurchaseOrderOrganization(po, actor);
    const config = await platformConfigRepository.get();
    return decoratePoWithBudget(po, actor, config);
  }

  async getBudgetPreview(
    id: string,
    actor: JWTPayload,
    query?: {
      amount?: number;
      budgetLineId?: string;
      department?: string;
      category?: string;
      year?: number;
      month?: number;
    },
  ) {
    assertBuyer(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertPurchaseOrderOrganization(po, actor);
    return previewPoBudgetImpact(po, query);
  }

  async exportPdf(id: string, actor: JWTPayload) {
    const po = actor.actorType === "VENDOR" && actor.vendorId
      ? await purchaseOrderRepository.findByIdForVendor(id, actor.vendorId)
      : await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (actor.actorType === "VENDOR") {
      if (po.vendorId !== actor.vendorId || !isVendorVisiblePoStatus(po.status)) {
        throw new AppError("Forbidden", 403);
      }
    } else {
      assertBuyer(actor);
      assertPurchaseOrderOrganization(po, actor);
    }

    const iravyaIssuancePersisted = po.origin === "IRAVYA" && Boolean(po.issuedAt || po.vendorNameSnapshot);
    if (po.origin === "LEGACY" || iravyaIssuancePersisted) {
      const documentType = po.origin === "IRAVYA" ? GENERATED_PO_DOC_TYPE : ORIGINAL_PO_DOC_TYPE;
      const original =
        po.documents.find((doc) => doc.documentType === documentType) ??
        (po.origin === "LEGACY" ? po.documents[0] : undefined);
      const uploaded = readUploadFile(original?.fileUrl);
      if (uploaded) {
        return {
          buffer: uploaded.buffer,
          filename: original?.displayName || uploaded.filename,
          mimeType: original?.mimeType || "application/octet-stream",
        };
      }
      if (po.origin === "IRAVYA") {
        throw new AppError("Issued purchase order document is unavailable", 404);
      }
    }

    const config = await platformConfigRepository.get();
    const resolvedAddresses = resolvePoAddresses(po as unknown as PoAddressInput, {
      companyName: config?.companyName,
      companyAddress: config?.companyAddress,
      companyCity: config?.companyCity,
      companyState: config?.companyState,
      companyPincode: config?.companyPincode,
      companyPhone: config?.companyPhone,
      companyGstNumber: config?.companyGstNumber,
      companyContactName: config?.companyContactName,
      deliveryLocation: po.rfq?.deliveryLocation ?? null,
    });

    const buffer = await generatePurchaseOrderPdf({ ...po, ...resolvedAddresses });
    return {
      buffer,
      filename: poPdfFilename(po.poCode),
      mimeType: "application/pdf",
    };
  }

  async updatePurchaseOrder(
    id: string,
    dto: UpdatePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (!isEditablePoStatus(po.status)) {
      throw new AppError(
        po.status === "PENDING_APPROVAL"
          ? "This purchase order is in review. Reject it to draft if you need to edit Terms of Purchase."
          : "This purchase order has been sent and cannot be edited. Create a revision instead.",
        400,
      );
    }

    const config = await platformConfigRepository.get();
    const addresses = resolvePoAddresses(
      { ...po, ...dto },
      {
        companyName: po.billingCompanyName,
        deliveryLocation: po.rfq?.deliveryLocation,
      },
    );

    const nextTerms = resolvePoTerms(
      dto.termsAndConditions === undefined
        ? po.termsAndConditions
        : dto.termsAndConditions,
      config?.poDefaultTerms,
    );
    const termsChanged =
      dto.termsAndConditions !== undefined &&
      nextTerms !== resolvePoTerms(po.termsAndConditions, config?.poDefaultTerms);

    const header = await purchaseOrderRepository.updateDraft(id, {
      paymentTerms: dto.paymentTerms ?? po.paymentTerms ?? undefined,
      deliveryTerms: dto.deliveryTerms ?? po.deliveryTerms ?? undefined,
      termsAndConditions: nextTerms,
      internalNotes: dto.internalNotes ?? po.internalNotes ?? undefined,
      expectedDeliveryDate:
        dto.expectedDeliveryDate === undefined
          ? (po.expectedDeliveryDate ?? undefined)
          : dto.expectedDeliveryDate,
      validUntil:
        dto.validUntil === undefined
          ? (po.validUntil ?? undefined)
          : dto.validUntil,
      rejectionReason: null,
      ...addresses,
    });

    let updated = header;
    if (dto.lineItems) {
      const existing = po.lineItems ?? [];
      if (dto.lineItems.length !== existing.length) {
        throw new AppError(
          "Line items cannot be added or removed. Product name and price stay as awarded.",
          400,
        );
      }
      const existingById = new Map(existing.map((line) => [line.id, line]));

      const lockedLines = dto.lineItems.map((line) => {
        const current =
          (line.id ? existingById.get(line.id) : undefined) ??
          existing.find((row) => row.rfqLineItemId && row.rfqLineItemId === line.rfqLineItemId);
        if (!current) {
          throw new AppError("Line items cannot be added or removed", 400);
        }
        return {
          rfqLineItemId: current.rfqLineItemId ?? undefined,
          itemName: current.itemName,
          itemDescription:
            current.itemDescription ??
            current.rfqLineItem?.description ??
            undefined,
          quantity: line.quantity,
          uom: current.uom,
          unitPrice: Number(current.unitPrice),
          gstPercent: line.gstPercent,
          gstInclusive: current.gstInclusive,
          taxClassification: current.taxClassification,
          taxRuleCode: current.taxRuleCode,
          isTaxExempt: current.isTaxExempt,
          discountPercent: line.discountPercent ?? 0,
          warrantyMonths: line.warrantyMonths ?? current.warrantyMonths ?? undefined,
        };
      });

      const totals = computeLineTotals(
        lockedLines.map((line) => ({
          rfqLineItemId: line.rfqLineItemId ?? "",
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          gstPercent: line.gstPercent,
          discountPercent: line.discountPercent ?? 0,
        })),
      );
      updated = await purchaseOrderRepository.replaceLineItems(
        id,
        lockedLines.map((line, index) => ({
          ...line,
          lineTotal: totals.linesWithTotals[index]?.lineTotal ?? 0,
        })),
        {
          subtotalAmount: totals.subtotal,
          totalGstAmount: totals.totalGst,
          netPayableAmount: totals.grand,
        },
      );
    }

    const amountChanged =
      Number(updated.netPayableAmount) !== Number(po.netPayableAmount);
    if (
      po.status === "APPROVED" &&
      (amountChanged || termsChanged) &&
      approvalRequiredForAmount(Number(updated.netPayableAmount), config)
    ) {
      updated = await purchaseOrderRepository.updateStatus(
        id,
        {
          status: "DRAFT",
          submittedAt: null,
          approvedAt: null,
          approvedByUserId: null,
        },
        "APPROVED",
      ) ?? updated;
    }

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Updated",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      ipAddress: ip,
    });

    return decoratePo(
      updated,
      actor,
      config,
    );
  }

  async submitForApproval(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status !== "DRAFT") {
      throw new AppError("Only DRAFT purchase orders can be submitted for approval", 400);
    }
    const config = await platformConfigRepository.get();
    const ready = await stampTermsIfEmpty(po, config?.poDefaultTerms);
    const missing = missingPoInformation(ready);
    if (missing.length) {
      throw new AppError(
        `Complete missing information before submitting: ${missing.map((item) => item.label).join("; ")}`,
        400,
      );
    }

    const workflowOn = actor.organizationId
      ? await hasFeature(actor.organizationId, "approvalWorkflow")
      : false;
    const needsApproval =
      workflowOn &&
      approvalRequiredForAmount(Number(ready.netPayableAmount), config);
    const nextStatus = needsApproval ? "PENDING_APPROVAL" : "APPROVED";
    const updated = await purchaseOrderRepository.updateStatus(
      id,
      {
        status: nextStatus,
        submittedAt: new Date(),
        submittedByUserId: actor.sub,
        approvedAt: needsApproval ? null : new Date(),
        approvedByUserId: needsApproval ? null : actor.sub,
        rejectionReason: null,
      },
      "DRAFT",
    );
    if (!updated) {
      throw new AppError("This purchase order is no longer a draft", 409);
    }

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: needsApproval
        ? "PurchaseOrder.SubmittedForApproval"
        : "PurchaseOrder.Approved",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      description: needsApproval
        ? "Submitted for internal approval"
        : "Auto-approved under the organization threshold",
      ipAddress: ip,
    });

    return decoratePo(
      updated,
      actor,
      config,
    );
  }

  async approvePurchaseOrder(id: string, actor: JWTPayload, ip?: string) {
    assertAdmin(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status !== "PENDING_APPROVAL") {
      throw new AppError("Only POs pending approval can be approved", 400);
    }
    if (!po.submittedByUserId) {
      throw new AppError(
        "This purchase order has no recorded submitter. Reject it and have it submitted again before approval.",
        400,
      );
    }
    if (po.submittedByUserId === actor.sub) {
      throw new AppError(
        "A different procurement admin must approve this purchase order",
        403,
      );
    }
    const missing = missingPoInformation(po);
    if (missing.length) {
      throw new AppError(
        `Complete missing information before approval: ${missing.map((item) => item.label).join("; ")}`,
        400,
      );
    }

    const updated = await purchaseOrderRepository.updateStatus(
      id,
      {
        status: "APPROVED",
        approvedAt: new Date(),
        approvedByUserId: actor.sub,
        rejectionReason: null,
      },
      "PENDING_APPROVAL",
    );
    if (!updated) {
      throw new AppError("This purchase order is no longer pending approval", 409);
    }
    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Approved",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      ipAddress: ip,
    });
    const config = await platformConfigRepository.get();
    return decoratePo(
      updated,
      actor,
      config,
    );
  }

  async rejectPurchaseOrder(
    id: string,
    dto: RejectPurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertAdmin(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status !== "PENDING_APPROVAL" && po.status !== "APPROVED") {
      throw new AppError(
        "Only unsent purchase orders in review or ready can be rejected",
        400,
      );
    }

    const updated = await purchaseOrderRepository.updateStatus(
      id,
      {
        status: "DRAFT",
        submittedAt: null,
        submittedByUserId: null,
        approvedAt: null,
        approvedByUserId: null,
        rejectionReason: dto.reason,
      },
      ["PENDING_APPROVAL", "APPROVED"],
    );
    if (!updated) {
      throw new AppError("This purchase order can no longer be rejected", 409);
    }
    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Rejected",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      description: dto.reason,
      ipAddress: ip,
    });
    const config = await platformConfigRepository.get();
    return decoratePo(
      updated,
      actor,
      config,
    );
  }

  async issuePurchaseOrder(
    id: string,
    dto: IssuePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status !== "APPROVED") {
      // Budget-commit retry path:
      // If the PO is already sent/acknowledged/delivered but the budget COMMIT is missing,
      // allow completing the ledger commit without repeating side-effects.
      if (
        ["ISSUED", "ACKNOWLEDGED", "DELIVERED"].includes(po.status) &&
        dto.budget?.deduct !== false
      ) {
        const refreshed = await purchaseOrderRepository.findById(id);
        if (!refreshed) throw new AppError("Purchase order not found", 404);

        const hasCommit = await prisma.budgetTransaction.findFirst({
          where: { purchaseOrderId: id, type: "COMMIT" },
        });

        if (!hasCommit) {
          const config = await platformConfigRepository.get();
          const preview = await previewPoBudgetImpact(refreshed, dto.budget);
          if (preview.matched || dto.budget?.budgetLineId) {
            if (
              preview.overBudget &&
              dto.budget?.acknowledgeOverBudget !== true
            ) {
              throw new AppError(
                "This PO exceeds available budget. Confirm to proceed over budget.",
                400,
              );
            }
            await commitBudgetForPo(id, actor.sub, dto.budget, ip);
          }
          return {
            ...(await decoratePoWithBudget(refreshed, actor, config)),
            emailSent: false,
          };
        }

        const config = await platformConfigRepository.get();
        return {
          ...(await decoratePoWithBudget(refreshed, actor, config)),
          emailSent: false,
        };
      }

      throw new AppError(
        "Send to vendor is only available after the purchase order is approved",
        400,
      );
    }
    if (dto.confirm !== true) {
      throw new AppError("Confirm send to vendor before issuing the purchase order", 400);
    }
    const config = await platformConfigRepository.get();
    const ready = await stampTermsIfEmpty(po, config?.poDefaultTerms);
    const missing = missingPoInformation(ready);
    if (missing.length) {
      throw new AppError(
        `Complete missing information before sending: ${missing.map((item) => item.label).join("; ")}`,
        400,
      );
    }

    if (dto.budget?.deduct !== false) {
      const preview = await previewPoBudgetImpact(ready, dto.budget);
      if (preview.matched || dto.budget?.budgetLineId) {
        if (preview.overBudget && dto.budget?.acknowledgeOverBudget !== true) {
          throw new AppError(
            "This PO exceeds available budget. Confirm to proceed over budget.",
            400,
          );
        }
      }
    }

    let iravyaPdfAttachment: { filename: string; content: Buffer; contentType: string } | undefined;
    if (po.origin === "IRAVYA") {
      try {
        const resolvedAddresses = resolvePoAddresses(ready as unknown as PoAddressInput, {
          companyName: config?.companyName,
          companyAddress: config?.companyAddress,
          companyCity: config?.companyCity,
          companyState: config?.companyState,
          companyPincode: config?.companyPincode,
          companyPhone: config?.companyPhone,
          companyGstNumber: config?.companyGstNumber,
          companyContactName: config?.companyContactName,
          deliveryLocation: ready.rfq?.deliveryLocation ?? null,
        });
        const buffer = await generatePurchaseOrderPdf({ ...ready, status: "ISSUED", issuedAt: new Date(), ...resolvedAddresses });
        iravyaPdfAttachment = { filename: poPdfFilename(po.poCode), content: buffer, contentType: "application/pdf" };
      } catch (error) {
        console.error("[po] Failed to create Iravya PDF before issue", error instanceof Error ? error.name : "UnknownError");
        throw new AppError("Could not prepare the final PO PDF; the purchase order was not issued", 500);
      }
    }

    const amount = Number(ready.netPayableAmount);
    const updated = await purchaseOrderRepository.issueApprovedWithVendorStats(
      id,
      po.vendorId,
      amount,
      po.parentPoId,
      actor.organizationId ?? undefined,
      po.origin,
      iravyaPdfAttachment,
      ready.vendor?.tradingName ?? po.vendor?.tradingName ?? null,
    );
    if (!updated) {
      // Idempotency / race handling:
      // If another request already moved the PO to ISSUED, ensure budget ledger commit exists (when requested),
      // but do not repeat side-effects (PDF/email/notifications).
      const refreshed = await purchaseOrderRepository.findById(id);
      if (!refreshed) throw new AppError("Purchase order not found", 404);

      if (dto.budget?.deduct !== false) {
        const hasCommit = await prisma.budgetTransaction.findFirst({
          where: { purchaseOrderId: id, type: "COMMIT" },
        });
        if (!hasCommit) {
          const preview = await previewPoBudgetImpact(refreshed, dto.budget);
          if (preview.matched || dto.budget?.budgetLineId) {
            if (preview.overBudget && dto.budget?.acknowledgeOverBudget !== true) {
              throw new AppError(
                "This PO exceeds available budget. Confirm to proceed over budget.",
                400,
              );
            }
            await commitBudgetForPo(id, actor.sub, dto.budget, ip);
          }
        }
      }

      return {
        ...(await decoratePoWithBudget(refreshed, actor, config)),
        emailSent: false,
      };
    }

    let pdfAttachment:
      | { filename: string; content: Buffer; contentType: string }
      | undefined;
    try {
      if (po.origin === "IRAVYA" && iravyaPdfAttachment) {
        await persistGeneratedPoPdf({ purchaseOrderId: id, poCode: po.poCode, buffer: iravyaPdfAttachment.content, uploadedByUserId: actor.sub });
        pdfAttachment = iravyaPdfAttachment;
      } else if (po.origin === "LEGACY") {
        const original =
          po.documents.find((doc) => doc.documentType === ORIGINAL_PO_DOC_TYPE) ??
          po.documents[0];
        const uploaded = readUploadFile(original?.fileUrl);
        if (uploaded) {
          pdfAttachment = {
            filename: original?.displayName || uploaded.filename,
            content: uploaded.buffer,
            contentType: original?.mimeType || "application/octet-stream",
          };
        }
      } else {
        const resolvedAddresses = resolvePoAddresses(
          updated as unknown as PoAddressInput,
          {
            companyName: config?.companyName,
            companyAddress: config?.companyAddress,
            companyCity: config?.companyCity,
            companyState: config?.companyState,
            companyPincode: config?.companyPincode,
            companyPhone: config?.companyPhone,
            companyGstNumber: config?.companyGstNumber,
            companyContactName: config?.companyContactName,
            deliveryLocation: updated.rfq?.deliveryLocation ?? null,
          },
        );
        const buffer = await generatePurchaseOrderPdf({
          ...updated,
          ...resolvedAddresses,
        });
        const stored = await persistGeneratedPoPdf({
          purchaseOrderId: id,
          poCode: po.poCode,
          buffer,
          uploadedByUserId: actor.sub,
        });
        pdfAttachment = {
          filename: stored.filename,
          content: buffer,
          contentType: "application/pdf",
        };
      }
    } catch (err) {
      console.error("[po] Failed to attach purchase order file", err);
    }

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Issued",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      ipAddress: ip,
    });

    const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
      po.vendorId,
    ]);

    notifyFire(vendorUserIds, {
      title: "Purchase Order Issued",
      bodyText: `Purchase order ${po.poCode} has been issued to you`,
      actionUrl: `/vendor/purchase-orders/${id}`,
    });

    const emailQueued = Boolean(po.vendor?.primaryEmail && await prisma.emailOutbox.findUnique({
      where: { idempotencyKey: `purchase-order-issued:${id}` }, select: { id: true },
    }));

    const issued = await purchaseOrderRepository.findById(id);
    if (po.rfqId) {
      rfqRealtimeFire(SOCKET_EVENTS.RFQ_UPDATED, { rfqId: po.rfqId });
    }

    try {
      const preview = await previewPoBudgetImpact(ready, dto.budget);
      if (
        dto.budget?.deduct !== false &&
        (preview.matched || dto.budget?.budgetLineId)
      ) {
        await commitBudgetForPo(id, actor.sub, dto.budget, ip);
      }
    } catch (err) {
      console.error("[po] Budget commit failed after issue", err);
      if (err instanceof AppError) throw err;
      throw new AppError("Budget commit failed after issue", 500);
    }

    const refreshed = await purchaseOrderRepository.findById(id);
    return {
      ...(await decoratePoWithBudget(refreshed, actor, config)),
      emailSent: false,
      emailQueued,
    };
  }

  async amendPurchaseOrder(
    id: string,
    dto: AmendPurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (!["ISSUED", "ACKNOWLEDGED"].includes(po.status)) {
      throw new AppError(
        "Revisions can only be created from a sent purchase order",
        400,
      );
    }
    const openChild = await purchaseOrderRepository.findOpenChild(id);
    if (openChild) {
      throw new AppError(
        `A revision already exists (${openChild.poCode}). Open that draft instead of creating another.`,
        409,
      );
    }

    const revisionNumber = (po.revisionNumber ?? 1) + 1;
    const poCode = `${po.poCode.replace(/\/R\d+$/, "")}/R${revisionNumber}`.slice(
      0,
      40,
    );
    const clash = await purchaseOrderRepository.findByPoCode(poCode);
    const nextCode = clash ? await generatePoCode() : poCode;
    const config = await platformConfigRepository.get();

    const created = await purchaseOrderRepository.create({
      poCode: nextCode,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      origin: po.origin,
      status: "DRAFT",
      parentPoId: id,
      revisionNumber,
      amendmentReason: dto.reason,
      subtotalAmount: Number(po.subtotalAmount),
      totalGstAmount: Number(po.totalGstAmount),
      netPayableAmount: Number(po.netPayableAmount),
      paymentTerms: po.paymentTerms ?? undefined,
      deliveryTerms: po.deliveryTerms ?? undefined,
      termsAndConditions: po.termsAndConditions ?? undefined,
      internalNotes: po.internalNotes ?? undefined,
      expectedDeliveryDate: po.expectedDeliveryDate ?? undefined,
      validUntil: po.validUntil ?? undefined,
      billingCompanyName: po.billingCompanyName ?? undefined,
      billingContactName: po.billingContactName ?? undefined,
      billingPhone: po.billingPhone ?? undefined,
      billingAddress: po.billingAddress ?? undefined,
      billingCity: po.billingCity ?? undefined,
      billingState: po.billingState ?? undefined,
      billingPincode: po.billingPincode ?? undefined,
      billingGstNumber: po.billingGstNumber ?? undefined,
      shippingSameAsBilling: po.shippingSameAsBilling,
      shippingCompanyName: po.shippingCompanyName ?? undefined,
      shippingContactName: po.shippingContactName ?? undefined,
      shippingPhone: po.shippingPhone ?? undefined,
      shippingAddress: po.shippingAddress ?? undefined,
      shippingCity: po.shippingCity ?? undefined,
      shippingState: po.shippingState ?? undefined,
      shippingPincode: po.shippingPincode ?? undefined,
      shippingGstNumber: po.shippingGstNumber ?? undefined,
      lineItems: (po.lineItems ?? []).map((line) => ({
        rfqLineItemId: line.rfqLineItemId ?? undefined,
        itemName: line.itemName,
        itemDescription:
          line.itemDescription ?? line.rfqLineItem?.description ?? undefined,
        quantity: Number(line.quantity),
        uom: line.uom,
        unitPrice: Number(line.unitPrice),
        gstPercent: Number(line.gstPercent),
        discountPercent: Number(line.discountPercent ?? 0),
        lineTotal: Number(line.lineTotal),
        warrantyMonths: line.warrantyMonths ?? undefined,
      })),
    });

    auditFire({
      entityType: "PurchaseOrder",
      entityId: created.id,
      action: "PurchaseOrder.AmendmentCreated",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      description: dto.reason,
      ipAddress: ip,
    });

    return decoratePo(
      created,
      actor,
      config,
    );
  }

  async cancelPurchaseOrder(id: string, actor: JWTPayload, ip?: string) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (!["DRAFT", "PENDING_APPROVAL", "APPROVED", "ISSUED", "ACKNOWLEDGED"].includes(po.status)) {
      throw new AppError(
        "Only draft, pending, approved, sent, or acknowledged purchase orders can be cancelled",
        400,
      );
    }

    await releaseBudgetForPo(id, actor.sub, "PO cancelled", ip);

    const updated = await purchaseOrderRepository.cancelCancellableWithVendorStats(
      id,
      po.vendorId,
      Number(po.netPayableAmount),
    );
    if (!updated) {
      throw new AppError("This purchase order can no longer be cancelled", 409);
    }

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Cancelled",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      ipAddress: ip,
    });

    if (po.status === "ISSUED") {
      const vendorUserIds = await vendorMemberRepository.findUserIdsByVendorIds([
        po.vendorId,
      ]);
      notifyFire(vendorUserIds, {
        title: "Purchase Order Cancelled",
        bodyText: `Purchase order ${po.poCode} has been cancelled`,
        actionUrl: `/vendor/purchase-orders/${id}`,
      });
    }

    return updated;
  }

  async acknowledgePurchaseOrder(
    id: string,
    dto: AcknowledgePurchaseOrderDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertVendor(actor);
    const po = await purchaseOrderRepository.findByIdForVendor(id, actor.vendorId!);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (po.vendorId !== actor.vendorId) throw new AppError("Forbidden", 403);
    if (po.origin === "IRAVYA") {
      throw new AppError("Iravya Procurement POs do not require Vendor portal acknowledgement", 409);
    }
    if (po.status !== "ISSUED") {
      throw new AppError(
        "Only ISSUED purchase orders can be acknowledged",
        400,
      );
    }

    const updated = await purchaseOrderRepository.acknowledgeIfIssued(id, actor.vendorId!);
    if (!updated) {
      throw new AppError("This purchase order was already acknowledged", 409);
    }

    const buyerUserIds = await userRepository.findProcurementBuyerUserIds(
      po.organizationId,
    );
    notifyFire(buyerUserIds, {
      title: "Purchase order acknowledged",
      bodyText: `Vendor acknowledged purchase order ${po.poCode}`,
      actionUrl: `/buyer/purchase-orders/${id}`,
    });

    auditFire({
      entityType: "PurchaseOrder",
      entityId: id,
      action: "PurchaseOrder.Acknowledged",
      performedByUserId: actor.sub,
      rfqId: po.rfqId ?? undefined,
      vendorId: po.vendorId,
      description: dto.note,
      ipAddress: ip,
    });

    return updated;
  }

  async markDelivered(
    id: string,
    dto: MarkDeliveredDtoType,
    actor: JWTPayload,
    ip?: string,
  ) {
    assertBuyerCanWrite(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (po.origin === "IRAVYA" && po.status === "ISSUED") {
      const updated = await purchaseOrderRepository.deliverIravyaIfIssued(id);
      if (!updated) throw new AppError("This Iravya PO can no longer be marked delivered", 409);
      auditFire({ entityType: "PurchaseOrder", entityId: id, action: "PurchaseOrder.Delivered", performedByUserId: actor.sub, rfqId: po.rfqId ?? undefined, vendorId: po.vendorId, description: dto.note, ipAddress: ip });
    } else if (po.status !== "ACKNOWLEDGED" && po.status !== "DELIVERED") {
      throw new AppError(
        "Only acknowledged regular POs or issued Iravya POs can be marked as delivered",
        400,
      );
    }

    if (po.status === "ACKNOWLEDGED") {
      const updated = await purchaseOrderRepository.deliverIfAcknowledged(id);
      if (!updated) {
        throw new AppError("This purchase order can no longer be marked as delivered", 409);
      }

      auditFire({
        entityType: "PurchaseOrder",
        entityId: id,
        action: "PurchaseOrder.Delivered",
        performedByUserId: actor.sub,
        rfqId: po.rfqId ?? undefined,
        vendorId: po.vendorId,
        description: dto.note,
        ipAddress: ip,
      });
    }

    try {
      await spendBudgetForPo(
        id,
        actor.sub,
        {
          finalizeSpend: dto.budget?.finalizeSpend,
          note: dto.budget?.note ?? dto.note,
        },
        ip,
      );
    } catch (err) {
      console.error("[po] Budget spend failed after delivery", err);
      if (err instanceof AppError) throw err;
      throw new AppError("Budget spend failed after delivery", 500);
    }

    const refreshed = await purchaseOrderRepository.findById(id);
    const config = await platformConfigRepository.get();
    return decoratePoWithBudget(refreshed, actor, config);
  }

  async addDocument(id: string, dto: AddPoDocumentDtoType, actor: JWTPayload) {
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    if (actor.actorType !== "VENDOR") assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status === "CANCELLED" || po.status === "SUPERSEDED") {
      throw new AppError("Cannot attach documents to this purchase order", 400);
    }

    if (isOfficialPoDocument(dto.documentType)) {
      throw new AppError("The official PO file is generated by the system", 400);
    }

    if (actor.actorType === "VENDOR") {
      throw new AppError("Vendors cannot attach documents to a purchase order", 403);
    }
    assertBuyerCanAward(actor);

    const allowed = allowedUploadTypes({ actor: "BUYER", status: po.status });
    if (!(allowed as readonly string[]).includes(dto.documentType)) {
      throw new AppError(
        `Upload type ${dto.documentType} is not available at this stage`,
        400,
      );
    }

    const sendToVendor = dto.sendToVendor ?? defaultSendToVendor(dto.documentType);

    assertUploaderOwnedFile(dto.fileUrl, actor.sub);
    return purchaseOrderRepository.addDocument(id, {
      ...dto,
      sendToVendor,
      uploadedByUserId: actor.sub,
    });
  }

  async updateDocument(
    id: string,
    documentId: string,
    dto: UpdatePoDocumentDtoType,
    actor: JWTPayload,
  ) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    if (po.status === "CANCELLED" || po.status === "SUPERSEDED") {
      throw new AppError("Cannot update documents on this purchase order", 400);
    }
    const doc = (po.documents ?? []).find((item) => item.id === documentId);
    if (!doc) throw new AppError("Document not found", 404);
    if (isOfficialPoDocument(doc.documentType)) {
      throw new AppError("The official PO file is always sent to the vendor", 400);
    }
    const result = await purchaseOrderRepository.updateDocument(id, documentId, {
      sendToVendor: dto.sendToVendor,
    });
    if (result.count === 0) throw new AppError("Document not found", 404);
    return { id: documentId, sendToVendor: dto.sendToVendor };
  }

  async deleteDocument(
    id: string,
    documentId: string,
    actor: JWTPayload,
  ) {
    assertBuyerCanAward(actor);
    const po = await purchaseOrderRepository.findById(id);
    if (!po) throw new AppError("Purchase order not found", 404);
    assertBuyerVisiblePurchaseOrder(po, actor);
    const doc = (po.documents ?? []).find((item) => item.id === documentId);
    if (!doc) throw new AppError("Document not found", 404);
    if (isOfficialPoDocument(doc.documentType)) {
      throw new AppError("The official PO file cannot be removed", 400);
    }
    const result = await purchaseOrderRepository.deleteDocument(id, documentId);
    if (result.count === 0) throw new AppError("Document not found", 404);
    return { id: documentId };
  }

  async listMyPurchaseOrders(
    actor: JWTPayload,
    query: ListVendorPurchaseOrdersQueryDtoType,
  ) {
    assertVendor(actor);
    return purchaseOrderRepository.findByVendor(actor.vendorId!, query);
  }
}

export const purchaseOrderService = new PurchaseOrderService();

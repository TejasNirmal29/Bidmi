// src/modules/bid/repository.ts
// ─────────────────────────────────────────────────────────────────────────────
// Pure data-access layer — zero business logic, zero HTTP concerns.
// Every method receives typed inputs and returns typed Prisma results.
// The service layer owns transactions for operations that span multiple writes.
//
// Select shapes are explicit so the TypeScript compiler catches
// field mismatches at build time rather than at runtime.
// ─────────────────────────────────────────────────────────────────────────────

import { prisma } from "@/lib/prisma.mts";
import type {
  CreateRfqPayload,
  UpdateRfqPayload,
  CreateQuotationPayload,
  ReviseQuotationPayload,
  RequestPriceRevisionPayload,
  AwardRfqPayload,
  ReopenBiddingPayload,
  SendNegotiationMessagePayload,
  AnswerClarificationPayload,
} from "./interface.mts";
import type {
  RfqListQueryDtoType,
  AuditLogQueryDtoType,
  VendorInvitationsQueryDtoType,
  VendorQuotationsQueryDtoType,
  VendorListQueryDtoType,
  SaveBidRankingsDtoType,
  AddRfqAttachmentDtoType,
  AddQuotationDocumentDtoType,
  AddPoDocumentDtoType,
  OpenNegotiationDtoType,
  CloseNegotiationDtoType,
  AskClarificationDtoType,
} from "./dto.mts";

// ─────────────────────────────────────────────────────────────────────────────
// Shared select fragments (keeps queries DRY)
// ─────────────────────────────────────────────────────────────────────────────

const VENDOR_SUMMARY_SELECT = {
  id: true,
  vendorCode: true,
  tradingName: true,
  primaryEmail: true,
  supplyCategory: true,
  rating: true,
} as const;

const LINE_ITEM_SELECT = {
  id: true,
  rfqId: true,
  lineCode: true,
  name: true,
  description: true,
  quantity: true,
  uom: true,
  sortPosition: true,
} as const;

const QUOTATION_LINE_SELECT = {
  id: true,
  quotationId: true,
  rfqLineItemId: true,
  unitPrice: true,
  gstPercent: true,
  discountPercent: true,
  freightAmount: true,
  lineTotal: true,
  deliveryDays: true,
  lineRemarks: true,
  rfqLineItem: { select: LINE_ITEM_SELECT },
} as const;

const QUOTATION_SELECT = {
  id: true,
  quotationCode: true,
  rfqId: true,
  vendorId: true,
  version: true,
  status: true,
  subtotalAmount: true,
  totalGstAmount: true,
  grandTotal: true,
  warrantyMonths: true,
  supportMonths: true,
  paymentTerms: true,
  deliveryLeadDays: true,
  commercialRemarks: true,
  isTechnicallyCompliant: true,
  technicalComplianceNote: true,
  submittedAt: true,
  createdAt: true,
  updatedAt: true,
  vendor: { select: VENDOR_SUMMARY_SELECT },
  lines: {
    select: QUOTATION_LINE_SELECT,
    orderBy: { rfqLineItem: { sortPosition: "asc" as const } },
  },
  documents: true,
  snapshots: {
    select: {
      id: true,
      version: true,
      status: true,
      grandTotal: true,
      capturedAt: true,
    },
    orderBy: { version: "desc" as const },
  },
} as const;

const TIMER_SELECT = {
  id: true,
  rfqId: true,
  startedAt: true,
  durationValue: true,
  durationUnit: true,
  status: true,
  pausedAt: true,
  closedAt: true,
} as const;

const RFQ_DETAIL_SELECT = {
  id: true,
  rfqCode: true,
  title: true,
  category: true,
  requestingDept: true,
  projectReference: true,
  currency: true,
  deliveryLocation: true,
  description: true,
  publishedAt: true,
  submissionDeadline: true,
  expectedDelivery: true,
  awardedAt: true,
  status: true,
  allowQuotationRevisions: true,
  allowClarifications: true,
  isBlindBidding: true,
  isMultiRoundNegotiation: true,
  requireTechnicalBid: true,
  awardedVendorId: true,
  awardedAmount: true,
  awardNotes: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  createdBy: { select: { id: true, name: true, jobTitle: true } },
  awardedVendor: { select: VENDOR_SUMMARY_SELECT },
  lineItems: { select: LINE_ITEM_SELECT, orderBy: { sortPosition: "asc" as const } },
  attachments: true,
  invitedVendors: {
    select: {
      rfqId: true,
      vendorId: true,
      invitedAt: true,
      inviteEmailSentAt: true,
      firstViewedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
  },
  biddingTimer: { select: TIMER_SELECT },
  quotations: { select: QUOTATION_SELECT },
  negotiations: {
    select: {
      id: true,
      rfqId: true,
      vendorId: true,
      roundNumber: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
      messages: {
        select: {
          id: true,
          negotiationId: true,
          authorType: true,
          authorUserId: true,
          messageText: true,
          attachmentUrl: true,
          sentAt: true,
          authorUser: { select: { id: true, name: true } },
        },
        orderBy: { sentAt: "asc" as const },
      },
    },
    orderBy: { createdAt: "asc" as const },
  },
  clarifications: {
    select: {
      id: true,
      rfqId: true,
      vendorId: true,
      questionText: true,
      status: true,
      answerText: true,
      answeredAt: true,
      isVisibleToAllVendors: true,
      askedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
    orderBy: { askedAt: "desc" as const },
  },
  priceRevisions: {
    select: {
      id: true,
      rfqId: true,
      vendorId: true,
      requestedById: true,
      reasonText: true,
      respondBy: true,
      internalNote: true,
      status: true,
      requestedAt: true,
      respondedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
    orderBy: { requestedAt: "desc" as const },
  },
  bidRankings: {
    select: {
      id: true,
      rfqId: true,
      vendorId: true,
      rankLabel: true,
      quotedAmount: true,
      deliveryDays: true,
      warrantyMonths: true,
      evaluationNotes: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
    },
    orderBy: { rankLabel: "asc" as const },
  },
  purchaseOrders: {
    select: {
      id: true,
      poCode: true,
      rfqId: true,
      vendorId: true,
      subtotalAmount: true,
      totalGstAmount: true,
      netPayableAmount: true,
      paymentTerms: true,
      deliveryTerms: true,
      internalNotes: true,
      expectedDeliveryDate: true,
      issuedAt: true,
      acknowledgedAt: true,
      deliveredAt: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      vendor: { select: VENDOR_SUMMARY_SELECT },
      lineItems: true,
      documents: true,
    },
    orderBy: { createdAt: "desc" as const },
  },
  activityFeed: {
    select: {
      id: true,
      rfqId: true,
      eventLabel: true,
      actorName: true,
      eventDetail: true,
      occurredAt: true,
    },
    orderBy: { occurredAt: "desc" as const },
  },
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// RFQ REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const rfqRepository = {
  // ── List (summary cards — no sub-relations to keep payload small) ──────────
  async findAll(params: RfqListQueryDtoType & { createdById?: string }) {
    const { page, limit, status, category, search, fromDate, toDate, createdById } = params;
    const skip = (page - 1) * limit;

    const where = {
      ...(createdById ? { createdById } : {}),
      ...(params.statusIn?.length
        ? { status: { in: params.statusIn } }
        : status
          ? { status }
          : {}),
      ...(category
        ? { category: { contains: category, mode: "insensitive" as const } }
        : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { rfqCode: { contains: search, mode: "insensitive" as const } },
              { category: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
      ...(fromDate || toDate
        ? {
            createdAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.rfq.findMany({
        where,
        select: {
          id: true,
          rfqCode: true,
          title: true,
          category: true,
          requestingDept: true,
          status: true,
          submissionDeadline: true,
          currency: true,
          createdAt: true,
          _count: {
            select: { invitedVendors: true, quotations: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.rfq.count({ where }),
    ]);

    return {
      data: rows.map((r) => ({
        id: r.id,
        rfqCode: r.rfqCode,
        title: r.title,
        category: r.category,
        requestingDept: r.requestingDept,
        status: r.status,
        submissionDeadline: r.submissionDeadline,
        currency: r.currency,
        createdAt: r.createdAt,
        invitedVendorCount: r._count.invitedVendors,
        quotationCount: r._count.quotations,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  // ── Get full detail ────────────────────────────────────────────────────────
  async findById(id: string) {
    return prisma.rfq.findUnique({
      where: { id },
      select: RFQ_DETAIL_SELECT,
    });
  },

  // ── Create ─────────────────────────────────────────────────────────────────
async create(payload: CreateRfqPayload) {
    // 1. Extract relation payloads so they don't leak into the core flat data mapping
    const { lineItems, invitedVendorIds, createdBy, createdById, ...flatData } = payload;

    return prisma.rfq.create({
      data: {
        ...flatData,
        // Map the primitive foreign key explicitly
        createdById, 
        lineItems: {
          create: lineItems.map((item) => ({
            lineCode: item.lineCode,
            name: item.name,
            description: item.description,
            quantity: item.quantity,
            uom: item.uom,
            sortPosition: item.sortPosition,
          })),
        },
        invitedVendors: {
          create: invitedVendorIds.map((vendorId) => ({ vendorId })),
        },
        activityFeed: {
          create: {
            eventLabel: "RFQ Created",
            // Safely fall back to a fallback string if actorName is missing
            actorName: createdBy?.name ?? "System", 
            occurredAt: new Date(),
          },
        },
      },
      select: RFQ_DETAIL_SELECT,
    });
  },
  // ── Update (DRAFT only — service enforces the guard) ──────────────────────
  async update(id: string, data: UpdateRfqPayload) {
    return prisma.rfq.update({
      where: { id },
      data,
      select: RFQ_DETAIL_SELECT,
    });
  },

  // ── Status transitions ─────────────────────────────────────────────────────
  async publish(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async open(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "OPEN" },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async moveToEvaluation(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "EVALUATION" },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async award(id: string, payload: AwardRfqPayload) {
    return prisma.rfq.update({
      where: { id },
      data: {
        status: "AWARDED",
        awardedVendorId: payload.vendorId,
        awardNotes: payload.awardNotes,
        awardedAt: new Date(),
      },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async close(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "CLOSED" },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async cancel(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "CANCELLED" },
      select: RFQ_DETAIL_SELECT,
    });
  },

  // ── Vendor invitation ──────────────────────────────────────────────────────
  async addVendorInvitation(rfqId: string, vendorId: string) {
    return prisma.rfqVendor.create({
      data: { rfqId, vendorId },
    });
  },

  async vendorInvitationExists(rfqId: string, vendorId: string) {
    return prisma.rfqVendor.findUnique({
      where: { rfqId_vendorId: { rfqId, vendorId } },
      select: { rfqId: true },
    });
  },

  async markInvitationViewed(rfqId: string, vendorId: string) {
    return prisma.rfqVendor.update({
      where: { rfqId_vendorId: { rfqId, vendorId } },
      data: { firstViewedAt: new Date() },
    });
  },

  // ── Attachments ───────────────────────────────────────────────────────────
  async addAttachment(
    rfqId: string,
    data: AddRfqAttachmentDtoType & { uploadedById?: string },
  ) {
    return prisma.rfqAttachment.create({
      data: { rfqId, ...data },
    });
  },

  async deleteAttachment(id: string) {
    return prisma.rfqAttachment.delete({ where: { id } });
  },

  // ── Bidding timer ─────────────────────────────────────────────────────────
  async reopenTimer(rfqId: string, payload: ReopenBiddingPayload) {
    return prisma.$transaction([
      prisma.rfq.update({
        where: { id: rfqId },
        data: { status: "OPEN" },
      }),
      prisma.biddingTimer.upsert({
        where: { rfqId },
        create: {
          rfqId,
          startedAt: new Date(),
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
        },
        update: {
          startedAt: new Date(),
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
          closedAt: null,
          pausedAt: null,
        },
      }),
    ]);
  },

  async closeTimer(rfqId: string) {
    return prisma.biddingTimer.updateMany({
      where: { rfqId },
      data: { status: "CLOSED", closedAt: new Date() },
    });
  },

  // ── Activity feed ─────────────────────────────────────────────────────────
  async addActivityEvent(data: {
    rfqId: string;
    eventLabel: string;
    actorName?: string;
    eventDetail?: string;
  }) {
    return prisma.rfqActivityEvent.create({
      data: { ...data, occurredAt: new Date() },
    });
  },

  // ── Vendor-side: list invitations ─────────────────────────────────────────
  async findVendorInvitations(
    vendorId: string,
    params: VendorInvitationsQueryDtoType,
  ) {
    const { page, limit, filter, search } = params;
    const skip = (page - 1) * limit;

    const statusFilter: string[] | undefined =
      filter === "open"
        ? ["OPEN", "PUBLISHED"]
        : filter === "past"
        ? ["AWARDED", "CLOSED", "CANCELLED"]
        : undefined;

    const where = {
      invitedVendors: { some: { vendorId } },
      ...(statusFilter ? { status: { in: statusFilter as any } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { rfqCode: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.rfq.findMany({
        where,
        select: {
          id: true,
          rfqCode: true,
          title: true,
          category: true,
          requestingDept: true,
          currency: true,
          submissionDeadline: true,
          status: true,
          biddingTimer: { select: TIMER_SELECT },
          invitedVendors: {
            where: { vendorId },
            select: { invitedAt: true },
          },
          quotations: {
            where: { vendorId },
            select: { status: true, grandTotal: true, version: true },
          },
        },
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.rfq.count({ where }),
    ]);

    return {
      data: rows.map((r) => ({
        rfqId: r.id,
        rfqCode: r.rfqCode,
        title: r.title,
        category: r.category,
        requestingDept: r.requestingDept,
        currency: r.currency,
        submissionDeadline: r.submissionDeadline,
        status: r.status,
        invitedAt: r.invitedVendors[0]?.invitedAt ?? null,
        hasSubmitted: r.quotations.some(
          (q) => q.status === "SUBMITTED" || q.status === "REVISED",
        ),
        quotationStatus: r.quotations[0]?.status ?? null,
        quotationGrandTotal: r.quotations[0]?.grandTotal ?? null,
        biddingTimer: r.biddingTimer,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const quotationRepository = {
  async findByRfqAndVendor(rfqId: string, vendorId: string) {
    return prisma.quotation.findUnique({
      where: { rfqId_vendorId: { rfqId, vendorId } },
      select: QUOTATION_SELECT,
    });
  },

  async findById(id: string) {
    return prisma.quotation.findUnique({
      where: { id },
      select: QUOTATION_SELECT,
    });
  },

  async findByVendor(vendorId: string, params: VendorQuotationsQueryDtoType) {
    const { page, limit, status } = params;
    const skip = (page - 1) * limit;
    const where = {
      vendorId,
      ...(status ? { status } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.quotation.findMany({
        where,
        select: QUOTATION_SELECT,
        orderBy: { updatedAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.quotation.count({ where }),
    ]);
    return { data: rows, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  // ── Create (first submission — version 1) ─────────────────────────────────
  async create(
    payload: CreateQuotationPayload & {
      quotationCode: string;
      computedTotals: { subtotal: number; totalGst: number; grand: number };
    },
  ) {
    const { rfqId, vendorId, quotationCode, lines, asDraft, computedTotals, ...terms } =
      payload;
    const status = asDraft ? "DRAFT" : "SUBMITTED";

    return prisma.quotation.create({
      data: {
        quotationCode,
        rfqId,
        vendorId,
        version: 1,
        status,
        subtotalAmount: computedTotals.subtotal,
        totalGstAmount: computedTotals.totalGst,
        grandTotal: computedTotals.grand,
        ...terms,
        submittedAt: status === "SUBMITTED" ? new Date() : null,
        lines: {
          create: lines.map((l) => ({
            rfqLineItemId: l.rfqLineItemId,
            unitPrice: l.unitPrice,
            gstPercent: l.gstPercent ?? 18,
            discountPercent: l.discountPercent ?? 0,
            freightAmount: l.freightAmount ?? 0,
            lineTotal: l.lineTotal,
            deliveryDays: l.deliveryDays,
            lineRemarks: l.lineRemarks,
          })),
        },
        ...(status === "SUBMITTED"
          ? {
              snapshots: {
                create: {
                  version: 1,
                  status: "SUBMITTED",
                  grandTotal: computedTotals.grand,
                  snapshotPayload: { lines, ...terms },
                },
              }as any,
            }
          : {}),
      },
      select: QUOTATION_SELECT,
    });
  },

  // ── Revise (increment version, replace lines, snapshot) ───────────────────
  async revise(
    id: string,
    currentVersion: number,
    payload: ReviseQuotationPayload & {
      computedTotals: { subtotal: number; totalGst: number; grand: number };
    },
  ) {
    const { lines, asDraft, computedTotals, ...terms } = payload;
    const newVersion = currentVersion + 1;
    const status = asDraft ? "DRAFT" : "REVISED";

    return prisma.$transaction(async (tx) => {
      await tx.quotationLine.deleteMany({ where: { quotationId: id } });

      return tx.quotation.update({
        where: { id },
        data: {
          version: newVersion,
          status,
          subtotalAmount: computedTotals.subtotal,
          totalGstAmount: computedTotals.totalGst,
          grandTotal: computedTotals.grand,
          ...terms,
          submittedAt: status !== "DRAFT" ? new Date() : undefined,
          lines: {
            create: lines.map((l) => ({
              rfqLineItemId: l.rfqLineItemId,
              unitPrice: l.unitPrice,
              gstPercent: l.gstPercent ?? 18,
              discountPercent: l.discountPercent ?? 0,
              freightAmount: l.freightAmount ?? 0,
              lineTotal: l.lineTotal,
              deliveryDays: l.deliveryDays,
              lineRemarks: l.lineRemarks,
            })),
          },
          ...(status !== "DRAFT"
            ? {
                snapshots: {
                  create: {
                    version: newVersion,
                    status,
                    grandTotal: computedTotals.grand,
                    snapshotPayload: { lines, ...terms },
                  },
                }as any,
              }
            : {}),
        },
        select: QUOTATION_SELECT,
      });
    });
  },

  async withdraw(id: string) {
    return prisma.quotation.update({
      where: { id },
      data: { status: "WITHDRAWN" },
      select: QUOTATION_SELECT,
    });
  },

  async addDocument(quotationId: string, data: AddQuotationDocumentDtoType) {
    return prisma.quotationDocument.create({
      data: { quotationId, ...data },
    });
  },

  async deleteDocument(id: string) {
    return prisma.quotationDocument.delete({ where: { id } });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const negotiationRepository = {
  async findById(id: string) {
    return prisma.negotiation.findUnique({
      where: { id },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        roundNumber: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        messages: {
          select: {
            id: true,
            negotiationId: true,
            authorType: true,
            authorUserId: true,
            messageText: true,
            attachmentUrl: true,
            sentAt: true,
            authorUser: { select: { id: true, name: true } },
          },
          orderBy: { sentAt: "asc" },
        },
      },
    });
  },

  async findByRfqAndVendor(rfqId: string, vendorId: string, roundNumber: number) {
    return prisma.negotiation.findUnique({
      where: { rfqId_vendorId_roundNumber: { rfqId, vendorId, roundNumber } },
      select: { id: true, status: true, roundNumber: true },
    });
  },

  async open(
    dto: OpenNegotiationDtoType & {
      rfqId: string;
      openingActorName: string;
      openingActorId: string;
    },
  ) {
    const { rfqId, vendorId, roundNumber, openingMessage, openingActorId } = dto;
    return prisma.negotiation.create({
      data: {
        rfqId,
        vendorId,
        roundNumber,
        status: "OPEN",
        ...(openingMessage
          ? {
              messages: {
                create: {
                  authorType: "BUYER",
                  authorUserId: openingActorId,
                  messageText: openingMessage,
                },
              },
            }
          : {}),
      },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        roundNumber: true,
        status: true,
        createdAt: true,
      },
    });
  },

  async sendMessage(
    negotiationId: string,
    payload: SendNegotiationMessagePayload & {
      authorType: "BUYER" | "VENDOR" | "SYSTEM";
      authorUserId?: string;
    },
  ) {
    return prisma.negotiationMessage.create({
      data: {
        negotiationId,
        authorType: payload.authorType,
        authorUserId: payload.authorUserId ?? null,
        messageText: payload.messageText,
        attachmentUrl: payload.attachmentUrl ?? null,
      },
      select: {
        id: true,
        negotiationId: true,
        authorType: true,
        authorUserId: true,
        messageText: true,
        attachmentUrl: true,
        sentAt: true,
        authorUser: { select: { id: true, name: true } },
      },
    });
  },

  async close(id: string, dto: CloseNegotiationDtoType) {
    return prisma.negotiation.update({
      where: { id },
      data: { status: dto.outcome },
      select: { id: true, status: true, rfqId: true, vendorId: true },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const clarificationRepository = {
  async findById(id: string) {
    return prisma.clarification.findUnique({
      where: { id },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        questionText: true,
        status: true,
        answerText: true,
        answeredAt: true,
        isVisibleToAllVendors: true,
        askedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
    });
  },

  async ask(rfqId: string, vendorId: string, dto: AskClarificationDtoType) {
    return prisma.clarification.create({
      data: { rfqId, vendorId, questionText: dto.questionText },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        questionText: true,
        status: true,
        askedAt: true,
      },
    });
  },

  async answer(id: string, payload: AnswerClarificationPayload) {
    return prisma.clarification.update({
      where: { id },
      data: {
        answerText: payload.answerText,
        isVisibleToAllVendors: payload.isVisibleToAllVendors ?? false,
        status: "ANSWERED",
        answeredAt: new Date(),
      },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        questionText: true,
        answerText: true,
        status: true,
        isVisibleToAllVendors: true,
        answeredAt: true,
      },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const priceRevisionRepository = {
  async findById(id: string) {
    return prisma.priceRevision.findUnique({
      where: { id },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        requestedById: true,
        reasonText: true,
        respondBy: true,
        internalNote: true,
        status: true,
        requestedAt: true,
        respondedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
    });
  },

  async create(payload: RequestPriceRevisionPayload & { rfqId: string }) {
    return prisma.priceRevision.create({
      data: {
        rfqId: payload.rfqId,
        vendorId: payload.vendorId,
        requestedById: payload.requestedById,
        reasonText: payload.reasonText,
        respondBy: payload.respondBy,
        internalNote: payload.internalNote,
        status: "PENDING",
      },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        requestedById: true,
        reasonText: true,
        respondBy: true,
        status: true,
        requestedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
    });
  },

  async markCompleted(id: string) {
    return prisma.priceRevision.update({
      where: { id },
      data: { status: "COMPLETED", respondedAt: new Date() },
      select: { id: true, status: true, respondedAt: true },
    });
  },

  async findPendingForVendor(rfqId: string, vendorId: string) {
    return prisma.priceRevision.findFirst({
      where: { rfqId, vendorId, status: "PENDING" },
      select: { id: true },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// BID RANKING REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const bidRankingRepository = {
  async upsertMany(rfqId: string, dto: SaveBidRankingsDtoType) {
    return prisma.$transaction(
      dto.rankings.map((r) =>
        prisma.bidRanking.upsert({
          where: { rfqId_vendorId: { rfqId, vendorId: r.vendorId } },
          create: { rfqId, ...r },
          update: {
            rankLabel: r.rankLabel,
            quotedAmount: r.quotedAmount,
            deliveryDays: r.deliveryDays,
            warrantyMonths: r.warrantyMonths,
            evaluationNotes: r.evaluationNotes,
          },
        }),
      ),
    );
  },

  async findByRfq(rfqId: string) {
    return prisma.bidRanking.findMany({
      where: { rfqId },
      select: {
        id: true,
        rfqId: true,
        vendorId: true,
        rankLabel: true,
        quotedAmount: true,
        deliveryDays: true,
        warrantyMonths: true,
        evaluationNotes: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
      orderBy: { rankLabel: "asc" },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDER REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const purchaseOrderRepository = {
  async findById(id: string) {
    return prisma.purchaseOrder.findUnique({
      where: { id },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        paymentTerms: true,
        deliveryTerms: true,
        internalNotes: true,
        expectedDeliveryDate: true,
        issuedAt: true,
        acknowledgedAt: true,
        deliveredAt: true,
        status: true,
        createdAt: true,
        updatedAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        lineItems: true,
        documents: true,
      },
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.purchaseOrder.findMany({
      where: { rfqId },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        status: true,
        createdAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  async findByVendor(vendorId: string) {
    return prisma.purchaseOrder.findMany({
      where: { vendorId },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        paymentTerms: true,
        deliveryTerms: true,
        expectedDeliveryDate: true,
        issuedAt: true,
        status: true,
        createdAt: true,
        rfq: { select: { rfqCode: true, title: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  },

  async create(data: {
    poCode: string;
    rfqId: string;
    vendorId: string;
    subtotalAmount: number;
    totalGstAmount: number;
    netPayableAmount: number;
    paymentTerms?: string;
    deliveryTerms?: string;
    internalNotes?: string;
    expectedDeliveryDate?: Date;
    lineItems: Array<{
      rfqLineItemId?: string;
      itemName: string;
      quantity: number;
      uom: string;
      unitPrice: number;
      gstPercent: number;
      lineTotal: number;
    }>;
  }) {
    const { lineItems, ...poData } = data;
    return prisma.purchaseOrder.create({
      data: {
        ...poData,
        status: "DRAFT",
        lineItems: { create: lineItems },
      },
      select: {
        id: true,
        poCode: true,
        rfqId: true,
        vendorId: true,
        subtotalAmount: true,
        totalGstAmount: true,
        netPayableAmount: true,
        status: true,
        createdAt: true,
        vendor: { select: VENDOR_SUMMARY_SELECT },
        lineItems: true,
      },
    });
  },

  async issue(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "ISSUED", issuedAt: new Date() },
      select: { id: true, status: true, issuedAt: true },
    });
  },

  async acknowledge(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "ACKNOWLEDGED", acknowledgedAt: new Date() },
      select: { id: true, status: true, acknowledgedAt: true },
    });
  },

  async markDelivered(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "DELIVERED", deliveredAt: new Date() },
      select: { id: true, status: true, deliveredAt: true },
    });
  },

  async cancel(id: string) {
    return prisma.purchaseOrder.update({
      where: { id },
      data: { status: "CANCELLED" },
      select: { id: true, status: true },
    });
  },

  async addDocument(
    purchaseOrderId: string,
    data: AddPoDocumentDtoType & { uploadedByUserId?: string },
  ) {
    return prisma.purchaseOrderDocument.create({
      data: { purchaseOrderId, ...data },
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOG REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

const auditLogRepository = {
  async create(data: {
    entityType: string;
    entityId: string;
    action: string;
    performedByUserId?: string;
    rfqId?: string;
    vendorId?: string;
    description?: string;
    changePayload?: object;
    ipAddress?: string;
    userAgent?: string;
  }) {
    return prisma.auditLog.create({ data });
  },

  async findMany(params: AuditLogQueryDtoType) {
    const { page, limit, rfqId, vendorId, action, fromDate, toDate } = params;
    const skip = (page - 1) * limit;

    const where = {
      ...(rfqId ? { rfqId } : {}),
      ...(vendorId ? { vendorId } : {}),
      ...(action
        ? { action: { contains: action, mode: "insensitive" as const } }
        : {}),
      ...(fromDate || toDate
        ? {
            occurredAt: {
              ...(fromDate ? { gte: fromDate } : {}),
              ...(toDate ? { lte: toDate } : {}),
            },
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        select: {
          id: true,
          entityType: true,
          entityId: true,
          action: true,
          performedByUserId: true,
          rfqId: true,
          vendorId: true,
          description: true,
          ipAddress: true,
          occurredAt: true,
          performedBy: { select: { id: true, name: true } },
        },
        orderBy: { occurredAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
    ]);

    return { data: rows, total, page, limit, totalPages: Math.ceil(total / limit) };
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// NOTIFICATION HELPER
// ─────────────────────────────────────────────────────────────────────────────

const notificationRepository = {
  async notifyUsers(
    userIds: string[],
    data: { title: string; bodyText: string; actionUrl?: string },
  ) {
    if (!userIds.length) return;
    return prisma.notification.createMany({
      data: userIds.map((userId) => ({ userId, ...data })),
    });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR LOOKUP HELPERS
// ─────────────────────────────────────────────────────────────────────────────

const VENDOR_LIST_SELECT = {
  id: true,
  vendorCode: true,
  tradingName: true,
  legalName: true,
  primaryEmail: true,
  primaryContactName: true,
  primaryPhone: true,
  supplyCategory: true,
  city: true,
  state: true,
  rating: true,
  certifications: true,
  annualTurnoverBand: true,
  status: true,
} as const;

const vendorRepository = {
  async findActiveById(id: string) {
    return prisma.vendor.findFirst({
      where: { id, status: "ACTIVE" },
      select: VENDOR_SUMMARY_SELECT,
    });
  },

  async findActiveList(params: VendorListQueryDtoType) {
    const { page, limit, search, supplyCategory } = params;
    const skip = (page - 1) * limit;

    const where = {
      status: "ACTIVE" as const,
      ...(supplyCategory
        ? {
            supplyCategory: {
              contains: supplyCategory,
              mode: "insensitive" as const,
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              {
                tradingName: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                vendorCode: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                supplyCategory: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
              {
                primaryEmail: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        select: VENDOR_LIST_SELECT,
        orderBy: [{ rating: "desc" }, { tradingName: "asc" }],
        skip,
        take: limit,
      }),
      prisma.vendor.count({ where }),
    ]);

    return {
      data: rows,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async findMemberVendorId(userId: string): Promise<string | null> {
    const member = await prisma.vendorMember.findUnique({
      where: { userId },
      select: { vendorId: true },
    });
    return member?.vendorId ?? null;
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// PLATFORM CONFIG HELPER
// ─────────────────────────────────────────────────────────────────────────────

const platformConfigRepository = {
  async get() {
    return prisma.platformConfig.findUnique({ where: { id: 1 } });
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// EXPORTS
// ─────────────────────────────────────────────────────────────────────────────

export {
  rfqRepository,
  quotationRepository,
  negotiationRepository,
  clarificationRepository,
  priceRevisionRepository,
  bidRankingRepository,
  purchaseOrderRepository,
  auditLogRepository,
  notificationRepository,
  vendorRepository,
  platformConfigRepository,
};
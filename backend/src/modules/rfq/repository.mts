import { prisma } from "@/lib/prisma.mts";
import { RfqStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { defaultDocumentRequirements } from "@/constants/rfq-options.mts";
import { RFQ_DETAIL_SELECT, TIMER_SELECT } from "@/modules/shared/prisma/selects.mts";
import type {
  CreateRfqPayload,
  UpdateRfqPayload,
  AwardRfqPayload,
  ReopenBiddingPayload,
} from "./types.mts";
import type { RfqListQueryDtoType, AddRfqAttachmentDtoType } from "./dto.mts";
import type { VendorInvitationsQueryDtoType } from "@/modules/vendor/dto.mts";

const VENDOR_PAST_STATUSES: RfqStatus[] = [
  RfqStatus.AWARDED,
  RfqStatus.CONTRACTING,
  RfqStatus.COMPLETED,
  RfqStatus.CANCELLED,
];

const VENDOR_BIDDING_STATUSES: RfqStatus[] = [
  RfqStatus.OPEN,
  RfqStatus.PUBLISHED,
  RfqStatus.CLARIFICATION,
];

const SUBMITTED_QUOTATION_STATUSES = ["SUBMITTED", "REVISED"] as const;
const MAX_INVITATION_ROUND = 20;

function submittedQuoteForRound(
  vendorId: string,
  round: number,
): Prisma.QuotationWhereInput {
  return {
    vendorId,
    status: { in: [...SUBMITTED_QUOTATION_STATUSES] },
    bidRoundNumber: round,
  };
}

function noSubmittedQuoteInCurrentRound(vendorId: string): Prisma.RfqWhereInput {
  const rounds = Array.from({ length: MAX_INVITATION_ROUND }, (_, i) => i + 1);
  return {
    OR: rounds.map((round) => ({
      currentBidRound: round,
      quotations: { none: submittedQuoteForRound(vendorId, round) },
    })),
  };
}

function submittedQuoteInCurrentRound(vendorId: string): Prisma.RfqWhereInput {
  const rounds = Array.from({ length: MAX_INVITATION_ROUND }, (_, i) => i + 1);
  return {
    OR: rounds.map((round) => ({
      currentBidRound: round,
      quotations: { some: submittedQuoteForRound(vendorId, round) },
    })),
  };
}

function buildVendorInvitationWhere(
  vendorId: string,
  filter: VendorInvitationsQueryDtoType["filter"],
  search?: string,
): Prisma.RfqWhereInput {
  const andClauses: Prisma.RfqWhereInput[] = [
    {
      OR: [
        { invitedVendors: { some: { vendorId } } },
        {
          rfqType: "PUBLIC",
          vendorSelectionMode: "OPEN",
          status: { not: RfqStatus.DRAFT },
        },
      ],
    },
    { status: { not: RfqStatus.DRAFT } },
  ];

  if (filter === "open") {
    andClauses.push({ status: { in: VENDOR_BIDDING_STATUSES } });
  } else if (filter === "pending") {
    andClauses.push(
      { status: { in: VENDOR_BIDDING_STATUSES } },
      noSubmittedQuoteInCurrentRound(vendorId),
    );
  } else if (filter === "past") {
    andClauses.push({ status: { in: VENDOR_PAST_STATUSES } });
  } else if (filter === "quoted") {
    andClauses.push(
      submittedQuoteInCurrentRound(vendorId),
      { status: { notIn: VENDOR_PAST_STATUSES } },
    );
  }

  if (search) {
    andClauses.push({
      OR: [
        { title: { contains: search, mode: "insensitive" } },
        { rfqCode: { contains: search, mode: "insensitive" } },
      ],
    });
  }

  return { AND: andClauses };
}

function vendorInvitationSelect(vendorId: string) {
  return {
    id: true,
    rfqCode: true,
    title: true,
    category: true,
    requestingDept: true,
    currency: true,
    submissionDeadline: true,
    status: true,
    rfqType: true,
    vendorSelectionMode: true,
    isBlindBidding: true,
    awardedVendorId: true,
    currentBidRound: true,
    leaderboardEnabled: true,
    biddingTimer: { select: TIMER_SELECT },
    invitedVendors: {
      where: { vendorId },
      select: { invitedAt: true },
    },
    quotations: {
      where: { vendorId },
      select: {
        status: true,
        grandTotal: true,
        version: true,
        bidRoundNumber: true,
      },
    },
    bidRankings: {
      where: { vendorId },
      select: {
        bidRoundNumber: true,
        rankPosition: true,
        rankLabel: true,
        totalScore: true,
        technicalScore: true,
        commercialScore: true,
        status: true,
        publishedAt: true,
        buyerRemarks: true,
      },
    },
    _count: {
      select: {
        invitedVendors: true,
        quotations: {
          where: { status: { in: ["SUBMITTED", "REVISED"] } },
        },
      },
    },
  } satisfies Prisma.RfqSelect;
}

function mapVendorInvitationRow(
  r: {
    id: string;
    rfqCode: string;
    title: string;
    category: string;
    requestingDept: string;
    currency: string;
    submissionDeadline: Date | null;
    status: RfqStatus;
    rfqType: string;
    vendorSelectionMode: string;
    isBlindBidding: boolean;
    awardedVendorId: string | null;
    currentBidRound: number | null;
    leaderboardEnabled?: boolean;
    biddingTimer: {
      status?: string;
      startedAt?: Date | null;
      durationValue?: number;
      durationUnit?: string;
    } | null;
    invitedVendors: Array<{ invitedAt: Date | null }>;
    quotations: Array<{
      status: string;
      grandTotal: Decimalish;
      version: number;
      bidRoundNumber: number | null;
    }>;
    bidRankings: Array<{
      bidRoundNumber: number | null;
      rankPosition: number | null;
      rankLabel: string | null;
      totalScore: Decimalish;
      status: string | null;
      publishedAt: Date | null;
      buyerRemarks: string | null;
    }>;
    _count: { invitedVendors: number; quotations: number };
  },
  vendorId: string,
) {
  const isSealed = r.vendorSelectionMode === "SEALED" || r.isBlindBidding;
  const isSpecific = r.vendorSelectionMode === "SPECIFIC";
  const showResponseSummary =
    isSpecific && !isSealed && VENDOR_BIDDING_STATUSES.includes(r.status);

  let vendorOutcome: string | undefined;
  if (r.awardedVendorId === vendorId) {
    vendorOutcome = "Awarded";
  } else if (r.status === RfqStatus.CANCELLED) {
    vendorOutcome = "Cancelled";
  } else if (VENDOR_PAST_STATUSES.includes(r.status)) {
    vendorOutcome = "Not Selected";
  }

  const round = r.currentBidRound ?? 1;
  const quotation =
    r.quotations.find((q) => (q.bidRoundNumber ?? 1) === round) ?? null;
  const ranking =
    r.bidRankings.find((b) => (b.bidRoundNumber ?? 1) === round) ?? null;
  const rankingsPublished = Boolean(
    r.leaderboardEnabled !== false &&
      (ranking?.publishedAt ||
        r.awardedVendorId ||
        (
          [
            RfqStatus.AWARDED,
            RfqStatus.COMPLETED,
            RfqStatus.CONTRACTING,
          ] as RfqStatus[]
        ).includes(r.status)),
  );
  const submittedThisRound = r.quotations.filter(
    (q) =>
      (q.bidRoundNumber ?? 1) === round &&
      (q.status === "SUBMITTED" || q.status === "REVISED"),
  ).length;

  return {
    rfqId: r.id,
    rfqCode: r.rfqCode,
    title: r.title,
    category: r.category,
    requestingDept: r.requestingDept,
    currency: r.currency,
    submissionDeadline: r.submissionDeadline,
    status: r.status,
    rfqType: r.rfqType,
    vendorSelectionMode: r.vendorSelectionMode,
    invitedAt: r.invitedVendors[0]?.invitedAt ?? null,
    hasSubmitted:
      quotation?.status === "SUBMITTED" || quotation?.status === "REVISED",
    quotationStatus: quotation?.status ?? null,
    quotationGrandTotal: quotation?.grandTotal ?? null,
    currentBidRound: round,
    biddingTimer: r.biddingTimer,
    vendorOutcome,
    leaderboardEnabled: r.leaderboardEnabled !== false,
    evaluationRank: rankingsPublished ? (ranking?.rankPosition ?? null) : null,
    evaluationRankLabel: rankingsPublished ? (ranking?.rankLabel ?? null) : null,
    evaluationTotalScore: rankingsPublished ? (ranking?.totalScore ?? null) : null,
    evaluationStatus: rankingsPublished ? (ranking?.status ?? null) : null,
    rankingsPublished,
    buyerRemarks: rankingsPublished ? (ranking?.buyerRemarks ?? null) : null,
    responseSummary: showResponseSummary
      ? {
          invitedVendorCount: r._count.invitedVendors,
          quotationsSubmittedCount: submittedThisRound,
        }
      : undefined,
  };
}

// RFQ REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

export const rfqRepository = {
  async findAll(params: RfqListQueryDtoType & { createdById?: string }) {
    const {
      page,
      limit,
      status,
      category,
      search,
      fromDate,
      toDate,
      createdById,
    } = params;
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
          createdById: true,
          _count: { select: { invitedVendors: true, quotations: true } },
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
        createdById: r.createdById,
        invitedVendorCount: r._count.invitedVendors,
        quotationCount: r._count.quotations,
      })),
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  },

  async findById(id: string) {
    return prisma.rfq.findUnique({ where: { id }, select: RFQ_DETAIL_SELECT });
  },

  async create(payload: CreateRfqPayload) {
    const {
      lineItems,
      invitedVendorIds,
      attachments,
      documentRequirements,
      createdBy,
      createdById,
      timerDurationValue,
      timerDurationUnit,
      requireTechnicalBid,
      ...flatData
    } = payload;

    const now = new Date();
    const reqs =
      documentRequirements ??
      defaultDocumentRequirements(Boolean(requireTechnicalBid));

    return prisma.rfq.create({
      data: {
        ...flatData,
        requireTechnicalBid,
        createdById,
        lineItems: {
          create: lineItems.map((item) => ({
            lineCode: item.lineCode,
            name: item.name,
            description: item.description,
            quantity: item.quantity,
            uom: item.uom,
            sortPosition: item.sortPosition ?? 0,
          })),
        },
        documentRequirements: {
          create: reqs.map((req) => ({
            audience: req.audience,
            documentType: req.documentType,
            isRequired: req.isRequired,
            isTechnical: req.isTechnical,
            sortOrder: req.sortOrder,
          })),
        },
        invitedVendors: invitedVendorIds.length
          ? {
              create: invitedVendorIds.map((vendorId) => ({ vendorId })),
            }
          : undefined,
        // Bulk-insert attachments in the same transaction as the RFQ
        ...(attachments?.length
          ? {
              attachments: {
                create: attachments.map((att) => ({
                  fileUrl: att.fileUrl,
                  displayName: att.displayName,
                  documentType: att.documentType,
                  mimeType: att.mimeType,
                  fileSizeBytes: att.fileSizeBytes,
                  uploadedById: createdById,
                })),
              },
            }
          : {}),
        // Timer is created PAUSED; startedAt resets when bidding opens.
        ...(timerDurationValue
          ? {
              biddingTimer: {
                create: {
                  startedAt: now,
                  durationValue: timerDurationValue,
                  durationUnit: timerDurationUnit ?? "DAYS",
                  status: "PAUSED",
                },
              },
            }
          : {}),
        activityFeed: {
          create: {
            eventLabel: "RFQ Created",
            actorName: createdBy?.name ?? "System",
            occurredAt: now,
          },
        },
      },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async update(id: string, data: UpdateRfqPayload) {
    const {
      invitedVendorIds,
      lineItems,
      attachments,
      documentRequirements,
      timerDurationValue,
      timerDurationUnit,
      ...flatData
    } = data;

    const hasNested =
      invitedVendorIds !== undefined ||
      lineItems !== undefined ||
      attachments !== undefined ||
      documentRequirements !== undefined ||
      timerDurationValue !== undefined ||
      timerDurationUnit !== undefined;

    if (!hasNested) {
      return prisma.rfq.update({
        where: { id },
        data: flatData,
        select: RFQ_DETAIL_SELECT,
      });
    }

    return prisma.$transaction(async (tx) => {
      if (Object.keys(flatData).length) {
        await tx.rfq.update({ where: { id }, data: flatData });
      }

      if (lineItems !== undefined) {
        await tx.rfqLineItem.deleteMany({ where: { rfqId: id } });
        if (lineItems.length) {
          await tx.rfqLineItem.createMany({
            data: lineItems.map((li, idx) => ({
              rfqId: id,
              lineCode: li.lineCode,
              name: li.name,
              description: li.description,
              quantity: li.quantity,
              uom: li.uom,
              sortPosition: li.sortPosition ?? idx,
            })),
          });
        }
      }

      if (documentRequirements !== undefined) {
        await tx.rfqDocumentRequirement.deleteMany({ where: { rfqId: id } });
        if (documentRequirements.length) {
          await tx.rfqDocumentRequirement.createMany({
            data: documentRequirements.map((req) => ({
              rfqId: id,
              audience: req.audience,
              documentType: req.documentType,
              isRequired: req.isRequired,
              isTechnical: req.isTechnical,
              sortOrder: req.sortOrder,
            })),
          });
        }
      }

      if (invitedVendorIds !== undefined) {
        await tx.rfqVendor.deleteMany({
          where: {
            rfqId: id,
            ...(invitedVendorIds.length
              ? { vendorId: { notIn: invitedVendorIds } }
              : {}),
          },
        });
        for (const vendorId of invitedVendorIds) {
          await tx.rfqVendor.upsert({
            where: { rfqId_vendorId: { rfqId: id, vendorId } },
            create: { rfqId: id, vendorId },
            update: {},
          });
        }
      }

      if (attachments !== undefined) {
        const existing = await tx.rfqAttachment.findMany({
          where: { rfqId: id },
          select: {
            id: true,
            fileUrl: true,
          },
        });
        const desiredUrls = new Set(attachments.map((a) => a.fileUrl));
        const toDelete = existing.filter((a) => !desiredUrls.has(a.fileUrl));
        if (toDelete.length) {
          await tx.rfqAttachment.deleteMany({
            where: { id: { in: toDelete.map((a) => a.id) } },
          });
        }
        const existingUrls = new Set(existing.map((a) => a.fileUrl));
        const toCreate = attachments.filter((a) => !existingUrls.has(a.fileUrl));
        if (toCreate.length) {
          const rfq = await tx.rfq.findUnique({
            where: { id },
            select: { createdById: true },
          });
          await tx.rfqAttachment.createMany({
            data: toCreate.map((att) => ({
              rfqId: id,
              fileUrl: att.fileUrl,
              displayName: att.displayName,
              documentType: att.documentType,
              mimeType: att.mimeType,
              fileSizeBytes: att.fileSizeBytes,
              uploadedById: rfq?.createdById,
            })),
          });
        }
      }

      if (timerDurationValue !== undefined || timerDurationUnit !== undefined) {
        const existingTimer = await tx.biddingTimer.findUnique({
          where: { rfqId: id },
        });
        if (existingTimer) {
          await tx.biddingTimer.update({
            where: { rfqId: id },
            data: {
              ...(timerDurationValue !== undefined
                ? { durationValue: timerDurationValue }
                : {}),
              ...(timerDurationUnit !== undefined
                ? { durationUnit: timerDurationUnit }
                : {}),
            },
          });
        } else if (timerDurationValue !== undefined) {
          await tx.biddingTimer.create({
            data: {
              rfqId: id,
              startedAt: new Date(),
              durationValue: timerDurationValue,
              durationUnit: timerDurationUnit ?? "DAYS",
              status: "PAUSED",
            },
          });
        }
      }

      return tx.rfq.findUniqueOrThrow({
        where: { id },
        select: RFQ_DETAIL_SELECT,
      });
    });
  },

  async publish(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "PUBLISHED", publishedAt: new Date() },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async open(
    id: string,
    timer?: { durationValue: number; durationUnit: "HOURS" | "DAYS" },
  ) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      if (timer) {
        await tx.biddingTimer.upsert({
          where: { rfqId: id },
          create: {
            rfqId: id,
            startedAt: now,
            durationValue: timer.durationValue,
            durationUnit: timer.durationUnit,
            status: "ACTIVE",
          },
          update: {
            startedAt: now,
            durationValue: timer.durationValue,
            durationUnit: timer.durationUnit,
            status: "ACTIVE",
            closedAt: null,
            pausedAt: null,
          },
        });
      } else {
        await tx.biddingTimer.updateMany({
          where: { rfqId: id },
          data: { status: "ACTIVE", startedAt: now },
        });
      }
      return tx.rfq.update({
        where: { id },
        data: { status: "OPEN" },
        select: RFQ_DETAIL_SELECT,
      });
    });
  },

  async moveToEvaluation(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: {
        status: "EVALUATION",
        commercialUnsealedAt: new Date(),
      },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async award(id: string, payload: AwardRfqPayload) {
    return prisma.rfq.update({
      where: { id },
      data: {
        status: "AWARDED",
        awardedVendorId: payload.vendorId,
        awardedAmount: payload.awardedAmount,
        awardNotes: payload.awardNotes,
        awardedAt: new Date(),
      },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async close(id: string) {
    return prisma.rfq.update({
      where: { id },
      data: { status: "CLOSED", commercialUnsealedAt: new Date() },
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

  async deleteHard(id: string) {
    return prisma.$transaction(async (tx) => {
      // AuditLog.rfqId has no onDelete — detach first so hard delete can proceed.
      await tx.auditLog.updateMany({
        where: { rfqId: id },
        data: { rfqId: null },
      });

      // QuotationLine / PurchaseOrderLine historically lacked cascade on rfqLineItem.
      // Clear those links before deleting the RFQ graph (safe even after schema migration).
      const lineItemIds = (
        await tx.rfqLineItem.findMany({
          where: { rfqId: id },
          select: { id: true },
        })
      ).map((row) => row.id);

      if (lineItemIds.length) {
        await tx.quotationLine.deleteMany({
          where: { rfqLineItemId: { in: lineItemIds } },
        });
        await tx.purchaseOrderLine.updateMany({
          where: { rfqLineItemId: { in: lineItemIds } },
          data: { rfqLineItemId: null },
        });
      }

      return tx.rfq.delete({
        where: { id },
        select: { id: true, rfqCode: true, title: true, status: true },
      });
    });
  },

  async addVendorInvitation(rfqId: string, vendorId: string) {
    return prisma.rfqVendor.create({ data: { rfqId, vendorId } });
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

  async addAttachment(
    rfqId: string,
    data: AddRfqAttachmentDtoType & { uploadedById?: string },
  ) {
    return prisma.rfqAttachment.create({ data: { rfqId, ...data } });
  },

  async deleteAttachment(id: string) {
    return prisma.rfqAttachment.delete({ where: { id } });
  },

  async replaceLineItems(
    rfqId: string,
    lineItems: Array<{
      lineCode: string;
      name: string;
      description?: string;
      quantity: number;
      uom: string;
      sortPosition?: number;
    }>,
  ) {
    return prisma.$transaction([
      prisma.rfqLineItem.deleteMany({ where: { rfqId } }),
      prisma.rfqLineItem.createMany({
        data: lineItems.map((li, idx) => ({
          rfqId,
          lineCode: li.lineCode,
          name: li.name,
          description: li.description,
          quantity: li.quantity,
          uom: li.uom,
          sortPosition: li.sortPosition ?? idx,
        })),
      }),
    ]);
  },

  async markInviteEmailsSent(rfqId: string, vendorIds: string[]) {
    if (!vendorIds.length) return;
    await prisma.rfqVendor.updateMany({
      where: { rfqId, vendorId: { in: vendorIds } },
      data: { inviteEmailSentAt: new Date() },
    });
  },

  async findVendorInviteTargets(vendorIds: string[]) {
    if (!vendorIds.length) return [];
    return prisma.vendor.findMany({
      where: {
        id: { in: vendorIds },
        status: { in: ["ACTIVE", "PENDING"] },
      },
      select: {
        id: true,
        tradingName: true,
        primaryEmail: true,
        secondaryEmail: true,
        members: { select: { user: { select: { email: true, name: true } } } },
      },
    });
  },

  async findAwardedForVendor(vendorId: string) {
    return prisma.rfq.findMany({
      where: {
        awardedVendorId: vendorId,
        status: {
          in: ["AWARDED", "CONTRACTING", "COMPLETED"],
        },
      },
      select: {
        id: true,
        rfqCode: true,
        title: true,
        status: true,
        currency: true,
        awardedAt: true,
        awardedAmount: true,
        purchaseOrders: {
          where: { vendorId },
          select: {
            id: true,
            poCode: true,
            status: true,
            netPayableAmount: true,
          },
        },
      },
      orderBy: { awardedAt: "desc" },
    });
  },

  async reopenTimer(rfqId: string, payload: ReopenBiddingPayload) {
    const now = new Date();

    return prisma.$transaction([
      prisma.rfq.update({ where: { id: rfqId }, data: { status: "OPEN" } }),
      prisma.biddingTimer.upsert({
        where: { rfqId },
        create: {
          rfqId,
          startedAt: now,
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
        },
        update: {
          startedAt: now,
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
          closedAt: null,
          pausedAt: null,
        },
      }),
    ]);
  },

  async startNewBidRound(
    rfqId: string,
    payload: ReopenBiddingPayload & {
      nextRound: number;
      reason?: string;
      reopenedByUserId?: string;
      submissionDeadline?: Date | null;
    },
  ) {
    const now = new Date();
    const previousRound = payload.nextRound - 1;

    return prisma.$transaction(async (tx) => {
      await tx.bidRound.updateMany({
        where: { rfqId, roundNumber: previousRound },
        data: { status: "ARCHIVED", closedAt: now },
      });

      await tx.bidRound.create({
        data: {
          rfqId,
          roundNumber: payload.nextRound,
          status: "OPEN",
          submissionDeadline: payload.submissionDeadline,
          reopenReason: payload.reason,
          reopenedByUserId: payload.reopenedByUserId,
          isBafoRound: payload.isBafoRound ?? false,
        },
      });

      await tx.rfq.update({
        where: { id: rfqId },
        data: {
          status: "OPEN",
          currentBidRound: payload.nextRound,
          awardedVendorId: null,
          awardedAmount: null,
          awardNotes: null,
          awardedAt: null,
          rankingsApprovedAt: null,
          rankingsApprovedById: null,
          rankingsPublishedAt: null,
          evaluationCompletedAt: null,
          commercialUnsealedAt: null,
          submissionDeadline: payload.submissionDeadline,
        },
      });

      await tx.biddingTimer.upsert({
        where: { rfqId },
        create: {
          rfqId,
          startedAt: now,
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
        },
        update: {
          startedAt: now,
          durationValue: payload.durationValue,
          durationUnit: payload.durationUnit,
          status: "ACTIVE",
          closedAt: null,
          pausedAt: null,
        },
      });

      await tx.priceRevision.updateMany({
        where: { rfqId, status: "PENDING" },
        data: { status: "EXPIRED", respondedAt: now },
      });
    });
  },

  async reopenForReevaluation(rfqId: string) {
    return prisma.rfq.update({
      where: { id: rfqId },
      data: {
        status: "RE_EVALUATION",
        awardedVendorId: null,
        awardedAmount: null,
        awardNotes: null,
        awardedAt: null,
        rankingsApprovedAt: null,
        rankingsApprovedById: null,
        rankingsPublishedAt: null,
        evaluationCompletedAt: null,
      },
      select: RFQ_DETAIL_SELECT,
    });
  },

  async listBidRounds(rfqId: string) {
    return prisma.bidRound.findMany({
      where: { rfqId },
      orderBy: { roundNumber: "asc" },
    });
  },

  async closeTimer(rfqId: string) {
    return prisma.biddingTimer.updateMany({
      where: { rfqId },
      data: { status: "CLOSED", closedAt: new Date() },
    });
  },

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

  async findVendorInvitations(
    vendorId: string,
    params: VendorInvitationsQueryDtoType,
  ) {
    const { page, limit, filter, search } = params;
    const skip = (page - 1) * limit;
    const where = buildVendorInvitationWhere(vendorId, filter, search);
    const select = vendorInvitationSelect(vendorId);

    const [rows, total] = await Promise.all([
      prisma.rfq.findMany({
        where,
        select,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.rfq.count({ where }),
    ]);

    return {
      data: rows.map((row) => mapVendorInvitationRow(row, vendorId)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  },
};

// ─────────────────────────────────────────────────────────────────────────────


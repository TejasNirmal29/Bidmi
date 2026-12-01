import { prisma } from "@/lib/prisma.mts";
import { RfqStatus } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import type { Decimalish } from "@/modules/shared/lib/decimalish.mts";
import { defaultDocumentRequirements } from "@/constants/rfq-options.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { RFQ_DETAIL_SELECT, TIMER_SELECT } from "@/modules/shared/prisma/selects.mts";
import { resolveStoredTimerExpiresAt } from "@/modules/shared/lib/bidding-timer.mts";
import type {
  CreateRfqPayload,
  UpdateRfqPayload,
  AwardRfqPayload,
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

function vendorSubmittedQuoteFilter(vendorId: string): Prisma.QuotationWhereInput {
  return {
    vendorId,
    status: { in: [...SUBMITTED_QUOTATION_STATUSES] },
  };
}

/** Keep ACTIVE timer SQL expiry in sync with duration + RFQ deadline. */
async function syncActiveTimerExpiresAt(
  tx: Prisma.TransactionClient,
  rfqId: string,
  submissionDeadline?: Date | null,
) {
  const timer = await tx.biddingTimer.findUnique({ where: { rfqId } });
  if (!timer || timer.status !== "ACTIVE") return;

  let deadline = submissionDeadline;
  if (deadline === undefined) {
    const rfq = await tx.rfq.findUnique({
      where: { id: rfqId },
      select: { submissionDeadline: true },
    });
    deadline = rfq?.submissionDeadline ?? null;
  }

  const expiresAt = resolveStoredTimerExpiresAt({
    startedAt: timer.startedAt,
    durationValue: timer.durationValue,
    durationUnit: timer.durationUnit,
    submissionDeadline: deadline,
  });
  await tx.biddingTimer.update({
    where: { rfqId },
    data: { expiresAt },
  });
}

async function upsertActiveBiddingTimer(
  tx: Prisma.TransactionClient,
  rfqId: string,
  timer: { durationValue: number; durationUnit: "HOURS" | "DAYS" | "MINUTES" },
  now: Date,
  submissionDeadline?: Date | null,
) {
  let deadline = submissionDeadline;
  if (deadline === undefined) {
    const rfq = await tx.rfq.findUnique({
      where: { id: rfqId },
      select: { submissionDeadline: true },
    });
    deadline = rfq?.submissionDeadline ?? null;
  }
  const expiresAt = resolveStoredTimerExpiresAt({
    startedAt: now,
    durationValue: timer.durationValue,
    durationUnit: timer.durationUnit,
    submissionDeadline: deadline,
  });
  await tx.biddingTimer.upsert({
    where: { rfqId },
    create: {
      rfqId,
      startedAt: now,
      durationValue: timer.durationValue,
      durationUnit: timer.durationUnit,
      status: "ACTIVE",
      expiresAt,
    },
    update: {
      startedAt: now,
      durationValue: timer.durationValue,
      durationUnit: timer.durationUnit,
      status: "ACTIVE",
      closedAt: null,
      pausedAt: null,
      expiresAt,
    },
  });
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
      { quotations: { none: vendorSubmittedQuoteFilter(vendorId) } },
    );
  } else if (filter === "past") {
    andClauses.push({ status: { in: VENDOR_PAST_STATUSES } });
  } else if (filter === "quoted") {
    andClauses.push(
      { quotations: { some: vendorSubmittedQuoteFilter(vendorId) } },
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
      },
    },
    bidRankings: {
      where: { vendorId },
      select: {
        rankPosition: true,
        rankLabel: true,
        status: true,
        publishedAt: true,
        buyerRemarks: true,
        rejectionReason: true,
        disqualifyReason: true,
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
    }>;
    bidRankings: Array<{
      rankPosition: number | null;
      rankLabel: string | null;
      status: string | null;
      publishedAt: Date | null;
      buyerRemarks: string | null;
      rejectionReason: string | null;
      disqualifyReason: string | null;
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

  const quotation =
    r.quotations.find(
      (q) => q.status === "SUBMITTED" || q.status === "REVISED",
    ) ?? null;
  const ranking = r.bidRankings[0] ?? null;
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
  const hasVendorFeedback = Boolean(
    String(ranking?.buyerRemarks ?? "").trim() ||
      String(ranking?.rejectionReason ?? "").trim() ||
      String(ranking?.disqualifyReason ?? "").trim(),
  );
  const showEvaluationToVendor = rankingsPublished || hasVendorFeedback;
  const submittedCount = r.quotations.filter(
    (q) => q.status === "SUBMITTED" || q.status === "REVISED",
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
    biddingTimer: r.biddingTimer,
    vendorOutcome,
    leaderboardEnabled: r.leaderboardEnabled !== false,
    evaluationRank: rankingsPublished ? (ranking?.rankPosition ?? null) : null,
    evaluationRankLabel: rankingsPublished ? (ranking?.rankLabel ?? null) : null,
    evaluationStatus: showEvaluationToVendor ? (ranking?.status ?? null) : null,
    rankingsPublished,
    buyerRemarks: showEvaluationToVendor ? (ranking?.buyerRemarks ?? null) : null,
    responseSummary: showResponseSummary
      ? {
          invitedVendorCount: r._count.invitedVendors,
          quotationsSubmittedCount: submittedCount,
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
    // Never trust client-supplied organizationId — ALS is authoritative.
    const organizationId = requireOrganizationId(getRequestOrganizationId());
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
      organizationId: _payloadOrgId,
      ...flatData
    } = payload;

    const now = new Date();
    const reqs =
      documentRequirements ??
      defaultDocumentRequirements(Boolean(requireTechnicalBid));

    return prisma.rfq.create({
      data: {
        ...flatData,
        organizationId,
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
                  expiresAt: null,
                },
              },
            }
          : {}),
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

    const deadlineChanged = Object.prototype.hasOwnProperty.call(
      flatData,
      "submissionDeadline",
    );

    if (!hasNested && !deadlineChanged) {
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
        if (invitedVendorIds.length) {
          await tx.rfqVendor.createMany({
            data: invitedVendorIds.map((vendorId) => ({ rfqId: id, vendorId })),
            skipDuplicates: true,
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
          const nextDuration = timerDurationValue ?? existingTimer.durationValue;
          const nextUnit = timerDurationUnit ?? existingTimer.durationUnit;
          const currentRfq = await tx.rfq.findUnique({
            where: { id },
            select: { submissionDeadline: true },
          });
          await tx.biddingTimer.update({
            where: { rfqId: id },
            data: {
              ...(timerDurationValue !== undefined
                ? { durationValue: timerDurationValue }
                : {}),
              ...(timerDurationUnit !== undefined
                ? { durationUnit: timerDurationUnit }
                : {}),
              expiresAt:
                existingTimer.status === "ACTIVE"
                  ? resolveStoredTimerExpiresAt({
                      startedAt: existingTimer.startedAt,
                      durationValue: nextDuration,
                      durationUnit: nextUnit,
                      submissionDeadline: currentRfq?.submissionDeadline,
                    })
                  : null,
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
              expiresAt: null,
            },
          });
        }
      }

      if (
        deadlineChanged ||
        timerDurationValue !== undefined ||
        timerDurationUnit !== undefined
      ) {
        await syncActiveTimerExpiresAt(tx, id);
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

  async publishAndOpen(
    id: string,
    timer: { durationValue: number; durationUnit: "HOURS" | "DAYS" },
    tx?: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  ) {
    const now = new Date();
    const run = async (client: Parameters<Parameters<typeof prisma.$transaction>[0]>[0]) => {
      await upsertActiveBiddingTimer(client, id, timer, now);
      return client.rfq.update({
        where: { id },
        data: { status: "OPEN", publishedAt: now },
        select: RFQ_DETAIL_SELECT,
      });
    };
    return tx ? run(tx) : prisma.$transaction(run);
  },

  async open(
    id: string,
    timer?: { durationValue: number; durationUnit: "HOURS" | "DAYS" },
  ) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      if (timer) {
        await upsertActiveBiddingTimer(tx, id, timer, now);
      } else {
        const existing = await tx.biddingTimer.findUnique({
          where: { rfqId: id },
        });
        const rfqRow = await tx.rfq.findUnique({
          where: { id },
          select: { submissionDeadline: true },
        });
        await tx.biddingTimer.updateMany({
          where: { rfqId: id },
          data: {
            status: "ACTIVE",
            startedAt: now,
            pausedAt: null,
            closedAt: null,
            expiresAt: existing
              ? resolveStoredTimerExpiresAt({
                  startedAt: now,
                  durationValue: existing.durationValue,
                  durationUnit: existing.durationUnit,
                  submissionDeadline: rfqRow?.submissionDeadline,
                })
              : now,
          },
        });
      }
      return tx.rfq.update({
        where: { id },
        data: { status: "OPEN" },
        select: RFQ_DETAIL_SELECT,
      });
    });
  },

  async reopenBidding(
    id: string,
    data: {
      submissionDeadline: Date;
      durationValue: number;
      durationUnit: "HOURS" | "DAYS";
    },
  ) {
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await upsertActiveBiddingTimer(
        tx,
        id,
        {
          durationValue: data.durationValue,
          durationUnit: data.durationUnit,
        },
        now,
        data.submissionDeadline,
      );
      // New bidding window → allow a fresh closing-soon reminder.
      await tx.rfqVendor.updateMany({
        where: { rfqId: id },
        data: {
          closingReminderSentAt: null,
          closingReminderClaimedAt: null,
        },
      });
      return tx.rfq.update({
        where: { id },
        data: {
          status: "OPEN",
          submissionDeadline: data.submissionDeadline,
        },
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
    const now = new Date();
    return prisma.$transaction(async (tx) => {
      await tx.biddingTimer.updateMany({
        where: { rfqId: id },
        data: { status: "CLOSED", closedAt: now },
      });
      await tx.negotiation.updateMany({
        where: { rfqId: id, status: "OPEN" },
        data: { status: "CLOSED" },
      });
      await tx.priceRevision.updateMany({
        where: { rfqId: id, status: "PENDING" },
        data: { status: "EXPIRED" },
      });
      return tx.rfq.update({
        where: { id },
        data: {
          status: "CANCELLED",
          awardedVendorId: null,
          awardedAmount: null,
          awardNotes: null,
          awardedAt: null,
        },
        select: RFQ_DETAIL_SELECT,
      });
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
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: rfqId, organizationId },
      select: { id: true },
    });
    if (!rfq) throw new AppError("RFQ not found", 404);
    const vendor = await prisma.vendor.findFirst({
      where: { id: vendorId, organizationId },
      select: { id: true },
    });
    if (!vendor) throw new AppError("Vendor not found or not active", 404);
    return prisma.rfqVendor.create({ data: { rfqId, vendorId } });
  },

  async vendorInvitationExists(rfqId: string, vendorId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.rfqVendor.findFirst({
      where: {
        rfqId,
        vendorId,
        rfq: { organizationId },
      },
      select: { rfqId: true },
    });
  },

  async markInvitationViewed(rfqId: string, vendorId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const result = await prisma.rfqVendor.updateMany({
      where: {
        rfqId,
        vendorId,
        rfq: { organizationId },
        firstViewedAt: null,
      },
      data: { firstViewedAt: new Date() },
    });
    return result.count;
  },

  async addAttachment(
    rfqId: string,
    data: AddRfqAttachmentDtoType & { uploadedById?: string },
  ) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: rfqId, organizationId },
      select: { id: true },
    });
    if (!rfq) {
      throw new AppError("RFQ not found", 404);
    }
    return prisma.rfqAttachment.create({ data: { rfqId, ...data } });
  },

  async deleteAttachment(id: string, rfqId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.rfqAttachment.deleteMany({
      where: { id, rfqId, rfq: { organizationId } },
    });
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
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: rfqId, organizationId },
      select: { id: true },
    });
    if (!rfq) throw new AppError("RFQ not found", 404);

    return prisma.$transaction([
      prisma.rfqLineItem.deleteMany({
        where: { rfqId, rfq: { organizationId } },
      }),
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
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    await prisma.rfqVendor.updateMany({
      where: {
        rfqId,
        vendorId: { in: vendorIds },
        rfq: { organizationId },
      },
      data: { inviteEmailSentAt: new Date() },
    });
  },

  /**
   * Vendors invited to this RFQ that should receive invitation email.
   * Always scoped to RfqVendor rows — never emails non-invited vendors.
   */
  async findRfqInviteEmailTargets(
    rfqId: string,
    vendorIds?: string[],
    options?: { includeAlreadyEmailed?: boolean },
  ) {
    const includeAlreadyEmailed = options?.includeAlreadyEmailed === true;
    const rows = await prisma.rfqVendor.findMany({
      where: {
        rfqId,
        ...(vendorIds?.length ? { vendorId: { in: vendorIds } } : {}),
        ...(includeAlreadyEmailed ? {} : { inviteEmailSentAt: null }),
        vendor: { status: { in: ["ACTIVE", "PENDING"] } },
      },
      select: {
        vendorId: true,
        vendor: {
          select: {
            id: true,
            tradingName: true,
            primaryEmail: true,
            secondaryEmail: true,
            members: {
              select: { user: { select: { email: true, name: true } } },
            },
          },
        },
      },
    });
    return rows.map((row) => row.vendor).filter(Boolean);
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

  async closeTimer(rfqId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.biddingTimer.updateMany({
      where: { rfqId, rfq: { organizationId } },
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


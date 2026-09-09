import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";
import { requireOrganizationId } from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import {
  NEGOTIATION_INBOX_TAKE,
  NEGOTIATION_THREAD_SELECT,
  NEGOTIATION_WITH_RFQ_SELECT,
} from "@/modules/shared/prisma/selects.mts";
import type { SendNegotiationMessagePayload } from "./types.mts";
import type {
  OpenNegotiationDtoType,
  CloseNegotiationDtoType,
  ListNegotiationsQueryDtoType,
} from "./dto.mts";

type InboxScope = ListNegotiationsQueryDtoType["scope"];

function inboxWhere(
  scope: InboxScope,
  vendorId?: string,
): Prisma.NegotiationWhereInput {
  const base: Prisma.NegotiationWhereInput = vendorId ? { vendorId } : {};

  if (scope === "all") return base;

  if (scope === "live") {
    return {
      ...base,
      status: "OPEN",
      rfq: { status: "OPEN" },
    };
  }

  return {
    ...base,
    OR: [{ status: { not: "OPEN" } }, { rfq: { status: { not: "OPEN" } } }],
  };
}

export const negotiationRepository = {
  async findById(id: string) {
    return prisma.negotiation.findUnique({
      where: { id },
      select: NEGOTIATION_THREAD_SELECT,
    });
  },

  async findByRfqAndVendor(
    rfqId: string,
    vendorId: string,
    roundNumber: number,
  ) {
    return prisma.negotiation.findUnique({
      where: { rfqId_vendorId_roundNumber: { rfqId, vendorId, roundNumber } },
      select: { id: true, status: true, roundNumber: true },
    });
  },

  async countRoundsForVendor(rfqId: string, vendorId: string): Promise<number> {
    return prisma.negotiation.count({ where: { rfqId, vendorId } });
  },

  async findOpenByRfqAndVendor(rfqId: string, vendorId: string) {
    return prisma.negotiation.findFirst({
      where: { rfqId, vendorId, status: "OPEN" },
      select: { id: true, roundNumber: true },
    });
  },

  async countOpenByRfq(rfqId: string) {
    return prisma.negotiation.count({
      where: { rfqId, status: "OPEN" },
    });
  },

  async findByRfq(rfqId: string) {
    return prisma.negotiation.findMany({
      where: { rfqId },
      select: NEGOTIATION_THREAD_SELECT,
      orderBy: [{ roundNumber: "asc" }, { createdAt: "asc" }],
    });
  },

  async findAllForBuyer(scope: InboxScope = "live") {
    return prisma.negotiation.findMany({
      where: inboxWhere(scope),
      select: NEGOTIATION_WITH_RFQ_SELECT,
      orderBy: { updatedAt: "desc" },
      take: NEGOTIATION_INBOX_TAKE,
    });
  },

  async countInboxForBuyer() {
    const [live, resolved] = await Promise.all([
      prisma.negotiation.count({ where: inboxWhere("live") }),
      prisma.negotiation.count({ where: inboxWhere("resolved") }),
    ]);
    return { live, resolved };
  },

  async findAllForVendor(vendorId: string, scope: InboxScope = "live") {
    return prisma.negotiation.findMany({
      where: inboxWhere(scope, vendorId),
      select: NEGOTIATION_WITH_RFQ_SELECT,
      orderBy: { updatedAt: "desc" },
      take: NEGOTIATION_INBOX_TAKE,
    });
  },

  async countInboxForVendor(vendorId: string) {
    const [live, resolved] = await Promise.all([
      prisma.negotiation.count({ where: inboxWhere("live", vendorId) }),
      prisma.negotiation.count({ where: inboxWhere("resolved", vendorId) }),
    ]);
    return { live, resolved };
  },

  async open(
    dto: OpenNegotiationDtoType & {
      rfqId: string;
      vendorId: string;
      roundNumber: number;
      openingActorName: string;
      openingActorId: string;
      openingAuthorType: "BUYER" | "VENDOR";
    },
  ) {
    const {
      rfqId,
      vendorId,
      roundNumber,
      openingMessage,
      openingActorId,
      openingAuthorType,
    } = dto;

    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const rfq = await prisma.rfq.findFirst({
      where: { id: rfqId, organizationId },
      select: { organizationId: true },
    });
    if (!rfq) throw new AppError("RFQ not found", 404);

    return prisma.negotiation.create({
      data: {
        organizationId: rfq.organizationId,
        rfqId,
        vendorId,
        roundNumber,
        status: "OPEN",
        ...(openingMessage
          ? {
              messages: {
                create: {
                  authorType: openingAuthorType,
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
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const negotiation = await prisma.negotiation.findFirst({
      where: { id: negotiationId, organizationId },
      select: { id: true },
    });
    if (!negotiation) {
      throw new AppError("Negotiation not found", 404);
    }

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

  async closeOpenByRfq(rfqId: string) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    return prisma.negotiation.updateMany({
      where: { rfqId, status: "OPEN", organizationId },
      data: { status: "CLOSED" },
    });
  },

  async close(id: string, dto: CloseNegotiationDtoType) {
    const organizationId = requireOrganizationId(getRequestOrganizationId());
    const moved = await prisma.negotiation.updateMany({
      where: { id, organizationId },
      data: { status: dto.outcome },
    });
    if (moved.count === 0) {
      throw new AppError("Negotiation not found", 404);
    }
    const updated = await prisma.negotiation.findFirst({
      where: { id, organizationId },
      select: { id: true, status: true, rfqId: true, vendorId: true },
    });
    if (!updated) throw new AppError("Negotiation not found", 404);
    return updated;
  },
};


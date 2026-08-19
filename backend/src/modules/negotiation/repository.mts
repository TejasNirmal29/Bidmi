import { prisma } from "@/lib/prisma.mts";
import {
  NEGOTIATION_THREAD_SELECT,
  NEGOTIATION_WITH_RFQ_SELECT,
} from "@/modules/shared/prisma/selects.mts";
import type { SendNegotiationMessagePayload } from "./types.mts";
import type { OpenNegotiationDtoType, CloseNegotiationDtoType } from "./dto.mts";

// NEGOTIATION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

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

  async findAllForBuyer() {
    return prisma.negotiation.findMany({
      select: NEGOTIATION_WITH_RFQ_SELECT,
      orderBy: { updatedAt: "desc" },
    });
  },

  async findAllForVendor(vendorId: string) {
    return prisma.negotiation.findMany({
      where: { vendorId },
      select: NEGOTIATION_WITH_RFQ_SELECT,
      orderBy: { updatedAt: "desc" },
    });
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
    return prisma.negotiation.updateMany({
      where: { rfqId, status: "OPEN" },
      data: { status: "CLOSED" },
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

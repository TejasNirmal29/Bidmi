import { prisma } from "@/lib/prisma.mts";
import { VENDOR_SUMMARY_SELECT } from "@/modules/shared/prisma/selects.mts";
import type { AnswerClarificationPayload } from "./types.mts";
import type { AskClarificationDtoType } from "./dto.mts";

// CLARIFICATION REPOSITORY
// ─────────────────────────────────────────────────────────────────────────────

export const clarificationRepository = {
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

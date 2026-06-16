import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertAdmin, assertBuyer } from "@/modules/shared/lib/guards.mts";
import { auditLogRepository } from "./repository.mts";
import type { AuditLogQueryDtoType } from "./dto.mts";

class AuditLogService {
  async list(params: AuditLogQueryDtoType, actor: JWTPayload) {
    assertAdmin(actor);
    return auditLogRepository.findMany(params);
  }

  async listForRfq(rfqId: string, actor: JWTPayload) {
    assertBuyer(actor);
    return auditLogRepository.findMany({
      rfqId,
      page: 1,
      limit: 100,
      fromDate: undefined,
      toDate: undefined,
    });
  }
}

export const auditLogService = new AuditLogService();

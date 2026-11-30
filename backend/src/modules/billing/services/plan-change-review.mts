import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { PlanChangeExecutionService, PlanChangeExecutionError } from "./plan-change-execution.service.mts";

export class PlanChangeReviewError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
    this.name = "PlanChangeReviewError";
  }
}

export class PlanChangeReviewService {
  private readonly executionService = new PlanChangeExecutionService();

  async decide(input: {
    requestId: string;
    actorUserId: string;
    decision: "APPROVED" | "REJECTED";
    reason: string;
    policy: CommercialPolicy;
  }) {
    try {
      return await this.executionService.decide(input);
    } catch (err) {
      if (err instanceof PlanChangeExecutionError) {
        throw new PlanChangeReviewError(err.statusCode, err.message);
      }
      throw err;
    }
  }
}

import { BASIC_FREE_TRIAL_CATALOG } from "../domain/basic-free-trial.mts";

export class TrialEnrollmentError extends Error {
  constructor(readonly statusCode: number, message: string) { super(message); this.name = "TrialEnrollmentError"; }
}

export interface TrialEnrollmentInput {
  organizationId: string;
  actorUserId: string;
  planCode: string;
  interval: "MONTH" | "YEAR";
  idempotencyKey: string;
  actorType?: "BUYER" | "PLATFORM";
  recoveryReason?: string;
}

export interface TrialEnrollmentRepository {
  enrollTrial(input: TrialEnrollmentInput & { catalog: { code: string; version: number; policyVersion: string; trialDecisionRef: string; entitlementDecisionRef: string; catalogDecisionRef: string; decouplingDecisionRef: string; durationDays: number; perOrganizationLimit: number } }): Promise<{ subscriptionId: string; trialEndsAt: Date; replayed: boolean }>;
}

export class TrialEnrollmentService {
  constructor(private readonly repository: TrialEnrollmentRepository) {}

  async enroll(input: TrialEnrollmentInput) {
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(input.planCode)) throw new TrialEnrollmentError(400, "Plan code is invalid");
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,119}$/.test(input.idempotencyKey)) throw new TrialEnrollmentError(400, "A valid idempotency key is required");
    if (input.actorType === "PLATFORM" && (!input.recoveryReason || input.recoveryReason.trim().length < 10)) {
      throw new TrialEnrollmentError(400, "Platform trial recovery requires a recorded reason");
    }
    if (input.planCode !== BASIC_FREE_TRIAL_CATALOG.planCode || input.interval !== "MONTH") {
      throw new TrialEnrollmentError(400, "The free signup trial is available only on the Basic plan");
    }
    try {
      return await this.repository.enrollTrial({ ...input, catalog: {
        code: BASIC_FREE_TRIAL_CATALOG.code, version: BASIC_FREE_TRIAL_CATALOG.version,
        policyVersion: BASIC_FREE_TRIAL_CATALOG.policyVersion,
        trialDecisionRef: BASIC_FREE_TRIAL_CATALOG.trialDecisionRef,
        entitlementDecisionRef: BASIC_FREE_TRIAL_CATALOG.entitlementDecisionRef,
        catalogDecisionRef: BASIC_FREE_TRIAL_CATALOG.catalogDecisionRef,
        decouplingDecisionRef: BASIC_FREE_TRIAL_CATALOG.decouplingDecisionRef,
        durationDays: BASIC_FREE_TRIAL_CATALOG.durationDays,
        perOrganizationLimit: BASIC_FREE_TRIAL_CATALOG.perOrganizationLimit,
      } });
    } catch (error) {
      if (error instanceof TrialEnrollmentError) throw error;
      throw new TrialEnrollmentError(409, "Trial could not be started. This organization or plan is not currently eligible.");
    }
  }
}

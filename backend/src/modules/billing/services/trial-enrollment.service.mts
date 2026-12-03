import type { CommercialPolicy } from "../domain/commercial-policy.mts";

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
  constructor(private readonly repository: TrialEnrollmentRepository, private readonly policy: CommercialPolicy, private readonly bridgeEnabled: boolean, private readonly catalogEnabled = false) {}

  async enroll(input: TrialEnrollmentInput) {
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(input.planCode)) throw new TrialEnrollmentError(400, "Plan code is invalid");
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{7,119}$/.test(input.idempotencyKey)) throw new TrialEnrollmentError(400, "A valid idempotency key is required");
    if (input.actorType === "PLATFORM" && (!input.recoveryReason || input.recoveryReason.trim().length < 10)) {
      throw new TrialEnrollmentError(400, "Platform trial recovery requires a recorded reason");
    }
    const trial = this.policy.trial;
    if (!trial.approved || !trial.decisionRef || trial.enabled !== true || !trial.durationDays || !trial.perOrganizationLimit ||
      trial.paymentMethodRequired !== false || trial.postExpiryBehavior !== "SUSPEND") {
      throw new TrialEnrollmentError(503, "Trial enrollment is unavailable until trial terms are fully approved");
    }
    if (!this.bridgeEnabled || !this.policy.entitlementActivation.approved || !this.policy.entitlementActivation.decisionRef || this.policy.entitlementActivation.enabled !== true) {
      throw new TrialEnrollmentError(503, "Trial enrollment is unavailable until entitlement activation is approved");
    }
    const catalog = this.policy.trialCatalog;
    if (!this.catalogEnabled || !catalog.approved || !catalog.decisionRef || catalog.enabled !== true || catalog.planCode !== "BASIC" ||
      catalog.decoupledFromPaidPricing !== true || !catalog.decouplingDecisionRef || !catalog.code || !catalog.version || input.planCode !== "BASIC") {
      throw new TrialEnrollmentError(503, "Trial enrollment is unavailable until the approved BASIC trial catalog is enabled");
    }
    try {
      return await this.repository.enrollTrial({ ...input, catalog: {
        code: catalog.code, version: catalog.version, policyVersion: trial.policyVersion!,
        trialDecisionRef: trial.decisionRef!, entitlementDecisionRef: this.policy.entitlementActivation.decisionRef!,
        catalogDecisionRef: catalog.decisionRef, decouplingDecisionRef: catalog.decouplingDecisionRef,
        durationDays: trial.durationDays, perOrganizationLimit: trial.perOrganizationLimit,
      } });
    } catch (error) {
      if (error instanceof TrialEnrollmentError) throw error;
      throw new TrialEnrollmentError(409, "Trial could not be started. This organization or plan is not currently eligible.");
    }
  }
}

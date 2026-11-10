import { entitlementActivationPolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";

export interface EntitlementActivationInput {
  organizationId: string;
  subscriptionId: string;
  paymentTransactionId: string;
  actorUserId: string;
  expectedCurrentPlanId: string;
  idempotencyKey: string;
  reason: string;
  source: "VERIFIED_CHECKOUT" | "VERIFIED_RENEWAL" | "APPROVED_ADMIN_ACTION";
  approvalRef: string;
}

export interface EntitlementActivationRepository {
  applyVerifiedActivation(input: EntitlementActivationInput): Promise<{
    previousPlanId: string;
    newPlanId: string;
    replayed: boolean;
  }>;
}

export class EntitlementActivationBlockedError extends Error {
  constructor(readonly blockers: string[]) {
    super("Core entitlement activation is disabled or lacks approval");
    this.name = "EntitlementActivationBlockedError";
  }
}

export class EntitlementActivationBridgeService {
  constructor(
    private readonly repository: EntitlementActivationRepository,
    private readonly policy: CommercialPolicy,
    private readonly enabled: boolean,
  ) {}

  async activate(input: EntitlementActivationInput) {
    const blockers = entitlementActivationPolicyBlockers(this.policy);
    if (!this.enabled) blockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
    if (!input.approvalRef.trim() || input.approvalRef !== this.policy.entitlementActivation.decisionRef) blockers.push("activation approval reference did not match configured policy");
    if (!input.reason.trim() || input.reason.length > 300) blockers.push("activation reason is required and must be at most 300 characters");
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) blockers.push("a valid idempotency key is required");
    if (blockers.length) throw new EntitlementActivationBlockedError(blockers);
    return this.repository.applyVerifiedActivation(input);
  }
}

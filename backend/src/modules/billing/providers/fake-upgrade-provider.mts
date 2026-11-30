/** Deterministic contract fake only. Never imports or calls a real provider adapter. */
export type UpgradeCollectionApproach = "PROVIDER_MANAGED_PRORATION" | "SEPARATE_DIFFERENTIAL";

export interface FakeProviderState {
  subscriptionId: string;
  planId: string;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  nextChargeAt: number;
  remainingCount: number;
  updatesByKey: Map<string, { fromPlanId: string; toPlanId: string; providerChargeMinor: number; providerRefundMinor: number }>;
  paymentsByKey: Map<string, { id: string; amountMinor: number; captured: boolean }>;
  updateMutationCount: number;
  paymentMutationCount: number;
  /** Deterministic fault injection only; never configured from runtime input. */
  failBeforeNextUpdate?: boolean;
  loseNextUpdateResponse?: boolean;
}

export interface FakeUpgradeCommand {
  idempotencyKey: string;
  expectedSourcePlanId: string;
  destinationPlanId: string;
  proposedDifferentialMinor: number;
  providerManagedChargeMinor?: number;
  providerManagedRefundMinor?: number;
  buyerAuthorized?: boolean;
}

export class FakeUpgradeProviderContract {
  constructor(private readonly approach: UpgradeCollectionApproach, private readonly state: FakeProviderState) {}

  snapshot() {
    return {
      subscriptionId: this.state.subscriptionId,
      planId: this.state.planId,
      currentPeriodStart: this.state.currentPeriodStart,
      currentPeriodEnd: this.state.currentPeriodEnd,
      nextChargeAt: this.state.nextChargeAt,
      remainingCount: this.state.remainingCount,
    };
  }

  async execute(command: FakeUpgradeCommand) {
    if (!command.idempotencyKey.trim()) throw new Error("IDEMPOTENCY_KEY_REQUIRED");
    if (!Number.isSafeInteger(command.proposedDifferentialMinor) || command.proposedDifferentialMinor < 0) throw new Error("INVALID_DIFFERENTIAL");
    if (command.buyerAuthorized !== true) throw new Error("BUYER_UPGRADE_CONSENT_REQUIRED");
    const replay = this.state.updatesByKey.get(command.idempotencyKey);
    if (replay) {
      if (replay.toPlanId !== command.destinationPlanId || replay.fromPlanId !== command.expectedSourcePlanId) throw new Error("IDEMPOTENCY_KEY_CONFLICT");
      return { ...replay, replayed: true as const };
    }
    if (this.state.planId !== command.expectedSourcePlanId) throw new Error("PROVIDER_SOURCE_PLAN_MISMATCH");
    if (this.state.failBeforeNextUpdate) {
      this.state.failBeforeNextUpdate = false;
      throw new Error("FAKE_PROVIDER_FAILED_BEFORE_MUTATION");
    }

    let providerChargeMinor = 0;
    let providerRefundMinor = 0;
    if (this.approach === "PROVIDER_MANAGED_PRORATION") {
      if (command.proposedDifferentialMinor > 0) {
        // Provider-managed update is the sole collection mechanism in this mode.
        providerChargeMinor = command.providerManagedChargeMinor ?? command.proposedDifferentialMinor;
      }
      providerRefundMinor = command.providerManagedRefundMinor ?? 0;
    } else {
      if (command.providerManagedChargeMinor || command.providerManagedRefundMinor) throw new Error("PROVIDER_MANAGED_PRORATION_CONFLICTS_WITH_SEPARATE_COLLECTION");
      if (command.proposedDifferentialMinor > 0) {
        const priorPayment = this.state.paymentsByKey.get(command.idempotencyKey);
        if (priorPayment && (priorPayment.amountMinor !== command.proposedDifferentialMinor || !priorPayment.captured)) throw new Error("EXISTING_DIFFERENTIAL_PAYMENT_MISMATCH");
        if (!priorPayment) {
          const payment = { id: `fake_pay_${this.state.paymentMutationCount + 1}`, amountMinor: command.proposedDifferentialMinor, captured: true };
          this.state.paymentsByKey.set(command.idempotencyKey, payment);
          this.state.paymentMutationCount += 1;
        }
      }
    }

    const result = { fromPlanId: command.expectedSourcePlanId, toPlanId: command.destinationPlanId, providerChargeMinor, providerRefundMinor };
    this.state.planId = command.destinationPlanId;
    this.state.updateMutationCount += 1;
    this.state.updatesByKey.set(command.idempotencyKey, result);
    if (this.state.loseNextUpdateResponse) {
      this.state.loseNextUpdateResponse = false;
      throw new Error("FAKE_PROVIDER_RESPONSE_LOST_AFTER_MUTATION");
    }
    return { ...result, replayed: false as const };
  }

  /** Server-side/fake durable lookup used to resolve a lost response without resending a mutation. */
  async lookupUpdate(idempotencyKey: string) {
    const operation = this.state.updatesByKey.get(idempotencyKey);
    return operation ? { ...operation, replayed: true as const } : null;
  }

  /** An independently attempted order is forbidden when the provider update may collect. */
  async createSeparateDifferential(command: FakeUpgradeCommand) {
    if (this.approach !== "SEPARATE_DIFFERENTIAL") throw new Error("SEPARATE_DIFFERENTIAL_DISABLED_FOR_PROVIDER_MANAGED_MODE");
    if (command.buyerAuthorized !== true) throw new Error("BUYER_AUTHORIZATION_REQUIRED");
    if (this.state.updatesByKey.has(command.idempotencyKey)) throw new Error("SUBSCRIPTION_UPDATE_ALREADY_APPLIED");
    const prior = this.state.paymentsByKey.get(command.idempotencyKey);
    if (prior) return prior;
    const payment = { id: `fake_pay_${this.state.paymentMutationCount + 1}`, amountMinor: command.proposedDifferentialMinor, captured: true };
    this.state.paymentsByKey.set(command.idempotencyKey, payment);
    this.state.paymentMutationCount += 1;
    return payment;
  }

  async applySubscriptionUpdateAfterPayment(command: FakeUpgradeCommand) {
    if (this.approach !== "SEPARATE_DIFFERENTIAL") throw new Error("SEPARATE_DIFFERENTIAL_DISABLED_FOR_PROVIDER_MANAGED_MODE");
    if (command.proposedDifferentialMinor > 0) {
      const payment = this.state.paymentsByKey.get(command.idempotencyKey);
      if (!payment?.captured || payment.amountMinor !== command.proposedDifferentialMinor || command.buyerAuthorized !== true) {
        throw new Error("CAPTURED_AUTHORIZED_DIFFERENTIAL_REQUIRED");
      }
    }
    return this.execute({ ...command, providerManagedChargeMinor: 0, providerManagedRefundMinor: 0 });
  }
}

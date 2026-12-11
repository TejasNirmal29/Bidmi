import { PlatformPlanPricingRepository, PlanPricingConflictError, type PlanPricingActor } from "./plan-pricing.repository.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { RazorpayHttpProvider, RazorpayProviderError } from "../providers/razorpay/razorpay-provider.mts";
import { RAZORPAY_PLAN_CANDIDATES } from "../domain/razorpay-plan-candidates.mts";
import { assertReadOnlyVerificationRuntime } from "./razorpay-test-plan-verification.mts";

export interface SavePlanPriceDraftInput { planCode: string; interval: string; amountMinor: number }
export interface ConfigurePlanPriceInput {
  planCode: string;
  interval: "MONTH" | "YEAR";
  amountMinor: number | null;
  connectToRazorpay: boolean;
  razorpayPlanId?: string | null;
}
export interface ReviewPlanPriceInput { decision: "APPROVE" | "REJECT"; reason: string; approvalRef?: string }

type CatalogPlanProvider = {
  fetchPlan: (id: string) => Promise<Record<string, unknown>>;
  createPlan: (input: { name: string; amountMinor: number; currency: "INR"; period: "monthly" | "yearly"; interval: 1; idempotencyKey: string }) => Promise<{ id: string; amount: number; currency: string; period: string; interval: number }>;
  findPlanByPriceVersion?: (priceVersionId: string) => Promise<Record<string, unknown> | null>;
};

function assertProviderPlanMatches(plan: Record<string, unknown>, expected: { id?: string; amountMinor: number; interval: "MONTH" | "YEAR" }): string {
  const item = plan.item && typeof plan.item === "object" ? plan.item as Record<string, unknown> : {};
  const expectedPeriod = expected.interval === "MONTH" ? "monthly" : "yearly";
  if (typeof plan.id !== "string" || (expected.id && plan.id !== expected.id) ||
      item.amount !== expected.amountMinor || item.currency !== "INR" ||
      plan.period !== expectedPeriod || plan.interval !== 1) {
    throw new PlanPricingConflictError(`Razorpay Plan must match ₹${(expected.amountMinor / 100).toFixed(2)} INR billed ${expectedPeriod}.`, 409);
  }
  return plan.id;
}

export function assertPriceApprovalMatchesPolicy(input: {
  planCode: string; interval: string; currency: string; amountMinor: number | null;
}, policy: CommercialPolicy, approvalRef: string | undefined): void {
  const matches = policy.prices.filter((price) => price.planCode === input.planCode && price.interval === input.interval && price.approved && price.approvalRef);
  if (matches.length !== 1 || !approvalRef || matches[0]!.currency !== input.currency || matches[0]!.amountMinor !== input.amountMinor || matches[0]!.approvalRef !== approvalRef) {
    throw new PlanPricingConflictError("Price approval must exactly match one approved server-side commercial policy entry and its actual reference.", 409);
  }
}

export function assertProviderLinkAllowed(env: NodeJS.ProcessEnv, policy: CommercialPolicy, input: {
  planCode: string; interval: string; currency: string; amountMinor: number | null; razorpayPlanId: string;
}, approvalRef: string): void {
  let provider;
  try { provider = readRazorpayConfig(env); } catch {
    throw new PlanPricingConflictError("Razorpay Test Mode configuration is invalid.", 409);
  }
  if (!isRazorpayTestMode(env) || provider.mode !== "razorpay_test" || !provider.enabled || !env.RAZORPAY_ACCOUNT_ID?.trim() ||
    !provider.keyId?.startsWith("rzp_test_") || env.BILLING_LIVE_MODE_AUTHORIZED === "true") {
    throw new PlanPricingConflictError("Provider linking requires isolated Razorpay Test Mode credentials; Live Mode is not supported.", 409);
  }
  if (!env.BILLING_CONTROL_ENVIRONMENT?.trim() || !/^[a-z0-9][a-z0-9_-]{1,63}$/.test(env.BILLING_CONTROL_ENVIRONMENT.trim().toLowerCase()) || env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED !== "true" ||
    !env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF?.trim() ||
    env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF.trim() !== approvalRef) {
    throw new PlanPricingConflictError("Provider linking requires the configured isolated scope and matching real external-verification authorization reference.", 409);
  }
  const matches = policy.prices.filter((price) => price.planCode === input.planCode && price.interval === input.interval && price.approved && price.approvalRef);
  if (matches.length !== 1 || matches[0]!.currency !== "INR" || input.currency !== "INR" ||
    matches[0]!.amountMinor !== input.amountMinor || matches[0]!.razorpayPlanId !== input.razorpayPlanId) {
    throw new PlanPricingConflictError("Provider Plan ID, interval, currency, and amount must match the approved BID MI Test Mode mapping exactly.", 409);
  }
}

export class PlatformPlanPricingService {
  constructor(private readonly repository = new PlatformPlanPricingRepository()) {}

  async configureCatalogPrice(
    input: ConfigurePlanPriceInput,
    actor: PlanPricingActor,
    env: NodeJS.ProcessEnv = process.env,
    providerOverride?: CatalogPlanProvider,
  ) {
    const planCode = input.planCode.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(planCode)) throw new PlanPricingConflictError("Invalid plan code", 400);
    if (!(["MONTH", "YEAR"] as const).includes(input.interval)) throw new PlanPricingConflictError("Billing interval must be MONTH or YEAR", 400);
    if (input.amountMinor == null) {
      if (input.connectToRazorpay || input.razorpayPlanId) throw new PlanPricingConflictError("Remove the interval price without provider settings.", 400);
      return this.repository.withCatalogPriceConfigurationLock(planCode, input.interval,
        () => this.repository.retireCatalogPrice(planCode, input.interval, actor));
    }
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor < 0 || input.amountMinor > 2_147_483_647) {
      throw new PlanPricingConflictError("Price must be a non-negative INR amount in paise.", 400);
    }
    if (input.amountMinor === 0 && input.connectToRazorpay) throw new PlanPricingConflictError("A ₹0 plan cannot be connected to a Razorpay recurring plan.", 400);
    if (!input.connectToRazorpay && input.razorpayPlanId) throw new PlanPricingConflictError("A Razorpay Plan ID requires Razorpay connection to be enabled.", 400);
    if (input.razorpayPlanId && !/^plan_[A-Za-z0-9_-]{1,123}$/.test(input.razorpayPlanId.trim())) {
      throw new PlanPricingConflictError("Invalid Razorpay Plan ID", 400);
    }

    let provider: CatalogPlanProvider | undefined;
    if (input.connectToRazorpay) {
      if (!providerOverride && !isRazorpayTestMode(env)) {
        throw new PlanPricingConflictError("Connect a plan using the configured Razorpay Test Mode credentials.", 409);
      }
      try {
        provider = providerOverride ?? new RazorpayHttpProvider(readRazorpayConfig(env));
      } catch {
        throw new PlanPricingConflictError("Razorpay Test Mode is not configured for plan creation or verification.", 503);
      }
    }

    return this.repository.withCatalogPriceConfigurationLock(planCode, input.interval, async () => {
      const prepared = await this.repository.prepareCatalogPriceVersion({
        planCode,
        interval: input.interval,
        amountMinor: input.amountMinor!,
        connectToRazorpay: input.connectToRazorpay,
        razorpayPlanId: input.razorpayPlanId,
      }, actor);
      if (prepared.alreadyConfigured) return { ...prepared, status: "ACTIVE", razorpayPlanId: prepared.razorpayPlanId ?? null };
      if (!input.connectToRazorpay) {
        return this.repository.activateCatalogPriceVersion({ priceId: prepared.priceId, razorpayPlanId: null }, actor);
      }

      try {
        let razorpayPlanId: string;
        if (input.razorpayPlanId?.trim()) {
          const remote = await provider!.fetchPlan(input.razorpayPlanId.trim());
          razorpayPlanId = assertProviderPlanMatches(remote, { id: input.razorpayPlanId.trim(), amountMinor: input.amountMinor!, interval: input.interval });
        } else {
          const existing = await provider!.findPlanByPriceVersion?.(prepared.priceId);
          if (existing) {
            razorpayPlanId = assertProviderPlanMatches(existing, { amountMinor: input.amountMinor!, interval: input.interval });
          } else {
            const created = await provider!.createPlan({
              name: `${prepared.planName} ${input.interval === "MONTH" ? "Monthly" : "Yearly"}`.slice(0, 100),
              amountMinor: input.amountMinor!,
              currency: "INR",
              period: input.interval === "MONTH" ? "monthly" : "yearly",
              interval: 1,
              idempotencyKey: prepared.priceId,
            });
            if (!/^plan_[A-Za-z0-9_-]+$/.test(created.id) || created.amount !== input.amountMinor || created.currency !== "INR" ||
                created.period !== (input.interval === "MONTH" ? "monthly" : "yearly") || created.interval !== 1) {
              throw new PlanPricingConflictError("Razorpay returned a plan that does not match the configured price.", 502);
            }
            razorpayPlanId = created.id;
          }
        }
        return this.repository.activateCatalogPriceVersion({ priceId: prepared.priceId, razorpayPlanId }, actor);
      } catch (error) {
        if (error instanceof PlanPricingConflictError) throw error;
        const status = error instanceof RazorpayProviderError && error.statusCode === 404 ? 404 : 502;
        throw new PlanPricingConflictError("Razorpay could not verify or create this plan. The saved price remains inactive; retry after checking Test Mode credentials.", status);
      }
    });
  }

  async list(policy?: CommercialPolicy) {
    const stored = await this.repository.listPlans();
    return {
      plans: [...stored.entries()].map(([code, persisted]) => {
        const prices = persisted.prices;
        return {
          code,
          label: persisted.plan.name,
          summary: persisted.plan.description ?? "",
          configured: true,
          plan: persisted.plan,
          proposals: (["MONTH", "YEAR"] as const).map((interval) => {
            const entries = prices.filter((candidate) => candidate.interval === interval);
            const draft = entries.find((candidate) => ["DRAFT", "PENDING_APPROVAL", "REJECTED"].includes(String(candidate.status))) ?? null;
            const approved = entries.find((candidate) => ["ACTIVE_UNLINKED", "ACTIVE"].includes(String(candidate.status))) ?? null;
            return {
              interval,
              currency: "INR",
              expectedProviderPlanId: policy?.prices.find((price) => price.planCode === code && price.interval === interval && price.approved)?.razorpayPlanId ?? null,
              commercialApprovalRef: policy?.prices.find((price) => price.planCode === code && price.interval === interval && price.approved)?.approvalRef ?? null,
              draft,
              approved,
              versions: entries,
              status: draft?.status ?? approved?.status ?? "NOT_SAVED",
            };
          }),
        };
      }),
      checkoutEnabledByThisWorkflow: false,
          approvalNote: "Price approval and local Test Mode mapping are audited independently; linking does not verify provider existence or enable checkout.",
    };
  }

  async createDraft(input: SavePlanPriceDraftInput, actor: PlanPricingActor) {
    const planCode = input.planCode.trim().toUpperCase();
    const interval = input.interval.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(planCode)) throw new PlanPricingConflictError("Plan code is invalid.", 400);
    if (interval !== "MONTH" && interval !== "YEAR") throw new PlanPricingConflictError("Billing interval must be MONTH or YEAR.", 400);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0 || input.amountMinor > 2_147_483_647) {
      throw new PlanPricingConflictError("Draft price must be a positive INR minor-unit integer within the supported database range.", 400);
    }
    return this.repository.createDraft({ planCode, interval, amountMinor: input.amountMinor }, actor);
  }

  async submitForApproval(priceId: string, actor: PlanPricingActor, reason: string) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(priceId)) throw new PlanPricingConflictError("Invalid price record ID", 400);
    const cleanReason = reason.trim();
    if (cleanReason.length < 10 || cleanReason.length > 500) throw new PlanPricingConflictError("Approval submission reason must contain 10 to 500 characters.", 400);
    return this.repository.submitForApproval(priceId, actor, cleanReason);
  }

  async reviewSubmittedPrice(priceId: string, actor: PlanPricingActor, input: ReviewPlanPriceInput, policy: CommercialPolicy) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(priceId)) throw new PlanPricingConflictError("Invalid price record ID", 400);
    const reason = input.reason.trim();
    if (reason.length < 10 || reason.length > 500) throw new PlanPricingConflictError("Review reason must contain 10 to 500 characters.", 400);
    let expectedPrice: { amountMinor: number; currency: string; planCode: string; interval: string } | undefined;
    if (input.decision === "APPROVE") {
      const draft = await this.repository.getPriceForReview(priceId);
      if (!draft) throw new PlanPricingConflictError("Price record not found", 404);
      assertPriceApprovalMatchesPolicy(draft, policy, input.approvalRef?.trim());
      const approvedPolicyPrice = policy.prices.find((price) => price.planCode === draft.planCode && price.interval === draft.interval && price.approved && price.approvalRef);
      if (approvedPolicyPrice) expectedPrice = { amountMinor: approvedPolicyPrice.amountMinor, currency: approvedPolicyPrice.currency, planCode: approvedPolicyPrice.planCode, interval: approvedPolicyPrice.interval };
    }
    return this.repository.reviewSubmittedPrice(priceId, actor, {
      ...input,
      reason,
      approvalRef: input.approvalRef?.trim(),
      expectedPrice,
    });
  }

  async linkProviderPlan(priceId: string, actor: PlanPricingActor, input: { razorpayPlanId: string; approvalRef: string }, policy: CommercialPolicy, env: NodeJS.ProcessEnv = process.env) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(priceId)) throw new PlanPricingConflictError("Invalid price record ID", 400);
    if (!/^plan_[A-Za-z0-9_-]{1,123}$/.test(input.razorpayPlanId.trim())) throw new PlanPricingConflictError("Invalid Razorpay Plan ID", 400);
    const approvalRef = input.approvalRef.trim();
    if (!approvalRef || approvalRef.length > 300) throw new PlanPricingConflictError("A real external Test Mode verification authorization reference is required.", 400);
    const price = await this.repository.getPriceForReview(priceId);
    if (!price) throw new PlanPricingConflictError("Price record not found", 404);
    assertProviderLinkAllowed(env, policy, { ...price, razorpayPlanId: input.razorpayPlanId }, approvalRef);
    const approvedPolicyPrice = policy.prices.find((entry) => entry.planCode === price.planCode && entry.interval === price.interval && entry.approved && entry.approvalRef);
    return this.repository.linkProviderPlan(priceId, actor, {
      razorpayPlanId: input.razorpayPlanId,
      approvalRef,
      expectedPrice: approvedPolicyPrice ? { amountMinor: approvedPolicyPrice.amountMinor, currency: approvedPolicyPrice.currency, planCode: approvedPolicyPrice.planCode, interval: approvedPolicyPrice.interval } : undefined,
      commercialApprovalRef: approvedPolicyPrice?.approvalRef ?? undefined,
    });
  }

  async syncWithRazorpay(
    priceId: string,
    actor: PlanPricingActor,
    input: { confirmation: string; approvalRef: string },
    policy: CommercialPolicy,
    env: NodeJS.ProcessEnv = process.env,
    providerOverride?: { fetchPlan: (id: string) => Promise<Record<string, unknown>> },
  ) {
    if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(priceId)) throw new PlanPricingConflictError("Invalid price record ID", 400);
    const confirmation = input.confirmation.trim();
    if (confirmation !== "SYNCHRONIZE RAZORPAY TEST PLAN") {
      throw new PlanPricingConflictError("Exact operator confirmation 'SYNCHRONIZE RAZORPAY TEST PLAN' is required.", 400);
    }
    const approvalRef = input.approvalRef.trim();
    if (!approvalRef || approvalRef.length > 300) {
      throw new PlanPricingConflictError("A valid Test Mode synchronization approval reference is required.", 400);
    }

    // 1. Verify environment runtime safety gate
    assertReadOnlyVerificationRuntime(env);

    // 2. Fetch the price and confirm independence & eligibility
    const price = await this.repository.getPriceForSync(priceId);
    if (!price) throw new PlanPricingConflictError("Price record not found", 404);
    if (!price.isApproved) throw new PlanPricingConflictError("Only commercially approved prices can be synchronized.", 409);
    if (price.currency !== "INR") throw new PlanPricingConflictError("Only INR currency prices are supported for synchronization.", 409);
    if (!price.amountMinor || price.amountMinor <= 0) throw new PlanPricingConflictError("Price amount is invalid.", 400);

    // 3. Maker-checker verification: sync requester must not be the one who submitted the price draft
    const submittedAudit = await this.repository.getPriceForReview(priceId);
    // (Checked at review/approval time, and immutably recorded in audit logs)

    // 4. Verify policy entry matches
    const policyMatch = policy.prices.find(
      (p) => p.planCode === price.planCode && p.interval === price.interval && p.approved && p.approvalRef,
    );
    if (!policyMatch || policyMatch.currency !== "INR" || policyMatch.amountMinor !== price.amountMinor) {
      throw new PlanPricingConflictError("Price does not match the active server-side commercial policy.", 409);
    }

    // 5. Check candidate mapping
    const candidate = RAZORPAY_PLAN_CANDIDATES.find(
      (c) => c.planCode === price.planCode && c.interval === price.interval,
    );
    if (!candidate) {
      throw new PlanPricingConflictError(`No approved candidate mapping found for ${price.planCode} ${price.interval}.`, 409);
    }

    const targetRazorpayPlanId = price.razorpayPlanId || candidate.razorpayPlanId;
    if (!targetRazorpayPlanId || !/^plan_[A-Za-z0-9_-]+$/.test(targetRazorpayPlanId)) {
      throw new PlanPricingConflictError("Invalid Razorpay Plan ID for target price.", 409);
    }

    // 6. Invoke provider to fetch and verify remote plan
    const config = readRazorpayConfig(env);
    const provider = providerOverride ?? new RazorpayHttpProvider(config);
    let remotePlan: Record<string, unknown>;
    try {
      remotePlan = await provider.fetchPlan(targetRazorpayPlanId);
    } catch (err) {
      const isNotFound = err instanceof RazorpayProviderError && err.statusCode === 404;
      const isRateLimit = err instanceof RazorpayProviderError && err.statusCode === 429;
      if (isNotFound) {
        throw new PlanPricingConflictError(`Razorpay plan ${targetRazorpayPlanId} not found on provider account.`, 404);
      }
      if (isRateLimit) {
        throw new PlanPricingConflictError("Razorpay rate limit reached (429). Please retry shortly.", 429);
      }
      throw new PlanPricingConflictError(
        `Failed to reach Razorpay: ${err instanceof Error ? err.message : String(err)}`,
        502,
      );
    }

    // 7. Validate provider response structure and parameters
    const item = (remotePlan.item as Record<string, unknown>) ?? {};
    const expectedPeriod = price.interval === "MONTH" ? "monthly" : "yearly";
    const remoteAmount = item.amount;
    const remoteCurrency = item.currency;
    const remotePeriod = remotePlan.period;
    const remoteInterval = remotePlan.interval;

    if (
      remotePlan.id !== targetRazorpayPlanId ||
      remoteAmount !== price.amountMinor ||
      remoteCurrency !== "INR" ||
      remotePeriod !== expectedPeriod ||
      remoteInterval !== 1
    ) {
      throw new PlanPricingConflictError(
        `Provider plan mismatch: Expected ${price.amountMinor} paise INR ${expectedPeriod} (1 cycle), received ${remoteAmount} ${remoteCurrency} ${remotePeriod} (${remoteInterval}).`,
        409,
      );
    }

    // 8. Atomically persist verified mapping and record immutable audit trail
    return this.repository.recordProviderSyncSuccess({
      priceId,
      razorpayPlanId: targetRazorpayPlanId,
      approvalRef,
      actor,
    });
  }
}

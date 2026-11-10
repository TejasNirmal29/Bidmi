import { PlatformPlanPricingRepository, PlanPricingConflictError, type PlanPricingActor } from "./plan-pricing.repository.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";

export interface SavePlanPriceDraftInput { planCode: string; interval: string; amountMinor: number }
export interface ReviewPlanPriceInput { decision: "APPROVE" | "REJECT"; reason: string; approvalRef?: string }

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
            const approved = entries.find((candidate) => ["APPROVED_UNLINKED", "LINKED_UNVERIFIED"].includes(String(candidate.status))) ?? null;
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
}

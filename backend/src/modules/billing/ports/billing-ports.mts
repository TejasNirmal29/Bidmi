import type { BillingSubscriptionStatus, SubscriptionTransitionContext } from "../domain/subscription-state.mts";

/** Existing Plan/Organization entitlement system; billing never edits it implicitly. */
export interface EntitlementPort {
  getOrganizationPlan(organizationId: string): Promise<{ planId: string; planCode: string }>;
  assignPlan(organizationId: string, planId: string, actorUserId: string, approvalRef: string): Promise<void>;
}

/** Store implementation must use organization predicates, a DB transaction, CAS versioning,
 * a unique idempotency key, and append status history in the same transaction. */
export interface SubscriptionLifecycleStore {
  findTransitionReplay(organizationId: string, subscriptionId: string, idempotencyKey: string): Promise<{
    status: BillingSubscriptionStatus;
    version: number;
  } | null>;
  findForOrganization(organizationId: string, subscriptionId: string): Promise<{
    id: string;
    organizationId: string;
    status: BillingSubscriptionStatus;
    version: number;
  } | null>;
  commitTransition(input: {
    organizationId: string;
    subscriptionId: string;
    expectedStatus: BillingSubscriptionStatus;
    expectedVersion: number;
    nextStatus: BillingSubscriptionStatus;
    source: SubscriptionTransitionContext["source"];
    idempotencyKey: string;
    reason?: string;
  }): Promise<{ status: BillingSubscriptionStatus; version: number; replayed: boolean }>;
}

export interface RazorpaySubscriptionProvider {
  createSubscription(input: {
    razorpayPlanId: string;
    totalCount: number;
    idempotencyKey: string;
    startAt?: Date;
  }): Promise<{ subscriptionId: string; status: string; planId?: string; startAt?: Date | null; shortUrl?: string | null }>;
  fetchSubscription(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
  cancelSubscription(subscriptionId: string, atPeriodEnd: boolean): Promise<RazorpaySubscriptionSnapshot>;
  updateSubscription?(subscriptionId: string, input: { planId: string; scheduleChangeAt?: "now" | "cycle_end" }): Promise<RazorpaySubscriptionSnapshot>;
  cancelScheduledSubscriptionChanges?(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
  fetchScheduledSubscriptionChanges?(subscriptionId: string): Promise<Record<string, unknown>>;
}

export interface RazorpaySubscriptionSnapshot {
  subscriptionId: string;
  status: string;
  planId?: string;
  providerCustomerId?: string | null;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  paidCount?: number;
  totalCount?: number;
  chargeAt?: Date | null;
  startAt?: Date | null;
  endedAt?: Date | null;
  hasScheduledChanges?: boolean;
  changeScheduledAt?: Date | null;
  cancelAtCycleEnd?: boolean;
}

/** Tax computation stays behind a policy-approved adapter; Phase 1 has no GST calculation. */
export interface BillingTaxCalculator {
  calculate(input: {
    subtotalMinor: number;
    currency: string;
    billingSnapshot: Record<string, unknown>;
    approvedTaxPolicy: Record<string, unknown>;
  }): Promise<{ taxMinor: number; breakdown: Record<string, unknown> }>;
}

/** Invoice ownership and numbering are policy-dependent and cannot be inferred. */
export interface BillingInvoiceIssuer {
  issue(input: {
    organizationId: string;
    subscriptionId: string;
    paymentId: string;
    billingSnapshot: Record<string, unknown>;
  }): Promise<{ invoiceId: string; invoiceNumber: string }>;
}

export interface BillingWebhookProcessor {
  enqueueVerifiedEvent(input: {
    providerEventId: string;
    eventType: string;
    rawBodySha256: string;
    payload: Record<string, unknown>;
    quarantineCode?: string;
  }): Promise<"accepted" | "duplicate">;
}

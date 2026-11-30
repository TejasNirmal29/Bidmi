import { verifyCheckoutSignature } from "../providers/razorpay/signatures.mts";
import { mapRazorpaySubscriptionStatus, normalizeRazorpayPaymentStatus } from "../providers/razorpay/status-mapping.mts";
import type { RazorpayPayment } from "../providers/razorpay/razorpay-provider.mts";
import type { BillingSubscriptionStatus } from "../domain/subscription-state.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { EntitlementActivationBlockedError, type EntitlementActivationInput } from "./entitlement-activation-bridge.service.mts";
import { localTestSandboxPolicyBlockers } from "../domain/test-sandbox-policy.mts";

export interface CheckoutVerificationTarget {
  id: string;
  organizationId: string;
  providerSubscriptionId: string;
  currentPlanId: string;
  razorpayPlanId: string | null;
  providerCustomerId?: string | null;
  providerCreationVerified?: boolean;
  status: BillingSubscriptionStatus;
  amountMinor: number;
  currency: string;
  planCode?: string;
  interval?: "MONTH" | "YEAR";
}

export interface CheckoutVerificationRepository {
  findTarget(organizationId: string, providerSubscriptionId: string): Promise<CheckoutVerificationTarget | null>;
  applyVerified(input: {
    target: CheckoutVerificationTarget;
    actorUserId: string;
    providerStatus: BillingSubscriptionStatus;
    providerSubscription: RazorpaySubscriptionSnapshot;
    payment: RazorpayPayment;
    invoice?: { id: string; status: string; paymentId: string; amount: number; amountPaid: number; currency: string; paidAt: Date | null };
    evidenceSource?: "CHECKOUT_SIGNATURE" | "RAZORPAY_API_RECONCILIATION";
    commercialPolicy: CommercialPolicy;
    invoiceIssuanceEnabled?: boolean;
  }): Promise<{ status: BillingSubscriptionStatus; paymentStatus: "PENDING" | "SUCCEEDED" | "FAILED" | "REFUNDED"; replayed: boolean; paymentTransactionId: string }>;
}

export interface VerifiedEntitlementActivator {
  activate(input: EntitlementActivationInput): Promise<{ previousPlanId: string; newPlanId: string; replayed: boolean }>;
}

export interface CheckoutVerificationProvider {
  fetchSubscription(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot>;
  fetchPayment(paymentId: string): Promise<RazorpayPayment>;
}

export class CheckoutVerificationError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
    this.name = "CheckoutVerificationError";
  }
}

export class CheckoutVerificationService {
  constructor(
    private readonly repository: CheckoutVerificationRepository,
    private readonly provider: CheckoutVerificationProvider,
    private readonly keySecret: string,
    private readonly commercialPolicy: CommercialPolicy,
    private readonly entitlementActivator?: VerifiedEntitlementActivator,
    private readonly invoiceIssuanceEnabled = false,
    private readonly persistVerifiedEvidence = true,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async verify(input: { organizationId: string; actorUserId: string; paymentId: string; subscriptionId: string; signature: string }) {
    const target = await this.repository.findTarget(input.organizationId, input.subscriptionId);
    if (!target) throw new CheckoutVerificationError(404, "Checkout subscription was not found for this organization");
    if (!verifyCheckoutSignature({
      paymentId: input.paymentId,
      subscriptionId: input.subscriptionId,
      signature: input.signature,
      keySecret: this.keySecret,
    })) throw new CheckoutVerificationError(400, "Checkout signature verification failed");

    let providerSubscription: RazorpaySubscriptionSnapshot;
    let payment: RazorpayPayment;
    try {
      [providerSubscription, payment] = await Promise.all([
        this.provider.fetchSubscription(input.subscriptionId),
        this.provider.fetchPayment(input.paymentId),
      ]);
    } catch {
      throw new CheckoutVerificationError(503, "Provider verification is temporarily unavailable; the checkout remains pending");
    }
    if (providerSubscription.subscriptionId !== target.providerSubscriptionId || providerSubscription.subscriptionId !== input.subscriptionId) {
      throw new CheckoutVerificationError(409, "Provider subscription identity did not match the pending checkout");
    }
    if (!target.razorpayPlanId || providerSubscription.planId !== target.razorpayPlanId) {
      throw new CheckoutVerificationError(409, "Provider subscription plan did not match the approved BID MI price mapping");
    }
    // Razorpay's checkout signature authenticates the paymentId|subscriptionId
    // pair. The Fetch Payment response may omit subscription_id; accept that
    // absence only after signature validation, while rejecting any explicit
    // conflicting relationship returned by the provider.
    if (payment.id !== input.paymentId || (payment.subscription_id != null && payment.subscription_id !== input.subscriptionId)) {
      throw new CheckoutVerificationError(409, "Provider payment is not associated with the pending subscription");
    }
    if (payment.amount !== target.amountMinor || payment.currency !== target.currency) {
      throw new CheckoutVerificationError(409, "Provider payment amount or currency did not match the approved subscription price");
    }
    const normalizedPaymentStatus = normalizeRazorpayPaymentStatus(payment.status);
    if (normalizedPaymentStatus === "unknown") {
      throw new CheckoutVerificationError(409, "Provider returned an unsupported payment state");
    }
    if (normalizedPaymentStatus === "captured" && (!payment.createdAt || !Number.isFinite(payment.createdAt.getTime()))) {
      throw new CheckoutVerificationError(409, "Provider payment timestamp is unavailable; paid access remains pending");
    }
    let status = mapRazorpaySubscriptionStatus(providerSubscription.status, providerSubscription.currentPeriodEnd);
    if (providerSubscription.status.toLowerCase() === "completed" &&
      normalizedPaymentStatus === "captured" &&
      providerSubscription.currentPeriodEnd && providerSubscription.currentPeriodEnd.getTime() > this.now().getTime()) {
      const expectedCycles = target.interval ? this.commercialPolicy.subscriptionTerm.cycleCounts[target.interval] : null;
      if (expectedCycles != null && providerSubscription.paidCount === expectedCycles && providerSubscription.totalCount === expectedCycles) {
        status = "ACTIVE";
      }
    }
    if (!status) throw new CheckoutVerificationError(409, "Provider returned an unsupported subscription state");
    if (providerSubscription.currentPeriodStart && providerSubscription.currentPeriodEnd &&
      providerSubscription.currentPeriodStart.getTime() >= providerSubscription.currentPeriodEnd.getTime()) {
      throw new CheckoutVerificationError(409, "Provider returned an invalid subscription period");
    }
    if (normalizedPaymentStatus === "captured") {
      const periodStart = providerSubscription.currentPeriodStart;
      const periodEnd = providerSubscription.currentPeriodEnd;
      if (!periodStart || !periodEnd || payment.createdAt! < periodStart || payment.createdAt! > periodEnd || periodEnd <= this.now()) {
        throw new CheckoutVerificationError(409, "Captured payment is not within a current authoritative provider period");
      }
    }
    if (providerSubscription.status.toLowerCase() === "completed" && normalizedPaymentStatus !== "captured") {
      status = target.status === "ACTIVE" ? "ACTIVE" : "EXPIRED";
    }

    if (!this.persistVerifiedEvidence) {
      return {
        status: "PENDING_AUTHORIZATION" as const,
        paymentStatus: "PENDING" as const,
        replayed: false,
        entitlementActivation: { status: "PENDING_WEBHOOK" as const },
      };
    }

    try {
      const result = await this.repository.applyVerified({ target, actorUserId: input.actorUserId, providerStatus: status, providerSubscription, payment, commercialPolicy: this.commercialPolicy, invoiceIssuanceEnabled: this.invoiceIssuanceEnabled });
      const { paymentTransactionId, ...verificationResult } = result;
      if (normalizedPaymentStatus !== "captured") {
        const paymentStatus = normalizedPaymentStatus === "failed" ? "FAILED" : normalizedPaymentStatus === "refunded" ? "REFUNDED" : "PENDING";
        return { ...verificationResult, paymentStatus, entitlementActivation: { status: "NOT_ELIGIBLE" as const } };
      }
      if (result.paymentStatus !== "SUCCEEDED") {
        throw new CheckoutVerificationError(503, "Captured payment evidence is not durably confirmed yet; retry verification");
      }
      if (result.status !== "ACTIVE") return { ...verificationResult, paymentStatus: "PENDING" as const, entitlementActivation: { status: "NOT_ELIGIBLE" as const } };
      if (!this.entitlementActivator) return { ...verificationResult, paymentStatus: "PENDING" as const, entitlementActivation: { status: "NOT_CONFIGURED" as const } };
      if (!providerSubscription.currentPeriodEnd || providerSubscription.currentPeriodEnd.getTime() <= this.now().getTime()) {
        return { ...verificationResult, entitlementActivation: { status: "BLOCKED" as const, blockers: ["verified active provider billing period is unavailable"] } };
      }
      try {
        const activation = await this.entitlementActivator.activate({
          organizationId: input.organizationId,
          subscriptionId: target.id,
          paymentTransactionId,
          actorUserId: input.actorUserId,
          expectedCurrentPlanId: target.currentPlanId,
          idempotencyKey: `verified-checkout:${input.paymentId}`,
          reason: "Organization plan activation after server-verified checkout",
          source: "VERIFIED_CHECKOUT",
          approvalRef: this.commercialPolicy.entitlementActivation.decisionRef ?? "",
        });
        return { ...verificationResult, entitlementActivation: { status: "ACTIVATED" as const, replayed: activation.replayed } };
      } catch (error) {
        if (error instanceof EntitlementActivationBlockedError) {
          return { ...verificationResult, paymentStatus: "PENDING" as const, entitlementActivation: { status: "BLOCKED" as const, blockers: error.blockers } };
        }
        throw new CheckoutVerificationError(503, "Verified payment was saved but approved plan activation needs retry or reconciliation");
      }
    } catch (error) {
      if (error instanceof CheckoutVerificationError) throw error;
      if (error instanceof Error && error.message.includes("attached to another")) {
        throw new CheckoutVerificationError(409, "Provider payment is already attached to a different organization or subscription");
      }
      throw new CheckoutVerificationError(503, "Verified checkout could not be saved; retry verification or wait for provider reconciliation");
    }
  }
}

/** Operator-triggered, read-only-provider-evidence reconciliation. The caller must
 * establish the isolated TEST_SANDBOX runtime and explicit operator confirmation. */
export class RazorpayApiPaymentReconciliationService {
  constructor(
    private readonly repository: CheckoutVerificationRepository,
    private readonly provider: CheckoutVerificationProvider & {
      fetchSubscriptionInvoices(subscriptionId: string, count?: number): Promise<Array<{ id: string; subscriptionId: string; status: string; paymentId: string | null; amount: number; amountPaid: number; currency: string; paidAt: Date | null }>>;
    },
    private readonly commercialPolicy: CommercialPolicy,
    private readonly localTestSandboxEnabled = false,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async reconcile(input: { organizationId: string; actorUserId: string; subscriptionId: string; paymentId: string }) {
    if (!this.localTestSandboxEnabled || localTestSandboxPolicyBlockers(this.commercialPolicy).length > 0) {
      throw new CheckoutVerificationError(403, "Operator API reconciliation is available only under the validated isolated Test Sandbox policy");
    }
    const target = await this.repository.findTarget(input.organizationId, input.subscriptionId);
    if (!target) throw new CheckoutVerificationError(404, "Existing subscription was not found for this organization");
    const mapping = this.commercialPolicy.prices.find((price) =>
      price.approved && price.planCode === target.planCode && price.interval === target.interval &&
      price.razorpayPlanId === target.razorpayPlanId);
    if (!(target.status === "PENDING_AUTHORIZATION" || target.status === "ACTIVE" || target.status === "EXPIRED") ||
        !mapping || target.amountMinor !== mapping.amountMinor || target.currency !== mapping.currency ||
        !target.razorpayPlanId || target.providerCreationVerified !== true) {
      throw new CheckoutVerificationError(409, "Subscription is outside the approved tenant-owned reconciliation mapping");
    }

    let providerSubscription: RazorpaySubscriptionSnapshot;
    let invoices: Awaited<ReturnType<typeof this.provider.fetchSubscriptionInvoices>>;
    try {
      [providerSubscription, invoices] = await Promise.all([
        this.provider.fetchSubscription(input.subscriptionId),
        this.provider.fetchSubscriptionInvoices(input.subscriptionId, 100),
      ]);
    } catch {
      throw new CheckoutVerificationError(503, "Authenticated Razorpay evidence could not be read; no billing state was changed");
    }
    if (providerSubscription.subscriptionId !== target.providerSubscriptionId ||
        providerSubscription.planId !== target.razorpayPlanId || !["active", "completed"].includes(providerSubscription.status.toLowerCase()) ||
        (target.providerCustomerId != null && providerSubscription.providerCustomerId !== target.providerCustomerId)) {
      throw new CheckoutVerificationError(409, "Provider subscription, plan, customer, or tenant-owned creation operation did not match the local billing record");
    }
    const matchingInvoices = invoices.filter((invoice) => invoice.subscriptionId === input.subscriptionId && invoice.paymentId === input.paymentId);
    const paidInvoices = matchingInvoices.filter((invoice) => invoice.status === "paid");
    if (paidInvoices.length !== 1 || matchingInvoices.length !== 1) throw new CheckoutVerificationError(409, "Exactly one unambiguous linked provider invoice is required for this reconciliation");
    const invoice = paidInvoices[0]!;
    if (invoice.amount !== target.amountMinor || invoice.amountPaid !== target.amountMinor || invoice.currency !== target.currency || !invoice.paidAt) {
      throw new CheckoutVerificationError(409, "Linked provider invoice amount, currency, or paid timestamp does not match the approved price");
    }
    let payment: RazorpayPayment;
    try { payment = await this.provider.fetchPayment(invoice.paymentId!); }
    catch { throw new CheckoutVerificationError(503, "Linked provider payment could not be independently verified; no billing state was changed"); }
    if (payment.id !== invoice.paymentId || payment.status !== "captured" || payment.amount !== target.amountMinor || payment.currency !== target.currency ||
        (payment.subscription_id != null && payment.subscription_id !== input.subscriptionId) ||
        !payment.createdAt || !Number.isFinite(payment.createdAt.getTime()) || invoice.paidAt < payment.createdAt ||
        invoice.paidAt.getTime() - payment.createdAt.getTime() > 5 * 60_000) {
      throw new CheckoutVerificationError(409, "Captured payment did not match the linked invoice and approved tenant subscription");
    }
    const periodStart = providerSubscription.currentPeriodStart;
    const periodEnd = providerSubscription.currentPeriodEnd;
    if (!periodStart || !periodEnd || periodStart >= periodEnd || payment.createdAt < periodStart || payment.createdAt > periodEnd || periodEnd <= this.now()) {
      throw new CheckoutVerificationError(409, "Provider billing period is invalid, expired, or does not contain the captured payment");
    }
    const expectedCycles = target.interval ? this.commercialPolicy.subscriptionTerm.cycleCounts[target.interval] : null;
    const completedPaidCyclesMatch = expectedCycles != null && providerSubscription.paidCount === expectedCycles && providerSubscription.totalCount === expectedCycles;
    const status = providerSubscription.status.toLowerCase() === "completed" && periodEnd > this.now() && completedPaidCyclesMatch
      ? "ACTIVE"
      : mapRazorpaySubscriptionStatus(providerSubscription.status, providerSubscription.currentPeriodEnd);
    if (status !== "ACTIVE") throw new CheckoutVerificationError(409, "Provider subscription status is not eligible for activation");

    try {
      return await this.repository.applyVerified({
        target, actorUserId: input.actorUserId, providerStatus: status, providerSubscription, payment,
        invoice: { id: invoice.id, status: invoice.status, paymentId: invoice.paymentId!, amount: invoice.amount, amountPaid: invoice.amountPaid, currency: invoice.currency, paidAt: invoice.paidAt },
        evidenceSource: "RAZORPAY_API_RECONCILIATION", commercialPolicy: this.commercialPolicy, invoiceIssuanceEnabled: false,
      });
    } catch {
      throw new CheckoutVerificationError(503, "Verified provider evidence could not be persisted idempotently; inspect the billing ledger before retrying");
    }
  }
}

import { verifyCheckoutSignature, verifyOrderSignature } from "./signatures.mts";
import { normalizeRazorpayTimestampToUnixSeconds, type RazorpayHttpProvider, type RazorpaySubscriptionInvoice, type RazorpayPayment } from "./razorpay-provider.mts";
import { isRazorpayCheckoutKeyId, type RazorpayTestKeyContext } from "../../domain/razorpay-key-id-policy.mts";
import type { ReplacementProviderPort } from "../../services/replacement-upgrade-coordinator.service.mts";
import { RazorpayProviderError } from "./razorpay-provider.mts";

export type RazorpayMutationFailureClass = "PRE_DISPATCH_FAILURE" | "CONFIRMED_REJECTION" | "AMBIGUOUS_OUTCOME";

export class RazorpayReplacementUpgradeError extends Error {
  readonly ambiguous: boolean;
  constructor(readonly code: string, message: string, readonly outcome: RazorpayMutationFailureClass = "PRE_DISPATCH_FAILURE") {
    super(message);
    this.name = "RazorpayReplacementUpgradeError";
    this.ambiguous = outcome === "AMBIGUOUS_OUTCOME";
  }
}

type ReplacementClient = Pick<RazorpayHttpProvider,
  "fetchSubscription" | "createSubscription" | "fetchSubscriptionInvoices" | "fetchInvoice" |
  "fetchPayment" | "fetchOrder" | "fetchOrderPayments" | "createOrder" | "cancelSubscription">;

function requireProviderId(value: string, prefix: "sub" | "order" | "pay"): string {
  if (!new RegExp(`^${prefix}_[A-Za-z0-9]+$`).test(value)) throw new TypeError(`A valid Razorpay ${prefix} ID is required`);
  return value;
}

function requirePositiveMinor(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new TypeError("A positive integer amount in paise is required");
  return value;
}

/**
 * Provider-specific implementation of the accepted replacement coordinator port.
 * Mutations are disabled unless a dedicated replacement-upgrade gate is supplied.
 * The coordinator persists a provider-step intent before invoking create/cancel.
 * Order collection remains an explicit, separate operation and never proves that
 * a subscription is valid or authorized.
 */
export class RazorpayReplacementUpgradeProvider implements ReplacementProviderPort {
  constructor(
    private readonly client: ReplacementClient,
    private readonly keySecret: string,
    private readonly keyId = "",
    private readonly enabled = false,
    private readonly checkoutKeyContext: RazorpayTestKeyContext = "EXTERNAL_TEST",
  ) {}

  private requireEnabled(): void {
    if (!this.enabled) throw new RazorpayReplacementUpgradeError("REPLACEMENT_PROVIDER_DISABLED", "Razorpay replacement upgrade execution is disabled");
    if (!this.keySecret) throw new RazorpayReplacementUpgradeError("PROVIDER_SIGNATURE_SECRET_MISSING", "Razorpay signature verification secret is unavailable");
  }

  async createReplacementSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    organizationId: string;
    sourceProviderSubscriptionId: string;
    destinationPlanId: string;
    totalCount: number;
    upfrontAmountMinor?: number;
    expectedSourcePeriodEnd?: Date;
  }): Promise<{ replacementSubscriptionId: string; shortUrl: string | null }> {
    this.requireEnabled();
    if (!input.operationId.trim() || !input.organizationId.trim() || !input.idempotencyKey.trim()) throw new TypeError("Tenant, operation and idempotency binding are required");
    requireProviderId(input.sourceProviderSubscriptionId, "sub");
    if (!/^plan_[A-Za-z0-9]+$/.test(input.destinationPlanId)) throw new TypeError("A valid Razorpay destination plan ID is required");
    if (input.upfrontAmountMinor != null && (!Number.isSafeInteger(input.upfrontAmountMinor) || input.upfrontAmountMinor < 0)) {
      throw new TypeError("A non-negative integer prorated amount is required");
    }

    const source = await this.client.fetchSubscription(input.sourceProviderSubscriptionId);
    const sourceStatus = source.status.toLowerCase();
    const resolvedPeriodEnd =
      source.currentPeriodEnd ??
      source.chargeAt ??
      source.startAt ??
      (sourceStatus === "cancelled" && input.expectedSourcePeriodEnd ? input.expectedSourcePeriodEnd : null);
    const sourcePeriodEndSeconds = normalizeRazorpayTimestampToUnixSeconds(resolvedPeriodEnd);
    const allowedStatus = sourceStatus === "active" || sourceStatus === "authenticated" || sourceStatus === "cancelled";
    if (source.subscriptionId !== input.sourceProviderSubscriptionId || !allowedStatus || !resolvedPeriodEnd ||
        sourcePeriodEndSeconds === null || sourcePeriodEndSeconds <= Math.floor(Date.now() / 1000)) {
      throw new RazorpayReplacementUpgradeError("SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN", "Source subscription must be active with a future provider-confirmed period end");
    }
    if (input.expectedSourcePeriodEnd !== undefined &&
        sourcePeriodEndSeconds !== normalizeRazorpayTimestampToUnixSeconds(input.expectedSourcePeriodEnd)) {
      throw new RazorpayReplacementUpgradeError("SOURCE_PERIOD_MISMATCH", "Provider-confirmed source period end does not match the persisted upgrade quote");
    }
    try {
      const created = await this.client.createSubscription({
        razorpayPlanId: input.destinationPlanId,
        totalCount: input.totalCount,
        startAt: resolvedPeriodEnd,
        upfrontAmountMinor: input.upfrontAmountMinor,
        upfrontDescription: "BidMI prorated plan upgrade for the current billing period",
        idempotencyKey: `upgrade:${input.operationId}:${input.idempotencyKey}`,
        notes: {
          bidmi_upgrade_operation_id: input.operationId,
          bidmi_organization_ref: input.organizationId,
          bidmi_source_subscription_id: input.sourceProviderSubscriptionId,
        },
      });
      requireProviderId(created.subscriptionId, "sub");
      const createdStartAtSeconds = normalizeRazorpayTimestampToUnixSeconds(created.startAt);
      if (created.planId !== input.destinationPlanId || createdStartAtSeconds === null ||
          createdStartAtSeconds !== sourcePeriodEndSeconds) {
        throw new RazorpayReplacementUpgradeError("REPLACEMENT_SCHEDULE_MISMATCH", "Provider did not confirm the destination plan and quote-bound source period end at provider timestamp precision", "AMBIGUOUS_OUTCOME");
      }
      return { replacementSubscriptionId: created.subscriptionId, shortUrl: created.shortUrl };
    } catch (error) {
      if (error instanceof RazorpayReplacementUpgradeError) throw error;
      if (error instanceof RazorpayProviderError && error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 && !error.retryable) {
        throw new RazorpayReplacementUpgradeError("SUBSCRIPTION_CREATE_REJECTED", "Provider explicitly rejected replacement creation", "CONFIRMED_REJECTION");
      }
      throw new RazorpayReplacementUpgradeError("SUBSCRIPTION_CREATE_AMBIGUOUS", "Subscription create outcome is unknown; reconcile the durable intent before any retry", "AMBIGUOUS_OUTCOME");
    }
  }

  async verifyMandateAuthorization(input: {
    operationId: string;
    replacementSubscriptionId: string;
  }): Promise<{ authorized: boolean; paymentId: string | null }> {
    requireProviderId(input.replacementSubscriptionId, "sub");
    const snapshot = await this.client.fetchSubscription(input.replacementSubscriptionId);
    if (snapshot.subscriptionId !== input.replacementSubscriptionId) throw new RazorpayReplacementUpgradeError("SUBSCRIPTION_ID_MISMATCH", "Provider returned a different subscription identity");
    // Authenticated/active is mandate evidence only. The token or authorization
    // payment is never returned as differential collection evidence.
    return { authorized: snapshot.status === "authenticated" || snapshot.status === "active", paymentId: null };
  }

  /** Verify the one-time prorated charge attached to replacement-subscription Checkout. */
  async verifyUpfrontDifferentialPayment(input: {
    replacementSubscriptionId: string;
    callbackPaymentId: string;
    expectedDestinationPlanId: string;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ payment: NonNullable<Awaited<ReturnType<ReplacementClient["fetchPayment"]>>>; invoice: NonNullable<Awaited<ReturnType<ReplacementClient["fetchInvoice"]>>> } | null> {
    this.requireEnabled();
    requireProviderId(input.replacementSubscriptionId, "sub");
    requireProviderId(input.callbackPaymentId, "pay");
    const expectedAmount = requirePositiveMinor(input.amountMinor);
    const subscription = await this.client.fetchSubscription(input.replacementSubscriptionId);
    if (subscription.subscriptionId !== input.replacementSubscriptionId || subscription.planId !== input.expectedDestinationPlanId ||
        (subscription.status !== "authenticated" && subscription.status !== "active")) {
      throw new RazorpayReplacementUpgradeError("REPLACEMENT_SUBSCRIPTION_NOT_AUTHORIZED", "The replacement subscription does not match the selected plan or is not authorized");
    }

    const invoices = await this.client.fetchSubscriptionInvoices(input.replacementSubscriptionId);
    const expectedInvoice = (invoice: Awaited<ReturnType<ReplacementClient["fetchInvoice"]>>) =>
      invoice.id.startsWith("inv_") && invoice.subscriptionId === input.replacementSubscriptionId &&
      invoice.status === "paid" && invoice.paymentId && invoice.amountPaid === expectedAmount &&
      invoice.currency.toUpperCase() === input.currency &&
      (invoice.lineItems ?? []).some((item) => item.type === "addon" && Number.isSafeInteger(item.amount) &&
        Number.isSafeInteger(item.quantity) && item.quantity > 0 && item.amount * item.quantity === expectedAmount);

    const callback = await this.client.fetchPayment(input.callbackPaymentId).catch(() => null);
    const candidateInvoiceIds = new Set<string>();
    if (callback?.invoice_id) candidateInvoiceIds.add(callback.invoice_id);
    for (const invoice of invoices) {
      if (expectedInvoice(invoice)) candidateInvoiceIds.add(invoice.id);
    }

    for (const invoiceId of candidateInvoiceIds) {
      const invoice = await this.client.fetchInvoice(invoiceId).catch(() => null);
      if (!invoice || !invoice.paymentId || !expectedInvoice(invoice)) continue;
      const payment = invoice.paymentId === input.callbackPaymentId
        ? callback
        : await this.client.fetchPayment(invoice.paymentId).catch(() => null);
      if (!payment || payment.id !== invoice.paymentId ||
          (payment.subscription_id != null && payment.subscription_id !== input.replacementSubscriptionId) ||
          payment.invoice_id !== invoice.id || payment.status !== "captured" || payment.captured !== true ||
          payment.amount !== expectedAmount || payment.currency.toUpperCase() !== input.currency || payment.amount_refunded !== 0) continue;
      return { payment, invoice };
    }
    return null;
  }

  /** A hosted one-time payment for a persisted differential quote; create only under a journaled provider step. */
  async createDifferentialOrder(input: {
    operationId: string;
    organizationId: string;
    replacementSubscriptionId?: string | null;
    amountMinor: number;
    currency: "INR";
    quoteFingerprint: string;
    receipt: string;
  }): Promise<{ orderId: string; amountMinor: number; currency: string; checkout: { key: string; order_id: string; amount: number; currency: string } }> {
    this.requireEnabled();
    // Validate before creating an Order so an invalid/wrong-mode key cannot leave an orphan provider object.
    if (!isRazorpayCheckoutKeyId(this.keyId, this.checkoutKeyContext)) {
      throw new RazorpayReplacementUpgradeError("CHECKOUT_KEY_UNAVAILABLE", "A checkout key for the configured Test Mode execution is required");
    }
    if (input.replacementSubscriptionId) requireProviderId(input.replacementSubscriptionId, "sub");
    const amount = requirePositiveMinor(input.amountMinor);
    if (!input.operationId.trim() || !input.organizationId.trim() || !/^[a-f0-9]{64}$/i.test(input.quoteFingerprint)) throw new TypeError("Persisted operation, tenant and quote fingerprint are required");
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(input.receipt)) throw new TypeError("Receipt must be 1-40 safe characters");
    try {
      const order = await this.client.createOrder({
        amount,
        currency: input.currency,
        receipt: input.receipt,
        notes: {
          bidmi_upgrade_operation_id: input.operationId,
          bidmi_organization_ref: input.organizationId,
          bidmi_replacement_subscription_id: input.replacementSubscriptionId ?? "",
          bidmi_quote_fingerprint: input.quoteFingerprint,
          bidmi_collection_kind: "upgrade_differential",
        },
        idempotencyKey: `upgrade-differential:${input.operationId}:${input.quoteFingerprint}`,
      });
      requireProviderId(order.id, "order");
      if (order.amount !== amount || order.currency !== input.currency || order.status !== "created") {
        throw new RazorpayReplacementUpgradeError("ORDER_RESPONSE_MISMATCH", "Razorpay returned an order that does not match the persisted differential", "AMBIGUOUS_OUTCOME");
      }
      return {
        orderId: order.id,
        amountMinor: order.amount,
        currency: order.currency,
        checkout: { key: this.keyId, order_id: order.id, amount: order.amount, currency: order.currency },
      };
    } catch (error) {
      if (error instanceof RazorpayReplacementUpgradeError) throw error;
      if (error instanceof RazorpayProviderError && error.statusCode !== undefined && error.statusCode >= 400 && error.statusCode < 500 && !error.retryable) {
        throw new RazorpayReplacementUpgradeError("ORDER_CREATE_REJECTED", "Provider explicitly rejected differential order creation", "CONFIRMED_REJECTION");
      }
      throw new RazorpayReplacementUpgradeError("ORDER_CREATE_AMBIGUOUS", "Order create outcome is unknown; reconcile the durable intent before retry", "AMBIGUOUS_OUTCOME");
    }
  }

  /** Verify callback HMAC, then independently fetch order and payment before attribution. */
  async verifyDifferentialPayment(input: {
    operationId: string;
    organizationId: string;
    persistedOrderId: string;
    replacementSubscriptionId?: string | null;
    expectedDestinationPlanId: string;
    quoteFingerprint: string;
    paymentId: string;
    signature?: string;
    webhookVerified?: boolean;
    amountMinor: number;
    currency: "INR";
  }): Promise<{ payment: RazorpayPayment; invoice: RazorpaySubscriptionInvoice | null }> {
    this.requireEnabled();
    requireProviderId(input.persistedOrderId, "order");
    if (input.replacementSubscriptionId) requireProviderId(input.replacementSubscriptionId, "sub");
    requireProviderId(input.paymentId, "pay");
    const expectedAmount = requirePositiveMinor(input.amountMinor);
    const validCheckout = input.signature ? verifyOrderSignature({ orderId: input.persistedOrderId, paymentId: input.paymentId, signature: input.signature, keySecret: this.keySecret }) : false;
    if (!validCheckout && input.webhookVerified !== true) {
      throw new RazorpayReplacementUpgradeError("CHECKOUT_SIGNATURE_INVALID", "Razorpay Checkout signature verification failed");
    }
    const [order, payment, orderPayments] = await Promise.all([
      this.client.fetchOrder(input.persistedOrderId),
      this.client.fetchPayment(input.paymentId),
      this.client.fetchOrderPayments(input.persistedOrderId),
    ]);
    if (order.id !== input.persistedOrderId || order.amount !== expectedAmount || order.currency !== input.currency) {
      throw new RazorpayReplacementUpgradeError("ORDER_ATTRIBUTION_MISMATCH", "Fetched Razorpay Order does not match the persisted differential quote");
    }
    if (order.notes?.bidmi_upgrade_operation_id !== input.operationId || order.notes?.bidmi_organization_ref !== input.organizationId ||
        (input.replacementSubscriptionId && order.notes?.bidmi_replacement_subscription_id !== input.replacementSubscriptionId) ||
        order.notes?.bidmi_quote_fingerprint !== input.quoteFingerprint || order.notes?.bidmi_collection_kind !== "upgrade_differential") {
      throw new RazorpayReplacementUpgradeError("ORDER_TENANT_OR_OPERATION_MISMATCH", "Razorpay Order notes do not match the persisted tenant and upgrade operation");
    }
    if (order.status !== "paid" || payment.status !== "captured" || payment.captured !== true) {
      // Authorization/Checkout completion can precede capture. Keep the
      // operation resumable so a later signed capture webhook can finish it.
      throw new RazorpayReplacementUpgradeError("PAYMENT_NOT_CAPTURED", "Differential payment has not been captured yet");
    }
    if (input.replacementSubscriptionId) {
      const replacement = await this.client.fetchSubscription(input.replacementSubscriptionId);
      if (replacement.subscriptionId !== input.replacementSubscriptionId || replacement.planId !== input.expectedDestinationPlanId ||
          (replacement.status !== "authenticated" && replacement.status !== "active")) {
        throw new RazorpayReplacementUpgradeError("REPLACEMENT_SUBSCRIPTION_NOT_AUTHORIZED", "A captured differential Order does not authorize or validate the replacement subscription");
      }
    }
    if (payment.id !== input.paymentId || payment.order_id !== input.persistedOrderId ||
        payment.amount !== expectedAmount || payment.currency !== input.currency || payment.amount_refunded !== 0) {
      throw new RazorpayReplacementUpgradeError("PAYMENT_ATTRIBUTION_MISMATCH", "Fetched payment is not a fully captured, unrefunded payment for this exact order amount and currency");
    }
    if (!orderPayments.some((item) => item.id === payment.id && item.orderId === input.persistedOrderId && item.captured && item.status === "captured" && item.amount === expectedAmount && item.currency === input.currency)) {
      throw new RazorpayReplacementUpgradeError("ORDER_PAYMENT_LINK_MISSING", "The exact captured payment is not linked from the persisted Razorpay Order");
    }
    return { payment, invoice: payment.invoice_id ? await this.client.fetchInvoice(payment.invoice_id) : null };
  }

  /** Read-only invoice guard against an unexpected full recurring collection before differential checkout. */
  async assertNoUnexpectedReplacementCollection(replacementSubscriptionId: string, destinationPriceMinor: number): Promise<boolean> {
    this.requireEnabled();
    requireProviderId(replacementSubscriptionId, "sub");
    if (!Number.isSafeInteger(destinationPriceMinor) || destinationPriceMinor <= 0) throw new TypeError("Destination price must be positive integer paise");
    const invoices = await this.client.fetchSubscriptionInvoices(replacementSubscriptionId);
    return !invoices.some((invoice) => invoice.status === "paid" && invoice.amountPaid >= destinationPriceMinor);
  }

  verifySubscriptionCheckout(input: { paymentId: string; subscriptionId: string; signature: string }): boolean {
    this.requireEnabled();
    requireProviderId(input.paymentId, "pay");
    requireProviderId(input.subscriptionId, "sub");
    return verifyCheckoutSignature({ ...input, keySecret: this.keySecret });
  }

  async cancelOldSubscription(input: {
    operationId: string;
    idempotencyKey: string;
    oldSubscriptionId: string;
  }): Promise<{ cancelled: boolean }> {
    this.requireEnabled();
    requireProviderId(input.oldSubscriptionId, "sub");
    const current = await this.client.fetchSubscription(input.oldSubscriptionId);
    if (current.subscriptionId !== input.oldSubscriptionId) throw new RazorpayReplacementUpgradeError("SOURCE_SUBSCRIPTION_ID_MISMATCH", "Provider returned a different source subscription identity");
    if (current.status === "cancelled" || current.status === "completed" || current.cancelAtCycleEnd === true) return { cancelled: true };
    if (current.status !== "active" && current.status !== "authenticated") return { cancelled: false };
    try {
      // Terminate the superseded source mandate immediately so Razorpay cannot
      // double-charge on renewal and GET readback deterministically confirms
      // status="cancelled" (real Razorpay omits cancel_at_cycle_end on GET).
      const canceled = await this.client.cancelSubscription(input.oldSubscriptionId, false);
      return { cancelled: canceled.subscriptionId === input.oldSubscriptionId &&
        (canceled.status === "cancelled" || canceled.status === "completed") };
    } catch {
      throw new RazorpayReplacementUpgradeError("SOURCE_CANCELLATION_AMBIGUOUS", "Source cancellation outcome is unknown; reconcile by fetching this subscription before retry", "AMBIGUOUS_OUTCOME");
    }
  }

  /** Cancel only an unauthorised replacement created for a buyer upgrade. */
  async cancelUnauthorisedReplacement(input: { replacementSubscriptionId: string; paidAmountProtectionMinor: number }): Promise<{ cancelled: boolean; status: string }> {
    this.requireEnabled();
    requireProviderId(input.replacementSubscriptionId, "sub");
    if (!Number.isSafeInteger(input.paidAmountProtectionMinor) || input.paidAmountProtectionMinor <= 0) {
      throw new TypeError("A positive payment-protection amount is required before abandoning an upgrade checkout");
    }
    let snapshot;
    try {
      snapshot = await this.client.fetchSubscription(input.replacementSubscriptionId);
      if (snapshot.subscriptionId !== input.replacementSubscriptionId) {
        throw new RazorpayReplacementUpgradeError("REPLACEMENT_IDENTITY_MISMATCH", "Provider returned a different replacement subscription");
      }
      const status = snapshot.status.toLowerCase();
      if (status === "cancelled") return { cancelled: true, status };
      if (status !== "created" && status !== "authenticated") return { cancelled: false, status };
      const invoices = await this.client.fetchSubscriptionInvoices(input.replacementSubscriptionId);
      if (invoices.some((invoice) => invoice.status === "paid" && invoice.amountPaid >= input.paidAmountProtectionMinor)) {
        return { cancelled: false, status: "payment_received" };
      }
      const canceled = await this.client.cancelSubscription(input.replacementSubscriptionId, false);
      if (canceled.subscriptionId !== input.replacementSubscriptionId) {
        throw new RazorpayReplacementUpgradeError("REPLACEMENT_CANCELLATION_IDENTITY_MISMATCH", "Provider returned a different subscription after cancellation");
      }
      return { cancelled: canceled.status.toLowerCase() === "cancelled", status: canceled.status.toLowerCase() };
    } catch (error) {
      if (error instanceof RazorpayReplacementUpgradeError) throw error;
      throw new RazorpayReplacementUpgradeError("REPLACEMENT_CANCELLATION_AMBIGUOUS", "Could not confirm cancellation of the unauthorised replacement subscription", "AMBIGUOUS_OUTCOME");
    }
  }

  async reconcileSubscription(subscriptionId: string) {
    requireProviderId(subscriptionId, "sub");
    return this.client.fetchSubscription(subscriptionId);
  }

  async reconcileOrderPayment(orderId: string) {
    requireProviderId(orderId, "order");
    const [order, payments] = await Promise.all([this.client.fetchOrder(orderId), this.client.fetchOrderPayments(orderId)]);
    return { order, payments };
  }
}

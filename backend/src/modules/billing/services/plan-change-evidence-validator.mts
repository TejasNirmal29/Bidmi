import type { RazorpayPayment } from "../providers/razorpay/razorpay-provider.mts";
import type { RazorpaySubscriptionSnapshot } from "../ports/billing-ports.mts";
import { verifyCheckoutSignature, verifyOrderSignature } from "../providers/razorpay/signatures.mts";

export class PlanChangeExecutionError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.name = "PlanChangeExecutionError";
    this.statusCode = statusCode;
  }
}

export interface PlanChangeValidationInput {
  // 1. Organization identity
  organizationId: string;
  subscriptionOrganizationId: string;

  // 2. Request identity and eligible status
  requestId: string;
  requestStatus: string;

  // 3. Payment operation identity and state
  operationId: string;
  operationStatus: string;
  operationExpiresAt?: Date | string | null;
  isExpired?: boolean;
  evaluationTime?: Date | string | null;
  captureProvenAt?: Date | string | null;
  captureEvidenceSource?: string | null;

  // 4. Existing subscription ownership
  subscriptionId: string;
  subscriptionStatus: string;
  razorpaySubscriptionId: string | null;

  // 5. Approved destination plan and price
  toPlanPriceId: string;
  toPlanCode: string;
  toInterval: "MONTH" | "YEAR";
  toAmountMinor: number;
  toCurrency: string;
  toRazorpayPlanId: string | null;
  destinationPriceApproved: boolean;

  // 6. Server-owned provider order
  providerOrderId: string | null;
  providerSubscriptionId: string | null;

  // 7. Payment identity
  paymentId: string;

  // 14. Signature & mode
  signature?: string;
  keySecret?: string;
  source: "CHECKOUT_SIGNATURE" | "RECONCILIATION" | "WEBHOOK";
}

export interface PlanChangePaymentValidationOutcome {
  providerPayment: RazorpayPayment;
  timelyCaptureProven: boolean;
  captureProvenAt: Date;
  captureEvidenceSource: string;
}

export interface PlanChangeSubscriptionValidationOutcome {
  authoritativePeriodStart: Date;
  authoritativePeriodEnd: Date;
  providerSnapshot: RazorpaySubscriptionSnapshot;
}

export interface PlanChangeValidatedOutcome {
  authoritativePeriodStart: Date;
  authoritativePeriodEnd: Date;
  providerPayment: RazorpayPayment;
  providerSnapshot: RazorpaySubscriptionSnapshot;
  captureProvenAt: Date;
  captureEvidenceSource: string;
}

// Explicit allowed-state transitions (NO DENY-LISTS)
// Requests must have been reviewed and approved or in an active execution state
const ALLOWED_REQUEST_STATUSES = new Set([
  "APPROVED",
  "AWAITING_AUTHORIZATION",
  "AUTHORIZATION_PENDING",
  "PAYMENT_PENDING",
  "PAYMENT_VERIFIED",
  "PROVIDER_UPDATE_PENDING",
  "PROVIDER_CONFIRMED",
  "RECONCILIATION_REQUIRED",
]);

// Operations must be in a legitimate payment-verified or provider-update state for execution/reconciliation
const ALLOWED_OPERATION_STATUSES = new Set([
  "AUTHORIZATION_PENDING",
  "PAYMENT_VERIFIED",
  "PROVIDER_UPDATE_PENDING",
  "PROVIDER_CONFIRMED",
  "RECONCILIATION_REQUIRED",
]);

/**
 * Validates payment evidence independently from provider subscription mutation.
 * Mandatory prerequisite for every external subscription mutation on both synchronous
 * and reconciliation/recovery paths.
 */
export function validatePaymentEvidence(
  input: PlanChangeValidationInput,
  providerPayment: RazorpayPayment,
): PlanChangePaymentValidationOutcome {
  // 1. Organization identity
  if (!input.organizationId || input.organizationId !== input.subscriptionOrganizationId) {
    throw new PlanChangeExecutionError(409, "Organization identity mismatch between request and subscription");
  }

  // 2. Plan-change request identity and explicit allowed status
  if (!ALLOWED_REQUEST_STATUSES.has(input.requestStatus.toUpperCase())) {
    throw new PlanChangeExecutionError(409, `Plan-change request is in unauthorized status: ${input.requestStatus}`);
  }

  // 3. Payment operation identity and explicit allowed status
  if (!ALLOWED_OPERATION_STATUSES.has(input.operationStatus.toUpperCase())) {
    throw new PlanChangeExecutionError(409, `Payment operation is in unauthorized state: ${input.operationStatus}`);
  }

  // 4. Existing subscription ownership
  if (!input.subscriptionId) {
    throw new PlanChangeExecutionError(404, "Subscription not found");
  }
  if (input.subscriptionStatus !== "ACTIVE" && input.subscriptionStatus !== "TRIALING") {
    throw new PlanChangeExecutionError(409, `Subscription is not active (current status: ${input.subscriptionStatus})`);
  }
  if (!input.razorpaySubscriptionId || !input.razorpaySubscriptionId.startsWith("sub_")) {
    throw new PlanChangeExecutionError(409, "Subscription does not have a valid provider subscription identifier");
  }

  // 5. Approved destination plan and price
  if (!input.destinationPriceApproved) {
    throw new PlanChangeExecutionError(409, "Destination plan price is not commercially approved");
  }
  if (!input.toRazorpayPlanId || !input.toRazorpayPlanId.startsWith("plan_")) {
    throw new PlanChangeExecutionError(409, "Destination plan price lacks a valid provider plan identifier");
  }

  // 6. Server-owned provider order
  if (input.providerOrderId) {
    if (!providerPayment.order_id || providerPayment.order_id !== input.providerOrderId) {
      throw new PlanChangeExecutionError(409, "Captured payment belongs to another order or is not bound to this server-owned operation");
    }
  } else if (input.providerSubscriptionId) {
    if (!providerPayment.subscription_id || providerPayment.subscription_id !== input.providerSubscriptionId) {
      throw new PlanChangeExecutionError(409, "Captured payment belongs to another subscription or is not bound to this server-owned operation");
    }
  } else {
    throw new PlanChangeExecutionError(409, "Payment operation lacks a server-owned provider order or subscription identifier");
  }

  // 7. Exact captured payment identity
  if (!providerPayment || !providerPayment.id) {
    throw new PlanChangeExecutionError(409, "Provider payment evidence is missing or invalid");
  }
  if (providerPayment.id !== input.paymentId) {
    throw new PlanChangeExecutionError(409, `Provider payment ID ${providerPayment.id} does not match operation payment ID ${input.paymentId}`);
  }
  if (providerPayment.status !== "captured") {
    throw new PlanChangeExecutionError(409, `Payment is not in captured status (current provider status: ${providerPayment.status})`);
  }

  // 8. Payment amount and currency
  if (providerPayment.amount !== input.toAmountMinor) {
    throw new PlanChangeExecutionError(409, `Payment amount mismatch: expected ${input.toAmountMinor}, provider has ${providerPayment.amount}`);
  }
  if (providerPayment.currency.toUpperCase() !== input.toCurrency.toUpperCase()) {
    throw new PlanChangeExecutionError(409, `Payment currency mismatch: expected ${input.toCurrency}, provider has ${providerPayment.currency}`);
  }

  // 8b. Operation expiry and payment capture timing validation
  if (!input.operationExpiresAt) {
    throw new PlanChangeExecutionError(409, "Payment operation lacks a valid persisted expiry timestamp");
  }
  const opExpiresAt = new Date(input.operationExpiresAt);
  if (isNaN(opExpiresAt.getTime())) {
    throw new PlanChangeExecutionError(409, "Payment operation expiry timestamp is invalid or malformed");
  }

  // Authoritative provider payment creation timestamp
  const rawCreatedAt = providerPayment.createdAt ?? (providerPayment as any).created_at;
  if (rawCreatedAt == null) {
    throw new PlanChangeExecutionError(409, "Provider payment creation timestamp is missing; cannot establish authorization timing");
  }
  const paymentCreatedAt = new Date(typeof rawCreatedAt === "number" && rawCreatedAt < 1e11 ? rawCreatedAt * 1000 : rawCreatedAt);
  if (isNaN(paymentCreatedAt.getTime())) {
    throw new PlanChangeExecutionError(409, "Provider payment creation timestamp is invalid or malformed");
  }
  if (paymentCreatedAt > opExpiresAt) {
    throw new PlanChangeExecutionError(
      409,
      `Payment was created at ${paymentCreatedAt.toISOString()} after operation authorization expired at ${opExpiresAt.toISOString()}`
    );
  }

  // Authoritative provider payment capture timing validation
  // DO NOT use Razorpay created_at as capture time!
  // Distinguish explicit captured_at vs in-window observation vs persisted provenance
  let timelyCaptureProven = false;
  let captureProvenAt: Date;
  let captureEvidenceSource: string;

  const rawCapturedAt = providerPayment.capturedAt ?? (providerPayment as any).captured_at;
  if (rawCapturedAt != null) {
    const paymentCapturedAt = new Date(typeof rawCapturedAt === "number" && rawCapturedAt < 1e11 ? rawCapturedAt * 1000 : rawCapturedAt);
    if (isNaN(paymentCapturedAt.getTime())) {
      throw new PlanChangeExecutionError(409, "Provider payment capture timestamp is invalid or malformed");
    }
    if (paymentCapturedAt.getTime() > opExpiresAt.getTime()) {
      throw new PlanChangeExecutionError(
        409,
        `Payment was captured at ${paymentCapturedAt.toISOString()} after operation authorization expired at ${opExpiresAt.toISOString()}`
      );
    }
    timelyCaptureProven = true;
    captureProvenAt = paymentCapturedAt;
    captureEvidenceSource = "PROVIDER_CAPTURED_AT";
  } else {
    // Standard documented Razorpay Payment entity: captured_at is omitted.
    const evaluationTime = input.evaluationTime ? new Date(input.evaluationTime) : new Date();
    if (isNaN(evaluationTime.getTime())) {
      throw new PlanChangeExecutionError(409, "Database evaluation timestamp is invalid; cannot establish timely capture");
    }
    // NEVER allow a pre-fetched boolean snapshot (isExpired=false) to override the
    // physical fact that the authorization window has expired at evaluation time!
    const isOperationExpired =
      input.isExpired === true ||
      evaluationTime.getTime() >= opExpiresAt.getTime();

    if (!isOperationExpired) {
      // Database evaluation time is strictly inside the authorization window.
      // and payment status is already "captured".
      // Capture physically occurred before or at evaluationTime <= opExpiresAt. Timely capture established.
      timelyCaptureProven = true;
      captureProvenAt = evaluationTime;
      captureEvidenceSource = "IN_WINDOW_OBSERVATION";
    } else {
      // Authorization window has expired and provider does not provide capture timestamp.
      // Check for previously persisted, trustworthy capture evidence provenance recorded in-window:
      if (input.captureProvenAt) {
        const persistedCaptureProvenAt = new Date(input.captureProvenAt);
        if (!isNaN(persistedCaptureProvenAt.getTime()) && persistedCaptureProvenAt.getTime() <= opExpiresAt.getTime()) {
          timelyCaptureProven = true;
          captureProvenAt = persistedCaptureProvenAt;
          captureEvidenceSource = input.captureEvidenceSource ?? "PERSISTED_PROVENANCE";
        } else {
          throw new PlanChangeExecutionError(
            409,
            `Persisted capture evidence timestamp is invalid or after authorization expiry; cannot verify timely capture`
          );
        }
      } else {
        // Operation expired without explicit capture timestamp and without persisted in-window evidence.
        // NEVER accept workflow status (PAYMENT_VERIFIED, PROVIDER_UPDATE_PENDING, PROVIDER_CONFIRMED, RECONCILIATION_REQUIRED) alone as proof!
        // Fail closed to prevent silently accepting payments captured after authorization expiry.
        throw new PlanChangeExecutionError(
          409,
          `Payment capture timestamp is unavailable from provider and authorization window has expired; cannot verify timely capture`
        );
      }
    }
  }

  // 9. Refund/reversal status (zero-tolerance)
  if (providerPayment.refund_status != null || (providerPayment.amount_refunded != null && providerPayment.amount_refunded > 0)) {
    throw new PlanChangeExecutionError(409, "Payment has been refunded or reversed; cannot be used for plan change");
  }

  // 10. Signature verification (mandatory for checkout confirmation)
  if (input.source === "CHECKOUT_SIGNATURE") {
    if (!input.keySecret) {
      throw new PlanChangeExecutionError(503, "Payment provider credentials are missing; verification cannot proceed");
    }
    if (!input.signature || !input.signature.trim()) {
      throw new PlanChangeExecutionError(400, "Checkout signature is required for payment confirmation");
    }
    let validSig = false;
    if (input.providerOrderId) {
      validSig = verifyOrderSignature({
        orderId: input.providerOrderId,
        paymentId: input.paymentId,
        signature: input.signature,
        keySecret: input.keySecret,
      });
    } else if (input.providerSubscriptionId) {
      validSig = verifyCheckoutSignature({
        subscriptionId: input.providerSubscriptionId,
        paymentId: input.paymentId,
        signature: input.signature,
        keySecret: input.keySecret,
      });
    }
    if (!validSig) {
      throw new PlanChangeExecutionError(400, "Payment signature verification failed");
    }
  }

  return {
    providerPayment,
    timelyCaptureProven,
    captureProvenAt,
    captureEvidenceSource,
  };
}

/**
 * Validates provider subscription remote state before or after update.
 */
export function validateSubscriptionEvidence(
  input: PlanChangeValidationInput,
  providerSnapshot: RazorpaySubscriptionSnapshot,
): PlanChangeSubscriptionValidationOutcome {
  // 1. Provider subscription identity
  if (!providerSnapshot || !providerSnapshot.subscriptionId) {
    throw new PlanChangeExecutionError(502, "Provider subscription snapshot is missing or lacks subscriptionId");
  }
  if (providerSnapshot.subscriptionId !== input.razorpaySubscriptionId) {
    throw new PlanChangeExecutionError(502, `Provider snapshot subscription ID ${providerSnapshot.subscriptionId} does not match subscription ${input.razorpaySubscriptionId}`);
  }

  // 2. Expected destination provider plan
  const snapshotPlanId = (providerSnapshot as any).planId ?? providerSnapshot.planId;
  if (!snapshotPlanId || snapshotPlanId !== input.toRazorpayPlanId) {
    throw new PlanChangeExecutionError(502, `Provider snapshot plan ID ${snapshotPlanId} does not match destination plan ${input.toRazorpayPlanId}`);
  }

  // 3. Provider subscription status
  if (!providerSnapshot.status || !["active", "authenticated"].includes(providerSnapshot.status.toLowerCase())) {
    throw new PlanChangeExecutionError(502, `Provider subscription status is not active (current status: ${providerSnapshot.status})`);
  }

  // 4. Authoritative billing-period start/end (zero fallback tolerance)
  if (!providerSnapshot.currentPeriodStart || !providerSnapshot.currentPeriodEnd) {
    throw new PlanChangeExecutionError(502, "Provider snapshot lacks authoritative billing period start or end dates");
  }

  const periodStart = new Date(providerSnapshot.currentPeriodStart);
  const periodEnd = new Date(providerSnapshot.currentPeriodEnd);

  if (isNaN(periodStart.getTime()) || isNaN(periodEnd.getTime())) {
    throw new PlanChangeExecutionError(502, "Provider snapshot billing period dates are malformed");
  }
  if (periodEnd.getTime() <= periodStart.getTime()) {
    throw new PlanChangeExecutionError(502, `Provider snapshot billing period end (${periodEnd.toISOString()}) must be after period start (${periodStart.toISOString()})`);
  }

  return {
    authoritativePeriodStart: periodStart,
    authoritativePeriodEnd: periodEnd,
    providerSnapshot,
  };
}

/**
 * Reusable, fail-closed validation mechanism for payment and subscription evidence.
 * Both synchronous confirmation and background reconciliation enforce equivalent
 * authorization requirements before any local paid entitlement activation.
 */
export function validatePlanChangeEvidence(
  input: PlanChangeValidationInput,
  providerPayment: RazorpayPayment,
  providerSnapshot: RazorpaySubscriptionSnapshot,
): PlanChangeValidatedOutcome {
  const paymentOutcome = validatePaymentEvidence(input, providerPayment);
  const subscriptionOutcome = validateSubscriptionEvidence(input, providerSnapshot);

  return {
    authoritativePeriodStart: subscriptionOutcome.authoritativePeriodStart,
    authoritativePeriodEnd: subscriptionOutcome.authoritativePeriodEnd,
    providerPayment: paymentOutcome.providerPayment,
    providerSnapshot: subscriptionOutcome.providerSnapshot,
    captureProvenAt: paymentOutcome.captureProvenAt,
    captureEvidenceSource: paymentOutcome.captureEvidenceSource,
  };
}

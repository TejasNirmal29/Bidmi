import type { BillingSubscriptionStatus } from "../../domain/subscription-state.mts";

export type RazorpaySubscriptionStatus = "created" | "authenticated" | "active" | "pending" | "halted" | "cancelled" | "completed" | "unknown";

export function mapRazorpaySubscriptionStatus(status: string, currentPeriodEnd?: Date | null): BillingSubscriptionStatus | null {
  switch (status.toLowerCase()) {
    case "created": return "PENDING_AUTHORIZATION";
    case "authenticated":
    case "active": return "ACTIVE";
    case "pending":
    case "halted": return "PAST_DUE";
    case "cancelled": return "CANCELED";
    // Completion is a lifecycle signal, not proof of a captured payment.
    // Callers may retain an existing verified paid period after ledger checks.
    case "completed": return "EXPIRED";
    default: return null;
  }
}

export type RazorpayPaymentStatus = "created" | "authorized" | "captured" | "refunded" | "failed" | "unknown";

export function normalizeRazorpayPaymentStatus(status: string): RazorpayPaymentStatus {
  switch (status.toLowerCase()) {
    case "created":
    case "authorized":
    case "captured":
    case "refunded":
    case "failed": return status.toLowerCase() as RazorpayPaymentStatus;
    default: return "unknown";
  }
}

export function isRetryableProviderStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

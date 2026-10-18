export const SUBSCRIPTION_SYNC_MAX_ATTEMPTS = 12;

export type SubscriptionSyncFailurePlan = {
  status: "PENDING" | "DEAD";
  retryDelayMinutes: number | null;
};

export function subscriptionSyncFailurePlan(attempts: number): SubscriptionSyncFailurePlan {
  if (!Number.isInteger(attempts) || attempts < 1) throw new RangeError("Attempts must be a positive integer");
  if (attempts >= SUBSCRIPTION_SYNC_MAX_ATTEMPTS) return { status: "DEAD", retryDelayMinutes: null };
  return {
    status: "PENDING",
    // Back off exponentially up to one day, so outages/missing records do not
    // create a hot retry loop while still recovering automatically.
    retryDelayMinutes: Math.min(24 * 60, 2 ** attempts),
  };
}

export function appendSubscriptionSyncFailure(previous: string | null, detail: string): string {
  const entries = [previous?.trim(), detail.trim()].filter(Boolean);
  return entries.slice(-10).join("\n").slice(-8000);
}

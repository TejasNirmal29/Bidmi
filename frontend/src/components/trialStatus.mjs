/**
 * Customer-visible trial state is derived from the persisted trial subscription
 * and its end timestamp. Entitlement activation remains enforced separately by
 * the API; a transient entitlement-policy response must not hide trial dates.
 */
export function activeTrialDaysRemaining(subscription, now = Date.now()) {
  if (subscription?.status !== "TRIALING" || !subscription?.trialEndsAt) return null;
  const end = Date.parse(subscription.trialEndsAt);
  if (!Number.isFinite(end) || end <= now) return null;
  return Math.max(0, Math.ceil((end - now) / 86_400_000));
}

export function isActiveTrial(subscription, now = Date.now()) {
  return activeTrialDaysRemaining(subscription, now) !== null;
}

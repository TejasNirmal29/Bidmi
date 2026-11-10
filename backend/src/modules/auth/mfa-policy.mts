import type { ActorType } from "./interface.mts";

/** Platform operators require MFA outside development; buyers/vendors follow org policy. */
export function mfaEnforcedForActor(
  actorType: ActorType,
  policy: { requireMfaBuyers: boolean; requireMfaVendors: boolean },
): boolean {
  if (actorType === "PLATFORM") {
    // Only an explicit development runtime may opt out; unset/unknown modes fail closed.
    const runtime = process.env.NODE_ENV;
    return runtime !== "development" || process.env.PLATFORM_MFA_REQUIRED === "true";
  }
  if (actorType === "BUYER") return policy.requireMfaBuyers;
  if (actorType === "VENDOR") return policy.requireMfaVendors;
  return false;
}

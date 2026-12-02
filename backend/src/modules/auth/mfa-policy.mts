import type { ActorType } from "./interface.mts";

/** Platform operators require MFA outside development; buyers/vendors follow org policy. */
export function mfaEnforcedForActor(
  actorType: ActorType,
  policy: { requireMfaBuyers: boolean; requireMfaVendors: boolean },
): boolean {
  if (actorType === "PLATFORM") {
    const raw = process.env.PLATFORM_MFA_REQUIRED?.trim().toLowerCase();
    if (raw === "false") return false;
    if (raw === "true") return true;
    return process.env.NODE_ENV !== "development";
  }
  if (actorType === "BUYER") return policy.requireMfaBuyers;
  if (actorType === "VENDOR") return policy.requireMfaVendors;
  return false;
}

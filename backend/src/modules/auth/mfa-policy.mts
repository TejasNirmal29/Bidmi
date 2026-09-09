import type { ActorType } from "./interface.mts";

/** Platform operators always require MFA; buyers/vendors follow org policy. */
export function mfaEnforcedForActor(
  actorType: ActorType,
  policy: { requireMfaBuyers: boolean; requireMfaVendors: boolean },
): boolean {
  if (actorType === "PLATFORM") return true;
  if (actorType === "BUYER") return policy.requireMfaBuyers;
  if (actorType === "VENDOR") return policy.requireMfaVendors;
  return false;
}

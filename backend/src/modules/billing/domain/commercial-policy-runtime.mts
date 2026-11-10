import {
  CommercialPolicySchema,
  PENDING_COMMERCIAL_POLICY,
  type CommercialPolicy,
} from "./commercial-policy.mts";

/** A missing configuration remains non-chargeable; malformed approval input fails closed. */
export function readCommercialPolicy(env: NodeJS.ProcessEnv = process.env): CommercialPolicy {
  const configured = env.BILLING_COMMERCIAL_POLICY_JSON?.trim();
  if (!configured) return PENDING_COMMERCIAL_POLICY;
  let value: unknown;
  try {
    value = JSON.parse(configured);
  } catch {
    throw new Error("BILLING_COMMERCIAL_POLICY_JSON must contain valid JSON");
  }
  return CommercialPolicySchema.parse(value);
}

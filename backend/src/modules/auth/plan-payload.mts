import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

export async function withPlanClaims(
  payload: Omit<JWTPayload, "sessionId" | "organizationId" | "planCode" | "features"> & {
    organizationId?: string | null;
  },
): Promise<Omit<JWTPayload, "sessionId">> {
  const ctx = await resolveOrgPlanContext(payload.organizationId ?? null);
  return {
    ...payload,
    organizationId: ctx.organizationId,
    planCode: ctx.planCode,
    features: ctx.features,
    billingEnforced: ctx.billingEnforced,
    hasBillingAccess: ctx.hasBillingAccess,
    organizationStatus: ctx.organizationStatus,
  };
}

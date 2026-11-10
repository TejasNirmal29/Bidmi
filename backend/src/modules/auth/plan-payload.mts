import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { mergeActiveOrgWhere } from "@/lib/orgGuard.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

export async function resolveOrgIdFromSlug(
  slug?: string | null,
): Promise<string | undefined> {
  if (!slug?.trim()) return undefined;
  // activeOrganizationWhere — soft-deleted orgs cannot be resolved for login
  const org = await prisma.organization.findFirst({
    where: mergeActiveOrgWhere({ slug: slug.trim().toLowerCase() }),
    select: { id: true, status: true },
  });
  if (!org) throw new AppError("Organization not found", 404);
  if (org.status === "SUSPENDED") {
    throw new AppError("Organization is suspended. Contact support.", 403);
  }
  return org.id;
}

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

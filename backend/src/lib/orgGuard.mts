import { AppError } from "@/middlewares/error.middleware.mts";
import { getRequestOrganizationId } from "@/lib/orgAls.mts";

/** Grep marker: live Organization reads must merge this (or use includeDeletedOrganization*). */
export const activeOrganizationWhere = { deletedAt: null } as const;

export function mergeActiveOrgWhere<T extends Record<string, unknown>>(
  where: T,
): T & { deletedAt: null } {
  return { ...where, ...activeOrganizationWhere };
}

export function requireOrganizationId(
  organizationId: string | null | undefined,
): string {
  if (!organizationId) {
    throw new AppError("Organization context required", 403);
  }
  return organizationId;
}

/** Cross-tenant access returns 404 to avoid enumeration. */
export function assertOrgOwnership(
  resourceOrgId: string | null | undefined,
  actorOrgId: string | null | undefined,
): void {
  if (!resourceOrgId || !actorOrgId || resourceOrgId !== actorOrgId) {
    throw new AppError("Resource not found", 404);
  }
}

export function actorOrganizationId(
  explicit?: string | null,
): string {
  return requireOrganizationId(explicit ?? getRequestOrganizationId());
}

/**
 * Soft-deleted orgs return 404 (not 403): same as never-existed so login
 * resolution does not leak that a tenant used to exist. Live SUSPENDED orgs
 * still get 403 with an explicit suspension message when authenticated by organization ID.
 */
export function assertOrganizationNotDeleted(org: {
  deletedAt?: Date | null;
}): void {
  if (org.deletedAt) {
    throw new AppError("Organization not found", 404);
  }
}

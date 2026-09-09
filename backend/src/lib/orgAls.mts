import { AsyncLocalStorage } from "node:async_hooks";
import { AppError } from "@/middlewares/error.middleware.mts";

type OrgStore = {
  organizationId: string | null;
};

const orgAls = new AsyncLocalStorage<OrgStore>();

export function runWithOrganization<T>(
  organizationId: string | null,
  fn: () => T,
): T {
  return orgAls.run({ organizationId }, fn);
}

export function getRequestOrganizationId(): string | null {
  return orgAls.getStore()?.organizationId ?? null;
}

export function withOrg<T extends Record<string, unknown>>(
  where: T,
): T & { organizationId: string } {
  const organizationId = getRequestOrganizationId();
  if (!organizationId) {
    throw new AppError("Organization context required", 403);
  }
  return { ...where, organizationId };
}

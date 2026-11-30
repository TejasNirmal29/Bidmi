import { resolveOrgPlanContext } from "@/lib/orgContext.mts";

/**
 * Resolve the reminder entitlement from the same effective plan used by
 * authenticated API requests. A stale organization.plan must never grant a
 * reminder feature that the current paid/trial subscription does not include.
 */
export async function organizationCanReceiveClosingReminders(
  organizationId: string,
): Promise<boolean> {
  try {
    const context = await resolveOrgPlanContext(organizationId);
    return context.hasBillingAccess && context.features?.reminders === true;
  } catch (error) {
    console.error(
      `[closing-reminder] entitlement resolution failed for organization ${organizationId}:`,
      error,
    );
    return false;
  }
}

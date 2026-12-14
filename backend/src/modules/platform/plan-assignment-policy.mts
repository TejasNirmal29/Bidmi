import { AppError } from "@/middlewares/error.middleware.mts";

const DEFAULT_PLATFORM_ACCESS_DAYS = 365;
const INDIA_OFFSET = "+05:30";

export function resolvePlatformAccessUntil(input: {
  price: { amountMinor: number | null; razorpayPlanId: string | null } | null;
  requestedDate?: string | null;
  now?: Date;
}): Date | null {
  // Assignment of a paid, provider-linked price is a pending subscription.
  // Approved trials must be enrolled through the separate trial lifecycle.
  if (input.price?.amountMinor && input.price.amountMinor > 0 && input.price.razorpayPlanId) {
    if (input.requestedDate) {
      throw new AppError("A paid Razorpay plan cannot receive a manual access end date. Enroll an approved trial separately.", 400);
    }
    return null;
  }
  if (input.requestedDate) {
    const requested = new Date(`${input.requestedDate}T23:59:59.999${INDIA_OFFSET}`);
    if (Number.isNaN(requested.getTime())) throw new AppError("Enter a valid platform access end date", 400);
    return requested;
  }
  return new Date((input.now ?? new Date()).getTime() + DEFAULT_PLATFORM_ACCESS_DAYS * 86_400_000);
}

export interface DirectPlanAssignmentTarget {
  isActive: boolean;
  isInternal: boolean;
  publicationStatus: string;
}

export function assertDirectPlanAssignment(
  plan: DirectPlanAssignmentTarget | null,
  blockers: { activeSubscription: boolean; pendingProviderOperation: boolean },
): asserts plan is DirectPlanAssignmentTarget {
  if (!plan || !plan.isActive || plan.isInternal || plan.publicationStatus !== "PUBLIC") {
    throw new AppError("Select a published, active organization plan", 400);
  }
  if (blockers.activeSubscription || blockers.pendingProviderOperation) {
    throw new AppError("This organization has an active or unresolved billing operation. Complete cancellation or reconciliation before changing its assigned plan.", 409);
  }
}

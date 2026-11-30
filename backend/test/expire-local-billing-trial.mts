import assert from "node:assert/strict";
import { prismaUnscoped } from "@/lib/prisma.mts";
import { expireEndedBillingTrials } from "@/jobs/billingTrialExpiry.job.mts";

const organizationId = process.argv[2];
if (process.env.NODE_ENV !== "test" || process.env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER" ||
  !process.env.BIDMI_TEST_EXPECTED_DATABASE?.startsWith("bidmi_test_") || !organizationId) {
  throw new Error("Controlled trial expiry requires the guarded disposable local billing test database");
}

try {
  const subscription = await prismaUnscoped.organizationSubscription.findFirst({
    where: { organizationId, status: "TRIALING" },
    select: { id: true },
  });
  assert.ok(subscription, "the browser trial enrollment must persist before controlled expiry");
  // Advance only this synthetic row to the controlled expiry boundary. Other
  // test fixtures in the disposable database may own independent active trials.
  const controlledNow = new Date();
  const trialEnd = new Date(controlledNow.getTime() - 1000);
  const trialStart = new Date(trialEnd.getTime() - 30 * 86_400_000);
  const changed = await prismaUnscoped.organizationSubscription.updateMany({
    where: { id: subscription.id, organizationId, status: "TRIALING" },
    data: {
      currentPeriodStart: trialStart,
      currentPeriodEnd: trialEnd,
      trialEndsAt: trialEnd,
    },
  });
  assert.equal(changed.count, 1, "only the owned synthetic trial is moved to its controlled expiry boundary");
  assert.equal(await expireEndedBillingTrials(controlledNow), 1, "the real trial expiry job expires one due trial");
  const expired = await prismaUnscoped.organizationSubscription.findFirst({
    where: { id: subscription.id, organizationId },
    select: { status: true, trialEndsAt: true },
  });
  assert.equal(expired?.status, "EXPIRED");
  process.stdout.write(`LOCAL_BILLING_TRIAL_EXPIRY ${JSON.stringify({ status: expired.status, controlledNow: controlledNow.toISOString(), trialEndsAt: expired.trialEndsAt?.toISOString() })}\n`);
} finally {
  await prismaUnscoped.$disconnect();
}

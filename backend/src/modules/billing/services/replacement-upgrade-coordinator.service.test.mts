import test from "node:test";
import assert from "node:assert/strict";
import { ReplacementUpgradeCoordinatorService } from "./replacement-upgrade-coordinator.service.mts";
import { UpgradeReconciliationWorker } from "./upgrade-reconciliation.worker.mts";
import { UpgradeExecutionDisabledError } from "./automatic-upgrade-preparation.mts";

test("ReplacementUpgradeCoordinatorService is disabled by default", async () => {
  const coordinator = new ReplacementUpgradeCoordinatorService(
    {} as any,
    {
      async createReplacementSubscription() {
        throw new Error("should not run");
      },
      async verifyMandateAuthorization() {
        throw new Error("should not run");
      },
      async cancelOldSubscription() {
        throw new Error("should not run");
      },
    },
    {
      async reserve() {
        return { reservationId: "res_1" };
      },
      async consume() {},
      async release() {},
    },
    { async activateUpgrade() {} },
    { async issueUpgradeDocument() { return { invoiceId: "inv_1" }; } },
    false,
  );

  await assert.rejects(
    () =>
      coordinator.executeFromPersistedQuote({
        organizationId: "org_1",
        actorUserId: "user_1",
        quoteId: "quote_1",
        idempotencyKey: "idem_1",
        expectedQuoteFingerprint: "fp_1",
        totalCount: 12,
      }),
    UpgradeExecutionDisabledError,
  );
});

test("UpgradeReconciliationWorker is disabled by default and returns zero counts", async () => {
  const worker = new UpgradeReconciliationWorker(
    {} as any,
    {
      async fetchSubscription() {
        throw new Error("should not run");
      },
    },
    false,
  );
  const res = await worker.runOnce();
  assert.deepEqual(res, { scanned: 0, inspected: 0, skipped: 0 });
});

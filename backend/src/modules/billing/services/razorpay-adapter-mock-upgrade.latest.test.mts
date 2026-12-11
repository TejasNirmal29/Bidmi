import test from "node:test";
import assert from "node:assert/strict";
import { RazorpayAdapterMockUpgradeService } from "./razorpay-adapter-mock-upgrade.service.mts";

test("latest buyer upgrade lookup only resumes the single prorated subscription Checkout flow", async () => {
  let statement = "";
  const pool = {
    query: async (query: string) => {
      statement = query;
      return { rows: [], rowCount: 0 };
    },
  };
  const service = new RazorpayAdapterMockUpgradeService(pool as never, {} as never, true);
  (service as any).quotes.assertDisposableDatabase = async () => undefined;

  await assert.rejects(
    service.getLatestOperation({ organizationId: "org-test", userId: "buyer-test" }),
    /NO_UPGRADE_OPERATION_FOUND/,
  );
  assert.match(statement, /q\.snapshot->>'collectionStrategy'/);
  assert.match(statement, /ONE_RAZORPAY_SUBSCRIPTION_CHECKOUT_WITH_UPFRONT_DIFFERENTIAL/);
});

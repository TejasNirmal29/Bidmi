import assert from "node:assert/strict";
import test from "node:test";
import { BillingReconciliationService } from "./billing-reconciliation.service.mts";

test("Core test-mode reconciliation scopes operation and payment scans to Core test records", async () => {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const database = {
    query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql: String(sql), values });
      return { rows: [], rowCount: 0 };
    },
  };
  const provider = {
    fetchSubscription: async () => { throw new Error("no provider reads expected for an empty ledger"); },
    fetchPayment: async () => { throw new Error("no provider reads expected for an empty ledger"); },
    findCustomer: async () => { throw new Error("no provider reads expected for an empty ledger"); },
  };
  const result = await new BillingReconciliationService(database as never, provider, "RAZORPAY_TEST", "BIDMI_CORE").runOnce(25);
  assert.equal(result.scannedCount, 0);
  const candidates = calls.find((call) => call.sql.includes("FROM billing_provider_operations"));
  assert.ok(candidates);
  assert.match(candidates.sql, /product=\$3::"BillingProduct"/);
  assert.deepEqual(candidates.values, [25, "RAZORPAY_TEST", "BIDMI_CORE"]);
  const payments = calls.find((call) => call.sql.includes("FROM payment_transactions p"));
  assert.ok(payments);
  assert.match(payments.sql, /subscription_operation\.product='BIDMI_CORE'/);
  assert.match(payments.sql, /subscription_operation\."providerMode"=\$2::"BillingProviderMode"/);
  assert.deepEqual(payments.values, [25, "RAZORPAY_TEST"]);
});

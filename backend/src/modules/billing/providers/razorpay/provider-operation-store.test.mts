import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { PostgresBillingProviderOperationStore, UnsupportedBillingProductOperationError } from "./provider-operation-store.mts";

test("new provider operations are restricted to the single BID MI Core billing product", async () => {
  let connected = false;
  const pool = {
    connect: async () => { connected = true; throw new Error("unexpected database connection"); },
  } as unknown as Pool;
  const store = new PostgresBillingProviderOperationStore(pool);

  await assert.rejects(store.reserve({
    organizationId: "synthetic-org",
    product: "IRAVYA_PROCUREMENT",
    operationType: "SUBSCRIPTION_CREATE",
    idempotencyKey: "legacy-product-must-not-create",
    providerMode: "RAZORPAY_TEST",
    requestFingerprint: "a".repeat(64),
  }), UnsupportedBillingProductOperationError);
  assert.equal(connected, false, "unsupported product is rejected before any database write");
});

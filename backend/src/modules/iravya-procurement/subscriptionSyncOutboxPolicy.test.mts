import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { appendSubscriptionSyncFailure, SUBSCRIPTION_SYNC_MAX_ATTEMPTS, subscriptionSyncFailurePlan } from "./subscriptionSyncOutboxPolicy.mts";

describe("subscription sync outbox recovery policy", () => {
  it("backs off and dead-letters after a bounded number of attempts", () => {
    assert.deepEqual(subscriptionSyncFailurePlan(1), { status: "PENDING", retryDelayMinutes: 2 });
    assert.deepEqual(subscriptionSyncFailurePlan(11), { status: "PENDING", retryDelayMinutes: 1440 });
    assert.deepEqual(subscriptionSyncFailurePlan(SUBSCRIPTION_SYNC_MAX_ATTEMPTS), { status: "DEAD", retryDelayMinutes: null });
  });

  it("rejects invalid attempt counts", () => {
    assert.throws(() => subscriptionSyncFailurePlan(0), RangeError);
    assert.throws(() => subscriptionSyncFailurePlan(1.5), RangeError);
  });

  it("retains a bounded durable history across controlled retries", () => {
    const history = appendSubscriptionSyncFailure("first failure", "manual requeue by admin");
    assert.match(history, /first failure/);
    assert.match(history, /manual requeue by admin/);
    assert.ok(appendSubscriptionSyncFailure("x".repeat(9000), "new failure").length <= 8000);
  });
});

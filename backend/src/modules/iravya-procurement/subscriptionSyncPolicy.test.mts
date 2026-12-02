import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  effectiveSubscriptionStatus,
  offerTiersForSubscription,
} from "./subscriptionSyncPolicy.mts";

describe("Iravya subscription synchronization policy", () => {
  it("preserves the subscription-to-offer-tier mapping", () => {
    assert.deepEqual(offerTiersForSubscription("TRIAL"), ["L1", "L2", "L3"]);
    assert.deepEqual(offerTiersForSubscription("UNIVERSAL"), ["L1", "L2", "L3"]);
    assert.deepEqual(offerTiersForSubscription("SILVER"), ["L1"]);
    assert.deepEqual(offerTiersForSubscription("GOLD"), ["L1", "L2"]);
    assert.deepEqual(offerTiersForSubscription("PLATINUM"), ["L1", "L2", "L3"]);
    assert.deepEqual(offerTiersForSubscription("DIAMOND"), ["L1", "L2", "L3"]);
  });

  it("uses the existing inclusive start/end boundary rules", () => {
    const now = new Date("2026-01-01T00:00:00.000Z");
    assert.equal(effectiveSubscriptionStatus({ status: "ACTIVE", startsAt: now, endsAt: now }, now), "ACTIVE");
    assert.equal(effectiveSubscriptionStatus({ status: "ACTIVE", startsAt: new Date(now.getTime() + 1), endsAt: null }, now), "EXPIRED");
    assert.equal(effectiveSubscriptionStatus({ status: "ACTIVE", startsAt: new Date(0), endsAt: new Date(now.getTime() - 1) }, now), "EXPIRED");
    assert.equal(effectiveSubscriptionStatus({ status: "SUSPENDED", startsAt: new Date(0), endsAt: null }, now), "SUSPENDED");
  });
});

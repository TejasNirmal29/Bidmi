import test from "node:test";
import assert from "node:assert/strict";
import { activeTrialDaysRemaining, isActiveTrial } from "./trialStatus.mjs";

const now = Date.parse("2026-12-13T12:00:00.000Z");

test("shows countdown for a persisted unexpired Basic trial even when the derived entitlement flag is absent", () => {
  const trial = { status: "TRIALING", trialEndsAt: "2027-01-12T12:00:00.000Z", trialActive: false };
  assert.equal(activeTrialDaysRemaining(trial, now), 30);
  assert.equal(isActiveTrial(trial, now), true);
});

test("does not show a countdown after expiry or for non-trial subscriptions", () => {
  assert.equal(activeTrialDaysRemaining({ status: "TRIALING", trialEndsAt: "2026-12-12T12:00:00.000Z" }, now), null);
  assert.equal(activeTrialDaysRemaining({ status: "ACTIVE", trialEndsAt: "2027-01-12T12:00:00.000Z" }, now), null);
  assert.equal(isActiveTrial(null, now), false);
});

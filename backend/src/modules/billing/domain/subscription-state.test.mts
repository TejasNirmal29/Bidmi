import assert from "node:assert/strict";
import test from "node:test";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "./commercial-policy.fixture.mts";
import {
  BillingApprovalRequiredError,
  InvalidSubscriptionTransitionError,
  allowedSubscriptionTransitions,
  transitionSubscription,
} from "./subscription-state.mts";

test("subscription state machine has explicit, bounded transitions", () => {
  assert.deepEqual(allowedSubscriptionTransitions("ACTIVE"), [
    "PAST_DUE", "SCHEDULED_CANCELLATION", "CANCELED", "EXPIRED",
  ]);
  assert.ok(allowedSubscriptionTransitions("PENDING_AUTHORIZATION").includes("SCHEDULED_CANCELLATION"));
  assert.deepEqual(allowedSubscriptionTransitions("CANCELED"), []);
  assert.deepEqual(allowedSubscriptionTransitions("EXPIRED"), []);
  assert.throws(
    () => transitionSubscription("CANCELED", "ACTIVE", 3, {
      source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true,
    }),
    InvalidSubscriptionTransitionError,
  );
  assert.throws(
    () => transitionSubscription("EXPIRED", "ACTIVE", 4, {
      source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true,
      commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
    }),
    InvalidSubscriptionTransitionError,
  );
});

test("activation requires verified provider authorization", () => {
  assert.throws(
    () => transitionSubscription("PENDING_AUTHORIZATION", "ACTIVE", 1, {
      source: "PROVIDER_WEBHOOK", commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
    }),
    BillingApprovalRequiredError,
  );
  assert.deepEqual(
    transitionSubscription("PENDING_AUTHORIZATION", "ACTIVE", 1, {
      source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true,
      commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
    }),
    { from: "PENDING_AUTHORIZATION", to: "ACTIVE", version: 2, changed: true },
  );
});

test("sandbox activation is a narrowly scoped exception for first activation after a verified captured payment", () => {
  const financePending = { ...APPROVED_TEST_COMMERCIAL_POLICY, tax: { ...APPROVED_TEST_COMMERCIAL_POLICY.tax, approved: false } };
  assert.deepEqual(transitionSubscription("PENDING_AUTHORIZATION", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true,
    testSandboxPaymentVerified: true, commercialPolicy: financePending,
  }), { from: "PENDING_AUTHORIZATION", to: "ACTIVE", version: 3, changed: true });
  assert.throws(() => transitionSubscription("PENDING_AUTHORIZATION", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: financePending,
  }), /Complete approved commercial policy/);
  assert.throws(() => transitionSubscription("PAST_DUE", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", renewalPaymentVerified: true, testSandboxPaymentVerified: true,
    commercialPolicy: financePending,
  }), /Finance tax and invoice policy/);
});

test("trial conversion additionally requires explicit commercial policy approval", () => {
  assert.throws(
    () => transitionSubscription("TRIALING", "ACTIVE", 1, {
      source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true,
    }),
    /Complete approved commercial policy/,
  );
  assert.equal(transitionSubscription("TRIALING", "ACTIVE", 1, {
    source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
  }).version, 2);
});

test("an elapsed trial can be durably expired by the system without granting any entitlement", () => {
  const transition = transitionSubscription("TRIALING", "EXPIRED", 3, { source: "SYSTEM_EXPIRY" });
  assert.deepEqual(transition, { from: "TRIALING", to: "EXPIRED", version: 4, changed: true });
});

test("past-due recovery requires a verified renewal payment and approved renewal policy", () => {
  assert.throws(() => transitionSubscription("PAST_DUE", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", providerAuthorizationVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
  }), BillingApprovalRequiredError);
  const financePending = {
    ...APPROVED_TEST_COMMERCIAL_POLICY,
    tax: { ...APPROVED_TEST_COMMERCIAL_POLICY.tax, approved: false },
  };
  assert.throws(() => transitionSubscription("PAST_DUE", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", renewalPaymentVerified: true, commercialPolicy: financePending,
  }), /Finance tax and invoice policy/);
  assert.deepEqual(transitionSubscription("PAST_DUE", "ACTIVE", 2, {
    source: "PROVIDER_WEBHOOK", renewalPaymentVerified: true, commercialPolicy: APPROVED_TEST_COMMERCIAL_POLICY,
  }), { from: "PAST_DUE", to: "ACTIVE", version: 3, changed: true });
});

test("replayed same-state transition does not increment the version", () => {
  assert.deepEqual(transitionSubscription("ACTIVE", "ACTIVE", 8, { source: "PROVIDER_WEBHOOK" }), {
    from: "ACTIVE", to: "ACTIVE", version: 8, changed: false,
  });
});

test("subscription versions must be positive safe integers", () => {
  assert.throws(() => transitionSubscription("ACTIVE", "PAST_DUE", 0, { source: "SYSTEM_EXPIRY" }), RangeError);
  assert.throws(() => transitionSubscription("ACTIVE", "PAST_DUE", Number.MAX_SAFE_INTEGER + 1, { source: "SYSTEM_EXPIRY" }), RangeError);
});

import assert from "node:assert/strict";
import test from "node:test";
import { RazorpayBillingWebhookSynchronizer } from "./razorpay-webhook-synchronizer.mts";
import type { DurableBillingWebhookEvent } from "./durable-webhook-processor.mts";

function capturedChargeEvent(): DurableBillingWebhookEvent {
  const createdAt = new Date("2027-01-02T00:00:00.000Z");
  return {
    id: "webhook-row-1",
    providerEventId: "evt_replacement_charge",
    eventType: "subscription.charged",
    rawBodySha256: "a".repeat(64),
    providerCreatedAt: createdAt,
    attemptCount: 1,
    leaseToken: "lease-1",
    payload: {
      event: "subscription.charged",
      payload: {
        subscription: { entity: { id: "sub_replacement", status: "active" } },
        payment: { entity: { id: "pay_replacement", subscription_id: "sub_replacement" } },
      },
    },
  };
}

function provider() {
  return {
    fetchSubscription: async (subscriptionId: string) => ({
      subscriptionId, status: "active", planId: "plan_destination",
      currentPeriodStart: new Date("2027-01-02T00:00:00.000Z"),
      currentPeriodEnd: new Date("2028-01-02T00:00:00.000Z"),
      startAt: new Date("2027-01-02T00:00:00.000Z"),
    }),
    fetchPayment: async (paymentId: string) => ({
      id: paymentId, status: "captured", amount: 56_998_860, currency: "INR",
      subscription_id: "sub_replacement", createdAt: new Date("2027-01-02T00:00:00.000Z"),
    }),
  };
}

test("webhook preparation waits for replacement safety cleanup before returning an apply decision", async () => {
  const order: string[] = [];
  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    provider() as any,
    undefined,
    false,
    false,
    () => new Date("2027-01-02T00:00:01.000Z"),
    undefined,
    undefined,
    async ({ payment }) => {
      assert.equal(payment?.id, "pay_replacement");
      order.push("source-mandate-cancelled-and-verified");
    },
  );

  const decision = await synchronizer.prepare(capturedChargeEvent());
  assert.equal(decision.kind, "apply");
  assert.deepEqual(order, ["source-mandate-cancelled-and-verified"]);
});

test("a replacement cleanup failure rejects webhook preparation so the durable inbox can retry it", async () => {
  let attempts = 0;
  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    provider() as any,
    undefined,
    false,
    false,
    () => new Date("2027-01-02T00:00:01.000Z"),
    undefined,
    undefined,
    async () => {
      attempts += 1;
      throw new Error("provider cleanup failed");
    },
  );

  await assert.rejects(synchronizer.prepare(capturedChargeEvent()), /provider cleanup failed/);
  assert.equal(attempts, 1);
});

test("a source cancellation webhook keeps local paid access through the replacement date", async () => {
  const effectiveAt = new Date("2027-02-01T00:00:00.000Z");
  const event: DurableBillingWebhookEvent = {
    ...capturedChargeEvent(),
    eventType: "subscription.cancelled",
    providerCreatedAt: new Date("2027-01-02T00:00:00.000Z"),
    payload: {
      event: "subscription.cancelled",
      payload: { subscription: { entity: { id: "sub_source", status: "cancelled" } } },
    },
  };
  const synchronizer = new RazorpayBillingWebhookSynchronizer({
    fetchSubscription: async (subscriptionId: string) => ({ subscriptionId, status: "cancelled", planId: "plan_source" }),
    fetchPayment: async () => { throw new Error("no payment expected"); },
  } as any);
  const decision = await synchronizer.prepare(event);
  assert.equal(decision.kind, "apply");
  const statements: string[] = [];
  const fakeClient = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("FROM billing_subscription_replacements")) return { rows: [{
        id: "replacement-1", organizationId: "org-1", sourceSubscriptionId: "local-sub-1",
        sourceProviderSubscriptionId: "sub_source", targetPlanPriceId: "price-target",
        targetProviderPlanId: "plan_target", effectiveAt, status: "AUTHORIZED",
        replacementProviderSubscriptionId: "sub_replacement",
      }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    },
  };
  await decision.apply!(fakeClient as any);
  const paidAccessFence = statements.find((sql) => sql.includes('UPDATE organization_subscriptions SET'));
  assert.ok(paidAccessFence);
  assert.match(paidAccessFence, /"cancelAtPeriodEnd"=true/);
  assert.doesNotMatch(paidAccessFence, /SET\s+status=/);
});

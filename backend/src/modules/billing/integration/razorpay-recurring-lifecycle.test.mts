import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { RazorpayBillingWebhookSynchronizer } from "../services/razorpay-webhook-synchronizer.mts";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "../domain/commercial-policy.fixture.mts";
import type { DurableBillingWebhookEvent } from "../services/durable-webhook-processor.mts";

function createMockDb(initial: {
  orgId: string;
  subscriptionId: string;
  providerSubscriptionId: string;
  providerPlanId: string;
  status: "ACTIVE" | "PAST_DUE" | "PENDING_AUTHORIZATION" | "SCHEDULED_CANCELLATION";
  version: number;
  amountMinor: number;
  currency: string;
  currentPeriodStart?: Date | null;
  currentPeriodEnd?: Date | null;
  providerStatusEventAt?: Date | null;
}) {
  const state = {
    ...initial,
    currentPeriodStart: initial.currentPeriodStart ?? new Date("2026-11-17T00:00:00Z"),
    currentPeriodEnd: initial.currentPeriodEnd ?? new Date("2026-12-17T00:00:00Z"),
    providerStatus: initial.status === "ACTIVE" ? "active" : initial.status.toLowerCase(),
    providerStatusEventAt: initial.providerStatusEventAt ?? new Date("2026-11-17T00:00:00Z"),
    payments: [] as Array<{
      id: string;
      providerPaymentId: string;
      status: string;
      amountMinor: number;
      currency: string;
      providerCreatedAt: Date;
    }>,
    history: [] as Array<{
      idempotencyKey: string;
      fromStatus: string;
      toStatus: string;
      source: string;
    }>,
    reconciliationJobs: [] as Array<{ paymentId: string; status: string }>,
    auditLogs: [] as Array<{ action: string; entityId: string }>,
    emails: [] as Array<{ recipient: string; template: string; idempotencyKey: string }>,
  };

  const client = {
    query: async (sql: string, params: any[] = []) => {
      const q = sql.trim();

      // 1. SELECT internal subscription FOR UPDATE
      if (q.includes("FROM organization_subscriptions s") && q.includes("FOR UPDATE OF s")) {
        return {
          rows: [
            {
              id: state.subscriptionId,
              organizationId: state.orgId,
              billingCustomerId: "cust-1",
              status: state.status,
              version: state.version,
              providerStatus: state.providerStatus,
              providerStatusEventAt: state.providerStatusEventAt,
              currentPeriodStart: state.currentPeriodStart,
              currentPeriodEnd: state.currentPeriodEnd,
              amountMinor: state.amountMinor,
              currency: state.currency,
              planPriceApproved: true,
              razorpayPlanId: state.providerPlanId,
            },
          ],
        };
      }

      // 2. Map authorized customer
      if (q.includes("FROM billing_customers") && q.includes("FOR UPDATE")) {
        return { rows: [{ id: "cust-1", razorpayCustomerId: null }] };
      }
      if (q.includes("SELECT id FROM billing_customers WHERE \"razorpayCustomerId\"=$1")) {
        return { rows: [], rowCount: 0 };
      }
      if (q.includes("UPDATE billing_customers SET \"razorpayCustomerId\"")) {
        return { rowCount: 1 };
      }

      // 3. Persist payment transaction
      if (q.includes("FROM payment_transactions WHERE \"razorpayPaymentId\"=$1")) {
        const payment = state.payments.find((p) => p.providerPaymentId === params[0]);
        return { rows: payment ? [payment] : [], rowCount: payment ? 1 : 0 };
      }
      if (q.includes("FROM payment_transactions WHERE id=$1 AND \"organizationId\"=$2")) {
        const payment = state.payments.find((p) => p.id === params[0]);
        return { rows: payment ? [payment] : [], rowCount: payment ? 1 : 0 };
      }
      if (q.includes("FROM billing_payment_contexts")) {
        return { rows: [], rowCount: 0 };
      }
      if (q.includes("INSERT INTO billing_payment_contexts")) {
        return { rows: [], rowCount: 1 };
      }
      if (q.includes("SELECT id") && q.includes("FROM organization_subscriptions WHERE id=$1 AND \"organizationId\"=$2")) {
        return { rows: [{ id: params[0] }], rowCount: 1 };
      }
      if (q.includes("FROM organizations WHERE id=$1")) {
        return { rows: [{ id: params[0], name: "Test Org", state: "Maharashtra", gstin: null, email: "org@example.com" }], rowCount: 1 };
      }
      if (q.includes("INSERT INTO payment_transactions")) {
        const newPayment = {
          id: randomUUID(),
          organizationId: params[1],
          subscriptionId: params[2],
          providerPaymentId: params[4],
          status: params[7],
          amountMinor: params[5],
          currency: params[6],
          providerCreatedAt: params[8],
        };
        state.payments.push(newPayment);
        return { rows: [{ id: newPayment.id, status: newPayment.status }], rowCount: 1 };
      }
      if (q.includes("UPDATE payment_transactions SET status=")) {
        return { rowCount: 1 };
      }

      // 4. Reconciliation job
      if (q.includes("INSERT INTO billing_invoice_reconciliation_jobs")) {
        state.reconciliationJobs.push({ paymentId: params[2], status: "PENDING" });
        return { rowCount: 1 };
      }

      // 5. Audit logs
      if (q.includes("INSERT INTO billing_audit_logs")) {
        state.auditLogs.push({ action: params[2], entityId: params[3] });
        return { rowCount: 1 };
      }

      // 6. hasVerifiedPaidAccess
      if (q.includes("FROM organization_subscriptions s") && q.includes("JOIN organizations o ON o.id=s.\"organizationId\"")) {
        return {
          rows: [
            {
              organizationStatus: "ACTIVE",
              status: state.status,
              providerSubscriptionId: state.providerSubscriptionId,
              currentPeriodStart: state.currentPeriodStart,
              currentPeriodEnd: state.currentPeriodEnd,
              trialEndsAt: null,
              createdAt: new Date("2026-11-17T00:00:00Z"),
              planCode: "BUSINESS",
              interval: "MONTH",
              amountMinor: state.amountMinor,
              currency: state.currency,
              razorpayPlanId: state.providerPlanId,
              approved: true,
              effectiveFrom: new Date("2026-01-01T00:00:00Z"),
              effectiveUntil: null,
            },
          ],
        };
      }
      if (q.includes("SELECT \"amountMinor\",currency,\"providerCreatedAt\",\"razorpayPaymentId\" AS \"providerPaymentId\" FROM payment_transactions")) {
        const succ = state.payments.filter((p) => p.status === "SUCCEEDED");
        return { rows: succ };
      }

      // 7. Lifecycle transition store
      if (q.includes("FROM subscription_history h")) {
        const replay = state.history.find((h) => h.idempotencyKey === params[2]);
        return { rows: replay ? [{ status: state.status, version: state.version }] : [], rowCount: replay ? 1 : 0 };
      }
      if (q.includes("FROM organization_subscriptions") && q.includes("WHERE \"organizationId\"=$1 AND id=$2")) {
        return {
          rows: [
            {
              id: state.subscriptionId,
              organizationId: state.orgId,
              status: state.status,
              version: state.version,
            },
          ],
          rowCount: 1,
        };
      }
      if (q.includes("UPDATE organization_subscriptions") && q.includes("SET status=$5")) {
        state.status = params[4];
        state.version += 1;
        return { rows: [{ status: state.status, version: state.version }], rowCount: 1 };
      }
      if (q.includes("INSERT INTO subscription_history")) {
        state.history.push({
          idempotencyKey: params[2],
          fromStatus: params[3],
          toStatus: params[4],
          source: params[5],
        });
        return { rowCount: 1 };
      }

      // 8. Update providerStatus / providerStatusEventAt
      if (q.includes("UPDATE organization_subscriptions") && q.includes("\"providerStatus\"=$4")) {
        state.providerStatus = params[3];
        state.providerStatusEventAt = params[1];
        return { rowCount: 1 };
      }

      // 9. Update period snapshot
      if (q.includes("UPDATE organization_subscriptions") && q.includes("\"currentPeriodStart\"")) {
        state.currentPeriodStart = params[2];
        state.currentPeriodEnd = params[3];
        return { rows: [{ status: state.status }], rowCount: 1 };
      }

      // 10. Email candidates
      if (q.includes("SELECT o.\"billingEmail\"")) {
        return { rows: [{ billingEmail: "billing@acme.example", billingCustomerEmail: null, buyerEmail: null }] };
      }
      if (q.includes("INSERT INTO email_outbox")) {
        state.emails.push({ recipient: params[2], template: params[3], idempotencyKey: params[5] });
        return { rowCount: 1 };
      }

      return { rows: [] };
    },
  };

  return { state, client };
}

function makeEvent(input: {
  eventType: string;
  eventId: string;
  providerSubscriptionId: string;
  providerPaymentId?: string;
  createdAt: Date;
  subscriptionStatus?: string;
}): DurableBillingWebhookEvent {
  return {
    id: randomUUID(),
    providerEventId: input.eventId,
    eventType: input.eventType,
    rawBodySha256: "test-body-hash",
    leaseToken: "test-lease",
    attemptCount: 1,
    providerCreatedAt: input.createdAt,
    payload: {
      event: input.eventType,
      created_at: Math.floor(input.createdAt.getTime() / 1000),
      payload: {
        subscription: {
          entity: {
            id: input.providerSubscriptionId,
            status: input.subscriptionStatus ?? "active",
          },
        },
        ...(input.providerPaymentId
          ? {
              payment: {
                entity: {
                  id: input.providerPaymentId,
                  subscription_id: input.providerSubscriptionId,
                },
              },
            }
          : {}),
      },
    },
  };
}

const mockCommercialPolicy = {
  ...APPROVED_TEST_COMMERCIAL_POLICY,
  prices: [
    {
      planCode: "BUSINESS",
      interval: "MONTH" as const,
      currency: "INR",
      amountMinor: 2_360_000,
      razorpayPlanId: "plan_business_monthly",
      approved: true,
      approvalRef: "test-approval-ref",
    },
  ],
};

test("subscription.charged (Cycle 2 Renewal) advances periods, persists payment, and enqueues RENEWAL_SUCCEEDED email", async () => {
  const providerSubscriptionId = "sub_cycle2test";
  const providerPlanId = "plan_business_monthly";
  const cycle2Start = new Date("2026-12-17T00:00:00Z");
  const cycle2End = new Date("2027-01-17T00:00:00Z");

  const fakeProvider = {
    fetchSubscription: async (id: string) => ({
      subscriptionId: id,
      status: "active",
      planId: providerPlanId,
      providerCustomerId: "cust_123",
      currentPeriodStart: cycle2Start,
      currentPeriodEnd: cycle2End,
    }),
    fetchPayment: async (id: string) => ({
      id,
      status: "captured",
      amount: 2_360_000,
      currency: "INR",
      subscription_id: providerSubscriptionId,
      createdAt: new Date("2026-12-17T00:05:00Z"),
    }),
  };

  const { state, client } = createMockDb({
    orgId: "org-c2",
    subscriptionId: "sub-row-c2",
    providerSubscriptionId,
    providerPlanId,
    status: "ACTIVE",
    version: 2,
    amountMinor: 2_360_000,
    currency: "INR",
  });

  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    fakeProvider,
    () => mockCommercialPolicy,
    true, // invoiceIssuanceEnabled
    false,
  );

  const event = makeEvent({
    eventType: "subscription.charged",
    eventId: "evt_cycle2_charged_01",
    providerSubscriptionId,
    providerPaymentId: "pay_cycle2_01",
    createdAt: new Date("2026-12-17T00:05:00Z"),
  });

  const decision = await synchronizer.prepare(event);
  assert.equal(decision.kind, "apply");
  if (decision.kind === "apply" && decision.apply) {
    await decision.apply(client as never);
  }

  // Periods advanced to cycle 2
  assert.equal(state.currentPeriodStart?.toISOString(), cycle2Start.toISOString());
  assert.equal(state.currentPeriodEnd?.toISOString(), cycle2End.toISOString());

  // Payment persisted as SUCCEEDED
  assert.equal(state.payments.length, 1);
  assert.equal(state.payments[0]?.status, "SUCCEEDED");
  assert.equal(state.payments[0]?.providerPaymentId, "pay_cycle2_01");

  // Reconciliation job enqueued
  assert.equal(state.reconciliationJobs.length, 1);

  // Email outbox queued RENEWAL_SUCCEEDED
  const renewalEmail = state.emails.find((e) => e.template === "RENEWAL_SUCCEEDED");
  assert.ok(renewalEmail, "Should enqueue RENEWAL_SUCCEEDED email");
});

test("payment.failed transitions active subscription to PAST_DUE and queues PAYMENT_FAILED email", async () => {
  const providerSubscriptionId = "sub_failtest";
  const providerPlanId = "plan_business_monthly";

  const fakeProvider = {
    fetchSubscription: async (id: string) => ({
      subscriptionId: id,
      status: "active",
      planId: providerPlanId,
      providerCustomerId: "cust_123",
      currentPeriodStart: new Date("2026-12-17T00:00:00Z"),
      currentPeriodEnd: new Date("2027-01-17T00:00:00Z"),
    }),
    fetchPayment: async (id: string) => ({
      id,
      status: "failed",
      amount: 2_360_000,
      currency: "INR",
      subscription_id: providerSubscriptionId,
      createdAt: new Date("2026-12-17T00:05:00Z"),
    }),
  };

  const { state, client } = createMockDb({
    orgId: "org-fail",
    subscriptionId: "sub-row-fail",
    providerSubscriptionId,
    providerPlanId,
    status: "ACTIVE",
    version: 3,
    amountMinor: 2_360_000,
    currency: "INR",
    currentPeriodStart: new Date("2026-10-17T00:00:00Z"),
    currentPeriodEnd: new Date("2026-11-16T00:00:00Z"),
  });

  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    fakeProvider,
    () => mockCommercialPolicy,
    false,
    false,
  );

  const event = makeEvent({
    eventType: "payment.failed",
    eventId: "evt_payment_failed_01",
    providerSubscriptionId,
    providerPaymentId: "pay_failed_01",
    createdAt: new Date("2026-12-17T00:05:00Z"),
  });

  const decision = await synchronizer.prepare(event);
  assert.equal(decision.kind, "apply");
  if (decision.kind === "apply" && decision.apply) {
    await decision.apply(client as never);
  }

  // Transitions to PAST_DUE
  assert.equal(state.status, "PAST_DUE");
  assert.equal(state.version, 4);

  // Payment recorded as FAILED
  assert.equal(state.payments[0]?.status, "FAILED");

  // Email outbox queued PAYMENT_FAILED
  const failEmail = state.emails.find((e) => e.template === "PAYMENT_FAILED");
  assert.ok(failEmail, "Should enqueue PAYMENT_FAILED email");
});

test("subscription.completed transitions subscription to EXPIRED at end of 12 finite cycles", async () => {
  const providerSubscriptionId = "sub_completedtest";
  const providerPlanId = "plan_business_monthly";

  const fakeProvider = {
    fetchSubscription: async (id: string) => ({
      subscriptionId: id,
      status: "completed",
      planId: providerPlanId,
      providerCustomerId: "cust_123",
      currentPeriodStart: new Date("2027-10-17T00:00:00Z"),
      currentPeriodEnd: new Date("2027-11-17T00:00:00Z"),
    }),
    fetchPayment: async () => {
      throw new Error("No payment for completion event");
    },
  };

  const { state, client } = createMockDb({
    orgId: "org-completed",
    subscriptionId: "sub-row-completed",
    providerSubscriptionId,
    providerPlanId,
    status: "ACTIVE",
    version: 12,
    amountMinor: 2_360_000,
    currency: "INR",
  });

  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    fakeProvider,
    () => mockCommercialPolicy,
    false,
    false,
  );

  const event = makeEvent({
    eventType: "subscription.completed",
    eventId: "evt_sub_completed_01",
    providerSubscriptionId,
    createdAt: new Date("2027-11-17T00:00:00Z"),
    subscriptionStatus: "completed",
  });

  const decision = await synchronizer.prepare(event);
  assert.equal(decision.kind, "apply");
  if (decision.kind === "apply" && decision.apply) {
    await decision.apply(client as never);
  }

  // Transitions to EXPIRED
  assert.equal(state.status, "EXPIRED");
  assert.equal(state.version, 13);

  // Enqueues SUBSCRIPTION_EXPIRED email
  const expiredEmail = state.emails.find((e) => e.template === "SUBSCRIPTION_EXPIRED");
  assert.ok(expiredEmail, "Should enqueue SUBSCRIPTION_EXPIRED email");
});

test("stale out-of-order webhook delivery is fenced and does not overwrite newer subscription state", async () => {
  const providerSubscriptionId = "sub_staletest";
  const providerPlanId = "plan_business_monthly";

  const fakeProvider = {
    fetchSubscription: async (id: string) => ({
      subscriptionId: id,
      status: "created", // older status
      planId: providerPlanId,
      providerCustomerId: "cust_123",
    }),
    fetchPayment: async () => {
      throw new Error("No payment for stale event");
    },
  };

  // State in DB is already newer (event from 2026-11-17 12:00:00Z)
  const { state, client } = createMockDb({
    orgId: "org-stale",
    subscriptionId: "sub-row-stale",
    providerSubscriptionId,
    providerPlanId,
    status: "ACTIVE",
    version: 5,
    amountMinor: 2_360_000,
    currency: "INR",
    providerStatusEventAt: new Date("2026-11-17T12:00:00Z"),
  });

  const synchronizer = new RazorpayBillingWebhookSynchronizer(
    fakeProvider,
    () => mockCommercialPolicy,
    false,
    false,
  );

  // Incoming webhook has an older timestamp (2026-11-17 08:00:00Z)
  const staleEvent = makeEvent({
    eventType: "subscription.authenticated",
    eventId: "evt_stale_old_01",
    providerSubscriptionId,
    createdAt: new Date("2026-11-17T08:00:00Z"),
    subscriptionStatus: "authenticated",
  });

  const decision = await synchronizer.prepare(staleEvent);
  assert.equal(decision.kind, "apply");
  if (decision.kind === "apply" && decision.apply) {
    await decision.apply(client as never);
  }

  // Version and status remain unchanged because the stale event was fenced!
  assert.equal(state.status, "ACTIVE");
  assert.equal(state.version, 5);
  assert.equal(state.history.length, 0);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { RazorpayHttpProvider } from "./razorpay-provider.mts";
import { RazorpayProviderError } from "./razorpay-provider.mts";
import { classifyRazorpayKeyId } from "../../domain/razorpay-key-id-policy.mts";
import { RazorpayReplacementUpgradeProvider, RazorpayReplacementUpgradeError } from "./razorpay-replacement-upgrade-provider.mts";
import { isRazorpayAdapterMockExecutionConfigured, isRazorpayReplacementUpgradeEnabled } from "./razorpay-replacement-upgrade-runtime.mts";

const periodEnd = new Date(Date.now() + 10 * 86_400_000);
const providerPeriodEnd = new Date(Math.floor(periodEnd.getTime() / 1000) * 1000);
const payment = {
  id: "pay_1", status: "captured", amount: 5000, currency: "INR", captured: true,
  order_id: "order_1", createdAt: new Date(Date.now() - 1000), capturedAt: null,
  amount_refunded: 0,
} as const;

function makeClient(overrides: Partial<RazorpayHttpProvider> = {}): RazorpayHttpProvider {
  return {
    async fetchSubscription(subscriptionId: string) {
      return {
        subscriptionId,
        status: "active",
        planId: subscriptionId === "sub_new" ? "plan_dest" : "plan_source",
        currentPeriodStart: new Date(Date.now() - 10_000),
        currentPeriodEnd: providerPeriodEnd,
      };
    },
    async createSubscription(input: { razorpayPlanId: string; startAt?: Date }) {
      return { subscriptionId: "sub_new", status: "created", planId: input.razorpayPlanId, startAt: input.startAt ?? null, shortUrl: "https://rzp.io/i/sub_new" };
    },
    async fetchSubscriptionInvoices() { return []; },
    async fetchInvoice() { throw new Error("not expected"); },
    async fetchPayment() { return payment as any; },
    async fetchOrder() { return { id: "order_1", amount: 5000, currency: "INR", status: "paid", notes: {
      bidmi_upgrade_operation_id: "op_1", bidmi_organization_ref: "org_1", bidmi_collection_kind: "upgrade_differential",
      bidmi_replacement_subscription_id: "sub_new", bidmi_quote_fingerprint: "a".repeat(64),
    } }; },
    async fetchOrderPayments() { return [{ id: "pay_1", orderId: "order_1", status: "captured", amount: 5000, currency: "INR", captured: true, amountRefunded: 0, createdAt: payment.createdAt, capturedAt: null }]; },
    async createOrder(input: { amount: number; currency: string }) { return { id: "order_1", amount: input.amount, currency: input.currency, status: "created" }; },
    async cancelSubscription(subscriptionId: string) { return { subscriptionId, status: "active", planId: "plan_source", cancelAtCycleEnd: true }; },
    ...overrides,
  } as unknown as RazorpayHttpProvider;
}

test("replacement provider is disabled by default and ignores generic Test Checkout approval", () => {
  assert.equal(isRazorpayReplacementUpgradeEnabled({
    BILLING_MODE: "test", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_TEST_APPROVED: "true", BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
  } as NodeJS.ProcessEnv), false);
  const dedicatedApproval = {
    BILLING_MODE: "test", BILLING_PROVIDER_MODE: "razorpay_test",
    BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED: "true",
    BILLING_RAZORPAY_REPLACEMENT_UPGRADE_APPROVAL_REF: "local-test-only", RAZORPAY_KEY_ID: "rzp_test_fixture",
  } as NodeJS.ProcessEnv;
  assert.equal(isRazorpayReplacementUpgradeEnabled(dedicatedApproval), true);
  assert.equal(isRazorpayReplacementUpgradeEnabled({ ...dedicatedApproval, NODE_ENV: "production" }), false);
  assert.equal(isRazorpayReplacementUpgradeEnabled({ ...dedicatedApproval, BILLING_MODE: "live", BILLING_PROVIDER_MODE: "razorpay_live" }), false);
  const provider = new RazorpayReplacementUpgradeProvider(makeClient(), "secret");
  return assert.rejects(provider.createReplacementSubscription({
    operationId: "op_1", idempotencyKey: "idem", organizationId: "org_1", sourceProviderSubscriptionId: "sub_old",
    destinationPlanId: "plan_dest", totalCount: 12,
  }), (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "REPLACEMENT_PROVIDER_DISABLED");
});

test("adapter mock execution requires the disposable local policy and rejects real execution flags or non-loopback origins", () => {
  const allowed={NODE_ENV:"test",BIDMI_TEST_TARGET_KIND:"DISPOSABLE_POSTGRES_CLUSTER",BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED:"true",
    BILLING_MODE:"mock",RAZORPAY_KEY_ID:"rzp_test_local_fixture001",RAZORPAY_KEY_SECRET:"local-secret",BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL:"http://127.0.0.1:43123/v1"} as NodeJS.ProcessEnv;
  assert.equal(isRazorpayAdapterMockExecutionConfigured(allowed),true);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,NODE_ENV:"production"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,BILLING_MODE:"test"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED:"true"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED:"true"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,BIDMI_RAZORPAY_ADAPTER_MOCK_BASE_URL:"https://api.razorpay.com/v1"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,RAZORPAY_KEY_ID:"rzp_test_external001"}),false);
  assert.equal(isRazorpayAdapterMockExecutionConfigured({...allowed,RAZORPAY_KEY_ID:"rzp_live_fixture001"}),false);
});

test("creates a future-start destination at source period end and provides hosted subscription checkout", async () => {
  let createArgs: any;
  const client = makeClient({
    async createSubscription(input: any) {
      createArgs = input;
      return { subscriptionId: "sub_new", status: "created", planId: input.razorpayPlanId, startAt: input.startAt, shortUrl: "https://rzp.io/i/sub_new" };
    },
  });
  const provider = new RazorpayReplacementUpgradeProvider(client, "secret", "rzp_test_fixture", true);
  const result = await provider.createReplacementSubscription({
    operationId: "op_1", idempotencyKey: "idem_1", organizationId: "org_1", sourceProviderSubscriptionId: "sub_old",
    destinationPlanId: "plan_dest", totalCount: 12, upfrontAmountMinor: 2750, expectedSourcePeriodEnd: periodEnd,
  });
  assert.equal(result.replacementSubscriptionId, "sub_new");
  assert.equal(result.shortUrl, "https://rzp.io/i/sub_new");
  assert.equal(createArgs.startAt.getTime(), providerPeriodEnd.getTime());
  assert.equal(createArgs.notes.bidmi_organization_ref, "org_1");
  assert.equal(createArgs.notes.bidmi_upgrade_operation_id, "op_1");
  assert.equal(createArgs.upfrontAmountMinor, 2750, "the prorated amount is attached to this same subscription Checkout");
});

test("one subscription Checkout verifies the exact captured prorated add-on invoice", async () => {
  const invoice = {
    id: "inv_upgrade", subscriptionId: "sub_new", status: "paid", paymentId: "pay_upgrade",
    amount: 2750, amountPaid: 2750, currency: "INR", paidAt: new Date(),
    lineItems: [{ type: "addon", amount: 2750, quantity: 1 }],
  };
  const checkoutPayment = {
    id: "pay_upgrade", subscription_id: "sub_new", invoice_id: "inv_upgrade", status: "captured",
    captured: true, amount: 2750, currency: "INR", amount_refunded: 0,
  };
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({
    async fetchSubscription(subscriptionId: string) {
      return { subscriptionId, status: "authenticated", planId: "plan_dest" } as any;
    },
    async fetchSubscriptionInvoices() { return [invoice] as any; },
    async fetchInvoice() { return invoice as any; },
    async fetchPayment() { return checkoutPayment as any; },
  }), "secret", "rzp_test_fixture", true);

  const verified = await provider.verifyUpfrontDifferentialPayment({
    replacementSubscriptionId: "sub_new", callbackPaymentId: "pay_upgrade", expectedDestinationPlanId: "plan_dest",
    amountMinor: 2750, currency: "INR",
  });
  assert.equal(verified?.payment.id, "pay_upgrade");
  assert.equal(verified?.invoice.id, "inv_upgrade");
});

test("one subscription Checkout accepts captured invoice payment when Razorpay omits payment.subscription_id", async () => {
  const invoice = {
    id: "inv_upgrade", subscriptionId: "sub_new", status: "paid", paymentId: "pay_upgrade",
    amount: 2750, amountPaid: 2750, currency: "INR", paidAt: new Date(),
    lineItems: [{ type: "addon", amount: 2750, quantity: 1 }],
  };
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({
    async fetchSubscription(subscriptionId: string) {
      return { subscriptionId, status: "authenticated", planId: "plan_dest" } as any;
    },
    async fetchSubscriptionInvoices() { return [invoice] as any; },
    async fetchInvoice() { return invoice as any; },
    async fetchPayment() {
      return { id: "pay_upgrade", subscription_id: undefined, invoice_id: "inv_upgrade", status: "captured",
        captured: true, amount: 2750, currency: "INR", amount_refunded: 0 } as any;
    },
  }), "secret", "rzp_test_fixture", true);

  const verified = await provider.verifyUpfrontDifferentialPayment({
    replacementSubscriptionId: "sub_new", callbackPaymentId: "pay_upgrade", expectedDestinationPlanId: "plan_dest",
    amountMinor: 2750, currency: "INR",
  });
  assert.equal(verified?.payment.id, "pay_upgrade");
  assert.equal(verified?.invoice.id, "inv_upgrade");
});

test("one subscription Checkout rejects an invoice whose add-on does not match the prorated quote", async () => {
  const invoice = {
    id: "inv_upgrade", subscriptionId: "sub_new", status: "paid", paymentId: "pay_upgrade",
    amount: 2750, amountPaid: 2750, currency: "INR", paidAt: new Date(),
    lineItems: [{ type: "addon", amount: 2751, quantity: 1 }],
  };
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({
    async fetchSubscription(subscriptionId: string) {
      return { subscriptionId, status: "authenticated", planId: "plan_dest" } as any;
    },
    async fetchSubscriptionInvoices() { return [invoice] as any; },
    async fetchInvoice() { return invoice as any; },
    async fetchPayment() {
      return { id: "pay_upgrade", subscription_id: "sub_new", invoice_id: "inv_upgrade", status: "captured",
        captured: true, amount: 2750, currency: "INR", amount_refunded: 0 } as any;
    },
  }), "secret", "rzp_test_fixture", true);

  assert.equal(await provider.verifyUpfrontDifferentialPayment({
    replacementSubscriptionId: "sub_new", callbackPaymentId: "pay_upgrade", expectedDestinationPlanId: "plan_dest",
    amountMinor: 2750, currency: "INR",
  }), null);
});

test("a source period end different from the immutable quote blocks replacement creation", async () => {
  let createCalls=0;
  const provider=new RazorpayReplacementUpgradeProvider(makeClient({async createSubscription(input:any) {
    createCalls++; return {subscriptionId:"sub_new",status:"created",planId:input.razorpayPlanId,startAt:input.startAt,shortUrl:null};
  }}),"secret","rzp_test_fixture",true);
  await assert.rejects(provider.createReplacementSubscription({operationId:"op_period",idempotencyKey:"idem",organizationId:"org_1",
    sourceProviderSubscriptionId:"sub_old",destinationPlanId:"plan_dest",totalCount:12,expectedSourcePeriodEnd:new Date(periodEnd.getTime()+1000)}),
    (error:unknown)=>error instanceof RazorpayReplacementUpgradeError&&error.code==="SOURCE_PERIOD_MISMATCH"&&error.outcome==="PRE_DISPATCH_FAILURE");
  assert.equal(createCalls,0);
});

test("provider whole-second timestamp matches persisted millisecond period end and monthly replacement starts at provider time", async () => {
  let createArgs: any;
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({ async createSubscription(input: any) {
    createArgs = input;
    // Provider timestamps have whole-second precision even if our persisted
    // period boundary carries milliseconds.
    return { subscriptionId: "sub_new", status: "created", planId: input.razorpayPlanId, startAt: providerPeriodEnd, shortUrl: null };
  }}), "secret", "rzp_test_fixture", true);
  const result = await provider.createReplacementSubscription({ operationId: "op_precision", idempotencyKey: "idem_precision",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12,
    expectedSourcePeriodEnd: periodEnd });
  assert.equal(result.replacementSubscriptionId, "sub_new");
  assert.equal(createArgs.startAt.getTime(), providerPeriodEnd.getTime());
  assert.equal(createArgs.totalCount, 12);
});

test("a provider replacement start one whole second off remains ambiguous after dispatch", async () => {
  let createCalls = 0;
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({ async createSubscription(input: any) {
    createCalls++;
    return { subscriptionId: "sub_new", status: "created", planId: input.razorpayPlanId,
      startAt: new Date(providerPeriodEnd.getTime() + 1000), shortUrl: null };
  }}), "secret", "rzp_test_fixture", true);
  await assert.rejects(provider.createReplacementSubscription({ operationId: "op_response_mismatch", idempotencyKey: "idem",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12,
    expectedSourcePeriodEnd: periodEnd }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "REPLACEMENT_SCHEDULE_MISMATCH" &&
    error.outcome === "AMBIGUOUS_OUTCOME");
  assert.equal(createCalls, 1, "the provider mutation was dispatched, so recovery must reconcile rather than redispatch");
});

test("a definite provider 4xx rejection is distinguished from pre-dispatch and ambiguous outcomes", async () => {
  let createCalls = 0;
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({ async createSubscription() {
    createCalls += 1;
    throw new RazorpayProviderError("provider rejected the request", 422, "BAD_REQUEST", false);
  }}), "secret", "rzp_test_fixture", true);
  await assert.rejects(provider.createReplacementSubscription({ operationId: "op_rejected", idempotencyKey: "idem",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12 }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "SUBSCRIPTION_CREATE_REJECTED" && error.outcome === "CONFIRMED_REJECTION");
  assert.equal(createCalls, 1);
});

test("invalid or missing provider and expected period timestamps fail closed", async () => {
  const invalidProviderDate = new RazorpayReplacementUpgradeProvider(makeClient({ async fetchSubscription(subscriptionId: string) {
    return { subscriptionId, status: "active", planId: "plan_source", currentPeriodEnd: new Date(Number.NaN) } as any;
  }}), "secret", "rzp_test_fixture", true);
  await assert.rejects(invalidProviderDate.createReplacementSubscription({ operationId: "op_invalid_provider_time", idempotencyKey: "idem",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12 }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN");

  const missingProviderDate = new RazorpayReplacementUpgradeProvider(makeClient({ async fetchSubscription(subscriptionId: string) {
    return { subscriptionId, status: "active", planId: "plan_source", currentPeriodEnd: null } as any;
  }}), "secret", "rzp_test_fixture", true);
  await assert.rejects(missingProviderDate.createReplacementSubscription({ operationId: "op_missing_provider_time", idempotencyKey: "idem",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12 }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "SOURCE_NOT_ACTIVE_OR_PERIOD_UNKNOWN");

  const invalidExpectedDate = new RazorpayReplacementUpgradeProvider(makeClient(), "secret", "rzp_test_fixture", true);
  await assert.rejects(invalidExpectedDate.createReplacementSubscription({ operationId: "op_invalid_expected_time", idempotencyKey: "idem",
    organizationId: "org_1", sourceProviderSubscriptionId: "sub_old", destinationPlanId: "plan_dest", totalCount: 12,
    expectedSourcePeriodEnd: new Date(Number.NaN) }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "SOURCE_PERIOD_MISMATCH");
});

test("Razorpay checkout key classes keep local synthetic, external Test and Live keys separate", async () => {
  assert.equal(classifyRazorpayKeyId("rzp_test_local_manual001"), "LOCAL_SYNTHETIC_TEST");
  assert.equal(classifyRazorpayKeyId("rzp_test_external001"), "EXTERNAL_TEST");
  assert.equal(classifyRazorpayKeyId("rzp_live_fixture001"), "LIVE");
  assert.equal(classifyRazorpayKeyId("rzp_test_local_manual_001"), "INVALID");

  let localOrderCalls = 0;
  const local = new RazorpayReplacementUpgradeProvider(makeClient({ async createOrder(input: any) {
    localOrderCalls++;
    return { id: "order_1", amount: input.amount, currency: input.currency, status: "created" };
  }}), "secret", "rzp_test_local_manual001", true, "LOCAL_SYNTHETIC_TEST");
  const localOrder = await local.createDifferentialOrder({ operationId: "op_1", organizationId: "org_1", amountMinor: 5000,
    currency: "INR", quoteFingerprint: "a".repeat(64), receipt: "upgrade_op_1" });
  assert.equal(localOrder.checkout.key, "rzp_test_local_manual001");
  assert.equal(localOrderCalls, 1);

  let externalOrderCalls = 0;
  const rejectSyntheticExternally = new RazorpayReplacementUpgradeProvider(makeClient({ async createOrder() {
    externalOrderCalls++;
    return { id: "order_1", amount: 5000, currency: "INR", status: "created" };
  }}), "secret", "rzp_test_local_manual001", true, "EXTERNAL_TEST");
  await assert.rejects(rejectSyntheticExternally.createDifferentialOrder({ operationId: "op_1", organizationId: "org_1", amountMinor: 5000,
    currency: "INR", quoteFingerprint: "a".repeat(64), receipt: "upgrade_op_1" }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "CHECKOUT_KEY_UNAVAILABLE" && error.outcome === "PRE_DISPATCH_FAILURE");
  assert.equal(externalOrderCalls, 0, "invalid credential must be rejected before provider Order creation");

  const rejectLive = new RazorpayReplacementUpgradeProvider(makeClient(), "secret", "rzp_live_fixture001", true, "LOCAL_SYNTHETIC_TEST");
  await assert.rejects(rejectLive.createDifferentialOrder({ operationId: "op_1", organizationId: "org_1", amountMinor: 5000,
    currency: "INR", quoteFingerprint: "a".repeat(64), receipt: "upgrade_op_1" }),
  (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "CHECKOUT_KEY_UNAVAILABLE");
});

test("mandate authorization is not returned as differential payment evidence", async () => {
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({
    async fetchSubscription(subscriptionId: string) { return { subscriptionId, status: "authenticated", planId: "plan_dest" }; },
  }), "secret", "rzp_test_fixture", true);
  assert.deepEqual(await provider.verifyMandateAuthorization({ operationId: "op_1", replacementSubscriptionId: "sub_new" }), { authorized: true, paymentId: null });
});

test("differential Order is bound to tenant and operation; checkout HMAC and fetched captured payment are both required", async () => {
  const provider = new RazorpayReplacementUpgradeProvider(makeClient(), "secret", "rzp_test_fixture", true);
  const order = await provider.createDifferentialOrder({
    operationId: "op_1", organizationId: "org_1", replacementSubscriptionId: "sub_new", amountMinor: 5000,
    currency: "INR", quoteFingerprint: "a".repeat(64), receipt: "upgrade_op_1",
  });
  assert.deepEqual(order, { orderId: "order_1", amountMinor: 5000, currency: "INR", checkout: { key: "rzp_test_fixture", order_id: "order_1", amount: 5000, currency: "INR" } });
  const signature = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
  await assert.rejects(provider.verifyDifferentialPayment({
    operationId: "op_1", organizationId: "org_1", persistedOrderId: "order_1", replacementSubscriptionId: "sub_new", expectedDestinationPlanId: "plan_dest", quoteFingerprint: "a".repeat(64), paymentId: "pay_1", signature: "0".repeat(64), amountMinor: 5000, currency: "INR",
  }), /signature/i);
  const verified = await provider.verifyDifferentialPayment({
    operationId: "op_1", organizationId: "org_1", persistedOrderId: "order_1", replacementSubscriptionId: "sub_new", expectedDestinationPlanId: "plan_dest", quoteFingerprint: "a".repeat(64), paymentId: "pay_1", signature, amountMinor: 5000, currency: "INR",
  });
  assert.equal(verified.payment.id, "pay_1");
  assert.equal(verified.payment.order_id, "order_1");
});

test("payment mismatch and ambiguous create fail closed without retry", async () => {
  const wrongAmount = new RazorpayReplacementUpgradeProvider(makeClient({
    async fetchPayment() { return { ...payment, amount: 4999 } as any; },
  }), "secret", "rzp_test_fixture", true);
  const signature = createHmac("sha256", "secret").update("order_1|pay_1").digest("hex");
  await assert.rejects(wrongAmount.verifyDifferentialPayment({
    operationId: "op_1", organizationId: "org_1", persistedOrderId: "order_1", replacementSubscriptionId: "sub_new", expectedDestinationPlanId: "plan_dest", quoteFingerprint: "a".repeat(64), paymentId: "pay_1", signature, amountMinor: 5000, currency: "INR",
  }), (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.code === "PAYMENT_ATTRIBUTION_MISMATCH");

  const unknownRefundState=new RazorpayReplacementUpgradeProvider(makeClient({async fetchPayment() {
    const {amount_refunded:_omitted,...unverified}=payment; return unverified as any;
  }}),"secret","rzp_test_fixture",true);
  await assert.rejects(unknownRefundState.verifyDifferentialPayment({operationId:"op_1",organizationId:"org_1",persistedOrderId:"order_1",
    replacementSubscriptionId:"sub_new",expectedDestinationPlanId:"plan_dest",quoteFingerprint:"a".repeat(64),paymentId:"pay_1",
    signature:createHmac("sha256","secret").update("order_1|pay_1").digest("hex"),amountMinor:5000,currency:"INR"}),
    (error:unknown)=>error instanceof RazorpayReplacementUpgradeError&&error.code==="PAYMENT_ATTRIBUTION_MISMATCH");

  let createCalls = 0;
  const ambiguous = new RazorpayReplacementUpgradeProvider(makeClient({
    async createSubscription() { createCalls += 1; throw new Error("timeout after request dispatch"); },
  }), "secret", "rzp_test_fixture", true);
  await assert.rejects(ambiguous.createReplacementSubscription({
    operationId: "op_2", idempotencyKey: "idem", organizationId: "org_1", sourceProviderSubscriptionId: "sub_old",
    destinationPlanId: "plan_dest", totalCount: 12,
  }), (error: unknown) => error instanceof RazorpayReplacementUpgradeError && error.ambiguous && error.outcome === "AMBIGUOUS_OUTCOME");
  assert.equal(createCalls, 1, "ambiguous subscription create must never be blindly retried");
});

test("source cancellation terminates superseded mandate immediately to prevent double billing", async () => {
  let atPeriodEnd: boolean | undefined;
  const provider = new RazorpayReplacementUpgradeProvider(makeClient({
    async cancelSubscription(subscriptionId: string, value: boolean) {
      atPeriodEnd = value;
      return { subscriptionId, status: value ? "active" : "cancelled", planId: "plan_source", cancelAtCycleEnd: value };
    },
  }), "secret", "rzp_test_fixture", true);
  assert.deepEqual(await provider.cancelOldSubscription({ operationId: "op_1", idempotencyKey: "cancel_1", oldSubscriptionId: "sub_old" }), { cancelled: true });
  assert.equal(atPeriodEnd, false);
});

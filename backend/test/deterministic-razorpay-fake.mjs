import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";

const plans = new Map([
  ["plan_Tvc4oiPXLmRGAv", { code: "BASIC", interval: "MONTH", amount: 1_180_000, currency: "INR" }],
  ["plan_Tvc75n4yVR7qjF", { code: "BASIC", interval: "YEAR", amount: 14_160_000, currency: "INR" }],
  ["plan_Tvc97TN170jln4", { code: "BUSINESS", interval: "MONTH", amount: 2_360_000, currency: "INR" }],
  ["plan_TvcBEI2cTJOFAs", { code: "BUSINESS", interval: "YEAR", amount: 28_320_000, currency: "INR" }],
  ["plan_TvcE02k1frJswL", { code: "ENTERPRISE", interval: "MONTH", amount: 3_540_000, currency: "INR" }],
  ["plan_TvcGQZNV9Ss9Nc", { code: "ENTERPRISE", interval: "YEAR", amount: 42_480_000, currency: "INR" }],
]);

export async function startDeterministicRazorpayFake({ port, keyId, keySecret, webhookSecret = keySecret, backendUrl = null }) {
  if (!Number.isInteger(port) || port < 10_000 || !keyId?.startsWith("rzp_test_") || !keySecret) {
    throw new Error("Deterministic provider requires a high loopback port and synthetic Test Mode credentials");
  }
  const expectedAuthorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const subscriptions = new Map();
  const payments = new Map();
  const orders = new Map();
  const providerRun = randomUUID().replaceAll("-", "").slice(0, 8);
  let subscriptionSequence = 0;
  let paymentSequence = 0;
  let orderSequence = 0;
  const mutationCounts = { subscriptionCreate: 0, mandateAuthorization: 0, orderCreate: 0, differentialCapture: 0, cancellation: 0 };

  async function bodyOf(request) {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    return raw ? JSON.parse(raw) : {};
  }
  function json(response, status, body) {
    response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
    response.end(JSON.stringify(body));
  }
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);
      if (request.method === "OPTIONS") {
        response.writeHead(204, { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type" });
        response.end();
        return;
      }
      if (url.pathname.startsWith("/__test__/")) {
        if (request.method === "GET" && url.pathname === "/__test__/state") {
          json(response, 200, { subscriptions: [...subscriptions.values()], payments: [...payments.values()], mutationCounts });
          return;
        }
        if (request.method === "POST" && url.pathname === "/__test__/checkout/authorization") {
          const input = await bodyOf(request);
          const subscriptionId = input.subscriptionId;
          const subscription = subscriptions.get(subscriptionId);
          if (!subscription || !/^sub_[A-Za-z0-9_-]+$/.test(subscriptionId ?? "")) return json(response, 404, { error: "unknown_subscription" });
          subscription.testStatus = "authenticated";
          mutationCounts.mandateAuthorization += 1;
          const paymentId = subscription.authorizationPaymentId ?? `pay_local${providerRun}auth${String(++paymentSequence).padStart(5, "0")}`;
          subscription.authorizationPaymentId = paymentId;
          const signature = createHmac("sha256", keySecret).update(`${paymentId}|${subscriptionId}`).digest("hex");
          return json(response, 200, { razorpay_payment_id: paymentId, razorpay_subscription_id: subscriptionId, razorpay_signature: signature });
        }
        if (request.method === "POST" && url.pathname === "/__test__/checkout/differential") {
          const input = await bodyOf(request);
          const order = orders.get(input.orderId);
          if (!order || !Number.isSafeInteger(input.amount) || input.amount !== order.amount) return json(response, 409, { error: "persisted_order_amount_mismatch" });
          let payment = [...payments.values()].find((item) => item.order_id === order.id);
          if (!payment) {
            paymentSequence += 1;
            payment = { id: `pay_local${providerRun}${String(paymentSequence).padStart(5, "0")}`, order_id: order.id,
              status: "authorized", captured: false, amount: order.amount, currency: order.currency, created_at: Math.floor(Date.now() / 1000),
              amount_refunded: 0, refund_status: "none", method: "card" };
            payments.set(payment.id, payment);
          }
          const signature = createHmac("sha256", keySecret).update(`${order.id}|${payment.id}`).digest("hex");
          return json(response, 200, { razorpay_order_id: order.id, razorpay_payment_id: payment.id, razorpay_signature: signature });
        }
        if (request.method === "POST" && url.pathname === "/__test__/deliver-capture-webhook") {
          const input = await bodyOf(request);
          const payment = payments.get(input.paymentId);
          if (!payment || !backendUrl) return json(response, 409, { error: "captured_payment_or_backend_missing" });
          if (!payment.captured) {
            payment.status = "captured";
            payment.captured = true;
            payment.captured_at = Math.floor(Date.now() / 1000);
            const order = orders.get(payment.order_id);
            if (order) { order.status = "paid"; order.amount_paid = order.amount; order.amount_due = 0; }
            mutationCounts.differentialCapture += 1;
          }
          const raw = Buffer.from(JSON.stringify({ event: "payment.captured", created_at: Math.floor(Date.now() / 1000), payload: { payment: { entity: payment } } }));
          const signature = createHmac("sha256", webhookSecret).update(raw).digest("hex");
          const eventId = `evt_${randomUUID().replaceAll("-", "")}`;
          const result = await fetch(`${backendUrl}/api/v1/billing/webhooks/razorpay-upgrade-mock`, { method: "POST", headers: {
            "Content-Type": "application/json", "X-Razorpay-Event-Id": eventId, "X-Razorpay-Signature": signature,
          }, body: raw });
          return json(response, result.status === 202 ? 202 : 502, { accepted: result.ok, eventId, status: result.status });
        }
        if (request.method === "POST" && url.pathname === "/__test__/capture") {
          const input = await bodyOf(request);
          if (input.orderId) {
            let order = orders.get(input.orderId);
            if (!order) {
              order = { id: input.orderId, amount: input.amount ?? 2360000, currency: "INR" };
              orders.set(input.orderId, order);
            }
            paymentSequence += 1;
            const id = `pay_local${providerRun}${String(paymentSequence).padStart(5, "0")}`;
            const createdAt = Math.floor(Date.now() / 1000);
            const payment = {
              id, status: "captured", amount: input.amount ?? order.amount, currency: order.currency ?? "INR",
              order_id: order.id, created_at: createdAt,
            };
            payments.set(id, payment);
            const signature = createHmac("sha256", keySecret).update(`${order.id}|${id}`).digest("hex");
            json(response, 201, { paymentId: id, orderId: order.id, signature, payment });
            return;
          }
          let subscription = subscriptions.get(input.subscriptionId);
          if (!subscription) {
            subscription = { id: input.subscriptionId, plan: { amount: 2360000, currency: "INR" }, plan_id: "plan_Tvc97TN170jln4" };
            subscriptions.set(input.subscriptionId, subscription);
          }
          paymentSequence += 1;
          const id = `pay_local${providerRun}${String(paymentSequence).padStart(5, "0")}`;
          const createdAt = Math.floor(Date.now() / 1000);
          const payment = {
            id, status: "captured", amount: subscription.plan.amount, currency: subscription.plan.currency,
            subscription_id: subscription.id, created_at: createdAt,
          };
          payments.set(id, payment);
          const signature = createHmac("sha256", keySecret).update(`${id}|${subscription.id}`).digest("hex");
          json(response, 201, { paymentId: id, subscriptionId: subscription.id, signature, payment });
          return;
        }
        if (request.method === "POST" && url.pathname === "/__test__/fail") {
          const input = await bodyOf(request);
          let subscription = subscriptions.get(input.subscriptionId);
          if (!subscription) {
            subscription = { id: input.subscriptionId, plan: { amount: 2360000, currency: "INR" }, plan_id: "plan_Tvc97TN170jln4" };
            subscriptions.set(input.subscriptionId, subscription);
          }
          paymentSequence += 1;
          const payment = {
            id: `pay_local${providerRun}${String(paymentSequence).padStart(5, "0")}`, status: "failed",
            amount: subscription.plan.amount, currency: subscription.plan.currency,
            subscription_id: subscription.id, created_at: Math.floor(Date.now() / 1000),
          };
          payments.set(payment.id, payment);
          json(response, 201, { payment });
          return;
        }
        if (request.method === "POST" && url.pathname === "/__test__/subscription-state") {
          const input = await bodyOf(request);
          const subscription = subscriptions.get(input.subscriptionId);
          if (!subscription) return json(response, 404, { error: "unknown_subscription" });
          if (!new Set(["created", "authenticated", "active", "pending", "halted", "cancelled", "completed"]).has(input.status)) {
            return json(response, 400, { error: "invalid_test_status" });
          }
          subscription.testStatus = input.status;
          if (Number.isSafeInteger(input.currentStart)) subscription.testCurrentStart = input.currentStart;
          if (Number.isSafeInteger(input.currentEnd)) subscription.testCurrentEnd = input.currentEnd;
          subscription.hasScheduledChanges = input.hasScheduledChanges === true;
          subscription.changeScheduledAt = Number.isSafeInteger(input.changeScheduledAt) ? input.changeScheduledAt : null;
          json(response, 200, { ok: true });
          return;
        }
        if (request.method === "POST" && url.pathname === "/__test__/seed-subscription") {
          const input = await bodyOf(request);
          if (!/^sub_[A-Za-z0-9_-]+$/.test(input.subscriptionId ?? "") || !plans.has(input.planId) ||
              !Number.isSafeInteger(input.currentStart) || !Number.isSafeInteger(input.currentEnd) || input.currentEnd <= input.currentStart) {
            return json(response, 400, { error: "invalid_seed_subscription" });
          }
          subscriptions.set(input.subscriptionId, { id: input.subscriptionId, plan_id: input.planId, plan: plans.get(input.planId),
            status: "active", testStatus: "active", testCurrentStart: input.currentStart, testCurrentEnd: input.currentEnd });
          return json(response, 201, { seeded: true });
        }
        return json(response, 404, { error: "test_route_not_found" });
      }
      if (!url.pathname.startsWith("/v1/") || request.headers.authorization !== expectedAuthorization) {
        return json(response, 401, { error: { code: "AUTHENTICATION_ERROR" } });
      }
      if (request.method === "GET" && url.pathname === "/v1/invoices") {
        const subscriptionId = url.searchParams.get("subscription_id");
        if (!subscriptionId || !subscriptions.has(subscriptionId)) return json(response, 200, { items: [] });
        json(response, 200, { items: [] });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/orders") {
        mutationCounts.orderCreate += 1;
        const input = await bodyOf(request);
        orderSequence += 1;
        const id = `order_local${providerRun}${String(orderSequence).padStart(5, "0")}`;
        const order = {
          id,
          entity: "order",
          amount: input.amount,
          amount_paid: 0,
          amount_due: input.amount,
          currency: input.currency ?? "INR",
          receipt: input.receipt ?? null,
          status: "created",
          notes: input.notes ?? {},
          created_at: Math.floor(Date.now() / 1000),
        };
        orders.set(id, order);
        json(response, 200, order);
        return;
      }
      const orderMatch = url.pathname.match(/^\/v1\/orders\/(order_local[a-f0-9]{8}\d{5})$/);
      if (request.method === "GET" && orderMatch) {
        const order = orders.get(orderMatch[1]);
        if (!order) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        json(response, 200, order);
        return;
      }
      const orderPaymentsMatch = url.pathname.match(/^\/v1\/orders\/(order_local[a-f0-9]{8}\d{5})\/payments$/);
      if (request.method === "GET" && orderPaymentsMatch) {
        const order = orders.get(orderPaymentsMatch[1]);
        if (!order) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        json(response, 200, { items: [...payments.values()].filter((payment) => payment.order_id === order.id) });
        return;
      }
      if (request.method === "POST" && url.pathname === "/v1/subscriptions") {
        mutationCounts.subscriptionCreate += 1;
        const input = await bodyOf(request);
        const plan = plans.get(input.plan_id);
        if (!plan || !Number.isInteger(input.total_count) || input.total_count < 1) {
          return json(response, 400, { error: { code: "BAD_REQUEST_ERROR" } });
        }
        subscriptionSequence += 1;
        const id = `sub_local${providerRun}${String(subscriptionSequence).padStart(5, "0")}`;
        // `start_at` is the scheduled future start of a replacement plan. Keep
        // current_start in the present billing period so cancellation tests do
        // not mistake an authorized future subscription for one already begun.
        const currentStart = Math.floor(Date.now() / 1000) - 60;
        const currentEnd = currentStart + (plan.interval === "YEAR" ? 365 : 30) * 86400;
        subscriptions.set(id, { id, plan_id: input.plan_id, plan, total_count: input.total_count, status: "created", start_at: input.start_at,
          testCurrentStart: currentStart, testCurrentEnd: currentEnd });
        json(response, 200, { id, status: "created", plan_id: input.plan_id, start_at: input.start_at, short_url: `http://127.0.0.1:${port}/checkout/${id}` });
        return;
      }
      const subscriptionInvoicesMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[a-zA-Z0-9_-]+)\/invoices$/);
      if (request.method === "GET" && subscriptionInvoicesMatch) {
        if (!subscriptions.has(subscriptionInvoicesMatch[1])) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        json(response, 200, { items: [] });
        return;
      }
      const scheduledChangesMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[a-zA-Z0-9_-]+)\/retrieve_scheduled_changes$/);
      if (request.method === "GET" && scheduledChangesMatch) {
        if (!subscriptions.has(scheduledChangesMatch[1])) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        // The fake uses has_scheduled_changes to represent period-end cancellation;
        // it has no independently scheduled plan-change items for that state.
        json(response, 200, { items: [] });
        return;
      }
      const subscriptionMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[a-zA-Z0-9_-]+)$/);
      if (request.method === "PATCH" && subscriptionMatch) {
        let subscription = subscriptions.get(subscriptionMatch[1]);
        if (!subscription) {
          subscription = { id: subscriptionMatch[1], plan: plans.get("plan_Tvc4oiPXLmRGAv") ?? { amount: 1180000, interval: "MONTH" }, plan_id: "plan_Tvc4oiPXLmRGAv", status: "active" };
          subscriptions.set(subscriptionMatch[1], subscription);
        }
        const input = await bodyOf(request);
        if (input.plan_id) {
          subscription.plan_id = input.plan_id;
          const plan = plans.get(input.plan_id);
          if (plan) subscription.plan = plan;
        }
        const now = Math.floor(Date.now() / 1000);
        const periodSeconds = subscription.plan.interval === "YEAR" ? 365 * 86400 : 30 * 86400;
        json(response, 200, {
          id: subscription.id,
          plan_id: subscription.plan_id,
          status: "active",
          current_start: subscription.testCurrentStart ?? now - 60,
          current_end: subscription.testCurrentEnd ?? now + periodSeconds,
          has_scheduled_changes: false,
        });
        return;
      }
      if (request.method === "GET" && subscriptionMatch) {
        let subscription = subscriptions.get(subscriptionMatch[1]);
        if (!subscription) {
          subscription = { id: subscriptionMatch[1], plan: plans.get("plan_Tvc4oiPXLmRGAv") ?? { amount: 1180000, interval: "MONTH" }, plan_id: "plan_Tvc4oiPXLmRGAv", status: "active" };
          subscriptions.set(subscriptionMatch[1], subscription);
        }
        const now = Math.floor(Date.now() / 1000);
        const periodSeconds = subscription.plan.interval === "YEAR" ? 365 * 86400 : 30 * 86400;
        const status = subscription.testStatus ?? ([...payments.values()].some((payment) => payment.subscription_id === subscription.id && payment.status === "captured") ? "active" : subscription.status ?? "created");
        json(response, 200, {
          id: subscription.id, plan_id: subscription.plan_id, status,
          ...(subscription.start_at == null ? {} : { start_at: subscription.start_at }),
          current_start: subscription.testCurrentStart ?? now - 60,
          current_end: subscription.testCurrentEnd ?? now + periodSeconds,
          has_scheduled_changes: subscription.hasScheduledChanges === true,
          ...(subscription.changeScheduledAt ? { change_scheduled_at: subscription.changeScheduledAt } : {}),
        });
        return;
      }
      const paymentMatch = url.pathname.match(/^\/v1\/payments\/(pay_local[a-f0-9]{8}\d{5})$/);
      if (request.method === "GET" && paymentMatch) {
        const payment = payments.get(paymentMatch[1]);
        if (!payment) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        json(response, 200, payment);
        return;
      }
      const transactionsMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[a-zA-Z0-9_-]+)\/transactions$/);
      if (request.method === "GET" && transactionsMatch) {
        json(response, 200, { items: [...payments.values()].filter((payment) => payment.subscription_id === transactionsMatch[1]) });
        return;
      }
      const cancelMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_[a-zA-Z0-9_-]+)\/cancel$/);
      if (request.method === "POST" && cancelMatch) {
        mutationCounts.cancellation += 1;
        let subscription = subscriptions.get(cancelMatch[1]);
        if (!subscription) {
          subscription = { id: cancelMatch[1], plan: { amount: 2360000, interval: "MONTH" }, plan_id: "plan_Tvc97TN170jln4", status: "created" };
          subscriptions.set(cancelMatch[1], subscription);
        }
        const input = await bodyOf(request);
        const now = Math.floor(Date.now() / 1000);
        const periodSeconds = subscription.plan.interval === "YEAR" ? 365 * 86400 : 30 * 86400;
        if (input.cancel_at_cycle_end === true || input.cancel_at_cycle_end === 1) {
          subscription.testStatus = "active";
          subscription.hasScheduledChanges = true;
          subscription.changeScheduledAt = subscription.testCurrentEnd ?? now + periodSeconds;
          json(response, 200, { id: subscription.id, plan_id: subscription.plan_id, status: "active", has_scheduled_changes: true,
            cancel_at_cycle_end: true, current_start: subscription.testCurrentStart ?? now - 60,
            current_end: subscription.testCurrentEnd ?? now + periodSeconds, change_scheduled_at: subscription.changeScheduledAt });
        } else {
          subscription.testStatus = "cancelled";
          subscription.hasScheduledChanges = false;
          json(response, 200, { id: subscription.id, plan_id: subscription.plan_id, status: "cancelled", has_scheduled_changes: false });
        }
        return;
      }
      json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
    } catch {
      json(response, 400, { error: { code: "BAD_REQUEST_ERROR" } });
    }
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    plans,
    seedSubscription(input) {
      if (!/^sub_[A-Za-z0-9_-]+$/.test(input.subscriptionId ?? "") || !plans.has(input.planId) ||
          !Number.isSafeInteger(input.currentStart) || !Number.isSafeInteger(input.currentEnd) || input.currentEnd <= input.currentStart) {
        throw new Error("Invalid synthetic source subscription seed");
      }
      subscriptions.set(input.subscriptionId, { id: input.subscriptionId, plan_id: input.planId, plan: plans.get(input.planId),
        status: "active", testStatus: "active", testCurrentStart: input.currentStart, testCurrentEnd: input.currentEnd });
    },
    mutationCounts,
  };
}


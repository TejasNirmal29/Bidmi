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

export async function startDeterministicRazorpayFake({ port, keyId, keySecret }) {
  if (!Number.isInteger(port) || port < 10_000 || !keyId?.startsWith("rzp_test_") || !keySecret) {
    throw new Error("Deterministic provider requires a high loopback port and synthetic Test Mode credentials");
  }
  const expectedAuthorization = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`;
  const subscriptions = new Map();
  const payments = new Map();
  const providerRun = randomUUID().replaceAll("-", "").slice(0, 8);
  let subscriptionSequence = 0;
  let paymentSequence = 0;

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
          json(response, 200, { subscriptions: [...subscriptions.values()], payments: [...payments.values()] });
          return;
        }
        if (request.method === "POST" && url.pathname === "/__test__/capture") {
          const input = await bodyOf(request);
          const subscription = subscriptions.get(input.subscriptionId);
          if (!subscription) return json(response, 404, { error: "unknown_subscription" });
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
          const subscription = subscriptions.get(input.subscriptionId);
          if (!subscription) return json(response, 404, { error: "unknown_subscription" });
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
        return json(response, 404, { error: "test_route_not_found" });
      }
      if (!url.pathname.startsWith("/v1/") || request.headers.authorization !== expectedAuthorization) {
        return json(response, 401, { error: { code: "AUTHENTICATION_ERROR" } });
      }
      if (request.method === "POST" && url.pathname === "/v1/subscriptions") {
        const input = await bodyOf(request);
        const plan = plans.get(input.plan_id);
        if (!plan || !Number.isInteger(input.total_count) || input.total_count < 1) {
          return json(response, 400, { error: { code: "BAD_REQUEST_ERROR" } });
        }
        subscriptionSequence += 1;
        const id = `sub_local${providerRun}${String(subscriptionSequence).padStart(5, "0")}`;
        subscriptions.set(id, { id, plan_id: input.plan_id, plan, total_count: input.total_count, status: "created" });
        json(response, 200, { id, status: "created" });
        return;
      }
      const subscriptionMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_local[a-f0-9]{8}\d{5})$/);
      if (request.method === "GET" && subscriptionMatch) {
        const subscription = subscriptions.get(subscriptionMatch[1]);
        if (!subscription) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        const now = Math.floor(Date.now() / 1000);
        const periodSeconds = subscription.plan.interval === "YEAR" ? 365 * 86400 : 30 * 86400;
        const status = subscription.testStatus ?? ([...payments.values()].some((payment) => payment.subscription_id === subscription.id && payment.status === "captured") ? "active" : "created");
        json(response, 200, {
          id: subscription.id, plan_id: subscription.plan_id, status,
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
      const transactionsMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_local[a-f0-9]{8}\d{5})\/transactions$/);
      if (request.method === "GET" && transactionsMatch) {
        json(response, 200, { items: [...payments.values()].filter((payment) => payment.subscription_id === transactionsMatch[1]) });
        return;
      }
      const cancelMatch = url.pathname.match(/^\/v1\/subscriptions\/(sub_local[a-f0-9]{8}\d{5})\/cancel$/);
      if (request.method === "POST" && cancelMatch) {
        const subscription = subscriptions.get(cancelMatch[1]);
        if (!subscription) return json(response, 404, { error: { code: "BAD_REQUEST_ERROR" } });
        const input = await bodyOf(request);
        const now = Math.floor(Date.now() / 1000);
        const periodSeconds = subscription.plan.interval === "YEAR" ? 365 * 86400 : 30 * 86400;
        if (input.cancel_at_cycle_end === true) {
          subscription.testStatus = "active";
          subscription.hasScheduledChanges = true;
          subscription.changeScheduledAt = subscription.testCurrentEnd ?? now + periodSeconds;
          json(response, 200, { id: subscription.id, plan_id: subscription.plan_id, status: "active", has_scheduled_changes: true, change_scheduled_at: subscription.changeScheduledAt });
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
  };
}


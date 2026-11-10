import type { RazorpaySubscriptionProvider, RazorpaySubscriptionSnapshot } from "../../ports/billing-ports.mts";
import type { RazorpayConfig } from "./config.mts";
import { isRetryableProviderStatus } from "./status-mapping.mts";

type JsonObject = Record<string, unknown>;
type FetchLike = typeof fetch;

export class RazorpayProviderError extends Error {
  readonly statusCode?: number;
  readonly providerCode?: string;
  readonly retryable: boolean;
  readonly correlationId?: string;

  constructor(
    message: string,
    statusCode?: number,
    providerCode?: string,
    retryable = false,
    correlationId?: string,
  ) {
    super(message);
    this.name = "RazorpayProviderError";
    this.statusCode = statusCode;
    this.providerCode = providerCode;
    this.retryable = retryable;
    this.correlationId = correlationId;
  }
}

export interface RazorpayCustomer {
  id: string;
  name?: string;
  email?: string;
  contact?: string;
}

export interface RazorpayPayment {
  id: string;
  status: string;
  amount: number;
  currency: string;
  subscription_id?: string;
  createdAt?: Date | null;
}

export interface RazorpaySubscriptionInvoice {
  id: string;
  subscriptionId: string;
  status: string;
  paymentId: string | null;
  amount: number;
  amountPaid: number;
  currency: string;
  paidAt: Date | null;
}

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  return value;
}

function providerDate(value: unknown, field: string): Date | null {
  if (value == null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  }
  const result = new Date(value * 1000);
  if (!Number.isFinite(result.getTime())) throw new RazorpayProviderError(`Malformed provider response: ${field}`);
  return result;
}

function subscriptionSnapshot(body: JsonObject): RazorpaySubscriptionSnapshot {
  if (body.has_scheduled_changes != null && typeof body.has_scheduled_changes !== "boolean") {
    throw new RazorpayProviderError("Malformed provider response: subscription.has_scheduled_changes");
  }
  return {
    subscriptionId: requiredString(body.id, "subscription.id"),
    status: requiredString(body.status, "subscription.status"),
    planId: requiredString(body.plan_id, "subscription.plan_id"),
    ...(body.customer_id == null ? {} : { providerCustomerId: requiredString(body.customer_id, "subscription.customer_id") }),
    currentPeriodStart: providerDate(body.current_start, "subscription.current_start"),
    currentPeriodEnd: providerDate(body.current_end, "subscription.current_end"),
    hasScheduledChanges: body.has_scheduled_changes === true,
    changeScheduledAt: providerDate(body.change_scheduled_at, "subscription.change_scheduled_at"),
  };
}

export class RazorpayHttpProvider implements RazorpaySubscriptionProvider {
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;

  constructor(config: RazorpayConfig, options: { fetch?: FetchLike; timeoutMs?: number; baseUrl?: string } = {}) {
    if (!config.enabled || !config.keyId || !config.keySecret) throw new Error("Razorpay provider is disabled or missing credentials");
    if (config.mode === "razorpay_live" && !config.liveAuthorized) throw new Error("Razorpay live mode is not explicitly authorized");
    this.baseUrl = options.baseUrl ?? "https://api.razorpay.com/v1";
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 8_000;
    this.authorization = `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`;
  }

  private readonly authorization: string;

  async createCustomer(input: { name: string; email?: string; contact?: string; referenceId: string; idempotencyKey: string }): Promise<RazorpayCustomer> {
    if (!input.idempotencyKey.trim()) throw new TypeError("A durable internal idempotency key is required");
    const body = await this.request("POST", "/customers", {
      name: input.name,
      ...(input.email ? { email: input.email } : {}),
      ...(input.contact ? { contact: input.contact } : {}),
      notes: { bidmi_reference_id: input.referenceId, bidmi_idempotency_key: input.idempotencyKey },
    }, false, input.idempotencyKey);
    return this.customer(body);
  }

  async findCustomer(customerId: string): Promise<RazorpayCustomer> {
    return this.customer(await this.request("GET", `/customers/${encodeURIComponent(customerId)}`));
  }

  async fetchPlan(planId: string): Promise<JsonObject> {
    return this.request("GET", `/plans/${encodeURIComponent(planId)}`);
  }

  async createSubscription(input: { razorpayPlanId: string; totalCount: number; idempotencyKey: string }): Promise<{ subscriptionId: string; status: string }> {
    if (!input.idempotencyKey.trim()) throw new TypeError("A durable internal idempotency key is required");
    if (!Number.isInteger(input.totalCount) || input.totalCount < 1 || input.totalCount > 1200) throw new TypeError("totalCount must be an approved integer between 1 and 1200");
    // Razorpay does not document an idempotency header for subscription creation. Do not retry POST;
    // persist the pending internal subscription before this call and reconcile ambiguous timeouts.
    const body = await this.request("POST", "/subscriptions", {
      plan_id: input.razorpayPlanId,
      total_count: input.totalCount,
      customer_notify: true,
      notes: { bidmi_idempotency_key: input.idempotencyKey },
    }, false, input.idempotencyKey);
    return { subscriptionId: requiredString(body.id, "subscription.id"), status: requiredString(body.status, "subscription.status") };
  }

  async fetchSubscription(subscriptionId: string): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
    return subscriptionSnapshot(body);
  }

  async cancelSubscription(subscriptionId: string, atPeriodEnd: boolean): Promise<RazorpaySubscriptionSnapshot> {
    const body = await this.request("POST", `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, { cancel_at_cycle_end: atPeriodEnd }, false);
    return subscriptionSnapshot(body);
  }

  async fetchPayment(paymentId: string): Promise<RazorpayPayment> {
    const body = await this.request("GET", `/payments/${encodeURIComponent(paymentId)}`);
    return {
      id: requiredString(body.id, "payment.id"), status: requiredString(body.status, "payment.status"),
      amount: typeof body.amount === "number" ? body.amount : NaN,
      currency: requiredString(body.currency, "payment.currency"),
      ...(typeof body.subscription_id === "string" ? { subscription_id: body.subscription_id } : {}),
      createdAt: providerDate(body.created_at, "payment.created_at"),
    };
  }

  async fetchSubscriptionPayments(subscriptionId: string, count = 100): Promise<RazorpayPayment[]> {
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("count must be between 1 and 100");
    const invoices = await this.fetchSubscriptionInvoices(subscriptionId, count);
    const payments: RazorpayPayment[] = [];
    for (const invoice of invoices) if (invoice.paymentId) payments.push(await this.fetchPayment(invoice.paymentId));
    return payments;
  }

  async fetchSubscriptionInvoices(subscriptionId: string, count = 100): Promise<RazorpaySubscriptionInvoice[]> {
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new TypeError("A valid Razorpay subscription ID is required");
    if (!Number.isInteger(count) || count < 1 || count > 100) throw new RangeError("count must be between 1 and 100");
    // Razorpay exposes subscription-associated payments through the documented
    // invoice collection endpoint; `/subscriptions/:id/transactions` is not supported.
    const body = await this.request("GET", `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=${count}`);
    if (!Array.isArray(body.items)) throw new RazorpayProviderError("Malformed provider response: invoices.items");
    return body.items.filter(isObject).filter((invoice) => invoice.subscription_id === subscriptionId).map((invoice) => ({
      id: requiredString(invoice.id, "invoice.id"), subscriptionId,
      status: requiredString(invoice.status, "invoice.status"),
      paymentId: typeof invoice.payment_id === "string" && /^pay_[A-Za-z0-9]+$/.test(invoice.payment_id) ? invoice.payment_id : null,
      amount: typeof invoice.amount === "number" ? invoice.amount : NaN,
      amountPaid: typeof invoice.amount_paid === "number" ? invoice.amount_paid : NaN,
      currency: requiredString(invoice.currency, "invoice.currency"),
      paidAt: providerDate(invoice.paid_at, "invoice.paid_at"),
    }));
  }

  private customer(value: JsonObject): RazorpayCustomer {
    return {
      id: requiredString(value.id, "customer.id"),
      ...(typeof value.name === "string" ? { name: value.name } : {}),
      ...(typeof value.email === "string" ? { email: value.email } : {}),
      ...(typeof value.contact === "string" ? { contact: value.contact } : {}),
    };
  }

  private async request(method: "GET" | "POST", path: string, payload?: JsonObject, retrySafe = method === "GET", correlationId?: string): Promise<JsonObject> {
    const attempts = retrySafe ? 3 : 1;
    let lastError: unknown;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers: {
            Authorization: this.authorization,
            Accept: "application/json",
            ...(payload ? { "Content-Type": "application/json" } : {}),
            ...(correlationId ? { "X-Bidmi-Correlation-Id": correlationId.slice(0, 80) } : {}),
          },
          ...(payload ? { body: JSON.stringify(payload) } : {}),
          signal: controller.signal,
        });
        const responseText = await response.text();
        let parsed: unknown;
        try { parsed = responseText ? JSON.parse(responseText) : {}; } catch { throw new RazorpayProviderError("Provider returned an invalid response", response.status, undefined, false, correlationId); }
        if (!response.ok) {
          const error = isObject(parsed) && isObject(parsed.error) ? parsed.error : {};
          const normalized = new RazorpayProviderError(
            "Razorpay request failed",
            response.status,
            typeof error.code === "string" ? error.code : undefined,
            isRetryableProviderStatus(response.status),
            response.headers.get("x-razorpay-request-id") ?? correlationId,
          );
          if (retrySafe && normalized.retryable && attempt + 1 < attempts) {
            await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
            continue;
          }
          throw normalized;
        }
        if (!isObject(parsed)) throw new RazorpayProviderError("Provider returned an invalid response", response.status);
        return parsed;
      } catch (error) {
        lastError = error;
        if (error instanceof RazorpayProviderError) throw error;
        if (retrySafe && attempt + 1 < attempts) {
          await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
          continue;
        }
        throw new RazorpayProviderError(error instanceof Error && error.name === "AbortError" ? "Razorpay request timed out" : "Razorpay network request failed", undefined, undefined, retrySafe, correlationId);
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }
}
